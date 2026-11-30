// The Hub's crowd walls (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.2, §6.6, §7.11):
// index.html?wall=live, every court in two columns with the match on it, and index.html?wall=standings, which moves
// through a day's stages by itself. Pure functions of the DayModel; views/hub-wall.js draws them.
//
//   a day of rounds (Day 1)     one view: round1 -> round2 -> playoffs, as dayStage moves; &view= fixes it
//   a day of divisions (Day 2)  a half per division, each on its own: groups (or eliminations) -> playoffs, as its
//                               divisionStage moves; &<division in lower case>= fixes that half (&select=, &prime=)

import { courtNumberFrom } from './progress.js';
import { matchOnCourt } from './courts.js';
import { splitCourts } from './slot-window.js';
import { standingsStructure, dayStage, divisionStage, PLAYOFF_STAGES, PLAYOFF_LABEL, matchupSettled } from './team-stages.js';
import { sideOf, pairOf, baseTeamOf, sideLabel, teamNameOf, pairLabel } from './teams.js';
import { matchUpSlots } from './team-rounds.js';
import { isDeciderCode, unneededDeciders } from './deciders.js';
import { isPrimeDivision } from './team-ranking.js';
import { initialDayIndex } from './initial-day.js';

/**
 * Which day a wall shows: the page's &day=, when it is one of the event's day keys (a dry run of Day 2 before
 * 6 December, a backup link); else today's day, else the nearest (initialDayIndex, never the day the browser picked
 * last), so a wall PC left on overnight opens on the next day by itself.
 * @param {{ days: { key: string, date?: string|null }[], requested?: string|null, today: string }} args
 * @returns {number|null} the index into `days`, or null for an event with no days
 */
export function wallDayIndex({ days, requested = null, today }){
  if(requested && Array.isArray(days)){
    const i = days.findIndex(d => d.key === requested);
    if(i !== -1) return i;
  }
  return initialDayIndex({ days, savedKey: null, today });
}

/** The views a day of rounds' wall can show, in the order it moves through them. */
export const ROUND_VIEWS = ['round1', 'round2', 'playoffs'];

/**
 * What the standings wall shows now, or null for a day of neither shape.
 *   { kind: 'rounds', view, fixed }
 *   { kind: 'divisions', halves: [{ division, param, wallKey, views, view, fixed }] }
 * `params` is the page's query (URLSearchParams or anything with get(name)); a value a view doesn't have is ignored.
 * `walls` is the day's wall settings (Mission Control's Standings TV card, §6.5, §7.13), by default the snapshot's
 * `walls`: `standings` on a day of rounds, `standings<Division>` (standingsSelect, standingsPrime) for each half.
 * The link wins over the setting, and the setting over the automatic stage; "auto" or a value the view doesn't have
 * is no setting. `fixed` is true when the link or the setting chose the view.
 */
export function wallStandingsPlan(model, params = { get: () => null }, walls = (model && model.snapshot && model.snapshot.walls) || null){
  const structure = standingsStructure(model);
  if(!structure) return null;
  if(structure.kind === 'rounds'){
    const chosen = pick(ROUND_VIEWS, params.get('view'), walls && walls.standings);
    return { kind: 'rounds', view: chosen || dayStage(model), fixed: !!chosen };
  }
  return {
    kind: 'divisions',
    halves: structure.tabs.map(t => {
      const param = t.key.toLowerCase();
      const wallKey = wallKeyOf(t.key);
      const views = [t.choices.some(c => c.key === 'eliminations') ? 'eliminations' : 'groups', 'playoffs'];
      const chosen = pick(views, params.get(param), walls && walls[wallKey]);
      return { division: t.key, param, wallKey, views, view: chosen || divisionStage(model, t.key), fixed: !!chosen };
    }),
  };
}

/** The first of a link's value and a setting that names one of `views`, or null. */
function pick(views, asked, setting){
  if(views.includes(asked)) return asked;
  return views.includes(setting) ? setting : null;
}

