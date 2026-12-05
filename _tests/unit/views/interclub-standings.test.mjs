// The Pampanga Inter-Club's bracket tables (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md
// §5.4, §6.4, §7.5): # · Team · MU · M · PF · PA · PD in public, both measures in Control Center, Tied once the
// bracket is played; and pointMeasure on a past event's kind of table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { groupTableHTML, teamStandingsHTML } from '../../../lib/v1/views/teams.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
// A matchup's three matches, each [x's score, y's score].
const mu = (x, y, scores) => scores.map(([a, b], i) => { num++; return `${num},${x} v ${y},,9:00 AM,Court ${i + 1},${x}_${i + 1},p,q,${a ?? ''},${y}_${i + 1},r,s,${b ?? ''}`; });
const STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,pointDiff,bracket,division,club',
  'A1,Aces,0,0,-,0,A,Choice,', 'A2,Bolts,0,0,-,0,A,Choice,', 'A3,Cats,0,0,-,0,A,Choice,'].join(NL);

const event = (extra = {}) => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential', days: {}, ...extra } } }, 'e');
const modelOf = (rows, ev = event()) => buildDayModel(ev, { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: STANDINGS }] }, { alwaysLive: true });
const names = html => [...html.matchAll(/<td class="tm">(?:<[^>]+>)*([A-Za-z]+)/g)].map(x => x[1]);

// A1 beat A2 2-1 and A3 3-0; A3 beat A2 2-1. A1 2-0 (5-1 matches, 44-24), A3 1-1 (2-4), A2 0-2 (2-4).
const PLAYED = () => [...mu('A1', 'A2', [[11, 5], [11, 9], [0, 11]]), ...mu('A1', 'A3', [[11, 0], [11, 0], [11, 4]]),
  ...mu('A3', 'A2', [[11, 2], [3, 11], [11, 9]])];

