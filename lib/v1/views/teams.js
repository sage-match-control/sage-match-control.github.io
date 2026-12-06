// Team events (named teams meeting in four-match matchups, won on total points): the roster
// cards, the matchup cards, the bracket tables and playoffs, the Live Matches row, and the
// team event's own Match Finder (teams and players). Control Center and a team event's Hub
// share it, so this is one component, createTeams, over the DayModel's `team` data
// (domain/teams.js builds it); the pure builders are exported for the unit tests.
//
// Extension points, for what only Control Center has (site-engine-spec §4.10):
//   options.decorateRow(m)     { className?, attrs?, metaHTML? } added to a match line in the interactive views (the
//                              Match Finder's and the Standings' matchup cards), as ticket.decorate does for a ticket
//                              (views/ticket.js)
//   options.cardBadges(mu)     HTML added to a matchup card's header badges, in every view (Control Center's
//                              lineup check and "Lineup hidden"); a builder takes it as `hooks.cardBadges`
//   options.rowNotes(m)        HTML added to a match line's meta, in every view (Control Center's lineup
//                              warnings), unlike decorateRow; a builder takes it as `hooks.rowNotes`
//   options.expandAllClass     the class of the Teams tab's Expand all / Collapse all button
//   options.podium             true: the Standings open with the event's podium once its Final is played (the Hub); a
//                              builder takes it as `hooks.podium`. Control Center has its Awards tab and does not pass it
//   options.bothMeasures       true: a bracket table shows both point measures, PD and the quotient, where the event's
//                              pointMeasure is "differential" (Control Center; sage-docs/docs/specs/.../
//                              pampanga-interclub-year-end-2026-spec.md §5.4). A builder takes it as `hooks.bothMeasures`.
//                              An event that keeps the quotient shows the quotient alone either way
//
// The Pampanga Inter-Club's Hub (the same spec §6.4, §6.6), each off unless given:
//   options.standingsTabs      true: a day with a second round robin or two divisions (domain/team-stages.js) shows its
//                              Standings as tabs (Round 1 · Round 2 · Playoffs, or a tab per division) with a dropdown
//                              under them; the tab and the choice are remembered under options.storageKey, per day. A
//                              day of neither shape keeps the one view
//   options.storageKey         the prefix of what the tabs remember in the browser (the Hub: "<event key>.standings")
//   options.summaryCard        true: Match Finder shows a team's summary card (views/team-summary.js) under its roster, on
//                              a team search and a player search, and a team search's roster lists its pairs; or a
//                              function of the model saying so (Control Center: the inter-club event's only)
//   options.onTeamSelect(code) a team's row in a bracket table opens that team (the Hub and Control Center open it in Match Finder); a
//                              builder takes it as `hooks.openRows`
//   options.onOpenStandings()  the summary card's links have set the Standings' tab and choice; the page shows Standings
//   options.divisionBar        true (with standingsTabs): on a day of two divisions the page's own Select / Prime row (the
//                              Hub's bar) picks the division, and every view here follows it: the Standings lose their own
//                              division tabs; Match Finder's counts, team list and matchups and the Teams tab's rosters
//                              show that division alone; a search still finds every team and player and moves the
//                              division to theirs; and a team's place names its division ("Select · Bracket A"). The
//                              division is the Standings' tab, so it is remembered with them. A builder takes it as
//                              `hooks.divisionBar`, and the division as `hooks.division`
//   options.divisionChips      true: a Live Matches row on a day of two divisions starts with its division's chip, in the
//                              division's colour (events.json `divisions`). A builder takes it as `hooks.divisionChips`
//   options.onViewChange()     the Standings' tab or choice has changed (with divisionBar, the division may have)
//
// Presentation options (sage-docs/docs/specs/.../team-tournament-template-spec.md §2.2), whose defaults are
// what Control Center shows:
//   options.teamLetters        false: no organiser's team letter (A, B, ...) is drawn anywhere; a public Hub's
//                              reader never sees them. A builder takes it as `hooks.teamLetters` (or its own
//                              `teamLetters` option); a missing value means true
//   options.searchHint         the Match Finder's first-screen hint
//   options.holdOrder          true (the Hub): a bracket table keeps the workbook's row order, with no rank and no tie,
//                              and the team card no rank, until the bracket is settled (domain/bracket-settled.js: the
//                              workbook has filled the next round's slots it feeds). A builder takes it as
//                              `hooks.holdOrder`
//
// A team's mark (events.json display.teamColors, read into model.event.teamColors; views/team-mark.js), its
// colour on a shape of its own, goes before its name wherever a team name is drawn, and a matchup card is tinted
// from one team's colour to the other's. An event with no team colours draws neither.

import { escapeHtml } from './html.js';
import { captureScrollPositions, restoreScrollPositions } from './scroll.js';
import { morph } from './morph.js';
import { teamMarkOf, teamMarkHTML, teamTintStyle } from './team-mark.js';
import {
  sideOf, isGroupTeamCode, pairLabel, teamLevelLabel,
  baseTeamOf, teamNameOf, sideLabel, stageLabel, teamRankBracket, teamRosterOf, teamGameRecords,
} from '../domain/teams.js';
import { fmtQ } from '../domain/standings.js';
import { bracketKeyOf, compareBrackets } from '../domain/brackets.js';
import { teamTableProgress, progressLabel } from '../domain/standings-status.js';
import { ROUND2_STAGE } from '../domain/team-rounds.js';
import { podiumHTML, teamPodiumFor } from './podium.js';
import { rankInterClub, rankPrime, isPrimeDivision, teamBracketRecords, bracketMatchups, measureText, measureLabel, measureName } from '../domain/team-ranking.js';
import { isDeciderCode } from '../domain/deciders.js';
import { standingsStructure, resolveStandingsView, autoStandingsView, autoSignature, bracketAdvance, rankBracket, PLAYOFF_LABEL } from '../domain/team-stages.js';
import { bracketSettled, groupBracketSettled, groupRoundOf } from '../domain/bracket-settled.js';
import { teamSummaryHTML, pairRosterHTML } from './team-summary.js';
import { dayDivisions, divisionPlace, divisionColor, teamDivision, matchupsOfDivision } from '../domain/team-division-view.js';