/** A division's key in the day's wall settings: "standings" and its name (Select -> standingsSelect). */
export function wallKeyOf(division){ return `standings${division}`; }

/**
 * Mission Control's Standings TV card (§6.5, §6.6): a row per wall setting the day's standings wall reads, with the
 * views it can be set to (Auto is every row's other choice), the setting now ("auto" or a view) and what the wall
 * shows now with it. One row on a day of rounds (key "standings"), one per half on a day of divisions. [] for a day
 * the wall doesn't have.
 *   [{ key, division (null on a day of rounds), views, setting, view }]
 */
export function standingsTvRows(model, walls){
  const plan = wallStandingsPlan(model, { get: () => null }, walls || {});
  if(!plan) return [];
  const settingOf = (key, views) => (walls && views.includes(walls[key]) ? walls[key] : 'auto');
  if(plan.kind === 'rounds') return [{ key: 'standings', division: null, views: ROUND_VIEWS.slice(), setting: settingOf('standings', ROUND_VIEWS), view: plan.view }];
  return plan.halves.map(h => ({ key: h.wallKey, division: h.division, views: h.views.slice(), setting: settingOf(h.wallKey, h.views), view: h.view }));
}

/**
 * The courts the live wall shows, in two columns (slot-window.js's splitCourts: 18 -> 1-9 over 10-18), each court
 * with the match on it (courts.js's matchOnCourt: the highest-numbered match whose live court it is) or null.
 * The courts are 1 to the highest court the day's schedule uses.
 * @returns {[Array<{ court: string, match: object|null }>, Array<{ court: string, match: object|null }>]}
 */
export function wallCourts(model){
  let max = 0;
  model.matches.forEach(m => {
    const n = parseInt(courtNumberFrom(m.court) || courtNumberFrom(m.liveCourt) || '', 10);
    if(n > max) max = n;
  });
  const courts = Array.from({ length: max }, (_, i) => String(i + 1));
  const at = c => ({ court: c, match: model.isLive ? matchOnCourt(model.matches, c) : null });
  const [a, b] = splitCourts(courts);
  return [a.map(at), b.map(at)];
}

/** A matchup's columns, a match each: pair order, the decider last; a Prime matchup MD before WD (§6.6). */
function columnsOf(model, mu){
  const pairs = model.event.pairs || undefined;
  const prime = isPrimeDivision(mu.division);
  const rank = m => {
    if(isDeciderCode(m.t1)) return 99;
    const short = pairLabel(m.t1, true, pairs);
    if(prime && short === 'MD') return -2;
    if(prime && short === 'WD') return -1;
    return pairOf(m.t1) ?? 50;
  };
  return mu.matches.slice().sort((a, b) => rank(a) - rank(b) || a.num - b.num);
}

/**
 * One playoff matchup as a tree box: its columns (WD, MD, XD, or Prime's MD, WD and XD decider) and its two sides,
 * each with its label, its team (null until typed), a cell per column and its matches won.
 *   cell   { text: the side's score, '' before it is played; live: on a court now; notNeeded: a decider not needed }
 *   side   { label, team, won (the matchup), out (lost it: fades), cells, wins }
 *   box    { matchup, stage, title, columns: ['WD', ...], sides: [a, b], open (a side not typed yet: dashed),
 *            live, final }
 */
