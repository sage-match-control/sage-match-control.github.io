// Mission Control's Bracket progress card and Wall screens tile (sage-docs/docs/specs/.../
// pampanga-interclub-year-end-2026-spec.md §6.5, §6.6, §7.12): a row per bracket of the round the standings wall
// shows, its progress, who won and the slot to type them into, Tied where the organiser decides; and the §6.1 links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { wallStandingsPlan } from '../../../lib/v1/domain/team-wall.js';
import { bracketProgress, bracketProgressRows, wallScreenLinks } from '../../../lib/v1/domain/bracket-progress.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
const mu = (matchUp, x, y, scores, { pairs = ['1', '2', '3'] } = {}) => pairs.map((p, i) => {
  num++;
  const [a, b] = scores && scores[i] ? scores[i] : [null, null];
  return `${num},${matchUp},,9:00 AM,Court ${i + 1},${x}_${p},p${num},q${num},${a ?? ''},${y}_${p},r${num},s${num},${b ?? ''}`;
});
const WIN = [[11, 3], [11, 4], [11, 5]];
const WIN21 = [[11, 3], [4, 11], [11, 5]];
const ONE = [[11, 3]];
const PAIRS = { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } };
const modelOf = (ev, standings, rows) => buildDayModel(ev, { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: standings }] }, { alwaysLive: true });

// ---- Day 1: Round 1 brackets A (three teams) and B (two), Round 2 bracket 1, the semifinal, Gold and Bronze ----
const D1_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...['A1', 'A2', 'A3', 'B1', 'B2'].map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const d1Event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B'] }, display: { pairs: PAIRS }, days: {} } } }, 'e');

function day1({ a = null, b = null, rr2a = 'RR2-A', rr2b = 'RR2-B', r2 = null, sf1 = 'SF-1', sf2 = 'SF-2', sf = null, fi = null, fiCodes = ['Fi-1', 'Fi-2'], brCodes = ['Br-1', 'Br-2'] } = {}){
  num = 0;
  const circle = a === 'circle';
  return modelOf(d1Event(), D1_STANDINGS, [
    ...mu('A1 v A2', 'A1', 'A2', a && (circle ? WIN21 : WIN)),
    ...mu('A2 v A3', 'A2', 'A3', a === 'part' ? null : a && (circle ? WIN21 : WIN)),
    ...mu('A3 v A1', 'A3', 'A1', a === 'part' ? null : a && (circle ? WIN21 : [[3, 11], [4, 11], [5, 11]])),
    ...mu('B1 v B2', 'B1', 'B2', b && WIN),
    ...mu('RR2-A v RR2-B', rr2a, rr2b, r2),
    ...mu('SF-1 v SF-2', sf1, sf2, sf),
    ...mu('Br-1 v Br-2', brCodes[0], brCodes[1], null),
    ...mu('Fi-1 v Fi-2', fiCodes[0], fiCodes[1], fi),
  ]);
}

test('a bracket being played shows how many of its matchups are settled; one not started reads 0 of n', () => {
  const rows = bracketProgressRows(day1({ a: 'part' }), 'round1');
  assert.deepEqual(rows.map(r => [r.label, r.state, r.done, r.total, r.text]), [
    ['A', 'playing', 1, 3, '1 of 3 matchups'],
    ['B', 'not-started', 0, 1, '0 of 1 matchups'],
  ]);
});

test('a finished bracket names its winner: ✓ once its Round 2 slot holds the team, else amber with the code to type', () => {
  const rows = bracketProgressRows(day1({ a: 'won', b: 'won', rr2a: 'RR2-A1' }), 'round1');
  assert.equal(rows[0].state, 'in');
  assert.equal(rows[0].text, 'Team A1 won · in RR2-A ✓');
  assert.equal(rows[1].state, 'type');
  assert.equal(rows[1].text, 'Team B1 won · type B1 into RR2-B');
  assert.deepEqual(rows[1].moves.map(m => [m.team, m.slot, m.filled]), [['B1', 'RR2-B', false]]);
  assert.equal(rows[1].doneKey, 'R1-B:B1>RR2-B', 'the Done tick is kept for this team and slot only');
  assert.equal(rows[1].tickedText, 'Team B1 won · B1 into RR2-B, ticked off', 'what the row reads once the desk ticks Done');
});