const CHEV_SVG = '<svg class="chev" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const LINEUP_NOTE = `<p class="lineup-note">Some lineups aren't in yet. Matches appear here once the team captain enters them.</p>`;
const lineupUnset = m => m.t1p1 === 'TBD' || m.t2p1 === 'TBD';

// ---- labels ---------------------------------------------------------------------------------

/** "9:00 AM & 9:25 AM" -> "9:00 & 9:25 AM" when the whole matchup shares a meridiem. */
export function teamTimesLabel(times){
  const parts = times.map(t => /^(.*?)\s*(AM|PM)$/i.exec(t));
  if(!parts.length || parts.some(p => !p)) return times.join(' & ');
  const suffixes = new Set(parts.map(p => p[2].toUpperCase()));
  if(suffixes.size !== 1) return times.join(' & ');
  return parts.map((p, i) => i === parts.length - 1 ? `${p[1]} ${p[2]}` : p[1]).join(' & ');
}

/** Consecutive courts as a range ("Courts 1–2"), otherwise a list. */
export function teamCourtsLabel(courts){
  const nums = courts.map(c => { const m = /(\d+)\s*$/.exec(c); return m ? parseInt(m[1], 10) : null; });
  if(!nums.length) return '';
  if(nums.some(n => n === null)) return courts.join(', ');
  const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
  if(sorted.length === 1) return `Court ${sorted[0]}`;
  const consecutive = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  return consecutive
    ? `Courts ${sorted[0]}–${sorted[sorted.length - 1]}`
    : `Courts ${sorted.join(', ')}`;
}

/**
 * A matchup's stage as a card or Live Matches row names it: a second round robin's "Round 2 · Bracket 1"
 * (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §5.1), else stageLabel's ("Bracket A",
 * "Semifinal").
 */
export function matchupStageText(model, mu){
  if(mu && mu.stage === ROUND2_STAGE) return mu.group !== null && mu.group !== undefined ? `Round 2 · Bracket ${mu.group}` : 'Round 2';
  if(mu && mu.stage === null && isWordBracket(mu.group)) return mu.group;
  return stageLabel(mu.side1, model.team.rowByCode);
}

// A bracket keyed by a word (brackets.js: the Pampanga Inter-Club's "Prime") is named by the word alone, not
// "Bracket Prime" (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §4.3).
const isWordBracket = g => typeof g === 'string' && g.length > 1;
const bracketName = g => isWordBracket(g) ? g : `Bracket ${g}`;

/**
 * A match's pair label: pairLabel's, except a Prime matchup's decider (codes ending _TB, in a matchup whose division
 * is Prime) reads "XD decider" (§3, §4.3), as on the schedule board.
 */
function matchPairLabel(model, m, short){
  if(isDeciderCode(m.t1)){
    const mu = model.team.matchups.find(x => x.matchUp === m.matchUp);
    if(mu && isPrimeDivision(mu.division)) return 'XD decider';
  }
  return pairLabel(m.t1, short, model.event.pairs || undefined);
}

/** A matchup's lowest match number: a matchup of #3, #8, #9 and #17 sorts as 3. */
export function matchupFirstNum(mu){ return Math.min(...mu.matches.map(m => m.num)); }

// ---- rosters ----------------------------------------------------------------------------------

/**
 * A player's name in a Match Finder result: with `link`, a button that runs that player's search (createTeams follows
 * data-finder-player); else plain text.
 */
export function playerNameHTML(name, link = false){
  return link
    ? `<button type="button" class="finder-link" data-finder-player="${escapeHtml(name)}">${escapeHtml(name)}</button>`
    : `<span>${escapeHtml(name)}</span>`;
}

export function rosterListHTML(model, teamCode, highlight, playerLinks = false){
  return `<ul class="roster-list">${teamRosterOf(model.team.rosterByCode, teamCode).map(r => {
    const me = !!highlight && r.player.toLowerCase() === highlight;
    return `
    <li class="${me ? 'me' : ''}">${playerNameHTML(r.player, playerLinks && !me)}
      <span class="roster-tags">${r.level ? `<span class="roster-tag">${escapeHtml(teamLevelLabel(r.level))}</span>` : ''}${r.gender ? `<span class="roster-tag">${escapeHtml(r.gender)}</span>` : ''}</span></li>`;
  }).join('')}</ul>`;
}

/**
 * A team's roster card. Without `toggle` (a Match Finder result) it can carry links that run another search
 * (createTeams follows them): `teamLink`, the team's name opens the team; `playerLinks`, each player's name but the
 * highlighted one opens that player.
 */
export function rosterCardHTML(model, teamCode, { open = false, toggle = true, highlight = null, teamLetters = true, teamLink = false, playerLinks = false } = {}){
  const name = teamNameOf(teamCode, model.team.rowByCode) || `Team ${teamCode}`;
  const swatch = teamMarkHTML(sideMarkOf(model, teamCode));
  const count = (model.team.rosterByCode.get(teamCode) || []).length;
  const meta = `${teamLetters ? `Team ${escapeHtml(teamCode)} · ` : ''}${count} player${count === 1 ? '' : 's'}`;
  if(!toggle){
    const head = teamLink
      ? `<button type="button" class="rt-name finder-link" data-finder-team="${escapeHtml(teamCode)}">${swatch}${escapeHtml(name)}</button>`
      : `<span class="rt-name">${swatch}${escapeHtml(name)}</span>`;
    return `<div class="roster-card"><div class="roster-head">${head}<small>${meta}</small></div>${rosterListHTML(model, teamCode, highlight, playerLinks)}</div>`;
  }
  return `<div class="roster-card">
    <button type="button" class="roster-toggle" data-roster-team="${escapeHtml(teamCode)}" aria-expanded="${open}">
      <span><span class="rt-name">${swatch}${escapeHtml(name)}</span><small>${meta}</small></span>${CHEV_SVG}
    </button>
    ${open ? rosterListHTML(model, teamCode, highlight) : ''}
  </div>`;
}

/**
 * The team codes the Teams tab shows: every rostered team, or with a division, that division's alone (a team with
 * no standings row has no division, so it shows only without one).
 */
export function rosterCodesShown(model, division = null){
  const { rosterByCode } = model.team;
  if(!division) return Array.from(rosterByCode.keys());
  return model.standings
    .filter(st => isGroupTeamCode(st.teamCode) && rosterByCode.has(st.teamCode) && (st.division || '').trim() === division)
    .map(st => st.teamCode);
}

/**
 * The Teams tab's body: every roster card under its bracket, or a note that none are published. With `division`
 * (the Hub's Select / Prime row), that division's teams alone, and Expand all opens just those.
 */
export function rostersHTML(model, openSet, { expandAllClass = '', teamLetters = true, division = null } = {}){
  const { roster, rosterByCode } = model.team;
  if(!roster.length){
    return `<div class="empty-state">Team rosters aren't published yet. They come from the workbook's Teams tab on the next sync.</div>`;
  }
  const groups = new Map();
  const seen = new Set();
  model.standings.filter(st => isGroupTeamCode(st.teamCode) && rosterByCode.has(st.teamCode)).forEach(st => {
    seen.add(st.teamCode);
    if(division && (st.division || '').trim() !== division) return;
    const g = st.bracket || '';
    if(!groups.has(g)) groups.set(g, []);
    groups.get(g).push(st.teamCode);
  });
  const others = division ? [] : Array.from(rosterByCode.keys()).filter(c => !seen.has(c));
  if(others.length) groups.set('__other__', others);
  const keys = Array.from(groups.keys()).sort((a, b) => a === '__other__' ? 1 : b === '__other__' ? -1 : a.localeCompare(b, undefined, { numeric: true }));
  const allOpen = rosterCodesShown(model, division).every(c => openSet.has(c));
  return `<div class="roster-actions"><button type="button" class="${expandAllClass}" data-roster-all="${allOpen ? 'close' : 'open'}">${allOpen ? 'Collapse all' : 'Expand all'}</button></div>` +
    keys.map(g => `<h2 class="section-title">${g === '__other__' ? 'Other teams' : (g ? escapeHtml(bracketName(g)) : 'Teams')}</h2>
      <div class="roster-grid">${groups.get(g).map(code => rosterCardHTML(model, code, { open: openSet.has(code), teamLetters })).join('')}</div>`).join('');
}

// A quotient, points for over points against, as the standings show it; "—" before the side has conceded a point.
const quotientText = (pf, pa) => pa > 0 ? fmtQ(pf / pa) : '—';

// ---- matchups ---------------------------------------------------------------------------------

export function sideChipHTML(model, side, hooks = {}){
  if(hooks.teamLetters === false) return '';
  const base = baseTeamOf(side, model.team.rowByCode);
  return base ? `<span class="chip">${escapeHtml(base)}</span>` : '';
}

// A side's mark (views/team-mark.js), from its group-stage team: a playoff side takes its team's mark once the
// organiser has typed the team into its slot; its logo in the mark when the event gives it one (display.teamLogos).
// null when the event gives that team neither a colour nor a logo.
export function sideMarkOf(model, side){
  return teamMarkOf(model.event && model.event.teamColors, baseTeamOf(side, model.team.rowByCode), model.event && model.event.teamLogos);
}

export function matchupRowHTML(model, m, swap, hooks = {}, interactive = false){
  const a = swap ? { code: m.t2, p1: m.t2p1, p2: m.t2p2, score: m.t2Score }
                 : { code: m.t1, p1: m.t1p1, p2: m.t1p2, score: m.t1Score };
  const b = swap ? { code: m.t1, p1: m.t1p1, p2: m.t1p2, score: m.t1Score }
                 : { code: m.t2, p1: m.t2p1, p2: m.t2p2, score: m.t2Score };
  const live = model.isLive && !!m.liveCourt;
  const played = model.isLive && m.played;
  const players = (s, right) => s.p1 === 'TBD'
    ? `<div class="tm-players unset${right ? ' right' : ''}">Lineup not set</div>`
    : `<div class="tm-players${right ? ' right' : ''}"><span class="p">${escapeHtml(s.p1)}</span><span class="p">${escapeHtml(s.p2)}</span></div>`;
  const score = played
    ? `<span class="tm-rscore">${a.score > b.score ? `<b>${a.score}</b>` : a.score}–${b.score > a.score ? `<b>${b.score}</b>` : b.score}</span>`
    : `<span class="tm-rscore">–</span>`;
  const plabel = matchPairLabel(model, m, true);
  // Match Finder only (interactive): the page may make the line clickable (spec §5.7).
  const extra = interactive && hooks.decorateRow ? hooks.decorateRow(m) : {};
  return `<div class="tm-row${live ? ' live' : ''}${extra.className || ''}"${extra.attrs || ''}>
    <div class="tm-row-meta">
      <span class="tm-num" title="Match ${m.num}">#${m.num}</span>${plabel ? `<span class="tm-plabel">${escapeHtml(plabel)}</span>` : ''}
      ${live ? `<span class="tm-live"><span class="live-dot" aria-hidden="true"></span>Court ${escapeHtml(m.liveCourt)}</span>` : ''}
      ${extra.metaHTML || ''}${hooks.rowNotes ? hooks.rowNotes(m) : ''}
    </div>
    <div class="tm-row-body">${players(a, false)}${score}${players(b, true)}</div>
  </div>`;
}

/**
 * The one matchup component. focusBase: put that base team on the left (display only). compact:
 * headline only, matches behind a toggle. onlyMatch: show just the row for that match number (a
 * player's result). isNext: flag "Next up". interactive: lets the page act on each match line (its
 * decorateRow: Control Center's score entry, in Match Finder and Standings). collapsed: Match Finder's set of
 * matchup keys whose card hides its matches; given, the card carries a "Hide matches" / "Show matches" toggle.
 * `expanded` is the set of matchup keys whose compact card shows its matches.
 */
export function matchupCardHTML(model, mu, { focusBase = null, compact = false, onlyMatch = null, isNext = false, interactive = false, collapsed = null } = {}, expanded = new Set(), hooks = {}){
  const rowByCode = model.team.rowByCode;
  const r = mu.result;
  const swap = focusBase !== null && baseTeamOf(mu.side1, rowByCode) !== focusBase && baseTeamOf(mu.side2, rowByCode) === focusBase;
  const L = swap ? 2 : 1, R = swap ? 1 : 2;
  const sideOfN = n => n === 1 ? mu.side1 : mu.side2;
  const ptsOf = n => n === 1 ? r.pts1 : r.pts2;
  const isLive = model.isLive;
  const started = isLive && r.played > 0;
  const settled = isLive && (r.state === 'final' || r.state === 'tie');
  // In progress from the moment a game is on court, not only once one has a score.
  const inProgress = isLive && (r.state === 'in-progress' || (r.state === 'not-started' && mu.matches.some(m => m.liveCourt)));

  // A matchup none of whose matches is needed (a tiebreaker match whose teams aren't typed in yet,
  // domain/tiebreakers.js) is greyed and says so.
  const unneeded = !!model.unneededGames && mu.matches.length > 0 && mu.matches.every(m => model.unneededGames.has(m));
  const pill = unneeded ? '<span class="tm-pill unneeded">Not needed</span>'
    : !isLive ? ''
    : inProgress ? '<span class="tm-pill progress">In progress</span>'
    : r.state === 'final' ? '<span class="tm-pill final">Final</span>'
    : r.state === 'tie' ? '<span class="tm-pill tie">Tie</span>' : '';
  const nextPill = isLive && isNext ? '<span class="next-pill">Next up</span>' : '';

  const when = [
    `<span class="tm-stage">${escapeHtml(matchupStageText(model, mu))}</span>`,
    escapeHtml(teamTimesLabel(mu.times)),
    escapeHtml(teamCourtsLabel(mu.courts))
  ].filter(s => s && s.trim()).join(' &middot; ');

  const sideHTML = (n, right) => {
    const side = sideOfN(n);
    const won = settled && r.winner === n, lost = settled && r.winner !== null && r.winner !== n;
    const base = baseTeamOf(side, rowByCode);
    const name = teamNameOf(side, rowByCode);
    return `<div class="tm-side${right ? ' right' : ''}${won ? ' win' : ''}${lost ? ' lose' : ''}">
      <div class="tm-name${name ? '' : ' tbd'}">${teamMarkHTML(sideMarkOf(model, side))}${escapeHtml(sideLabel(side, rowByCode, model.event && model.event.seedLabels))}${sideChipHTML(model, side, hooks)}${focusBase && base === focusBase ? '<span class="you-badge">You</span>' : ''}</div>
      ${statsHTML(n)}
      ${won ? '<span class="tm-tag">Winner</span>' : ''}
    </div>`;
  };
  // teamScoring "games": each side's points for, points against and quotient in this matchup, once a game is in.
  // An event whose pointMeasure is "differential" shows PD there instead (the Pampanga Inter-Club, §5.4), and PD then Q
  // where both measures show (Control Center, hooks.bothMeasures).
  const statsHTML = n => {
    if(!(started && model.team.scoring === 'games')) return '';
    const pf = ptsOf(n), pa = ptsOf(n === 1 ? 2 : 1);
    const q = `Q&nbsp;${quotientText(pf, pa)}`;
    const pd = `PD&nbsp;${measureText({ pf, pa }, 'differential')}`;
    const measures = model.event && model.event.pointMeasure === 'differential' ? (hooks.bothMeasures ? `${pd} · ${q}` : pd) : q;
    return `<div class="tm-stats">PF&nbsp;${pf} · PA&nbsp;${pa} · ${measures}</div>`;
  };

  const gamesOf = n => n === 1 ? r.pairs1 : r.pairs2;
  // teamScoring "games": the headline is matches won, points underneath; "points": the other way round.
  const middle = !started
    ? `<div class="tm-mid"><div class="tm-vs">VS</div></div>`
    : model.team.scoring === 'games'
      ? `<div class="tm-mid"><div class="tm-score">${gamesOf(L)} – ${gamesOf(R)}</div><div class="tm-pairs">points ${ptsOf(L)}–${ptsOf(R)}</div></div>`
      : `<div class="tm-mid"><div class="tm-score">${ptsOf(L)} – ${ptsOf(R)}</div><div class="tm-pairs">pairs ${gamesOf(L)}–${gamesOf(R)}</div></div>`;

  const isExpanded = compact ? expanded.has(mu.matchUp) : !(collapsed && collapsed.has(mu.matchUp));
  // A tiebreaker game the matchup's other games made unnecessary is not listed (model.unneededGames).
  const listed = model.unneededGames ? mu.matches.filter(m => !model.unneededGames.has(m)) : mu.matches;
  const rowMatches = onlyMatch === null ? listed : listed.filter(m => m.num === onlyMatch);
  const rows = isExpanded
    ? `<div class="tm-rows">${rowMatches.map(m => matchupRowHTML(model, m, swap !== (sideOf(m.t1) !== mu.side1), hooks, interactive)).join('')}</div>`
    : '';
  const toggleText = isExpanded ? 'Hide matches' : 'Show matches';
  const toggle = compact
    ? `<button type="button" class="tm-toggle" data-tm-toggle="${escapeHtml(mu.matchUp)}" aria-expanded="${isExpanded}">${toggleText}</button>`
    : collapsed
      ? `<button type="button" class="tm-toggle" data-tm-collapse="${escapeHtml(mu.matchUp)}" aria-expanded="${isExpanded}">${toggleText}</button>`
      : '';
  const tint = teamTintStyle(sideMarkOf(model, sideOfN(L)), sideMarkOf(model, sideOfN(R)));
  const stateClass = unneeded ? ' is-unneeded' : !isLive ? '' : inProgress ? ' is-progress' : settled ? ' is-final' : '';

  return `<div class="tm-card${stateClass}${nextPill ? ' next' : ''}">
    <div class="tm-head">
      <div class="tm-when">${when}</div>
      <div class="tm-badges">${hooks.cardBadges ? hooks.cardBadges(mu) : ''}${nextPill}${pill}</div>
    </div>
    <div class="tm-headline${tint ? ' team-tint' : ''}"${tint ? ` style="${tint}"` : ''}>${sideHTML(L, false)}${middle}${sideHTML(R, true)}</div>
    ${rows}${toggle}
  </div>`;
}

// ---- standings --------------------------------------------------------------------------------

// A bracket table's team cell: the mark, the name (two lines at most, with … past them, the full name on hover) and
// the chip, in a box two lines tall, so every row is the same height whatever the name's length. `flags` are the row's
// statuses ({ kind: 'adv' | 'tied', text }): the row shows them as a bar down its left edge (rowClassOf), the table's
// key under it says what each bar means (rowKeyHTML), and the cell carries their words for screen readers.
function teamCellHTML(model, s, chip, flags = []){
  const name = s.teamName || s.teamCode;
  const flagText = flags.length ? `<span class="gt-flag">${escapeHtml(flags.map(f => f.text).join(', '))}</span>` : '';
  return `<td class="tm"><span class="gt-team">${teamMarkHTML(sideMarkOf(model, s.teamCode))}<span class="gt-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>${chip ? `<span class="chip">${escapeHtml(chip)}</span>` : ''}</span>${flagText}</td>`;
}

