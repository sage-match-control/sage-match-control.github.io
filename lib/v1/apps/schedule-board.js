// The venue schedule board: the wall display, courts across and time slots down, one card per match, with a
// court filter, a venue filter, a compact header and print/PDF sheets. Linked from nowhere public; Control
// Center's Mission Control opens it. Shows one day of an event, reads the same published snapshot the
// Hub does, and needs nothing from events.json (the court count comes from the data), except for a team
// event's labels and, on a page whose markup has #dayfilter, the event's days for its day picker.
//
// The page is a shell (site-engine-spec §4.5): its markup, its theme and one call to mountScheduleBoard.
//
// Two modes, by setting in the link (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.2, §6.3);
// without either the board is the board as it always was:
//   ?halves=1   the operator board: the courts in two halves stacked on one screen (the first half of the court
//               list over the second), each its own grid of the same time slots, scrolling together; each cell
//               its match number, pair, the two team codes, the score, each side's two players, a division's
//               stripe and, with ?staff=1, a dot when a player isn't checked in (and that player marked). The slot in play (domain/slot-window.js) is outlined in both
//               halves and kept in view; after a manual scroll "Back to now" shows, and the board goes back by
//               itself after a minute.
//   ?wall=1     the crowd wall: larger type sized from the screen, the slot in play and the next three only,
//               moving on by itself as the slot in play moves; live in the theme's live colour, finished in
//               --wall-final with "Final". Composes with ?courts=. &slot=HHMM (24-hour start time, 1335) fixes
//               the first slot shown, over the day's walls.schedule in the snapshot ("auto" or a start time).
// A printed sheet is the normal board's in either mode.
//
//   mountScheduleBoard({ eventKey, dayKey, liveBaseUrl, categoryColors, clubOrder, type })
//     eventKey         required. The event's folder in event-data
//     dayKey           required. The day the board shows (a day key from events.json); with a day picker, the
//                      day it shows when neither ?day= nor today's date names another
//     liveBaseUrl      the live Worker's wss:// address; '' turns push off for this page
//     categoryColors   { '<DIVISION><EVENT>': { short, color } }: each category's chip label and the hue that tints
//                      its cells. These are the organiser's own colours, read by eye off the colour-coded
//                      SCHEDULE tab of the source spreadsheet; nothing detects that drift
//     clubOrder        a dual meet's two club codes, [A, B]; each match's club tags take .club-a / .club-b by it
//     type             'standard' | 'dual-meet' | 'team'; where a match's category and stage come from. Without it,
//                      inferred from clubOrder as before (a dual meet with it, a standard event without). A team
//                      event's board shows each side's team name and the pair, so it also reads the event's pair
//                      labels from events.json; its categories are the brackets, keyed "G<n>", and "PO" for a playoff,
//                      "R2-<n>" for a second round robin's bracket (events.json's round2) and "TB" for a tiebreaker
//                      match. An event with division colours (events.json's divisions) marks each match of a listed
//                      division with a stripe down its left edge and a chip ("Select · A"), on screen and in print

import { loadRegistry, eventConfigFrom } from '../data/registry.js';
import { readableOn, courtsToParam, chunkBalanced, clubOf, parseCourtsParam as parseCourts, buildScheduleData as buildData } from '../domain/schedule-grid.js';
import { boardDay, localIsoDate } from '../domain/board-day.js';
import { fixtureName, CLOUD_RUN_BASE_URL } from '../platform.js';
import { createLiveChannel } from '../data/live-channel.js';
import { createOperatorSession } from '../data/operator-session.js';
import { createAttendanceStatus } from '../data/attendance-status.js';
import { isNotIn, attendanceKey } from '../domain/attendance-marks.js';
import { createPoller } from '../data/snapshot.js';
import * as Snapshot from '../data/snapshot.js';
import { escapeHtml as esc } from '../views/html.js';
import { morph } from '../views/morph.js';
import { teamMarkOf, teamMarkHTML, teamTintStyle } from '../views/team-mark.js';
import { slotInPlay, slotWindow, splitCourts, backToNowState, BACK_TO_NOW_MS } from '../domain/slot-window.js';

const KNOWN_SETTINGS = ['eventKey', 'dayKey', 'liveBaseUrl', 'categoryColors', 'clubOrder', 'type'];
const KNOWN_TYPES = ['standard', 'dual-meet', 'team'];
const FALLBACK = { short:'?', color:'#5B6B74' };
// "#RGB" -> "#RRGGBB", for readableOn (events.json allows either form).
const fullHex = c => c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c;

// Stage of the ladder, from the tail of the team code. The regexes are the ones roundKeyword() uses
// (lib/v1/domain/codes.js), so this page classifies a code exactly the way the rest of the site does.
//
// Current data only carries "1".."4" (pool), "B" and "F", but QF/SF/R16 are supported because the bracket
// generator emits them and this must not need editing the first time a bigger event runs.
//
// Order matters: SF is tested before F, and "SF_1" cannot match the F pattern anyway because that requires F
// at the start or after an underscore.
const STAGE_META = {
  RR:  { label: 'RR',     playoff: false },
  R16: { label: 'R16',    playoff: true  },
  QF:  { label: 'QF',     playoff: true  },
  SF:  { label: 'SF',     playoff: true  },
  B:   { label: 'BRONZE', playoff: true  },
  F:   { label: 'FINAL',  playoff: true  }
};

