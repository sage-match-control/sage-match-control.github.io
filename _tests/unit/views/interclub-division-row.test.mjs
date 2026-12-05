// The Hub's division row on a day of two divisions (the Pampanga Inter-Club's Day 2; sage-docs/docs/specs/.../
// pampanga-interclub-year-end-2026-spec.md §6.6): views/teams.js's divisionBar and divisionChips options, and
// views/hub-bar.js's division row. Match Finder, Teams and Standings show the division the row picks; a search
// moves it to the team's; a team's place names its division; Live Matches' rows carry its chip; and without the
// options (Control Center, every other event) nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import {
  introHTML, rostersHTML, rosterCodesShown, teamStandingsTabsHTML, autocompleteHTML, autocompleteMatches,
  buildTeamIndex, teamResultHTML, liveRowHTML, entryPlaceText, createTeams,
} from '../../../lib/v1/views/teams.js';
import { divisionsRowHTML } from '../../../lib/v1/views/hub-bar.js';
import { withDivisionNames } from '../../../lib/v1/domain/team-division-view.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
let num = 0;
const mu = (matchUp, x, y, pairs = ['1', '2', '3']) => pairs.map((p, i) => {
  num++;
  return `${num},${matchUp},,9:00 AM,Court ${i + 1},${x}_${p},Ann ${x}${p},Bea ${x}${p},,${y}_${p},Ann ${y}${p},Bea ${y}${p},`;
});
const STANDINGS = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Bangers Team 1 (Select),0,0,-,A,Select', 'SA2,Cabalen (Select),0,0,-,A,Select',
  'SB1,Porac,0,0,-,B,Select', 'SB2,Paddle Up,0,0,-,B,Select',
  'PA,Bangers Team 1 (Prime),0,0,-,Prime,Prime', 'PB,Cabalen (Prime),0,0,-,Prime,Prime'].join(NL);
const ROSTER = ['teamCode,player,level,gender', 'SA1,Ann SA11,,W', 'SA2,Ann SA21,,W', 'SB1,Ann SB11,,W', 'SB2,Ann SB21,,W', 'PA,Ann PA1,,W', 'PB,Ann PB1,,W'].join(NL);
const event = () => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', pointMeasure: 'differential',
  divisions: { Select: '#3E5C76', Prime: '#8E3B46' }, days: {} } } }, 'e');
const day2 = ({ names = true } = {}) => {
  num = 0;
  const m = buildDayModel(event(), { key: 'd2' }, { isLive: true, facilities: [{ name: 'F', standingsCsv: STANDINGS, rosterCsv: ROSTER,
    matchesCsv: [HEADER, ...mu('SA1 v SA2', 'SA1', 'SA2'), ...mu('SB1 v SB2', 'SB1', 'SB2'), ...mu('PA v PB', 'PA', 'PB', ['1', '2', 'TB']),
      ...mu('SF-P1 v SF-P2', 'SF-P1', 'SF-P2', ['1', '2', 'TB'])].join(NL) }] }, { alwaysLive: true });
  return names ? withDivisionNames(m) : m;
};

// ---- the builders ---------------------------------------------------------------------------------------------

test('Match Finder\'s first screen: with a division, its counts, teams and matchups alone; without one, the whole day', () => {
  const m = day2();
  const index = buildTeamIndex(m);
  const stat = (html, label) => Number(new RegExp(`<b>(\\d+)</b><span>${label}</span>`).exec(html)[1]);
  const select = introHTML(m, index, 'hint', new Set(), { division: 'Select' });
  assert.equal(stat(select, 'Matches'), 6);
  assert.equal(stat(select, 'Matchups'), 2);
  assert.equal(stat(select, 'Teams'), 4);
  assert.deepEqual([...select.matchAll(/<h3>([^<]+)<\/h3>/g)].map(x => x[1]), ['Bracket A', 'Bracket B']);
  assert.doesNotMatch(select, /data-team="PA"/);
  assert.match(select, /All 2 matchups/);

  const prime = introHTML(m, index, 'hint', new Set(), { division: 'Prime' });
  assert.equal(stat(prime, 'Matches'), 6);
  assert.equal(stat(prime, 'Matchups'), 2);
  assert.equal(stat(prime, 'Teams'), 2);
  assert.deepEqual([...prime.matchAll(/<h3>([^<]+)<\/h3>/g)].map(x => x[1]), ['Prime'], 'a word bracket is named by the word alone');
  assert.match(prime, /data-team="PA"[^>]*>.*Bangers Team 1</);

  const all = introHTML(m, index, 'hint', new Set(), {});
  assert.equal(stat(all, 'Matches'), 12);
  assert.equal(stat(all, 'Teams'), 6);
});

