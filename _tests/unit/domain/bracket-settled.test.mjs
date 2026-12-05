// domain/bracket-settled.js: when a bracket is settled, so the Hub may rank it. A team bracket once the workbook has
// typed a team into every next-round slot it feeds (partly filled is not enough), or with none once its matchups are
// all played; a day of neither shape by its first playoff stage's sides. A standard round robin bracket once every
// playoff seat it feeds is named (a seat labelled for another bracket is not its; an unlabelled one waits on every
// bracket), or with none once its matches are all played.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { bracketMatchups } from '../../../lib/v1/domain/team-ranking.js';
import { bracketSettled, groupBracketSettled, groupRoundOf, rrBracketSettled } from '../../../lib/v1/domain/bracket-settled.js';

const NL = String.fromCharCode(10);

// ---- team days ---------------------------------------------------------------------------------------------------

const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
const mu = (matchUp, x, y, scores) => ['1', '2', '3'].map((p, i) => {
  num++;
  const [a, b] = scores && scores[i] ? scores[i] : [null, null];
  return `${num},${matchUp},,9:00 AM,Court ${i + 1},${x}_${p},Ann ${x},Bea ${x},${a ?? ''},${y}_${p},Cy ${y},Di ${y},${b ?? ''}`;
});
const WIN = [[11, 3], [11, 4], [11, 5]];
const PAIRS = { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } };
const modelOf = (ev, standings, rows) => { const m = buildDayModel(ev, { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: standings }] }, { alwaysLive: true }); num = 0; return m; };

const D1 = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...['A1', 'A2', 'B1', 'B2'].map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const d1Event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B'] }, display: { pairs: PAIRS }, days: {} } } }, 'e');
/** Day 1 (a day of rounds): bracket A played or not, its Round 2 seat typed in or not; bracket B never played. */
const day1 = ({ played = false, typed = false, round2 = true } = {}) => { num = 0; return modelOf(d1Event(), D1, [
  ...mu('A1 v A2', 'A1', 'A2', played && WIN), ...mu('B1 v B2', 'B1', 'B2', null),
  ...(round2 ? mu('RR2-A v RR2-B', typed ? 'RR2-A1' : 'RR2-A', 'RR2-B', null) : mu('RR2-A v RR2-X', typed ? 'RR2-A1' : 'RR2-A', 'RR2-X', null)),
]); };
const r1 = (m, k) => bracketSettled(m, { round: 'round1', bracket: k, matchups: bracketMatchups(m.team.matchups, k) });

test('a team bracket is not settled while the Round 2 slot it feeds is empty, played or not', () => {
  assert.equal(r1(day1(), 'A'), false);
  assert.equal(r1(day1({ played: true }), 'A'), false, 'all played, but the workbook has not typed the winner in');
});

test('a team bracket is settled once the workbook has typed a team into the slot it feeds', () => {
  assert.equal(r1(day1({ played: true, typed: true }), 'A'), true);
});

test('a team bracket that feeds no slot is settled once its matchups are all played', () => {
  const m = day1({ round2: false });   // no RR2-B slot on the day
  assert.equal(r1(m, 'B'), false, 'not played');
  num = 0;
  const played = modelOf(d1Event(), D1, [...mu('A1 v A2', 'A1', 'A2', null), ...mu('B1 v B2', 'B1', 'B2', WIN), ...mu('RR2-A v RR2-X', 'RR2-A', 'RR2-X', null)]);
  assert.equal(r1(played, 'B'), true, 'every matchup played');
});

const D2 = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Select A1,0,0,-,A,Select', 'SA2,Select A2,0,0,-,A,Select', 'SB1,Select B1,0,0,-,B,Select', 'SB2,Select B2,0,0,-,B,Select',
  'PA,Prime A,0,0,-,Prime,Prime', 'PB,Prime B,0,0,-,Prime,Prime'].join(NL);
