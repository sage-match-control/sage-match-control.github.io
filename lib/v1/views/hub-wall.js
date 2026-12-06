// The Hub's crowd walls (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.2, §6.6, §7.11), drawn
// from domain/team-wall.js: index.html?wall=live and index.html?wall=standings, full screen, no scrolling, in the
// event's own colours (css/hub-wall.css; type sized from the screen).
//
//   wallLiveHTML(model)               every court in two columns (1-9 | 10-18), a face-off card each: the court (a dark
//                                     tile, "Court" over its number), the pair and the bracket; both teams with their
//                                     players, the most prominent text after the score; the matchup score. An idle
//                                     court reads "No match playing".
//   wallStandingsHTML(model, plan)    Day 1 one view (Round 1's brackets, as many to a row as lets the type be largest,
//                                     views/wall-fit.js; Round 2's 2x2 with each seat's "Winner of A"; or the playoff
//                                     tree); Day 2 a half per division, each at its own stage (Select's brackets 2x2 or
//                                     its tree; Prime's one table or its tree). Above a view's tables, under its
//                                     title, a key to what each column counts. Team names keep one line; apps/hub.js sizes the type to fit.
//   wallHeadHTML(model, title, note, { logo, art })
//                                     the strip across the top: the SAGE logo (`logo`), then the event's title graphic
//                                     (`art`, the Hub banner's h1.title-art image) in place of its name, as the Hub's
//                                     bar on a computer, on the paper with an orange rule (css/hub-wall.css
//                                     .hw-head-art); the event's name in text without a graphic. Then the wall's name
//                                     (`title`: "Live matches", "Standings") and, given one, its `stage` ("Round 1");
//                                     given an `organiser` ({ src, label, alt }: the banner's image marked
//                                     data-organiser), its label and logo on the right, before the note
// A day's division (events.json divisions) colours a card's left edge and its chip ("Select · A", "Prime").
// A team's logo (events.json display.teamLogos; views/team-mark.js) sits before its name on every card, table row and
// tree box, once the team is known: a playoff seat shows its team's logo once the organiser has typed the team in.
// A bracket's table keeps the workbook's row order, with no leaders marked and no tie, until the bracket is settled
// (domain/bracket-settled.js): the wall is public, so it holds as the Hub does.

import { escapeHtml } from './html.js';
import { teamMarkOf, teamMarkHTML } from './team-mark.js';
import { sideMarkOf } from './teams.js';
import { wallCourts, playoffTree } from '../domain/team-wall.js';
import { standingsStructure, bracketAdvance, rankBracket, PLAYOFF_LABEL } from '../domain/team-stages.js';
import { bracketSettled, groupBracketSettled } from '../domain/bracket-settled.js';
import { sideOf, sideLabel, pairLabel, isGroupTeamCode } from '../domain/teams.js';
import { bracketKeyOf } from '../domain/brackets.js';
import { bracketMatchups, measureText, measureLabel, measureName, isPrimeDivision } from '../domain/team-ranking.js';
import { isDeciderCode } from '../domain/deciders.js';
import { ROUND2_STAGE } from '../domain/team-rounds.js';

/** A known team's mark (its logo), '' before the team is known. */
const markOf = (model, team) => teamMarkHTML(team ? teamMarkOf(model.event.teamColors, team, model.event.teamLogos) : null);

const bracketName = g => typeof g === 'string' && g.length > 1 ? g : `Bracket ${g}`;
const wl = (w, l) => `${w}–${l}`;

/** A division's colour as a card's style, '' without one. */
function divisionStyle(model, division){
  const colour = division && model.event.divisionColors && model.event.divisionColors[division];
  return colour ? ` style="--div:${escapeHtml(colour)}"` : '';
}
/** The two halves' colours as the line between them (--div-a, --div-b), '' without both divisions' colours. */
function halvesStyle(model, halves){
  const colours = model.event.divisionColors || {};
  const [a, b] = halves.map(h => colours[h.division]);
  return a && b ? ` style="--div-a:${escapeHtml(a)};--div-b:${escapeHtml(b)}"` : '';
}
/** A division's chip: "Select · A" at its group stage, "Prime", "Select · Semifinal". '' without division colours. */
function divisionChip(model, mu){
  if(!mu || !mu.division || !model.event.divisionColors || !model.event.divisionColors[mu.division]) return '';
  const where = mu.stage === null && mu.group !== null && String(mu.group) !== mu.division ? ` · ${mu.group}` : '';
  return `<span class="hw-div">${escapeHtml(mu.division + where)}</span>`;
}

