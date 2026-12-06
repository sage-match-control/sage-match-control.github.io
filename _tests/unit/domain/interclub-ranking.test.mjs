// The Pampanga Inter-Club's divisions, its Choice and Select ranking and pointMeasure
// (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §2, §5.3, §5.4, §7.5), and the team rankings
// of past events unchanged by them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../../lib/v1/domain/teams.js';
import * as R from '../../../lib/v1/domain/team-ranking.js';
import { rankBracket, bracketAdvance } from '../../../lib/v1/domain/team-stages.js';
import { divisionsOf, divisionOfSide } from '../../../lib/v1/domain/team-divisions.js';
import { rowsToStandings } from '../../../lib/v1/domain/standings.js';
import { parseCSV } from '../../../lib/v1/domain/csv.js';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';

const NL = String.fromCharCode(10);

// One match: codes, scores; played when both scores are in. matchUp is the two sides.
const sideOf = code => code.slice(0, code.indexOf('_'));
const m = (num, t1, s1, t2, s2) => ({
  num, t1, t2, t1Score: s1, t2Score: s2, played: s1 !== null && s2 !== null,
  matchUp: `${sideOf(t1)} v ${sideOf(t2)}`, t1p1: 'a', t1p2: 'b', t2p1: 'c', t2p2: 'd',
});
// A Choice matchup: its three matches (WD, MD, XD), each [x's score, y's score], or nulls for not played.
let n = 0;
const mu = (x, y, scores) => scores.map(([a, b], i) => m(++n, `${x}_${i + 1}`, a, `${y}_${i + 1}`, b));
const rows = (...codes) => codes.map(teamCode => ({ teamCode, teamName: teamCode, pf: 0, pa: 0, quotient: null, bracket: 'A', division: 'Choice' }));
const ranked = (codes, matches, options) => {
  const data = T.buildTeamData(matches, rows(...codes), { scoring: 'games' });
  return R.rankInterClub(rows(...codes), data.matchups, options);
};
const codes = list => list.map(r => r.teamCode);
const WIN = [[11, 0], [11, 0], [11, 0]];
const LOSE = [[0, 11], [0, 11], [0, 11]];

// ---- the ranking: Choice and Select (§2) -------------------------------------------------------------------------

test('inter-club: a clear order by matchups won', () => {
  const matches = [...mu('A', 'B', WIN), ...mu('A', 'C', WIN), ...mu('A', 'D', WIN), ...mu('B', 'C', WIN), ...mu('B', 'D', WIN), ...mu('C', 'D', WIN)];
  assert.deepEqual(codes(ranked(['D', 'C', 'B', 'A'], matches)), ['A', 'B', 'C', 'D']);
});

test('inter-club: two teams level on matchups won go by their head-to-head matchup', () => {
  // A and B 2-1, C and D 1-2: A beat B, C beat D.
  const matches = [...mu('A', 'B', WIN), ...mu('A', 'C', WIN), ...mu('A', 'D', LOSE),
    ...mu('B', 'C', WIN), ...mu('B', 'D', WIN), ...mu('C', 'D', WIN)];
  assert.deepEqual(codes(ranked(['B', 'A', 'D', 'C'], matches)), ['A', 'B', 'C', 'D']);
  assert.deepEqual(ranked(['B', 'A', 'D', 'C'], matches).ties, []);
});

test('inter-club: two level that have not met yet go by matches won, then point differential', () => {
  // Mid-bracket. A and B 1-0, not met: A beat C 2-1 (2 matches), B beat D 3-0 (3 matches).
  const byMatches = [...mu('A', 'C', [[11, 0], [11, 0], [0, 11]]), ...mu('B', 'D', WIN)];
  assert.deepEqual(codes(ranked(['A', 'B', 'C', 'D'], byMatches)).slice(0, 2), ['B', 'A']);
  // Both 3-0 on matches: A +15, B +33.
  const byPoints = [...mu('A', 'C', [[11, 5], [11, 5], [11, 8]]), ...mu('B', 'D', WIN)];
  assert.deepEqual(codes(ranked(['A', 'B', 'C', 'D'], byPoints)).slice(0, 2), ['B', 'A']);
  // Level on both: sheet order kept, and nothing Tied mid-bracket.
  const level = [...mu('A', 'C', WIN), ...mu('B', 'D', WIN), ...mu('A', 'B', [[null, null], [null, null], [null, null]])];
  assert.deepEqual(codes(ranked(['B', 'A', 'C', 'D'], level)).slice(0, 2), ['B', 'A']);
  assert.deepEqual(ranked(['B', 'A', 'C', 'D'], level).ties, []);
  // Once they meet, the head-to-head matchup decides, whatever the records: A and B 2-0, A beat B, B won more matches.
  const TWO_ONE = [[11, 9], [11, 9], [0, 11]];
  const met = [...mu('A', 'B', TWO_ONE), ...mu('A', 'C', TWO_ONE), ...mu('B', 'C', WIN), ...mu('B', 'D', WIN)];
  assert.deepEqual(codes(ranked(['B', 'A', 'C', 'D'], met)).slice(0, 2), ['A', 'B']);
});

