// The event registry, event-data/config/events.json: which events exist, their
// days and facilities, and (for Control Center and the engine pages) how to
// label them. See event-data/config/README.md for its shape.
//
// Rule (site-engine-spec §4.6): an event stays in events.json for as long as
// any page built on the engine shows it. Removing a finished event's entry
// would blank its Hub.

import { GHPAGES_OWNER, GHPAGES_REPO, FETCH_TIMEOUT_MS, fixtureName } from '../platform.js';
import { numberRepeatedPairs, PAIRS } from '../domain/teams.js';
import { scoringFrom } from '../domain/scoring.js';
import { eventPagesPath } from '../domain/event-pages.js';

/** localStorage key of the last registry that loaded, used when a later load fails. */
export const REGISTRY_LAST_GOOD_KEY = 'sage.registry.lastGood';

/**
 * Where the registry is published. Cache-busted, for the same reason as a
 * snapshot (data/snapshot.js). On localhost, a fixture name reads
 * /_fixtures/config.json instead.
 */
export function registryUrl({ fixture = null, now = Date.now() } = {}){
  return fixture
    ? `/_fixtures/config.json?t=${now}`
    : `https://${GHPAGES_OWNER}.github.io/${GHPAGES_REPO}/config/events.json?t=${now}`;
}

function readLastGood(){
  try { return JSON.parse(localStorage.getItem(REGISTRY_LAST_GOOD_KEY) || 'null'); } catch(e){ return null; }
}

/**
 * Fetch the registry. On success the text is kept in localStorage; if a later
 * fetch fails (venue wifi), the kept copy is used instead, and only with none
 * kept does it throw.
 * @param {{ fixture?: string|null, timeoutMs?: number }} [options]
 *   fixture  defaults to the page's ?fixture= (localhost only); a fixture registry is never kept as the last good one
 * @returns {Promise<{ events: object }>} the parsed registry
 */
export async function loadRegistry({ fixture = fixtureName(), timeoutMs = FETCH_TIMEOUT_MS } = {}){
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(registryUrl({ fixture }), { cache: 'no-store', signal: controller.signal });
    if(!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const registry = JSON.parse(text);
    if(!fixture){ try { localStorage.setItem(REGISTRY_LAST_GOOD_KEY, text); } catch(e){ /* storage unavailable */ } }
    return registry;
  } catch(err){
    if(!fixture){
      const kept = readLastGood();
      if(kept) return kept;
    }
    throw err.name === 'AbortError' ? new Error('timed out') : err;
  } finally {
    clearTimeout(timer);
  }
}

function validPairs(p){
  return !!p && typeof p === 'object' && !Array.isArray(p) && Object.entries(p).every(([k, v]) =>
    /^[0-9]+$/.test(k) && !!v && typeof v.full === 'string' && v.full !== '' && typeof v.short === 'string' && v.short !== '');
}
function pairsFrom(raw, eventKey){
  if(raw === undefined) return PAIRS;
  if(validPairs(raw)) return numberRepeatedPairs(raw);
  console.warn(`events.json: display.pairs for ${eventKey} is malformed; using the default pair labels`);
  return PAIRS;
}

// A team event's scoring (sage-docs/docs/specs/.../millennium-invitational-spec.md §4): "points" (PickleDrive's
// rule, the default) or "games". Anything else warns and reads as "points".
function teamScoringFrom(raw, eventKey){
  if(raw === undefined || raw === 'points') return 'points';
  if(raw === 'games') return 'games';
  console.warn(`events.json: teamScoring for ${eventKey} must be "points" or "games"; using "points"`);
  return 'points';
}

// A team event's point measure (pointMeasure, sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md
// §5.4): "differential" (PF - PA) or "quotient" (PF / PA, the default). Anything else warns and reads as "quotient".
function pointMeasureFrom(raw, eventKey){
  if(raw === undefined || raw === 'quotient') return 'quotient';
  if(raw === 'differential') return 'differential';
  console.warn(`events.json: pointMeasure for ${eventKey} must be "differential" or "quotient"; using "quotient"`);
  return 'quotient';
}

// A team event's own bracket ranking (teamRanking, the same spec §2, §3): "inter-club" (domain/team-ranking.js),
// or none (null), when the event ranks by its teamScoring as before. Anything else warns and reads as none.
function teamRankingFrom(raw, eventKey){
  if(raw === undefined || raw === null) return null;
  if(raw === 'inter-club') return 'inter-club';
  console.warn(`events.json: teamRanking for ${eventKey} must be "inter-club"; ignoring it`);
  return null;
}

