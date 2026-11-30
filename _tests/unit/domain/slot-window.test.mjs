// The schedule board's two new modes (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.2, §6.3,
// §7.4): the slot in play, the wall's window of slots, the operator board's halves and its "Back to now" timer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScheduleData } from '../../../lib/v1/domain/schedule-grid.js';
import { slotInPlay, slotWindow, slotKey, splitCourts, backToNowState, BACK_TO_NOW_MS, scheduleWallState, stepSlot, holdSlot } from '../../../lib/v1/domain/slot-window.js';

const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
const NL = String.fromCharCode(10);
const STANDINGS = 'teamCode,teamName,bracket,division' + NL + ['PA', 'PB', 'PC', 'PD', 'A', 'B', 'C', 'D'].map(c => `${c},${c},1,`).join(NL);
const SLOTS = ['9:00 AM', '9:25 AM', '9:50 AM', '10:15 AM', '10:40 AM', '11:05 AM'];

// rows: [num, slotIndex, court, code1, code2, s1, s2]; a code1 of '-' is a spare row.
function day(rows){
  const side = c => c.slice(0, c.indexOf('_'));
  const csv = [HEADER, ...rows.map(([num, slot, court, c1, c2, s1 = '', s2 = '']) => c1 === '-'
    ? `${num},#N/A,,Not found,Not found,-,-,-,,-,-,-,`
    : `${num},${side(c1)} v ${side(c2)},,${SLOTS[slot]},Court ${court},${c1},a,b,${s1},${c2},c,d,${s2}`)].join(NL);
  return buildScheduleData({ facilities: [{ name: 'Main', matchesCsv: csv, standingsCsv: STANDINGS }] }, null, 'team').rows;
}
// A full slot of two matches at slot index i, played or not.
const slot = (i, played) => [[i * 10 + 1, i, 1, 'A_1', 'B_1', ...(played ? [11, 5] : [])], [i * 10 + 2, i, 2, 'C_1', 'D_1', ...(played ? [11, 7] : [])]];

// ---- the slot in play -------------------------------------------------------------------------------------------

test('the slot in play is the earliest slot holding a match not yet played', () => {
  const rows = day([...slot(0, true), ...slot(1, false), ...slot(2, false)]);
  assert.equal(rows[slotInPlay(rows)].slot, '9:25 AM');
});

test('a slot part played is still the slot in play', () => {
  const rows = day([...slot(0, true), [11, 1, 1, 'A_1', 'B_1', 11, 3], [12, 1, 2, 'C_1', 'D_1'], ...slot(2, false)]);
  assert.equal(rows[slotInPlay(rows)].slot, '9:25 AM');
});

test('it follows the play, not the clock: a later slot finished early does not move it, an earlier one running late holds it', () => {
  // 9:50 finished early, 9:25 still has a match on: the slot in play stays 9:25.
  const late = day([...slot(0, true), [11, 1, 1, 'A_1', 'B_1', 11, 3], [12, 1, 2, 'C_1', 'D_1'], ...slot(2, true), ...slot(3, false)]);
  assert.equal(late[slotInPlay(late)].slot, '9:25 AM');
  // Every slot to 10:15 finished: 10:40, however early or late that is.
  const early = day([...slot(0, true), ...slot(1, true), ...slot(2, true), ...slot(3, true), ...slot(4, false)]);
  assert.equal(early[slotInPlay(early)].slot, '10:40 AM');
});

test('a slot whose only unplayed rows are spares or an unneeded decider is passed over', () => {
  const rows = day([
    ...slot(0, true),
    [11, 1, 1, 'A_1', 'B_1', 11, 3], [12, 1, 2, '-'],                                 // 9:25: a spare left
    [21, 2, 1, 'PA_1', 'PB_1', 11, 4], [22, 2, 2, 'PA_2', 'PB_2', 11, 6],              // 9:50: PA v PB 2-0
    [31, 3, 1, 'PA_TB', 'PB_TB'],                                                     // 10:15: its decider, not needed
    ...slot(4, false),
  ]);
  assert.equal(rows[slotInPlay(rows)].slot, '10:40 AM');
});

test('a decider still needed (1-1) holds its slot', () => {
  const rows = day([[21, 0, 1, 'PA_1', 'PB_1', 11, 4], [22, 0, 2, 'PA_2', 'PB_2', 6, 11], [31, 1, 1, 'PA_TB', 'PB_TB'], ...slot(2, false)]);
  assert.equal(rows[slotInPlay(rows)].slot, '9:25 AM');
});

test('nothing played: the first slot; everything played: the last; no slots: -1', () => {
  const none = day([...slot(0, false), ...slot(1, false)]);
  assert.equal(slotInPlay(none), 0);
  const all = day([...slot(0, true), ...slot(1, true), ...slot(2, true)]);
  assert.equal(slotInPlay(all), 2);
  assert.equal(slotInPlay([]), -1);
});

// ---- the wall's window -----------------------------------------------------------------------------------------

const SIX = day([...slot(0, true), ...slot(1, false), ...slot(2, false), ...slot(3, false), ...slot(4, false), ...slot(5, false)]);
const shown = w => w.rows.map(r => r.slot);

test('slotKey: a slot as its 24-hour start time', () => {
  assert.deepEqual(['9:00 AM', '1:35 PM', '12:20 PM', '12:15 AM', 'TBC'].map(slotKey), ['0900', '1335', '1220', '0015', null]);
});