test('inter-club: three in a circle are broken by matches won over the whole bracket', () => {
  // A beat B 3-0, B beat C 2-1, C beat A 2-1: matches won A 4, C 3, B 2.
  const matches = [...mu('A', 'B', WIN), ...mu('B', 'C', [[11, 0], [11, 0], [0, 11]]), ...mu('C', 'A', [[11, 0], [11, 0], [0, 11]])];
  assert.deepEqual(codes(ranked(['B', 'C', 'A'], matches)), ['A', 'C', 'B']);
});

// Three in a circle, every matchup 2-1, so level on matches won: A 100-80 (PD 20, Q 1.25), B 40-25 (PD 15, Q 1.6),
// C 60-95 (PD -35).
const BY_POINTS = () => [...mu('A', 'B', [[5, 0], [5, 0], [5, 30]]), ...mu('B', 'C', [[4, 0], [4, 0], [2, 10]]),
  ...mu('C', 'A', [[20, 0], [20, 0], [10, 85]])];

test('inter-club: three level on matches won are broken by point differential', () => {
  const recs = R.teamBracketRecords(T.buildTeamData(BY_POINTS(), rows('A', 'B', 'C'), { scoring: 'games' }).matchups);
  assert.deepEqual([recs.get('A').pf, recs.get('A').pa, recs.get('B').pf, recs.get('B').pa], [100, 80, 40, 25]);
  assert.deepEqual(codes(ranked(['C', 'B', 'A'], BY_POINTS())), ['A', 'B', 'C']);
  assert.deepEqual(codes(ranked(['C', 'B', 'A'], BY_POINTS(), { measure: 'differential' })), ['A', 'B', 'C']);
});

test('inter-club: pointMeasure "quotient" ranks the same three by quotient instead', () => {
  assert.deepEqual(codes(ranked(['C', 'B', 'A'], BY_POINTS(), { measure: 'quotient' })), ['B', 'A', 'C']);
});

test('inter-club: two left level after point differential go by their head-to-head matchup', () => {
  // A PD +10; B and C both -5, and B beat C.
  const matches = [...mu('A', 'B', [[10, 0], [10, 0], [0, 5]]), ...mu('C', 'A', [[5, 0], [5, 0], [0, 5]]),
    ...mu('B', 'C', [[10, 0], [10, 0], [0, 10]])];
  assert.deepEqual(codes(ranked(['C', 'B', 'A'], matches)), ['A', 'B', 'C']);
  assert.deepEqual(ranked(['C', 'B', 'A'], matches).ties, []);
});

test('inter-club: three still level after point differential read Tied, once the bracket is played', () => {
  const circle = [...mu('A', 'B', [[5, 0], [5, 0], [0, 10]]), ...mu('B', 'C', [[5, 0], [5, 0], [0, 10]]), ...mu('C', 'A', [[5, 0], [5, 0], [0, 10]])];
  const out = ranked(['A', 'B', 'C'], circle);
  assert.deepEqual(codes(out), ['A', 'B', 'C'], 'sheet order kept');
  assert.equal(out.ties.length, 1);
  assert.deepEqual(out.ties[0].codes.slice().sort(), ['A', 'B', 'C']);
  assert.equal(out.ties[0].playoff, 'tiebreaker');
  // Mid-bracket nothing is Tied yet.
  const part = [...mu('A', 'B', [[5, 0], [5, 0], [0, 10]]), ...mu('B', 'C', [[null, null], [null, null], [null, null]])];
  assert.deepEqual(ranked(['A', 'B', 'C'], part).ties, []);
});

