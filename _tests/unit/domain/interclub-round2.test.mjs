// Choice's Round 2 (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §2.1, §4.1, §5.1, §7.6): a
// second round robin with its own standings, fed by Round 1's winners, its seats labelled until typed, Round 1's
// tables untouched, and the semifinal slots following it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { round2Brackets, slotSide, matchUpSlots, round2LetterOf } from '../../../lib/v1/domain/team-rounds.js';
import { teamBracketRecords, bracketMatchups, rankInterClub } from '../../../lib/v1/domain/team-ranking.js';
import { teamStandingsHTML, matchupCardHTML, liveRowHTML } from '../../../lib/v1/views/teams.js';
import * as T from '../../../lib/v1/domain/teams.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
// A matchup's three matches: [matchUp, code side 1, code side 2, scores [[a, b] x3] or null for none played].
const mu = (matchUp, x, y, scores) => [0, 1, 2].map(i => {
  num++;
  const [a, b] = scores ? scores[i] : [null, null];
  return `${num},${matchUp},,1:00 PM,Court ${i + 1},${x}_${i + 1},p${num},q${num},${a ?? ''},${y}_${i + 1},r${num},s${num},${b ?? ''}`;
});
const WIN = [[11, 3], [11, 4], [11, 5]];
const LOSE = [[3, 11], [4, 11], [5, 11]];

// Round 1: brackets A, B, C (two teams each) and D; all played. A1, B2, C2, D1 won theirs.
const ROUND1 = () => [...mu('A1 v A2', 'A1', 'A2', WIN), ...mu('B1 v B2', 'B1', 'B2', LOSE), ...mu('C1 v C2', 'C1', 'C2', LOSE),
  ...mu('D1 v D2', 'D1', 'D2', WIN)];
// Round 2 bracket 1 (A, B, C): A1 and C2 typed in, B's slot not yet; A1 beat C2, the rest unplayed.
const ROUND2 = () => [...mu('RR2-A v RR2-B', 'RR2-A1', 'RR2-B', null), ...mu('RR2-A v RR2-C', 'RR2-A1', 'RR2-C2', WIN),
  ...mu('RR2-B v RR2-C', 'RR2-B', 'RR2-C2', null), ...mu('RR2-D v RR2-E', 'RR2-D1', 'RR2-E', null)];
const SEMIS = typed => mu('SF-1 v SF-2', typed ? 'SF-A1' : 'SF-1', 'SF-2', null);

const STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2'].map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const SEED_LABELS = { 'RR2-A': 'Winner of A', 'RR2-B': 'Winner of B', 'RR2-C': 'Winner of C', 'RR2-E': 'Winner of E', 'SF-1': 'Winner of Bracket 1', 'SF-2': 'Winner of Bracket 2' };
const event = (extra = {}) => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B', 'C'], 2: ['D', 'E', 'F', 'G'] }, display: { seedLabels: SEED_LABELS }, days: {}, ...extra } } }, 'e');
const modelOf = (rows, ev = event()) => buildDayModel(ev, { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: STANDINGS }] }, { alwaysLive: true });

test('matchUpSlots and round2LetterOf read a Round 2 side\'s slot', () => {
  assert.deepEqual(matchUpSlots('RR2-A v RR2-B'), ['RR2-A', 'RR2-B']);
  assert.deepEqual(matchUpSlots('nonsense'), [null, null]);
  const rowByCode = new Map([['A3', { teamCode: 'A3', bracket: 'A' }]]);
  assert.equal(round2LetterOf('RR2-A3', rowByCode, 'RR2-A'), 'A');
  assert.equal(round2LetterOf('RR2-A3', rowByCode, null), 'A', 'by the typed team\'s Round 1 bracket');
  assert.equal(round2LetterOf('RR2-B', rowByCode, null), 'B', 'by a one-letter slot');
});

test('a Round 2 matchup is in the stage RR2 with its Round 2 bracket as its group', () => {
  const m = modelOf([...ROUND1(), ...ROUND2()]);
  const r2 = m.team.matchups.filter(x => x.stage === 'RR2');
  assert.equal(r2.length, 4);
  assert.deepEqual(r2.map(x => x.group), [1, 1, 1, 2]);
});

test('Round 2\'s brackets: seats in letter order, typed or not, its matchups and the semifinal slot it feeds', () => {
  const m = modelOf([...ROUND1(), ...ROUND2(), ...SEMIS(false)]);
  const [b1, b2] = m.team.round2;
  assert.equal(b1.bracket, 1);
  assert.deepEqual(b1.from, ['A', 'B', 'C']);
  assert.deepEqual(b1.rows.map(r => [r.teamCode, r.slot, r.team, r.teamName]),
    [['RR2-A1', 'RR2-A', 'A1', 'Team A1'], ['RR2-B', 'RR2-B', null, ''], ['RR2-C2', 'RR2-C', 'C2', 'Team C2']]);
  assert.equal(b1.matchups.length, 3);
  assert.deepEqual(b1.next, { slot: 'SF-1', side: 'SF-1', team: null });
  assert.equal(b2.bracket, 2);
  assert.deepEqual(b2.rows.map(r => r.teamCode), ['RR2-D1', 'RR2-E']);
  assert.deepEqual(modelOf([...ROUND1(), ...ROUND2(), ...SEMIS(true)]).team.round2[0].next, { slot: 'SF-1', side: 'SF-A1', team: 'A1' });
});

