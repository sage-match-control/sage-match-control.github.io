// A team event's second round robin (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §2.1, §4.1,
// §5.1): the Pampanga Inter-Club's Choice Round 2, the stage `RR2`. Its four brackets are fed by Round 1's
// winners: a side is `RR2-<letter>` (a placeholder, "Winner of A") until the organiser types the winner's code into
// the slot (`RR2-A3`), and events.json's `round2` says which Round 1 brackets each Round 2 bracket takes
// ({ "1": ["A", "B", "C"], ... }). A matchup's `matchUp` keeps the placeholders (`RR2-A v RR2-B`) after a team is
// typed in, so it says which slot each side holds. Round 2's standings are its own, never mixed with Round 1's.

import { baseTeamOf, groupOf, slotOf, teamNameOf } from './teams.js';

export const ROUND2_STAGE = 'RR2';

/** A matchup's two placeholder slots from its matchUp ("RR2-A v RR2-B" -> ["RR2-A", "RR2-B"]), or nulls. */
export function matchUpSlots(matchUp){
  const parts = String(matchUp || '').split(/\s+v\s+/);
  return parts.length === 2 ? [parts[0].trim(), parts[1].trim()] : [null, null];
}

/**
 * The Round 1 bracket letter a Round 2 side comes from: its placeholder's ("RR2-A" -> "A"), else its typed team's
 * Round 1 bracket, else a one-letter slot. Null when none says.
 * @param {string} side           e.g. "RR2-A3"
 * @param {Map<string, object>} rowByCode
 * @param {string|null} [placeholder]  the side's slot in its matchUp, e.g. "RR2-A"
 */
export function round2LetterOf(side, rowByCode, placeholder = null){
  const own = /^RR2-([A-Za-z])$/.exec(placeholder || '');
  if(own) return own[1].toUpperCase();
  if(baseTeamOf(side, rowByCode)){
    const g = groupOf(side, rowByCode);
    if(g !== null) return String(g);
  }
  const slot = String(slotOf(side));
  return /^[A-Za-z]$/.test(slot) ? slot.toUpperCase() : null;
}

/**
 * The Round 2 bracket (a number) a Round 1 bracket letter feeds, from events.json's round2, or null.
 * @param {string|null} letter
 * @param {Record<string, string[]>} round2
 */
export function round2BracketOfLetter(letter, round2){
  if(letter === null) return null;
  const found = Object.entries(round2 || {}).find(([, from]) => Array.isArray(from) && from.includes(letter));
  return found ? parseInt(found[0], 10) : null;
}

/**
 * The side now in a slot of a later stage ("SF-1"), found by the matchUp that names it: the slot's side, and the
 * team typed into it (its group-stage code) or null while it is still a placeholder. Null when no matchup names
 * the slot.
 * @param {object[]} matchups  buildTeamData's
 * @param {string} slot
 * @param {Map<string, object>} rowByCode
 * @returns {{ side: string, team: string|null } | null}
 */
export function slotSide(matchups, slot, rowByCode){
  for(const mu of matchups || []){
    const [a, b] = matchUpSlots(mu.matchUp);
    const side = a === slot ? mu.side1 : b === slot ? mu.side2 : null;
    if(side) return { side, team: baseTeamOf(side, rowByCode) };
  }
  return null;
}

/**
 * Round 2's brackets, in number order: each with the Round 1 brackets it takes, its seats (one row per side, in
 * the order of those letters), its matchups and the next slot its winner goes to (`SF-<n>`, §4.1) with the side
 * now in it. [] for an event without round2, or a day without Round 2 matchups.
 * A seat row: { teamCode: the side ("RR2-A3" or "RR2-A"), slot: its placeholder ("RR2-A"), letter: "A",
 *               team: the typed team's code or null, teamName: the typed team's name or '' }.
 * @param {object[]} matchups  buildTeamData's (a Round 2 matchup's `group` is its bracket number)
 * @param {Map<string, object>} rowByCode
 * @param {Record<string, string[]>} round2
 */
export function round2Brackets(matchups, rowByCode, round2){
  if(!round2 || Object.keys(round2).length === 0) return [];
  const r2 = (matchups || []).filter(mu => mu.stage === ROUND2_STAGE);
  if(!r2.length) return [];
  return Object.keys(round2).map(k => parseInt(k, 10)).sort((a, b) => a - b).map(bracket => {
    const from = round2[String(bracket)];
    const list = r2.filter(mu => mu.group === bracket);
    const seats = new Map();
    list.forEach(mu => {
      const [p1, p2] = matchUpSlots(mu.matchUp);
      [[mu.side1, p1], [mu.side2, p2]].forEach(([side, placeholder]) => {
        if(seats.has(side)) return;
        const letter = round2LetterOf(side, rowByCode, placeholder);
        seats.set(side, {
          teamCode: side,
          slot: placeholder && /^RR2-/.test(placeholder) ? placeholder : (letter ? `RR2-${letter}` : side),
          letter,
          team: baseTeamOf(side, rowByCode),
          teamName: teamNameOf(side, rowByCode) || '',
        });
      });
    });
    const order = l => { const i = from.indexOf(l); return i < 0 ? from.length : i; };
    const rows = Array.from(seats.values()).sort((a, b) => order(a.letter) - order(b.letter));
    const nextSlot = `SF-${bracket}`;
    return { bracket, from, rows, matchups: list, next: { slot: nextSlot, ...(slotSide(matchups, nextSlot, rowByCode) || { side: null, team: null }) } };
  }).filter(b => b.matchups.length > 0);
}
