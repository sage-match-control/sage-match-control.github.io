// The Hub's crowd walls' markup (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.2, §6.6, §7.11):
// the live wall's face-off cards with the players most prominent and "No match playing" on an idle court; the
// standings wall's views, its marked leaders, Round 2's "Winner of A", Day 2's two halves and Prime's key; the tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { wallLiveHTML, wallStandingsHTML, wallHeadHTML } from '../../../lib/v1/views/hub-wall.js';
import { wallStandingsPlan } from '../../../lib/v1/domain/team-wall.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
const mu = (matchUp, x, y, scores, { pairs = ['1', '2', '3'], live = [], courts = [1, 2, 3] } = {}) => pairs.map((p, i) => {
  num++;
  const [a, b] = scores && scores[i] ? scores[i] : [null, null];
  return `${num},${matchUp},${live.includes(i) ? `Court ${courts[i]}` : ''},9:00 AM,Court ${courts[i]},${x}_${p},Ann ${x},Bea ${x},${a ?? ''},${y}_${p},Cy ${y},Di ${y},${b ?? ''}`;
});
const WIN = [[11, 3], [11, 4], [11, 5]];
const PAIRS = { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } };
const modelOf = (ev, standings, rows) => buildDayModel(ev, { key: 'd' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: standings }] }, { alwaysLive: true });

const D1 = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...['A1', 'A2', 'B1', 'B2'].map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const d1Event = () => eventConfigFrom({ events: { e: { type: 'team', title: 'Inter-Club', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B'] }, display: { pairs: PAIRS, seedLabels: { 'RR2-A': 'Winner of A', 'RR2-B': 'Winner of B', 'SF-1': 'Winner of Bracket 1' } }, days: {} } } }, 'e');
const day1 = ({ r1 = false, live = false } = {}) => { num = 0; return modelOf(d1Event(), D1, [
  ...mu('A1 v A2', 'A1', 'A2', r1 ? WIN : (live ? [[11, 6]] : null), { live: live ? [1] : [] }), ...mu('B1 v B2', 'B1', 'B2', r1 && WIN, { courts: [4, 5, 6] }),
  ...mu('RR2-A v RR2-B', r1 ? 'RR2-A1' : 'RR2-A', r1 ? 'RR2-B1' : 'RR2-B', null, { courts: [7, 8, 9] }),
  ...mu('SF-1 v SF-2', 'SF-1', 'SF-2', null, { courts: [10, 11, 18] }),
]); };

const D2 = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Select A1,0,0,-,A,Select', 'SA2,Select A2,0,0,-,A,Select', 'SB1,Select B1,0,0,-,B,Select', 'SB2,Select B2,0,0,-,B,Select',
  'PA,Prime A,0,0,-,Prime,Prime', 'PB,Prime B,0,0,-,Prime,Prime'].join(NL);
const day2 = () => { num = 0; return modelOf(eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  divisions: { Select: '#3E5C76', Prime: '#8E3B46' }, display: { pairs: PAIRS }, days: {} } } }, 'e'), D2, [
  ...mu('SA1 v SA2', 'SA1', 'SA2', null), ...mu('PA v PB', 'PA', 'PB', [[11, 3], [4, 11]], { pairs: ['1', '2', 'TB'], live: [2], courts: [4, 5, 6] }),
  ...mu('QF-1A v QF-2A', 'QF-1A', 'QF-2A', null, { courts: [7, 8, 9] }),
]); };

