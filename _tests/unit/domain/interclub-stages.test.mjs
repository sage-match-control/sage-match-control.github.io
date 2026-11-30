// A team day's stages (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.4, §6.6, §7.10): the
// Hub's Standings tabs and their dropdown for each day, the stage a day or a division is in, where a bracket's
// teams go, and a team's path for Match Finder's summary card (its status in each state and its Progression).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import {
  standingsStructure, dayStage, divisionStage, autoStandingsView, resolveStandingsView, autoSignature,
  bracketAdvance, teamPath, courtsText,
} from '../../../lib/v1/domain/team-stages.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
// A matchup's matches: pairs ['1', '2', '3'] (or Prime's ['1', '2', 'TB']), scores [[a, b] per match] or null,
// live: the match indexes on a court now.
const mu = (matchUp, x, y, scores, { pairs = ['1', '2', '3'], live = [], time = '9:00 AM' } = {}) => pairs.map((p, i) => {
  num++;
  const [a, b] = scores && scores[i] ? scores[i] : [null, null];
  return `${num},${matchUp},${live.includes(i) ? `Court ${i + 1}` : ''},${time},Court ${i + 1},${x}_${p},p${num},q${num},${a ?? ''},${y}_${p},r${num},s${num},${b ?? ''}`;
});
const WIN = [[11, 3], [11, 4], [11, 5]];
const WIN21 = [[11, 3], [4, 11], [11, 5]];
const LOSE = [[3, 11], [4, 11], [5, 11]];

const CHOICE = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2'];
const DAY1_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...CHOICE.map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const DAY1_LABELS = { 'RR2-A': 'Winner of A', 'RR2-B': 'Winner of B', 'RR2-C': 'Winner of C', 'RR2-D': 'Winner of D',
  'SF-1': 'Winner of Bracket 1', 'SF-2': 'Winner of Bracket 2', 'Fi-1': 'Winner of SF1', 'Fi-2': 'Winner of SF2', 'Br-1': 'Loser of SF1', 'Br-2': 'Loser of SF2' };
const day1Event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B'], 2: ['C', 'D'] }, display: { seedLabels: DAY1_LABELS }, days: {} } } }, 'e');
const modelOf = (ev, standings, rows, { live = true } = {}) => buildDayModel(ev, { key: 'd' },
  { isLive: live, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: standings }] },
  live ? { alwaysLive: true } : { now: 0 });

/**
 * Day 1 in a given state. `typed` names the teams typed into the slots; `scores` each stage's results.
 *   r1   Round 1: A1 beats A2, B1 beats B2, C2 beats C1, D1 beats D2 (null: unplayed)
 *   r2   Round 2: RR2-A v RR2-B and RR2-C v RR2-D (sides typed when r1 is played)
 *   sf   SF-1 v SF-2; fi, br the medal matchups
 */
function day1({ r1 = null, r2 = null, sf = null, fi = null, br = null, live = null } = {}){
  num = 0;
  const L = (k) => (live === k ? { live: [0] } : {});
  const t = (slot, team) => team ? `${slot.split('-')[0]}-${team}` : slot;
  const r2Typed = !!r1, sfTyped = !!r2, medalTyped = !!sf;
  return [
    ...mu('A1 v A2', 'A1', 'A2', r1 && WIN, L('A')), ...mu('B1 v B2', 'B1', 'B2', r1 && WIN),
    ...mu('C1 v C2', 'C1', 'C2', r1 && LOSE), ...mu('D1 v D2', 'D1', 'D2', r1 && WIN),
    ...mu('RR2-A v RR2-B', t('RR2-A', r2Typed && 'A1'), t('RR2-B', r2Typed && 'B1'), r2 && WIN21, { ...L('R2'), time: '11:00 AM' }),
    ...mu('RR2-C v RR2-D', t('RR2-C', r2Typed && 'C2'), t('RR2-D', r2Typed && 'D1'), r2 && LOSE, { time: '11:00 AM' }),
    ...mu('SF-1 v SF-2', t('SF-1', sfTyped && 'A1'), t('SF-2', sfTyped && 'D1'), sf && WIN21, { time: '1:00 PM' }),
    ...mu('Br-1 v Br-2', t('Br-1', medalTyped && 'D1'), t('Br-2', medalTyped && 'B1'), br && WIN, { time: '2:00 PM' }),
    ...mu('Fi-1 v Fi-2', t('Fi-1', medalTyped && 'A1'), t('Fi-2', medalTyped && 'C2'), fi && WIN, { ...L('Fi'), time: '2:00 PM' }),
  ];
}
const day1Model = (state, opts) => modelOf(day1Event(), DAY1_STANDINGS, day1(state), opts);

