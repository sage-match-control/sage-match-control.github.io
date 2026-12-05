// The Pampanga Inter-Club's Hub (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.4, §6.6, §7.10):
// Standings as tabs with a dropdown, a single bracket with where its winner goes and its matchups, rows that open the
// team, and Match Finder's roster, summary card and matchup cards in that order; the links both ways; and none of it
// without the options, so a past team event's pages are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { teamStandingsTabsHTML, teamStandingsHTML, groupTableHTML, teamResultHTML, playerResultHTML, buildTeamIndex, createTeams, matchupCardHTML } from '../../../lib/v1/views/teams.js';
import { teamSummaryHTML, pairRosterHTML, teamPairs } from '../../../lib/v1/views/team-summary.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
const NAMES = { 1: ['Ana', 'Bea'], 2: ['Carl', 'Dan'], 3: ['Eli', 'Fay'], TB: ['Gil', 'Hana'] };
const mu = (matchUp, x, y, scores, { pairs = ['1', '2', '3'], time = '9:00 AM' } = {}) => pairs.map((p, i) => {
  num++;
  const [a, b] = scores && scores[i] ? scores[i] : [null, null];
  const n = side => NAMES[p].map(v => `${v} ${side}`);
  return `${num},${matchUp},,${time},Court ${i + 1},${x}_${p},${n(x).join(',')},${a ?? ''},${y}_${p},${n(y).join(',')},${b ?? ''}`;
});
const WIN = [[11, 3], [11, 4], [11, 5]];

const DAY1_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  ...['A1', 'A2', 'B1', 'B2'].map(c => `${c},Team ${c},0,0,-,${c[0]},Choice`)].join(NL);
const day1Event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  round2: { 1: ['A', 'B'] }, display: { pairs: { 1: { full: "Women's Doubles", short: 'WD' }, 2: { full: "Men's Doubles", short: 'MD' }, 3: { full: 'Mixed Doubles', short: 'XD' } }, seedLabels: { 'RR2-A': 'Winner of A', 'RR2-B': 'Winner of B', 'SF-1': 'Winner of Bracket 1' } }, days: {} } } }, 'e');
const modelOf = (ev, standings, rows) => buildDayModel(ev, { key: 'd1' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: standings }] }, { alwaysLive: true });
const day1 = (played = true) => { num = 0; return modelOf(day1Event(), DAY1_STANDINGS, [
  ...mu('A1 v A2', 'A1', 'A2', played && WIN), ...mu('B1 v B2', 'B1', 'B2', played && WIN),
  ...mu('RR2-A v RR2-B', played ? 'RR2-A1' : 'RR2-A', played ? 'RR2-B1' : 'RR2-B', null, { time: '11:00 AM' }),
  ...mu('SF-1 v SF-2', 'SF-1', 'SF-2', null, { time: '1:00 PM' }),
]); };

const DAY2_STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Select A1,0,0,-,A,Select', 'SA2,Select A2,0,0,-,A,Select', 'PA,Prime A,0,0,-,Prime,Prime', 'PB,Prime B,0,0,-,Prime,Prime'].join(NL);
const day2 = () => { num = 0; return modelOf(eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential', days: {} } } }, 'e'),
  DAY2_STANDINGS, [...mu('SA1 v SA2', 'SA1', 'SA2', WIN), ...mu('PA v PB', 'PA', 'PB', [[11, 3], [11, 4]], { pairs: ['1', '2', 'TB'] }),
    ...mu('QF-1A v QF-2A', 'QF-1A', 'QF-2A', null), ...mu('SF-P1 v SF-P2', 'SF-P1', 'SF-P2', null, { pairs: ['1', '2', 'TB'] })]); };

// ---- the tabs -------------------------------------------------------------------------------------------------

