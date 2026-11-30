// Tiebreaker matches, the stage TB (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §4.1, §5.2,
// §5.5, §7.8): Prime's laid-out one is not needed (greyed, not a match left) while either slot is a placeholder;
// Choice and Select's, added with the teams typed in, are ordinary matches; every one is to 7, win by 1; none counts
// for any record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unneededTiebreakers, isTiebreakerMatch } from '../../../lib/v1/domain/tiebreakers.js';
import { unneededSeriesGames } from '../../../lib/v1/domain/series.js';
import { computeFacilityProgress, facilityProgressFor } from '../../../lib/v1/domain/progress.js';
import { scoringRuleFor, scoreRuleWarnings } from '../../../lib/v1/domain/scoring.js';
import * as G from '../../../lib/v1/domain/schedule-grid.js';
import * as T from '../../../lib/v1/domain/teams.js';
import * as R from '../../../lib/v1/domain/team-ranking.js';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { matchupCardHTML } from '../../../lib/v1/views/teams.js';
import { scoreBasicWarnings } from '../../../lib/v1/views/score-dialog.js';

const NL = String.fromCharCode(10);
let n = 0;
const m = (t1, s1, t2, s2, matchUp = null) => {
  const side = c => c.slice(0, c.indexOf('_'));
  return { num: ++n, t1, t2, t1Score: s1, t2Score: s2, played: s1 !== null && s2 !== null, matchUp: matchUp || `${side(t1)} v ${side(t2)}`,
    t1p1: 'a', t1p2: 'b', t2p1: 'c', t2p2: 'd', time: '7:00 PM', court: 'Court 1' };
};
const CODES = ['PA', 'PB', 'PE', 'B2', 'B4'];

test('isTiebreakerMatch: a side in the stage TB', () => {
  assert.equal(isTiebreakerMatch(m('TB-P1_', null, 'TB-P2_', null)), true);
  assert.equal(isTiebreakerMatch(m('TB-B2_1', null, 'TB-B4_1', null)), true);
  assert.equal(isTiebreakerMatch(m('PA_TB', null, 'PC_TB', null)), false, 'Prime\'s XD decider is not one');
  assert.equal(isTiebreakerMatch(m('QF-1_TB', null, 'QF-2_TB', null)), false);
  assert.equal(isTiebreakerMatch(m('A_1', null, 'B_1', null)), false);
});

test('a tiebreaker match with a placeholder slot is not needed; with both teams typed in it is', () => {
  const laid = m('TB-P1_', null, 'TB-P2_', null);
  const half = m('TB-PB_', null, 'TB-P2_', null);
  const typed = m('TB-PB_2', null, 'TB-PE_2', null);
  const added = m('TB-B2_1', null, 'TB-B4_1', null);
  const plain = m('PA_1', null, 'PB_1', null);
  const out = unneededTiebreakers([laid, half, typed, added, plain], CODES);
  assert.deepEqual([out.has(laid), out.has(half), out.has(typed), out.has(added), out.has(plain)], [true, true, false, false, false]);
  assert.equal(unneededTiebreakers([laid], []).size, 0, 'no standings: the rule is off');
  assert.equal(unneededTiebreakers([laid]).size, 0);
});

test('unneededSeriesGames takes the team codes and adds the tiebreaker rule; without them nothing changes', () => {
  const laid = m('TB-P1_', null, 'TB-P2_', null);
  assert.equal(unneededSeriesGames([laid], CODES).has(laid), true);
  assert.equal(unneededSeriesGames([laid]).has(laid), false);
});

test('progress: a tiebreaker match not needed is no match left; an added one is one until played', () => {
  const ms = [m('PA_1', 11, 'PB_1', 4), m('TB-P1_', null, 'TB-P2_', null), m('TB-B2_1', null, 'TB-B4_1', null)];
  const p = computeFacilityProgress(ms, false, null, CODES);
  assert.deepEqual([p.total, p.done, p.left], [2, 1, 1]);
  assert.equal(computeFacilityProgress(ms, false, null).total, 3, 'without team codes, as before');
  const snapshot = { facilities: [{ name: 'F', standingsCsv: 'teamCode,teamName,bracket' + NL + CODES.map(c => `${c},${c},A`).join(NL) }] };
  const info = facilityProgressFor('F', { matchesByFacility: new Map([['F', ms.slice(0, 2)]]), snapshot, day: null, now: 0, kept: undefined, staleWarningMs: 1 });
  assert.deepEqual([info.p.total, info.p.left], [1, 0], 'facilityProgressFor reads the facility\'s own standings');
});