// ---- Select (Day 2): matches won first (owner's change, 5 Dec 2026) ---------------------------------------------

const rowsIn = (division, ...list) => list.map(teamCode => ({ teamCode, teamName: teamCode, pf: 0, pa: 0, quotient: null, bracket: 'A', division }));
const rankedIn = (division, list, matches, options) => {
  const data = T.buildTeamData(matches, rowsIn(division, ...list), { scoring: 'games' });
  return R.rankInterClub(rowsIn(division, ...list), data.matchups, options);
};

// A beat C and D 2-1, lost to B 0-3 (MU 2-1, M 4-5); B lost to C and D 1-2 (MU 1-2, M 5-4); C beat B 2-1 and D 3-0
// (MU 2-1, M 6-3); D beat B 2-1 (MU 1-2, M 3-6).
const TWO_ONE = [[11, 9], [11, 9], [0, 11]], ONE_TWO = [[9, 11], [9, 11], [11, 0]];
const MATCHES_VS_MATCHUPS = () => [...mu('A', 'C', TWO_ONE), ...mu('A', 'D', TWO_ONE), ...mu('A', 'B', LOSE),
  ...mu('B', 'C', ONE_TWO), ...mu('B', 'D', ONE_TWO), ...mu('C', 'D', WIN)];

test('Select ranks by matches won first; Choice keeps matchups won first', () => {
  assert.deepEqual(codes(rankedIn('Select', ['A', 'B', 'C', 'D'], MATCHES_VS_MATCHUPS())), ['C', 'B', 'A', 'D']);
  assert.deepEqual(codes(rankedIn('Choice', ['A', 'B', 'C', 'D'], MATCHES_VS_MATCHUPS())), ['A', 'C', 'D', 'B']);
});

test('Select: two level on matches won go by their head-to-head matchup, not point differential', () => {
  // A beat B 2-1 and C 2-1 (M 4, PD +4); B beat C 3-0 (M 4, PD +40); C M 1.
  const matches = [...mu('A', 'B', TWO_ONE), ...mu('A', 'C', [[11, 0], [11, 0], [0, 11]]), ...mu('B', 'C', WIN)];
  assert.deepEqual(codes(rankedIn('Select', ['C', 'B', 'A'], matches)), ['A', 'B', 'C']);
  assert.deepEqual(rankedIn('Select', ['C', 'B', 'A'], matches).ties, []);
});

test('Select: two level that have not met yet go by point differential', () => {
  // Mid-bracket: A and B each 3 matches won, not met; A +15, B +33.
  const matches = [...mu('A', 'C', [[11, 5], [11, 5], [11, 8]]), ...mu('B', 'D', WIN)];
  assert.deepEqual(codes(rankedIn('Select', ['A', 'B', 'C', 'D'], matches)).slice(0, 2), ['B', 'A']);
});

test('Select: three level on matches won go by point differential, then two left by head-to-head, else Tied', () => {
  assert.deepEqual(codes(rankedIn('Select', ['C', 'B', 'A'], BY_POINTS())), ['A', 'B', 'C']);
  const twoLeft = [...mu('A', 'B', [[10, 0], [10, 0], [0, 5]]), ...mu('C', 'A', [[5, 0], [5, 0], [0, 5]]),
    ...mu('B', 'C', [[10, 0], [10, 0], [0, 10]])];
  assert.deepEqual(codes(rankedIn('Select', ['C', 'B', 'A'], twoLeft)), ['A', 'B', 'C']);
  const circle = [...mu('A', 'B', [[5, 0], [5, 0], [0, 10]]), ...mu('B', 'C', [[5, 0], [5, 0], [0, 10]]), ...mu('C', 'A', [[5, 0], [5, 0], [0, 10]])];
  const out = rankedIn('Select', ['A', 'B', 'C'], circle);
  assert.deepEqual(codes(out), ['A', 'B', 'C']);
  assert.deepEqual(out.ties.map(t => [t.codes.slice().sort(), t.playoff]), [[['A', 'B', 'C'], 'tiebreaker']]);
});

