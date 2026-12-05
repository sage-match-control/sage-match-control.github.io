// Standings: a standard event's one card per category (Round Robin tables, then
// the playoff stages as head-to-head matchups), and a dual meet's per-club
// columns with the cross-club Bronze and Final underneath. The markup builders
// are functions of the DayModel; createStandings wires them to the page's panel,
// category toggle bar and category search.
//
// What differs between the public Hub and Control Center is added through
// extension points that do nothing by default (site-engine-spec §4.10):
//   options.dualMeetDesktopLayout  'grid' (default): one row per division, leftover categories in a side column;
//                                  'row': one row of columns that scrolls sideways (Control Center)
//   options.rrBracketLayout        'grid' (default): each Round Robin bracket is its own table in a grid;
//                                  'column': one table with a bracket badge column (the dual-meet Hub)
//   options.clubLogoHTML(code, name)  a club's logo in the win-totals bar
//   options.unresolved             a Set that collects the category codes the event's display settings cannot
//                                  label (Control Center shows a warning for them)
//   options.decorateBracketMatch(m)  { className?, attrs? } for a playoff bracket card whose game has a scheduled
//                                  Match m (Control Center makes those cards open the score dialog)
//   options.markPlayer(name, match|null)  a class added to a name in the list view ('' for none; match is null for a
//                                  Round Robin row, which has no match): a page's own mark
//   options.onPairSelect(teamCode)  a named Round Robin row opens (a click, or Enter on the focused row) and ends with a
//                                  ›: the Hub opens that pair in Match Finder. Control Center does not pass it, so its
//                                  rows are drawn as before. The builders take it as the boolean `openRows`.
//   options.podium                true: a category's card opens with its podium once the category's podium is known
//                                  (views/podium.js; the Hub). Control Center has its Awards tab and does not pass it.
//                                  The builders take it as the boolean `podium`.
//   options.jumpChips             true: on a phone a dual meet's club bar is pinned together with a row of category chips
//                                  (data-jump-cat is a column's data-cat-key) that scroll to that category's column (the
//                                  Hub). Control Center and a computer do not pass it or ignore it.
//   options.holdOrder             true (the Hub): a Round Robin bracket keeps the workbook's row order, with no tie
//                                  pills, until it is settled (domain/bracket-settled.js's rrBracketSettled: the workbook
//                                  has named every playoff seat it feeds, or with none its matches are all played).
//                                  Control Center does not pass it: its tables rank live. The builders take it as the
//                                  boolean `holdOrder`.
//
// Once the day is live each Round Robin table's heading carries a status pill ("In progress · 6/10", "Final";
// domain/standings-status.js) and a pair level on wins with another carries a tie pill under its names.
//
// A standard category with two or more playoff rounds can show its playoffs as a bracket chart instead of the
// list of matchup cards (views/bracket.js; sage-docs/docs/specs/.../standings-bracket-chart-spec.md). The
// reader chooses with a List / Bracket switch under the category title; the choice is kept in localStorage.

import { escapeHtml } from './html.js';
import { captureScrollPositions, restoreScrollPositions } from './scroll.js';
import { bracketChartHTML, roundStripHTML, fullTreeButtonHTML, fitCardWidth } from './bracket.js';
import { createFullTree } from './bracket-full.js';
import { standingRowClass, pairCell } from './ticket.js';
import { categoryPodiumHTML } from './podium.js';
import {
  STAGE_META, STAGE_ORDER, CROSS_CLUB_STAGE_KEYS, BADGE_CLASSES,
  parseCode, splitCategory, divisionEventLabel, clubLabel, buildCategoryOrderIndex, categorySortKey,
  standingsStageKey, matchInstanceOf,
} from '../domain/codes.js';
import { rankStandings, isEmptyStanding, fmtQ } from '../domain/standings.js';
import { tableProgress, tieBreaks, progressLabel, tieLabel } from '../domain/standings-status.js';
import { isUnnamedScheduledPair } from '../domain/matches.js';
import { isByeStandingRow, matchByeSide } from '../domain/byes.js';
import { categoryBronzeIsByeDecided } from '../domain/awards.js';
import { buildBracket, pairPlayoffRows, bracketShapeKey } from '../domain/bracket.js';
import { rrBracketSettled } from '../domain/bracket-settled.js';

/** The › at the end of an openable Round Robin row's Q cell (css/standings.css .rr-open-mark). */
const OPEN_MARK = '<span class="rr-open-mark" aria-hidden="true">›</span>';

/** A category jump lands this far under the pinned row, and under the Hub bar's own height when it shows
 *  (css/hub-bar.css --hub-bar-h, kept measured by views/hub-bar.js; 54, the one-row bar, where it is not set). */
const JUMP_GAP = 8;
function jumpBarSpace(){
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  const value = root ? parseFloat(getComputedStyle(root).getPropertyValue('--hub-bar-h')) : NaN;
  return value > 0 ? value : 54;
}

/**
 * Would the Hub's bar (views/hub-bar.js) be showing with the page scrolled to `top`? It shows once the banner has
 * scrolled out of view and carries `body.hub-bar-on` then. Control Center has neither, so it is always false there.
 */
function hubBarShowsAt(top){
  if(document.body.classList.contains('hub-bar-on')) return true;
  const hero = document.querySelector('header.hero');
  if(!hero || !document.querySelector('.hub-bar')) return false;
  return top >= hero.getBoundingClientRect().bottom + window.scrollY;
}

/** localStorage key of the reader's playoff view, 'list' or 'bracket'; one choice for every category. */
export const PLAYOFF_VIEW_KEY = 'sage.standings.playoffView';

// Desktop standings need room both ways: 900px wide, and 600px tall so a big
// phone turned sideways (up to ~956px wide but under ~450px tall) keeps the
// mobile layout. The same query is in the stylesheet's @media rules; change
// one and change the other.
export const DESKTOP_STANDINGS_QUERY = '(min-width:900px) and (min-height:600px)';
export function isDesktopStandings(){
  return window.matchMedia(DESKTOP_STANDINGS_QUERY).matches;
}

// ---- playoff matchups -----------------------------------------------------------------------

/** Sensible stage order (STAGE_ORDER), unknown stage keys appended at the end. */
export function sortStageKeys(keys){
  return keys.sort((a,b) => {
    const ia = STAGE_ORDER.indexOf(a), ib = STAGE_ORDER.indexOf(b);
    if(ia === -1 && ib === -1) return a.localeCompare(b);
    if(ia === -1) return 1;
    if(ib === -1) return -1;
    return ia - ib;
  });
}

/**
 * Groups a playoff stage's rows into head-to-head matchups so it's obvious
 * who's facing whom, instead of a flat list of teams. Uses the match-instance
 * number encoded in the code itself when every row has one, else the same
 * "bracket" column RR pools use (as a per-match slot id) when every row in the
 * stage has one set; otherwise falls back to pairing rows in the order they
 * arrived (a spreadsheet naturally lists a match's two sides together).
 */
export function pairUpMatchups(rows){
  return pairPlayoffRows(rows); // the rule moved to domain/bracket.js, which the bracket chart shares
}

/**
 * The actual match score for a playoff slot, found by cross-referencing its
 * teamCode against the schedule, rather than the aggregate W-L/quotient stat,
 * which is only meaningful for Round Robin. null until the match is played.
 */
