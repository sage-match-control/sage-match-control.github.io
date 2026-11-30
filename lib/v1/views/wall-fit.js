// Fitting a crowd wall to its screen (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.6): the
// standings wall's type is as large as it can be with nothing cut off, nothing spilling out of its box and nothing
// below the bottom of the screen. Used by apps/hub.js after every redraw and on every resize.
//
//   fitWall(boxEl, contentEl, options)  sets contentEl's font size (px) to the largest that fits boxEl, and for a grid of
//                                       tables (`.hw-grid-auto`) the number of tables to a row that allows the largest
//                                       type. Returns { fontPx, columns } (columns null without such a grid).
//
// "Fits" (wallFits) is measured, not computed: the content no taller or wider than the box, each tree pair no taller
// than its slot, and no cell, name or number wider than its own box (a long team name is one line, so it would
// otherwise be cut short with an ellipsis). The pure parts (the search, the candidate column counts) are exported for
// the unit tests.

/** Elements whose text must not be cut short: a table's cells, a team's name and a seed's name. */
const CLIPPED = 'td, th, .tm-in, .hw-seed b, .hw-table-head b';
/**
 * The width of an element's text and images as drawn, unclipped. An element cut short with an ellipsis can report
 * a scrollWidth no wider than itself, so the text is measured instead; a cell's padding counts against its room.
 */
function textWidth(el) {
  if (el.matches('td, th')) {
    const s = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width + parseFloat(s.paddingLeft || 0) + parseFloat(s.paddingRight || 0);
  }
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect().width;
}

/** Names in the playoff tree, which may take two lines but no more. */
const TWO_LINES = '.hw-box td.nm, .hw-seed b';

/**
 * Does the content fit its box at the size it has now?
 * @param {HTMLElement} box      the screen's room (fixed height)
 * @param {HTMLElement} content  what is drawn in it
 */
export function wallFits(box, content) {
  const cs = getComputedStyle(box);
  const height = box.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0);
  const width = box.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
  if (content.scrollHeight > height + 1 || content.scrollWidth > Math.min(width, content.clientWidth) + 1) return false;
  for (const pair of content.querySelectorAll('.hw-tpair')) {
    if (pair.scrollHeight > pair.clientHeight + 1) return false;
  }
  for (const cell of content.querySelectorAll(CLIPPED)) {
    // A name cut short with an ellipsis needs 2px to spare: text that ends exactly at its edge is still cut.
    const room = getComputedStyle(cell).textOverflow === 'ellipsis' ? cell.clientWidth - 2 : cell.clientWidth + 1;
    if (cell.scrollWidth > cell.clientWidth + 1 || textWidth(cell) > room) return false;
  }
  for (const name of content.querySelectorAll(TWO_LINES)) {
    const s = getComputedStyle(name);
    const text = name.getBoundingClientRect().height - parseFloat(s.paddingTop || 0) - parseFloat(s.paddingBottom || 0);
    if (text > parseFloat(s.lineHeight) * 2.3) return false;
  }
  return true;
}

/**
 * The largest size in [min, max], to `step`, for which `fits(size)` holds, assuming a smaller size fits whenever a
 * larger one does; `min` when none does.
 * @param {(size: number) => boolean} fits
 */
export function largestFitting(fits, { min, max, step = 0.5 }) {
  if (fits(max)) return max;
  let lo = min, hi = max;           // lo: fits (or the floor); hi: doesn't
  if (!fits(lo)) return min;
  while (hi - lo > step) {
    const mid = Math.round(((lo + hi) / 2) / step) * step;
    if (mid <= lo || mid >= hi) break;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

/** The numbers of tables to a row worth trying for `n` tables: around the square root, at least 1, at most n. */
export function columnCandidates(n) {
  if (n <= 1) return [1];
  const root = Math.ceil(Math.sqrt(n));
  const out = [];
  for (let c = Math.max(1, root - 1); c <= Math.min(n, root + 3); c++) out.push(c);
  return out;
}

/**
 * Sizes `content` to fit `box`. `base` is the wall's own size in px (#hubWall's font size); the result lies between
 * min × base and max × base.
 */
export function fitWall(box, content, { base, min = 0.5, max = 1.8 } = {}) {
  if (!box || !content) return { fontPx: null, columns: null };
  // Day 2's halves (a division each, side by side): each half takes its own size, so Prime's one table isn't held
  // to the size Select's tree allows.
  const halves = content.querySelectorAll(':scope > .hw-half');
  if (halves.length) {
    content.style.fontSize = '';
    const sizes = [...halves].map(half => fitWall(box, half, { base, min, max }).fontPx);
    return { fontPx: sizes, columns: null };
  }
  const set = px => { content.style.fontSize = px + 'px'; };
  const range = { min: Math.round(base * min), max: Math.round(base * max), step: 0.5 };
  const fitsAt = px => { set(px); return wallFits(box, content); };
  const grid = content.querySelector('.hw-grid-auto');
  if (!grid) {
    const px = largestFitting(fitsAt, range);
    set(px);
    return { fontPx: px, columns: null };
  }
  const n = grid.children.length;
  let best = null;
  for (const columns of columnCandidates(n)) {
    grid.setAttribute('style', `--hw-cols:${columns}`);
    const px = largestFitting(fitsAt, range);
    if (!best || px > best.fontPx) best = { fontPx: px, columns };
  }
  grid.setAttribute('style', `--hw-cols:${best.columns}`);
  set(best.fontPx);
  return best;
}
