// A team day of two divisions or more, as the Tournament Hub shows it (the Pampanga Inter-Club's Day 2, Select and
// Prime; sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.6): the Hub shows one division at a time
// (the Select / Prime row in its bar), so a team's name drops the division the workbook writes after it to tell two
// clubs' teams apart ("Bangers Team 1 (Select)" reads "Bangers Team 1"), and a place names the division where it
// needs one ("Select · Bracket A", "Prime").
//
// A day with one division or none (every other team day) has no divisions here: dayDivisions is [] and nothing changes.
//
// Pure functions of the DayModel (domain/model.js). The module is new, so the views and the Hub importing it are safe
// against a browser's cached copy of an existing module (sage-docs/docs/technical/site-engine.md).

/** The day's divisions in STANDINGSCSV order when it has two or more, else []. */
export function dayDivisions(model){
  const all = model && model.team && model.team.divisions ? model.team.divisions.all : [];
  return all.length >= 2 ? all.slice() : [];
}

const escapeRegExp = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A team's name without its own division in brackets at the end ("Cabalen (Prime)" in Prime reads "Cabalen"); any
 * other name, or a name that would be left empty, as it is. Case and the spaces around the brackets are ignored.
 */
export function stripDivision(name, division){
  if(!name || !division) return name;
  const stripped = String(name).replace(new RegExp(`\\s*\\(\\s*${escapeRegExp(String(division).trim())}\\s*\\)\\s*$`, 'i'), '');
  return stripped.trim() ? stripped : name;
}

/**
 * The Hub's names on a day of divisions: every team's name without its own division (stripDivision). Rewrites the
 * standings rows in place, so every view reading them (rowByCode holds the same rows) shows the shorter name; a day
 * without divisions is left as it is. Only for a model the Hub built for itself: Control Center and the boards keep
 * the workbook's names, where both divisions show side by side.
 * @returns {object} the same model
 */
export function withDivisionNames(model){
  if(dayDivisions(model).length === 0) return model;
  (model.standings || []).forEach(s => {
    const division = (s.division || '').trim();
    if(division && s.teamName) s.teamName = stripDivision(s.teamName, division);
  });
  return model;
}

/** A team's division by its code, or null. */
export function teamDivision(model, code){
  const row = code && model && model.team ? model.team.rowByCode.get(code) : null;
  const division = row ? (row.division || '').trim() : '';
  return division || null;
}

/**
 * Where a team plays, named with its division: "Select · Bracket A" for a lettered bracket, the division alone for a
 * bracket named by a word or by the division itself ("Prime"), or for none.
 */
export function divisionPlace(division, group){
  if(!division) return group === null || group === undefined || group === '' ? '' : `Bracket ${group}`;
  const g = group === null || group === undefined ? '' : String(group);
  if(!g || g === division || g.length > 1) return division;
  return `${division} · Bracket ${g}`;
}

/** A division's colour from events.json's `divisions` (EventConfig.divisionColors), or null. */
export function divisionColor(model, division){
  const colors = model && model.event && model.event.divisionColors;
  return division && colors && colors[division] ? colors[division] : null;
}

/** The matchups of one division; every matchup for a null division. */
export function matchupsOfDivision(model, division){
  const list = model && model.team ? model.team.matchups : [];
  return division ? list.filter(mu => mu.division === division) : list.slice();
}