test('the Teams tab: with a division, its rosters alone, and Expand all counts only those', () => {
  const m = day2();
  const select = rostersHTML(m, new Set(), { division: 'Select' });
  assert.deepEqual([...select.matchAll(/class="section-title">([^<]+)</g)].map(x => x[1]), ['Bracket A', 'Bracket B']);
  assert.equal((select.match(/data-roster-team=/g) || []).length, 4);
  assert.deepEqual(rosterCodesShown(m, 'Prime'), ['PA', 'PB']);
  assert.equal(rosterCodesShown(m, null).length, 6);
  assert.match(rostersHTML(m, new Set(['PA', 'PB']), { division: 'Prime' }), /data-roster-all="close">Collapse all/, 'every Prime roster open');
  assert.match(rostersHTML(m, new Set(['PA', 'PB']), {}), /data-roster-all="open">Expand all/, 'without a division, all six count');
  const prime = rostersHTML(m, new Set(), { division: 'Prime' });
  assert.deepEqual([...prime.matchAll(/class="section-title">([^<]+)</g)].map(x => x[1]), ['Prime']);
});

test('Standings: with the division row, a day of divisions draws no tabs of its own, and keeps its dropdown', () => {
  const m = day2();
  const own = teamStandingsTabsHTML(m, { tab: 'Prime', choice: 'eliminations' });
  assert.match(own, /data-standings-tab="Select"/);
  const barred = teamStandingsTabsHTML(m, { tab: 'Prime', choice: 'eliminations' }, {}, { divisionBar: true });
  assert.doesNotMatch(barred, /ts-tabs|data-standings-tab="Select"/);
  assert.match(barred, /<select data-standings-select>/);
});

test('a team\'s place: its division with the row, "Bracket A" without, never "Bracket Prime"', () => {
  const m = day2();
  const index = buildTeamIndex(m);
  const sa1 = index.find(e => e.base === 'SA1'), pa = index.find(e => e.base === 'PA');
  assert.equal(sa1.division, 'Select');
  assert.equal(entryPlaceText(sa1, { divisionBar: true }), 'Select · Bracket A');
  assert.equal(entryPlaceText(pa, { divisionBar: true }), 'Prime');
  assert.equal(entryPlaceText(sa1, {}), 'Bracket A');
  assert.equal(entryPlaceText(pa, {}), 'Prime');
  const ac = autocompleteHTML(autocompleteMatches(index, 'bangers'), { divisionBar: true, teamLetters: false });
  assert.deepEqual([...ac.matchAll(/<small>([^<]+)<\/small>/g)].map(x => x[1]), ['Select · Bracket A', 'Prime']);
  assert.match(teamResultHTML(m, pa, new Set(), { divisionBar: true, teamLetters: false }), /<span class="division-tag">Prime<\/span>/);
});