/** The strip across the top of a wall: the SAGE logo when given, then the event's title graphic or its name. */
export function wallHeadHTML(model, title, note = '', { logo = '', art = '', stage = '', organiser = null } = {}){
  const name = escapeHtml(model.event.title || '');
  // The images carry a height for a cached older css/hub-wall.css, which does not size them.
  const logoHTML = logo ? `<img class="hw-logo" src="${escapeHtml(logo)}" alt="S.A.G.E. Match Control Experts" height="36">` : '';
  const event = art ? `<img class="hw-art" src="${escapeHtml(art)}" alt="${name}" height="56">` : `<span class="hw-event">${name}</span>`;
  // The organiser's logo and label, on the right before the note. `hidden`: only css/hub-wall.css's .hw-org shows it.
  const org = organiser && organiser.src
    ? `<span class="hw-org" hidden>${organiser.label ? `<span class="hw-org-label">${escapeHtml(organiser.label)}</span>` : ''}`
      + `<img class="hw-org-logo" src="${escapeHtml(organiser.src)}" alt="${escapeHtml(organiser.alt || '')}" height="56"></span>`
    : '';
  return `<header class="hw-head${art ? ' hw-head-art' : ''}">${logoHTML}${event}
    <b class="hw-title">${escapeHtml(title)}</b>${stage ? `<span class="hw-stage">${escapeHtml(stage)}</span>` : ''}${org}<span class="hw-note">${escapeHtml(note)}</span></header>`;
}

// ---- the live matches wall ------------------------------------------------------------------------------------

function stageText(mu){
  if(!mu) return '';
  if(mu.stage === null) return mu.group !== null ? bracketName(mu.group) : '';
  if(mu.stage === ROUND2_STAGE) return `Round 2 · Bracket ${mu.group}`;
  if(mu.stage === 'TB') return 'Tiebreaker';
  return PLAYOFF_LABEL[mu.stage] || mu.stage;
}

const isName = v => !!v && v !== 'TBD' && !/_/.test(v);

function courtCardHTML(model, { court, match: m }){
  if(!m) return `<div class="hw-court is-idle"><div class="hw-court-no"><small>Court</small>${escapeHtml(court)}</div><div class="hw-idle">No match playing</div></div>`;
  const mu = model.team.matchups.find(x => x.matchUp === m.matchUp) || null;
  const rowByCode = model.team.rowByCode;
  const seedLabels = model.event.seedLabels;
  const pair = isDeciderCode(m.t1) && mu && isPrimeDivision(mu.division) ? 'XD decider' : pairLabel(m.t1, true, model.event.pairs || undefined);
  const team = (code, p1, p2) => `<div class="hw-team">
      <span class="hw-name">${teamMarkHTML(sideMarkOf(model, sideOf(code)))}${escapeHtml(sideLabel(sideOf(code), rowByCode, seedLabels))}</span>
      <span class="hw-players">${isName(p1) && isName(p2) ? `${escapeHtml(p1)}<i>&amp;</i>${escapeHtml(p2)}` : '<em>Lineup not set</em>'}</span>
    </div>`;
  const done = !!m.played;
  const middle = done ? `<b class="hw-score">${escapeHtml(String(m.t1Score))}–${escapeHtml(String(m.t2Score))}</b>` : '<span class="hw-vs">vs</span>';
  let muScore = '';
  if(mu){
    const r = mu.result;
    const [a, b] = sideOf(m.t1) === mu.side1 ? [r.pairs1, r.pairs2] : [r.pairs2, r.pairs1];
    muScore = `<div class="hw-mu"><small>Matchup</small><b>${a}–${b}</b></div>`;
  }
  return `<div class="hw-court ${done ? 'is-final' : 'is-live'}${mu && mu.division && divisionStyle(model, mu.division) ? ' has-div' : ''}"${mu ? divisionStyle(model, mu.division) : ''}>
    <div class="hw-court-no"><small>Court</small>${escapeHtml(court)}</div>
    <div class="hw-meta"><span class="hw-num" title="Match ${escapeHtml(String(m.num))}">#${escapeHtml(String(m.num))}</span><span class="hw-pair">${escapeHtml(pair)}</span><span class="hw-stage">${escapeHtml(stageText(mu))}</span>${divisionChip(model, mu)}${done ? '<span class="hw-final">Final</span>' : ''}</div>
    <div class="hw-face">${team(m.t1, m.t1p1, m.t1p2)}${middle}${team(m.t2, m.t2p1, m.t2p2)}</div>
    ${muScore}
  </div>`;
}

