// When a round-robin bracket is settled, so a public page may rank it (the Hub's Standings, its standings wall, and
// Match Finder's pair and team cards). Until then those keep the bracket's rows in the workbook's order, with their
// records but no rank, no tie and no tiebreak note; Control Center ranks every bracket live. A bracket is settled once
// the workbook has filled every next-round seat it feeds (the organiser has applied who goes through), or, when it
// feeds none, once every one of its matches is played. See sage-docs/docs/features/tournament-hub.md and
// technical/site-engine.md.
//
//   bracketSettled(model, where)                       a team bracket (domain/team-stages.js's bracketAdvance slots)
//   groupBracketSettled(model, key, rows, matchups)    the same for a group-stage bracket, its round read from the day
//   rrBracketSettled(model, rows, { shapeKey })        a standard or dual-meet round robin bracket (STANDINGSCSV seats)
//
// Pure functions of the DayModel (domain/model.js).

import { standingsStructure, bracketAdvance, matchupSettled, PLAYOFF_STAGES } from './team-stages.js';
import { baseTeamOf, isGroupTeamCode } from './teams.js';
import { bracketKeyOf } from './brackets.js';
import { parseCode, standingsStageKey, STAGE_ORDER, CROSS_CLUB_STAGE_KEYS } from './codes.js';
import { isEmptyStanding } from './standings.js';
import { isByeStandingRow } from './byes.js';
import { parseFrom } from './bracket.js';
import { tableProgress } from './standings-status.js';

const allSettled = (model, list) => list.length > 0 && list.every(mu => matchupSettled(model, mu));

// ---- team events -------------------------------------------------------------------------------------------------

/**
 * Whether a team bracket is settled: every next-round slot it feeds (bracketAdvance's) has a team typed into it, or,
 * when it feeds none, every one of its matchups is played. A day of neither shape (round null: a team event without
 * a second round robin or divisions) waits for every side of its first playoff stage to be typed in, or with no
 * playoffs for its matchups.
 * @param {object} model
 * @param {{ round: 'round1'|'round2'|'groups'|'eliminations'|null, bracket: string|number, division?: string|null,
 *           matchups: object[] }} where
 */
export function bracketSettled(model, { round, bracket, division = null, matchups }){
  if(round){
    const adv = bracketAdvance(model, round, bracket, division);
    return adv ? adv.slots.every(s => !!s.team) : allSettled(model, matchups);
  }
  const playoffs = (model.team.matchups || []).filter(mu => PLAYOFF_STAGES.includes(mu.stage));
  const first = PLAYOFF_STAGES.find(st => playoffs.some(mu => mu.stage === st));
  if(!first) return allSettled(model, matchups);
  const rowByCode = model.team.rowByCode;
  return playoffs.filter(mu => mu.stage === first)
    .every(mu => baseTeamOf(mu.side1, rowByCode) !== null && baseTeamOf(mu.side2, rowByCode) !== null);
}

const divisionOfRows = rows => rows.length ? ((rows[0].division || '').trim() || null) : null;

/**
 * The round a group-stage bracket plays in: 'round1' on a day of rounds, 'eliminations' or 'groups' on a day of
 * divisions (one bracket in its division, or more), null on a day of neither shape.
 * @param {object} model
 * @param {object[]} rows  the bracket's STANDINGSCSV rows
 */
export function groupRoundOf(model, rows){
  const structure = standingsStructure(model);
  if(!structure) return null;
  if(structure.kind === 'rounds') return 'round1';
  const division = divisionOfRows(rows);
  const keys = new Set(model.standings
    .filter(s => isGroupTeamCode(s.teamCode) && (division === null || (s.division || '').trim() === division))
    .map(s => bracketKeyOf(s.bracket)).filter(k => k !== null && k !== undefined));
  return keys.size === 1 ? 'eliminations' : 'groups';
}

/** bracketSettled for a group-stage bracket, from its key, its STANDINGSCSV rows and its matchups. */
export function groupBracketSettled(model, key, rows, matchups){
  return bracketSettled(model, { round: groupRoundOf(model, rows), bracket: key, division: divisionOfRows(rows), matchups });
}

// ---- standard and dual-meet events -------------------------------------------------------------------------------

const BRACKET_IN_LABEL = /\b(?:Bracket|Br)\s*([A-Za-z0-9]+)\b/i;

/**
 * Whether a standard or dual-meet round robin bracket is settled: every playoff seat it feeds has its pair in
 * STANDINGSCSV, or, when it feeds none, every one of its matches is played. The seats it feeds are the category's
 * seats the round robin fills (a workbook with match links: `from` empty; without: the first playoff stage's seats;
 * at a dual meet the club's own and the shared Bronze and Final). A seat whose label names a bracket ("Bracket 2 ·
 * #1": its `seat`, else the event's display.playoffSeats) is that bracket's alone; any other ("Best runner-up")
 * waits on every bracket of the category.
 * @param {object} model
 * @param {object[]} rows  the bracket's round robin rows
 * @param {{ shapeKey?: string|null }} [options]  the category's bracketShapeKey, for display.playoffSeats' shape labels
 */
export function rrBracketSettled(model, rows, { shapeKey = null } = {}){
  if(!rows.length) return false;
  const type = model.event.type;
  const { category, club } = parseCode(rows[0].teamCode, type);
  const brLabel = (rows[0].bracket || '').trim();
  const playoff = model.standings.filter(s => {
    const stage = standingsStageKey(s.teamCode, type);
    if(stage === 'RR' || isByeStandingRow(s)) return false;
    const p = parseCode(s.teamCode, type);
    return p.category === category && (type !== 'dual-meet' || p.club === club || CROSS_CLUB_STAGE_KEYS.includes(stage));
  });
  let fed = [];
  if(playoff.length && playoff.every(s => !!s.match)) fed = playoff.filter(s => parseFrom(s.from) === null);
  else if(playoff.length){
    const first = Math.min(...playoff.map(s => STAGE_ORDER.indexOf(standingsStageKey(s.teamCode, type))));
    fed = playoff.filter(s => STAGE_ORDER.indexOf(standingsStageKey(s.teamCode, type)) === first);
  }
  const labels = (model.event && model.event.playoffSeats) || {};
  const bracketOfSeat = s => {
    const rest = parseCode(s.teamCode, type).rest;
    const label = (s.seat || '').trim()
      || (labels[category] && labels[category][rest])
      || (shapeKey && labels[shapeKey] && labels[shapeKey][rest]) || '';
    const m = BRACKET_IN_LABEL.exec(label);
    return m ? m[1] : null;
  };
  const mine = brLabel ? fed.filter(s => { const b = bracketOfSeat(s); return b === null || b === brLabel; }) : fed;
  if(!mine.length){
    const p = tableProgress(rows, model.matches, type);
    return p.total > 0 && p.played === p.total;
  }
  return mine.every(s => !isEmptyStanding(s));
}