test('the model and the board grey a placeholder tiebreaker match', () => {
  const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
  const csv = [HEADER, '1,TB-P1 v TB-P2,,7:00 PM,Court 1,TB-P1_,,,,TB-P2_,,,', '2,TB-B2 v TB-B4,,7:00 PM,Court 2,TB-B2_1,a,b,,TB-B4_1,c,d,'].join(NL);
  const standingsCsv = 'teamCode,teamName,bracket,division' + NL + 'PB,Bee,Prime,Prime' + NL + 'B2,Two,B,Select' + NL + 'B4,Four,B,Select';
  const ev = eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', days: {} } } }, 'e');
  const model = buildDayModel(ev, { key: 'd' }, { isLive: true, facilities: [{ name: 'F', matchesCsv: csv, standingsCsv }] }, { alwaysLive: true });
  assert.deepEqual(model.matches.map(x => model.unneededGames.has(x)), [true, false]);
  const data = G.buildScheduleData({ facilities: [{ name: 'F', matchesCsv: csv, standingsCsv }] }, null, 'team', {});
  const rows = data.rows.flatMap(r => [...r.courts.filter(Boolean), ...r.unplaced]);
  assert.deepEqual(rows.map(r => [r.num, r.notNeeded]), [[1, true], [2, false]]);
  // Its card is greyed and says so; its sides read TBD and its stage Tiebreaker.
  const card = matchupCardHTML(model, model.team.matchups[0], {});
  assert.match(card, /class="tm-card is-unneeded/);
  assert.match(card, /<span class="tm-pill unneeded">Not needed<\/span>/);
  assert.match(card, /<span class="tm-stage">Tiebreaker<\/span>/);
  assert.match(card, />TBD</);
  assert.doesNotMatch(matchupCardHTML(model, model.team.matchups[1], {}), /is-unneeded|Not needed/);
});

test('every tiebreaker match is to 7, win by 1, for the score dialog; others keep the event\'s rule', () => {
  const scoring = { to: 11, winBy: 1, podiumWinBy: 2 };
  assert.deepEqual(scoringRuleFor(m('TB-PB_2', 7, 'TB-PE_2', 5), scoring, 'team'), { to: 7, winBy: 1 });
  assert.deepEqual(scoringRuleFor(m('TB-B2_1', 7, 'TB-B4_1', 5), null, 'team'), { to: 7, winBy: 1 }, 'with no event scoring too');
  assert.deepEqual(scoreRuleWarnings(7, 5, scoringRuleFor(m('TB-B2_1', 7, 'TB-B4_1', 5), scoring, 'team')), []);
  assert.deepEqual(scoringRuleFor(m('SA1_1', 11, 'SA2_1', 5), scoring, 'team'), { to: 11, winBy: 1 });
  assert.equal(scoringRuleFor(m('SA1_1', 11, 'SA2_1', 5), null, 'team'), null);
});

test('a team event\'s Gold and Bronze matchups are its podium matches, so podiumWinBy applies to them', () => {
  const scoring = { to: 11, winBy: 1, podiumWinBy: 2 };
  assert.deepEqual(scoringRuleFor(m('Fi-S1_1', 11, 'Fi-S2_1', 5), scoring, 'team'), { to: 11, winBy: 2 });
  assert.deepEqual(scoringRuleFor(m('Br-P1_2', 11, 'Br-P2_2', 5), scoring, 'team'), { to: 11, winBy: 2 });
  assert.deepEqual(scoringRuleFor(m('SF-1_3', 11, 'SF-2_3', 5), scoring, 'team'), { to: 11, winBy: 1 }, 'a semifinal is not');
  assert.deepEqual(scoringRuleFor(m('PA_TB', 11, 'PC_TB', 5), scoring, 'team'), { to: 11, winBy: 1 }, 'Prime\'s decider keeps its matchup\'s rule');
  assert.deepEqual(scoringRuleFor(m('Fi-P1_TB', 11, 'Fi-P2_TB', 5), scoring, 'team'), { to: 11, winBy: 2 }, 'a Gold decider is a podium match');
});

test('a Prime XD decider is a full match under the event\'s rule, not a group-stage tiebreaker game to 5', () => {
  const scoring = { to: 11, winBy: 1, podiumWinBy: 2 };
  const decider = m('PA_TB', 11, 'PC_TB', 10);
  const rule = scoringRuleFor(decider, scoring, 'team', { division: 'Prime' });
  assert.deepEqual(rule, { to: 11, winBy: 1, fullMatch: true });
  assert.deepEqual(scoreBasicWarnings(11, 10, decider, rule), []);
  assert.deepEqual(scoreBasicWarnings(5, 3, decider, rule), ['Neither side reached 11.']);
  // Any other division, or none, keeps today's rule and the dialog's game to 5 (Ladies' Dink).
  assert.deepEqual(scoringRuleFor(decider, scoring, 'team', { division: 'Select' }), { to: 11, winBy: 1 });
  assert.deepEqual(scoreBasicWarnings(5, 3, decider, scoringRuleFor(decider, scoring, 'team')), []);
});

test('a tiebreaker match counts for no record: W, L, PF, PA, match points; and advances no team', () => {
  const rows = codes => codes.map(teamCode => ({ teamCode, teamName: teamCode, bracket: 'B', division: 'Select', pf: 0, pa: 0, quotient: null }));
  const bracket = [m('B2_1', 11, 'B4_1', 5), m('B2_2', 5, 'B4_2', 11), m('B2_3', 11, 'B4_3', 9)];
  const withTb = [...bracket, m('TB-B2_1', 7, 'TB-B4_1', 2)];
  const recs = ms => R.teamBracketRecords(R.bracketMatchups(T.buildTeamData(ms, rows(['B2', 'B4']), { scoring: 'games' }).matchups, 'B'));
  assert.deepEqual(recs(withTb).get('B2'), recs(bracket).get('B2'));
  assert.deepEqual(recs(withTb).get('B4'), recs(bracket).get('B4'));
  assert.deepEqual(T.teamGameRecords(withTb).get('B2'), T.teamGameRecords(bracket).get('B2'));
  const primeRows = rows(['PB', 'PE']).map(r => ({ ...r, bracket: 'Prime', division: 'Prime' }));
  const prime = [m('PB_1', 11, 'PE_1', 5), m('PB_2', 11, 'PE_2', 5), m('PB_TB', null, 'PE_TB', null)];
  const primeRecs = ms => R.teamBracketRecords(R.bracketMatchups(T.buildTeamData(ms, primeRows, { scoring: 'games' }).matchups, 'Prime'), { deciderPoints: false });
  assert.deepEqual(primeRecs([...prime, m('TB-PB_2', 7, 'TB-PE_2', 3)]).get('PE'), primeRecs(prime).get('PE'));
  assert.equal(T.buildTeamData(withTb, rows(['B2', 'B4'])).advancing.size, 0, 'a team typed into a tiebreaker match has not advanced');
});