/** The live matches wall: two columns of courts, always in court order. */
export function wallLiveHTML(model){
  const [left, right] = wallCourts(model);
  return `<div class="hw-live"><div class="hw-col">${left.map(c => courtCardHTML(model, c)).join('')}</div><div class="hw-col">${right.map(c => courtCardHTML(model, c)).join('')}</div></div>`;
}

// ---- the standings wall ---------------------------------------------------------------------------------------

/**
 * One bracket's table on the wall, with no rank numbers: Team · Matchups · Matches · PF · PA · the measure (Prime:
 * Match points in place of Matches, and Played, "3 of 4"; Select, which ranks by matches won: no Matchups). Once it is
 * `settled` (domain/bracket-settled.js: the workbook has filled the next round's slots it feeds) it is in rank order,
 * with the top `places` rows marked and a tie flagged; before, in the workbook's order with neither.
 * `subOf(row)` is a line under a team's name (a Round 2 seat's "Winner of A"). `advance` (bracketAdvance's) puts a
 * team typed into a next-round slot in that slot's place, whatever the rules say; `teamOf(row)` is the team a row is.
 */
function wallTableHTML(model, { title, rows, matchups, prime = false, places = 1, subOf = null, division = null, settled = true, advance = null, teamOf = s => s.teamCode }){
  const ranking = rankBracket(model, rows, matchups, prime, advance, teamOf);
  const b = settled ? ranking : { ...ranking, ranked: rows, anyPlayed: false, tieOf: () => null };
  const measure = model.event.pointMeasure;
  const EMPTY = { muWon: 0, muLost: 0, won: 0, lost: 0, pf: 0, pa: 0, matchPoints: 0, played: 0, matchups: 0 };
  const done = matchups.filter(mu => mu.result.state === 'final' || mu.result.state === 'tie').length;
  const showMu = prime || !isSelectRows(rows);
  const row = s => {
    const r = b.recs.get(s.teamCode) || EMPTY;
    const rank = b.anyPlayed ? b.rankOf(s.teamCode) : null;
    const lead = rank !== null && rank <= places;
    const sub = subOf ? subOf(s) : '';
    return `<tr${lead ? ' class="lead"' : ''}>
      <td class="tm"><span class="tm-in">${teamMarkHTML(sideMarkOf(model, s.teamCode))}${escapeHtml(s.teamName || s.teamCode)}${b.tieOf(s.teamCode) && b.anyPlayed && done === matchups.length ? '<span class="hw-tied">Tied</span>' : ''}</span>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</td>
      ${showMu ? `<td class="wl">${wl(r.muWon, r.muLost)}</td>` : ''}<td class="wl">${prime ? r.matchPoints : wl(r.won, r.lost)}</td><td class="pt pf">${r.pf}</td><td class="pt">${r.pa}</td><td class="ms">${measureText(r, measure)}</td>
      ${prime ? `<td class="pl">${r.played} of ${r.matchups}</td>` : ''}</tr>`;
  };
  // The columns' widths are set here, in the table's own type (css/hub-wall.css), so every number has its room: a
  // width on a header cell would be in the header's smaller type, narrower than the numbers under it.
  const cols = `<colgroup><col class="c-tm">${showMu ? '<col class="c-wl">' : ''}<col class="c-wl"><col class="c-pt"><col class="c-pt"><col class="c-ms">${prime ? '<col class="c-pl">' : ''}</colgroup>`;
  return `<div class="hw-table"${divisionStyle(model, division)}>
    <div class="hw-table-head"><b>${escapeHtml(title)}</b><span>${matchups.length ? `${done} of ${matchups.length} matchups` : ''}</span></div>
    <table>${cols}<thead><tr><th class="tm">Team</th>${showMu ? '<th class="wl" title="Matchups won–lost">Matchups</th>' : ''}<th class="wl">${prime ? 'Match pts' : 'Matches'}</th><th class="pt pf">PF</th><th class="pt">PA</th><th class="ms">${measureLabel(measure)}</th>${prime ? '<th class="pl">Played</th>' : ''}</tr></thead>
    <tbody>${b.ranked.map(row).join('')}</tbody></table></div>`;
}

// A Select bracket ranks by matches won (domain/team-ranking.js's rankSelect_), so its tables leave out the matchups
// won–lost record. The division's name is domain/team-ranking.js's SELECT_DIVISION.
const isSelectRows = rows => rows.length > 0 && rows.every(s => (s.division || '').trim() === 'Select');