// Height/width budgets of a printed sheet are measured, not guessed. A landscape A4 at 96dpi gives ~1054px
// usable. Fitting 5 courts leaves 196px columns and truncates 87 of 504 player names — unacceptable on paper,
// where there is no hover to recover the rest. 4 balances to 3+3+3 at 328px columns with zero truncation. One
// extra sheet is a cheap price for nothing being cut off.
const PRINT_COURTS_PER_PAGE = 4;
// Time slots go on a sheet by height, not by count: a team matchup's card prints a line taller than a pair's, so a
// fixed count that fits one overflows the other, and the browser then puts the last row on a sheet of its own
// (Pampanga Day 2: 12 slots of matchups measured 730px). A landscape A4 gives ~725px usable (210mm less 2 x 9mm),
// a landscape Letter 748px; the page header (46px, 66px on Letter when a long title wraps), its margin and the
// column-head row take ~86px on A4 and ~106px on Letter, leaving ~639px for rows on either. 636 keeps 3px spare.
// A 12-hour day at 25-minute slots is ~29 rows, so this axis genuinely has to paginate too — without it the
// browser breaks a sheet mid-row.
const PRINT_ROWS_PX = 636;
// A printed card's height by its tallest side's line count, measured in Chromium with the print stylesheet: an open
// court (no lines) 20px, a pair (two names), or a matchup whose lineup is not set (team name, "Lineup TBD"), 41.6px,
// and a matchup with its lineup (team name, two players) 52.8px. Each row also takes the grid's 2px gap. Change the
// print sizes in css/schedule-board.css and these change with them.
const PRINT_CARD_PX = [20, 20, 41.6, 52.8];
const PRINT_ROW_GAP_PX = 2;

// `list` in order, cut into as few runs as fit `budget` by `heightOf`, the runs as even as that count allows (the
// smallest cap that still gives that count, found by bisection), so a day does not end on a sheet of one row. An item
// taller than the budget gets a run of its own.
function chunkByHeight(list, heightOf, budget){
  if(list.length === 0) return [];
  const h = list.map(heightOf);
  const pack = cap => {
    const out = [];
    let run = [], sum = 0;
    list.forEach((item, i) => {
      if(run.length && sum + h[i] > cap){ out.push(run); run = []; sum = 0; }
      run.push(item); sum += h[i];
    });
    out.push(run);
    return out;
  };
  const count = pack(budget).length;
  let lo = Math.min(Math.max(...h), budget), hi = budget;
  while(hi - lo > 0.5){
    const mid = (lo + hi) / 2;
    if(pack(mid).length <= count) hi = mid; else lo = mid;
  }
  return pack(hi);
}

// The SAGE landscape logo heads every printed sheet: navy and green on a transparent ground, cropped to the
// artwork. Its height is an attribute as well as CSS, so a sheet printed against a stale cached stylesheet still
// gets a header-sized logo rather than the image at its natural size.
const PRINT_LOGO_SRC = '/assets/logo-landscape.png';
const PRINT_LOGO_HTML = `<img class="print-logo" src="${PRINT_LOGO_SRC}" alt="S.A.G.E. Match Control Experts" height="30">`;

