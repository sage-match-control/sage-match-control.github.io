// holdOrder (the Hub): a bracket keeps the workbook's row order, with no rank, no tie and no leader, until it is
// settled (domain/bracket-settled.js); then it ranks as before. Control Center does not pass it and ranks live. Covers
// the team bracket tables, the standings wall, the team and pair cards, and a standard category's Round Robin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { groupTableHTML, teamStandingsTabsHTML } from '../../../lib/v1/views/teams.js';
import { teamSummaryHTML } from '../../../lib/v1/views/team-summary.js';
import { wallStandingsHTML } from '../../../lib/v1/views/hub-wall.js';
import { wallStandingsPlan } from '../../../lib/v1/domain/team-wall.js';
import { stageTablesHTML } from '../../../lib/v1/views/standings.js';
import { buildPairIndex } from '../../../lib/v1/views/finder.js';
import { pairSummaryHTML } from '../../../lib/v1/views/pair-summary.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
const mu = (matchUp, x, y, scores) => ['1', '2', '3'].map((p, i) => {
  num++;
  const [a, b] = scores && scores[i] ? scores[i] : [null, null];
  return `${num},${matchUp},,9:00 AM,Court ${i + 1},${x}_${p},Ann ${x},Bea ${x},${a ?? ''},${y}_${p},Cy ${y},Di ${y},${b ?? ''}`;
});
const LOSE = [[3, 11], [4, 11], [5, 11]];   // the second-listed team wins
const PAIRS = { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } };
const D1 = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...['A1', 'A2', 'B1', 'B2'].map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const ev = () => eventConfigFrom({ events: { e: { type: 'team', title: 'Inter-Club', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B'] }, display: { pairs: PAIRS, seedLabels: { 'RR2-A': 'Winner of A', 'RR2-B': 'Winner of B' } }, days: {} } } }, 'e');
/** Bracket A played, A2 the winner (A1 is first in the workbook); `typed`: A2 typed into Round 2's seat. */
const day = ({ typed = false } = {}) => { num = 0; return buildDayModel(ev(), { key: 'd' }, { isLive: true, facilities: [{ name: 'F',
  matchesCsv: [HEADER, ...mu('A1 v A2', 'A1', 'A2', LOSE), ...mu('B1 v B2', 'B1', 'B2', null),
    ...mu('RR2-A v RR2-B', typed ? 'RR2-A2' : 'RR2-A', 'RR2-B', null)].join(NL), standingsCsv: D1 }] }, { alwaysLive: true }); };
const rowsA = m => m.standings.filter(s => s.bracket === 'A');
const order = html => [...html.matchAll(/Team (A\d)/g)].map(x => x[1]).filter((v, i, a) => a.indexOf(v) === i);

test('team table, held: the workbook\'s order and no rank until the Round 2 seat is typed in', () => {
  const held = groupTableHTML(day(), 'A', rowsA(day()), { holdOrder: true });
  assert.deepEqual(order(held), ['A1', 'A2'], 'A2 won, but A1 stays first');
  assert.doesNotMatch(held, /<td class="rk">\d/, 'no rank number');
  const settled = groupTableHTML(day({ typed: true }), 'A', rowsA(day({ typed: true })), { holdOrder: true });
  assert.deepEqual(order(settled), ['A2', 'A1'], 'ranked once the workbook has typed A2 in');
  assert.match(settled, /<td class="rk">1<\/td>/);
});

test('team table, Control Center (no holdOrder): ranked live', () => {
  const live = groupTableHTML(day(), 'A', rowsA(day()));
  assert.deepEqual(order(live), ['A2', 'A1']);
  assert.match(live, /<td class="rk">1<\/td>/);
});

test('the Hub\'s Standings tabs hold the same way', () => {
  assert.deepEqual(order(teamStandingsTabsHTML(day(), { tab: 'round1', choice: 'A' }, {}, { holdOrder: true })), ['A1', 'A2']);
  assert.deepEqual(order(teamStandingsTabsHTML(day(), { tab: 'round1', choice: 'A' }, {}, {})), ['A2', 'A1']);
});

test('the standings wall holds: the workbook\'s order and no leader until the seat is typed in', () => {
  const view = m => wallStandingsHTML(m, wallStandingsPlan(m, new URLSearchParams('view=round1'))).html.split('<div class="hw-table"')[1];
  const held = view(day());
  assert.deepEqual(order(held), ['A1', 'A2']);
  assert.doesNotMatch(held, /<tr class="lead">/);
  const settled = view(day({ typed: true }));
  assert.deepEqual(order(settled), ['A2', 'A1']);
  assert.match(settled, /<tr class="lead">\s*<td class="tm"><span class="tm-in">Team A2/);
});

test('the team card, held: no rank and matchups played in Progression; Control Center keeps the rank', () => {
  const held = teamSummaryHTML(day(), 'A2', { holdOrder: true });
  assert.match(held, /<div class="ps-rank"><b>—<\/b>/);
  assert.match(held, /All 1 matchups played/);
  assert.doesNotMatch(held, /Finished 1st/);
  assert.match(teamSummaryHTML(day(), 'A2'), /<div class="ps-rank"><b>#1<\/b>/);
  // Settled: Round 1's Progression row ranks (the card's standing block has moved on to Round 2, not started yet)
  assert.match(teamSummaryHTML(day({ typed: true }), 'A2', { holdOrder: true }), /Finished 1st of 2 · into Round 2/);
});

// ---- a standard category -----------------------------------------------------------------------------------------

const MATCH_HEADER = 'matchNumber,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
const STAND_HEADER = 'teamCode,player1,player2,wins,loss,quotient,bracket,match,from,seat';
const standard = finalNamed => buildDayModel(
  { key: 'e', type: 'standard', title: 'E', display: {}, days: [] }, { key: 'd', facilities: ['Main'] },
  { isLive: true, facilities: [{ name: 'Main',
    matchesCsv: [MATCH_HEADER, '1,,9:00 AM,Court 1,NOD_1,Ann,Bo,5,NOD_2,Cy,Di,11'].join(NL),
    standingsCsv: [STAND_HEADER, 'NOD_1,Ann,Bo,0,1,0.45,,,,', 'NOD_2,Cy,Di,1,0,2.2,,,,',
      finalNamed ? 'NOD_F_1,Cy,Di,0,0,0,,F,,' : 'NOD_F_1,NOD_F_1,,0,0,0,,F,,', 'NOD_F_2,NOD_F_2,,0,0,0,,F,,'].join(NL) }] },
  { now: 0 },
);
const names = html => [...html.split('Playoffs')[0].matchAll(/(Ann|Cy)/g)].map(x => x[1]).filter((v, i, a) => a.indexOf(v) === i);

test('standard Round Robin, held: the workbook\'s order until its Final seats are named', () => {
  const m = standard(false);
  assert.deepEqual(names(stageTablesHTML(m.standings, m, { holdOrder: true }).html), ['Ann', 'Cy'], 'Cy won, Ann stays first');
  assert.deepEqual(names(stageTablesHTML(m.standings, m, {}).html), ['Cy', 'Ann'], 'Control Center: ranked live');
  const named = standard(true);
  assert.deepEqual(names(stageTablesHTML(named.standings, named, { holdOrder: true }).html), ['Ann', 'Cy'], 'one of two seats named: still held');
});

test('the pair card, held: no rank until the bracket is settled; Control Center keeps it', () => {
  const m = standard(false);
  const cy = buildPairIndex(m).find(t => t.p1 === 'Cy');
  assert.match(pairSummaryHTML(cy, m, { holdOrder: true }), /<div class="ps-rank"><b>—<\/b>/);
  assert.match(pairSummaryHTML(cy, m), /<div class="ps-rank"><b>#1<\/b>/);
});

test('the Hub turns holdOrder on for Standings, the team views and Match Finder; Control Center never does', () => {
  const hub = readFileSync(new URL('../../../lib/v1/apps/hub.js', import.meta.url), 'utf8');
  assert.equal((hub.match(/holdOrder: true/g) || []).length, 3, 'createTeams, createFinder, createStandings');
  const cc = readFileSync(new URL('../../../tools/control-center.html', import.meta.url), 'utf8');
  assert.doesNotMatch(cc, /holdOrder/);
});