export function scoreForTeamCode(teamCode, model){
  const m = model.matchByCode.get(teamCode);
  if(!m || !m.played) return null;
  return m.t1 === teamCode ? m.t1Score : m.t2Score;
}

export function matchupSideHTML(s, side, options = {}){
  const sideClass = side === 'right' ? ' right' : '';
  if(!s || isEmptyStanding(s)){
    return `<div class="matchup-side${sideClass}"><span class="mu-pair tbd">TBD</span></div>`;
  }
  const pClass = name => { const c = options.markPlayer ? options.markPlayer(name, options.match || null) : ''; return c ? 'p ' + c : 'p'; };
  return `<div class="matchup-side${sideClass} ${standingRowClass(s)}">
    <span class="mu-pair" title="${escapeHtml(s.player1 + ' / ' + s.player2)}"><span class="${pClass(s.player1)}">${escapeHtml(s.player1)}</span><span class="${pClass(s.player2)}">${escapeHtml(s.player2)}</span></span>
  </div>`;
}

export function matchupScoreHTML(s, model){
  if(!s || isEmptyStanding(s)) return `<span class="mu-score">&ndash;</span>`;
  const score = scoreForTeamCode(s.teamCode, model);
  const scoreLabel = score !== null ? escapeHtml(String(score)) : '&ndash;';
  return `<span class="mu-score ${standingRowClass(s)}">${scoreLabel}</span>`;
}

/**
 * A "Match N" label for a twice-to-beat matchup card from either side's team
 * code (they share the same instance number by construction). Falls back to
 * whichever side actually has a code, since a not-yet-seeded TBD slot still
 * carries its bracket-slot code even with no players decided.
 */
export function matchupInstanceLabel(pair){
  const withCode = pair.find(s => s && s.teamCode);
  if(!withCode) return '';
  const instance = matchInstanceOf(withCode.teamCode);
  return instance ? `Match ${instance}` : '';
}

/** One matchup card; a series game after the decider is greyed out ("Not needed"). */
export function matchupHTML(pair, model, options = {}){
  const sideOptions = i => ({ markPlayer: options.markPlayer, match: pair[i] ? model.matchByCode.get(pair[i].teamCode) || null : null });
  const label = matchupInstanceLabel(pair);
  const game = pair[0] ? model.matchByCode.get(pair[0].teamCode) : null;
  const notNeeded = !!game && model.unneededGames.has(game);
  return `<div class="matchup${notNeeded ? ' not-needed' : ''}"${notNeeded ? ' title="Not needed"' : ''}>
    ${label ? `<div class="matchup-label">${escapeHtml(label)}</div>` : ''}
    <div class="matchup-row">
      ${matchupSideHTML(pair[0], 'left', sideOptions(0))}
      <div class="matchup-center">
        ${matchupScoreHTML(pair[0], model)}
        <span class="matchup-vs">VS</span>
        ${matchupScoreHTML(pair[1], model)}
      </div>
      ${matchupSideHTML(pair[1], 'right', sideOptions(1))}
    </div>
  </div>`;
}

/** One playoff stage's block: a banner or caption, then its matchup cards. */
export function stageBlockHTML(key, rows, model, options = {}){
  const meta = STAGE_META[key] || { label: key.charAt(0) + key.slice(1).toLowerCase(), banner:false };
  let html = `<div class="stage-block">`;
  html += meta.banner
    ? `<div class="stage-banner"><span class="stage-title">${escapeHtml(meta.label)}</span></div>`
    : `<div class="stage-caption">${escapeHtml(meta.label)}</div>`;
  pairUpMatchups(rows).forEach(pair => { html += matchupHTML(pair, model, options); });
  html += `</div>`;
  return html;
}

// ---- a category's stages ----------------------------------------------------------------------

/**
 * teamCode -> { pf, pa }: the points a pair scored and gave up in its played matches, summed from the
 * day's match scores (a standard or dual meet STANDINGSCSV carries no points columns; its quotient is
 * this pf / pa). Every game of a best-of-3 meeting counts. A match against a BYE counts for nothing.
 * A pair with no played match is { pf: 0, pa: 0 }.
 * @param {object[]} rows     standings rows
 * @param {object[]} matches  the day's matches
 * @returns {Map<string, { pf: number, pa: number }>}
 */
export function pointsFromMatches(rows, matches){
  const points = new Map(rows.map(s => [s.teamCode, { pf: 0, pa: 0 }]));
  matches.forEach(m => {
    if(!m.played || matchByeSide(m)) return;
    const p1 = points.get(m.t1), p2 = points.get(m.t2);
    if(p1){ p1.pf += m.t1Score; p1.pa += m.t2Score; }
    if(p2){ p2.pf += m.t2Score; p2.pa += m.t1Score; }
  });
  return points;
}

/**
 * A category's Round Robin tables and playoff stages. The playoff stage comes
 * from the teamCode (SF/QF/F/B pattern); the bracket column only sub-groups
 * Round Robin rows (e.g. "A"/"B" or "1"/"2"). A blank bracket means every RR
 * row for this division is one group, with no bracket shown at all. Unused RR
 * slots are skipped, but playoff slots are always shown (as TBD if empty) so
 * the bracket stages are visible before pairs have been seeded in. A BYE is
 * never a real standings row, and a Bronze decided by a bye has no contest to
 * report, so its whole block goes (the medalist still shows in the Round Robin).
 *
 * A standard category with two or more playoff rounds can show them as a bracket chart in place of the stage
 * blocks (view 'bracket'): the whole chart when it is no wider than availableWidth, else a strip of rounds,
 * one at a time, its cards stretched to fill availableWidth. With roundsInView it is always that many rounds
 * at a time across availableWidth (the whole chart, stretched, when it has no more).
 * `bracket` is the category's buildBracket when the caller has it already.
 * @param {object[]} rows
 * @param {import('../domain/model.js').DayModel} model
 * @param {{ rrBracketLayout?: 'grid'|'column', view?: 'list'|'bracket', availableWidth?: number, roundsInView?: number,
 *           sectionTitles?: boolean, viewSwitch?: boolean, decorateBracketMatch?: Function, bracket?: object }} [options]
 *   sectionTitles  Round Robin and Playoffs are section titles (a standard category's card), not stage captions
 *   viewSwitch     the List / Bracket switch heads the playoffs, at the end of the Playoffs title
 *   holdOrder      (the Hub) a Round Robin bracket not yet settled (domain/bracket-settled.js) keeps the workbook's
 *                  row order and has no tie pills
 * @returns {{ html: string, hasMultiBracket: boolean, bracketWidth: number }}
 *   bracketWidth  the chart's width in px when a whole chart was drawn, else 0
 */