const d2Event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential', display: { pairs: PAIRS }, days: {} } } }, 'e');
/** Day 2 (a day of divisions): Select's bracket A sends two teams (QF-1A, QF-2A); `typed` is how many are in. */
const day2 = (typed = 0) => { num = 0; return modelOf(d2Event(), D2, [
  ...mu('SA1 v SA2', 'SA1', 'SA2', WIN), ...mu('SB1 v SB2', 'SB1', 'SB2', WIN), ...mu('PA v PB', 'PA', 'PB', WIN),
  ...mu('QF-1A v QF-2B', typed >= 1 ? 'QF-SA1' : 'QF-1A', 'QF-2B', null),
  ...mu('QF-1B v QF-2A', 'QF-1B', typed >= 2 ? 'QF-SA2' : 'QF-2A', null),
  ...mu('SF-P1 v SF-P2', 'SF-P1', 'SF-P2', null),
]); };
const groupA = m => groupBracketSettled(m, 'A', m.standings.filter(s => s.bracket === 'A'), bracketMatchups(m.team.matchups, 'A'));

test('a bracket sending two teams waits for both: one typed in is not settled', () => {
  assert.equal(groupA(day2(0)), false);
  assert.equal(groupA(day2(1)), false, 'only QF-1A typed in');
  assert.equal(groupA(day2(2)), true, 'QF-1A and QF-2A typed in');
});

test('groupRoundOf: round1 on a day of rounds; groups or eliminations on a day of divisions; null otherwise', () => {
  assert.equal(groupRoundOf(day1(), day1().standings.filter(s => s.bracket === 'A')), 'round1');
  const m = day2();
  assert.equal(groupRoundOf(m, m.standings.filter(s => s.bracket === 'A')), 'groups');
  assert.equal(groupRoundOf(m, m.standings.filter(s => s.bracket === 'Prime')), 'eliminations');
  const prime = m.standings.filter(s => s.bracket === 'Prime');
  assert.equal(groupBracketSettled(m, 'Prime', prime, bracketMatchups(m.team.matchups, 'Prime')), false, "Prime's SF-P slots are empty");
});

test('a team day of neither shape: settled once every side of its first playoff stage is typed in', () => {
  const ev = eventConfigFrom({ events: { e: { type: 'team', display: { pairs: PAIRS }, days: {} } } }, 'e');
  const st = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket', 'A,Aces,0,0,-,1', 'B,Bolts,0,0,-,1', 'C,Cats,0,0,-,1', 'D,Dogs,0,0,-,1'].join(NL);
  const of = (typed) => { num = 0; return modelOf(ev, st, [...mu('A v B', 'A', 'B', WIN), ...mu('C v D', 'C', 'D', WIN),
    ...mu('SF1', typed ? 'SF-A' : 'SF-1', typed ? 'SF-C' : 'SF-2', null), ...mu('SF2', typed ? 'SF-B' : 'SF-3', typed ? 'SF-D' : 'SF-4', null)]); };
  const settled = m => bracketSettled(m, { round: null, bracket: 1, matchups: bracketMatchups(m.team.matchups, 1) });
  assert.equal(groupRoundOf(of(false), of(false).standings), null);
  assert.equal(settled(of(false)), false, 'the semifinal sides are still placeholders');
  assert.equal(settled(of(true)), true);
});

// ---- standard days -----------------------------------------------------------------------------------------------

const MATCH_HEADER = 'matchNumber,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
const STAND_HEADER = 'teamCode,player1,player2,wins,loss,quotient,bracket,match,from,seat';
const standard = ({ matches, standings, playoffSeats }) => buildDayModel(
  { key: 'e', type: 'standard', title: 'E', display: {}, playoffSeats, days: [] },
  { key: 'd', facilities: ['Main'] },
  { isLive: true, facilities: [{ name: 'Main', matchesCsv: [MATCH_HEADER, ...matches].join(NL), standingsCsv: [STAND_HEADER, ...standings].join(NL) }] },
  { now: 0 },
);
// Two brackets of two, each sending its winner to the Final
const RR = ['1,,9:00 AM,Court 1,NOD_1,Ann,Bo,5,NOD_2,Cy,Di,11', '2,,9:00 AM,Court 2,NOD_3,Ed,Flo,11,NOD_4,Gus,Hal,9'];
const RR_ROWS = ['NOD_1,Ann,Bo,0,1,0.45,1,,,', 'NOD_2,Cy,Di,1,0,2.2,1,,,', 'NOD_3,Ed,Flo,1,0,1.2,2,,,', 'NOD_4,Gus,Hal,0,1,0.8,2,,,'];
const seat = (n, named, label) => named ? `NOD_F_${n},${named},x,0,0,0,,F,,${label}` : `NOD_F_${n},NOD_F_${n},,0,0,0,,F,,${label}`;
const bracketRows = (m, b) => m.standings.filter(s => s.teamCode.match(/^NOD_\d$/) && s.bracket === b);

