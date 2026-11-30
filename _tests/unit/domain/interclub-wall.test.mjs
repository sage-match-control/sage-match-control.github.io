// The Hub's crowd walls (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.2, §6.6, §7.11): the
// stage each half shows by itself and the links that fix it, the courts in two columns, and the playoff tree's slots
// and lines for a part-played playoff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { wallStandingsPlan, wallCourts, playoffTree, treeBox, standingsTvRows, wallDayIndex } from '../../../lib/v1/domain/team-wall.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
const mu = (matchUp, x, y, scores, { pairs = ['1', '2', '3'], live = [], courts = [1, 2, 3] } = {}) => pairs.map((p, i) => {
  num++;
  const [a, b] = scores && scores[i] ? scores[i] : [null, null];
  return `${num},${matchUp},${live.includes(i) ? `Court ${courts[i]}` : ''},9:00 AM,Court ${courts[i]},${x}_${p},p${num},q${num},${a ?? ''},${y}_${p},r${num},s${num},${b ?? ''}`;
});
const params = q => new URLSearchParams(q);
const WIN = [[11, 3], [11, 4], [11, 5]];
const WIN21 = [[11, 3], [4, 11], [11, 5]];
const PAIRS = { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } };

const D1_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2'].map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const LABELS = { 'SF-1': 'Winner of Bracket 1', 'SF-2': 'Winner of Bracket 2', 'SF-3': 'Winner of Bracket 3', 'SF-4': 'Winner of Bracket 4',
  'Fi-1': 'Winner of SF1', 'Fi-2': 'Winner of SF2', 'Br-1': 'Loser of SF1', 'Br-2': 'Loser of SF2' };
const d1Event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B'], 2: ['C', 'D'] }, display: { pairs: PAIRS, seedLabels: LABELS }, days: {} } } }, 'e');
const modelOf = (ev, standings, rows) => buildDayModel(ev, { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: standings }] }, { alwaysLive: true });

function day1({ r1 = false, r2 = false, sf1 = false, sf2Live = false, fiTyped = false } = {}){
  num = 0;
  return modelOf(d1Event(), D1_STANDINGS, [
    ...mu('A1 v A2', 'A1', 'A2', r1 && WIN), ...mu('B1 v B2', 'B1', 'B2', r1 && WIN),
    ...mu('C1 v C2', 'C1', 'C2', r1 && WIN), ...mu('D1 v D2', 'D1', 'D2', r1 && WIN),
    ...mu('RR2-A v RR2-B', r1 ? 'RR2-A1' : 'RR2-A', r1 ? 'RR2-B1' : 'RR2-B', r2 && WIN),
    ...mu('RR2-C v RR2-D', r1 ? 'RR2-C1' : 'RR2-C', r1 ? 'RR2-D1' : 'RR2-D', r2 && WIN),
    ...mu('SF-1 v SF-2', r2 ? 'SF-A1' : 'SF-1', r2 ? 'SF-B1' : 'SF-2', sf1 && WIN21, { courts: [4, 5, 6] }),
    ...mu('SF-3 v SF-4', r2 ? 'SF-C1' : 'SF-3', r2 ? 'SF-D1' : 'SF-4', sf2Live && [[11, 7]], { live: sf2Live ? [1] : [], courts: [7, 8, 9] }),
    ...mu('Br-1 v Br-2', fiTyped ? 'Br-B1' : 'Br-1', 'Br-2', null, { courts: [10, 11, 12] }),
    ...mu('Fi-1 v Fi-2', fiTyped ? 'Fi-A1' : 'Fi-1', 'Fi-2', null, { courts: [13, 14, 18] }),
  ]);
}

const D2_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Select A1,0,0,-,A,Select', 'SA2,Select A2,0,0,-,A,Select', 'SB1,Select B1,0,0,-,B,Select', 'SB2,Select B2,0,0,-,B,Select',
  'PA,Prime A,0,0,-,Prime,Prime', 'PB,Prime B,0,0,-,Prime,Prime', 'PC,Prime C,0,0,-,Prime,Prime', 'PD,Prime D,0,0,-,Prime,Prime'].join(NL);
const PRIME = { pairs: ['1', '2', 'TB'] };
function day2({ select = false, prime = false } = {}){
  num = 0;
  return modelOf(eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential', display: { pairs: PAIRS }, days: {} } } }, 'e'), D2_STANDINGS, [
    ...mu('SA1 v SA2', 'SA1', 'SA2', select && WIN), ...mu('SB1 v SB2', 'SB1', 'SB2', select && WIN),
    ...mu('QF-1A v QF-2B', 'QF-1A', 'QF-2B', null), ...mu('QF-1B v QF-2A', 'QF-1B', 'QF-2A', null),
    ...mu('PA v PB', 'PA', 'PB', prime && [[11, 3], [11, 4]], PRIME), ...mu('PC v PD', 'PC', 'PD', prime && [[11, 3], [11, 4]], PRIME),
    ...mu('SF-P1 v SF-P4', prime ? 'SF-PA' : 'SF-P1', prime ? 'SF-PD' : 'SF-P4', prime && [[11, 2], [3, 11]], { ...PRIME, courts: [16, 17, 18] }),
  ]);
}