export function stageTablesHTML(rows, model, { rrBracketLayout = 'grid', view = 'list', availableWidth = Infinity, roundsInView, sectionTitles = false, viewSwitch = false, decorateBracketMatch, bracket, markPlayer, openRows = false, markTeam = null, holdOrder = false } = {}){
  const type = model.event.type;
  // openRows: a named Round Robin pair's row opens that pair (createStandings's onPairSelect). A slot with no names
  // (an unseeded slot, TBD, or a code the schedule uses) does nothing. markTeam: that pair's row is marked
  // (tr.rr-marked; Match Finder's pair card opened Standings on it, createStandings's showPair).
  const rrRowTag = s => {
    const cls = [standingRowClass(s), markTeam && s.teamCode === markTeam ? 'rr-marked' : ''].filter(Boolean).join(' ');
    if(!openRows || isEmptyStanding(s)) return `<tr class="${cls}">`;
    return `<tr class="${cls ? cls + ' ' : ''}rr-open" data-team="${escapeHtml(s.teamCode)}" tabindex="0">`;
  };
  const rrQCell = s => `<td class="quo">${fmtQ(s.quotient)}${openRows && !isEmptyStanding(s) ? OPEN_MARK : ''}</td>`;
  // A table's status pill, once the day is live (before then nothing is played): in a bracket's label, or in the
  // Round Robin heading for a table drawn as one.
  const statusPill = tableRows => {
    const label = model.isLive ? progressLabel(tableProgress(tableRows, model.matches, type)) : null;
    return label ? `<span class="rr-status rr-status--${label.kind}">${escapeHtml(label.text)}</span>` : '';
  };
  const rrHeading = pill => sectionTitles ? sectionTitleHTML('Round Robin', '', '', pill) : `<div class="stage-caption">Round Robin${pill}</div>`;
  rows = rows.filter(s => !isByeStandingRow(s));

  const stages = new Map(); // stageKey -> array of rows
  const rrGroups = new Map(); // bracket label -> rows
  rows.forEach(s => {
    const stageKey = standingsStageKey(s.teamCode, type);
    if(stageKey === 'RR'){
      if(isEmptyStanding(s) && !isUnnamedScheduledPair(s, model.matchByCode, type)) return;
      const brLabel = (s.bracket || '').trim();
      if(!rrGroups.has(brLabel)) rrGroups.set(brLabel, []);
      rrGroups.get(brLabel).push(s);
    } else {
      if(!stages.has(stageKey)) stages.set(stageKey, []);
      stages.get(stageKey).push(s);
    }
  });
  // Order each bracket group by wins, head-to-head, then quotient. holdOrder (the Hub): a bracket not yet settled
  // (domain/bracket-settled.js) keeps the workbook's order and has no tie pills.
  const shapeKey = holdOrder && bracket ? bracketShapeKey(bracket, rows) : null;
  const held = new Set();
  if(holdOrder) rrGroups.forEach((group, brLabel) => { if(!rrBracketSettled(model, group, { shapeKey })) held.add(brLabel); });
  rrGroups.forEach((group, brLabel) => { if(!held.has(brLabel)) rrGroups.set(brLabel, rankStandings(group, model.matches)); });
  // How each tie among a bracket's pairs was broken, drawn under the pair's names once the day is live
  const tiesOf = new Map();
  if(model.isLive) rrGroups.forEach((group, brLabel) => { if(!held.has(brLabel)) tiesOf.set(brLabel, tieBreaks(group, model.matches)); });
  const tiePill = (brLabel, s) => {
    const tie = tiesOf.has(brLabel) ? tiesOf.get(brLabel).get(s.teamCode) : null;
    if(!tie) return '';
    const label = tieLabel(tie);
    // No <br> before it: the names are block spans and the pill an inline-block, so it starts its own line, and a <br> would add an empty one
    return `<span class="rr-tie${label.tied ? ' rr-tie--tied' : ''}">${escapeHtml(label.text)}</span>`;
  };

  if(stages.has('BRONZE') && rows.length){
    const category = parseCode(rows[0].teamCode, type).category;
    if(categoryBronzeIsByeDecided(model, category)) stages.delete('BRONZE');
  }

  if(rrGroups.size === 0 && stages.size === 0) return { html: '', hasMultiBracket: false, bracketWidth: 0 };

  let html = '';
  let hasMultiBracket = false;
  let bracketWidth = 0;

  if(rrGroups.size > 0){
    // Points for and against, from the match scores
    const points = pointsFromMatches(Array.from(rrGroups.values()).flat(), model.matches);
    const pointsCells = s => `<td class="pts">${points.get(s.teamCode).pf}</td>
          <td class="pts">${points.get(s.teamCode).pa}</td>`;
    const pointsHeads = '<th class="pts" title="Points for">PF</th><th class="pts" title="Points against">PA</th>';
    const bracketLabels = Array.from(rrGroups.keys()).sort((a,b) => a.localeCompare(b, undefined, {numeric:true}));
    const hasBrackets = bracketLabels.some(k => k !== '');
    hasMultiBracket = rrBracketLayout === 'grid' && hasBrackets && bracketLabels.length >= 2;
    let badgeIdx = 0;
    const badgeMap = new Map();
    bracketLabels.forEach(brLabel => {
      if(brLabel !== '' && !badgeMap.has(brLabel)){ badgeMap.set(brLabel, BADGE_CLASSES[badgeIdx % BADGE_CLASSES.length]); badgeIdx++; }
    });
    if(rrBracketLayout === 'column'){
      // One table, a Br column naming each row's bracket.
      html += `<div class="stage-block">${rrHeading(statusPill(Array.from(rrGroups.values()).flat()))}
      <div class="br-table-wrap"><table class="br-table"><thead><tr>
        ${hasBrackets ? '<th class="br-badge">Br</th>' : ''}<th>Pair</th><th class="num">W</th><th class="num">L</th>${pointsHeads}<th class="quo">Q</th>
      </tr></thead><tbody>`;
      bracketLabels.forEach(brNum => {
        const badgeClass = badgeMap.get(brNum);
        rrGroups.get(brNum).forEach(s => {
          html += `${rrRowTag(s)}
          ${hasBrackets ? `<td class="br-badge ${badgeClass || ''}">${escapeHtml(brNum)}</td>` : ''}
          ${pairCell(s, model, { markPlayer, after: tiePill(brNum, s) })}
          <td class="num">${s.wins}</td>
          <td class="num">${s.loss}</td>
          ${pointsCells(s)}
          ${rrQCell(s)}
        </tr>`;
        });
      });
      html += `</tbody></table></div></div>`;
    } else {
      const rrTable = (tableRows, brLabel) => `<div class="br-table-wrap"><table class="br-table"><thead><tr>
        <th>Pair</th><th class="num">W</th><th class="num">L</th>${pointsHeads}<th class="quo">Q</th>
      </tr></thead><tbody>${tableRows.map(s => `${rrRowTag(s)}
          ${pairCell(s, model, { markPlayer, after: tiePill(brLabel, s) })}
          <td class="num">${s.wins}</td>
          <td class="num">${s.loss}</td>
          ${pointsCells(s)}
          ${rrQCell(s)}
        </tr>`).join('')}</tbody></table></div>`;
      // Multiple sub-brackets (e.g. "1"/"2") each get their own mini table laid out in a grid, so a
      // big division reads as parallel pools instead of one long flat table with a Br column.
      // One table: the pill is in the heading. Brackets side by side each carry their own, in their label.
      html += `<div class="stage-block">${rrHeading(hasBrackets ? '' : statusPill(rrGroups.get('')))}`;
      if(hasBrackets){
        html += `<div class="rr-bracket-grid">`;
        bracketLabels.forEach(brLabel => {
          const badgeClass = brLabel === '' ? 'badge-x' : badgeMap.get(brLabel);
          html += `<div class="rr-bracket">
          <div class="rr-bracket-label ${badgeClass}">Bracket ${brLabel ? escapeHtml(brLabel) : '—'}${statusPill(rrGroups.get(brLabel))}</div>
          ${rrTable(rrGroups.get(brLabel), brLabel)}
        </div>`;
        });
        html += `</div>`;
      } else {
        html += rrTable(rrGroups.get(''), '');
      }
      html += `</div>`;
    }
  }

  // The Playoffs title, with the List / Bracket switch at its end
  if((sectionTitles || viewSwitch) && stages.size > 0) html += playoffsHeadHTML(view, viewSwitch);

  // The playoffs as a bracket chart, when the reader chose it and the category has one worth drawing
  const chartBracket = view === 'bracket' && type === 'standard' && stages.size > 0 ? (bracket || buildBracket(rows, model)) : null;
  if(chartBracket && chartBracket.eligible){
    const decorate = decorateBracketMatch;
    // roundsInView set (the desktop board): that many rounds at a time, the whole chart stretched when it has no more
    const fitsInView = !!roundsInView && chartBracket.rounds.length <= roundsInView;
    const chart = bracketChartHTML(chartBracket, model, { decorate, cardW: fitsInView ? fitCardWidth(availableWidth, roundsInView) : undefined });
    if(fitsInView || (!roundsInView && chart.width <= availableWidth)){
      html += `<div class="stage-block bk-section">${chart.html}${fullTreeButtonHTML(chartBracket.category)}</div>`;
      bracketWidth = chart.width;
    } else {
      const width = Number.isFinite(availableWidth) ? availableWidth : undefined;
      html += `<div class="stage-block bk-section">${roundStripHTML(chartBracket, model, { decorate, width, perView: roundsInView || 1 })}</div>`;
    }
    return { html, hasMultiBracket, bracketWidth };
  }

  // Playoff-style stages, in a sensible order, unknown stages appended at the end
  sortStageKeys(Array.from(stages.keys())).forEach(key => {
    html += stageBlockHTML(key, stages.get(key), model, { markPlayer });
  });

  return { html, hasMultiBracket, bracketWidth };
}