test('Select: three level on matches won go by matchups won before point differential (owner, 6 Dec 2026)', () => {
  // A, B and C each win 4 matches. Matchups won: A 2 (beat B, C), B 1 (beat C), C 1 (beat D). Point differential:
  // C +25, B -2, A -47, so it alone would read C, B, A. D wins 6 matches and is first on matches won.
  const matches = [...mu('A', 'B', TWO_ONE), ...mu('A', 'C', TWO_ONE), ...mu('A', 'D', LOSE),
    ...mu('B', 'C', TWO_ONE), ...mu('B', 'D', [[11, 9], [9, 11], [9, 11]]), ...mu('C', 'D', [[11, 0], [11, 0], [0, 11]])];
  const recs = R.teamBracketRecords(T.buildTeamData(matches, rowsIn('Select', 'A', 'B', 'C', 'D'), { scoring: 'games' }).matchups);
  assert.deepEqual(['A', 'B', 'C'].map(c => [recs.get(c).won, recs.get(c).muWon, recs.get(c).pf - recs.get(c).pa]),
    [[4, 2, -47], [4, 1, -2], [4, 1, 25]]);
  // A by matchups won; B and C, level on it, by their head-to-head matchup (B beat C).
  const out = rankedIn('Select', ['C', 'B', 'A', 'D'], matches);
  assert.deepEqual(codes(out), ['D', 'A', 'B', 'C']);
  assert.deepEqual(out.ties, []);
});

test('a team typed into a next-round slot takes that place, whatever the rules say (owner, 6 Dec 2026)', () => {
  // The rules read D, A, B, C (the test above).
  const matches = [...mu('A', 'B', TWO_ONE), ...mu('A', 'C', TWO_ONE), ...mu('A', 'D', LOSE),
    ...mu('B', 'C', TWO_ONE), ...mu('B', 'D', [[11, 9], [9, 11], [9, 11]]), ...mu('C', 'D', [[11, 0], [11, 0], [0, 11]])];
  const list = ['A', 'B', 'C', 'D'];
  const data = T.buildTeamData(matches, rowsIn('Select', ...list), { scoring: 'games' });
  const model = { event: { pointMeasure: 'differential' } };
  const order = slots => codes(rankBracket(model, rowsIn('Select', ...list), data.matchups, false, slots === null ? null : { slots: slots.map(team => ({ team })) }).ranked);
  assert.deepEqual(order(null), ['D', 'A', 'B', 'C'], 'no slots: the rules');
  assert.deepEqual(order([null, null]), ['D', 'A', 'B', 'C'], 'nothing typed yet: the rules');
  assert.deepEqual(order(['B', 'C']), ['B', 'C', 'D', 'A'], 'both typed: the organiser\'s two first, the rest by the rules');
  assert.deepEqual(order([null, 'C']), ['D', 'C', 'A', 'B'], 'only 2nd typed: it takes 2nd, the rules fill the rest');
  assert.deepEqual(order(['X9', null]), ['D', 'A', 'B', 'C'], 'a team from another bracket is ignored');
  // A tie the organiser has settled by typing a team in is no longer flagged.
  const circle = [...mu('A', 'B', [[5, 0], [5, 0], [0, 10]]), ...mu('B', 'C', [[5, 0], [5, 0], [0, 10]]), ...mu('C', 'A', [[5, 0], [5, 0], [0, 10]])];
  const cData = T.buildTeamData(circle, rowsIn('Select', 'A', 'B', 'C'), { scoring: 'games' });
  const untyped = rankBracket(model, rowsIn('Select', 'A', 'B', 'C'), cData.matchups, false, { slots: [{ team: null }] });
  assert.equal(untyped.ranked.ties.length, 1);
  const settled = rankBracket(model, rowsIn('Select', 'A', 'B', 'C'), cData.matchups, false, { slots: [{ team: 'C' }] });
  assert.deepEqual(codes(settled.ranked), ['C', 'A', 'B']);
  assert.deepEqual(settled.ranked.ties, []);
  assert.equal(settled.rankOf('C'), 1);
});

test('inter-club records: matchups and matches won and lost, PF, PA, point differential and quotient', () => {
  const data = T.buildTeamData([...mu('A', 'B', [[11, 9], [5, 11], [11, 7]]), ...mu('A', 'C', [[11, 0], [null, null], [null, null]])], rows('A', 'B', 'C'), { scoring: 'games' });
  const recs = R.teamBracketRecords(data.matchups);
  assert.deepEqual(recs.get('A'), { muWon: 1, muLost: 0, won: 3, lost: 1, pf: 38, pa: 27, matchPoints: 2, played: 1, matchups: 2 });
  assert.deepEqual(recs.get('B'), { muWon: 0, muLost: 1, won: 1, lost: 2, pf: 27, pa: 27, matchPoints: 1, played: 1, matchups: 1 });
  assert.equal(R.measureOf(recs.get('A'), 'differential'), 11);
  assert.equal(R.measureOf(recs.get('A'), 'quotient'), 38 / 27);
  assert.equal(R.measureOf({ pf: 0, pa: 0 }, 'quotient'), 0);
});