export function treeBox(model, mu, title = PLAYOFF_LABEL[mu.stage] || mu.stage){
  const rowByCode = model.team.rowByCode;
  const seedLabels = (model.event && model.event.seedLabels) || {};
  const [p1, p2] = matchUpSlots(mu.matchUp);
  const cols = columnsOf(model, mu);
  const skip = unneededDeciders(mu.matches);
  const r = mu.result;
  const final = r.state === 'final' && r.winner !== null;
  const side = (n, placeholder) => {
    const code = n === 1 ? mu.side1 : mu.side2;
    const team = baseTeamOf(code, rowByCode);
    const label = team ? (teamNameOf(code, rowByCode) || team) : (seedLabels[placeholder] || sideLabel(code, rowByCode, seedLabels).replace(/ · TBD$/, ''));
    const cells = cols.map(m => {
      const mine = sideOf(m.t1) === code;
      const own = mine ? m.t1Score : m.t2Score;
      return { text: m.played ? String(own) : '', live: model.isLive && !!m.liveCourt && !m.played, notNeeded: skip.has(m) || (!!model.unneededGames && model.unneededGames.has(m)) };
    });
    return { label, team, won: final && r.winner === n, out: final && r.winner !== n, cells, wins: n === 1 ? r.pairs1 : r.pairs2 };
  };
  const sides = [side(1, p1), side(2, p2)];
  return {
    matchup: mu, stage: mu.stage, title,
    columns: cols.map(m => isDeciderCode(m.t1) ? 'XD' : pairLabel(m.t1, true, model.event.pairs || undefined)),
    sides, open: sides.some(s => !s.team), final,
    live: model.isLive && mu.matches.some(m => m.liveCourt && !m.played),
  };
}

/** A stage's matchups in tree order: by the number of their first slot ("SF-3" after "SF-1"), else match number. */
function inTreeOrder(list){
  const slotNum = mu => { const m = /(\d+)\D*$/.exec(matchUpSlots(mu.matchUp)[0] || ''); return m ? parseInt(m[1], 10) : NaN; };
  const first = mu => Math.min(...mu.matches.map(m => m.num));
  return list.slice().sort((a, b) => {
    const x = slotNum(a), y = slotNum(b);
    return (!isNaN(x) && !isNaN(y) && x !== y) ? x - y : first(a) - first(b);
  });
}

/**
 * A division's (null: the day's) playoff tree, left to right (§6.2, §6.6):
 *   seeds    with `seeds: true` (Day 1), the first stage's slots: [{ slot, label, team, name, out }]
 *   columns  [{ stage, boxes }] for each stage before the medals, in order (QF, SF)
 *   gold     the Gold box, or null; bronze the Bronze box, or null (drawn below Gold)
 * A side's `out` fades a team that lost; a box with a side not typed yet is `open` (dashed).
 */
export function playoffTree(model, division = null, { seeds = false } = {}){
  const list = (model.team.matchups || []).filter(mu => PLAYOFF_STAGES.includes(mu.stage) && (division === null || mu.division === division));
  const stages = PLAYOFF_STAGES.filter(st => st !== 'Fi' && st !== 'Br' && list.some(mu => mu.stage === st));
  const columns = stages.map(st => ({ stage: st, boxes: inTreeOrder(list.filter(mu => mu.stage === st)).map(mu => treeBox(model, mu)) }));
  const medal = st => { const mu = list.find(x => x.stage === st); return mu ? treeBox(model, mu) : null; };
  let seedList = [];
  if(seeds && columns.length){
    const rowByCode = model.team.rowByCode;
    const seedLabels = (model.event && model.event.seedLabels) || {};
    columns[0].boxes.forEach(box => {
      const [a, b] = matchUpSlots(box.matchup.matchUp);
      [[a, box.matchup.side1, box.sides[0]], [b, box.matchup.side2, box.sides[1]]].forEach(([slot, code, s]) => {
        const team = baseTeamOf(code, rowByCode);
        seedList.push({ slot, label: seedLabels[slot] || slot, team, name: team ? (teamNameOf(code, rowByCode) || team) : null, out: s.out });
      });
    });
  }
  return { seeds: seedList, columns, gold: medal('Fi'), bronze: medal('Br') };
}

/** Whether a stage's matchups are all settled: the tree's lines for it are final. */
export function stageSettled(model, list){ return list.length > 0 && list.every(mu => matchupSettled(model, mu)); }