/** The line at the top of a wall's tables, under the title, that says what each column counts (Select's: no Matchups). */
function tableKeyHTML(model, prime = false, select = false){
  const measure = model.event.pointMeasure;
  const parts = prime
    ? ['Match pts: 3 for a 2–0 win, 2 for 2–1, 1 for 1–2', 'Matchups won–lost', `PF points for · PA points against · ${measureLabel(measure)} ${measureName(measure)}, MD and WD only`]
    : [select ? 'Matches won–lost' : 'Matchups and Matches won–lost', 'PF points for', 'PA points against', `${measureLabel(measure)} ${measureName(measure)}`];
  return `<p class="hw-key">${parts.map(escapeHtml).join(' · ')}</p>`;
}

const groupRows = (model, key) => model.standings.filter(s => isGroupTeamCode(s.teamCode) && bracketKeyOf(s.bracket) === key);

/** A tree box: a row per team, a column per match and Won; the live match orange, a decider not needed a dot. */
function boxHTML(model, box, title){
  const cell = c => c.notNeeded ? '<td class="nn">·</td>' : c.live ? '<td class="live">●</td>' : `<td>${escapeHtml(c.text)}</td>`;
  return `<div class="hw-box${box.open ? ' open' : ''}${box.live ? ' live' : ''}${box.final ? ' final' : ''}">
    <div class="hw-box-title">${escapeHtml(title)}</div>
    <table><colgroup><col class="c-nm">${box.columns.map(() => '<col class="c-g">').join('')}<col class="c-won"></colgroup><thead><tr><th class="nm"></th>${box.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}<th class="won">Won</th></tr></thead>
    <tbody>${box.sides.map(s => `<tr class="${s.out ? 'out' : ''}${s.won ? ' won' : ''}${s.team ? '' : ' tbd'}"><td class="nm">${markOf(model, s.team)}${escapeHtml(s.label)}</td>${s.cells.map(cell).join('')}<td class="won">${s.team ? s.wins : ''}</td></tr>`).join('')}</tbody>
    </table></div>`;
}

// Items in pairs: each pair feeds one item of the next column. A pair's line is dark once the stage it comes from is
// decided (the winner's path), grey before.
const pairs = list => list.reduce((out, x, i) => { if(i % 2 === 0) out.push([x]); else out[out.length - 1].push(x); return out; }, []);

/** The playoff tree, left to right: the seeds (Day 1), each stage before the medals, then Gold with Bronze below. */
function treeHTML(model, division, { seeds = false } = {}){
  const t = playoffTree(model, division, { seeds });
  if(!t.columns.length && !t.gold) return '<div class="hw-empty">No playoff matchups yet.</div>';
  const numbered = (stage, i, n) => n > 1 ? `${PLAYOFF_LABEL[stage]} ${i + 1}` : PLAYOFF_LABEL[stage];
  const cols = [];
  if(t.seeds.length){
    cols.push(`<div class="hw-tcol hw-seeds">${pairs(t.seeds).map(p => `<div class="hw-tpair">${p.map(s =>
      `<div class="hw-node hw-seed${s.team ? (s.out ? ' out' : ' alive') : ' tbd'}"><small>${escapeHtml(s.label)}</small><b>${markOf(model, s.team)}${escapeHtml(s.name || 'Not decided')}</b></div>`).join('')}</div>`).join('')}</div>`);
  }
  t.columns.forEach(c => {
    cols.push(`<div class="hw-tcol">${pairs(c.boxes.map((b, i) => ({ b, i }))).map(p => `<div class="hw-tpair">${p.map(({ b, i }) =>
      `<div class="hw-node${b.final ? ' alive' : ''}">${boxHTML(model, b, numbered(c.stage, i, c.boxes.length))}</div>`).join('')}</div>`).join('')}</div>`);
  });
  if(t.gold || t.bronze){
    cols.push(`<div class="hw-tcol hw-medals">${t.gold ? `<div class="hw-node hw-gold">${boxHTML(model, t.gold, PLAYOFF_LABEL.Fi)}</div>` : ''}${t.bronze ? `<div class="hw-node hw-bronze">${boxHTML(model, t.bronze, PLAYOFF_LABEL.Br)}</div>` : ''}</div>`);
  }
  return `<div class="hw-tree" style="--tcols:${cols.length}">${cols.join('')}</div>`;
}