test('a matchup is won on matches won (2 of 3), not on total points, for an inter-club event', () => {
  const ms = mu('A', 'B', [[11, 9], [11, 9], [0, 11]]);
  assert.equal(T.teamMatchupResult(ms, 'games').winner, 1);
  const config = eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', days: {} } } }, 'e');
  assert.equal(config.teamScoring, 'games', 'teamRanking "inter-club" decides a matchup on matches won');
});

test('measureText: point differential signed, quotient to three places, a dash before anything is played', () => {
  assert.equal(R.measureText({ pf: 38, pa: 27 }, 'differential'), '+11');
  assert.equal(R.measureText({ pf: 20, pa: 27 }, 'differential'), '−7');
  assert.equal(R.measureText({ pf: 20, pa: 20 }, 'differential'), '0');
  assert.equal(R.measureText({ pf: 0, pa: 0 }, 'differential'), '—');
  assert.equal(R.measureText({ pf: 38, pa: 27 }, 'quotient'), (38 / 27).toFixed(3));
  assert.equal(R.measureText({ pf: 0, pa: 0 }, 'quotient'), '—');
  assert.equal(R.measureLabel('differential'), 'PD');
  assert.equal(R.measureLabel('quotient'), 'Q');
});

// ---- a slot whose name the workbook replaced with the team typed in (Day 2, 6 Dec 2026) ----------------------------

const MATCH_HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
const csvRow = (num, matchUp, c1, c2) => `${num},${matchUp},,2:50 PM,Court ${num},${c1},a,b,,${c2},c,d,`;
const SLOTS_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SB1,S B1,0,0,-,B,Select', 'SB2,S B2,0,0,-,B,Select', 'SC1,S C1,0,0,-,C,Select', 'SC5,S C5,0,0,-,C,Select',
  'PA,P A,0,0,-,Prime,Prime', 'PC,P C,0,0,-,Prime,Prime', 'PF,P F,0,0,-,Prime,Prime', 'PG,P G,0,0,-,Prime,Prime'].join(NL);
const slotsModel = rows => buildDayModel(eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', days: {} } } }, 'e'),
  { key: 'd2' }, { isLive: true, facilities: [{ name: 'F', matchesCsv: [MATCH_HEADER, ...rows].join(NL), standingsCsv: SLOTS_STANDINGS }] }, { alwaysLive: true });

test('bracketAdvance: a slot renamed to the team typed in keeps its place (QF side 1 = 1st, side 2 = 2nd)', () => {
  // As the Day 2 workbook writes it: QF-1C typed SC5 ("QF-SC5 v QF-2B"), QF-2C typed SC1 ("QF-1B v QF-SC1").
  const model = slotsModel([csvRow(205, 'QF-1B v QF-SC1', 'QF-1B_1', 'QF-SC1_1'), csvRow(209, 'QF-SC5 v QF-2B', 'QF-SC5_1', 'QF-2B_1')]);
  const c = bracketAdvance(model, 'groups', 'C', 'Select');
  assert.deepEqual(c.slots.map(s => [s.slot, s.team]), [['QF-1C', 'SC5'], ['QF-2C', 'SC1']]);
  const b = bracketAdvance(model, 'groups', 'B', 'Select');
  assert.deepEqual(b.slots.map(s => [s.slot, s.team]), [['QF-1B', null], ['QF-2B', null]], 'named slots unchanged');
});

test('bracketAdvance: renamed semifinal seeds keep theirs (SF1 = seed 1 v 4, SF2 = seed 2 v 3)', () => {
  const model = slotsModel([csvRow(175, 'SF-PA v SF-PC', 'SF-PA_1', 'SF-PC_1'), csvRow(177, 'SF-PF v SF-PG', 'SF-PF_1', 'SF-PG_1')]);
  const adv = bracketAdvance(model, 'eliminations', 'Prime', 'Prime');
  assert.deepEqual(adv.slots.map(s => [s.slot, s.team]), [['SF-P1', 'PA'], ['SF-P2', 'PF'], ['SF-P3', 'PG'], ['SF-P4', 'PC']]);
});