test('a slot holding another team asks again, saying what it holds', () => {
  const row = bracketProgressRows(day1({ a: 'won', b: 'won', rr2b: 'RR2-B2' }), 'round1')[1];
  assert.equal(row.state, 'type');
  assert.equal(row.text, 'Team B1 won · type B1 into RR2-B (it holds B2)');
});

test('three teams still level read Tied for the tiebreaker match, until the organiser types who goes through', () => {
  const tied = bracketProgressRows(day1({ a: 'circle' }), 'round1')[0];
  assert.equal(tied.state, 'tie');
  assert.deepEqual([...tied.tied].sort(), ['A1', 'A2', 'A3']);
  assert.match(tied.text, /^Tied: A\d, A\d, A\d · tiebreaker match$/);
  const typed = bracketProgressRows(day1({ a: 'circle', rr2a: 'RR2-A2' }), 'round1')[0];
  assert.equal(typed.state, 'in');
  assert.equal(typed.text, 'A2 · in RR2-A ✓');
});

test('Round 2: a finished bracket\'s winner goes to its semifinal slot', () => {
  const m = day1({ a: 'won', b: 'won', rr2a: 'RR2-A1', rr2b: 'RR2-B1', r2: WIN });
  const rows = bracketProgressRows(m, 'round2');
  assert.deepEqual(rows.map(r => [r.label, r.state, r.text]), [['1', 'type', 'Team A1 won · type A1 into SF-1']]);
  const typed = bracketProgressRows(day1({ a: 'won', b: 'won', rr2a: 'RR2-A1', rr2b: 'RR2-B1', r2: WIN, sf1: 'SF-A1' }), 'round2');
  assert.equal(typed[0].text, 'Team A1 won · in SF-1 ✓');
});

test('Playoffs: a semifinal\'s winner goes to Gold and its loser to Bronze; Gold and Bronze name their winners', () => {
  const live = bracketProgressRows(day1({ sf1: 'SF-A1', sf2: 'SF-B1', sf: ONE }), 'playoffs');
  assert.deepEqual(live.map(r => [r.label, r.state, r.text]), [
    ['SF', 'playing', '1 of 3 matches'], ['Gold', 'not-started', '0 of 3 matches'], ['Bronze', 'not-started', '0 of 3 matches'],
  ]);
  const won = bracketProgressRows(day1({ sf1: 'SF-A1', sf2: 'SF-B1', sf: WIN }), 'playoffs')[0];
  assert.equal(won.text, 'Team A1 won · type A1 into Fi-1 and B1 into Br-1');
  const half = bracketProgressRows(day1({ sf1: 'SF-A1', sf2: 'SF-B1', sf: WIN, fiCodes: ['Fi-A1', 'Fi-2'] }), 'playoffs')[0];
  assert.equal(half.text, 'Team A1 won · type B1 into Br-1', 'only the move still to make');
  const all = bracketProgressRows(day1({ sf1: 'SF-A1', sf2: 'SF-B1', sf: WIN, fiCodes: ['Fi-A1', 'Fi-2'], brCodes: ['Br-B1', 'Br-2'], fi: WIN }), 'playoffs');
  assert.equal(all[0].text, 'Team A1 won · in Fi-1 and Br-1 ✓');
  assert.equal(all[1].text, 'Team A1 won Gold');
});

// ---- Day 2: Select's bracket A (three teams, top 2 to the quarterfinals) and Prime's one bracket ----
const D2_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Select A1,0,0,-,A,Select', 'SA2,Select A2,0,0,-,A,Select', 'SA3,Select A3,0,0,-,A,Select',
  'SB1,Select B1,0,0,-,B,Select', 'SB2,Select B2,0,0,-,B,Select',
  'PA,Prime A,0,0,-,Prime,Prime', 'PB,Prime B,0,0,-,Prime,Prime', 'PC,Prime C,0,0,-,Prime,Prime', 'PD,Prime D,0,0,-,Prime,Prime'].join(NL);