test('Live Matches: with divisionChips, a row starts with its division\'s chip in its colour; a stage that only repeats it is dropped', () => {
  const m = day2();
  const row = n => m.matches.find(x => x.num === n);
  const select = liveRowHTML(m, '1', row(1), { divisionChips: true });
  assert.match(select, /<span class="live-div" style="--div-color:#3E5C76">Select<\/span><span class="live-round">Bracket A · /);
  const prime = liveRowHTML(m, '7', row(7), { divisionChips: true });
  assert.match(prime, /<span class="live-div" style="--div-color:#8E3B46">Prime<\/span><span class="live-round">[^<]*<\/span>/);
  assert.doesNotMatch(prime, /live-round">Prime ·/, 'not "PRIME · Prime · …"');
  const playoff = liveRowHTML(m, '10', row(10), { divisionChips: true });
  assert.match(playoff, /live-div[^>]*>Prime<\/span><span class="live-round">Semifinal/);
  assert.doesNotMatch(liveRowHTML(m, '1', row(1), {}), /live-div/, 'no chip without the option (Control Center)');
});

test('names: the Hub\'s model drops a team\'s own division; the same day built for Control Center keeps it', () => {
  assert.deepEqual(day2().standings.map(s => s.teamName), ['Bangers Team 1', 'Cabalen', 'Porac', 'Paddle Up', 'Bangers Team 1', 'Cabalen']);
  assert.match(day2({ names: false }).standings[0].teamName, /\(Select\)$/);
});

test('the bar\'s division row: a button per division, the open one marked, each naming its division', () => {
  const html = divisionsRowHTML([{ key: 'Select', label: 'Select', active: true }, { key: 'Prime', label: 'Prime', active: false }]);
  assert.equal(html,
    '<button type="button" role="tab" class="hub-bar-div active" aria-selected="true" data-division="Select">Select</button>'
    + '<button type="button" role="tab" class="hub-bar-div" aria-selected="false" data-division="Prime">Prime</button>');
  assert.equal(divisionsRowHTML([]), '');
  assert.equal(divisionsRowHTML(null), '');
});

// ---- the component ------------------------------------------------------------------------------------------------

function fakeEl(){
  const handlers = {};
  return {
    innerHTML: '', handlers, value: '',
    addEventListener(type, fn){ (handlers[type] = handlers[type] || []).push(fn); },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    classList: { add(){}, remove(){} },
  };
}

function setup(model, extra = {}){
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const resultsEl = fakeEl(), standingsEl = fakeEl(), rostersEl = fakeEl(), input = fakeEl();
  const finder = { selection: null, refresh(){}, renderIntro(){ teams.delegate.renderIntro(); }, updateClear(){} };
  let changes = 0;
  const teams = createTeams({
    getModel: () => model, getFinder: () => finder, input, acList: fakeEl(), resultsEl, standingsEl, rostersEl, saveSearch(){},
    renderStandings: () => teams.renderStandings(), standingsTabs: true, storageKey: 'e.standings', summaryCard: true,
    divisionBar: true, divisionChips: true, onViewChange: () => { changes++; }, ...extra,
  });
  return { teams, finder, input, resultsEl, rostersEl, store, changes: () => changes };
}

test('createTeams with divisionBar: one division at a time, set by the row, moved by a search, remembered with Standings', () => {
  const m = day2();
  const { teams, finder, input, resultsEl, rostersEl, store, changes } = setup(m);
  teams.delegate.rebuildIndex();
  assert.equal(teams.currentDivision(), 'Select', 'opens on the first division');
  teams.delegate.renderIntro();
  assert.match(resultsEl.innerHTML, /<b>4<\/b><span>Teams<\/span>/);

  assert.equal(teams.setDivision('Prime'), true);
  assert.equal(teams.setDivision('Prime'), false, 'already open');
  assert.equal(teams.setDivision('Choice'), false, 'not a division of the day');
  assert.equal(changes(), 1);
  assert.equal(JSON.parse(store.get('e.standings.d2')).tab, 'Prime');
  teams.delegate.renderIntro();
  assert.match(resultsEl.innerHTML, /<b>2<\/b><span>Teams<\/span>/);
  teams.renderRosters();
  assert.equal((rostersEl.innerHTML.match(/data-roster-team=/g) || []).length, 2);

  // a search for a Select team moves the division back to Select
  input.value = 'Porac';
  teams.delegate.run();
  assert.equal(teams.currentDivision(), 'Select');
  assert.match(resultsEl.innerHTML, /division-tag">Select · Bracket B</);

  // two teams of one name: the one in the open division wins
  finder.selection = null;
  input.value = 'Bangers Team 1';
  teams.delegate.run();
  assert.equal(finder.selection.base, 'SA1');
  teams.setDivision('Prime');
  finder.selection = null;
  teams.delegate.run();
  assert.equal(finder.selection.base, 'PA');

  // a player's search moves to their team's division
  finder.selection = null;
  input.value = 'Ann SB11';
  teams.delegate.run();
  assert.equal(teams.currentDivision(), 'Select');
  assert.equal(teams.entryDivision(finder.selection), 'Select');
  delete globalThis.localStorage;
});

test('createTeams without divisionBar (Control Center): no division, the Standings keep their tabs', () => {
  const m = day2({ names: false });
  const { teams } = setup(m, { divisionBar: false, divisionChips: false });
  assert.equal(teams.currentDivision(), null);
  assert.equal(teams.setDivision('Prime'), false);
  delete globalThis.localStorage;
});

test('Standings: a Select table has no MU column (it ranks by matches won); Prime\'s keeps it', () => {
  const m = day2();
  for(const hooks of [{}, { bothMeasures: true }]){
    const select = teamStandingsTabsHTML(m, { tab: 'Select', choice: 'A' }, hooks, { divisionBar: true });
    assert.match(select, /<th>Team<\/th><th class="num" title="Matches won–lost">M<\/th><th class="num">PF<\/th>/);
    assert.doesNotMatch(select, /Matchups won–lost|>MU</);
    assert.equal((select.match(/<td class="num">/g) || []).length, 2 * 3, 'M, PF and PA for each of the two teams');
    const prime = teamStandingsTabsHTML(m, { tab: 'Prime', choice: 'eliminations' }, hooks, { divisionBar: true });
    assert.match(prime, /<th class="num" title="Matchups won–lost">MU<\/th><th class="num" title="Match points/);
  }
});

test('Standings: the key line names the open division\'s columns only', () => {
  const m = day2();
  const key = html => (html.match(/class="gt-key">([^<]*)</) || [])[1];
  for(const choice of ['all', 'A']){
    const select = key(teamStandingsTabsHTML(m, { tab: 'Select', choice }, {}, { divisionBar: true }));
    assert.equal(select, 'M matches won–lost · PD point differential (PF − PA)', `Select, ${choice}: no Prime part, and no MU (Select ranks by matches)`);
  }
  assert.equal(key(teamStandingsTabsHTML(m, { tab: 'Prime', choice: 'eliminations' }, {}, { divisionBar: true })),
    'MU matchups won–lost · Pts match points (3, 2, 1, 0) · PD point differential (PF − PA) · PF, PA and PD count MD and WD only',
    'Prime: Pts in place of M, no "Prime\'s"');
});