export async function mountScheduleBoard(settings = {}){
  for(const name of Object.keys(settings)){
    if(!KNOWN_SETTINGS.includes(name)){
      console.error(`mountScheduleBoard: unknown setting "${name}" (known: ${KNOWN_SETTINGS.join(', ')})`);
      return;
    }
  }
  const { eventKey, dayKey, liveBaseUrl = '', categoryColors = {}, clubOrder = null, type = null } = settings;
  if(!eventKey || !dayKey){
    console.error('mountScheduleBoard: the settings "eventKey" and "dayKey" are required');
    return;
  }
  if(type !== null && !KNOWN_TYPES.includes(type)){
    console.error(`mountScheduleBoard: unknown type "${type}" (known: ${KNOWN_TYPES.join(', ')})`);
    return;
  }
  // Where the category sits in a team code: "<CATEGORY>_<REST>" or "<CLUB>_<CATEGORY>_<REST>"; a team event has none.
  const EVENT_TYPE = type || (clubOrder ? 'dual-meet' : 'standard');
  const teamEvent = EVENT_TYPE === 'team';
  let pairs, teamColors, seedLabels, lineupReveal;   // a team event's pair labels, team colours, playoff placeholders and lineup switch, read from events.json before the first load (below)
  let round2, divisionColors;                        // a team event's second round robin and its colour per division, read with them
  let teamLogos;                                     // a team event's logo per team (display.teamLogos), read with them
  // The two modes (header): the crowd wall wins if a link asks for both.
  const modeParams = new URLSearchParams(location.search);
  const wallMode = modeParams.get("wall") === "1";
  const halvesMode = !wallMode && modeParams.get("halves") === "1";
  const slotParam = modeParams.get("slot");
  if(wallMode) document.body.classList.add("board-wall");
  // The day this board shows: the page's DAY_KEY, unless its day picker (below) chooses another.
  let shownDay = dayKey;

  // Local testing only: on localhost, ?fixture=<name> reads /_fixtures/<event>/<name>.json instead of the
  // published snapshot (lib/v1/platform.js). Inert on the live site.
  const FIXTURE = fixtureName();

  const liveChannel = createLiveChannel({
    baseUrl: liveBaseUrl,
    enabled: !!liveBaseUrl && !FIXTURE,
    onSnapshot: () => loadSchedule(false),
  });

  // A bracket the page lists no colour for (G<n>) still gets a chip: "BR <n>" in the neutral hue; so do a second
  // round robin's bracket (R2-<n>: "R2 <n>") and a tiebreaker match (TB: "Tiebreaker").
  const meta = c => {
    if(categoryColors[c]) return categoryColors[c];
    const bracket = /^G(\d+)$/.exec(c);
    if(bracket) return { short: 'BR ' + bracket[1], color: FALLBACK.color };
    const round2Bracket = /^R2-(\d+)$/.exec(c);
    if(round2Bracket) return { short: 'R2 ' + round2Bracket[1], color: FALLBACK.color };
    return c === 'TB' ? { short: 'Tiebreaker', color: FALLBACK.color } : FALLBACK;
  };
  const byId = id => document.getElementById(id);
  const titleHTML = (document.querySelector('.bezel h1') || {}).innerHTML || '';

  // Which fill each club's tag gets. The index decides the .club-a / .club-b class, so the colours follow the
  // configured club order instead of being hardcoded to one event's club codes. Anything unrecognised falls
  // back to .club-x rather than rendering an unstyled tag.
  const clubClass = code => {
    const i = clubOrder.indexOf(clubOf(code));
    return i === 0 ? 'club-a' : i === 1 ? 'club-b' : 'club-x';
  };

  function ladderStageOf(code){
    const m = String(code).match(clubOrder ? /^[A-Z]+_[A-Z]+_(.+)$/ : /^[A-Z0-9]+_(.+)$/);
    const rest = m ? m[1] : '';
    if(/^\d+$/.test(rest)) return 'RR';           // plain pool number
    if(/(^|_)R16(_|\d|$)/.test(rest)) return 'R16';
    if(/(^|_)QF(_|\d|$)/.test(rest))  return 'QF';
    if(/(^|_)SF(_|\d|$)/.test(rest))  return 'SF';
    if(/(^|_)F(_|\d|$)/.test(rest))   return 'F';
    if(/(^|_)B(_|\d|$)/.test(rest))   return 'B';
    return 'RR';                                   // unrecognised -> pool, as standingsStageKey does
  }

  // staff: the staff view's attendance index, or null (the public board). A name not checked in gets an extra class.
  function nameHTML(n, codeFallback, staff = null){
    return n
      ? `<span class="fo-name${staff && isNotIn(staff, n) ? ' att-not-in' : ''}">${esc(n)}</span>`
      : `<span class="fo-name unknown">${esc(codeFallback)}</span>`;
  }

  // One side of a team event's face-off: the team name, then the pair. A lineup that isn't set yet leaves the
  // player cells empty or holding the side's own code, so either reads "Lineup TBD" rather than a raw code.
  // A team with a colour in events.json (display.teamColors) gets its mark, colour and shape, before its name; a team
  // with a logo (display.teamLogos) gets its logo there instead.
  function teamSideNamesHTML(team, code, a, b, mark){
    const unset = !a || a === code;
    return `<span class="fo-team">${teamMarkHTML(mark)}${esc(team)}</span>` +
      (unset ? `<span class="fo-name unknown">Lineup TBD</span>` : nameHTML(a, code) + nameHTML(b, ' '));
  }

  // The lines a match's card prints on its taller side, for the printed sheets' height budget (PRINT_CARD_PX): none
  // for an open court, a pair's two names, a matchup's team name and its pair or "Lineup TBD". Mirrors cellHTML.
  function printLines(m){
    if(!m) return 0;
    if(!teamEvent) return 2;
    const set = (a, code) => !!a && a !== code;
    return set(m.p1a, m.c1) || set(m.p2a, m.c2) ? 3 : 2;
  }

  function cellHTML(m, staff = null, wall = false){
    if(!m) return `<div class="cell empty">Open</div>`;
    const cm = meta(m.cat);
    // Stage is read from team 1; both sides of a match are always the same stage. A team day's rows carry it.
    const sm = STAGE_META[teamEvent ? m.stage : ladderStageOf(m.c1)] || STAGE_META.RR;
    const live = !!m.liveCourt;
    const done = m.s1 !== null && m.s2 !== null;
    const w1 = done && m.s1 > m.s2, w2 = done && m.s2 > m.s1;
    // A team event whose teams have colours tints the card from one team's colour to the other's.
    const mark1 = teamEvent ? teamMarkOf(teamColors, m.base1, teamLogos) : null;
    const mark2 = teamEvent ? teamMarkOf(teamColors, m.base2, teamLogos) : null;
    const tint = teamTintStyle(mark1, mark2);
    // A division the event colours (events.json's divisions): a stripe down the left edge and a chip, which names
    // the bracket too ("Select · A"), so it takes the bracket chip's place; the cell's tint and the legend still
    // key the bracket. A match of such a division that isn't needed (a Prime decider at 2-0) says so in words,
    // on screen and on paper.
    const divColor = teamEvent && m.division && divisionColors ? divisionColors[m.division] || null : null;
    const divStyle = divColor ? `;--div:${divColor};--div-text:${readableOn(fullHex(divColor))}` : '';
    // Staff view: only a match still to be played is marked, and not a team event's (D18).
    const marks = staff && !teamEvent && !done && !m.notNeeded ? staff : null;
    const notIn = marks ? new Set([m.p1a, m.p1b, m.p2a, m.p2b].filter(n => isNotIn(marks, n)).map(attendanceKey)).size : 0;

    const centre = m.notNeeded && divColor
      ? `<div class="fo-not-needed">Not needed</div>`
      : done
      ? `<div class="fo-score"><span class="${w2?'lose':''}">${m.s1}</span><span class="sep">:</span><span class="${w1?'lose':''}">${m.s2}</span></div>`
      : `<div class="fo-vs">VS</div>`;

    return `
  <div class="cell ${m.notNeeded?'not-needed':(live?'live':(done?'done':''))}${teamEvent?' team':''}${tint?' team-tint':''}${divColor?' div':''}"${m.notNeeded?' title="Not needed"':''} style="--cat:${cm.color};--cat-text:${readableOn(cm.color)}${tint?';'+tint:''}${divStyle}">
    <div class="cell-top">
      <span class="cell-num">#${m.num}</span>
      ${divColor ? `<span class="cell-div">${esc(m.divisionLabel)}</span>` : `<span class="cell-cat">${cm.short}</span>`}
      <span class="cell-stage${sm.playoff ? ' playoff' : ''}">${sm.label}</span>
      ${notIn > 0 ? `<span class="cell-notin">${notIn} not in</span>` : ''}
      ${teamEvent && m.pair ? `<span class="cell-pair">${esc(m.pair)}</span>` : ''}
      ${live?`<span class="cell-live"><span class="dot"></span>Court ${esc(m.liveCourt)}</span>`:''}
      ${wall && done && !m.notNeeded ? `<span class="cell-final">Final</span>` : ''}
    </div>
    <div class="faceoff">
      <div class="fo-side">
        ${clubOrder && !teamEvent ? `<span class="fo-club ${clubClass(m.c1)}">${esc(clubOf(m.c1))}</span>` : ''}<span class="fo-names">${teamEvent ? teamSideNamesHTML(m.team1, m.c1, m.p1a, m.p1b, mark1) : nameHTML(m.p1a, m.c1, marks) + nameHTML(m.p1b, ' ', marks)}</span>
      </div>
      <div class="fo-center">${centre}</div>
      <div class="fo-side right">
        ${clubOrder && !teamEvent ? `<span class="fo-club ${clubClass(m.c2)}">${esc(clubOf(m.c2))}</span>` : ''}<span class="fo-names">${teamEvent ? teamSideNamesHTML(m.team2, m.c2, m.p2a, m.p2b, mark2) : nameHTML(m.p2a, m.c2, marks) + nameHTML(m.p2b, ' ', marks)}</span>
      </div>
    </div>
  </div>`;
  }

  // The operator board's cell (?halves=1): the match number, the pair, the two team codes and the score, each side's
  // two players under its code (a player not checked in marked in the staff view), coloured
  // by state, with a division's stripe, and in the staff view a dot when a player isn't checked in (a team
  // event's too: the desk needs it).
  function halfCellHTML(m, staff = null, now = false){
    if(!m) return `<div class="cell empty${now ? ' slot-now' : ''}">Open</div>`;
    const cm = meta(m.cat);
    const live = !!m.liveCourt;
    const done = m.s1 !== null && m.s2 !== null;
    const divColor = teamEvent && m.division && divisionColors ? divisionColors[m.division] || null : null;
    const marks = staff && !done && !m.notNeeded ? staff : null;
    const notIn = marks ? [m.p1a, m.p1b, m.p2a, m.p2b].some(n => isNotIn(marks, n)) : false;
    const code = c => esc(String(c).split('_')[0]);
    const mid = done ? `<span class="hc-mid">${m.s1}–${m.s2}</span>` : `<span class="hc-mid vs">${m.notNeeded ? 'Not needed' : 'vs'}</span>`;
    // Each side's two players under its code; a lineup not set yet reads "Lineup TBD", a player not checked in is marked.
    const players = (a, b, c) => a && a !== c && !/_/.test(a)
      ? [a, b].filter(Boolean).map(n => `<span class="hc-pl${marks && isNotIn(marks, n) ? ' att-not-in' : ''}">${esc(n)}</span>`).join('')
      : '<span class="hc-pl unknown">Lineup TBD</span>';
    return `<div class="cell half-cell ${m.notNeeded?'not-needed':(live?'live':(done?'done':''))}${divColor?' div':''}${now?' slot-now':''}"${m.notNeeded?' title="Not needed"':''} style="--cat:${cm.color};--cat-text:${readableOn(cm.color)}${divColor ? `;--div:${divColor}` : ''}">
    <div class="hc-top"><span class="cell-num">#${m.num}</span>${teamEvent && m.pair ? `<span class="cell-pair">${esc(m.pair)}</span>` : `<span class="cell-cat">${cm.short}</span>`}${live ? `<span class="cell-live"><span class="dot"></span>${esc(m.liveCourt)}</span>` : ''}${notIn ? '<span class="hc-notin" title="A player is not checked in"></span>' : ''}</div>
    <div class="hc-codes"><span class="hc-code">${code(m.c1)}</span>${mid}<span class="hc-code right">${code(m.c2)}</span></div>
    <div class="hc-names"><span class="hc-side">${players(m.p1a, m.p1b, m.c1)}</span><span class="hc-side right">${players(m.p2a, m.p2b, m.c2)}</span></div>
  </div>`;
  }

  // ---------- COURT FILTER STATE ----------
  // Held in the URL (?courts=1-5 or ?courts=1,2,7) rather than only in memory, so each wall screen can be
  // bookmarked to its own range and returns to it after a refresh or power cycle with nobody touching the machine.
  let DATA = null;
  let SNAPSHOT = null;                 // last good snapshot, so switching venue needs no fetch
  let visibleCourts = null;            // Set of court numbers; null = all of DATA.courtList

  // Venue to narrow the board to, or null for every venue. Held in the URL (?venue=PCPH%20Annex) for the same
  // reason as ?courts: a screen at each venue boots straight into its own board. A name the data doesn't have
  // shows every venue, and stays in the URL until someone picks from the filter.
  let venue = new URLSearchParams(location.search).get("venue");

  // Every court this view can show: the whole day's, or one venue's.
  const allCourts = () => new Set(DATA.courtList);

  const parseCourtsParam = courtList => parseCourts(new URLSearchParams(location.search).get("courts"), courtList);

  let compact = new URLSearchParams(location.search).get("compact") === "1";

  // Staff view (mission-control-layout-spec §11): ?staff=1, and only with a sign-in from an open Control Center
  // tab in this browser. Without one the board is the public board, unchanged (D24). Never printed (D26).
  const staffAsked = new URLSearchParams(location.search).get("staff") === "1";
  let staffToken = null;        // in memory only (D23)
  let attStatus = null;
  let staffExpiry = null;       // the timer that ends the staff view when the sign-in expires

  // The sub line has two forms. Expanded carries the operator detail (slots and which courts this screen is
  // showing); collapsed keeps only what a spectator needs — the date and how many matches are on this board.
  // Both are computed in renderGrid and re-painted whenever the toggle flips.
  // The crowd wall (?wall=1) has one form of its own, as the Hub's walls head theirs: the wall's name, then which courts
  // this screen shows.
  let subFull = "", subCompact = "", wallSub = "";
  function paintSub(){
    const el = byId("sub");
    if(!el) return;
    if(wallMode) el.innerHTML = wallSub;
    else el.textContent = compact ? subCompact : subFull;
  }

  function syncUrl(){
    const p = DATA ? courtsToParam(visibleCourts, DATA.courtList) : null;
    const url = new URL(location.href);
    if(p) url.searchParams.set("courts", p); else url.searchParams.delete("courts");
    if(DATA && DATA.venue) url.searchParams.set("venue", DATA.venue);
    else if(DATA) url.searchParams.delete("venue");
    if(compact) url.searchParams.set("compact", "1"); else url.searchParams.delete("compact");
    if(staffAsked) url.searchParams.set("staff", "1");
    history.replaceState(null, "", url);
  }

  // Collapsed state rides in the URL alongside ?courts, so a wall screen can be bookmarked to boot straight into
  // the stripped-down header.
  function applyCompact(){
    const bar = document.querySelector(".bezel");
    const btn = byId("bezelToggle");
    bar.classList.toggle("compact", compact);
    btn.setAttribute("aria-expanded", String(!compact));
    btn.title = compact ? "Show header details" : "Hide header details";
    paintSub();
  }

  byId("bezelToggle").addEventListener("click", () => {
    compact = !compact;
    applyCompact();
    syncUrl();
    if(wallMode && DATA) renderGrid();   // the wall's type is sized from the room the header leaves
  });

  // ---------- EXPORT (print / PDF) ----------
  // Print rather than a canvas render: the board is far too wide for one sheet, and pagination is the whole
  // requirement. The browser already does page breaking, page size and DPI properly, and "Save as PDF" is built
  // into every print dialog. A hand-drawn canvas would mean re-implementing every cell in Canvas 2D and chunking
  // pages by hand, and that copy would drift from the CSS the moment either changed.
  function buildPrintPages(){
    const shown = [...(visibleCourts || allCourts())].sort((a, b) => a - b);

    // Two-dimensional: courts across, time slots down. Either axis alone can overflow a sheet — 9 courts is too
    // wide, a 12-hour day too tall — so both are chunked and the pages are the cross product. Courts are the
    // outer loop so one court group's whole day stays on consecutive sheets.
    // A row is as tall as its tallest card among the courts printed, so every court group shares the same time
    // windows.
    const courtGroups = chunkBalanced(shown, PRINT_COURTS_PER_PAGE);
    const rowPx = row => PRINT_ROW_GAP_PX + Math.max(...shown.map(c => PRINT_CARD_PX[printLines(row.courts[c - 1])]));
    const slotGroups  = chunkByHeight(DATA.rows, rowPx, PRINT_ROWS_PX);

    const sheets = [];
    courtGroups.forEach(courts => {
      slotGroups.forEach(rows => sheets.push({ courts, rows }));
    });

    const courtLabel = c => c.length === 1 ? `Court ${c[0]}` : `Courts ${c[0]}–${c[c.length - 1]}`;
    // Only worth naming a time window when the day is actually split.
    const timeLabel = rows => slotGroups.length === 1
      ? "" : ` &middot; ${esc(rows[0].slot)}–${esc(rows[rows.length - 1].slot)}`;

    byId("printRoot").innerHTML = sheets.map((s, i) => `
    <section class="print-page">
      <div class="print-head">
        <div class="print-head-left">
          ${PRINT_LOGO_HTML}
          <span class="print-title">${titleHTML}</span>
        </div>
        <div class="print-head-right">
          <span class="print-scope">${DATA.venue ? esc(DATA.venue) + " &middot; " : ""}${courtLabel(s.courts)}${timeLabel(s.rows)}</span>
          <span class="print-meta">${esc(DATA.label)} &middot; ${DATA.matchCount} matches &middot; page ${i + 1} of ${sheets.length}</span>
        </div>
      </div>
      <div class="sched-grid print-grid" style="--cols:${s.courts.length}">${gridHTML(s.courts, s.rows)}</div>
    </section>`).join("");
  }

  // The logo is fetched once at mount, so it is already in the cache when a sheet is built. The button also
  // waits for it before opening the dialog (the print snapshot does not wait for images), for 3 s at most; a logo
  // that fails to load prints its alt text rather than holding up the print.
  const printLogo = new Image();
  printLogo.src = PRINT_LOGO_SRC;
  const printLogoReady = Promise.race([
    printLogo.decode().catch(() => {}),
    new Promise(resolve => setTimeout(resolve, 3000))
  ]);

  byId("exportBtn").addEventListener("click", async () => {
    if(!DATA) return;
    await printLogoReady;
    buildPrintPages();
    window.print();
  });

  // Rebuild on a print triggered outside our button (Ctrl+P, or the dialog being reopened) so the sheet always
  // reflects the current filter. This path cannot wait, so it relies on the logo fetched at mount.
  window.addEventListener("beforeprint", () => { if(DATA) buildPrintPages(); });

  function renderVenueFilter(){
    const el = byId("venuefilter");
    el.hidden = DATA.venues.length < 2;
    if(el.hidden){ el.innerHTML = ""; return; }
    let html = `<span class="cf-label">Venue</span>`;
    html += `<button class="cf-btn all ${DATA.venue ? "" : "on"}" data-venue="">All</button>`;
    DATA.venues.forEach(v => {
      html += `<button class="cf-btn ${DATA.venue === v ? "on" : ""}" data-venue="${esc(v)}">${esc(v)}</button>`;
    });
    el.innerHTML = html;
  }

  function renderFilter(){
    const list = DATA.courtList;
    const showing = visibleCourts || allCourts();
    const allOn = showing.size === list.length;
    let html = `<span class="cf-label">Courts</span>`;
    html += `<button class="cf-btn all ${allOn ? "on" : ""}" data-all="1">All</button>`;
    list.forEach(c => {
      html += `<button class="cf-btn ${showing.has(c) ? "on" : ""}" data-court="${c}">${c}</button>`;
    });
    byId("courtfilter").innerHTML = html;
  }

  function renderGrid(){
    const list = DATA.courtList;
    const shown = [...(visibleCourts || allCourts())].sort((a, b) => a - b);
    const rows = DATA.rows;
    const grid = byId("grid");
    // The operator board's halves set their own column count (renderHalves). Every court's count here, even for a
    // moment, packs a half into fewer rows, and the browser cuts its scroll position down to fit before renderHalves
    // reads it to keep it.
    if(!halvesMode) grid.style.setProperty("--cols", shown.length);

    // The legend keys what is actually on screen, so it follows the filter.
    const inView = m => m && shown.includes(m.court);
    const cats = [...new Set(rows.flatMap(r => r.courts.filter(inView).map(m => m.cat)))];
    const scope = shown.length === list.length
      ? "all courts"
      : "courts " + courtsToParam(new Set(shown), list);
    const where = DATA.venue ? `${DATA.venue} · ` : "";

    // Match count covers the venue this board is set to (or the whole day), not the court filter; it is the
    // scope ("courts 1-5") that says what this particular screen is showing. Counting only visible courts would
    // make the same label mean different things on the two halves of a split-screen setup. It also includes any
    // unplaced (overflow) matches, not just the ones that landed in a visible cell.
    subFull = `${DATA.label} · ${where}${DATA.matchCount} matches · ${rows.length} slots · ${scope}`;
    subCompact = `${DATA.label} · ${where}${DATA.matchCount} matches`;
    const wallScope = shown.length === list.length ? "All courts"
      : shown.length === 1 ? `Court ${shown[0]}`
      : "Courts " + courtsToParam(new Set(shown), list).replace(/-/g, "–").replace(/,/g, ", ");
    wallSub = `<b class="wall-title">Schedule</b><span class="wall-scope">${esc(wallScope)}</span>`;
    paintSub();
    byId("legend").innerHTML = cats.map(c =>
      `<span class="legend-item"><span class="legend-swatch" style="background:${meta(c).color}"></span>${meta(c).short}</span>`
    ).join("");

    if(wallMode){ renderWall(shown); return; }
    if(halvesMode){ renderHalves(shown); return; }
    morph(grid, gridHTML(shown, DATA.rows, staffIndex()));
  }

  // ---------- THE CROWD WALL (?wall=1) ----------
  // The slot in play and the next three (or from &slot=, or the day's held walls.schedule), redrawn with every
  // snapshot, so it moves on as the play does. Type is sized from the screen: as large as both each column's
  // width and the four slots' share of the height allow, between 16 and 40px, with the two teams side by side
  // or, where the columns are narrow (12 courts on one screen), one over the other, whichever reads larger.
  function renderWall(shown){
    const grid = byId("grid");
    const held = SNAPSHOT && SNAPSHOT.walls && typeof SNAPSHOT.walls.schedule === "string" ? SNAPSHOT.walls.schedule : null;
    const win = slotWindow(DATA.rows, { slotParam, wallsSchedule: held });
    const wrap = document.querySelector(".grid-wrap");
    const col = (window.innerWidth - 100) / Math.max(1, shown.length);
    const height = wrap ? wrap.clientHeight : window.innerHeight;
    const side = Math.min(col / 22, height / 26), stacked = Math.min(col / 12, height / 44);
    const fs = Math.round(Math.max(16, Math.min(40, Math.max(side, stacked))));
    grid.setAttribute("style", `--cols:${shown.length};--wall-fs:${fs}px`);
    grid.classList.toggle("wall-stacked", stacked > side);
    morph(grid, gridHTML(shown, win.rows, null, { wall: true }));
  }
  if(wallMode) window.addEventListener("resize", () => { if(DATA) renderGrid(); });

  // ---------- THE OPERATOR BOARD (?halves=1) ----------
  // Two grids in one .grid-wrap, each scrolling, kept at one scroll position. The slot in play is outlined in
  // both and kept in view; a manual scroll shows "Back to now", and a minute after the last one the board
  // returns by itself (domain/slot-window.js's backToNowState).
  let lastManualScroll = null;
  let backTimer = null;
  let scrollingByBoard = 0;           // > 0 while the board itself is scrolling, so that isn't a manual scroll
  let halves = null;                  // { top, bottom, grid2, button }
  function setupHalves(){
    const wrap = document.querySelector(".grid-wrap");
    const grid = byId("grid");
    wrap.classList.add("halves");
    const top = document.createElement("div"); top.className = "half"; top.id = "halfTop";
    const bottom = document.createElement("div"); bottom.className = "half"; bottom.id = "halfBottom";
    const grid2 = document.createElement("div"); grid2.className = "sched-grid"; grid2.id = "grid2";
    wrap.insertBefore(top, grid); top.appendChild(grid);
    wrap.insertBefore(bottom, top.nextSibling); bottom.appendChild(grid2);
    const button = document.createElement("button");
    button.type = "button"; button.className = "back-to-now"; button.id = "backToNow"; button.hidden = true;
    button.textContent = "Back to now";
    wrap.appendChild(button);
    button.addEventListener("click", () => returnToNow());
    const follow = from => () => {
      // Whose scroll this is is decided before the other half is moved: moving it counts as the board's own scroll,
      // and asking after that would take every manual scroll for the board's.
      const byBoard = scrollingByBoard > 0;
      const other = from === top ? bottom : top;
      if(other.scrollTop !== from.scrollTop){ scrollingByBoard++; other.scrollTop = from.scrollTop; requestAnimationFrame(() => { scrollingByBoard--; }); }
      if(byBoard) return;
      lastManualScroll = Date.now();
      button.hidden = false;
      clearTimeout(backTimer);
      backTimer = setTimeout(checkBack, BACK_TO_NOW_MS);
    };
    top.addEventListener("scroll", follow(top));
    bottom.addEventListener("scroll", follow(bottom));
    halves = { top, bottom, grid2, button };
  }
  function checkBack(){
    if(backToNowState(lastManualScroll, Date.now()) === "return") returnToNow();
  }
  function returnToNow(){
    lastManualScroll = null;
    clearTimeout(backTimer);
    if(halves) halves.button.hidden = true;
    scrollToNow();
  }
  // Puts the slot in play's row at the top of both halves, under the column heads.
  function scrollToNow(){
    if(!halves) return;
    const row = halves.top.querySelector(".time-cell.slot-now");
    const head = halves.top.querySelector(".col-head");
    if(!row) return;
    const y = Math.max(0, row.offsetTop - (head ? head.offsetHeight : 0) - 8);
    scrollingByBoard++;
    halves.top.scrollTop = y;
    halves.bottom.scrollTop = y;
    requestAnimationFrame(() => requestAnimationFrame(() => { scrollingByBoard--; }));
  }
  function renderHalves(shown){
    if(!halves) setupHalves();
    const [first, second] = splitCourts(shown);
    const now = slotInPlay(DATA.rows);
    const staff = staffIndex();
    const half = courts => {
      let html = `<div class="corner"></div>`;
      courts.forEach(c => { html += `<div class="col-head"><span class="ch-label">Court</span><span class="ch-num">${c}</span></div>`; });
      DATA.rows.forEach((row, i) => {
        html += `<div class="time-cell${i === now ? ' slot-now' : ''}"><span class="tc-time">${esc(row.slot)}</span></div>`;
        courts.forEach(c => { html += halfCellHTML(row.courts[c - 1], staff, i === now); });
      });
      return html;
    };
    const grid = byId("grid");
    const keep = halves.top.scrollTop;
    // Both halves keep the same column count, so a court sits over the court of the same column below.
    const cols = Math.max(first.length, second.length, 1);
    grid.style.setProperty("--cols", cols);
    halves.grid2.style.setProperty("--cols", cols);
    morph(grid, half(first));
    morph(halves.grid2, half(second));
    halves.bottom.hidden = second.length === 0;
    const state = backToNowState(lastManualScroll, Date.now());
    if(state === "away"){ scrollingByBoard++; halves.top.scrollTop = keep; halves.bottom.scrollTop = keep; requestAnimationFrame(() => { scrollingByBoard--; }); }
    else returnToNow();
  }

  // Everything that depends on DATA, redrawn together. A venue with nothing published yet gets a message rather
  // than an empty grid.
  function renderBoard(){
    applyCompact();
    renderVenueFilter();
    renderFilter();
    renderGrid();
    if(DATA.matchCount === 0) showBoardMessage(`No matches at ${esc(DATA.venue)} yet.`);
    else hideBoardMessage();
  }

  // Grid markup for an arbitrary set of courts. Shared by the live board and by each printed page, so the export
  // can never drift from what is on screen — there is exactly one implementation of a cell and a row.
  function gridHTML(shown, rows = DATA.rows, staff = null, { wall = false } = {}){
    let html = `<div class="corner"></div>`;
    shown.forEach(c => {
      html += `<div class="col-head"><span class="ch-label">Court</span><span class="ch-num">${c}</span></div>`;
    });
    rows.forEach(row => {
      // Only warn about overflow this view can actually show.
      const un = row.unplaced.filter(m => m.court == null || shown.includes(m.court));
      const warn = un.length
        ? `<span class="tc-warn" title="No free court: #${un.map(m => m.num).join(", #")}">+${un.length}</span>`
        : "";
      html += `<div class="time-cell"><span class="tc-time">${esc(row.slot)}</span>${warn}</div>`;
      shown.forEach(c => { html += cellHTML(row.courts[c - 1], staff, wall); });
    });
    return html;
  }

  byId("courtfilter").addEventListener("click", e => {
    const btn = e.target.closest(".cf-btn");
    if(!btn || !DATA) return;
    if(btn.dataset.all){
      visibleCourts = null;
    } else {
      const c = +btn.dataset.court;
      const set = new Set(visibleCourts || allCourts());
      if(set.has(c)) set.delete(c); else set.add(c);
      if(set.size === 0) set.add(c);          // never leave a blank board
      visibleCourts = set.size === DATA.courtList.length ? null : set;
    }
    syncUrl(); renderFilter(); renderGrid();
  });

  byId("venuefilter").addEventListener("click", e => {
    const btn = e.target.closest(".cf-btn");
    if(!btn || !SNAPSHOT) return;
    const next = btn.dataset.venue || null;
    if(next === DATA.venue) return;
    venue = next;
    visibleCourts = null;          // one venue's court selection means nothing at another
    DATA = buildScheduleData(SNAPSHOT, venue);
    syncUrl();
    renderBoard();
    document.querySelector(".grid-wrap").scrollTop = 0;
  });

  // ============================================================================
  // LIVE DATA — CSV parsing and court assignment (spec §5)
  // ============================================================================

  function buildScheduleData(snapshot, venueName){ return buildData(snapshot, venueName, EVENT_TYPE, { pairs, seedLabels, hideUnshownLineups: !!lineupReveal, round2 }); }

  function fetchDaySnapshot(){
    return Snapshot.fetchDaySnapshot(eventKey, shownDay, { liveChannel, fixture: FIXTURE });
  }

  function showBoardMessage(html){
    const grid = byId("grid");
    const msg = byId("boardMsg");
    grid.style.display = "none";
    if(halves) halves.grid2.style.display = "none";
    msg.style.display = "flex";
    msg.innerHTML = html;
  }
  function hideBoardMessage(){
    byId("grid").style.display = "";
    if(halves) halves.grid2.style.display = "";
    byId("boardMsg").style.display = "none";
  }

  async function loadSchedule(isInitial){
    const wrap = document.querySelector(".grid-wrap");
    const savedScroll = wrap ? wrap.scrollTop : 0;
    try {
      const snapshot = await fetchDaySnapshot();
      const data = buildScheduleData(snapshot, venue);
      if(data.dayMatchCount === 0) throw new Error('No matches parsed from any facility');

      SNAPSHOT = snapshot;
      DATA = data;
      if(isInitial){
        visibleCourts = parseCourtsParam(DATA.courtList);
      } else if(visibleCourts){
        // Court count can't normally shrink mid-event, but never let a stale selection point past the current grid.
        const clipped = new Set([...visibleCourts].filter(c => DATA.courtList.includes(c)));
        visibleCourts = clipped.size === 0 ? null : clipped;
      }

      renderBoard();
      if(staffToken && !attStatus) staffStart();   // a sign-in that came before the first snapshot starts now the venues are known
      // Preserve scroll position across a poll-driven re-render — a wall display re-rendering on every update
      // must not visibly jump.
      if(wrap && !halvesMode && !wallMode) wrap.scrollTop = savedScroll;
    } catch(err){
      // A failed poll must leave the last good board on screen — a wall display showing stale data beats one
      // showing an error. Only the very first load (nothing on screen yet) is allowed to show this message at all.
      if(DATA) return;
      const notPublishedYet = err.status === 404;
      const message = notPublishedYet
        ? `Schedule isn't published yet &mdash; check back soon.`
        : `Couldn't load the schedule (${esc(err.message)}).<button type="button" class="retry-btn" id="retryBtn">Retry</button>`;
      showBoardMessage(message);
      const retryBtn = byId("retryBtn");
      if(retryBtn) retryBtn.addEventListener("click", () => loadSchedule(true));
    }
  }

  // A team event's pair labels (MD, WD, XD 1…) and team colours are the event's, in events.json; the other types
  // never read it.
  // A page whose markup has #dayfilter also reads the event's days there, for its day picker; a board without
  // one reads no more than it did before the picker existed.
  const dayFilterEl = byId("dayfilter");
  if(teamEvent || dayFilterEl){
    try {
      const config = eventConfigFrom(await loadRegistry({ fixture: FIXTURE }), eventKey) || {};
      if(teamEvent) ({ pairs, teamColors, teamLogos, seedLabels, lineupReveal, round2, divisionColors } = config);
      if(dayFilterEl) renderDayFilter(dayFilterEl, config.days || []);
    }
    catch(err){ console.warn(`mountScheduleBoard: couldn't read events.json (${err.message}); using the default pair labels and the page's own day`); }
  }

  // ---------- DAY PICKER (sage-docs/docs/specs/.../ultimate-generation-cup-2026-spec.md §4) ----------
  // Shown when the event has two days or more. The day is ?day=, else today's, else DAY_KEY (domain/board-day.js).
  // Choosing one reloads the board on it: another day has its own courts and venues, so ?courts= and ?venue= go,
  // and everything that follows a day (the live channel, the staff view) starts afresh.
  function renderDayFilter(el, days){
    shownDay = boardDay({ days, dayKey, requested: new URLSearchParams(location.search).get("day"), today: localIsoDate(new Date()) });
    if(days.length < 2) return;
    el.innerHTML = `<label class="cf-label" for="dayPicker">Day</label><select class="day-select" id="dayPicker">` +
      days.map(d => `<option value="${esc(d.key)}"${d.key === shownDay ? " selected" : ""}>${esc(d.label || d.key)}</option>`).join("") +
      `</select>`;
    el.hidden = false;
    byId("dayPicker").addEventListener("change", e => {
      const url = new URL(location.href);
      url.searchParams.set("day", e.target.value);
      url.searchParams.delete("courts");
      url.searchParams.delete("venue");
      location.assign(url);
    });
  }

  liveChannel.follow(eventKey, shownDay);

  // ---------- STAFF VIEW (mission-control-layout-spec §11) ----------
  function staffIndex(){ return staffToken && attStatus ? attStatus.index() : null; }
  function staffStop(){
    staffToken = null;
    clearTimeout(staffExpiry); staffExpiry = null;
    if(attStatus){ attStatus.close(); attStatus = null; }
    const bar = document.querySelector(".bezel"); if(bar) bar.classList.remove("staff-view");
    const badge = byId("staffBadge"); if(badge) badge.remove();
    if(DATA) renderGrid();
  }
  // The badge appears with the first list that loads, not before: a refused read (attendance off,
  // a bad token) leaves the board exactly the public board (D24).
  function staffBadgeOn(){
    const bar = document.querySelector(".bezel");
    if(bar && !byId("staffBadge")){
      bar.classList.add("staff-view");
      bar.insertAdjacentHTML("afterbegin", `<span class="staff-badge" id="staffBadge">Staff view &middot; attendance</span>`);
    }
  }
  function staffStart(){
    if(!staffToken || attStatus || !SNAPSHOT) return;
    attStatus = createAttendanceStatus({
      apiBase: CLOUD_RUN_BASE_URL, getToken: () => staffToken, event: eventKey, day: shownDay,
      facilities: (SNAPSHOT.facilities || []).map(f => f.name), liveBaseUrl, fixture: FIXTURE,
      onChange: () => { if(attStatus && attStatus.index()) staffBadgeOn(); if(DATA) renderGrid(); },
    });
  }
  function staffSession(s){
    staffToken = s.token;
    clearTimeout(staffExpiry);
    staffExpiry = setTimeout(staffStop, Math.max(0, s.expiresAt - Date.now()));
    staffStart();
  }
  if(staffAsked){
    const session = createOperatorSession({ answer: false, onSession: staffSession, onSignedOut: staffStop });
    if(FIXTURE) staffSession({ token: 'fixture', expiresAt: Date.now() + 3600e3 });   // localhost only: no Control Center tab needed
    else session.ask();
  }

  loadSchedule(true);

  // Pause polling while the tab/app is backgrounded — no point spending battery and mobile data re-fetching a
  // snapshot nobody's looking at — and catch up with an immediate refresh as soon as it's visible again.
  createPoller({ onTick: () => loadSchedule(false), liveChannel }).start();
}