const VIEW_TITLE = { round1: 'Round 1', round2: 'Round 2', playoffs: 'Playoffs', groups: 'Groups', eliminations: 'Eliminations' };

/** The view a day of rounds shows, or a division's half. */
function roundsViewHTML(model, view){
  const structure = standingsStructure(model);
  if(view === 'playoffs') return treeHTML(model, null, { seeds: true });
  if(view === 'round2'){
    const seedLabels = model.event.seedLabels || {};
    return `${tableKeyHTML(model)}<div class="hw-grid hw-grid-2">${(model.team.round2 || []).map(b => wallTableHTML(model, {
      title: `Bracket ${b.bracket}`,
      rows: b.rows.map(r => ({ ...r, teamName: r.teamName || sideLabel(r.teamCode, model.team.rowByCode, seedLabels).replace(/ · TBD$/, '') })),
      matchups: b.matchups, places: 1, subOf: r => r.team ? (seedLabels[r.slot] || '') : '',
      settled: bracketSettled(model, { round: 'round2', bracket: b.bracket, matchups: b.matchups }),
      advance: bracketAdvance(model, 'round2', b.bracket), teamOf: r => r.team,
    })).join('')}</div>`;
  }
  const keys = structure.tabs[0].choices.filter(c => c.key !== 'all').map(c => bracketKeyOf(c.key));
  return `${tableKeyHTML(model)}<div class="hw-grid hw-grid-4 hw-grid-auto">${keys.map(k => {
    const advance = bracketAdvance(model, 'round1', k);
    return wallTableHTML(model, {
      title: bracketName(k), rows: groupRows(model, k), matchups: bracketMatchups(model.team.matchups, k),
      places: (advance || { places: 1 }).places, advance,
      settled: bracketSettled(model, { round: 'round1', bracket: k, matchups: bracketMatchups(model.team.matchups, k) }),
    });
  }).join('')}</div>`;
}

function halfHTML(model, half){
  const { division, view } = half;
  let body;
  if(view === 'playoffs') body = treeHTML(model, division);
  else {
    const rows = model.standings.filter(s => isGroupTeamCode(s.teamCode) && (s.division || '').trim() === division);
    const keys = [...new Set(rows.map(s => bracketKeyOf(s.bracket)))];
    const prime = rows.length > 0 && rows.every(s => isPrimeDivision(s.division));
    const tables = keys.map(k => {
      const advance = bracketAdvance(model, view === 'eliminations' ? 'eliminations' : 'groups', k, division);
      return wallTableHTML(model, {
        title: view === 'eliminations' ? 'Eliminations' : bracketName(k), rows: groupRows(model, k),
        matchups: bracketMatchups(model.team.matchups, k), prime, division,
        places: (advance || { places: 1 }).places, advance,
        settled: groupBracketSettled(model, k, groupRows(model, k), bracketMatchups(model.team.matchups, k)),
      });
    }).join('');
    const key = tableKeyHTML(model, prime, isSelectRows(rows));
    body = `${key}<div class="hw-grid ${keys.length > 1 ? 'hw-grid-2 hw-grid-auto' : 'hw-grid-1'}">${tables}</div>`;
  }
  return `<section class="hw-half"${divisionStyle(model, division)}><h2 class="hw-half-title"><span>${escapeHtml(division)}</span>${escapeHtml(VIEW_TITLE[view] || view)}</h2>${body}</section>`;
}

/**
 * The standings wall for a plan (domain/team-wall.js's wallStandingsPlan); '' without one. Its head reads "Standings"
 * (`title`), then the stage (`stage`): "Round 1", or a day of divisions each half's, "Select Groups · Prime Eliminations".
 * @returns {{ title: string, stage: string, html: string }}
 */
export function wallStandingsHTML(model, plan){
  if(!plan) return { title: 'Standings', stage: '', html: '<div class="hw-empty">No standings wall for this day.</div>' };
  if(plan.kind === 'rounds') return { title: 'Standings', stage: VIEW_TITLE[plan.view], html: `<div class="hw-standings hw-${plan.view}">${roundsViewHTML(model, plan.view)}</div>` };
  return {
    title: 'Standings',
    stage: plan.halves.map(h => `${h.division} ${VIEW_TITLE[h.view] || h.view}`).join(' · '),
    html: `<div class="hw-standings hw-halves"${halvesStyle(model, plan.halves)}>${plan.halves.map(h => halfHTML(model, h)).join('')}</div>`,
  };
}