test('Day 1: three round tabs, the open one marked, and a Bracket dropdown whose choices follow it', () => {
  const m = day1();
  const html = teamStandingsTabsHTML(m, { tab: 'round1', choice: 'all' });
  assert.deepEqual([...html.matchAll(/data-standings-tab="([^"]+)">([^<]+)</g)].map(x => [x[1], x[2]]), [['round1', 'Round 1'], ['round2', 'Round 2'], ['playoffs', 'Playoffs']]);
  assert.match(html, /class="ts-tab active" aria-selected="true" data-standings-tab="round1"/);
  assert.match(html, /<label class="ts-choice"><span>Bracket<\/span><select data-standings-select>/);
  assert.deepEqual([...html.matchAll(/<option value="([^"]+)"/g)].map(x => x[1]), ['all', 'A', 'B']);
  assert.equal((html.match(/class="group-card"/g) || []).length, 2, 'All brackets: both Round 1 tables');
  const r2 = teamStandingsTabsHTML(m, { tab: 'round2', choice: 'all' });
  assert.deepEqual([...r2.matchAll(/<option value="([^"]+)"/g)].map(x => x[1]), ['all', '1']);
  assert.doesNotMatch(teamStandingsTabsHTML(m, { tab: 'playoffs', choice: null }), /<select/, 'the Playoffs tab has no dropdown');
});

test('a single bracket: its table, where its winner goes (with the team now there) and its matchups', () => {
  const html = teamStandingsTabsHTML(day1(), { tab: 'round1', choice: 'A' });
  assert.equal((html.match(/class="group-card"/g) || []).length, 1);
  assert.match(html, /<h3 class="group-title">Bracket A/);
  assert.match(html, /<div class="ts-advance"><div class="ts-advance-title">The winner goes to Round 2 · Bracket 1<\/div><ul><li><span class="ts-slot">Winner of A<\/span><b>Team A1<\/b><\/li><\/ul><\/div>/);
  assert.match(html, /<div class="section-caption">Matchups<\/div>/);
  assert.equal((html.match(/class="tm-card/g) || []).length, 1, 'bracket A\'s one matchup');
  assert.match(html, /<option value="A" selected>/);
  const r2 = teamStandingsTabsHTML(day1(false), { tab: 'round2', choice: '1' });
  assert.match(r2, /The winner goes to the Semifinals[\s\S]*Winner of Bracket 1<\/span><i>not decided yet<\/i>/);
});

test('Day 2: a tab per division; Prime picks Eliminations or Playoffs', () => {
  const m = day2();
  const html = teamStandingsTabsHTML(m, { tab: 'Prime', choice: 'eliminations' });
  assert.deepEqual([...html.matchAll(/data-standings-tab="([^"]+)"/g)].map(x => x[1]), ['Select', 'Prime']);
  assert.match(html, /<span>Show<\/span>/);
  assert.deepEqual([...html.matchAll(/<option value="([^"]+)"/g)].map(x => x[1]), ['eliminations', 'playoffs']);
  assert.match(html, /<h3 class="group-title">Prime/);
  assert.match(html, />Pts<\/th>/, 'Prime\'s table');
  const po = teamStandingsTabsHTML(m, { tab: 'Prime', choice: 'playoffs' });
  assert.match(po, /<div class="section-caption">Semifinals<\/div>/);
  assert.doesNotMatch(po, /Quarterfinals/, 'Select\'s quarterfinal is not Prime\'s');
  assert.match(teamStandingsTabsHTML(m, { tab: 'Select', choice: 'playoffs' }), /<div class="section-caption">Quarterfinals<\/div>/);
});

test('a day of neither shape gets no tabs (every past team event)', () => {
  num = 0;
  const m = modelOf(eventConfigFrom({ events: { e: { type: 'team', days: {} } } }, 'e'),
    ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket', 'A,Aces,0,0,-,1', 'B,Bolts,0,0,-,1'].join(NL), mu('A v B', 'A', 'B', WIN));
  assert.equal(teamStandingsTabsHTML(m, { tab: 'round1', choice: 'all' }), '');
});

// ---- rows that open the team ------------------------------------------------------------------------------------

test('with openRows a team\'s row opens it, a Round 2 seat its typed team; markTeam marks its rows; without, the markup is unchanged', () => {
  const m = day1();
  const plain = groupTableHTML(m, 'A', m.standings.filter(s => s.bracket === 'A'));
  assert.doesNotMatch(plain, /rr-open|ts-marked/);
  const open = groupTableHTML(m, 'A', m.standings.filter(s => s.bracket === 'A'), { openRows: true, markTeam: 'A1' });
  assert.match(open, /<tr class="rr-open ts-marked gt-row--adv" data-team="A1" tabindex="0">/);
  assert.match(open, /<tr class="rr-open" data-team="A2" tabindex="0">/);
  assert.match(open, /<span class="rr-open-mark" aria-hidden="true">›<\/span>/);
  const r2 = teamStandingsTabsHTML(m, { tab: 'round2', choice: 'all' }, {}, { openRows: true });
  assert.match(r2, /<tr class="rr-open" data-team="A1" tabindex="0">/, 'the seat RR2-A1 opens A1');
  assert.equal(teamStandingsHTML(m, {}, {}).includes('rr-open'), false);
});

// ---- Match Finder -----------------------------------------------------------------------------------------------

test('a team search: the name, the pairs, the summary card, then the matchup cards; without summaryCard, as before', () => {
  const m = day1();
  const entry = buildTeamIndex(m).find(e => e.kind === 'team' && e.base === 'A1');
  const html = teamResultHTML(m, entry, new Set(), { summaryCard: true });
  const at = s => html.indexOf(s);
  assert.ok(at('<h2>') < at('ts-pairs') && at('ts-pairs') < at('team-summary') && at('team-summary') < at('class="tm-card'), 'name, pairs, card, matchups');
  assert.match(html, /<span class="ts-pair-label" title="Women[^"]*">WD<\/span><span><button type="button" class="finder-link" data-finder-player="Ana A1">Ana A1<\/button> &amp; <button type="button" class="finder-link" data-finder-player="Bea A1">Bea A1<\/button><\/span>/,
    'each pair\'s players open their own search');
  assert.match(pairRosterHTML(m, 'A1'), /<span>Ana A1 &amp; Bea A1<\/span>/, 'without links, plain names');
  assert.doesNotMatch(teamResultHTML(m, entry, new Set(), {}), /team-summary|ts-pairs/);
});

test('a player search: the roster card\'s team name opens the team, every other player\'s name opens that player', () => {
  num = 0;
  const m = buildDayModel(day1Event(), { key: 'd1' }, { isLive: true, facilities: [{ name: 'F',
    matchesCsv: [HEADER, ...mu('A1 v A2', 'A1', 'A2', WIN)].join(NL), standingsCsv: DAY1_STANDINGS,
    rosterCsv: ['teamCode,player,level,gender', 'A1,Ana A1,Ch,W', 'A1,Carl A1,Ch,M'].join(NL) }] }, { alwaysLive: true });
  const entry = buildTeamIndex(m).find(e => e.kind === 'player' && e.name === 'Carl A1');
  const html = playerResultHTML(m, entry, new Set(), { summaryCard: true });
  assert.match(html, /<div class="roster-head"><button type="button" class="rt-name finder-link" data-finder-team="A1">[^]*?Team A1<\/button>/);
  assert.match(html, /data-finder-player="Ana A1">Ana A1<\/button>/);
  assert.doesNotMatch(html, /data-finder-player="Carl A1"/, 'the searched player is not a link');
  assert.match(html, /<li class="me"><span>Carl A1<\/span>/);
});

test('createTeams: a result\'s team or player name runs that search', () => {
  const m = day1();
  const resultsEl = fakeEl(), input = { ...fakeEl(), value: '' };
  const runs = [];
  const finder = { selection: null, refresh(){}, updateClear(){}, run(){ runs.push(finder.selection); } };
  const teams = createTeams({ getModel: () => m, getFinder: () => finder, input, acList: fakeEl(), resultsEl, saveSearch(){}, onSearched: () => true });
  teams.delegate.rebuildIndex();
  fire(resultsEl, 'click', { target: target('[data-finder-team]', { finderTeam: 'A1' }) });
  assert.equal(input.value, 'Team A1');
  assert.deepEqual([runs[0].kind, runs[0].base], ['team', 'A1']);
  fire(resultsEl, 'click', { target: target('[data-finder-player]', { finderPlayer: 'Ana A1' }) });
  assert.equal(input.value, 'Ana A1');
  assert.deepEqual([runs[1].kind, runs[1].name], ['player', 'Ana A1']);
  fire(resultsEl, 'click', { target: target('[data-finder-player]', { finderPlayer: 'Nobody' }) });
  assert.equal(runs.length, 2, 'a name the index does not know runs nothing');
});

test('a player search: the roster as today, then the team\'s summary card, then the player\'s matches', () => {
  const m = day1();
  const entry = buildTeamIndex(m).find(e => e.kind === 'player' && e.name === 'Carl A1');
  const html = playerResultHTML(m, entry, new Set(), { summaryCard: true });
  assert.ok(html.indexOf('team-summary') > -1 && html.indexOf('team-summary') < html.indexOf('class="tm-card'));
  assert.match(html, /data-standings-mark="A1"/, 'the card is the player\'s team\'s');
  assert.doesNotMatch(playerResultHTML(m, entry, new Set(), {}), /team-summary/);
});

test('the card: the division, the round and bracket, the rank, the stats with the event\'s measure, and links into Standings', () => {
  const html = teamSummaryHTML(day1(), 'A1');
  assert.match(html, /<span class="ps-pill ps-cat">Choice Division<\/span><span class="ps-pill ps-bracket">Round 2 · Bracket 1<\/span>/);
  assert.match(html, /<span class="ps-status ps-status--in">In Round 2<\/span>/);
  assert.match(html, /<button type="button" class="ts-standing" data-standings-tab="round2" data-standings-choice="1" data-standings-mark="A1">/);
  assert.match(html, /See Bracket 1 in Standings ›/);
  assert.match(html, /<small>Matchups<\/small><b>0–0<\/b>[\s\S]*<small>Matches<\/small>[\s\S]*<small>PD<\/small>/);
  assert.match(html, /<div class="ps-playoffs-title">Progression<\/div><button type="button" class="ps-round ts-round" data-standings-tab="round1" data-standings-choice="A" data-standings-mark="A1">/);
  assert.match(html, /Finished 1st of 2 · into Round 2/);
});

test('a Select team\'s card has no Matchups stat (Select ranks by matches won): four stats, in a row of four', () => {
  const html = teamSummaryHTML(day2(), 'SA1');
  assert.doesNotMatch(html, /<small>Matchups<\/small>/);
  assert.match(html, /<div class="ps-stats ts-stats ts-stats--4"><div class="ps-stat" title="Matches won–lost"><small>Matches<\/small><b>3–0<\/b>/);
  assert.match(teamSummaryHTML(day2(), 'PA'), /<div class="ps-stats ts-stats"><div class="ps-stat" title="Matchups won–lost"><small>Matchups<\/small>/, 'Prime keeps it');
});

test('a Prime team\'s card shows match points, and its pairs are WD and MD alone, with no decider line', () => {
  const m = day2();
  assert.match(teamSummaryHTML(m, 'PA'), /<small>Match pts<\/small><b>3<\/b>/);
  assert.deepEqual(teamPairs(m, 'PA').map(p => p.players), [['Ana PA', 'Bea PA'], ['Carl PA', 'Dan PA']], 'the decider is not a fixed pair');
  const pairs = pairRosterHTML(m, 'PA');
  assert.equal((pairs.match(/<li>/g) || []).length, 2);
  assert.doesNotMatch(pairs, /decider|Any one man/i);
  // A decider's players are still found by name, with the decider among their matches.
  const gil = buildTeamIndex(m).find(e => e.kind === 'player' && e.name === 'Gil PA');
  assert.ok(gil && gil.matchNums.length === 1, 'the decider is the player\'s match');
});

test('before the day goes live the card is the next-matchup block alone', () => {
  num = 0;
  const m = buildDayModel(day1Event(), { key: 'd1' }, { isLive: false, facilities: [{ name: 'F', matchesCsv: [HEADER, ...mu('A1 v A2', 'A1', 'A2', null)].join(NL), standingsCsv: DAY1_STANDINGS }] }, { now: 0 });
  const html = teamSummaryHTML(m, 'A1');
  assert.match(html, /Next matchup/);
  assert.doesNotMatch(html, /ps-rank|Progression/);
});

// ---- the wiring: the tabs, the dropdown, the rows and the card's links -----------------------------------------

function fakeEl(){
  const handlers = {};
  return {
    innerHTML: '', handlers,
    addEventListener(type, fn){ (handlers[type] = handlers[type] || []).push(fn); },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    classList: { add(){}, remove(){} },
  };
}
const target = (selector, dataset = {}, extra = {}) => ({ closest: s => (s.split(',').some(x => x.trim() === selector) || s === selector ? { dataset, ...extra } : null) });
const fire = (el, type, e) => (el.handlers[type] || []).forEach(fn => fn({ preventDefault(){}, key: 'Enter', ...e }));

test('createTeams: the tabs, the dropdown and the rows work, the choice is remembered per day, and the card\'s links open Standings with the team marked', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const m = day1();
  const standingsEl = fakeEl(), resultsEl = fakeEl();
  const opened = [];
  let openedStandings = 0;
  let teams;
  teams = createTeams({
    getModel: () => m, getFinder: () => ({}), input: fakeEl(), acList: fakeEl(), resultsEl, standingsEl, saveSearch(){},
    renderStandings: () => teams.renderStandings(),
    standingsTabs: true, storageKey: 'e.standings', summaryCard: true,
    onTeamSelect: code => opened.push(code), onOpenStandings: () => { openedStandings++; teams.renderStandings(); },
  });
  teams.renderStandings();
  assert.match(standingsEl.innerHTML, /class="ts-tab active" aria-selected="true" data-standings-tab="round2"/, 'opens on the round in play');

  fire(standingsEl, 'click', { target: target('[data-standings-tab]', { standingsTab: 'round1' }) });
  assert.match(standingsEl.innerHTML, /data-standings-tab="round1"[^>]*>Round 1/);
  assert.match(standingsEl.innerHTML, /class="ts-tab active" aria-selected="true" data-standings-tab="round1"/);
  fire(standingsEl, 'change', { target: target('[data-standings-select]', {}, { value: 'B' }) });
  assert.match(standingsEl.innerHTML, /<option value="B" selected>/);
  assert.deepEqual(JSON.parse(store.get('e.standings.d1')), { tab: 'round1', choice: 'B', auto: 'round2' });

  fire(standingsEl, 'click', { target: target('tr.rr-open', { team: 'B2' }) });
  fire(standingsEl, 'keydown', { target: target('tr.rr-open', { team: 'B1' }) });
  assert.deepEqual(opened, ['B2', 'B1']);

  // a fresh page keeps the reader's choice while the play is where it was
  teams.reset();
  teams.renderStandings();
  assert.match(standingsEl.innerHTML, /<option value="B" selected>/);

  fire(resultsEl, 'click', { target: target('[data-standings-tab]', { standingsTab: 'round1', standingsChoice: 'A', standingsMark: 'A1' }) });
  assert.equal(openedStandings, 1);
  assert.match(standingsEl.innerHTML, /<option value="A" selected>/);
  assert.match(standingsEl.innerHTML, /<tr class="rr-open ts-marked gt-row--adv" data-team="A1"/);
  delete globalThis.localStorage;
});

test('createTeams: summaryCard as a function of the model (Control Center, one page for every event) is asked at each search', () => {
  let m = day1();
  const resultsEl = fakeEl(), input = fakeEl();
  const finder = { selection: null, refresh(){}, renderIntro(){}, updateClear(){} };
  const teams = createTeams({
    getModel: () => m, getFinder: () => finder, input, acList: fakeEl(), resultsEl, standingsEl: fakeEl(), saveSearch(){},
    renderStandings(){}, standingsTabs: true, storageKey: 'e.standings',
    summaryCard: model => model.event.teamRanking === 'inter-club',
  });
  const search = () => { teams.delegate.rebuildIndex(); finder.selection = null; input.value = 'Team A1'; teams.delegate.run(); return resultsEl.innerHTML; };
  assert.match(search(), /class="pair-summary team-summary"/, 'the inter-club event: the card');
  num = 0;
  m = modelOf(eventConfigFrom({ events: { e: { type: 'team', days: {} } } }, 'e'), DAY1_STANDINGS, mu('A1 v A2', 'A1', 'A2', WIN));
  assert.doesNotMatch(search(), /team-summary/, 'another team event: no card');
});

// ---- a matchup card's stats line (§5.4: the event's measure in public, both in Control Center) ---------------------

test('a played matchup card shows each side\'s PD, not the quotient; Control Center\'s shows both', () => {
  const m = day1();
  const mu = m.team.matchups.find(x => x.matchUp === 'A1 v A2');
  const pub = matchupCardHTML(m, mu);
  assert.ok(pub.includes('<div class="tm-stats">PF&nbsp;33 · PA&nbsp;12 · PD&nbsp;+21</div>'), 'A1: +21');
  assert.ok(pub.includes('<div class="tm-stats">PF&nbsp;12 · PA&nbsp;33 · PD&nbsp;−21</div>'), 'A2: −21');
  assert.doesNotMatch(pub, /Q&nbsp;/);
  const cc = matchupCardHTML(m, mu, {}, new Set(), { bothMeasures: true });
  assert.ok(cc.includes('<div class="tm-stats">PF&nbsp;33 · PA&nbsp;12 · PD&nbsp;+21 · Q&nbsp;2.7500</div>'), 'Control Center: both');
});

// ---- the key above the tables ---------------------------------------------------------------------------------

test('the one-line key for the short labels sits above the bracket tables, in every view that has it', () => {
  const before = (html, label) => {
    const key = html.indexOf('class="gt-key"');
    assert.ok(key >= 0, `${label}: has the key`);
    assert.ok(key < html.indexOf('class="group-card"'), `${label}: the key comes before the first table`);
  };
  before(teamStandingsTabsHTML(day1(), { tab: 'round1', choice: 'all' }), 'Round 1, all brackets');
  before(teamStandingsTabsHTML(day1(), { tab: 'round1', choice: 'A' }), 'Round 1, one bracket');
  before(teamStandingsTabsHTML(day1(), { tab: 'round2', choice: 'all' }), 'Round 2, all brackets');
  before(teamStandingsTabsHTML(day1(), { tab: 'round2', choice: '1' }), 'Round 2, one bracket');
  before(teamStandingsHTML(day1(), {}), 'the untabbed standings');
});