// ---- which view, automatic or fixed ----

test('Day 1\'s standings wall moves Round 1 → Round 2 → Playoffs by itself; &view= fixes it', () => {
  assert.deepEqual(wallStandingsPlan(day1()), { kind: 'rounds', view: 'round1', fixed: false });
  assert.equal(wallStandingsPlan(day1({ r1: true })).view, 'round2');
  assert.equal(wallStandingsPlan(day1({ r1: true, r2: true })).view, 'playoffs');
  assert.deepEqual(wallStandingsPlan(day1(), params('view=playoffs')), { kind: 'rounds', view: 'playoffs', fixed: true });
  assert.deepEqual(wallStandingsPlan(day1({ r1: true }), params('view=nope')), { kind: 'rounds', view: 'round2', fixed: false }, 'a view the wall lacks is ignored');
});

test('Day 2\'s halves move on their own: Select to its playoffs while Prime is still in its eliminations', () => {
  const plan = wallStandingsPlan(day2({ select: true }));
  assert.equal(plan.kind, 'divisions');
  assert.deepEqual(plan.halves.map(h => [h.division, h.param, h.views, h.view, h.fixed]), [
    ['Select', 'select', ['groups', 'playoffs'], 'playoffs', false],
    ['Prime', 'prime', ['eliminations', 'playoffs'], 'eliminations', false],
  ]);
  assert.deepEqual(wallStandingsPlan(day2({ prime: true })).halves.map(h => h.view), ['groups', 'playoffs']);
});

test('&select= and &prime= each fix their own half only', () => {
  const plan = wallStandingsPlan(day2(), params('prime=playoffs'));
  assert.deepEqual(plan.halves.map(h => [h.view, h.fixed]), [['groups', false], ['playoffs', true]]);
  const both = wallStandingsPlan(day2({ select: true, prime: true }), params('select=groups&prime=eliminations'));
  assert.deepEqual(both.halves.map(h => h.view), ['groups', 'eliminations']);
  assert.deepEqual(wallStandingsPlan(day2(), params('select=eliminations')).halves[0].view, 'groups', 'Select has no eliminations');
});

// ---- the Standings TV setting: the day's walls in the snapshot (§6.5, §7.13) ----

const AUTO = { standings: 'auto', standingsSelect: 'auto', standingsPrime: 'auto', schedule: 'auto' };

test('Day 1: walls.standings fixes the view; auto, absent or a view it lacks follows the play; &view= wins over it', () => {
  const m = day1();
  m.snapshot.walls = { ...AUTO, standings: 'playoffs' };
  assert.deepEqual(wallStandingsPlan(m), { kind: 'rounds', view: 'playoffs', fixed: true });
  assert.equal(wallStandingsPlan(m, params('view=round2')).view, 'round2', 'the backup link wins');
  m.snapshot.walls = { ...AUTO };
  assert.deepEqual(wallStandingsPlan(m), { kind: 'rounds', view: 'round1', fixed: false });
  m.snapshot.walls = { standings: 'groups' };
  assert.deepEqual(wallStandingsPlan(m), { kind: 'rounds', view: 'round1', fixed: false }, 'a view Day 1 lacks is ignored');
  assert.equal(wallStandingsPlan(day1(), undefined, { standings: 'round2' }).view, 'round2', "the walls a page passes win over the snapshot's");
});

test('Day 2: standingsSelect and standingsPrime each fix their own half; the link wins over the setting', () => {
  const m = day2();
  m.snapshot.walls = { ...AUTO, standingsPrime: 'playoffs' };
  assert.deepEqual(wallStandingsPlan(m).halves.map(h => [h.view, h.fixed]), [['groups', false], ['playoffs', true]]);
  m.snapshot.walls = { ...AUTO, standingsSelect: 'playoffs', standingsPrime: 'playoffs' };
  assert.deepEqual(wallStandingsPlan(m, params('prime=eliminations')).halves.map(h => h.view), ['playoffs', 'eliminations']);
  m.snapshot.walls = { standingsSelect: 'eliminations' };
  assert.equal(wallStandingsPlan(m).halves[0].fixed, false, 'Select has no eliminations: ignored');
});

test('the Standings TV card: a row per wall setting, its choices, the setting and what the wall shows now', () => {
  const m1 = day1({ r1: true });
  assert.deepEqual(standingsTvRows(m1, AUTO), [{ key: 'standings', division: null, views: ['round1', 'round2', 'playoffs'], setting: 'auto', view: 'round2' }]);
  assert.deepEqual(standingsTvRows(m1, { ...AUTO, standings: 'round1' })[0].view, 'round1');
  const m2 = day2({ select: true });
  assert.deepEqual(standingsTvRows(m2, { ...AUTO, standingsPrime: 'playoffs' }), [
    { key: 'standingsSelect', division: 'Select', views: ['groups', 'playoffs'], setting: 'auto', view: 'playoffs' },
    { key: 'standingsPrime', division: 'Prime', views: ['eliminations', 'playoffs'], setting: 'playoffs', view: 'playoffs' },
  ]);
  assert.deepEqual(standingsTvRows(m2, null).map(r => r.setting), ['auto', 'auto'], 'no walls: every row on Auto');
});