// Day 2: Select brackets A and B (two teams each) feeding the quarterfinals; Prime's one bracket feeding SF-P1..4.
const DAY2_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Select A1,0,0,-,A,Select', 'SA2,Select A2,0,0,-,A,Select', 'SB1,Select B1,0,0,-,B,Select', 'SB2,Select B2,0,0,-,B,Select',
  'PA,Prime A,0,0,-,Prime,Prime', 'PB,Prime B,0,0,-,Prime,Prime', 'PC,Prime C,0,0,-,Prime,Prime', 'PD,Prime D,0,0,-,Prime,Prime'].join(NL);
const day2Event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  divisions: { Select: '#3E5C76', Prime: '#8E3B46' }, display: { seedLabels: { 'QF-1A': '1st of A', 'QF-2B': '2nd of B', 'QF-1B': '1st of B', 'QF-2A': '2nd of A', 'SF-P1': 'Seed 1', 'SF-P4': 'Seed 4', 'SF-P2': 'Seed 2', 'SF-P3': 'Seed 3' } }, days: {} } } }, 'e');
const PRIME = { pairs: ['1', '2', 'TB'] };
function day2({ select = false, prime = false } = {}){
  num = 0;
  return [
    ...mu('SA1 v SA2', 'SA1', 'SA2', select && WIN), ...mu('SB1 v SB2', 'SB1', 'SB2', select && WIN),
    ...mu('QF-1A v QF-2B', select ? 'QF-SA1' : 'QF-1A', select ? 'QF-SB2' : 'QF-2B', null),
    ...mu('QF-1B v QF-2A', select ? 'QF-SB1' : 'QF-1B', select ? 'QF-SA2' : 'QF-2A', null),
    ...mu('PA v PB', 'PA', 'PB', prime && [[11, 3], [11, 4]], PRIME), ...mu('PC v PD', 'PC', 'PD', prime && [[11, 3], [11, 4]], PRIME),
    ...mu('PA v PC', 'PA', 'PC', prime && [[11, 3], [11, 4]], PRIME), ...mu('PB v PD', 'PB', 'PD', prime && [[11, 3], [11, 4]], PRIME),
    ...mu('SF-P1 v SF-P4', 'SF-P1', 'SF-P4', null, PRIME), ...mu('SF-P2 v SF-P3', 'SF-P2', 'SF-P3', null, PRIME),
  ];
}
const day2Model = state => modelOf(day2Event(), DAY2_STANDINGS, day2(state));

// ---- the tabs and their dropdown ----

test('Day 1 (a second round robin): tabs Round 1 · Round 2 · Playoffs, a Bracket dropdown on the first two', () => {
  const s = standingsStructure(day1Model({}));
  assert.equal(s.kind, 'rounds');
  assert.equal(s.label, 'Bracket');
  assert.deepEqual(s.tabs.map(t => [t.key, t.label]), [['round1', 'Round 1'], ['round2', 'Round 2'], ['playoffs', 'Playoffs']]);
  assert.deepEqual(s.tabs[0].choices.map(c => c.label), ['All brackets', 'Bracket A', 'Bracket B', 'Bracket C', 'Bracket D']);
  assert.deepEqual(s.tabs[1].choices.map(c => [c.key, c.label]), [['all', 'All brackets'], ['1', 'Bracket 1'], ['2', 'Bracket 2']]);
  assert.deepEqual(s.tabs[2].choices, [], 'the Playoffs tab has no dropdown');
});

test('Day 2 (two divisions): a tab per division; Select picks a bracket or its playoffs, Prime its eliminations or playoffs', () => {
  const s = standingsStructure(day2Model({}));
  assert.equal(s.kind, 'divisions');
  assert.deepEqual(s.tabs.map(t => t.key), ['Select', 'Prime']);
  assert.deepEqual(s.tabs[0].choices.map(c => c.label), ['All brackets', 'Bracket A', 'Bracket B', 'Playoffs']);
  assert.deepEqual(s.tabs[1].choices.map(c => [c.key, c.label]), [['eliminations', 'Eliminations'], ['playoffs', 'Playoffs']]);
});

test('a past team event (one group stage, no divisions) has no tabs', () => {
  num = 0;
  const ev = eventConfigFrom({ events: { e: { type: 'team', days: {} } } }, 'e');
  const standings = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket', 'A,Aces,0,0,-,1', 'B,Bolts,0,0,-,1'].join(NL);
  assert.equal(standingsStructure(modelOf(ev, standings, mu('A v B', 'A', 'B', WIN))), null);
});

