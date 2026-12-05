// Match Finder's team summary card, for a team event's Hub (sage-docs/docs/specs/.../
// pampanga-interclub-year-end-2026-spec.md §6.4, §6.6): the team version of a standard event's pair summary
// (views/pair-summary.js), in its look. A dark block with the matchup being played now and its courts, or the next
// one with its time and courts; the division and the round and bracket; a status (Playing now, In Round 2, In the
// Semifinals, Champions, Did not advance); the rank with Matchups, Matches (Match points for Prime), PF, PA and the
// event's measure; and Progression, a row per stage reached. The standing block and each Progression row open that
// place in Standings (data-standings-tab, data-standings-choice, data-standings-mark: views/teams.js follows them).
//
// The pair roster (pairRosterHTML) is the team's pairs as its matches name them: WD, MD and XD, or Prime's MD and WD
// with a line for the decider.
//
// While the day is not live the card is the dark block alone, as the matchup cards show no scores then.

import { escapeHtml } from './html.js';
import { teamPath } from '../domain/team-stages.js';
import { bracketSettled } from '../domain/bracket-settled.js';
import { measureText, measureLabel } from '../domain/team-ranking.js';
import { baseTeamOf, sideOf, pairOf, pairLabel } from '../domain/teams.js';
import { isDeciderCode } from '../domain/deciders.js';

const wl = (w, l) => `${w}–${l}`;

/** The attributes a link into Standings carries: the tab, the dropdown's choice and the team to mark. */
const standingsAttrs = (tab, choice, mark) => ` data-standings-tab="${escapeHtml(tab)}"${choice !== null && choice !== undefined ? ` data-standings-choice="${escapeHtml(choice)}"` : ''}${mark ? ` data-standings-mark="${escapeHtml(mark)}"` : ''}`;

/** The dark block: the matchup on court now, or the next one. '' when the team has nothing left to play. */
function nowHTML(path){
  const n = path.now;
  if(!n) return '';
  const live = n.kind === 'live';
  return `<div class="ps-next ps-next--${live ? 'live' : 'next'}">
    <small>${live ? '<span class="live-dot"></span>Playing now' : 'Next matchup'}</small>
    <b>${escapeHtml(n.when)}</b>
    <span>vs ${escapeHtml(n.opponent)}${n.score ? ` · <strong>${escapeHtml(n.score)}</strong>` : ''}</span>
    <em>${escapeHtml(n.stage)}</em>
  </div>`;
}

/**
 * The card's markup for the team `base`, or '' for a team the day doesn't list.
 * @param {object} model  the DayModel
 * @param {string} base   the team's group-stage code
 * @param {{ links?: boolean, holdOrder?: boolean }} [options]  links: the standing block and the Progression rows open
 *   Standings (the Hub). holdOrder (the Hub): no rank until the team's bracket is settled (domain/bracket-settled.js);
 *   Progression counts its matchups played instead.
 */