test('a standard bracket waits for the seat labelled for it, not another bracket\'s', () => {
  const m = standard({ matches: RR, standings: [...RR_ROWS, seat(1, 'Cy', 'Bracket 1 · #1'), seat(2, null, 'Bracket 2 · #1')] });
  assert.equal(rrBracketSettled(m, bracketRows(m, '1')), true, 'its seat has its pair');
  assert.equal(rrBracketSettled(m, bracketRows(m, '2')), false, 'its seat is still empty');
});

test('an unlabelled seat waits on every bracket of the category', () => {
  const m = standard({ matches: RR, standings: [...RR_ROWS, seat(1, 'Cy', ''), seat(2, null, '')] });
  assert.equal(rrBracketSettled(m, bracketRows(m, '1')), false);
  assert.equal(rrBracketSettled(m, bracketRows(m, '2')), false);
  const both = standard({ matches: RR, standings: [...RR_ROWS, seat(1, 'Cy', ''), seat(2, 'Ed', '')] });
  assert.equal(rrBracketSettled(both, bracketRows(both, '1')), true);
});

test("the event's display.playoffSeats labels a seat when the workbook does not", () => {
  const m = standard({ matches: RR, standings: [...RR_ROWS, seat(1, 'Cy', ''), seat(2, null, '')],
    playoffSeats: { NOD: { F_1: 'Bracket 1 · #1', F_2: 'Bracket 2 · #1' } } });
  assert.equal(rrBracketSettled(m, bracketRows(m, '1')), true);
  assert.equal(rrBracketSettled(m, bracketRows(m, '2')), false);
});

test('a seat filled by a playoff winner is not the round robin\'s to wait for', () => {
  const rows = [...RR_ROWS, 'NOD_SF_1,Cy,Di,0,0,0,,SF-1,,Bracket 1 · #1', 'NOD_SF_2,Ed,Flo,0,0,0,,SF-1,,Bracket 2 · #1',
    'NOD_F_1,NOD_F_1,,0,0,0,,F,W:SF-1,', 'NOD_F_2,NOD_F_2,,0,0,0,,F,W:SF-2,'];
  const m = standard({ matches: RR, standings: rows });
  assert.equal(rrBracketSettled(m, bracketRows(m, '1')), true, 'the empty Final seats wait on the semifinals');
});

test('a category with no playoffs: settled once its round robin is all played', () => {
  const m = standard({ matches: RR, standings: RR_ROWS });
  assert.equal(rrBracketSettled(m, bracketRows(m, '1')), true);
  const unplayed = standard({ matches: ['1,,9:00 AM,Court 1,NOD_1,Ann,Bo,,NOD_2,Cy,Di,', RR[1]], standings: RR_ROWS });
  assert.equal(rrBracketSettled(unplayed, bracketRows(unplayed, '1')), false);
});

test('without match links the first playoff stage is what the round robin feeds', () => {
  const rows = [...RR_ROWS.map(r => r.replace(/,,,$/, ',,,')), 'NOD_SF_1,Cy,Di,0,0,0,,,,', 'NOD_SF_2,NOD_SF_2,,0,0,0,,,,', 'NOD_F_1,NOD_F_1,,0,0,0,,,,'];
  const m = standard({ matches: RR, standings: rows });
  assert.equal(rrBracketSettled(m, bracketRows(m, '1')), false, 'a semifinal seat is still empty');
});