/** A section of a category card (Round Robin, Playoffs): its title, then a rule to the card's edge. */
function sectionTitleHTML(text, extraClass = '', after = '', inside = ''){
  return `<div class="standings-section-title${extraClass}"><span class="standings-section-text">${escapeHtml(text)}${inside}</span>${after}</div>`;
}

/** The Playoffs title, with the List / Bracket switch at its end when the playoffs can be drawn either way. */
function playoffsHeadHTML(view, withSwitch){
  const switchHTML = !withSwitch ? '' :
    `<div class="standings-view-switch" role="group" aria-label="Playoff view">` +
    `<button type="button" class="standings-view-btn" data-standings-view="list" aria-pressed="${view !== 'bracket'}">List</button>` +
    `<button type="button" class="standings-view-btn" data-standings-view="bracket" aria-pressed="${view === 'bracket'}">Bracket</button></div>`;
  return sectionTitleHTML('Playoffs', withSwitch ? ' playoffs-head' : '', switchHTML);
}

/** The width a category card's chart may use, beside the card's own padding (14px a side). */
export const CARD_PADDING = 28;
/** A chart wider than this widens its column (the column is 360px wide by default). */
export const COLUMN_WIDTH = 360;
/** A category with side-by-side Round Robin brackets is two columns wide (two columns and the gap between them). */
export const WIDE_COLUMN_WIDTH = 740;
/** A category card's 1px border a side. */
export const CARD_BORDER = 2;
/** What a desktop column's own edges take from its body: its border and its 5px scrollbar. */
export const COLUMN_CHROME = CARD_BORDER + 5;

/**
 * A standard event's category: its title (with a column toggle when it has several brackets) and its stages,
 * the playoffs headed by a List / Bracket switch when they have two or more rounds.
 * @param {string} cat
 * @param {object[]} rows
 * @param {import('../domain/model.js').DayModel} model
 * @param {{ stacked?: Set<string>, rrBracketLayout?: 'grid'|'column', view?: 'list'|'bracket', availableWidth?: number,
 *           fixedColumn?: boolean, decorateBracketMatch?: Function }} [options]
 *   view            how the playoffs are drawn (the reader's choice, 'list' by default)
 *   availableWidth  the room for a chart, in px of the card's body: a chart wider than this is drawn a round at a time
 *   fixedColumn     the desktop board: the card keeps its column's width in either view, and the chart shows as many
 *                   rounds at a time as it has columns (two for side-by-side brackets, else one); availableWidth is ignored
 */
export function categoryCardHTML(cat, rows, model, { stacked: stackedSet = new Set(), rrBracketLayout, view = 'list', availableWidth, fixedColumn = false, decorateBracketMatch, markPlayer, openRows = false, podium = false, markTeam = null, holdOrder = false } = {}){
  const bracket = model.event.type === 'standard' ? buildBracket(rows, model) : null;
  const switchable = !!bracket && bracket.eligible;
  const stages = wide => stageTablesHTML(rows, model, {
    rrBracketLayout, view: switchable ? view : 'list', sectionTitles: true, viewSwitch: switchable, decorateBracketMatch, bracket, markPlayer, openRows, markTeam, holdOrder,
    ...(fixedColumn
      ? { availableWidth: (wide ? WIDE_COLUMN_WIDTH : COLUMN_WIDTH) - CARD_PADDING - COLUMN_CHROME, roundsInView: wide ? 2 : 1 }
      : { availableWidth }),
  });
  // A fixed column's width depends on whether its brackets sit side by side, which only the stages know:
  // draw for two columns, and again for one when the card turns out to be one column with a chart.
  let tables = stages(true);
  const isWide = t => t.hasMultiBracket && !stackedSet.has(cat);
  if(fixedColumn && !isWide(tables) && switchable && view === 'bracket') tables = stages(false);
  const { html: stageHtml, hasMultiBracket, bracketWidth } = tables;
  if(!stageHtml) return '';
  const stacked = hasMultiBracket && stackedSet.has(cat);
  const columnWidth = isWide(tables) ? WIDE_COLUMN_WIDTH : COLUMN_WIDTH;
  const widened = bracketWidth + CARD_PADDING > columnWidth;
  const colClass = (!hasMultiBracket ? '' : stacked ? ' standings-col--stacked' : ' standings-col--wide')
    + (widened ? ' standings-col--bracket' : '');
  const colStyle = widened ? ` style="--bk-col-w:${bracketWidth + CARD_PADDING}px"` : '';
  const toggleHTML = hasMultiBracket
    ? `<button type="button" class="bracket-cols-toggle" data-cat="${escapeHtml(cat)}" aria-pressed="${stacked}" title="${stacked ? 'Show brackets side by side' : 'Stack brackets in one column'}">${stacked ? '2 cols' : '1 col'}</button>`
    : '';
  return `<div class="standings-col${colClass}" data-cat-key="${escapeHtml(cat)}"${colStyle}>
    <div class="standings-col-head${hasMultiBracket ? ' has-toggle' : ''}">
      <span class="cat-title">${escapeHtml(cat)}</span>
      ${toggleHTML}
    </div>
    <div class="standings-col-body">${podium ? categoryPodiumHTML(model, rows) : ''}${stageHtml}</div>
  </div>`;
}

// ---- a dual meet's columns --------------------------------------------------------------------------