// ---- the stage in play ----

test('a day of rounds moves Round 1 → Round 2 → Playoffs as each round\'s last matchup is played', () => {
  assert.equal(dayStage(day1Model({})), 'round1');
  assert.equal(dayStage(day1Model({ r1: true })), 'round2');
  assert.equal(dayStage(day1Model({ r1: true, r2: true })), 'playoffs');
  assert.equal(dayStage(day1Model({ r1: true }, { live: false })), 'round1', 'Round 1 before the day goes live');
});

test('a division moves from its group stage to its playoffs on its own', () => {
  assert.equal(divisionStage(day2Model({}), 'Select'), 'groups');
  assert.equal(divisionStage(day2Model({}), 'Prime'), 'eliminations');
  const m = day2Model({ select: true });
  assert.equal(divisionStage(m, 'Select'), 'playoffs');
  assert.equal(divisionStage(m, 'Prime'), 'eliminations', 'Prime is still in its eliminations');
  assert.equal(divisionStage(day2Model({ prime: true }), 'Prime'), 'playoffs', 'deciders a 2–0 made unnecessary hold nothing back');
});

test('the Standings open on the round in play, then keep the reader\'s choice while the play stays there', () => {
  const m = day1Model({ r1: true });
  const s = standingsStructure(m);
  assert.deepEqual(autoStandingsView(m, s), { tab: 'round2', choice: 'all' });
  const saved = { tab: 'round1', choice: 'B', auto: autoSignature(m, s, 'round1') };
  assert.deepEqual(resolveStandingsView(s, saved, m), { tab: 'round1', choice: 'B' }, 'the saved choice, at the same stage');
  const later = day1Model({ r1: true, r2: true });
  assert.deepEqual(resolveStandingsView(standingsStructure(later), saved, later), { tab: 'playoffs', choice: null }, 'the play moved on');
  assert.deepEqual(resolveStandingsView(s, { tab: 'nope', choice: 'x', auto: 'round2' }, m), { tab: 'round2', choice: 'all' });
  assert.deepEqual(resolveStandingsView(s, { tab: 'round1', choice: 'Z', auto: 'round2' }, m), { tab: 'round1', choice: 'all' }, 'an unknown bracket falls back to All');
});

test('Day 2 opens on Select at its stage; a saved Prime tab keeps Prime', () => {
  const m = day2Model({ select: true });
  const s = standingsStructure(m);
  assert.deepEqual(autoStandingsView(m, s), { tab: 'Select', choice: 'playoffs' });
  assert.deepEqual(resolveStandingsView(s, { tab: 'Prime', choice: 'playoffs', auto: 'playoffs' }, m), { tab: 'Prime', choice: 'eliminations' },
    'saved at Prime\'s playoffs, but Prime is in its eliminations now');
});

// ---- where a bracket's teams go ----

test('where a bracket\'s winner goes: Round 1 to its Round 2 bracket, Round 2 to the semifinals', () => {
  const m = day1Model({ r1: true });
  const a = bracketAdvance(m, 'round1', 'A');
  assert.equal(a.text, 'The winner goes to Round 2 · Bracket 1');
  assert.deepEqual(a.slots.map(x => [x.slot, x.label, x.team]), [['RR2-A', 'Winner of A', 'A1']]);
  const r2 = bracketAdvance(day1Model({}), 'round2', 1);
  assert.equal(r2.text, 'The winner goes to the Semifinals');
  assert.deepEqual(r2.slots.map(x => [x.slot, x.team]), [['SF-1', null]]);
});

test('where a division\'s teams go: Select\'s top 2 to the quarterfinals, Prime\'s top 4 to the semifinals', () => {
  const m = day2Model({ select: true });
  const a = bracketAdvance(m, 'groups', 'A', 'Select');
  assert.equal(a.text, 'The top 2 go to the Quarterfinals');
  assert.deepEqual(a.slots.map(x => [x.slot, x.label, x.team]), [['QF-1A', '1st of A', 'SA1'], ['QF-2A', '2nd of A', 'SA2']]);
  const p = bracketAdvance(m, 'eliminations', 'Prime', 'Prime');
  assert.equal(p.text, 'The top 4 go to the Semifinals');
  assert.deepEqual(p.slots.map(x => x.slot), ['SF-P1', 'SF-P2', 'SF-P3', 'SF-P4']);
});

// ---- a team's path (the summary card) ----