test('the window is the slot in play and the next three', () => {
  const w = slotWindow(SIX);
  assert.deepEqual(shown(w), ['9:25 AM', '9:50 AM', '10:15 AM', '10:40 AM']);
  assert.equal(w.start, 1);
  assert.equal(w.inPlay, 1);
});

test('fewer slots near the end of the day', () => {
  const rows = day([...slot(0, true), ...slot(1, true), ...slot(2, true), ...slot(3, true), ...slot(4, false), ...slot(5, false)]);
  assert.deepEqual(shown(slotWindow(rows)), ['10:40 AM', '11:05 AM']);
});

test('&slot= fixes the first slot shown; a time that is no slot of the day is ignored', () => {
  assert.deepEqual(shown(slotWindow(SIX, { slotParam: '1015' })), ['10:15 AM', '10:40 AM', '11:05 AM']);
  assert.deepEqual(shown(slotWindow(SIX, { slotParam: '0900' })), ['9:00 AM', '9:25 AM', '9:50 AM', '10:15 AM']);
  assert.deepEqual(shown(slotWindow(SIX, { slotParam: '1016' })), shown(slotWindow(SIX)));
  assert.deepEqual(shown(slotWindow(SIX, { slotParam: 'soon' })), shown(slotWindow(SIX)));
});

test('walls.schedule: a held slot shows that slot first; "auto" and absent follow the play', () => {
  assert.deepEqual(shown(slotWindow(SIX, { wallsSchedule: '1040' })), ['10:40 AM', '11:05 AM']);
  assert.deepEqual(shown(slotWindow(SIX, { wallsSchedule: 'auto' })), shown(slotWindow(SIX)));
  assert.deepEqual(shown(slotWindow(SIX, { wallsSchedule: null })), shown(slotWindow(SIX)));
  assert.deepEqual(shown(slotWindow(SIX, { wallsSchedule: '2359' })), shown(slotWindow(SIX)), 'a held time that is no slot is ignored');
});

test('&slot= wins over walls.schedule', () => {
  assert.deepEqual(shown(slotWindow(SIX, { slotParam: '0950', wallsSchedule: '1040' })), ['9:50 AM', '10:15 AM', '10:40 AM', '11:05 AM']);
});

// ---- the operator board's halves and its timer ---------------------------------------------------------------------

test('the halves: 18 courts split 1-9 over 10-18; an odd count puts the extra court in the top half', () => {
  const eighteen = Array.from({ length: 18 }, (_, i) => i + 1);
  assert.deepEqual(splitCourts(eighteen), [eighteen.slice(0, 9), eighteen.slice(9)]);
  assert.deepEqual(splitCourts([1, 2, 3, 4, 5]), [[1, 2, 3], [4, 5]]);
  assert.deepEqual(splitCourts([13, 14, 15, 16, 17, 18]), [[13, 14, 15], [16, 17, 18]]);
  assert.deepEqual(splitCourts([7]), [[7], []]);
});

test('"Back to now": following until the operator scrolls, the button for a minute, then back by itself', () => {
  const t0 = 1_000_000;
  assert.equal(BACK_TO_NOW_MS, 60_000);
  assert.equal(backToNowState(null, t0), 'following');
  assert.equal(backToNowState(t0, t0), 'away');
  assert.equal(backToNowState(t0, t0 + 59_999), 'away');
  assert.equal(backToNowState(t0, t0 + 60_000), 'return');
  assert.equal(backToNowState(t0, t0 + 10_000, 5_000), 'return', 'the delay can be given');
});

// ---- Mission Control's Schedule wall card (§6.5, §7.13) ------------------------------------------------------------

test('the Schedule wall card says what the walls show: on Auto the slot in play on, held a slot of the day', () => {
  assert.deepEqual(scheduleWallState(SIX, null), { held: false, start: 1, first: '9:25 AM', last: '10:40 AM' });
  assert.deepEqual(scheduleWallState(SIX, 'auto'), scheduleWallState(SIX, null));
  assert.deepEqual(scheduleWallState(SIX, '1015'), { held: true, start: 3, first: '10:15 AM', last: '11:05 AM' });
  assert.deepEqual(scheduleWallState(SIX, '2359'), scheduleWallState(SIX, null), 'a held time that is no slot: the walls follow the play');
  assert.equal(scheduleWallState([], null), null, 'a day with no slots');
});

test('◀ and ▶ from Auto start at the slot in play and hold the one before or after it', () => {
  assert.equal(stepSlot(SIX, null, -1), '0900');
  assert.equal(stepSlot(SIX, 'auto', 1), '0950');
});

test('◀ and ▶ from a held slot move the held slot one earlier or later', () => {
  assert.equal(stepSlot(SIX, '1015', -1), '0950');
  assert.equal(stepSlot(SIX, '1015', 1), '1040');
});

test("neither goes past the day's first or last slot", () => {
  assert.equal(stepSlot(SIX, '0900', -1), '0900');
  assert.equal(stepSlot(SIX, '1105', 1), '1105');
  assert.equal(stepSlot([], null, 1), null, 'a day with no slots');
});

test('Hold keeps the slots shown now: the slot in play on Auto, the held slot when held', () => {
  assert.equal(holdSlot(SIX, null), '0925');
  assert.equal(holdSlot(SIX, '1040'), '1040');
});
