// Tiebreaker matches, the team stage TB (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §4.1,
// §5.2): a match of its own between teams still level in a bracket, to 7, win by 1, coded TB-<slot>_<pair>
// (TB-B2_1 v TB-B4_1). Prime's is laid out in the workbook in advance with placeholder slots (TB-P1_ v TB-P2_),
// and is not needed (greyed, not a match left) while either slot is still a placeholder: a slot that is not a team
// code of the day's STANDINGSCSV. Choice and Select's are added only when needed, with the teams typed in from the
// start, so they are ordinary matches. A tiebreaker match counts for no team's record.
//
// Not to be confused with deciders.js's "_TB" codes (a playoff matchup's tiebreaker game, Prime's XD decider), which
// end in TB instead of starting with it.
//
// Mirrors sage-tools-api's facilityCompletion.mjs (unneededTiebreakers): _tests/unit/parity-server.test.mjs checks
// the two agree, because "matches left" here and the published completedAt would otherwise disagree.

export const TIEBREAKER_STAGE = 'TB';

const TIEBREAKER_RE = /^TB-([^_]*)/;

/** The slot of a tiebreaker code ("TB-PB_2" -> "PB", "TB-P1_" -> "P1"), or null for any other code. */
export function tiebreakerSlotOf(code){
  const m = TIEBREAKER_RE.exec(String(code || '').trim());
  return m ? m[1] : null;
}

/** @param {{ t1: string, t2: string }} m */
export function isTiebreakerMatch(m){
  return !!m && (tiebreakerSlotOf(m.t1) !== null || tiebreakerSlotOf(m.t2) !== null);
}

/**
 * The tiebreaker matches not needed: either slot still a placeholder (not one of the day's team codes). Without
 * team codes (no standings loaded), none: the rule cannot tell a placeholder from a team.
 * @param {Array<{ t1: string, t2: string }>} matches
 * @param {Iterable<string>} [teamCodes]  STANDINGSCSV's teamCode column, every facility's
 * @returns {Set<object>}  the same match objects
 */
export function unneededTiebreakers(matches, teamCodes){
  const codes = new Set(teamCodes || []);
  const out = new Set();
  if(codes.size === 0) return out;
  (matches || []).forEach(m => {
    if(!isTiebreakerMatch(m)) return;
    const a = tiebreakerSlotOf(m.t1), b = tiebreakerSlotOf(m.t2);
    if(!codes.has(a) || !codes.has(b)) out.add(m);
  });
  return out;
}
