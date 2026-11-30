// The schedule board on the Pampanga Inter-Club's days (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md
// §7.3): Choice's Round 2 categories, the tiebreaker stage, the XD decider's label, each match's division, and a
// past team event's board unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../../lib/v1/domain/schedule-grid.js';
import { bracketKeyOf, compareBrackets } from '../../../lib/v1/domain/brackets.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { loadSnapshot } from '../../helpers/fixtures.mjs';

const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
const NL = String.fromCharCode(10);
// [num, code1, code2, s1, s2] -> a CSV row; the matchUp is the two sides.
const side = code => code.slice(0, code.indexOf('_'));
const matchesCsv = rows => [HEADER, ...rows.map(([num, c1, c2, s1 = '', s2 = '']) =>
  `${num},${side(c1)} v ${side(c2)},,9:00 AM,Court ${((num - 1) % 18) + 1},${c1},a,b,${s1},${c2},c,d,${s2}`)].join(NL);

const PAIRS = { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } };
const ROUND2 = { 1: ['A', 'B', 'C'], 2: ['D', 'E', 'F', 'G'], 3: ['H', 'I', 'J', 'K'], 4: ['L', 'M', 'N'] };
const DAY1_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,pointDiff,bracket,division,club',
  'A1,Aces,0,0,-,0,A,Choice,', 'A3,Arrows,0,0,-,0,A,Choice,', 'B2,Bolts,0,0,-,0,B,Choice,', 'D1,Drops,0,0,-,0,D,Choice,',
  'L4,Lobs,0,0,-,0,L,Choice,'].join(NL);
const DAY2_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division,club,pointDiff',
  'SA1,Select A1,0,0,-,A,Select,,0', 'SA2,Select A2,0,0,-,A,Select,,0', 'SB1,Select B1,0,0,-,B,Select,,0', 'SD2,Select D2,0,0,-,D,Select,,0',
  'PA,Prime A,0,0,-,Prime,Prime,,0', 'PB,Prime B,0,0,-,Prime,Prime,,0', 'PC,Prime C,0,0,-,Prime,Prime,,0'].join(NL);

const board = (rows, standingsCsv, options = {}) => {
  const data = G.buildScheduleData({ facilities: [{ name: 'Main', matchesCsv: matchesCsv(rows), standingsCsv }] }, null, 'team', options);
  const all = data.rows.flatMap(r => [...r.courts.filter(Boolean), ...r.unplaced]);
  return n => all.find(m => m.num === n);
};

// ---- Round 2 -------------------------------------------------------------------------------------------------

test('a Round 2 side takes its bracket from round2: by its slot letter while a placeholder', () => {
  const at = board([[1, 'RR2-A_1', 'RR2-B_1'], [2, 'RR2-D_2', 'RR2-E_2'], [3, 'RR2-H_3', 'RR2-I_3'], [4, 'RR2-L_1', 'RR2-N_1']],
    DAY1_STANDINGS, { round2: ROUND2 });
  assert.deepEqual([1, 2, 3, 4].map(n => at(n).cat), ['R2-1', 'R2-2', 'R2-3', 'R2-4']);
  assert.equal(at(1).stage, 'RR', 'a round robin, not a playoff stage');
});

test('a Round 2 side takes its bracket from round2: by its typed team’s Round 1 bracket', () => {
  // RR2-A3 is the team A3 typed into Round 2; its Round 1 bracket is A, so Round 2's Bracket 1. RR2-L4 is Bracket 4.
  const at = board([[1, 'RR2-A3_1', 'RR2-B2_1'], [2, 'RR2-L4_2', 'RR2-M_2']], DAY1_STANDINGS, { round2: ROUND2 });
  assert.equal(at(1).cat, 'R2-1');
  assert.equal(at(1).team1, 'Arrows', 'the typed team’s name');
  assert.equal(at(2).cat, 'R2-4');
});