/** One club's bracket within a shared category column: the stage tables under a small club heading. */
export function clubSubsectionHTML(clubCode, rows, model, options = {}){
  const stageHtml = stageTablesHTML(rows, model, options).html;
  if(!stageHtml) return '';
  return `<div class="club-subsection">
    <div class="club-subhead">${escapeHtml(clubLabel(clubCode, model.event.display || {}))}</div>
    ${stageHtml}
  </div>`;
}

/**
 * Bronze/Final rows (CROSS_CLUB_STAGE_KEYS) combined across both clubs and
 * rendered as one shared block, spanning the full category column instead of
 * sitting inside either club's own subsection. Combining them before
 * pairUpMatchups is what makes each matchup pair one club's row against the
 * other's.
 */
export function sharedStagesHTML(rows, model, options = {}){
  const type = model.event.type;
  rows = rows.filter(s => !isByeStandingRow(s));
  const stages = new Map();
  rows.forEach(s => {
    const stageKey = standingsStageKey(s.teamCode, type);
    if(!stages.has(stageKey)) stages.set(stageKey, []);
    stages.get(stageKey).push(s);
  });
  if(stages.has('BRONZE') && rows.length){
    const category = parseCode(rows[0].teamCode, type).category;
    if(categoryBronzeIsByeDecided(model, category)) stages.delete('BRONZE');
  }
  if(stages.size === 0) return '';
  let html = `<div class="shared-stages">`;
  sortStageKeys(Array.from(stages.keys())).forEach(key => {
    html += stageBlockHTML(key, stages.get(key), model, options);
  });
  html += `</div>`;
  return html;
}

/**
 * One column per division+event category, with each club's Round Robin/R16/QF/SF bracket stacked (or
 * side by side at the desktop breakpoint) inside it. Bronze/Final are cross-club, so they are pulled
 * out and rendered once, spanning both clubs below. `styleAttr` places the column in the desktop grid.
 */
export function categoryColumnHTML(cat, rows, clubOrder, styleAttr, model, options = {}){
  const type = model.event.type;
  const perClubRows = [];
  const sharedRows = [];
  rows.forEach(s => {
    (CROSS_CLUB_STAGE_KEYS.includes(standingsStageKey(s.teamCode, type)) ? sharedRows : perClubRows).push(s);
  });

  const byClub = new Map();
  perClubRows.forEach(s => {
    const clubCode = parseCode(s.teamCode, type).club || 'OTHER';
    if(!byClub.has(clubCode)) byClub.set(clubCode, []);
    byClub.get(clubCode).push(s);
  });
  let inner = '';
  clubOrder.filter(c => byClub.has(c)).forEach(clubCode => {
    inner += clubSubsectionHTML(clubCode, byClub.get(clubCode), model, options);
  });
  const sharedHtml = sharedStagesHTML(sharedRows, model, options);
  if(!inner && !sharedHtml) return '';
  return `<div class="standings-col" data-cat-key="${escapeHtml(cat)}"${styleAttr ? ` style="${styleAttr}"` : ''}>
    <div class="standings-col-head">
      <span class="cat-title">${escapeHtml(cat)}</span>
    </div>
    <div class="standings-col-body">
      ${options.podium ? categoryPodiumHTML(model, rows) : ''}
      ${inner ? `<div class="category-clubs-row" data-cat-key="${escapeHtml(cat)}">${inner}</div>` : ''}
      ${sharedHtml}
    </div>
  </div>`;
}

/**
 * The club win-totals bar: wins summed over Round Robin rows only, per club,
 * with whichever club is ahead highlighted. Only shown once more than one club
 * is present in the data.
 */
export function clubSummaryHTML(byClub, clubOrder, model, { clubLogoHTML } = {}){
  const type = model.event.type, display = model.event.display || {};
  const clubWins = clubOrder.map(clubCode => ({
    code: clubCode,
    name: clubLabel(clubCode, display),
    wins: byClub.get(clubCode)
      .filter(s => standingsStageKey(s.teamCode, type) === 'RR')
      .reduce((sum, s) => sum + (s.wins || 0), 0)
  }));
  if(clubWins.length <= 1) return '';
  const topWins = Math.max(...clubWins.map(c => c.wins));
  let html = `<div class="club-summary">`;
  clubWins.forEach((c, i) => {
    if(i > 0) html += `<div class="club-summary-vs">VS</div>`;
    const isLeader = c.wins === topWins && topWins > 0;
    const identityHTML = `<div class="cs-identity">
        ${clubLogoHTML ? clubLogoHTML(c.code, c.name) : ''}
        <span class="cs-name">${escapeHtml(c.name)}</span>
      </div>`;
    const statHTML = `<div class="cs-stat">
        <span class="cs-wins">${c.wins}</span>
        <span class="cs-label">wins</span>
      </div>`;
    // Mirror the last item's internal order (stat then identity) so every logo lands on the bar's
    // outer edge and every wins stat on the inner side, next to VS.
    const isLast = i === clubWins.length - 1;
    html += `<div class="club-summary-item${isLeader ? ' leader' : ''}">${isLast ? statHTML + identityHTML : identityHTML + statHTML}</div>`;
  });
  html += `</div>`;
  return html;
}

/** The standings grouped by category label, with the labels in display order. */
export function groupByCategory(model, { unresolved } = {}){
  const type = model.event.type, display = model.event.display || {};
  const categories = new Map();
  model.standings.forEach(s => {
    const cat = divisionEventLabel(s.teamCode, type, display, unresolved);
    if(!categories.has(cat)) categories.set(cat, []);
    categories.get(cat).push(s);
  });
  const orderIndex = buildCategoryOrderIndex(Array.from(new Set(model.standings.map(s => parseCode(s.teamCode, type).category))), display);
  const sortedCats = Array.from(categories.keys())
    .sort((a, b) => categorySortKey(categories.get(a)[0], orderIndex, type) - categorySortKey(categories.get(b)[0], orderIndex, type));
  return { categories, sortedCats };
}

/**
 * A dual meet's row of category chips (phone): one per column in the columns' order, `DIV EVENT` as its text (the category
 * code when the event's display settings cannot split it) and the column's data-cat-key as its target.
 */
function jumpChipsHTML(sortedCats, categories, model){
  const type = model.event.type, display = model.event.display || {};
  const chips = sortedCats.map(cat => {
    const category = parseCode(categories.get(cat)[0].teamCode, type).category;
    const split = splitCategory(category, display);
    const text = split ? `${split.divCode} ${split.evCode}` : (category || cat);
    return `<button type="button" class="dm-jump-chip" data-jump-cat="${escapeHtml(cat)}">${escapeHtml(text)}</button>`;
  }).join('');
  return `<nav class="dm-jump" aria-label="Jump to a category">${chips}</nav>`;
}

