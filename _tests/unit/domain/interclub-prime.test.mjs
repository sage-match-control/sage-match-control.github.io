// Prime (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §3, §5.2, §5.6, §7.7): MD + WD with an
// XD decider at 1-1 (codes ending _TB, in the same matchUp), match points 3/2/1/0, a point differential from MD and
// WD only, its tie rules, the partial round robin, and its table.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../../lib/v1/domain/teams.js';
import * as R from '../../../lib/v1/domain/team-ranking.js';
import { unneededDeciders } from '../../../lib/v1/domain/deciders.js';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { groupTableHTML, teamStandingsHTML, matchupCardHTML, liveRowHTML } from '../../../lib/v1/views/teams.js';

const NL = String.fromCharCode(10);
let n = 0;
const m = (t1, s1, t2, s2, matchUp) => ({
  num: ++n, t1, t2, t1Score: s1, t2Score: s2, played: s1 !== null && s2 !== null, matchUp,
  t1p1: 'a', t1p2: 'b', t2p1: 'c', t2p2: 'd',
});
// A Prime matchup: WD (_1), MD (_2) and its XD decider (_TB), each [x's score, y's score]; the decider may be left out
// (not played).
const pmu = (x, y, wd, md, dec = [null, null]) => {
  const matchUp = `${x} v ${y}`;
  return [m(`${x}_1`, wd[0], `${y}_1`, wd[1], matchUp), m(`${x}_2`, md[0], `${y}_2`, md[1], matchUp), m(`${x}_TB`, dec[0], `${y}_TB`, dec[1], matchUp)];
};
const W = [11, 5], L = [5, 11];
const rows = (...codes) => codes.map(teamCode => ({ teamCode, teamName: teamCode, bracket: 'Prime', division: 'Prime', pf: 0, pa: 0, quotient: null }));
const dataOf = (codes, matches) => T.buildTeamData(matches, rows(...codes), { scoring: 'games' });
const ranked = (codes, matches, options) => R.rankPrime(rows(...codes), dataOf(codes, matches).matchups, options);
const codes = list => list.map(r => r.teamCode);

// ---- the matchup ---------------------------------------------------------------------------------------------------

test('Prime: a 2-0 matchup is final without its decider, which is not needed', () => {
  const ms = pmu('PA', 'PB', W, W);
  const r = T.teamMatchupResult(ms, 'games');
  assert.deepEqual([r.state, r.winner, r.pairs1, r.pairs2], ['final', 1, 2, 0]);
  assert.equal(unneededDeciders(ms).has(ms[2]), true);
});

test('Prime: at 1-1 the decider counts for the matchup; unplayed, the matchup is still in progress', () => {
  const open = T.teamMatchupResult(pmu('PA', 'PB', W, L), 'games');
  assert.equal(open.state, 'in-progress');
  const done = pmu('PA', 'PB', W, L, [3, 11]);
  assert.equal(unneededDeciders(done).size, 0);
  const r = T.teamMatchupResult(done, 'games');
  assert.deepEqual([r.state, r.winner, r.pairs1, r.pairs2], ['final', 2, 1, 2]);
});

test('match points: won 2-0 3, won 2-1 2, lost 1-2 1, lost 0-2 0, nothing before the matchup is final', () => {
  const res = ms => T.teamMatchupResult(ms, 'games');
  assert.deepEqual([R.matchPointsOf(res(pmu('PA', 'PB', W, W)), 1), R.matchPointsOf(res(pmu('PA', 'PB', W, W)), 2)], [3, 0]);
  const split = res(pmu('PA', 'PB', W, L, [11, 9]));
  assert.deepEqual([R.matchPointsOf(split, 1), R.matchPointsOf(split, 2)], [2, 1]);
  assert.equal(R.matchPointsOf(res(pmu('PA', 'PB', W, L)), 1), 0);
});

test('Prime records: the decider counts for the matchup and its match points, never for PF, PA or PD', () => {
  const data = dataOf(['PA', 'PB'], pmu('PA', 'PB', [11, 5], [5, 11], [11, 0]));
  const recs = R.teamBracketRecords(data.matchups, { deciderPoints: false });
  assert.deepEqual(recs.get('PA'), { muWon: 1, muLost: 0, won: 2, lost: 1, pf: 16, pa: 16, matchPoints: 2, played: 1, matchups: 1 });
  assert.deepEqual(recs.get('PB'), { muWon: 0, muLost: 1, won: 1, lost: 2, pf: 16, pa: 16, matchPoints: 1, played: 1, matchups: 1 });
  assert.equal(R.teamBracketRecords(data.matchups).get('PA').pf, 27, 'with deciderPoints (the default) it would count');
});

// ---- the ranking (§3) ------------------------------------------------------------------------------------------------

test('Prime: two level that met go by their head-to-head matchup, before match points', () => {
  // PA and PB 2 wins each; PA beat PB 2-1 (PA 5 match points, PB 7).
  const matches = [...pmu('PA', 'PB', W, L, [11, 9]), ...pmu('PA', 'PC', W, W), ...pmu('PB', 'PC', W, W), ...pmu('PB', 'PD', W, W),
    ...pmu('PC', 'PD', W, L, [9, 11])];
  assert.deepEqual(codes(ranked(['PD', 'PC', 'PB', 'PA'], matches)), ['PA', 'PB', 'PD', 'PC']);
});

