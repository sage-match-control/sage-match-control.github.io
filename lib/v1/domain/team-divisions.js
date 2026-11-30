// A team day's divisions (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §4.1, §5.3): the
// Pampanga Inter-Club plays Select and Prime on one day, in one workbook, under different rules, so each team says
// which it is in through STANDINGSCSV's `division` column (rowsToStandings' `division`). A day whose standings have
// no such column has no divisions, and everything here answers null for it: every past team event.

import { baseTeamOf, stageOf, slotOf } from './teams.js';

/**
 * Each team's division, which divisions each bracket's teams are in, and every division of the day.
 * @param {Array<{ teamCode: string, bracket?: string, division?: string }>} standings  rowsToStandings' rows
 * @returns {{ byCode: Map<string,string>, byBracket: Map<string, Set<string>>, all: string[] }}
 */
export function divisionsOf(standings){
  const byCode = new Map(), byBracket = new Map(), all = new Set();
  (standings || []).forEach(s => {
    const division = (s.division || '').trim();
    if(!s.teamCode || !division) return;
    byCode.set(s.teamCode, division);
    all.add(division);
    const bracket = (s.bracket || '').trim();
    if(bracket){
      if(!byBracket.has(bracket)) byBracket.set(bracket, new Set());
      byBracket.get(bracket).add(division);
    }
  });
  return { byCode, byBracket, all: [...all] };
}

/**
 * A side's division: its team's (a playoff or Round 2 side's once its team is typed in); on a day with one
 * division, that one; a placeholder's from its slot: a bracket the slot names ("QF-1A": bracket A's teams') or a
 * division's initial ("SF-S1": Select, "SF-P1": Prime). Null when none of those says, or the day has no divisions.
 * @param {string} side
 * @param {Map<string, object>} rowByCode
 * @param {ReturnType<typeof divisionsOf>} divisions
 * @returns {string|null}
 */
export function divisionOfSide(side, rowByCode, divisions){
  if(!side || !divisions || divisions.all.length === 0) return null;
  const base = baseTeamOf(side, rowByCode);
  if(base && divisions.byCode.has(base)) return divisions.byCode.get(base);
  if(divisions.byCode.has(side)) return divisions.byCode.get(side);
  if(divisions.all.length === 1) return divisions.all[0];
  if(stageOf(side) === null) return null;
  const slot = String(slotOf(side));
  const named = /^\d*([A-Za-z]+)$/.exec(slot);
  if(named){
    const inBracket = divisions.byBracket.get(named[1]) || divisions.byBracket.get(named[1].toUpperCase());
    if(inBracket && inBracket.size === 1) return [...inBracket][0];
  }
  const byInitial = divisions.all.filter(d => d[0].toUpperCase() === slot.charAt(0).toUpperCase());
  return byInitial.length === 1 ? byInitial[0] : null;
}