// A team event's team colours (display.teamColors): { "<team code>": "#RGB" | "#RRGGBB" }, keyed by the
// group-stage team code (the Millennium Invitational's codes are the colours themselves: Red, Sky, ...). Only
// hex colours pass, since a page writes the value into a style attribute; anything else warns and is dropped.
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
function teamColorsFrom(raw, eventKey){
  if(raw === undefined) return {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)){
    console.warn(`events.json: display.teamColors for ${eventKey} must be an object of team code -> hex colour; ignoring it`);
    return {};
  }
  const out = {};
  for(const [code, color] of Object.entries(raw)){
    if(typeof color === 'string' && HEX_COLOR.test(color)) out[code] = color;
    else console.warn(`events.json: display.teamColors.${code} for ${eventKey} is not a hex colour; ignoring it`);
  }
  return out;
}

// A team event's logos (display.teamLogos): { "<team code>": "<image path>" }, keyed by the group-stage team code,
// each path relative to the event's own folder (assets/teams/A1.png) or from the site's root (/assets/x.png). Each comes
// back from the root, the event's folder in front (events/<key>/, or events/archives/<key>/ once its pages are
// archived), so Control Center in /tools/ shows the same file as the Hub. Only an image on this site passes, since a
// page writes the path into a src attribute: letters, digits, . _ - and /, no "..", ending .png .webp .jpg .jpeg or
// .svg; anything else warns and is dropped.
const LOGO_PATH = /^\/?(?!\/)(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:png|webp|jpe?g|svg)$/i;
function teamLogosFrom(raw, eventKey, entry){
  if(raw === undefined) return {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)){
    console.warn(`events.json: display.teamLogos for ${eventKey} must be an object of team code -> image path; ignoring it`);
    return {};
  }
  const folder = eventPagesPath(eventKey, entry);
  const out = {};
  for(const [code, path] of Object.entries(raw)){
    if(typeof path === 'string' && LOGO_PATH.test(path) && !path.split('/').includes('..')) out[code] = path.startsWith('/') ? path : folder + path;
    else console.warn(`events.json: display.teamLogos.${code} for ${eventKey} is not an image path on this site; ignoring it`);
  }
  return out;
}

// A team event's playoff placeholders (display.seedLabels): { "<playoff side>": "<label>" }, e.g. "Br-1": "Rank 3",
// shown as "Rank 3 · TBD" until the slot's team is typed in. Non-empty strings only; anything else warns and is
// dropped, and that slot keeps its "Seed n" placeholder.
function seedLabelsFrom(raw, eventKey){
  if(raw === undefined) return {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)){
    console.warn(`events.json: display.seedLabels for ${eventKey} must be an object of playoff side -> label; ignoring it`);
    return {};
  }
  const out = {};
  for(const [side, label] of Object.entries(raw)){
    if(typeof label === 'string' && label.trim()) out[side] = label.trim();
    else console.warn(`events.json: display.seedLabels.${side} for ${eventKey} is not a label; ignoring it`);
  }
  return out;
}

// A standard event's labels for empty playoff seats (display.playoffSeats, standings-bracket-chart-spec §6):
// { "<category code or <brackets>x<advance> shape key>": { "<slot, e.g. SF_1>": "<label>" } }. A slot is a
// stage keyword and a seat number; a label is a non-empty string. Anything else warns and is dropped, and the
// rest of the setting still applies.
const PLAYOFF_SLOT = /^(R32|R16|QF|SF|F|B)_\d+$/;
function playoffSeatsFrom(raw, eventKey){
  if(raw === undefined) return {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)){
    console.warn(`events.json: display.playoffSeats for ${eventKey} must be an object of category -> slot -> label; ignoring it`);
    return {};
  }
  const out = {};
  for(const [group, slots] of Object.entries(raw)){
    if(!slots || typeof slots !== 'object' || Array.isArray(slots)){
      console.warn(`events.json: display.playoffSeats.${group} for ${eventKey} must be an object of slot -> label; ignoring it`);
      continue;
    }
    const kept = {};
    for(const [slot, label] of Object.entries(slots)){
      if(!PLAYOFF_SLOT.test(slot)) console.warn(`events.json: display.playoffSeats.${group}.${slot} for ${eventKey} is not a playoff slot such as SF_1; ignoring it`);
      else if(typeof label !== 'string' || !label.trim()) console.warn(`events.json: display.playoffSeats.${group}.${slot} for ${eventKey} is not a label; ignoring it`);
      else kept[slot] = label.trim();
    }
    out[group] = kept;
  }
  return out;
}

// A team event's second round robin (round2, sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §4.1):
// { "<Round 2 bracket number>": ["<Round 1 bracket letter>", ...] }. A key that isn't a number, or a value that
// isn't a list of single letters, warns and is dropped; letters are upper-cased.
function round2From(raw, eventKey){
  if(raw === undefined) return {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)){
    console.warn(`events.json: round2 for ${eventKey} must be an object of Round 2 bracket -> Round 1 brackets; ignoring it`);
    return {};
  }
  const out = {};
  for(const [bracket, from] of Object.entries(raw)){
    if(!/^[0-9]+$/.test(bracket)) console.warn(`events.json: round2.${bracket} for ${eventKey} is not a bracket number; ignoring it`);
    else if(!Array.isArray(from) || !from.every(l => typeof l === 'string' && /^[A-Za-z]$/.test(l.trim()))) console.warn(`events.json: round2.${bracket} for ${eventKey} is not a list of bracket letters; ignoring it`);
    else out[bracket] = from.map(l => l.trim().toUpperCase());
  }
  return out;
}