/** A dual meet's whole standings: the club bar, then a column per category. */
export function dualMeetStandingsHTML(model, options = {}){
  const { dualMeetDesktopLayout = 'grid', unresolved, jumpChips = false } = options;
  const type = model.event.type, display = model.event.display || {};
  // Group by club first: needed for the club order, the win-totals bar and each category's per-club split.
  const byClub = new Map();
  model.standings.forEach(s => {
    const clubCode = parseCode(s.teamCode, type).club || 'OTHER';
    if(!byClub.has(clubCode)) byClub.set(clubCode, []);
    byClub.get(clubCode).push(s);
  });
  const knownClubOrder = display.clubs ? Object.keys(display.clubs) : [];
  const clubOrder = knownClubOrder.filter(c => byClub.has(c))
    .concat(Array.from(byClub.keys()).filter(c => !knownClubOrder.includes(c)));

  let html = clubSummaryHTML(byClub, clubOrder, model, options);

  const { categories, sortedCats } = groupByCategory(model, { unresolved });

  if(isDesktopStandings()){
    html += `<div class="standings-board standings-board-desktop">`;
    if(dualMeetDesktopLayout === 'row'){
      // One column per category, each club's bracket stacked inside, in a single row (division then
      // event order reads left to right) that scrolls horizontally past the viewport.
      sortedCats.forEach(cat => { html += categoryColumnHTML(cat, categories.get(cat), clubOrder, '', model, options); });
    } else {
      // One column per division+event category, laid out 3-per-row (see the .standings-board-desktop
      // media query for why this naturally groups by division), except a division with fewer
      // categories than the event configures (e.g. Advanced having only Men's Doubles) doesn't get a
      // half-empty row of its own: it is set aside into a 4th column, spanning (and vertically
      // centred within) the full height of the rows beside it.
      const runs = [];
      sortedCats.forEach(cat => {
        const split = splitCategory(parseCode(categories.get(cat)[0].teamCode, type).category, display);
        const division = split ? split.divCode : null;
        const lastRun = runs[runs.length - 1];
        if(lastRun && lastRun.division === division) lastRun.cats.push(cat);
        else runs.push({ division, cats: [cat] });
      });
      const fullEventCount = Object.keys(display.events || {}).length;
      const mainRuns = runs.filter(r => r.cats.length >= fullEventCount);
      const overflowCats = runs.filter(r => r.cats.length < fullEventCount).flatMap(r => r.cats);
      mainRuns.forEach((run, rowIdx) => {
        run.cats.forEach((cat, colIdx) => {
          html += categoryColumnHTML(cat, categories.get(cat), clubOrder, `grid-column:${colIdx + 1};grid-row:${rowIdx + 1};`, model, options);
        });
      });
      if(overflowCats.length > 0){
        let overflowHtml = '';
        overflowCats.forEach(cat => { overflowHtml += categoryColumnHTML(cat, categories.get(cat), clubOrder, '', model, options); });
        html += `<div class="standings-col-overflow" style="grid-row:1 / ${mainRuns.length + 1};">${overflowHtml}</div>`;
      }
    }
    html += `</div>`;
  } else {
    // Mobile/tablet: the same per-category card as desktop, as a single full-width column.
    if(jumpChips) html = `<div class="dm-pin">${html}${jumpChipsHTML(sortedCats, categories, model)}</div>`;
    html += `<div class="standings-board">`;
    sortedCats.forEach(cat => { html += categoryColumnHTML(cat, categories.get(cat), clubOrder, '', model, options); });
    html += `</div>`;
  }
  return html;
}

// ---- a standard event's category controls ------------------------------------------------------

/** The desktop row of toggle chips (one per category) with "Show all" / "Hide all". */
export function categoryToggleBarHTML(categoryOptions, hidden){
  if(categoryOptions.length === 0) return '';
  const chips = categoryOptions.map(cat => {
    const isHidden = hidden.has(cat);
    return `<button type="button" class="cat-toggle-chip${isHidden ? ' hidden-cat' : ' active'}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`;
  }).join('');
  return `<span class="cat-toggle-label">Categories</span>${chips}<button type="button" class="cat-toggle-action" data-action="all">Show all</button><button type="button" class="cat-toggle-action" data-action="none">Hide all</button>`;
}

/** The mobile category search's suggestions (at most 20), or '' for none. */
export function categoryAutocompleteHTML(query, categoryOptions){
  const q = query.trim().toLowerCase();
  const matches = (q ? categoryOptions.filter(c => c.toLowerCase().includes(q)) : categoryOptions).slice(0, 20);
  if(matches.length === 0) return '';
  return matches.map((c,i) => `<div class="ac-item" data-cat="${escapeHtml(c)}" data-i="${i}"><span>${escapeHtml(c)}</span></div>`).join('');
}

// ---- the component ---------------------------------------------------------------------------------

/** The reader's stored playoff view: 'bracket' only when that is what was stored. */
function readPlayoffView(){
  try { return localStorage.getItem(PLAYOFF_VIEW_KEY) === 'bracket' ? 'bracket' : 'list'; } catch(e){ return 'list'; }
}
function storePlayoffView(view){
  try { localStorage.setItem(PLAYOFF_VIEW_KEY, view); } catch(e){ /* storage unavailable: the choice lasts for the page */ }
}

/**
 * Wires Standings to a panel: draws it for the DayModel (a standard event's category cards with the
 * toggle bar and the phone category search, or a dual meet's columns) and keeps the choices the
 * reader makes (hidden categories, stacked brackets, the chosen category). A team event is the
 * page's own (views/teams.js), so the page does not call render() for it.
 *
 * @param {object} options
 *   bodyEl                          the panel the standings are drawn into
 *   panelEl                         the section holding it: a resize only redraws a panel that is showing
 *   toggleBarEl, catInput, catAcList, clearCatBtn   optional: the standard event's category controls
 *   getModel()                      the current DayModel
 *   dualMeetDesktopLayout, rrBracketLayout, clubLogoHTML, unresolved, decorateBracketMatch, markPlayer, onPairSelect, podium   extension points (see the top of the file)
 * @returns {{ render(), renderBody(), reset(), selectCategory(cat), updateClear() }}
 */