test('a Round 2 side whose bracket round2 does not list, or a day without round2, stays a playoff (PO)', () => {
  assert.equal(board([[1, 'RR2-Z_1', 'RR2-Y_1']], DAY1_STANDINGS, { round2: ROUND2 })(1).cat, 'PO');
  assert.equal(board([[1, 'RR2-A_1', 'RR2-B_1']], DAY1_STANDINGS)(1).cat, 'PO');
});

// ---- the tiebreaker stage and the decider ----------------------------------------------------------------------

test('a TB side takes the category TB', () => {
  const at = board([[1, 'TB-P1_', 'TB-P2_'], [2, 'TB-B2_1', 'TB-A1_1']], DAY2_STANDINGS, { pairs: PAIRS });
  assert.equal(at(1).cat, 'TB');
  assert.equal(at(2).cat, 'TB');
  assert.equal(at(2).pair, 'WD', 'a tiebreaker match with a pair number reads its pair');
});

test('a Prime match whose codes end _TB is labelled "XD decider"; another division’s _TB keeps "TB"', () => {
  const at = board([[1, 'PA_1', 'PB_1'], [2, 'PA_TB', 'PB_TB'], [3, 'SF-P1_TB', 'SF-P4_TB'], [4, 'QF-1A_TB', 'QF-2D_TB']], DAY2_STANDINGS, { pairs: PAIRS });
  assert.equal(at(1).pair, 'WD');
  assert.equal(at(2).pair, 'XD decider');
  assert.equal(at(3).pair, 'XD decider', 'a Prime playoff’s decider too');
  assert.equal(at(4).pair, 'TB', 'a Select row’s _TB is not a Prime decider');
});

test('a Prime decider its matchup settled 2-0 is not needed; at 1-1 it is', () => {
  const at = board([[1, 'PA_1', 'PB_1', 11, 4], [2, 'PA_2', 'PB_2', 11, 9], [3, 'PA_TB', 'PB_TB'],
    [4, 'PB_1', 'PC_1', 11, 4], [5, 'PB_2', 'PC_2', 3, 11], [6, 'PB_TB', 'PC_TB']], DAY2_STANDINGS);
  assert.equal(at(3).notNeeded, true);
  assert.equal(at(6).notNeeded, false);
});

// ---- divisions -------------------------------------------------------------------------------------------------

test('a match’s division comes from STANDINGSCSV’s division column', () => {
  const at = board([[1, 'SA1_1', 'SA2_1'], [2, 'PA_1', 'PB_1']], DAY2_STANDINGS);
  assert.deepEqual([at(1).division, at(1).divisionLabel, at(1).cat], ['Select', 'Select · A', 'GA']);
  assert.deepEqual([at(2).division, at(2).divisionLabel, at(2).cat], ['Prime', 'Prime', 'GPrime']);
});

test('on a day of two divisions a team’s name drops its own division (the chip says it); one division keeps it', () => {
  const two = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
    'SA1,Bangers Team 1 (Select),0,0,-,A,Select', 'SA2,Cabalen,0,0,-,A,Select',
    'PA,Bangers Team 1 (Prime),0,0,-,Prime,Prime', 'PB,Skycourt (Rooftop),0,0,-,Prime,Prime'].join(NL);
  const at = board([[1, 'SA1_1', 'SA2_1'], [2, 'PA_1', 'PB_1']], two);
  assert.deepEqual([at(1).team1, at(1).team2, at(2).team1, at(2).team2], ['Bangers Team 1', 'Cabalen', 'Bangers Team 1', 'Skycourt (Rooftop)']);
  assert.deepEqual([at(1).divisionLabel, at(2).divisionLabel], ['Select · A', 'Prime'], 'each keeps its chip');
  const one = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
    'A1,Aces (Choice),0,0,-,A,Choice', 'A3,Arrows,0,0,-,A,Choice'].join(NL);
  assert.equal(board([[1, 'A1_1', 'A3_1']], one)(1).team1, 'Aces (Choice)');
});