// A team event's colour per division (divisions: { "<division>": "#RGB" | "#RRGGBB" }), keyed by STANDINGSCSV's
// division column. Hex colours only, as for teamColors; anything else warns and is dropped.
function divisionColorsFrom(raw, eventKey){
  if(raw === undefined) return {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)){
    console.warn(`events.json: divisions for ${eventKey} must be an object of division -> hex colour; ignoring it`);
    return {};
  }
  const out = {};
  for(const [division, color] of Object.entries(raw)){
    if(typeof color === 'string' && HEX_COLOR.test(color)) out[division] = color;
    else console.warn(`events.json: divisions.${division} for ${eventKey} is not a hex colour; ignoring it`);
  }
  return out;
}

/**
 * One event, as every engine page sees it (EventConfig, domain/model.js), read
 * from the registry the way Control Center reads it: `type` is required and
 * never inferred (anything else is null, and the page shows a configuration
 * error), days run in date order (a day with no date last, ties in the order
 * events.json lists them), `display` is the optional code -> label maps.
 * `pairs` is a team event's pair labels: `display.pairs` with repeated types
 * numbered, or the default pairs when it is absent or malformed.
 * `teamScoring` is a team event's scoring rule, `"points"` unless events.json
 * says `"games"`. `teamColors` is a team event's colour per team code
 * (`display.teamColors`, hex colours only), `{}` without it. `teamLogos` is a team event's logo per team code
 * (`display.teamLogos`), each a path from the site's root, `{}` without it. `seedLabels` is a team
 * event's placeholder per playoff side (`display.seedLabels`), `{}` without it. `playoffSeats` is a standard
 * event's label per empty playoff seat (`display.playoffSeats`), `{}` without it. `lineupReveal` is
 * true when its public pages show a lineup only once the workbook ticks it (`lineupShown`). `headToHeadQuotient` is
 * false when a team event's two teams level at 1-1 head-to-head go straight to a playoff, true otherwise.
 * `round2` is a team event's second round robin (`round2`: Round 2 bracket -> Round 1 brackets), `{}` without it.
 * `divisionColors` is a team event's colour per division (`divisions`), `{}` without it.
 * `pointMeasure` is a team event's point measure (`pointMeasure`), `"quotient"` without it. `teamRanking` is a team
 * event's own bracket ranking (`teamRanking`: `"inter-club"`), null without it; an inter-club event decides a
 * matchup on matches won, so its `teamScoring` is `"games"` unless events.json says otherwise.
 * @param {{ events?: object }} registry
 * @param {string} eventKey
 * @returns {import('../domain/model.js').EventConfig | null}  null for an event the registry doesn't have
 */
export function eventConfigFrom(registry, eventKey){
  const raw = registry && registry.events && registry.events[eventKey];
  if(!raw) return null;
  const type = raw.type === 'dual-meet' || raw.type === 'standard' || raw.type === 'team' ? raw.type : null;
  const days = Object.entries(raw.days || {})
    .map(([key, d]) => ({
      key,
      label: d.label,
      date: d.date || undefined,
      facilities: (d.facilities || []).map(f => f.name),
    }))
    .sort((a, b) => (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99'));
  const teamRanking = teamRankingFrom(raw.teamRanking, eventKey);
  return {
    key: eventKey,
    type,
    title: raw.title,
    days,
    display: raw.display || {},
    pairs: pairsFrom(raw.display && raw.display.pairs, eventKey),
    scoreEntry: raw.scoreEntry,
    attendance: raw.attendance,
    teamScoring: teamScoringFrom(raw.teamScoring === undefined && teamRanking === 'inter-club' ? 'games' : raw.teamScoring, eventKey),
    scoring: scoringFrom(raw.scoring, eventKey),
    teamColors: teamColorsFrom(raw.display && raw.display.teamColors, eventKey),
    teamLogos: teamLogosFrom(raw.display && raw.display.teamLogos, eventKey, raw),
    seedLabels: seedLabelsFrom(raw.display && raw.display.seedLabels, eventKey),
    playoffSeats: playoffSeatsFrom(raw.display && raw.display.playoffSeats, eventKey),
    lineupReveal: raw.lineupReveal === true,
    headToHeadQuotient: raw.headToHeadQuotient !== false,
    round2: round2From(raw.round2, eventKey),
    divisionColors: divisionColorsFrom(raw.divisions, eventKey),
    pointMeasure: pointMeasureFrom(raw.pointMeasure, eventKey),
    teamRanking,
  };
}