// ---- events.json: pointMeasure and teamRanking --------------------------------------------------------------------

test('EventConfig.pointMeasure: "differential", else the quotient; teamRanking: "inter-club", else null', () => {
  const warn = console.warn; const warned = []; console.warn = s => warned.push(s);
  try {
    const cfg = raw => eventConfigFrom({ events: { e: { type: 'team', days: {}, ...raw } } }, 'e');
    assert.equal(cfg({}).pointMeasure, 'quotient');
    assert.equal(cfg({ pointMeasure: 'quotient' }).pointMeasure, 'quotient');
    assert.equal(cfg({ pointMeasure: 'differential' }).pointMeasure, 'differential');
    assert.equal(cfg({ pointMeasure: 'PD' }).pointMeasure, 'quotient');
    assert.equal(cfg({}).teamRanking, null);
    assert.equal(cfg({ teamRanking: 'inter-club' }).teamRanking, 'inter-club');
    assert.equal(cfg({ teamRanking: 'other' }).teamRanking, null);
    assert.equal(warned.length, 2, 'each malformed value warns');
    assert.equal(cfg({}).teamScoring, 'points', 'no teamRanking: teamScoring as before');
    assert.equal(cfg({ teamRanking: 'inter-club', teamScoring: 'points' }).teamScoring, 'points', 'an explicit teamScoring wins');
  } finally { console.warn = warn; }
});

// ---- divisions (§5.3) ---------------------------------------------------------------------------------------------

const DAY2 = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division,club,pointDiff',
  'SA1,S A1,0,0,-,A,Select,,0', 'SA2,S A2,0,0,-,A,Select,,0', 'SD2,S D2,0,0,-,D,Select,,0',
  'PA,P A,0,0,-,Prime,Prime,,0', 'PB,P B,0,0,-,Prime,Prime,,0'].join(NL);

test('rowsToStandings carries STANDINGSCSV\'s division, "" without the column', () => {
  const st = rowsToStandings(parseCSV(DAY2));
  assert.deepEqual(st.map(s => s.division), ['Select', 'Select', 'Select', 'Prime', 'Prime']);
  assert.equal(rowsToStandings(parseCSV('teamCode,teamName,bracket' + NL + 'A,Aces,1'))[0].division, '');
});

test('a side\'s division: its team\'s; a placeholder\'s from its slot; one division for a day with one', () => {
  const st = rowsToStandings(parseCSV(DAY2));
  const rowByCode = new Map(st.map(s => [s.teamCode, s]));
  const divs = divisionsOf(st);
  assert.deepEqual(divs.all.sort(), ['Prime', 'Select']);
  const of = side => divisionOfSide(side, rowByCode, divs);
  assert.equal(of('SA1'), 'Select');
  assert.equal(of('PB'), 'Prime');
  assert.equal(of('QF-1A'), 'Select', 'a quarterfinal slot naming bracket A');
  assert.equal(of('QF-PB'), 'Prime', 'a slot with its team typed in');
  assert.equal(of('SF-S1'), 'Select', 'by the division\'s initial');
  assert.equal(of('SF-P1'), 'Prime');
  assert.equal(of('Fi-P2'), 'Prime');
  assert.equal(of('XX'), null);
  const choice = rowsToStandings(parseCSV('teamCode,teamName,bracket,division' + NL + 'A1,Aces,A,Choice'));
  assert.equal(divisionOfSide('RR2-B', new Map(), divisionsOf(choice)), 'Choice');
  assert.equal(divisionOfSide('A1', new Map(), divisionsOf(rowsToStandings(parseCSV('teamCode,bracket' + NL + 'A1,A')))), null, 'no column: no division');
});

test('buildTeamData carries each matchup\'s division', () => {
  const st = rowsToStandings(parseCSV(DAY2));
  const data = T.buildTeamData([m(1, 'SA1_1', 11, 'SA2_1', 5), m(2, 'PA_1', 11, 'PB_1', 4), m(3, 'SF-S1_1', null, 'SF-S2_1', null)], st, { scoring: 'games' });
  assert.deepEqual(data.matchups.map(x => x.division), ['Select', 'Prime', 'Select']);
  const plain = T.buildTeamData([m(1, 'A_1', 11, 'B_1', 5)], [{ teamCode: 'A', bracket: '1' }, { teamCode: 'B', bracket: '1' }]);
  assert.equal(plain.matchups[0].division, null, 'a past event\'s matchups have none');
});