test('a placeholder’s division comes from its slot: a bracket it names, or a division’s initial', () => {
  const at = board([[1, 'QF-1A_1', 'QF-2D_1'], [2, 'SF-S1_1', 'SF-S2_1'], [3, 'Fi-P1_1', 'Fi-P2_1'], [4, 'TB-P1_', 'TB-P2_'],
    [5, 'QF-SA1_1', 'QF-SD2_1'], [6, 'SF-PB_2', 'SF-PC_2']], DAY2_STANDINGS);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(n => at(n).division), ['Select', 'Select', 'Prime', 'Prime', 'Select', 'Prime']);
  assert.equal(at(1).divisionLabel, 'Select', 'a playoff names its division alone');
  assert.equal(at(6).divisionLabel, 'Prime');
});

test('on a day with one division every side has it, placeholders included', () => {
  const at = board([[1, 'A1_1', 'A3_1'], [2, 'RR2-A_1', 'RR2-B_1'], [3, 'SF-1_1', 'SF-2_1'], [4, 'Fi-1_3', 'Fi-2_3']], DAY1_STANDINGS, { round2: ROUND2 });
  assert.deepEqual([1, 2, 3, 4].map(n => at(n).division), ['Choice', 'Choice', 'Choice', 'Choice']);
  assert.equal(at(1).divisionLabel, 'Choice · A');
});

test('a day without a division column has no division', () => {
  const at = board([[1, 'A_1', 'B_1']], 'teamCode,teamName,bracket\nA,Aces,1\nB,Bolts,1');
  assert.deepEqual([at(1).division, at(1).divisionLabel], [null, null]);
});

// ---- a past team event ------------------------------------------------------------------------------------------

test('PickleDrive’s board keeps its categories, stages and pairs, and has no division', () => {
  const data = G.buildScheduleData(loadSnapshot('pickledrive-anniversary-2026'), null, 'team');
  const all = data.rows.flatMap(r => [...r.courts.filter(Boolean), ...r.unplaced]);
  assert.ok(all.length > 100);
  for (const m of all) {
    const playoff = m.c1.includes('-');
    assert.ok(playoff ? m.cat === 'PO' : /^G\d+$/.test(m.cat), `#${m.num} ${m.c1}: ${m.cat}`);
    assert.equal(m.division, null);
    assert.equal(m.divisionLabel, null);
    assert.notEqual(m.pair, 'XD decider');
  }
  const cats = new Set(all.map(m => m.cat));
  assert.deepEqual([...cats].sort(), ['G1', 'G2', 'G3', 'PO']);
});

// ---- a bracket named by a word, and the new events.json keys ------------------------------------------------------

test('bracketKeyOf accepts a bracket named by a capitalised word (Prime); two capitals or a code still are not', () => {
  assert.equal(bracketKeyOf('Prime'), 'Prime');
  assert.equal(bracketKeyOf(' Prime '), 'Prime');
  for (const raw of ['AB', '1A', 'PRIME', 'prime', 'Pr1me']) assert.equal(bracketKeyOf(raw), null, raw);
  assert.deepEqual(['Prime', 'B', 2, 'A'].sort(compareBrackets), [2, 'A', 'B', 'Prime']);
});

test('eventConfigFrom reads round2 and the division colours, and drops what is malformed', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const registry = { events: {
    e: { type: 'team', round2: { 1: ['A', 'b'], 2: ['D'], x: ['Z'], 3: 'H' }, divisions: { Select: '#3E5C76', Prime: '#8E3B46', Bad: 'red' } },
    plain: { type: 'team' },
  } };
  const cfg = eventConfigFrom(registry, 'e');
  assert.deepEqual(cfg.round2, { 1: ['A', 'B'], 2: ['D'] });
  assert.deepEqual(cfg.divisionColors, { Select: '#3E5C76', Prime: '#8E3B46' });
  assert.ok(warn.mock.callCount() >= 3);
  assert.deepEqual(eventConfigFrom(registry, 'plain').round2, {});
  assert.deepEqual(eventConfigFrom(registry, 'plain').divisionColors, {});
});