const PRIME = { pairs: ['1', '2', 'TB'] };
function day2({ select = false, prime = false, qf = 'QF-1A' } = {}){
  num = 0;
  return modelOf(eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential', display: { pairs: PAIRS }, days: {} } } }, 'e'), D2_STANDINGS, [
    ...mu('SA1 v SA2', 'SA1', 'SA2', select && WIN), ...mu('SA2 v SA3', 'SA2', 'SA3', select && WIN), ...mu('SA1 v SA3', 'SA1', 'SA3', select && WIN),
    ...mu('SB1 v SB2', 'SB1', 'SB2', null),
    ...mu('QF-1A v QF-2B', qf, 'QF-2B', null), ...mu('QF-1B v QF-2A', 'QF-1B', 'QF-2A', null),
    ...mu('PA v PB', 'PA', 'PB', prime && [[11, 3], [11, 4]], PRIME), ...mu('PC v PD', 'PC', 'PD', null, PRIME),
    ...mu('SF-P1 v SF-P4', 'SF-P1', 'SF-P4', null, PRIME), ...mu('SF-P2 v SF-P3', 'SF-P2', 'SF-P3', null, PRIME),
  ]);
}

test('Select\'s finished bracket names its top two and both quarterfinal slots to type', () => {
  const rows = bracketProgressRows(day2({ select: true }), 'groups', 'Select');
  assert.deepEqual(rows.map(r => r.label), ['A', 'B']);
  assert.equal(rows[0].text, 'Select A1 and Select A2 finished top 2 · type SA1 into QF-1A and SA2 into QF-2A');
  assert.equal(bracketProgressRows(day2({ select: true, qf: 'QF-SA1' }), 'groups', 'Select')[0].text,
    'Select A1 and Select A2 finished top 2 · type SA2 into QF-2A');
});

test('Prime\'s eliminations are one row', () => {
  const rows = bracketProgressRows(day2({ prime: true }), 'eliminations', 'Prime');
  assert.deepEqual(rows.map(r => [r.label, r.state, r.text]), [['Prime', 'playing', '1 of 2 matchups']]);
});

test('the card follows the standings wall: one section on Day 1, one per half on Day 2', () => {
  const d1 = bracketProgress(day1({ a: 'part' }), wallStandingsPlan(day1({ a: 'part' })));
  assert.deepEqual(d1.map(s => [s.division, s.view, s.title, s.rows.length]), [[null, 'round1', 'Round 1', 2]]);
  const m2 = day2({ select: true });
  const d2 = bracketProgress(m2, wallStandingsPlan(m2));
  assert.deepEqual(d2.map(s => [s.division, s.view, s.title]), [['Select', 'groups', 'Select · Groups'], ['Prime', 'eliminations', 'Prime · Eliminations']]);
  assert.equal(bracketProgress(m2, null), null);
});

test('Wall screens: the §6.1 links for the day', () => {
  assert.deepEqual(wallScreenLinks('/events/pampanga-interclub-2026/', 'pampanga-interclub-day1', 18).map(l => l.href), [
    '/events/pampanga-interclub-2026/schedule.html?day=pampanga-interclub-day1&courts=1-12&wall=1',
    '/events/pampanga-interclub-2026/schedule.html?day=pampanga-interclub-day1&courts=13-18&wall=1',
    '/events/pampanga-interclub-2026/index.html?wall=live',
    '/events/pampanga-interclub-2026/index.html?wall=standings',
    '/events/pampanga-interclub-2026/schedule.html?day=pampanga-interclub-day1&halves=1&staff=1',
  ]);
});

test('Wall screens: for a day that is not today, the Hub walls carry &day= too, so a dry run shows that day', () => {
  const hrefs = wallScreenLinks('/events/pampanga-interclub-2026/', 'pampanga-interclub-day2', 18, { pinDay: true }).map(l => l.href);
  assert.deepEqual(hrefs.slice(2, 4), [
    '/events/pampanga-interclub-2026/index.html?day=pampanga-interclub-day2&wall=live',
    '/events/pampanga-interclub-2026/index.html?day=pampanga-interclub-day2&wall=standings',
  ]);
  assert.equal(hrefs[0], '/events/pampanga-interclub-2026/schedule.html?day=pampanga-interclub-day2&courts=1-12&wall=1', 'the schedule links are unchanged');
  assert.deepEqual(wallScreenLinks('/e/', 'd', 18, { pinDay: false }).slice(2, 4).map(l => l.href), ['/e/index.html?wall=live', '/e/index.html?wall=standings'], "today's links follow the date");
});
