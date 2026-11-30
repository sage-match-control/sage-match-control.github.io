// The schedule board's slot in play, and what follows from it (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md
// §6.2, §6.3): the crowd wall's window of slots, the operator board's two halves and its "Back to now" timer.
//
// The slot in play follows the play, never the clock: it is the earliest time slot that still holds a match being
// played or not yet started, counting only the matches Mission Control's progress counts as left
// (computeFacilityProgress in progress.js): never a spare row (the board drops those), a BYE, or a game the series
// and decider rules say will not be played (the board row's notNeeded, schedule-grid.js's markUnneededGames). Once
// every match is played it is the day's last slot. Nothing here reads the clock or the page.

import { matchByeSide } from './byes.js';
import { eventScheduleMinutes } from './progress.js';

/** How long the operator board waits after a manual scroll before it returns to the slot in play by itself. */
export const BACK_TO_NOW_MS = 60_000;

/** How many slots the crowd wall shows: the first one and the next three. */
export const WALL_SLOTS = 4;

/** A board row (schedule-grid.js) still to be played, as Mission Control's progress counts one. */
export function isLeft(m){
  if(!m || m.notNeeded) return false;
  if(m.s1 !== null && m.s2 !== null) return false;
  const bye = matchByeSide({ t1: m.c1, t1p1: m.p1a || '', t1p2: m.p1b || '', t2: m.c2, t2p1: m.p2a || '', t2p2: m.p2b || '' });
  return bye === null;
}

/**
 * The slot in play's index in a day's board rows (buildScheduleData's `rows`, in time order): the earliest slot
 * holding a match left, the last slot once none is left, -1 for a day with no slots.
 * @param {{ courts: (object|null)[], unplaced: object[] }[]} rows
 */
export function slotInPlay(rows){
  if(!rows || rows.length === 0) return -1;
  const i = rows.findIndex(r => [...r.courts, ...r.unplaced].some(isLeft));
  return i < 0 ? rows.length - 1 : i;
}

/** A slot ("1:35 PM") as its 24-hour start time ("1335"), or null when it is no time. */
export function slotKey(slot){
  const t = eventScheduleMinutes(slot);
  if(t === null) return null;
  const m = t % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
}

/** The index of the slot whose start time is `key` ("1335"), or -1. */
function indexOfKey(rows, key){
  if(typeof key !== 'string' || !/^\d{4}$/.test(key)) return -1;
  return rows.findIndex(r => slotKey(r.slot) === key);
}

/**
 * The crowd wall's slots: the first shown and the next three (fewer near the end of the day). The first is, in
 * order: the link's `&slot=` (a 24-hour start time, "1335"), the day's held setting (`walls.schedule` in the
 * snapshot: a start time, or "auto"), else the slot in play. A time that is no slot of the day is ignored.
 * @param {object[]} rows  buildScheduleData's rows
 * @param {{ slotParam?: string|null, wallsSchedule?: string|null, size?: number }} [options]
 * @returns {{ start: number, inPlay: number, rows: object[] }}
 */
export function slotWindow(rows, { slotParam = null, wallsSchedule = null, size = WALL_SLOTS } = {}){
  const inPlay = slotInPlay(rows);
  let start = indexOfKey(rows, slotParam);
  if(start < 0) start = indexOfKey(rows, wallsSchedule);
  if(start < 0) start = inPlay;
  return { start, inPlay, rows: start < 0 ? [] : rows.slice(start, start + size) };
}

/** The operator board's two halves: the first half of the court list over the second, the extra court on top. */
export function splitCourts(courts){
  const top = Math.ceil(courts.length / 2);
  return [courts.slice(0, top), courts.slice(top)];
}

/**
 * Where the operator board stands after a manual scroll: 'following' (no manual scroll, it keeps the slot in play
 * in view), 'away' (scrolled away less than `delay` ago: it shows "Back to now") or 'return' (it goes back by itself).
 * @param {number|null} lastManualScrollAt  ms, or null when the operator hasn't scrolled away
 * @param {number} now                      ms
 */
export function backToNowState(lastManualScrollAt, now, delay = BACK_TO_NOW_MS){
  if(lastManualScrollAt === null || lastManualScrollAt === undefined) return 'following';
  return now - lastManualScrollAt >= delay ? 'return' : 'away';
}