export function createStandings(options){
  const { bodyEl, panelEl, toggleBarEl, catInput, catAcList, clearCatBtn, getModel } = options;
  const state = {
    selected: null, categoryOptions: [], categoriesMap: new Map(), hidden: new Set(), stacked: new Set(),
    view: readPlayoffView(), stripsShown: new Set(),
    marked: null,   // the pair whose round-robin row is marked (showPair), until another is shown or the day changes
  };
  const fullTree = createFullTree({ hostEl: panelEl });
  let acIndex = -1;
  let lastBodyWidth = 0;

  // Room for a chart in a category card: on the desktop layout the card's own column (its width does not change
  // with the view), else the card's body.
  const availableWidth = () => {
    if(isDesktopStandings()) return Infinity;
    lastBodyWidth = bodyEl ? bodyEl.clientWidth : 0;
    return lastBodyWidth - CARD_PADDING - CARD_BORDER;
  };
  const cardOptions = () => ({
    stacked: state.stacked, rrBracketLayout: options.rrBracketLayout, fixedColumn: isDesktopStandings(),
    view: state.view, availableWidth: availableWidth(), decorateBracketMatch: options.decorateBracketMatch,
    markPlayer: options.markPlayer, openRows: !!options.onPairSelect, podium: !!options.podium, markTeam: state.marked,
    holdOrder: !!options.holdOrder,
  });

  function updateClear(){
    if(clearCatBtn) clearCatBtn.classList.toggle('show', !!(catInput && catInput.value.length > 0));
  }

  function renderToggleBar(){
    if(toggleBarEl) toggleBarEl.innerHTML = categoryToggleBarHTML(state.categoryOptions, state.hidden);
  }

  // The standard event's body: a column per visible category on desktop, the chosen category on a phone.
  function renderBody(){
    if(!bodyEl) return;
    const model = getModel();

    if(state.categoryOptions.length === 0){
      bodyEl.innerHTML = `<div class="empty-state">No standings data yet.</div>`;
      return;
    }

    let html;
    if(isDesktopStandings()){
      const visibleCats = state.categoryOptions.filter(cat => !state.hidden.has(cat));
      if(visibleCats.length === 0){
        html = `<div class="empty-state">All categories are hidden. Use the toggles above to show one.</div>`;
      } else {
        html = `<div class="standings-board standings-board-desktop">`;
        visibleCats.forEach(cat => { html += categoryCardHTML(cat, state.categoriesMap.get(cat), model, cardOptions()); });
        html += `</div>`;
      }
    } else if(state.selected){
      html = `<div class="standings-cards">${categoryCardHTML(state.selected, state.categoriesMap.get(state.selected), model, cardOptions())}</div>`;
    } else {
      html = `<div class="empty-state">Search and select a category above to view its standings.</div>`;
    }

    bodyEl.innerHTML = html;
    settleStrips();
  }

  // A chart too wide for its card is a window that scrolls sideways; its chips follow the round at the left edge
  // (the last round once the window is scrolled to the end). The first time a category's window is drawn it opens
  // on the round in play (data-bk-start-x); after that it keeps where the reader scrolled it.
  function activeRoundOf(strip, track){
    const chips = Array.from(strip.querySelectorAll('.bk-chip'));
    if(!chips.length) return '0';
    if(track.scrollWidth > track.clientWidth + 2 && track.scrollLeft + track.clientWidth >= track.scrollWidth - 2){
      return chips[chips.length - 1].dataset.bkRound;
    }
    let best = chips[0], bestGap = Infinity;
    chips.forEach(c => { const gap = Math.abs(Number(c.dataset.bkX) - track.scrollLeft); if(gap < bestGap){ best = c; bestGap = gap; } });
    return best.dataset.bkRound;
  }
  // A window that holds whole rounds (bk-rounds--fit) lights the chip of every round wholly in view.
  function roundsInViewOf(strip, track){
    const cardW = Number(strip.dataset.bkCardW);
    if(!cardW) return null;
    const left = track.scrollLeft, right = left + track.clientWidth;
    const inView = Array.from(strip.querySelectorAll('.bk-chip'))
      .filter(c => Number(c.dataset.bkX) >= left - 2 && Number(c.dataset.bkX) + cardW <= right + 2)
      .map(c => c.dataset.bkRound);
    return inView.length ? inView : null;
  }
  function syncChips(strip){
    const track = strip.querySelector('.bk-track');
    if(!track) return;
    const active = roundsInViewOf(strip, track) || [activeRoundOf(strip, track)];
    strip.querySelectorAll('.bk-chip').forEach(chip => {
      const on = active.includes(chip.dataset.bkRound);
      chip.classList.toggle('active', on);
      chip.setAttribute('aria-selected', String(on));
    });
  }
  function settleStrips(){
    if(!bodyEl) return;
    bodyEl.querySelectorAll('.bk-rounds').forEach(strip => {
      const cat = strip.closest('[data-cat-key]');
      const key = cat ? cat.dataset.catKey : strip.dataset.bkCat;
      if(!state.stripsShown.has(key)){
        state.stripsShown.add(key);
        const track = strip.querySelector('.bk-track');
        if(track) track.scrollLeft = Number(strip.dataset.bkStartX) || 0;
      }
      syncChips(strip);
    });
  }

  // Full tree shows the open category's chart, and follows every refresh of the data.
  function chartFor(cat){
    const model = getModel();
    const rows = state.categoriesMap.get(cat);
    if(!rows) return null;
    const bracket = buildBracket(rows, model);
    return bracket.eligible ? bracketChartHTML(bracket, model, { decorate: options.decorateBracketMatch, fullTree: true }) : null;
  }
  function refreshFullTree(){
    if(!fullTree.isOpen()) return;
    const chart = chartFor(fullTree.category());
    if(chart) fullTree.update(chart.html, chart.width, chart.height);
    else fullTree.close();
  }

  // A dual meet's category chips (phone): a tap scrolls its column to just under the pinned row; the chip of the
  // category at the top of the screen is marked. The columns are found by comparing data-cat-key, never by a selector
  // built from the label.
  const columnFor = cat => bodyEl && Array.from(bodyEl.querySelectorAll('.standings-col')).find(c => c.dataset.catKey === cat);
  function jumpToCategory(cat){
    const col = columnFor(cat);
    const pin = bodyEl.querySelector('.dm-pin');
    if(!col || !pin) return;
    // The pinned row sits under the Hub's bar once the bar shows. A tap from the top of the page lands with the banner
    // gone, so the bar will be on by then although it is not yet: look at where the jump lands, not only at now.
    const top0 = col.getBoundingClientRect().top + window.scrollY - pin.getBoundingClientRect().height - JUMP_GAP;
    const top = top0 - (hubBarShowsAt(top0) ? jumpBarSpace() : 0);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
  }
  function markJumpChip(){
    if(!bodyEl) return;
    const pin = bodyEl.querySelector('.dm-pin');
    if(!pin) return;
    const bottom = pin.getBoundingClientRect().bottom;
    const cols = Array.from(bodyEl.querySelectorAll('.standings-col'));
    let current = null;
    cols.forEach(c => { if(c.getBoundingClientRect().top <= bottom + JUMP_GAP + 4) current = c.dataset.catKey; });
    pin.querySelectorAll('.dm-jump-chip').forEach(chip => chip.classList.toggle('active', chip.dataset.jumpCat === current));
  }
  if(options.jumpChips && bodyEl){
    let markQueued = false;
    window.addEventListener('scroll', () => {
      if(markQueued) return;
      markQueued = true;
      requestAnimationFrame(() => { markQueued = false; markJumpChip(); });
    }, { passive: true });
  }

  function render(){
    if(!bodyEl) return;
    const model = getModel();
    const scrollPositions = captureScrollPositions(bodyEl);
    const standard = model.event.type === 'standard';

    if(model.standings.length === 0){
      if(standard){ state.categoryOptions = []; state.categoriesMap = new Map(); renderToggleBar(); }
      bodyEl.innerHTML = `<div class="empty-state">No standings data yet.</div>`;
      return;
    }

    if(standard){
      const { categories, sortedCats } = groupByCategory(model, { unresolved: options.unresolved });
      state.categoriesMap = categories;
      state.categoryOptions = sortedCats;
      renderToggleBar();

      // If a previously-selected phone category vanished from a data refresh, clear the selection
      // instead of holding onto stale data.
      if(state.selected && !categories.has(state.selected)){
        state.selected = null;
        if(catInput) catInput.value = '';
        updateClear();
      }
      renderBody();
    } else {
      bodyEl.innerHTML = dualMeetStandingsHTML(model, { ...options, openRows: !!options.onPairSelect, podium: !!options.podium, jumpChips: !!options.jumpChips, markTeam: state.marked });
    }
    restoreScrollPositions(bodyEl, scrollPositions);
    if(options.jumpChips) markJumpChip();
    bodyEl.querySelectorAll('.bk-rounds').forEach(syncChips);
    refreshFullTree();
  }

  function selectCategory(cat){
    if(!state.categoriesMap.has(cat)) return;
    state.selected = cat;
    if(catInput) catInput.value = cat;
    updateClear();
    renderBody();
  }

  /**
   * Standings opened on one pair (Match Finder's pair card): its category shown (a phone's chosen category; on a
   * computer, shown again if it was hidden), its round-robin row marked, and the page scrolled to that row.
   */
  function showPair(code){
    const model = getModel();
    state.marked = code;
    if(model.event.type === 'standard'){
      if(!state.categoriesMap.size) render();
      const cat = Array.from(state.categoriesMap.keys()).find(c => state.categoriesMap.get(c).some(s => s.teamCode === code));
      if(cat){
        state.hidden.delete(cat);
        state.selected = cat;
        if(catInput) catInput.value = cat;
        updateClear();
      }
    }
    render();
    const row = bodyEl && typeof bodyEl.querySelector === 'function' ? bodyEl.querySelector('tr.rr-marked') : null;
    if(row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
  }

  /** A new day: nothing chosen yet. */
  function reset(){
    state.selected = null;
    state.marked = null;
    state.hidden = new Set();
    if(catInput) catInput.value = '';
    updateClear();
  }

  function renderAutocomplete(query){
    if(!catAcList) return;
    const html = categoryAutocompleteHTML(query, state.categoryOptions);
    if(!html){ catAcList.classList.remove('show'); catAcList.innerHTML = ''; return; }
    catAcList.innerHTML = html;
    catAcList.classList.add('show');
    acIndex = -1;
  }

  // The toggle bar: a chip hides or shows its category; "Show all" / "Hide all".
  if(toggleBarEl){
    toggleBarEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.cat-toggle-chip');
      const standard = () => getModel().event.type === 'standard';
      if(chip){
        const cat = chip.dataset.cat;
        if(state.hidden.has(cat)) state.hidden.delete(cat);
        else state.hidden.add(cat);
        renderToggleBar();
        if(standard()) renderBody();
        return;
      }
      const actionBtn = e.target.closest('.cat-toggle-action');
      if(actionBtn){
        if(actionBtn.dataset.action === 'all') state.hidden.clear();
        else if(actionBtn.dataset.action === 'none') state.hidden = new Set(state.categoryOptions);
        renderToggleBar();
        if(standard()) renderBody();
      }
    });
  }

  if(bodyEl){
    // A named Round Robin row opens its pair (the Hub opens it in Match Finder), by a click or Enter on the row.
    if(options.onPairSelect){
      bodyEl.addEventListener('keydown', (e) => {
        if(e.key !== 'Enter') return;
        const row = e.target.closest && e.target.closest('tr.rr-open');
        if(!row) return;
        e.preventDefault();
        options.onPairSelect(row.dataset.team);
      });
    }
    bodyEl.addEventListener('click', (e) => {
      const jumpChip = e.target.closest('.dm-jump-chip');
      if(jumpChip){
        jumpToCategory(jumpChip.dataset.jumpCat);
        return;
      }
      const openRow = options.onPairSelect && e.target.closest('tr.rr-open');
      if(openRow){
        options.onPairSelect(openRow.dataset.team);
        return;
      }
      // The List / Bracket switch: one choice for every category, kept for next time.
      const viewBtn = e.target.closest('[data-standings-view]');
      if(viewBtn){
        state.view = viewBtn.dataset.standingsView === 'bracket' ? 'bracket' : 'list';
        storePlayoffView(state.view);
        render();
        return;
      }
      // A round strip's chips jump to a round; Full tree opens the whole chart.
      const chip = e.target.closest('.bk-chip');
      if(chip){
        const track = chip.closest('.bk-rounds').querySelector('.bk-track');
        track.scrollTo({ left: Number(chip.dataset.bkX) || 0, behavior: 'smooth' });
        return;
      }
      const fullBtn = e.target.closest('[data-bk-full]');
      if(fullBtn){
        const card = fullBtn.closest('[data-cat-key]');
        const cat = card && card.dataset.catKey;
        const chart = cat && chartFor(cat);
        if(!chart) return;
        fullTree.open(cat, cat);
        fullTree.update(chart.html, chart.width, chart.height);
        return;
      }
      // A category with several brackets: switch between side by side and one column.
      const btn = e.target.closest('.bracket-cols-toggle');
      if(!btn) return;
      const cat = btn.dataset.cat;
      if(state.stacked.has(cat)) state.stacked.delete(cat);
      else state.stacked.add(cat);
      render();
    });
    // The chips follow a strip as it is scrolled (a scroll does not bubble, so listen on the way down).
    const scrollTimers = new WeakMap();
    bodyEl.addEventListener('scroll', (e) => {
      const track = e.target;
      if(!track.classList || !track.classList.contains('bk-track')) return;
      clearTimeout(scrollTimers.get(track));
      scrollTimers.set(track, setTimeout(() => { const strip = track.closest('.bk-rounds'); if(strip) syncChips(strip); }, 80));
    }, true);
  }

  // The phone category search.
  if(clearCatBtn){
    clearCatBtn.addEventListener('click', () => {
      catInput.value = '';
      state.selected = null;
      catAcList.classList.remove('show');
      catAcList.innerHTML = '';
      updateClear();
      renderBody();
      catInput.focus();
    });
  }
  if(catInput){
    catInput.addEventListener('input', () => { renderAutocomplete(catInput.value); updateClear(); });
    catInput.addEventListener('focus', () => renderAutocomplete(catInput.value));
    document.addEventListener('click', (e) => {
      if(!e.target.closest('#categoryFilterWrap')) catAcList.classList.remove('show');
    });
    catAcList.addEventListener('click', (e) => {
      const item = e.target.closest('.ac-item');
      if(!item) return;
      selectCategory(item.dataset.cat);
      catAcList.classList.remove('show');
    });
    catInput.addEventListener('keydown', (e) => {
      const items = Array.from(catAcList.querySelectorAll('.ac-item'));
      if(e.key === 'ArrowDown' && items.length){
        e.preventDefault();
        acIndex = Math.min(acIndex+1, items.length-1);
        items.forEach(it=>it.classList.remove('active'));
        items[acIndex].classList.add('active');
      } else if(e.key === 'ArrowUp' && items.length){
        e.preventDefault();
        acIndex = Math.max(acIndex-1, 0);
        items.forEach(it=>it.classList.remove('active'));
        items[acIndex].classList.add('active');
      } else if(e.key === 'Enter'){
        e.preventDefault();
        const active = catAcList.querySelector('.ac-item.active') || catAcList.querySelector('.ac-item');
        if(active) selectCategory(active.dataset.cat);
        catAcList.classList.remove('show');
      } else if(e.key === 'Escape'){
        catAcList.classList.remove('show');
      }
    });
  }

  // Redraw when the viewport crosses the desktop/phone breakpoint (resizing, rotating a tablet).
  let lastIsDesktop = isDesktopStandings();
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const nowDesktop = isDesktopStandings();
      const showing = !panelEl || panelEl.style.display !== 'none';
      if(nowDesktop !== lastIsDesktop){
        lastIsDesktop = nowDesktop;
        if(panelEl && panelEl.style.display !== 'none') render();
      } else if(!nowDesktop && state.view === 'bracket' && showing && bodyEl && bodyEl.clientWidth !== lastBodyWidth){
        // A rotated phone or tablet may now fit the whole chart, or no longer fit it.
        render();
      }
    }, 200);
  });

  return { render, renderBody, reset, selectCategory, updateClear, showPair };
}