export function teamSummaryHTML(model, base, { links = true, holdOrder = false } = {}){
  const path = teamPath(model, base, holdOrder ? { settled: where => bracketSettled(model, where) } : {});
  if(!path) return '';
  const now = nowHTML(path);
  if(!model.isLive) return now ? `<div class="pair-summary team-summary">${now}</div>` : '';

  const s = path.standing;
  const measure = model.event.pointMeasure;
  const canLink = links && s.tab !== null;
  const pills = [
    path.division ? `<span class="ps-pill ps-cat">${escapeHtml(path.division)} Division</span>` : '',
    `<span class="ps-pill ps-bracket">${escapeHtml(s.label)}</span>`,
  ].join('');
  const status = path.status
    ? `<span class="ps-status ps-status--${path.status.kind}">${path.status.kind === 'live' ? '<span class="live-dot"></span>' : ''}${escapeHtml(path.status.text)}</span>`
    : '';
  const stat = (name, value, title = '', cls = '') => `<div class="ps-stat${cls}"${title ? ` title="${escapeHtml(title)}"` : ''}><small>${name}</small><b>${value}</b></div>`;
  const r = s.rec;
  // A Select team ranks by matches won (domain/team-ranking.js's rankSelect_): its card leaves out the matchups record.
  const select = path.division === 'Select';
  const stats = [
    select ? '' : stat('Matchups', wl(r.muWon, r.muLost), 'Matchups won–lost'),
    path.prime ? stat('Match pts', r.matchPoints, 'Match points: 3 for a 2–0 win, 2 for 2–1, 1 for 1–2') : stat('Matches', wl(r.won, r.lost), 'Matches won–lost'),
    stat('PF', r.pf, path.prime ? 'Points for, MD and WD only' : 'Points for'),
    stat('PA', r.pa, path.prime ? 'Points against, MD and WD only' : 'Points against'),
    stat(measureLabel(measure), measureText(r, measure), '', ' ps-q'),
  ].join('');
  const rankNote = `of ${s.of} in ${s.label}${s.done ? ' · final' : ''}`;
  const standing = `<div class="ps-rank"><b>${s.played && s.rank !== null ? `#${s.rank}` : '—'}</b><span>${escapeHtml(rankNote)}</span></div>
    <div class="ps-stats ts-stats${select ? ' ts-stats--4' : ''}">${stats}</div>`;
  const seeText = s.round === 'eliminations' ? `See ${path.division || 'the eliminations'} in Standings` : `See ${s.label.replace(/^Round \d · /, '')} in Standings`;
  const standingBlock = canLink
    ? `<button type="button" class="ts-standing"${standingsAttrs(s.tab, s.choice, base)}>${standing}<span class="ts-see">${escapeHtml(seeText)} ›</span></button>`
    : `<div class="ts-standing">${standing}</div>`;

  const roundRow = row => {
    const inner = `<span class="ps-round-name">${escapeHtml(row.name)}</span>
      <span class="ps-who">${row.opponent ? `vs ${escapeHtml(row.opponent)}` : ''}</span>
      <span class="ps-res ps-res--${row.state}">${escapeHtml(row.text)}</span>`;
    return canLink && row.tab !== null
      ? `<button type="button" class="ps-round ts-round"${standingsAttrs(row.tab, row.choice, base)}>${inner}</button>`
      : `<div class="ps-round ts-round">${inner}</div>`;
  };

  return `<div class="pair-summary team-summary">
    ${now}
    <div class="ps-top"><div class="ps-pills">${pills}</div>${status}</div>
    ${standingBlock}
    ${path.rounds.length ? `<div class="ps-playoffs ts-progression"><div class="ps-playoffs-title">Progression</div>${path.rounds.map(roundRow).join('')}</div>` : ''}
  </div>`;
}

/** A name a match row carries that is a player's, not a pair code standing in for one ("SB1_1") or TBD. */
const isName = v => !!v && v !== 'TBD' && !/_/.test(v) && v.trim() !== '';

/**
 * The team's pairs as its matches name them, in pair order: [{ pair, short, full, players: [p1, p2] }], the first
 * lineup each pair number shows. Prime's decider (codes ending _TB) is not a fixed pair, so it is not listed.
 */
export function teamPairs(model, base){
  const byPair = new Map();
  const pairs = model.event.pairs || undefined;
  model.matches.forEach(m => {
    [[m.t1, m.t1p1, m.t1p2], [m.t2, m.t2p1, m.t2p2]].forEach(([code, p1, p2]) => {
      if(isDeciderCode(code) || baseTeamOf(sideOf(code), model.team.rowByCode) !== base) return;
      const n = pairOf(code);
      if(n === null || byPair.has(n) || !isName(p1) || !isName(p2)) return;
      byPair.set(n, { pair: n, short: pairLabel(code, true, pairs), full: pairLabel(code, false, pairs), players: [p1.trim(), p2.trim()] });
    });
  });
  return [...byPair.values()].sort((a, b) => a.pair - b.pair);
}

/** A player's name: with `link`, a button Match Finder follows to that player's search (views/teams.js). */
const nameHTML = (name, link) => link
  ? `<button type="button" class="finder-link" data-finder-player="${escapeHtml(name)}">${escapeHtml(name)}</button>`
  : escapeHtml(name);

/**
 * The roster as pairs (§6.4: "the roster (its WD, MD and XD pairs)"), or '' before any lineup names them. A Prime
 * team's XD decider is picked afresh in each matchup, so it has no line here. With `links`, each player's name runs
 * that player's search in Match Finder.
 */
export function pairRosterHTML(model, base, { links = false } = {}){
  const list = teamPairs(model, base);
  if(!list.length) return '';
  return `<div class="roster-card ts-pairs"><ul class="roster-list">${list.map(p => `
    <li><span class="ts-pair-label" title="${escapeHtml(p.full)}">${escapeHtml(p.short)}</span><span>${p.players.map(n => nameHTML(n, links)).join(' &amp; ')}</span></li>`).join('')}</ul></div>`;
}