// ---- the courts ----

test('the live wall: every court the day uses, in two columns, each with the match on it or none', () => {
  const [left, right] = wallCourts(day1({ r1: true, r2: true, sf1: true, sf2Live: true }));
  assert.deepEqual(left.map(c => c.court), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  assert.deepEqual(right.map(c => c.court), ['10', '11', '12', '13', '14', '15', '16', '17', '18']);
  assert.equal(left[7].match.matchUp, 'SF-3 v SF-4', 'court 8 has SF2\'s MD');
  assert.equal(left.filter(c => c.match).length, 1);
  assert.ok(right.every(c => c.match === null), 'idle courts');
});

// ---- the tree ----

test('a part-played tree: the four seeds, SF1 final (its loser out), SF2 live, Gold open with SF1\'s winner typed', () => {
  const t = playoffTree(day1({ r1: true, r2: true, sf1: true, sf2Live: true, fiTyped: true }), null, { seeds: true });
  assert.deepEqual(t.seeds.map(s => [s.slot, s.label, s.team, s.out]), [
    ['SF-1', 'Winner of Bracket 1', 'A1', false], ['SF-2', 'Winner of Bracket 2', 'B1', true],
    ['SF-3', 'Winner of Bracket 3', 'C1', false], ['SF-4', 'Winner of Bracket 4', 'D1', false],
  ]);
  assert.deepEqual(t.columns.map(c => [c.stage, c.boxes.length]), [['SF', 2]]);
  const [sf1, sf2] = t.columns[0].boxes;
  assert.deepEqual(sf1.columns, ['WD', 'MD', 'XD']);
  assert.deepEqual(sf1.sides.map(s => [s.label, s.won, s.out, s.wins, s.cells.map(c => c.text).join('/')]), [
    ['Team A1', true, false, 2, '11/4/11'], ['Team B1', false, true, 1, '3/11/5'],
  ]);
  assert.equal(sf1.final, true);
  assert.equal(sf2.live, true);
  assert.deepEqual(sf2.sides[0].cells.map(c => [c.text, c.live]), [['11', false], ['', true], ['', false]], 'the MD on court, in orange');
  assert.equal(t.gold.open, true, 'Gold\'s second side not typed: dashed');
  assert.deepEqual(t.gold.sides.map(s => s.label), ['Team A1', 'Winner of SF2']);
  assert.deepEqual(t.bronze.sides.map(s => s.label), ['Team B1', 'Loser of SF2']);
});

test('before anyone is typed the tree is all placeholders, every box open', () => {
  const t = playoffTree(day1(), null, { seeds: true });
  assert.deepEqual(t.seeds.map(s => s.team), [null, null, null, null]);
  assert.ok([...t.columns[0].boxes, t.gold, t.bronze].every(b => b.open));
});

test('a Prime box: columns MD, WD, XD, the decider a dot when a 2–0 made it unnecessary', () => {
  const m = day2({ prime: true });
  const t = playoffTree(m, 'Prime');
  const box = t.columns[0].boxes[0];
  assert.deepEqual(box.columns, ['MD', 'WD', 'XD']);
  assert.deepEqual(box.sides.map(s => s.label), ['Prime A', 'Prime D']);
  assert.equal(box.sides[0].cells[2].notNeeded, false, '1–1: the decider is on');
  const twoNil = treeBox(m, m.team.matchups.find(x => x.matchUp === 'PA v PB'));
  assert.equal(twoNil.sides[0].cells[2].notNeeded, true);
  assert.deepEqual(playoffTree(m, 'Select').columns.map(c => c.stage), ['QF'], 'Select\'s tree is its own');
});

test("a wall opens on today's day, else the nearest; &day= names another, so Day 2 can be rehearsed before 6 Dec", () => {
  const days = [{ key: 'pampanga-interclub-day1', date: '2026-12-05' }, { key: 'pampanga-interclub-day2', date: '2026-12-06' }];
  assert.equal(wallDayIndex({ days, requested: null, today: '2026-11-30' }), 0, 'before the event: its first day');
  assert.equal(wallDayIndex({ days, requested: null, today: '2026-12-06' }), 1, 'on Day 2: Day 2');
  assert.equal(wallDayIndex({ days, requested: 'pampanga-interclub-day2', today: '2026-11-30' }), 1, '&day= wins');
  assert.equal(wallDayIndex({ days, requested: 'pampanga-interclub-day1', today: '2026-12-06' }), 0, '&day= wins on the day too');
  assert.equal(wallDayIndex({ days, requested: 'no-such-day', today: '2026-12-06' }), 1, 'an unknown key is ignored');
  assert.equal(wallDayIndex({ days: [], requested: null, today: '2026-12-06' }), null);
});