// ---- the model: an inter-club event's settings reach the team data --------------------------------------------------

test('buildDayModel: an inter-club event\'s matchups are decided on matches won', () => {
  const event = eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential', days: {} } } }, 'e');
  const csv = ['matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score',
    '1,A1 v A2,,9:00 AM,Court 1,A1_1,a,b,11,A2_1,c,d,9', '2,A1 v A2,,9:00 AM,Court 2,A1_2,a,b,11,A2_2,c,d,9',
    '3,A1 v A2,,9:00 AM,Court 3,A1_3,a,b,0,A2_3,c,d,11'].join(NL);
  const model = buildDayModel(event, { key: 'd' }, { isLive: true, facilities: [{ name: 'F', matchesCsv: csv,
    standingsCsv: 'teamCode,teamName,bracket,division' + NL + 'A1,One,A,Choice' + NL + 'A2,Two,A,Choice' }] }, { alwaysLive: true });
  assert.equal(model.team.scoring, 'games');
  assert.equal(model.team.matchups[0].result.winner, 1);
  assert.equal(model.team.matchups[0].division, 'Choice');
});

// ---- past events unchanged -----------------------------------------------------------------------------------------

test('a measure option of "quotient" leaves the points and games rankers as they were', () => {
  const tm = (t1, s1, t2, s2) => ({ t1, t2, t1Score: s1, t2Score: s2, played: true });
  const pts = [{ teamCode: 'A', pf: 100, quotient: 1.2, pa: 80 }, { teamCode: 'B', pf: 100, quotient: 1.25, pa: 80 }, { teamCode: 'C', pf: 120, quotient: 1.0, pa: 120 }];
  assert.deepEqual(codes(T.teamRankBracket(pts, [])), codes(T.teamRankBracket(pts, [], 'points', { measure: 'quotient' })));
  const g = [{ teamCode: 'A' }, { teamCode: 'B' }, { teamCode: 'C' }];
  const games = [tm('A_1', 11, 'B_1', 3), tm('B_1', 11, 'C_1', 9), tm('C_1', 11, 'A_1', 1)];
  assert.deepEqual(codes(T.teamRankBracket(g, games, 'games')), codes(T.teamRankBracket(g, games, 'games', { measure: 'quotient' })));
});

test('pointMeasure "differential" ranks the points ranker\'s second step and the games ranker\'s by PF - PA', () => {
  // Level on PF; STANDINGSCSV's quotient puts A first, PF - PA puts B first.
  const pts = [{ teamCode: 'A', pf: 100, pa: 50, quotient: 2 }, { teamCode: 'B', pf: 100, pa: 45, quotient: 1.5 }];
  assert.deepEqual(codes(T.teamRankBracket(pts, [])), ['A', 'B']);
  assert.deepEqual(codes(T.teamRankBracket(pts, [], 'points', { measure: 'differential' })), ['B', 'A']);
  const tm = (t1, s1, t2, s2) => ({ t1, t2, t1Score: s1, t2Score: s2, played: true });
  // Three teams one win each. A beat B 15-0, lost to C 15-10: A 25-15 (PD 10, Q 1.67).
  // B beat C 50-40, lost to A 0-15: B 50-55 (PD -5, Q 0.91). C beat A 15-10, lost to B 40-50: C 55-60 (PD -5, Q 0.92).
  const games = [tm('A_1', 15, 'B_1', 0), tm('B_1', 50, 'C_1', 40), tm('C_1', 15, 'A_1', 10)];
  const g = [{ teamCode: 'C' }, { teamCode: 'B' }, { teamCode: 'A' }];
  assert.deepEqual(codes(T.teamRankBracket(g, games, 'games')), ['A', 'C', 'B'], 'quotient: C 0.92 over B 0.91');
  // PD: B and C level at -5, two left -> head-to-head: B beat C.
  assert.deepEqual(codes(T.teamRankBracket(g, games, 'games', { measure: 'differential' })), ['A', 'B', 'C']);
});