/** The classes a bracket table row's flags give it, each with a leading space; '' for none. */
const rowClassOf = flags => flags.map(f => ` gt-row--${f.kind}`).join('');

/** A row's opening tag with its flags' classes. */
const flaggedRow = flags => `<tr${flags.length ? ` class="${rowClassOf(flags).trim()}"` : ''}>`;

/** A bracket table's key to its rows' bars, under it: each flag its rows carry, once, Advances first; '' when none. */
function rowKeyHTML(flagLists){
  const seen = new Map();
  flagLists.flat().forEach(f => seen.set(`${f.kind}|${f.text}`, f));
  if(!seen.size) return '';
  const items = [...seen.values()].sort((a, b) => (a.kind === 'adv' ? 0 : 1) - (b.kind === 'adv' ? 0 : 1));
  return `<p class="gt-legend">${items.map(f => `<span class="gt-legend-item gt-legend-item--${f.kind}">${escapeHtml(f.text)}</span>`).join('')}</p>`;
}

const ADVANCES = { kind: 'adv', text: 'Advances' };

/** A bracket table's status pill ("In progress · 3/6", "Final"), once the day is live; none for a bracket with no matchups. */
function bracketPillHTML(model, group){
  const label = model.isLive ? progressLabel(teamTableProgress(model.team.matchups, group)) : null;
  return label ? `<span class="rr-status rr-status--${label.kind}">${escapeHtml(label.text)}</span>` : '';
}

// The point-measure columns of a bracket table (events.json pointMeasure): the quotient alone, as every past event
// shows it; PD alone on a public page of an event with "differential"; PD and the quotient in Control Center then.
// Each entry: [heading, the cell for a row or record with pf and pa].
function measureColumns(model, hooks, quotientCell){
  const pd = !!model.event && model.event.pointMeasure === 'differential';
  const pdCol = ['PD', rec => measureText(rec, 'differential')];
  const qCol = ['Quotient', quotientCell];
  return !pd ? [qCol] : hooks.bothMeasures ? [pdCol, qCol] : [pdCol];
}

// hooks.holdOrder (the Hub): whether a bracket ranks yet. Until it is settled (domain/bracket-settled.js: the workbook
// has filled the next round's slots it feeds, or with none its matchups are all played) its rows keep the workbook's
// order, with no rank and no tie. Control Center does not hold: every bracket ranks live.
function ranksNow(model, group, rows, hooks){
  if(!hooks.holdOrder) return true;
  const key = bracketKeyOf(group);
  return groupBracketSettled(model, key, rows, bracketMatchups(model.team.matchups, key));
}

export function groupTableHTML(model, group, rows, hooks = {}){
  if(model.event && model.event.teamRanking === 'inter-club') return groupTableInterClubHTML(model, group, rows, hooks);
  if(model.team.scoring === 'games') return groupTableByGamesHTML(model, group, rows, hooks);
  // Rank numbers appear once any team in the bracket has a result (and, held, once the bracket is settled).
  const anyQuotient = rows.some(s => s.quotient !== null) && ranksNow(model, group, rows, hooks);
  const ranked = anyQuotient ? teamRankBracket(rows, model.matches, 'points', { measure: model.event && model.event.pointMeasure }) : rows;
  const showRank = anyQuotient && hooks.rankNumbers !== false;
  const cols = measureColumns(model, hooks, s => s.quotient === null ? '—' : fmtQ(s.quotient));
  const label = group === '' ? 'No bracket' : `Bracket ${group}`;
  const flagsOf = ranked.map(s => model.team.advancing.has(s.teamCode) ? [ADVANCES] : []);
  return `<div class="group-card">
    <h3 class="group-title">${escapeHtml(label)}${bracketPillHTML(model, group)}</h3>
    <div class="gt-wrap" data-group-key="${escapeHtml(group)}">
      <table class="gt">
        <thead><tr><th class="rk">${showRank ? '#' : ''}</th><th>Team</th><th class="num">PF</th><th class="num">PA</th>${cols.map(([h]) => `<th class="num">${h}</th>`).join('')}</tr></thead>
        <tbody>${ranked.map((s, i) => `${flaggedRow(flagsOf[i])}
          <td class="rk">${showRank ? i + 1 : ''}</td>
          ${teamCellHTML(model, s, hooks.teamLetters === false ? null : s.teamCode, flagsOf[i])}
          <td class="num">${s.pf}</td>
          <td class="num">${s.pa}</td>
          ${cols.map(([, cell]) => `<td class="q">${cell(s)}</td>`).join('')}
        </tr>`).join('')}</tbody>
      </table>
    </div>${rowKeyHTML(flagsOf)}
  </div>`;
}

// teamScoring "games": W, L, points for, points against and the quotient (PF ÷ PA) from the played group matches;
// rank numbers once any of the bracket's teams has played. The ranking itself stays games won first.
function groupTableByGamesHTML(model, group, rows, hooks){
  const recs = teamGameRecords(model.matches);
  const recOf = code => recs.get(code) || { won: 0, lost: 0, pf: 0, pa: 0 };
  const anyPlayed = rows.some(s => { const r = recOf(s.teamCode); return r.pf + r.pa > 0; }) && ranksNow(model, group, rows, hooks);
  const ranked = anyPlayed ? teamRankBracket(rows, model.matches, 'games', { headToHeadQuotient: model.event.headToHeadQuotient, measure: model.event.pointMeasure }) : rows;
  const showRank = anyPlayed && hooks.rankNumbers !== false;
  const cols = measureColumns(model, hooks, r => r.pf + r.pa > 0 ? quotientText(r.pf, r.pa) : '—');
  // A tie the tiebreakers can't settle, once the round robin is over (the ranking's `ties`): the teams share
  // the higher rank and read "Tied", and the organiser settles it with a playoff and the workbook's playoff slots.
  const tieOf = new Map();
  (ranked.ties || []).forEach(t => t.codes.forEach(c => tieOf.set(c, t)));
  const rankOf = i => { const t = tieOf.get(ranked[i].teamCode); return t ? ranked.findIndex(s => t.codes.includes(s.teamCode)) + 1 : i + 1; };
  const tieFlag = t => ({ kind: 'tied', text: `Tied · ${t.playoff === 'game' ? 'a playoff game decides it' : 'a playoff decides it'}` });
  const flagsOf = ranked.map(s => [
    ...(model.team.advancing.has(s.teamCode) ? [ADVANCES] : []),
    ...(tieOf.has(s.teamCode) ? [tieFlag(tieOf.get(s.teamCode))] : []),
  ]);
  const label = group === '' ? 'No bracket' : `Bracket ${group}`;
  return `<div class="group-card">
    <h3 class="group-title">${escapeHtml(label)}${bracketPillHTML(model, group)}</h3>
    <div class="gt-wrap" data-group-key="${escapeHtml(group)}">
      <table class="gt">
        <thead><tr><th class="rk">${showRank ? '#' : ''}</th><th>Team</th><th class="num">W</th><th class="num">L</th><th class="num">PF</th><th class="num">PA</th>${cols.map(([h]) => `<th class="num">${h}</th>`).join('')}</tr></thead>
        <tbody>${ranked.map((s, i) => { const r = recOf(s.teamCode); return `${flaggedRow(flagsOf[i])}
          <td class="rk">${showRank ? rankOf(i) : ''}</td>
          ${teamCellHTML(model, s, hooks.teamLetters === false ? null : s.teamCode, flagsOf[i])}
          <td class="num">${r.won}</td>
          <td class="num">${r.lost}</td>
          <td class="num">${r.pf}</td>
          <td class="num">${r.pa}</td>
          ${cols.map(([, cell]) => `<td class="q">${cell(r)}</td>`).join('')}
        </tr>`; }).join('')}</tbody>
      </table>
    </div>${rowKeyHTML(flagsOf)}
  </div>`;
}