test('the live wall: a face-off card per court, the players the most prominent text, "No match playing" when idle', () => {
  const html = wallLiveHTML(day1({ live: true }));
  assert.equal((html.match(/class="hw-court /g) || []).length, 18, 'courts 1 to 18');
  assert.equal((html.match(/<div class="hw-col">/g) || []).length, 2);
  assert.match(html, /<div class="hw-court is-live">\s*<div class="hw-court-no"><small>Court<\/small>2<\/div>\s*<div class="hw-meta"><span class="hw-num" title="Match 2">#2<\/span><span class="hw-pair">MD<\/span><span class="hw-stage">Bracket A<\/span><\/div>/);
  assert.match(html, /<span class="hw-name">Team A1<\/span>\s*<span class="hw-players">Ann A1<i>&amp;<\/i>Bea A1<\/span>/);
  assert.match(html, /<span class="hw-vs">vs<\/span>/);
  assert.match(html, /<div class="hw-mu"><small>Matchup<\/small><b>1–0<\/b><\/div>/);
  assert.match(html, /<div class="hw-court is-idle"><div class="hw-court-no"><small>Court<\/small>1<\/div><div class="hw-idle">No match playing<\/div><\/div>/);
});

test('the live wall on Day 2: the division\'s stripe and chip, a Prime decider named "XD decider" at 1–1', () => {
  const html = wallLiveHTML(day2());
  assert.match(html, /<div class="hw-court is-live has-div" style="--div:#8E3B46">\s*<div class="hw-court-no"><small>Court<\/small>6<\/div>/);
  assert.match(html, /<span class="hw-pair">XD decider<\/span><span class="hw-stage">Prime<\/span><span class="hw-div">Prime<\/span>/);
  assert.match(html, /<small>Matchup<\/small><b>1–1<\/b>/);
});

test('the standings wall, Round 1: every bracket\'s table with Matchups, Matches, PF, PA and PD, each leader marked', () => {
  const m = day1({ r1: true });
  const { title, stage, html } = wallStandingsHTML(m, wallStandingsPlan(m, new URLSearchParams('view=round1')));
  // The head reads "Standings", then the stage.
  assert.equal(title, 'Standings');
  assert.equal(stage, 'Round 1');
  assert.equal((html.match(/class="hw-table"/g) || []).length, 2);
  assert.match(html, /<tr><th class="tm">Team<\/th><th class="wl" title="Matchups won–lost">Matchups<\/th><th class="wl">Matches<\/th><th class="pt pf">PF<\/th><th class="pt">PA<\/th><th class="ms">PD<\/th>/);
  assert.equal((html.match(/<tr class="lead">/g) || []).length, 2, 'one leader a bracket');
  // In rank order, but with no rank numbers: no # column at all.
  assert.doesNotMatch(html, /class="rk"|c-rk|>#</);
  assert.match(html, /<tr class="lead">\s*<td class="tm">/);
  // Each column's width is set on a <col>, in the table's own type, not on its smaller header cell.
  assert.match(html, /<colgroup><col class="c-tm"><col class="c-wl"><col class="c-wl"><col class="c-pt"><col class="c-pt"><col class="c-ms"><\/colgroup>/);
  assert.match(html, /<div class="hw-grid hw-grid-4 hw-grid-auto">/, 'the number to a row is fitted to the screen');
  assert.match(html, /<p class="hw-key">Matchups and Matches won–lost · PF points for · PA points against · PD point differential \(PF − PA\)<\/p>/);
  // The key sits at the top, under the head's title, above the tables.
  assert.match(html, /^<div class="hw-standings hw-round1"><p class="hw-key">[^<]*<\/p><div class="hw-grid/);
});

test('the standings wall, Round 2: a seat\'s team with "Winner of A" under it', () => {
  const m = day1({ r1: true });
  const { title, stage, html } = wallStandingsHTML(m, wallStandingsPlan(m));
  assert.equal(title, 'Standings');
  assert.equal(stage, 'Round 2');
  assert.match(html, /<td class="tm"><span class="tm-in">Team A1<\/span><small>Winner of A<\/small>/);
});

test('the standings wall, Playoffs: the tree with its seeds, its boxes and Gold', () => {
  const m = day1();
  const { html } = wallStandingsHTML(m, wallStandingsPlan(m, new URLSearchParams('view=playoffs')));
  assert.match(html, /<div class="hw-tree" style="--tcols:2">/, 'the seeds, then the semifinals: this day has no medal matchups');
  assert.match(html, /<small>Winner of Bracket 1<\/small><b>Not decided<\/b>/);
});

test('Day 2\'s standings wall: two halves, each in its division\'s colour; Prime\'s table with Match pts, Played and its key', () => {
  const m = day2();
  const { title, stage, html } = wallStandingsHTML(m, wallStandingsPlan(m));
  assert.equal(title, 'Standings');
  assert.equal(stage, 'Select Groups · Prime Eliminations', "each half's stage");
  assert.equal((html.match(/<section class="hw-half"/g) || []).length, 2);
  assert.match(html, /<section class="hw-half" style="--div:#3E5C76"><h2 class="hw-half-title"><span>Select<\/span>Groups<\/h2>/);
  assert.match(html, /<section class="hw-half" style="--div:#8E3B46"><h2 class="hw-half-title"><span>Prime<\/span>Eliminations<\/h2>/);
  assert.match(html, /<th class="wl">Match pts<\/th><th class="pt pf">PF<\/th><th class="pt">PA<\/th><th class="ms">PD<\/th><th class="pl">Played<\/th>/);
  assert.match(html, /<p class="hw-key">Match pts: 3 for a 2–0 win/);
  // Each half's key sits under its title, above its tables.
  assert.equal((html.match(/<\/h2><p class="hw-key">[^<]*<\/p><div class="hw-grid/g) || []).length, 2);
});

test('Day 2\'s standings wall: Select\'s tables have no Matchups column and its key names Matches alone; Prime\'s keep it', () => {
  const m = day2();
  const { html } = wallStandingsHTML(m, wallStandingsPlan(m));
  const [select, prime] = html.split('<section class="hw-half"').slice(1);
  assert.match(select, /<colgroup><col class="c-tm"><col class="c-wl"><col class="c-pt"><col class="c-pt"><col class="c-ms"><\/colgroup>/);
  assert.match(select, /<tr><th class="tm">Team<\/th><th class="wl">Matches<\/th><th class="pt pf">PF<\/th>/);
  assert.doesNotMatch(select, /Matchups/);
  assert.match(select, /<p class="hw-key">Matches won–lost · PF points for · PA points against · PD point differential \(PF − PA\)<\/p>/);
  assert.equal((select.match(/<td class="wl">/g) || []).length, 4, 'one won–lost cell for each of the four teams');
  assert.match(prime, /<th class="wl" title="Matchups won–lost">Matchups<\/th><th class="wl">Match pts<\/th>/);
});

test('the standings wall, Round 2: the key under the title, above the tables', () => {
  const m = day1({ r1: true });
  const { html } = wallStandingsHTML(m, wallStandingsPlan(m));
  assert.match(html, /^<div class="hw-standings hw-round2"><p class="hw-key">[^<]*<\/p><div class="hw-grid/);
});

test('a day of neither shape has no standings wall; the head names the event and the view', () => {
  num = 0;
  const m = modelOf(eventConfigFrom({ events: { e: { type: 'team', title: 'Plain', days: {} } } }, 'e'),
    ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket', 'A,Aces,0,0,-,1', 'B,Bolts,0,0,-,1'].join(NL), mu('A v B', 'A', 'B', WIN));
  assert.match(wallStandingsHTML(m, wallStandingsPlan(m)).html, /No standings wall for this day/);
  assert.match(wallHeadHTML(m, 'Live matches', 'Dec 5'), /<span class="hw-event">Plain<\/span>\s*<b class="hw-title">Live matches<\/b><span class="hw-note">Dec 5<\/span>/);
});

test('the head as the Hub bar: the SAGE logo, then the title graphic in place of the name', () => {
  num = 0;
  const m = modelOf(eventConfigFrom({ events: { e: { type: 'team', title: 'Plain', days: {} } } }, 'e'),
    ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket', 'A,Aces,0,0,-,1', 'B,Bolts,0,0,-,1'].join(NL), mu('A v B', 'A', 'B', WIN));
  const head = wallHeadHTML(m, 'Live matches', 'Dec 5', { logo: '/assets/logo-landscape.png', art: 'assets/title.webp' });
  assert.match(head, /^<header class="hw-head hw-head-art"><img class="hw-logo" src="\/assets\/logo-landscape.png" alt="S.A.G.E. Match Control Experts" height="36"><img class="hw-art" src="assets\/title.webp" alt="Plain" height="56">\s*<b class="hw-title">Live matches<\/b>/);
  assert.doesNotMatch(head, /hw-event/);
  assert.doesNotMatch(head, /hw-stage/, 'no stage unless given');
  assert.match(wallHeadHTML(m, 'Standings', 'Dec 5', { stage: 'Round 1' }),
    /<b class="hw-title">Standings<\/b><span class="hw-stage">Round 1<\/span><span class="hw-note">Dec 5<\/span>/);
  // A logo without a graphic: the dark strip, the logo before the event's name.
  assert.match(wallHeadHTML(m, 'Live matches', '', { logo: '/assets/logo-landscape-white.png' }),
    /^<header class="hw-head"><img class="hw-logo" src="\/assets\/logo-landscape-white.png"[^>]*><span class="hw-event">Plain<\/span>/);
  // The organiser: its label and logo before the note, hidden until css/hub-wall.css shows it; none without a logo.
  const organiser = { src: 'assets/daily-rally.webp', label: 'Organized by:', alt: 'Daily Rally' };
  assert.match(wallHeadHTML(m, 'Standings', 'Dec 5', { art: 'assets/title.webp', stage: 'Round 1', organiser }),
    /<span class="hw-stage">Round 1<\/span><span class="hw-org" hidden><span class="hw-org-label">Organized by:<\/span><img class="hw-org-logo" src="assets\/daily-rally.webp" alt="Daily Rally" height="56"><\/span><span class="hw-note">Dec 5<\/span><\/header>$/);
  assert.doesNotMatch(wallHeadHTML(m, 'Live matches', 'Dec 5', { organiser: { src: '' } }), /hw-org/);
  assert.doesNotMatch(head, /hw-org/, 'no organiser unless given');
});

// Phase 12 (§7.14): each team's logo where its mark sits, from events.json's display.teamLogos.
const LOGOS = Object.fromEntries(['A1', 'A2', 'B1', 'B2', 'SA1', 'PA'].map(c => [c, `/events/e/assets/teams/${c}.png`]));
const withLogos = m => ({ ...m, event: { ...m.event, teamLogos: LOGOS } });
const logo = c => `<img class="team-logo" src="/events/e/assets/teams/${c}.png" alt="" aria-hidden="true">`;

test('the walls show each team\'s logo before its name: the live wall, every table, and a typed-in seat; none without logos', () => {
  const live = wallLiveHTML(withLogos(day1({ live: true })));
  assert.ok(live.includes(`<span class="hw-name">${logo('A1')}Team A1</span>`), 'live wall, left team');
  assert.ok(live.includes(`<span class="hw-name">${logo('A2')}Team A2</span>`), 'live wall, right team');
  const r1 = withLogos(day1({ r1: true }));
  assert.ok(wallStandingsHTML(r1, wallStandingsPlan(r1, new URLSearchParams('view=round1'))).html.includes(`<td class="tm"><span class="tm-in">${logo('B2')}Team B2</span></td>`), 'Round 1');
  assert.ok(wallStandingsHTML(r1, wallStandingsPlan(r1)).html.includes(`<td class="tm"><span class="tm-in">${logo('A1')}Team A1</span><small>Winner of A</small>`), 'Round 2: the seat\'s typed team');
  const po = withLogos(day1());
  assert.doesNotMatch(wallStandingsHTML(po, wallStandingsPlan(po, new URLSearchParams('view=playoffs'))).html, /team-logo/, 'no seat decided yet');
  const d2 = withLogos(day2());
  assert.ok(wallStandingsHTML(d2, wallStandingsPlan(d2)).html.includes(`<td class="tm"><span class="tm-in">${logo('PA')}Prime A</span></td>`), 'Day 2, Prime');
  assert.ok(wallLiveHTML(d2).includes(`${logo('PA')}Prime A`), 'Day 2, live: the Prime matchup on court');
  for (const m of [day1({ live: true }), day1({ r1: true }), day2()]) {
    assert.doesNotMatch(wallLiveHTML(m) + wallStandingsHTML(m, wallStandingsPlan(m)).html, /team-logo|team-mark/);
  }
});