test('the card before a match is played: no status, the next matchup, a not-started Progression row', () => {
  const p = teamPath(day1Model({}), 'A1');
  assert.equal(p.status, null);
  assert.equal(p.now.kind, 'next');
  assert.equal(p.now.opponent, 'Team A2');
  assert.equal(p.now.when, '9:00 AM · Courts 1–3');
  assert.deepEqual(p.rounds, [{ name: 'Round 1 · Bracket A', text: '2 teams · not started', state: 'upcoming', tab: 'round1', choice: 'A' }]);
});

test('the card while a match is on court: Playing now, with the court and the matchup score', () => {
  num = 0;
  const rows = [...mu('A1 v A2', 'A1', 'A2', [[11, 4]], { live: [1] }), ...day1({}).slice(3)];
  const p = teamPath(modelOf(day1Event(), DAY1_STANDINGS, rows), 'A1');
  assert.deepEqual(p.status, { text: 'Playing now', kind: 'live' });
  assert.equal(p.now.kind, 'live');
  assert.equal(p.now.when, 'Court 2');
  assert.equal(p.now.score, '1–0');
});

test('the card in Round 2: In Round 2, its rank there, Round 1 finished and into Round 2', () => {
  const p = teamPath(day1Model({ r1: true }), 'A1');
  assert.deepEqual(p.status, { text: 'In Round 2', kind: 'in' });
  assert.equal(p.standing.label, 'Round 2 · Bracket 1');
  assert.deepEqual([p.standing.tab, p.standing.choice], ['round2', '1']);
  assert.deepEqual(p.rounds.map(r => [r.name, r.text, r.state]), [
    ['Round 1 · Bracket A', 'Finished 1st of 2 · into Round 2', 'won'],
    ['Round 2 · Bracket 1', '2 teams · not started', 'upcoming'],
  ]);
});

test('the card of a team out after Round 1: Did not advance', () => {
  const p = teamPath(day1Model({ r1: true }), 'A2');
  assert.deepEqual(p.status, { text: 'Did not advance', kind: 'out' });
  assert.deepEqual(p.rounds, [{ name: 'Round 1 · Bracket A', text: 'Finished 2nd of 2', state: 'lost', tab: 'round1', choice: 'A' }]);
  assert.equal(p.now, null, 'nothing left to play');
});

test('the champions\' card: a Progression row per stage, each linking to its place in Standings', () => {
  const p = teamPath(day1Model({ r1: true, r2: true, sf: true, fi: true, br: true }), 'A1');
  assert.deepEqual(p.status, { text: 'Champions', kind: 'gold' });
  assert.deepEqual(p.rounds.map(r => [r.name, r.opponent || '', r.text, r.state, r.tab, r.choice]), [
    ['Round 1 · Bracket A', '', 'Finished 1st of 2 · into Round 2', 'won', 'round1', 'A'],
    ['Round 2 · Bracket 1', '', 'Finished 1st of 2 · into the Semifinals', 'won', 'round2', '1'],
    ['Semifinal', 'Team D1', 'Won 2–1', 'won', 'playoffs', null],
    ['Gold', 'Team C2', 'Won 3–0', 'won', 'playoffs', null],
  ]);
  assert.deepEqual(teamPath(day1Model({ r1: true, r2: true, sf: true, fi: true, br: true }), 'C2').status, { text: 'Runners-up', kind: 'silver' });
  assert.deepEqual(teamPath(day1Model({ r1: true, r2: true, sf: true, fi: true, br: true }), 'D1').status, { text: 'Bronze medal', kind: 'bronze' });
  assert.deepEqual(teamPath(day1Model({ r1: true, r2: true, sf: true }), 'A1').status, { text: 'In the Gold match', kind: 'in' });
});

test('a Prime team\'s card: its division, match points in its record, the eliminations row linking to Prime', () => {
  const p = teamPath(day2Model({ prime: true }), 'PA');
  assert.equal(p.division, 'Prime');
  assert.equal(p.prime, true);
  assert.equal(p.standing.label, 'Eliminations');
  assert.equal(p.standing.rec.matchPoints, 6, 'two 2–0 wins, 3 match points each');
  assert.deepEqual([p.standing.tab, p.standing.choice], ['Prime', 'eliminations']);
  assert.equal(p.rounds[0].text, 'Finished 1st of 4');
});

test('courts as one line', () => {
  assert.equal(courtsText(['Court 3']), 'Court 3');
  assert.equal(courtsText(['Court 1', 'Court 2', 'Court 3']), 'Courts 1–3');
  assert.equal(courtsText(['Court 2', 'Court 5']), 'Courts 2, 5');
});