// The Pampanga Inter-Club's bracket table (events.json teamRanking "inter-club"; sage-docs/docs/specs/.../
// pampanga-interclub-year-end-2026-spec.md §2, §6.4): # · Team · MU (matchups won–lost) · M (matches won–lost) · PF ·
// PA · the event's measure (PD), and in Control Center both measures. Counted from the bracket's matchups
// (team-ranking.js) and ranked by rankInterClub; rank numbers once any of its matches is in. A group still level on
// every rule once the bracket is played shares the higher rank and reads Tied: the organiser's tiebreaker match
// settles it, and the team typed into the next slot shows who went through.
// A bracket whose teams are Prime's (STANDINGSCSV's division) is ranked by Prime's rules and shows its match points
// (Pts) in place of matches won–lost, its PF, PA and PD counting MD and WD only (§3).
function groupTableInterClubHTML(model, group, rows, hooks){
  const key = bracketKeyOf(group);
  const matchups = bracketMatchups(model.team.matchups, key);
  const label = group === '' ? 'No bracket' : bracketName(key ?? group);
  const settled = ranksNow(model, group, rows, hooks);
  // The next-round slots it feeds: a team typed into one takes that slot's place, whatever the rules say.
  const round = groupRoundOf(model, rows);
  const advance = round ? bracketAdvance(model, round, key, rows.length ? ((rows[0].division || '').trim() || null) : null) : null;
  if(rows.length && rows.every(s => isPrimeDivision(s.division))) return interClubTableHTML(model, label, group, rows, matchups, rankPrime, hooks, { prime: true, settled, advance });
  return interClubTableHTML(model, label, group, rows, matchups, rankInterClub, hooks, { settled, advance });
}

// A second round robin's bracket (team-rounds.js's round2Brackets): its seats, named by the team typed in or the
// slot's placeholder ("Winner of B · TBD"), chipped with the typed team's code, ranked as Round 1 is; the team now
// in the semifinal slot it feeds reads Advances.
function round2TableHTML(model, b, hooks){
  const seedLabels = model.event && model.event.seedLabels;
  const rows = b.rows.map(r => ({ ...r, teamName: r.teamName || sideLabel(r.teamCode, model.team.rowByCode, seedLabels) }));
  return interClubTableHTML(model, `Bracket ${b.bracket}`, `R2-${b.bracket}`, rows, b.matchups, rankInterClub, hooks, {
    chipOf: s => s.team,
    advances: s => !!b.next.team && s.team === b.next.team,
    teamOf: s => s.team,
    settled: !hooks.holdOrder || bracketSettled(model, { round: 'round2', bracket: b.bracket, matchups: b.matchups }),
    advance: bracketAdvance(model, 'round2', b.bracket),
  });
}

// A Select bracket ranks by matches won (domain/team-ranking.js's rankSelect_), so its tables and its team card
// leave out the matchups won–lost record. The division's name is domain/team-ranking.js's SELECT_DIVISION.
const isSelectDivision = division => (division || '').trim() === 'Select';
const allSelect = rows => rows.length > 0 && rows.every(s => isSelectDivision(s.division));

// The measures an inter-club table shows: the event's, and in Control Center the quotient beside a differential.
const tableMeasures = (model, hooks) => {
  const measure = model.event.pointMeasure;
  return measure === 'differential' && hooks.bothMeasures ? ['differential', 'quotient'] : [measure];
};

// One inter-club table: `rank(rows, matchups, { measure })` orders it, from the records of `matchups`. `chipOf(row)` is
// the code its chip shows (none when null), `advances(row)` whether it reads Advances; by default the row's own
// code and the day's advancing teams. `settled` false (a held bracket, ranksNow) keeps the rows in the workbook's
// order, with no rank and no tie. Its status pill counts its own matchups. With hooks.openRows a row whose team is
// known (`teamOf(row)`, a Round 2 seat's typed team) opens it, and hooks.markTeam's row is marked. `advance`
// (bracketAdvance's) puts a team typed into a next-round slot in that slot's place (team-stages.js's rankBracket).
function interClubTableHTML(model, label, groupKey, rows, matchups, rank, hooks, {
  chipOf = s => s.teamCode, advances = s => model.team.advancing.has(s.teamCode), prime = false, teamOf = s => s.teamCode,
  settled = true, advance = null,
} = {}){
  const rowOpen = (s, flags) => {
    const team = teamOf(s);
    const mark = (hooks.markTeam && team === hooks.markTeam ? ' ts-marked' : '') + rowClassOf(flags);
    return hooks.openRows && team && model.team.rowByCode.has(team)
      ? `<tr class="rr-open${mark}" data-team="${escapeHtml(team)}" tabindex="0">` : `<tr${mark ? ` class="${mark.trim()}"` : ''}>`;
  };
  const recs = teamBracketRecords(matchups, { deciderPoints: !prime });
  const EMPTY = { muWon: 0, muLost: 0, won: 0, lost: 0, pf: 0, pa: 0, matchPoints: 0 };
  const recOf = code => recs.get(code) || EMPTY;
  const anyPlayed = rows.some(s => { const r = recOf(s.teamCode); return r.won + r.lost > 0 || r.pf + r.pa > 0; });
  // Not settled (hooks.holdOrder, ranksNow): the workbook's order, no rank and no tie.
  // `rank` is the rule (rankPrime when `prime`, else rankInterClub); rankBracket ranks by the same and follows the
  // teams typed into `advance`'s slots.
  const ranked = anyPlayed && settled ? rankBracket(model, rows, matchups, prime, advance, teamOf).ranked : rows;
  const showRank = anyPlayed && settled && hooks.rankNumbers !== false;
  const showMu = prime || !allSelect(rows);
  const tieOf = new Map();
  (ranked.ties || []).forEach(t => t.codes.forEach(c => tieOf.set(c, t)));
  const rankOf = i => { const t = tieOf.get(ranked[i].teamCode); return t ? ranked.findIndex(s => t.codes.includes(s.teamCode)) + 1 : i + 1; };
  const measures = tableMeasures(model, hooks);
  // Both measures (Control Center): the quotient has its own column, and is also in small type under PD, which a
  // phone shows in its place so the table fits 390px: the last column reads "PD · Q" (§6.5; css/teams.css).
  const stacked = measures.length === 2;
  const sub = text => `<span class="gt-q-sub">${text}</span>`;
  const head = (m, k) => `<th class="num${stacked && k === 1 ? ' gt-q-col' : ''}" title="${escapeHtml(measureName(m).replace(/^./, c => c.toUpperCase()))}">${measureLabel(m)}${stacked && k === 0 ? sub(` · ${measureLabel(measures[1])}`) : ''}</th>`;
  const wl = (w, l) => `${w}–${l}`;
  const status = model.isLive && matchups.length
    ? progressLabel({ played: matchups.filter(mu => mu.result.state === 'final' || mu.result.state === 'tie').length, total: matchups.length })
    : null;
  const pill = status ? `<span class="rr-status rr-status--${status.kind}">${escapeHtml(status.text)}</span>` : '';
  const flagsOf = ranked.map(s => [
    ...(advances(s) ? [ADVANCES] : []),
    ...(tieOf.has(s.teamCode) ? [{ kind: 'tied', text: "Tied · the organiser's tiebreaker match decides it" }] : []),
  ]);
  return `<div class="group-card">
    <h3 class="group-title">${escapeHtml(label)}${pill}</h3>
    <div class="gt-wrap" data-group-key="${escapeHtml(groupKey)}">
      <table class="gt">
        <thead><tr><th class="rk">${showRank ? '#' : ''}</th><th>Team</th>${showMu ? '<th class="num" title="Matchups won–lost">MU</th>' : ''}${prime ? '<th class="num" title="Match points: 3 for a 2–0 win, 2 for 2–1, 1 for 1–2">Pts</th>' : '<th class="num" title="Matches won–lost">M</th>'}<th class="num">PF</th><th class="num">PA</th>${measures.map(head).join('')}</tr></thead>
        <tbody>${ranked.map((s, i) => { const r = recOf(s.teamCode); return `${rowOpen(s, flagsOf[i])}
          <td class="rk">${showRank ? rankOf(i) : ''}</td>
          ${teamCellHTML(model, s, hooks.teamLetters === false ? null : chipOf(s), flagsOf[i])}
          ${showMu ? `<td class="num">${wl(r.muWon, r.muLost)}</td>` : ''}
          <td class="num">${prime ? r.matchPoints : wl(r.won, r.lost)}</td>
          <td class="num">${r.pf}</td>
          <td class="num">${r.pa}</td>
          ${measures.map((m, k) => `<td class="q${stacked && k === 1 ? ' gt-q-col' : ''}">${measureText(r, m)}${stacked && k === 0 ? sub(measureText(r, measures[1])) : ''}${hooks.openRows && k === measures.length - 1 && teamOf(s) && model.team.rowByCode.has(teamOf(s)) ? '<span class="rr-open-mark" aria-hidden="true">›</span>' : ''}</td>`).join('')}
        </tr>`; }).join('')}</tbody>
      </table>
    </div>${rowKeyHTML(flagsOf)}
  </div>`;
}

/**
 * An inter-club event's one-line key for its tables' short labels, above the tables, or ''. It names the columns of
 * the tables shown, `rows` (the day's standings when not given): Prime's alone have Pts in place of M (groupTableHTML),
 * so a view of Prime's bracket names Pts and no M, one of Select's no Pts, and one of both the two. Select's have no MU.
 */
function interClubKeyHTML(model, hooks, rows = model.standings){
  if(!model.event || model.event.teamRanking !== 'inter-club') return '';
  const pd = measureLabel(model.event.pointMeasure);
  const measures = tableMeasures(model, hooks).map(m => `${measureLabel(m)} ${measureName(m)}`).join(' · ');
  const primeCount = rows.filter(s => isPrimeDivision(s.division)).length;
  if(primeCount && primeCount === rows.length){
    return `<p class="gt-key">MU matchups won–lost · Pts match points (3, 2, 1, 0) · ${measures} · PF, PA and ${pd} count MD and WD only</p>`;
  }
  const prime = primeCount ? ` · Pts Prime's match points (3, 2, 1, 0), its PF, PA and ${pd} counting MD and WD only` : '';
  const selectCount = rows.filter(s => isSelectDivision(s.division)).length;
  const mu = !selectCount ? 'MU matchups won–lost · ' : selectCount === rows.length ? ''
    : selectCount + primeCount === rows.length ? "MU Prime's matchups won–lost · " : "MU matchups won–lost, not Select's · ";
  return `<p class="gt-key">${mu}M matches won–lost · ${measures}${prime}</p>`;
}

