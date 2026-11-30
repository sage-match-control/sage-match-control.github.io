// The two shapes every view uses (site-engine-spec §4.4), and the function that
// derives the second from a snapshot.
//
// Today the pages keep this state in mutable globals (MATCHES, MATCH_BY_CODE,
// UNNEEDED_GAMES, STANDINGS, dayIsLive, and in Control Center CURRENT_TYPE and
// DISPLAY). Shared code receives a DayModel (or an EventConfig) as a
// parameter instead.

import { parseCSV } from './csv.js';
import { rowsToMatches, buildMatchByCodeIndex } from './matches.js';
import { rowsToStandings } from './standings.js';
import { unneededSeriesGames } from './series.js';
import { computeDayIsLive } from './golive.js';
import { buildTeamData, buildTeamRoster } from './teams.js';

/**
 * One event, as every engine page sees it. Built by data/registry.js's
 * eventConfigFrom(registry, eventKey) from event-data/config/events.json.
 * @typedef {object} EventConfig
 * @property {string} key                       the event key, e.g. "piggleball-2026"
 * @property {"standard"|"dual-meet"|"team"} type
 * @property {string} title
 * @property {DayConfig[]} days                 in the order events.json lists them
 * @property {{ divisions?: Record<string,string>, events?: Record<string,string>,
 *              clubs?: Record<string,string> }} display
 * @property {Record<string,{full:string,short:string}>} pairs  a team event's pair labels by pair number (display.pairs, repeats numbered; the defaults without it)
 * @property {"links"|"console"|undefined} scoreEntry
 * @property {string|undefined} attendance
 * @property {"points"|"games"} teamScoring     a team event's scoring rule (events.json teamScoring; "points" without it)
 * @property {boolean} [lineupReveal]           a team event's public pages show a lineup only once its row is ticked (events.json lineupReveal)
 * @property {boolean} [headToHeadQuotient]     false: a "games" event's two teams level at 1-1 head-to-head go straight to a playoff (events.json headToHeadQuotient)
 * @property {Record<string,string>} [teamColors]  a team event's hex colour per group-stage team code (display.teamColors; {} without it)
 * @property {Record<string,string>} [teamLogos]  a team event's logo per group-stage team code, a path from the site's root (display.teamLogos; {} without it)
 * @property {Record<string,string>} [seedLabels]  a team event's placeholder per playoff side, "Rank 3" for "Br-1" (display.seedLabels; {} without it)
 * @property {Record<string, Record<string,string>>} [playoffSeats]  a standard event's labels for empty playoff seats, by category code or shape key, then slot (display.playoffSeats; {} without it)
 *
 * @typedef {object} DayConfig
 * @property {string} key                       e.g. "piggleball-day1"
 * @property {string} label                     e.g. "Oct 3"
 * @property {string|undefined} date            "YYYY-MM-DD", Asia/Manila
 * @property {string[]} facilities              facility names, in order
 */

/**
 * Match = { num, time, court, liveCourt, matchUp, t1, t1p1, t1p2, t2, t2p1,
 *           t2p2, t1Score, t2Score, played } (see matches.js), with `facility`
 * added to the day's combined list.
 *
 * One day's data, derived once per snapshot and handed to every view.
 * Built by buildDayModel(event, day, snapshot, { now, alwaysLive }).
 * @typedef {object} DayModel
 * @property {EventConfig} event
 * @property {DayConfig} day
 * @property {object|null} snapshot             the raw snapshot, null before the first load
 * @property {boolean} isLive                   computeDayIsLive, or true when alwaysLive (CC)
 * @property {object[]} matches                 every facility's matches, sorted by number
 * @property {Map<string, object[]>} matchesByFacility
 * @property {Map<string, object>} matchByCode
 * @property {Set<object>} unneededGames        series games after the decider, unneeded tiebreaker games and matches
 * @property {object[]} standings
 * @property {object|undefined} team            team-type data, team events only:
 *   { rowByCode, matchups, advancing, divisions, round2, roster, rosterByCode } (teams.js)
 */

/**
 * @param {EventConfig} event
 * @param {DayConfig} day
 * @param {object|null} snapshot  the day's published snapshot, null before the first load
 * @param {{ now?: number, alwaysLive?: boolean, hideUnshownLineups?: boolean }} [options]
 *   now         ms since the epoch: the clock's reading, passed in (a domain function never reads the clock);
 *               needed unless alwaysLive
 *   alwaysLive  true: the page always shows scores (Control Center); the day's own go-live setting is ignored
 *   hideUnshownLineups  true: a match whose lineupShown isn't true reads as lineup not set ('TBD'), as on a
 *               public page of an event with lineupReveal (events.json); Control Center leaves it off
 * @returns {DayModel}
 */
export function buildDayModel(event, day, snapshot, { now, alwaysLive = false, hideUnshownLineups = false } = {}){
  const facilities = (snapshot && snapshot.facilities) || [];
  // Each facility's own matches stay separate (matchesByFacility) so the Live
  // Matches board can group courts per facility straight from the data. Match
  // numbers and team codes are unique across a day's facilities, so the
  // combined list is just a concatenation.
  const hide = m => hideUnshownLineups && m.lineupShown !== true ? { ...m, t1p1: 'TBD', t1p2: 'TBD', t2p1: 'TBD', t2p2: 'TBD' } : m;
  const perFacility = facilities.map(f => ({ name: f.name, matches: rowsToMatches(parseCSV(f.matchesCsv)).map(hide) }));
  const matches = perFacility
    .flatMap(f => f.matches.map(m => ({ ...m, facility: f.name })))
    .sort((a, b) => a.num - b.num);
  const standings = facilities.flatMap(f => rowsToStandings(parseCSV(f.standingsCsv)));

  const model = {
    event, day, snapshot,
    isLive: alwaysLive || computeDayIsLive(day, snapshot, now),
    matches,
    matchesByFacility: new Map(perFacility.map(f => [f.name, f.matches])),
    matchByCode: buildMatchByCodeIndex(matches),
    unneededGames: unneededSeriesGames(matches, standings.map(s => s.teamCode)),
    standings,
  };
  if(event.type === 'team'){
    const { roster, byCode } = buildTeamRoster(snapshot);
    model.team = { ...buildTeamData(matches, standings, { scoring: event.teamScoring, round2: event.round2 }), roster, rosterByCode: byCode };
  }
  return model;
}