test('slotSide finds a slot by the matchUp that names it', () => {
  const m = modelOf([...ROUND1(), ...SEMIS(true)]);
  assert.deepEqual(slotSide(m.team.matchups, 'SF-2', m.team.rowByCode), { side: 'SF-2', team: null });
  assert.equal(slotSide(m.team.matchups, 'SF-9', m.team.rowByCode), null);
});

test('Round 2\'s standings: its own records and ranking; Round 1\'s tables untouched by its matches', () => {
  const m = modelOf([...ROUND1(), ...ROUND2()]);
  const b1 = m.team.round2[0];
  const recs = teamBracketRecords(b1.matchups);
  assert.deepEqual([recs.get('RR2-A1').muWon, recs.get('RR2-C2').muLost], [1, 1]);
  assert.deepEqual(rankInterClub(b1.rows, b1.matchups).map(r => r.teamCode), ['RR2-A1', 'RR2-B', 'RR2-C2']);
  const r1 = teamBracketRecords(bracketMatchups(m.team.matchups, 'A'));
  assert.deepEqual([r1.get('A1').muWon, r1.get('A1').won, r1.get('A1').pf], [1, 3, 33], 'Round 1 counts Round 1 only');
  assert.equal(r1.has('RR2-A1'), false);
});

test('an event without round2, or a day without Round 2 matchups, has no Round 2 brackets', () => {
  assert.deepEqual(modelOf([...ROUND1(), ...ROUND2()], event({ round2: undefined })).team.round2, []);
  assert.deepEqual(modelOf(ROUND1()).team.round2, []);
  const plain = T.buildTeamData([], []);
  assert.deepEqual(plain.round2, []);
});

// ---- the views ---------------------------------------------------------------------------------------------------

test('Standings keep Round 1 and Round 2 apart: two sections, Round 2\'s tables by bracket number', () => {
  const m = modelOf([...ROUND1(), ...ROUND2(), ...SEMIS(false)]);
  const html = teamStandingsHTML(m, {});
  const titles = [...html.matchAll(/<h2 class="section-title">([^<]+)<\/h2>/g)].map(x => x[1]);
  assert.deepEqual(titles.slice(0, 3), ['Round 1', 'Round 2', 'Playoffs']);
  const round2 = html.slice(html.indexOf('>Round 2<'), html.indexOf('>Playoffs<'));
  assert.match(round2, /<h3 class="group-title">Bracket 1/);
  assert.match(round2, /<h3 class="group-title">Bracket 2/);
  assert.match(round2, /Winner of B · TBD/, 'an untyped seat reads its placeholder');
  assert.match(round2, /<td class="tm">(?:<[^>]+>)*Team A1[\s\S]*?<td class="num">1–0<\/td>\s*<td class="num">3–0<\/td>/);
  const round1 = html.slice(html.indexOf('>Round 1<'), html.indexOf('>Round 2<'));
  assert.doesNotMatch(round1, /RR2|Winner of/);
  assert.match(round1, /<td class="tm">(?:<[^>]+>)*Team A1[\s\S]*?<td class="num">1–0<\/td>\s*<td class="num">3–0<\/td>\s*<td class="num">33<\/td>/);
  // Bracket matchups: Round 2's under their own headings.
  assert.match(html, /data-tm-group="R2-1"[\s\S]*?Round 2 · Bracket 1/);
});

test('a Round 2 bracket\'s team that is in its semifinal slot reads Advances there', () => {
  const html = teamStandingsHTML(modelOf([...ROUND1(), ...ROUND2(), ...SEMIS(true)]), {});
  const round2 = html.slice(html.indexOf('>Round 2<'), html.indexOf('>Playoffs<'));
  assert.match(round2, /<tr class="gt-row--adv">\s*<td class="rk">\d*<\/td>\s*<td class="tm">(?:<[^>]+>)*Team A1<\/span>(?:<[^>]+>[^<]*)*?<span class="gt-flag">Advances<\/span><\/td>/);
  assert.equal((round2.match(/gt-row--adv/g) || []).length, 1);
  assert.equal((round2.match(/<span class="gt-legend-item gt-legend-item--adv">Advances<\/span>/g) || []).length, 1, 'its key, under its table');
});

test('a Round 2 matchup card and Live Matches row name Round 2 and the bracket', () => {
  const m = modelOf([...ROUND1(), ...ROUND2()]);
  const r2 = m.team.matchups.find(x => x.stage === 'RR2');
  assert.match(matchupCardHTML(m, r2, {}), /<span class="tm-stage">Round 2 · Bracket 1<\/span>/);
  assert.match(liveRowHTML(m, 'Court 1', r2.matches[0]), /Round 2 · Bracket 1 · WD|Round 2 · Bracket 1 · /);
  const r1 = m.team.matchups.find(x => x.stage === null);
  assert.match(matchupCardHTML(m, r1, {}), /<span class="tm-stage">Bracket A<\/span>/);
});

test('an event without Round 2 keeps its one Brackets section', () => {
  const m = modelOf(ROUND1(), event({ round2: undefined }));
  const titles = [...teamStandingsHTML(m, {}).matchAll(/<h2 class="section-title">([^<]+)<\/h2>/g)].map(x => x[1]);
  assert.equal(titles[0], 'Brackets');
  assert.equal(titles.includes('Round 2'), false);
});