/** The team standings: bracket tables, the playoff rounds, and each bracket's matchups behind a toggle. */
export function teamStandingsHTML(model, { expanded = new Set(), openGroups = new Set() } = {}, hooks = {}){
  const matchups = model.team.matchups;
  const groups = new Map();
  model.standings.filter(s => isGroupTeamCode(s.teamCode)).forEach(s => {
    if(!groups.has(s.bracket)) groups.set(s.bracket, []);
    groups.get(s.bracket).push(s);
  });
  const groupKeys = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  // A second round robin (team-rounds.js) keeps its own section after Round 1's.
  const round2 = model.team.round2 || [];
  let html = `<h2 class="section-title">${round2.length ? 'Round 1' : 'Brackets'}</h2>${interClubKeyHTML(model, hooks)}<div class="group-grid">${groupKeys.map(g => groupTableHTML(model, g, groups.get(g), hooks)).join('')}</div>`;
  if(round2.length) html += `<h2 class="section-title">Round 2</h2><div class="group-grid">${round2.map(b => round2TableHTML(model, b, hooks)).join('')}</div>`;

  html += `<h2 class="section-title">Playoffs</h2>`;
  const stageHTML = (stage, title) => {
    const list = matchups.filter(mu => mu.stage === stage);
    if(!list.length) return '';
    return `<div class="playoff-stage"><div class="section-caption">${title}</div><div class="playoff-cards">${list.map(mu => matchupCardHTML(model, mu, { interactive: true }, expanded, hooks)).join('')}</div></div>`;
  };
  html += stageHTML('QF', 'Quarterfinals') + stageHTML('SF', 'Semifinals') + stageHTML('Br', 'Bronze') + stageHTML('Fi', 'Final');

  const groupNumbers = Array.from(new Set(matchups.filter(mu => mu.stage === null && mu.group !== null).map(mu => mu.group)))
    .sort(compareBrackets);
  if(groupNumbers.length){
    html += `<h2 class="section-title">Bracket matchups</h2>`;
    groupNumbers.forEach(g => {
      const list = matchups.filter(mu => mu.stage === null && mu.group === g);
      const open = openGroups.has(g);
      html += `<section class="group-section">
        <button type="button" class="group-toggle" data-tm-group="${g}" aria-expanded="${open}">
          <span>${escapeHtml(bracketName(g))}<small>${list.length} matchups</small></span>
          ${CHEV_SVG}
        </button>
        ${open ? `<div class="group-body">${list.map(mu => matchupCardHTML(model, mu, { compact: true, interactive: true }, expanded, hooks)).join('')}</div>` : ''}
      </section>`;
    });
  }
  round2.forEach((b, i) => {
    const key = `R2-${b.bracket}`;
    const open = openGroups.has(key);
    if(!groupNumbers.length && i === 0) html += `<h2 class="section-title">Bracket matchups</h2>`;
    html += `<section class="group-section">
        <button type="button" class="group-toggle" data-tm-group="${key}" aria-expanded="${open}">
          <span>Round 2 · Bracket ${b.bracket}<small>${b.matchups.length} matchups</small></span>
          ${CHEV_SVG}
        </button>
        ${open ? `<div class="group-body">${b.matchups.map(mu => matchupCardHTML(model, mu, { compact: true, interactive: true }, expanded, hooks)).join('')}</div>` : ''}
      </section>`;
  });
  // One container for the whole view; with a single bracket (the Millennium Invitational) it keeps a readable
  // width instead of stretching the table and the playoff cards across the page (.team-standings.one-bracket).
  const podium = hooks.podium ? podiumHTML(teamPodiumFor(model)) : '';
  return `<div class="team-standings${groupKeys.length === 1 ? ' one-bracket' : ''}">${podium}${html}</div>`;
}

// ---- Standings in tabs (the Pampanga Inter-Club's Hub) ----------------------------------------------------------

/** A list of matchups as playoff cards under a caption, '' when empty. */
function playoffStageHTML(model, list, title, expanded, hooks){
  if(!list.length) return '';
  return `<div class="playoff-stage"><div class="section-caption">${escapeHtml(title)}</div><div class="playoff-cards">${list.map(mu => matchupCardHTML(model, mu, { interactive: true }, expanded, hooks)).join('')}</div></div>`;
}

/** Where a bracket's teams go (domain/team-stages.js's bracketAdvance), with the team now in each slot. */
function advanceHTML(model, adv){
  if(!adv) return '';
  const rowByCode = model.team.rowByCode;
  const slot = s => `<li><span class="ts-slot">${escapeHtml(s.label)}</span>${s.team
    ? `<b>${escapeHtml(teamNameOf(s.side, rowByCode) || s.team)}</b>`
    : '<i>not decided yet</i>'}</li>`;
  return `<div class="ts-advance"><div class="ts-advance-title">${escapeHtml(adv.text)}</div><ul>${adv.slots.map(slot).join('')}</ul></div>`;
}

/** One bracket alone: its table, where its winner goes and its matchups. `keyRows` are the rows the key names. */
function singleBracketHTML(model, tableHTML, adv, matchups, expanded, hooks, keyRows = model.standings){
  const cards = matchups.length
    ? `<div class="section-caption">Matchups</div>${matchups.map(mu => matchupCardHTML(model, mu, { compact: true, interactive: true }, expanded, hooks)).join('')}`
    : '';
  return `${interClubKeyHTML(model, hooks, keyRows)}<div class="group-grid ts-one">${tableHTML}</div>${advanceHTML(model, adv)}${cards}`;
}

/**
 * The Standings as tabs and a dropdown (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.4, §6.6),
 * for a day standingsStructure gives a shape: the tabs, the dropdown of the open tab (none on a day of rounds'
 * Playoffs), then what the two pick. `view` is { tab, choice }. hooks.markTeam marks that team's rows.
 * @returns {string} '' for a day of neither shape
 */