test('Prime: two level that never met go by match points', () => {
  const matches = [...pmu('PA', 'PC', W, W), ...pmu('PB', 'PD', W, L, [11, 0])];
  assert.deepEqual(codes(ranked(['PD', 'PC', 'PB', 'PA'], matches)), ['PA', 'PB', 'PD', 'PC']);
});

test('Prime: two level that never met, level on match points, go by point differential (MD and WD only)', () => {
  const matches = [...pmu('PA', 'PC', [11, 5], [11, 5]), ...pmu('PB', 'PD', [11, 0], [11, 0])];
  assert.deepEqual(codes(ranked(['PA', 'PB', 'PC', 'PD'], matches)), ['PB', 'PA', 'PC', 'PD']);
});

test('Prime: two still level after point differential read Tied (the tiebreaker match), once the round is played', () => {
  const matches = [...pmu('PA', 'PC', [11, 5], [11, 5]), ...pmu('PB', 'PD', [11, 5], [11, 5])];
  const out = ranked(['PA', 'PB', 'PC', 'PD'], matches);
  assert.deepEqual(codes(out), ['PA', 'PB', 'PC', 'PD']);
  assert.deepEqual(out.ties.map(t => [t.codes.slice().sort(), t.playoff]), [[['PA', 'PB'], 'tiebreaker'], [['PC', 'PD'], 'tiebreaker']]);
  assert.deepEqual(ranked(['PA', 'PB', 'PC', 'PD'], [...matches, ...pmu('PA', 'PD', [null, null], [null, null])]).ties, [], 'not before');
});

test('Prime: three level that all met go by head-to-head wins, then match points', () => {
  // A circle: PA beat PB 2-0, PB beat PC 2-1, PC beat PA 2-1. Match points PA 3+1, PB 0+2, PC 1+2.
  const matches = [...pmu('PA', 'PB', W, W), ...pmu('PB', 'PC', W, L, [11, 9]), ...pmu('PC', 'PA', W, L, [11, 9])];
  assert.deepEqual(codes(ranked(['PB', 'PC', 'PA'], matches)), ['PA', 'PC', 'PB']);
});

test('Prime: three level that did not all meet skip head-to-head; two left go to the two-team rules', () => {
  // PA beat PB 2-1, PB beat PD 2-0, PC beat PD 2-1: PA, PB, PC one win each; PA and PC never met PB/PC.
  // Match points: PB 1+3 = 4, PA 2, PC 2. PA and PC never met: PD (MD + WD): PA 0, PC +6.
  const matches = [...pmu('PA', 'PB', [11, 5], [5, 11], [11, 9]), ...pmu('PB', 'PD', W, W), ...pmu('PC', 'PD', [11, 3], [9, 11], [11, 0])];
  assert.deepEqual(codes(ranked(['PA', 'PB', 'PC', 'PD'], matches)), ['PB', 'PC', 'PA', 'PD']);
});

test('Prime: three or more still level after point differential read Tied, for the organiser', () => {
  const same = [[11, 0], [0, 11], [11, 0]];
  const matches = [...pmu('PA', 'PB', ...same), ...pmu('PB', 'PC', ...same), ...pmu('PC', 'PA', ...same)];
  const out = ranked(['PA', 'PB', 'PC'], matches);
  assert.equal(out.ties.length, 1);
  assert.deepEqual([out.ties[0].codes.slice().sort(), out.ties[0].playoff], [['PA', 'PB', 'PC'], 'organiser']);
});

// The real draw's shape: 7 teams, 14 matchups, each team 4 of the 6 others.
const DRAW = [['PA', 'PB'], ['PC', 'PD'], ['PE', 'PF'], ['PG', 'PA'], ['PB', 'PC'], ['PD', 'PE'], ['PF', 'PG'],
  ['PA', 'PC'], ['PB', 'PD'], ['PE', 'PG'], ['PF', 'PA'], ['PC', 'PE'], ['PD', 'PG'], ['PB', 'PF']];
const SEVEN = ['PA', 'PB', 'PC', 'PD', 'PE', 'PF', 'PG'];

test('Prime: the partial round robin (each team 4 of 6) needs no special case', () => {
  const counts = new Map(SEVEN.map(c => [c, 0]));
  DRAW.forEach(([x, y]) => { counts.set(x, counts.get(x) + 1); counts.set(y, counts.get(y) + 1); });
  assert.ok([...counts.values()].every(v => v === 4));
  // The first team of each pairing wins 2-0.
  const matches = DRAW.flatMap(([x, y]) => pmu(x, y, W, W));
  const data = dataOf(SEVEN, matches);
  const recs = R.teamBracketRecords(data.matchups, { deciderPoints: false });
  assert.deepEqual(SEVEN.map(c => recs.get(c).matchups), [4, 4, 4, 4, 4, 4, 4]);
  assert.deepEqual(SEVEN.map(c => recs.get(c).played), [4, 4, 4, 4, 4, 4, 4]);
  const out = R.rankPrime(rows(...SEVEN), data.matchups);
  assert.equal(out.length, 7);
  assert.equal(codes(out)[0], 'PB', 'PB won 3 of its 4, every other team 2 or fewer');
  assert.ok(Array.isArray(out.ties));
});