test('inter-club: the public table is # · Team · MU · M · PF · PA · PD, ranked by the inter-club rules', () => {
  const m = modelOf(PLAYED());
  const html = groupTableHTML(m, 'A', m.standings);
  assert.match(html, /<th class="rk">#<\/th><th>Team<\/th><th class="num" title="Matchups won–lost">MU<\/th><th class="num" title="Matches won–lost">M<\/th><th class="num">PF<\/th><th class="num">PA<\/th><th class="num" title="Point differential \(PF − PA\)">PD<\/th><\/tr>/);
  assert.deepEqual(names(html), ['Aces', 'Cats', 'Bolts']);
  assert.match(html, /<td class="rk">1<\/td>\s*<td class="tm">(?:<[^>]+>)*Aces[\s\S]*?<td class="num">2–0<\/td>\s*<td class="num">5–1<\/td>\s*<td class="num">55<\/td>\s*<td class="num">29<\/td>\s*<td class="q">\+26<\/td>/);
  assert.doesNotMatch(html, />Q<\/th>|Quotient/, 'the public table shows the event\'s measure only');
});

test('inter-club: Control Center\'s table shows both measures, PD then Q', () => {
  const m = modelOf(PLAYED());
  const html = groupTableHTML(m, 'A', m.standings, { bothMeasures: true });
  assert.match(html, /<th class="num" title="Point differential \(PF − PA\)">PD<span class="gt-q-sub"> · Q<\/span><\/th><th class="num gt-q-col" title="Quotient \(PF ÷ PA\)">Q<\/th><\/tr>/);
  assert.match(html, /<td class="q">\+26<span class="gt-q-sub">1\.897<\/span><\/td>\s*<td class="q gt-q-col">1\.897<\/td>/);
});

test('inter-club: on a phone Control Center\'s last column is PD · Q, the quotient in small type under PD (§6.5)', () => {
  // The quotient is in both places; the stylesheet shows one: its own column on a wider screen, under PD on a phone.
  const m = modelOf(PLAYED());
  const html = groupTableHTML(m, 'A', m.standings, { bothMeasures: true });
  assert.equal((html.match(/class="gt-q-sub"/g) || []).length, 1 + 3, 'the header and each team\'s PD cell');
  assert.equal((html.match(/gt-q-col/g) || []).length, 1 + 3, 'the Q header and each team\'s Q cell');
  const pub = groupTableHTML(m, 'A', m.standings);
  assert.doesNotMatch(pub, /gt-q-sub|gt-q-col/, 'the public table has one measure, nothing to stack');
});

test('inter-club with pointMeasure "quotient": the public table shows Q, and ranks by it', () => {
  const m = modelOf(PLAYED(), event({ pointMeasure: 'quotient' }));
  const html = groupTableHTML(m, 'A', m.standings);
  assert.match(html, />Q<\/th><\/tr>/);
  assert.doesNotMatch(html, />PD<\/th>/);
});

test('inter-club: before any match, no rank numbers and the sheet\'s order; dashes for the measure', () => {
  const m = modelOf(mu('A1', 'A2', [[null, null], [null, null], [null, null]]));
  const html = groupTableHTML(m, 'A', m.standings);
  assert.doesNotMatch(html, /<td class="rk">1<\/td>/);
  assert.deepEqual(names(html), ['Aces', 'Bolts', 'Cats']);
  assert.match(html, /<td class="num">0–0<\/td>\s*<td class="num">0–0<\/td>\s*<td class="num">0<\/td>\s*<td class="num">0<\/td>\s*<td class="q">—<\/td>/);
});

test('inter-club: three level on everything share a rank and read Tied once the bracket is played', () => {
  const circle = [...mu('A1', 'A2', [[5, 0], [5, 0], [0, 10]]), ...mu('A2', 'A3', [[5, 0], [5, 0], [0, 10]]), ...mu('A3', 'A1', [[5, 0], [5, 0], [0, 10]])];
  const html = groupTableHTML(modelOf(circle), 'A', modelOf(circle).standings);
  assert.equal((html.match(/<td class="rk">1<\/td>/g) || []).length, 3);
  assert.equal((html.match(/<tr class="gt-row--tied">/g) || []).length, 3);
  assert.equal((html.match(/<span class="gt-flag">Tied · the organiser&#39;s tiebreaker match decides it<\/span>/g) || []).length, 3);
  assert.equal((html.match(/<p class="gt-legend"><span class="gt-legend-item gt-legend-item--tied">Tied · the organiser&#39;s tiebreaker match decides it<\/span><\/p>/g) || []).length, 1);
});

test('inter-club: the standings carry a one-line key for the short labels, once', () => {
  const html = teamStandingsHTML(modelOf(PLAYED()), {});
  assert.equal((html.match(/class="gt-key"/g) || []).length, 1);
  assert.match(html, /MU matchups won–lost · M matches won–lost · PD point differential \(PF − PA\)/);
});

// ---- pointMeasure on the other two tables ----------------------------------------------------------------------------

const pastModel = (extra) => buildDayModel(eventConfigFrom({ events: { e: { type: 'team', days: {}, ...extra } } }, 'e'), { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, '1,A v B,,9:00 AM,Court 1,A_1,p,q,11,B_1,r,s,5'].join(NL),
    standingsCsv: 'teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket' + NL + 'A,Alpha,11,5,2.2,1' + NL + 'B,Beta,5,11,0.4545,1' }] }, { alwaysLive: true });

test('a past event (no pointMeasure): its tables keep the quotient, in Control Center too', () => {
  for(const extra of [{}, { teamScoring: 'games' }]){
    const m = pastModel(extra);
    for(const hooks of [{}, { bothMeasures: true }]){
      const html = groupTableHTML(m, '1', m.standings, hooks);
      assert.match(html, /<th class="num">Quotient<\/th><\/tr>/, JSON.stringify(extra));
      assert.doesNotMatch(html, /PD/);
    }
  }
});

test('pointMeasure "differential" on the points and games tables: PD in public, PD and Quotient in Control Center', () => {
  for(const extra of [{}, { teamScoring: 'games' }]){
    const m = pastModel({ ...extra, pointMeasure: 'differential' });
    const pub = groupTableHTML(m, '1', m.standings);
    assert.match(pub, /<th class="num">PD<\/th><\/tr>/, JSON.stringify(extra));
    assert.match(pub, /<td class="q">\+6<\/td>/);
    assert.doesNotMatch(pub, /Quotient/);
    const cc = groupTableHTML(m, '1', m.standings, { bothMeasures: true });
    assert.match(cc, /<th class="num">PD<\/th><th class="num">Quotient<\/th><\/tr>/);
  }
});

test('rankNumbers false (the Hub): the same order, flags and bars, but no rank numbers and no # head', () => {
  const m = modelOf(PLAYED());
  const html = groupTableHTML(m, 'A', m.standings, { rankNumbers: false });
  assert.deepEqual(names(html), ['Aces', 'Cats', 'Bolts']);
  assert.match(html, /<th class="rk"><\/th><th>Team<\/th>/);
  assert.equal((html.match(/<td class="rk"><\/td>/g) || []).length, 3);
  assert.doesNotMatch(html, /<td class="rk">\d/);
});