export function teamStandingsTabsHTML(model, view, { expanded = new Set(), openGroups = new Set() } = {}, hooks = {}){
  const structure = standingsStructure(model);
  if(!structure || !view) return '';
  const tab = structure.tabs.find(t => t.key === view.tab) || structure.tabs[0];
  const choice = tab.choices.length ? (tab.choices.find(c => c.key === view.choice) || tab.choices[0]).key : null;

  // With the page's own division row (hooks.divisionBar), a day of divisions draws no tabs here: the row picks the tab.
  const tabs = hooks.divisionBar && structure.kind === 'divisions' ? '' : `<div class="ts-tabs" role="tablist">${structure.tabs.map(t =>
    `<button type="button" role="tab" class="ts-tab${t.key === tab.key ? ' active' : ''}" aria-selected="${t.key === tab.key}" data-standings-tab="${escapeHtml(t.key)}">${escapeHtml(t.label)}</button>`).join('')}</div>`;
  const select = tab.choices.length
    ? `<label class="ts-choice"><span>${escapeHtml(structure.label)}</span><select data-standings-select>${tab.choices.map(c =>
      `<option value="${escapeHtml(c.key)}"${c.key === choice ? ' selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}</select></label>`
    : '';

  const matchups = model.team.matchups;
  const groupRows = key => model.standings.filter(s => isGroupTeamCode(s.teamCode) && bracketKeyOf(s.bracket) === key);
  const keyOf = c => /^\d+$/.test(c) ? parseInt(c, 10) : c;
  const podiumOf = list => {
    if(!hooks.podium) return '';
    return podiumHTML(teamPodiumFor({ ...model, team: { ...model.team, matchups: list } }));
  };
  const playoffsHTML = list => {
    const of = st => list.filter(mu => mu.stage === st);
    return podiumOf(list)
      + playoffStageHTML(model, of('QF'), 'Quarterfinals', expanded, hooks)
      + playoffStageHTML(model, of('SF'), 'Semifinals', expanded, hooks)
      + playoffStageHTML(model, of('Fi'), PLAYOFF_LABEL.Fi, expanded, hooks)
      + playoffStageHTML(model, of('Br'), PLAYOFF_LABEL.Br, expanded, hooks)
      || '<div class="empty-state">No playoff matchups yet.</div>';
  };
  const groupsAll = (keys, keyRows) => `${interClubKeyHTML(model, hooks, keyRows)}<div class="group-grid">${keys.map(k => groupTableHTML(model, String(k), groupRows(k), hooks)).join('')}</div>`;

  let body;
  if(structure.kind === 'rounds'){
    const round2 = model.team.round2 || [];
    if(tab.key === 'round1'){
      const keys = tab.choices.filter(c => c.key !== 'all').map(c => keyOf(c.key));
      body = choice === 'all' ? groupsAll(keys)
        : singleBracketHTML(model, groupTableHTML(model, choice, groupRows(keyOf(choice)), hooks), bracketAdvance(model, 'round1', choice),
          bracketMatchups(matchups, keyOf(choice)), expanded, hooks);
    } else if(tab.key === 'round2'){
      if(choice === 'all') body = `${interClubKeyHTML(model, hooks)}<div class="group-grid">${round2.map(b => round2TableHTML(model, b, hooks)).join('')}</div>`;
      else {
        const b = round2.find(x => String(x.bracket) === choice);
        body = b ? singleBracketHTML(model, round2TableHTML(model, b, hooks), bracketAdvance(model, 'round2', b.bracket), b.matchups, expanded, hooks) : '';
      }
    } else {
      body = playoffsHTML(matchups.filter(mu => ['SF', 'Br', 'Fi', 'QF'].includes(mu.stage)));
    }
  } else {
    const division = tab.key;
    const keys = tab.choices.filter(c => !['all', 'playoffs', 'eliminations'].includes(c.key)).map(c => keyOf(c.key));
    const own = model.standings.filter(s => isGroupTeamCode(s.teamCode) && (s.division || '').trim() === division);
    if(choice === 'playoffs') body = playoffsHTML(matchups.filter(mu => ['QF', 'SF', 'Br', 'Fi'].includes(mu.stage) && mu.division === division));
    else if(choice === 'eliminations'){
      const key = bracketKeyOf(own.length ? own[0].bracket : '');
      body = singleBracketHTML(model, groupTableHTML(model, own.length ? own[0].bracket : '', groupRows(key), hooks),
        bracketAdvance(model, 'eliminations', key, division), bracketMatchups(matchups, key), expanded, hooks, own);
    } else if(choice === 'all') body = groupsAll(keys, own);
    else body = singleBracketHTML(model, groupTableHTML(model, choice, groupRows(keyOf(choice)), hooks),
      bracketAdvance(model, 'groups', choice, division), bracketMatchups(matchups, keyOf(choice)), expanded, hooks, own);
  }
  return `<div class="team-standings ts-tabbed"><div class="ts-bar">${tabs}${select}</div>${body}</div>`;
}

// ---- Live Matches -------------------------------------------------------------------------------

/**
 * A court's two table lines for a team event's match (spec §5.9). Besides the builders' hooks it takes, as
 * views/live-matches.js's standard row does, hooks.markPlayer(name, m) → a class for one player's name, and
 * hooks.matchNote(m) → html after the row's stage and pair (Control Center's attendance marks).
 */
export function liveRowHTML(model, court, m, hooks = {}){
  const rowByCode = model.team.rowByCode;
  const side1 = sideOf(m.t1), side2 = sideOf(m.t2);
  const t1TBD = m.t1p1 === 'TBD';
  const t2TBD = m.t2p1 === 'TBD';
  const mu = model.team.matchups.find(x => x.matchUp === m.matchUp);
  // On a day of divisions (hooks.divisionChips, the Hub), the row starts with its division's chip, since Live Matches
  // shows both divisions on neighbouring courts; a stage that only repeats the division ("Prime") is then left out.
  const chipDivision = hooks.divisionChips && mu && mu.division && dayDivisions(model).includes(mu.division) ? mu.division : null;
  const stageText = mu ? matchupStageText(model, mu) : stageLabel(side1, rowByCode);
  const detailText = [chipDivision && stageText === chipDivision ? '' : stageText, matchPairLabel(model, m, false)].filter(Boolean).join(' · ');
  const chipColor = chipDivision ? divisionColor(model, chipDivision) : null;
  const chipHTML = chipDivision
    ? `<span class="live-div"${chipColor ? ` style="--div-color:${escapeHtml(chipColor)}"` : ''}>${escapeHtml(chipDivision)}</span>`
    : '';
  const scoreHTML = m.played
    ? `${escapeHtml(String(m.t1Score))}&ndash;${escapeHtml(String(m.t2Score))}`
    : 'VS';
  const matchupHTML = !mu ? '&nbsp;'
    : model.team.scoring === 'games' ? `Matchup ${mu.result.pairs1} – ${mu.result.pairs2}`
    : `Matchup ${mu.result.pts1} – ${mu.result.pts2}`;

  const pClass = name => { const c = hooks.markPlayer ? hooks.markPlayer(name, m) : ''; return c ? 'p ' + c : 'p'; };
  const teamCellHTML = (side, tbd, p1, p2) => `<div class="live-team-cell-inner"><div class="live-team-text">
      <div class="live-team-name">${teamMarkHTML(sideMarkOf(model, side))}${escapeHtml(sideLabel(side, rowByCode, model.event && model.event.seedLabels))}${sideChipHTML(model, side, hooks)}</div>
      <div class="live-team-players">${tbd ? 'Lineup not set' : `<span class="${pClass(p1)}">${escapeHtml(p1)}</span><span class="${pClass(p2)}">${escapeHtml(p2)}</span>`}</div>
    </div></div>`;

  // The same number tab and done state as views/live-matches.js's standard row (kept in step by hand:
  // live-matches.test.mjs checks both).
  const done = !!m.played || !!(model.unneededGames && model.unneededGames.has(m));
  const courtCell = done
    ? `<td class="live-court-cell done" rowspan="2"><span class="live-done-mark" aria-hidden="true">✓</span>${escapeHtml(court)}</td>`
    : `<td class="live-court-cell" rowspan="2"><span class="live-dot" aria-hidden="true"></span>${escapeHtml(court)}</td>`;
  return `<tr${done ? ' class="live-done"' : ''}>
    ${courtCell}
    <td class="live-cat-cell" colspan="3"><span class="live-num" title="Match ${m.num}">#${m.num}</span>${chipHTML}<span class="live-round">${escapeHtml(detailText)}</span>${done ? ' &middot; <span class="live-done-note">Done</span>' : ''}${hooks.matchNote ? hooks.matchNote(m) || '' : ''}</td>
  </tr>
  <tr class="live-match-row${done ? ' live-done' : ''}">
    <td class="live-team-cell">${teamCellHTML(side1, t1TBD, m.t1p1, m.t1p2)}</td>
    <td class="live-vs-cell"><div class="live-vs-score">${scoreHTML}</div><div class="live-matchup">${matchupHTML}</div></td>
    <td class="live-team-cell right">${teamCellHTML(side2, t2TBD, m.t2p1, m.t2p2)}</td>
  </tr>`;
}

// ---- Match Finder (spec §5.8) -------------------------------------------------------------------------

/** Match Finder's entries: the teams (sheet order), then every player (A-Z), rostered or lined up. */
export function buildTeamIndex(model){
  const rowByCode = model.team.rowByCode;
  const teams = model.standings.filter(s => isGroupTeamCode(s.teamCode)).map(s => ({
    kind: 'team',
    base: s.teamCode,
    label: s.teamName || s.teamCode,
    labelLower: (s.teamName || s.teamCode).toLowerCase(),
    group: bracketKeyOf(s.bracket) || null,
    division: (s.division || '').trim() || null,
    mark: sideMarkOf(model, s.teamCode)
  }));

  const byName = new Map();
  model.matches.forEach(m => {
    [[m.t1, m.t1p1, m.t1p2], [m.t2, m.t2p1, m.t2p2]].forEach(([code, p1, p2]) => {
      const side = sideOf(code);
      [p1, p2].forEach(name => {
        if(!name || name === 'TBD') return;
        const key = name.toLowerCase();
        if(!byName.has(key)) byName.set(key, { kind: 'player', name, nameLower: key, teams: [], matchNums: [] });
        const entry = byName.get(key);
        const teamName = teamNameOf(side, rowByCode);
        if(teamName && !entry.teams.includes(teamName)) entry.teams.push(teamName);
        if(!entry.matchNums.includes(m.num)) entry.matchNums.push(m.num);
      });
    });
  });
  // Roster players too, so a player is findable before any lineup names them.
  model.team.roster.forEach(r => {
    const key = r.player.toLowerCase();
    if(!byName.has(key)) byName.set(key, { kind: 'player', name: r.player, nameLower: key, teams: [], matchNums: [] });
    const entry = byName.get(key);
    if(!entry.rosterTeam){
      entry.rosterTeam = r.teamCode;
      entry.level = r.level;
      entry.gender = r.gender;
    }
    const teamName = teamNameOf(r.teamCode, rowByCode);
    if(teamName && !entry.teams.includes(teamName)) entry.teams.push(teamName);
  });
  const players = Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
  return [...teams, ...players];
}

/** A search is saved as "team:<letter>" or "player:<name>", never a playoff code (it changes mid-event). */
export function searchKeyFor(entry){
  return entry.kind === 'team' ? `team:${entry.base}` : `player:${entry.name}`;
}

export function entryForSearchKey(index, key){
  const m = /^(team|player):(.*)$/.exec(key);
  if(!m) return null;
  return index.find(e => m[1] === 'team'
    ? e.kind === 'team' && e.base === m[2]
    : e.kind === 'player' && e.nameLower === m[2].toLowerCase()) || null;
}

/** Up to 8 suggestions, teams first (in sheet order), then players (A-Z). */
export function autocompleteMatches(index, q){
  return [
    ...index.filter(e => e.kind === 'team' && e.labelLower.includes(q)),
    ...index.filter(e => e.kind === 'player' && e.nameLower.includes(q))
  ].slice(0, 8);
}

/**
 * Where a team entry plays, as a suggestion and a team's results name it: "Bracket A", a word bracket's name alone
 * ("Prime"); with the Hub's division row (hooks.divisionBar), its division too ("Select · Bracket A"). '' for none.
 */
export function entryPlaceText(entry, hooks = {}){
  if(hooks.divisionBar && entry.division) return divisionPlace(entry.division, entry.group);
  return entry.group ? bracketName(entry.group) : '';
}

export function autocompleteHTML(matches, hooks = {}){
  return matches.map((e, i) => e.kind === 'team'
    ? `<div class="ac-item" data-i="${i}"><span>${teamMarkHTML(e.mark)}${escapeHtml(e.label)}${hooks.teamLetters === false ? '' : `<span class="chip">${escapeHtml(e.base)}</span>`}</span>${entryPlaceText(e, hooks) ? `<small>${escapeHtml(entryPlaceText(e, hooks))}</small>` : ''}</div>`
    : `<div class="ac-item" data-i="${i}"><span>${escapeHtml(e.name)}</span>${e.teams.length ? `<small>${escapeHtml(e.teams.join(', '))}</small>` : ''}</div>`
  ).join('');
}

/** The entry a typed search means: `{ entry }`, `{ ambiguous: [entries] }`, or neither. `selection` wins. */
export function resolveEntry(index, raw, selection){
  if(selection) return { entry: selection, ambiguous: null };
  const q = raw.trim().toLowerCase();
  if(!q) return { entry: null, ambiguous: null };
  const nameOf = e => e.kind === 'team' ? e.labelLower : e.nameLower;
  const exact = index.filter(e => nameOf(e) === q);
  if(exact.length === 1) return { entry: exact[0], ambiguous: null };
  if(exact.length > 1) return { entry: null, ambiguous: exact };
  const partial = index.filter(e => nameOf(e).includes(q));
  if(partial.length === 1) return { entry: partial[0], ambiguous: null };
  if(partial.length > 1) return { entry: null, ambiguous: partial };
  return { entry: null, ambiguous: null };
}

export function teamResultHTML(model, entry, expanded, hooks = {}){
  const letters = hooks.teamLetters !== false;
  const rowByCode = model.team.rowByCode;
  const base = entry.base;
  const list = model.team.matchups.filter(mu => baseTeamOf(mu.side1, rowByCode) === base || baseTeamOf(mu.side2, rowByCode) === base);
  const nextIdx = list.findIndex(mu => mu.result.state === 'not-started' && !mu.matches.some(m => m.liveCourt));
  const unset = list.some(mu => mu.matches.some(lineupUnset));
  return `
    <div class="results-head">
      <h2>${teamMarkHTML(entry.mark)}${escapeHtml(entry.label)}${letters ? `<span class="chip">${escapeHtml(base)}</span>` : ''}</h2>
      ${entryPlaceText(entry, hooks) ? `<span class="division-tag">${escapeHtml(entryPlaceText(entry, hooks))}</span>` : ''}
    </div>
    <div class="results-meta">${list.length} matchup${list.length===1?'':'s'} found, in schedule order</div>
    ${teamRosterBlockHTML(model, base, letters, hooks)}
    ${hooks.summaryCard ? teamSummaryHTML(model, base, { holdOrder: !!hooks.holdOrder }) : ''}
    ${list.map((mu, i) => matchupCardHTML(model, mu, { focusBase: base, isNext: i === nextIdx, interactive: true, collapsed: hooks.collapsed }, expanded, hooks)).join('')}
    ${unset ? LINEUP_NOTE : ''}`;
}

// A team search's roster: with the summary card (the Pampanga Inter-Club's Hub), the team's pairs as its matches
// name them (views/team-summary.js), else the roster card; without it, the roster card as every team event shows it.
function teamRosterBlockHTML(model, base, letters, hooks){
  const pairs = hooks.summaryCard ? pairRosterHTML(model, base, { links: true }) : '';
  if(pairs) return `<div style="margin:0 0 14px">${pairs}</div>`;
  return model.team.rosterByCode.has(base) ? `<div style="margin:0 0 14px">${rosterCardHTML(model, base, { toggle: false, teamLetters: letters, playerLinks: true })}</div>` : '';
}

// A searched player's team: their roster's, else the team of the first match that names them.
function playerTeamOf(model, entry){
  if(entry.rosterTeam && model.team.rowByCode.has(entry.rosterTeam)) return entry.rosterTeam;
  for(const n of entry.matchNums || []){
    const m = model.matches.find(x => x.num === n);
    if(!m) continue;
    const side = [m.t1p1, m.t1p2].some(p => p && p.toLowerCase() === entry.nameLower) ? m.t1 : m.t2;
    const base = baseTeamOf(sideOf(side), model.team.rowByCode);
    if(base) return base;
  }
  return null;
}

export function playerResultHTML(model, entry, expanded, hooks = {}){
  const matches = entry.matchNums
    .map(n => model.matches.find(m => m.num === n))
    .filter(Boolean)
    .sort((a, b) => a.num - b.num);
  const cards = matches.map(m => {
    const mu = model.team.matchups.find(x => x.matchUp === m.matchUp);
    return mu ? matchupCardHTML(model, mu, { onlyMatch: m.num, interactive: true }, expanded, hooks) : '';
  }).join('');
  const teamNames = entry.teams.length ? entry.teams.join(', ') + ' · ' : '';
  const unset = model.matches.some(lineupUnset);
  const tagValues = [entry.level ? teamLevelLabel(entry.level) : '', entry.gender].filter(Boolean);
  const tags = tagValues.length
    ? `<span class="roster-tags">${tagValues.map(v => `<span class="roster-tag">${escapeHtml(v)}</span>`).join('')}</span>`
    : '';
  return `
    <div class="results-head">
      <span class="player-head"><h2>${escapeHtml(entry.name)}</h2>${tags}</span>
    </div>
    <div class="results-meta">${escapeHtml(teamNames)}${matches.length} match${matches.length===1?'':'es'}</div>
    ${entry.rosterTeam && model.team.rosterByCode.has(entry.rosterTeam) ? `<div style="margin:0 0 14px">${rosterCardHTML(model, entry.rosterTeam, { toggle: false, highlight: entry.nameLower, teamLetters: hooks.teamLetters !== false, teamLink: true, playerLinks: true })}</div>` : ''}
    ${hooks.summaryCard && playerTeamOf(model, entry) ? teamSummaryHTML(model, playerTeamOf(model, entry), { holdOrder: !!hooks.holdOrder }) : ''}
    ${cards}
    ${unset ? LINEUP_NOTE : ''}`;
}

/**
 * Before anyone searches, every matchup of the day (of hooks.division's alone, with the Hub's division row), ordered
 * by its lowest match number.
 */
export function allMatchupsHTML(model, hint, expanded, hooks){
  const list = matchupsOfDivision(model, hooks && hooks.division).sort((a, b) => matchupFirstNum(a) - matchupFirstNum(b));
  if(!list.length) return '';
  return `<div class="results-meta">All ${list.length} matchups, by match number. ${hint}</div>
    ${list.map(mu => matchupCardHTML(model, mu, { interactive: true, collapsed: hooks.collapsed }, expanded, hooks)).join('')}`;
}

/**
 * Match Finder's first screen: the day's counts, its teams by bracket (a team chip runs its search) and every matchup.
 * With hooks.division (the Hub's division row), the counts, the teams and the matchups are that division's alone.
 */
export function introHTML(model, index, hint, expanded, hooks = {}){
  const division = hooks.division || null;
  const teams = index.filter(e => e.kind === 'team' && (!division || e.division === division));
  const matchups = matchupsOfDivision(model, division);
  const matchCount = division ? matchups.reduce((n, mu) => n + mu.matches.length, 0) : model.matches.length;
  const groups = new Map();
  teams.forEach(t => {
    const g = t.group;
    if(!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  });
  const groupKeys = Array.from(groups.keys()).sort(compareBrackets);
  return `
    <div class="stats-row">
      <div class="stat"><b>${matchCount || '—'}</b><span>Matches</span></div>
      <div class="stat"><b>${matchups.length || '—'}</b><span>Matchups</span></div>
      <div class="stat"><b>${teams.length || '—'}</b><span>Teams</span></div>
    </div>
    ${teams.length ? `<div class="team-groups">${groupKeys.map(g => `
      <h3>${g === null ? 'Teams' : escapeHtml(bracketName(g))}</h3>
      <div class="team-chips">${groups.get(g).map(t => `<button type="button" class="team-chip-btn" data-team="${escapeHtml(t.base)}">${teamMarkHTML(t.mark)}${escapeHtml(t.label)}${hooks.teamLetters === false ? '' : `<span class="chip">${escapeHtml(t.base)}</span>`}</button>`).join('')}</div>`).join('')}
    </div>` : ''}
    ${allMatchupsHTML(model, hint, expanded, hooks)}`;
}

// ---- the component ----------------------------------------------------------------------------

/**
 * Wires a team event's views to the page.
 *
 * @param {object} options
 *   getModel()        the current DayModel (its `team` data)
 *   getFinder()       the page's Match Finder (views/finder.js); the team finder is its `delegate`
 *   input, acList, resultsEl           the finder's elements
 *   standingsEl       the Standings panel; rostersEl: the Teams panel body
 *   saveSearch(key)   the page's persistence of the last search
 *   renderStandings() the page's Standings render, called after a card or bracket is toggled
 *   decorateRow(m), expandAllClass, teamLetters, searchHint     see the top of the file
 *   onTabsChanged()   called after the Teams tab is shown or hidden
 *   onSearched()      called after a team chip runs its search; returns true when it moved the page (the Hub's
 *                     views/reveal.js, on a phone). Without it, or when it returns false, the page scrolls to the top
 * @returns the component: `delegate` (for createFinder), renderStandings, renderRosters, syncTab, reset,
 *   liveRow, matchupCard, matchupFor, entryForSearchKey, nameOf; with options.divisionBar, currentDivision() (null on a
 *   day without divisions), setDivision(d) (true when it changed) and entryDivision(entry)
 */
export function createTeams(options){
  const { getModel, getFinder, input, acList, resultsEl, standingsEl, rostersEl, saveSearch, onTabsChanged } = options;
  const collapsed = new Set();    // matchUp keys whose Match Finder card hides its matches
  const hooks = { decorateRow: options.decorateRow, cardBadges: options.cardBadges, rowNotes: options.rowNotes, teamLetters: options.teamLetters !== false, podium: !!options.podium, bothMeasures: !!options.bothMeasures, collapsed };
  // summaryCard may be a function of the model (Control Center, one page for every event): asked each time it is read.
  if(typeof options.summaryCard === 'function'){
    Object.defineProperty(hooks, 'summaryCard', { enumerable: true, get: () => !!options.summaryCard(getModel()) });
  } else if(options.summaryCard) hooks.summaryCard = true;
  if(options.onTeamSelect) hooks.openRows = true;
  if(options.divisionBar && options.standingsTabs) hooks.divisionBar = true;
  if(options.divisionChips) hooks.divisionChips = true;
  // rankNumbers: false (the Hub): the bracket tables keep their order, flags and bars, but print no rank numbers.
  if(options.rankNumbers === false) hooks.rankNumbers = false;
  // holdOrder: true (the Hub): a bracket table keeps the workbook's order, with no rank and no tie, and Match Finder's
  // team card no rank, until the bracket is settled (domain/bracket-settled.js). Control Center ranks live.
  if(options.holdOrder) hooks.holdOrder = true;
  const expanded = new Set();     // matchUp keys whose compact card shows its matches
  const openGroups = new Set();   // group numbers whose "Bracket matchups" section is open
  const rosterOpen = new Set();   // roster cards left open across the poll's re-render
  let index = [];                 // Match Finder entries: teams, then players

  // ---- the Standings tabs (options.standingsTabs): what is open, and what the browser remembers per day ----
  // `chosen` is false while the view is the one the day opened on by itself: it then follows the play as it moves on
  // (domain/team-stages.js's autoStandingsView); once the reader picks a tab or a choice, it stays put.
  const tabs = { view: null, dayKey: null, chosen: false, mark: null, scrollToMark: false };
  const storeKey = dayKey => `${options.storageKey || 'standings'}.${dayKey}`;
  const loadSavedView = dayKey => { try{ return JSON.parse(localStorage.getItem(storeKey(dayKey)) || 'null'); } catch(e){ return null; } };
  const saveView = (model, structure) => {
    try{ localStorage.setItem(storeKey(model.day.key), JSON.stringify({ ...tabs.view, auto: autoSignature(model, structure, tabs.view.tab) })); } catch(e){}
  };
  const currentView = (model, structure) => {
    if(tabs.dayKey !== model.day.key || !tabs.view){
      const saved = loadSavedView(model.day.key);
      tabs.view = resolveStandingsView(structure, saved, model);
      tabs.chosen = !!saved && saved.tab === tabs.view.tab && saved.auto === autoSignature(model, structure, saved.tab);
      tabs.dayKey = model.day.key;
    } else if(!tabs.chosen){
      tabs.view = autoStandingsView(model, structure, tabs.view.tab);
    }
    return tabs.view;
  };
  const setView = (view, mark = null) => {
    const model = getModel();
    const structure = standingsStructure(model);
    if(!structure) return;
    tabs.view = view;
    tabs.dayKey = model.day.key;
    tabs.chosen = true;
    tabs.mark = mark;
    tabs.scrollToMark = !!mark;
    saveView(model, structure);
    if(options.onViewChange) options.onViewChange();
  };

  // ---- the division (options.divisionBar): the Standings' tab on a day of divisions, which every view follows ----
  // null on any other day, and without the option.
  const currentDivision = () => {
    if(!hooks.divisionBar) return null;
    const model = getModel();
    if(!model || !model.team || dayDivisions(model).length === 0) return null;
    const structure = standingsStructure(model);
    if(!structure || structure.kind !== 'divisions') return null;
    return currentView(model, structure).tab;
  };
  // Opens `division` at the stage it is in now, as its Standings tab would. False when it is already open or the day
  // has no such division.
  const setDivision = division => {
    if(!hooks.divisionBar || !division || division === currentDivision()) return false;
    const model = getModel();
    const structure = standingsStructure(model);
    if(!structure || structure.kind !== 'divisions' || !structure.tabs.some(t => t.key === division)) return false;
    setView({ tab: division, choice: autoStandingsView(model, structure, division).choice });
    return true;
  };
  // A Match Finder entry's division: a team's own, a player's team's (domain/team-division-view.js). Null without one.
  const entryDivision = entry => {
    if(!entry) return null;
    const model = getModel();
    if(entry.kind === 'team') return entry.division || teamDivision(model, entry.base);
    return teamDivision(model, playerTeamOf(model, entry));
  };
  // What a view's builders take: the shared hooks, and the division open now.
  const viewHooks = () => hooks.divisionBar ? { ...hooks, division: currentDivision() } : hooks;

  const renderStandings = () => {
    const model = getModel();
    const scrollPositions = captureScrollPositions(standingsEl);
    if(model.standings.length === 0){
      standingsEl.innerHTML = `<div class="empty-state">No standings yet.</div>`;
      return;
    }
    const structure = options.standingsTabs ? standingsStructure(model) : null;
    if(structure){
      morph(standingsEl, teamStandingsTabsHTML(model, currentView(model, structure), { expanded, openGroups }, { ...hooks, markTeam: tabs.mark }));
      if(tabs.scrollToMark){
        tabs.scrollToMark = false;
        const row = standingsEl.querySelector('tr.ts-marked');
        if(row && row.scrollIntoView) row.scrollIntoView({ block: 'center' });
        return;
      }
    } else {
      morph(standingsEl, teamStandingsHTML(model, { expanded, openGroups }, hooks));
    }
    restoreScrollPositions(standingsEl, scrollPositions);
  };
  const renderRosters = () => {
    if(rostersEl) morph(rostersEl, rostersHTML(getModel(), rosterOpen, { expandAllClass: options.expandAllClass, teamLetters: hooks.teamLetters, division: currentDivision() }));
  };

  // The Teams tab shows for a team event whose snapshot carries a roster.
  const syncTab = () => {
    const btn = document.querySelector('.view-tab[data-view="teams"]');
    if(!btn) return;
    const model = getModel();
    const on = model.event.type === 'team' && !!model.team && model.team.roster.length > 0;
    btn.hidden = !on;
    btn.style.display = on ? '' : 'none';
    if(onTabsChanged) onTabsChanged();
  };

  const reset = () => {
    rosterOpen.clear();
    index = [];
    expanded.clear();
    collapsed.clear();
    openGroups.clear();
    tabs.view = null;
    tabs.dayKey = null;
    tabs.chosen = false;
    tabs.mark = null;
  };

  // ---- the team event's Match Finder, as the finder's `delegate` ----
  const hint = options.searchHint || 'Search a team, a player or a match number above.';
  const delegate = {
    handles: model => model.event.type === 'team',
    rebuildIndex(){
      const finder = getFinder();
      index = buildTeamIndex(getModel());
      // The entry the reader picked was built from the previous load; point it at the fresh one so a
      // search keeps working as lineups and slots change.
      if(finder.selection){
        finder.selection = index.find(e => e.kind === finder.selection.kind &&
          (e.kind === 'team' ? e.base === finder.selection.base : e.nameLower === finder.selection.nameLower)) || null;
      }
      finder.refresh();
    },
    renderAutocomplete(query){
      const q = query.trim().toLowerCase();
      if(!q){ acList.classList.remove('show'); acList.innerHTML=''; return; }
      const matches = autocompleteMatches(index, q);
      if(matches.length === 0){ acList.classList.remove('show'); acList.innerHTML=''; return; }
      acList.innerHTML = autocompleteHTML(matches, hooks);
      acList.classList.add('show');
      getFinder().acIndex = -1;
    },
    selectAcItem(el){
      const finder = getFinder();
      const entry = autocompleteMatches(index, input.value.trim().toLowerCase())[parseInt(el.dataset.i, 10)]
        || (finder.selection && input.value === (finder.selection.label || finder.selection.name) ? finder.selection : null);
      if(!entry) return;
      input.value = entry.kind === 'team' ? entry.label : entry.name;
      finder.selection = entry;
      finder.updateClear();
    },
    run(){
      const finder = getFinder();
      const model = getModel();
      const raw = input.value.trim();
      if(!raw){
        finder.renderIntro();
        return;
      }

      const resolved = resolveEntry(index, raw, finder.selection);
      let entry = resolved.entry, ambiguous = resolved.ambiguous;
      // With the division row, two teams of one name in two divisions ("Bangers Team 1") are told apart by the
      // division open now, when exactly one of them is in it.
      if(hooks.divisionBar && ambiguous && ambiguous.length){
        const exact = ambiguous.filter(e => (e.kind === 'team' ? e.labelLower : e.nameLower) === raw.toLowerCase());
        const here = exact.filter(e => e.kind === 'team' && entryDivision(e) === currentDivision());
        if(exact.length > 1 && here.length === 1){ entry = here[0]; ambiguous = null; }
      }

      if(ambiguous && ambiguous.length){
        const place = e => hooks.divisionBar && e.kind === 'team' && entryPlaceText(e, hooks) ? ` <small>(${escapeHtml(entryPlaceText(e, hooks))})</small>` : '';
        resultsEl.innerHTML = `
      <div class="empty-state">
        Several teams or players match <strong>${escapeHtml(raw)}</strong> — pick one:<br><br>
        ${ambiguous.slice(0,8).map(e => `<strong>${escapeHtml(e.kind === 'team' ? e.label : e.name)}</strong>${place(e)}`).join('<br>')}
      </div>`;
        return;
      }

      if(!entry){
        const firstWord = raw.toLowerCase().split(' ')[0];
        const suggestions = index.filter(e => (e.kind === 'team' ? e.labelLower : e.nameLower).startsWith(firstWord)).slice(0, 6);
        resultsEl.innerHTML = `
      <div class="empty-state">
        No matches found for <strong>${escapeHtml(raw)}</strong>.<br>
        Double-check the spelling, or start typing a name to see suggestions.
        ${suggestions.length ? `<br><br>Did you mean: ${suggestions.map(s=>`<strong>${escapeHtml(s.kind === 'team' ? s.label : s.name)}</strong>`).join(', ')}?` : ''}
      </div>`;
        return;
      }

      finder.selection = entry;
      // With the division row, a search moves the division to the team's (or the player's team's), so the other views
      // show where they play (setDivision tells the page through options.onViewChange).
      if(hooks.divisionBar) setDivision(entryDivision(entry));
      morph(resultsEl, entry.kind === 'team' ? teamResultHTML(model, entry, expanded, hooks) : playerResultHTML(model, entry, expanded, hooks));
      saveSearch(searchKeyFor(entry));
    },
    renderIntro(){
      morph(resultsEl, introHTML(getModel(), index, hint, expanded, viewHooks()));
    },
    fresh: e => e ? (index.find(x => x.kind === e.kind &&
      (x.kind === 'team' ? x.base === e.base : x.nameLower === e.nameLower)) || null) : null,
  };

  // The Standings cards' "Show matches" toggles and the Bracket matchups sections keep their open state
  // here, so the full rebuild on every poll doesn't fold them shut; the Teams tab's roster cards too; and
  // a team chip on the Match Finder intro runs that team's search.
  if(standingsEl) standingsEl.addEventListener('click', (e) => {
    if(getModel().event.type !== 'team') return;
    // The Standings tabs: a tab opens on its first choice (a division's, at the stage it is in now).
    const tabBtn = options.standingsTabs && e.target.closest('[data-standings-tab]');
    if(tabBtn){
      const model = getModel();
      const structure = standingsStructure(model);
      const t = structure && structure.tabs.find(x => x.key === tabBtn.dataset.standingsTab);
      if(!t) return;
      const choice = structure.kind === 'divisions' ? autoStandingsView(model, structure, t.key).choice : (t.choices.length ? t.choices[0].key : null);
      setView({ tab: t.key, choice });
      options.renderStandings();
      return;
    }
    // A team's row opens the team (the Hub: in Match Finder).
    const openRow = options.onTeamSelect && e.target.closest('tr.rr-open');
    if(openRow){
      options.onTeamSelect(openRow.dataset.team);
      return;
    }
    const cardToggle = e.target.closest('[data-tm-toggle]');
    if(cardToggle){
      const key = cardToggle.dataset.tmToggle;
      if(expanded.has(key)) expanded.delete(key); else expanded.add(key);
      options.renderStandings();
      return;
    }
    const groupToggle = e.target.closest('[data-tm-group]');
    if(groupToggle){
      const raw = groupToggle.dataset.tmGroup;
      const g = /^R2-\d+$/.test(raw) ? raw : bracketKeyOf(raw);
      if(openGroups.has(g)) openGroups.delete(g); else openGroups.add(g);
      options.renderStandings();
    }
  });
  if(standingsEl && options.standingsTabs) standingsEl.addEventListener('change', (e) => {
    const select = e.target.closest && e.target.closest('[data-standings-select]');
    if(!select || !tabs.view) return;
    setView({ tab: tabs.view.tab, choice: select.value });
    options.renderStandings();
  });
  if(standingsEl && options.onTeamSelect) standingsEl.addEventListener('keydown', (e) => {
    if(e.key !== 'Enter') return;
    const row = e.target.closest && e.target.closest('tr.rr-open');
    if(!row) return;
    e.preventDefault();
    options.onTeamSelect(row.dataset.team);
  });
  if(rostersEl) rostersEl.addEventListener('click', (e) => {
    const all = e.target.closest('[data-roster-all]');
    if(all){
      if(all.dataset.rosterAll === 'open') rosterCodesShown(getModel(), currentDivision()).forEach(c => rosterOpen.add(c));
      else rosterOpen.clear();
      renderRosters();
      return;
    }
    const btn = e.target.closest('[data-roster-team]');
    if(!btn) return;
    const code = btn.dataset.rosterTeam;
    if(rosterOpen.has(code)) rosterOpen.delete(code); else rosterOpen.add(code);
    renderRosters();
  });
  resultsEl.addEventListener('click', (e) => {
    if(getModel().event.type !== 'team') return;
    // The summary card's standing block and Progression rows: open Standings on that tab and bracket, the team marked.
    const link = options.standingsTabs && options.onOpenStandings && e.target.closest('[data-standings-tab]');
    if(link){
      const d = link.dataset;
      setView({ tab: d.standingsTab, choice: d.standingsChoice === undefined ? null : d.standingsChoice }, d.standingsMark || null);
      options.onOpenStandings();
      return;
    }
    // A Match Finder card's "Hide matches" / "Show matches", kept across the poll's re-render.
    const cardToggle = e.target.closest('[data-tm-collapse]');
    if(cardToggle){
      const key = cardToggle.dataset.tmCollapse;
      if(collapsed.has(key)) collapsed.delete(key); else collapsed.add(key);
      getFinder().refresh();
      return;
    }
    // A team chip on the first screen, or a result's team or player name (a roster card's, a team's pairs'), runs
    // that search.
    const chip = e.target.closest('.team-chip-btn');
    const teamLink = e.target.closest('[data-finder-team]');
    const playerLink = e.target.closest('[data-finder-player]');
    const code = chip ? chip.dataset.team : teamLink ? teamLink.dataset.finderTeam : null;
    const entry = code !== null
      ? index.find(t => t.kind === 'team' && t.base === code)
      : playerLink ? index.find(t => t.kind === 'player' && t.nameLower === playerLink.dataset.finderPlayer.toLowerCase()) : null;
    if(!entry) return;
    const finder = getFinder();
    finder.selection = entry;
    input.value = entry.kind === 'team' ? entry.label : entry.name;
    finder.updateClear();
    finder.run();
    if(!(options.onSearched && options.onSearched())) window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  return {
    delegate, renderStandings, renderRosters, syncTab, reset,
    currentDivision, setDivision, entryDivision,
    // extra: a page's own markPlayer and matchNote for these rows (Control Center's attendance marks).
    liveRow: (court, m, _model, extra) => liveRowHTML(getModel(), court, m, extra ? { ...hooks, ...extra } : hooks),
    matchupCard: (mu, opts) => matchupCardHTML(getModel(), mu, opts, expanded, hooks),
    matchupFor: m => getModel().team.matchups.find(x => x.matchUp === m.matchUp),
    entryForSearchKey: key => entryForSearchKey(index, key),
    nameOf: side => teamNameOf(side, getModel().team.rowByCode),
  };
}