// ---- the table ------------------------------------------------------------------------------------------------------

const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
const csvRow = mm => `${mm.num},${mm.matchUp},,1:10 PM,Court 1,${mm.t1},a,b,${mm.t1Score ?? ''},${mm.t2},c,d,${mm.t2Score ?? ''}`;
const DAY2_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division,club,pointDiff',
  'SA1,Select One,0,0,-,A,Select,,0', 'SA2,Select Two,0,0,-,A,Select,,0',
  ...SEVEN.map(c => `${c},Prime ${c},0,0,-,Prime,Prime,,0`)].join(NL);
const PAIRS = { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } };
const day2 = matches => buildDayModel(eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  display: { pairs: PAIRS }, days: {} } } }, 'e'), { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...matches.map(csvRow)].join(NL), standingsCsv: DAY2_STANDINGS }] }, { alwaysLive: true });

test('the Prime table: # · Team · MU · Pts · PF · PA · PD, titled Prime, ranked by Prime\'s rules', () => {
  const model = day2([...pmu('PA', 'PB', [11, 5], [5, 11], [11, 0]), ...pmu('PC', 'PD', W, W)]);
  const html = groupTableHTML(model, 'Prime', model.standings.filter(s => s.bracket === 'Prime'));
  assert.match(html, /<h3 class="group-title">Prime</);
  assert.match(html, /<th class="num" title="Matchups won–lost">MU<\/th><th class="num" title="Match points: 3 for a 2–0 win, 2 for 2–1, 1 for 1–2">Pts<\/th><th class="num">PF<\/th><th class="num">PA<\/th><th class="num" title="Point differential \(PF − PA\)">PD<\/th><\/tr>/);
  assert.match(html, /<td class="tm">(?:<[^>]+>)*Prime PC[\s\S]*?<td class="num">1–0<\/td>\s*<td class="num">3<\/td>\s*<td class="num">22<\/td>\s*<td class="num">10<\/td>\s*<td class="q">\+12<\/td>/);
  assert.match(html, /<td class="tm">(?:<[^>]+>)*Prime PA[\s\S]*?<td class="num">1–0<\/td>\s*<td class="num">2<\/td>\s*<td class="num">16<\/td>\s*<td class="num">16<\/td>\s*<td class="q">0<\/td>/);
  assert.deepEqual([...html.matchAll(/<td class="tm">(?:<[^>]+>)*Prime (P[A-G])/g)].map(x => x[1]).slice(0, 2), ['PC', 'PA'], 'match points first');
});

test('Day 2\'s Standings: Select\'s brackets have M and no MU; the key gives MU as Prime\'s, adds match points and PD from MD and WD', () => {
  const model = day2([...pmu('PA', 'PB', W, W), m('SA1_1', 11, 'SA2_1', 4, 'SA1 v SA2')]);
  const html = teamStandingsHTML(model, {});
  const select = html.slice(html.indexOf('Bracket A'), html.indexOf('>Prime<'));
  assert.match(select, /title="Matches won–lost">M<\/th>/);
  assert.doesNotMatch(select, /title="Matchups won–lost"/, 'Select ranks by matches won');
  assert.match(html, /class="gt-key">MU Prime's matchups won–lost · M matches won–lost · PD point differential \(PF − PA\) · Pts Prime's match points \(3, 2, 1, 0\), its PF, PA and PD counting MD and WD only/);
  assert.match(html, /data-tm-group="Prime"[\s\S]*?<span>Prime<small>/, 'its matchups under "Prime", not "Bracket Prime"');
});

test('a Prime decider reads XD decider on its card and in Live Matches; its card\'s stage reads Prime', () => {
  const model = day2(pmu('PA', 'PB', W, L));
  const mu = model.team.matchups[0];
  assert.equal(mu.division, 'Prime');
  const card = matchupCardHTML(model, mu, {});
  assert.match(card, /<span class="tm-plabel">XD decider<\/span>/);
  assert.match(card, /<span class="tm-stage">Prime<\/span>/);
  assert.match(liveRowHTML(model, 'Court 1', mu.matches[2]), /Prime · XD decider/);
  // A Ladies' Dink-style tiebreaker on a day without divisions keeps "TB".
  const plain = buildDayModel(eventConfigFrom({ events: { e: { type: 'team', teamScoring: 'games', days: {} } } }, 'e'), { key: 'd' },
    { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...pmu('QF-1', 'QF-2', W, L).map(csvRow)].join(NL), standingsCsv: 'teamCode,teamName,bracket' + NL + 'A,Alpha,1' }] }, { alwaysLive: true });
  assert.match(matchupCardHTML(plain, plain.team.matchups[0], {}), /<span class="tm-plabel">TB<\/span>/);
});
