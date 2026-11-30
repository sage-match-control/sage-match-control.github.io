// The team type (sage-docs/docs/specs/.../pickledrive-club-anniversary-team-tournament-spec.md).
//
// A team event's teams have names (STANDINGSCSV), each team meets another in a
// "matchup" of four matches, and a matchup is won on total points (or, for an event
// with `teamScoring: "games"`, on matches won; see `teamMatchupResult`). These are
// the rules from events/archives/pickledrive-anniversary-2026/index.html (spec §4,
// §5.5-§5.9) as Control Center ports them, so the console and the public site
// agree. (PickleDrive's own page keeps its inline copy: the event has
// finished.) Everything here runs only for an event whose type is 'team'.
//
// A team code is "<SIDE>_<PAIR>": A_3, SF-1_2, SF-A_2, Br-F_4, Fi-A_1. What a
// team's name or bracket is comes from the standings rows, so those functions
// take `rowByCode` (teamCode -> standings row), built by buildTeamData().

import { parseCSV } from './csv.js';
import { isDecider, isDeciderCode, unneededDeciders } from './deciders.js';
import { bracketKeyOf } from './brackets.js';
import { divisionsOf, divisionOfSide } from './team-divisions.js';
import { ROUND2_STAGE, matchUpSlots, round2LetterOf, round2BracketOfLetter, round2Brackets } from './team-rounds.js';

// Pair number (the digit after "_" in a team code) -> label. A doubles type
// that appears more than once in a matchup is numbered in pair order
// ("XD 1", "XD 2"); one that appears once keeps its plain label.
export function numberRepeatedPairs(pairs){
  const keys = Object.keys(pairs).sort((a, b) => a - b);
  const total = {}, seen = {}, out = {};
  keys.forEach(k => { total[pairs[k].short] = (total[pairs[k].short] || 0) + 1; });
  keys.forEach(k => {
    const p = pairs[k];
    if(total[p.short] < 2){ out[k] = p; return; }
    const n = seen[p.short] = (seen[p.short] || 0) + 1;
    out[k] = { full: `${p.full} ${n}`, short: `${p.short} ${n}` };
  });
  return out;
}
export const PAIRS = numberRepeatedPairs({
  1: { full: "Men's Doubles",   short: 'MD' },
  2: { full: "Women's Doubles", short: 'WD' },
  3: { full: 'Mixed Doubles',   short: 'XD' },
  4: { full: 'Mixed Doubles',   short: 'XD' }
});
// Playoff stage prefix (before "-" in a side) -> label and display order.
// A side with no "-" is a group-stage side.
export const STAGES = {
  QF: { label: 'Quarterfinal', order: 1 },
  SF: { label: 'Semifinal',    order: 2 },
  Br: { label: 'Bronze',       order: 3 },
  Fi: { label: 'Final',        order: 4 },
  // A tiebreaker match between teams level in a bracket (tiebreakers.js): ranks no team, advances no team.
  TB: { label: 'Tiebreaker',   order: 5 }
};

// ---- Side codes ---------------------------------------------------------------

// Cached: the string parsing runs for every row on every render.
const sideCodeCache = new Map();
export function parseSideCode(code){
  let cached = sideCodeCache.get(code);
  if(cached) return cached;
  const i = code.indexOf('_');
  const side = i < 0 ? code : code.slice(0, i);
  const pairNum = i < 0 ? NaN : parseInt(code.slice(i + 1), 10);
  const d = side.indexOf('-');
  cached = {
    side,
    pair: isNaN(pairNum) ? null : pairNum,
    stage: d < 0 ? null : side.slice(0, d),
    slot: d < 0 ? side : side.slice(d + 1)
  };
  sideCodeCache.set(code, cached);
  return cached;
}
export function sideOf(code){ return parseSideCode(code).side; }
export function pairOf(code){ return parseSideCode(code).pair; }
export function stageOf(side){ return parseSideCode(side).stage; }
export function slotOf(side){ return parseSideCode(side).slot; }
export function isGroupTeamCode(code){ return stageOf(code) === null; }

// ---- Names, groups and labels (they depend on the loaded standings) --------------------

/**
 * The group-stage team a side belongs to: a group side is its own base team;
 * a playoff side's is its slot once the organiser has typed a team letter.
 */
export function baseTeamOf(side, rowByCode){
  if(stageOf(side) === null) return side;
  const slot = slotOf(side);
  return rowByCode.has(slot) && isGroupTeamCode(slot) ? slot : null;
}
export function teamNameOf(side, rowByCode){
  const row = rowByCode.get(side);
  if(row && row.teamName) return row.teamName;
  const base = baseTeamOf(side, rowByCode);
  if(base){
    const baseRow = rowByCode.get(base);
    if(baseRow && baseRow.teamName) return baseRow.teamName;
  }
  return null;
}
/**
 * A side as a page names it: its team's name; a playoff side whose team isn't typed in yet, its slot's
 * placeholder, "Seed n · TBD", or the event's own label for that slot (display.seedLabels, read into
 * EventConfig.seedLabels: { "Fi-1": "Rank 1" } reads "Rank 1 · TBD"); anything else, its code.
 */
export function sideLabel(side, rowByCode, seedLabels){
  const name = teamNameOf(side, rowByCode);
  if(name) return name;
  if(stageOf(side) === null) return side;
  if(stageOf(side) === 'TB') return 'TBD';   // a tiebreaker match's slot before the organiser types the team in
  const own = seedLabels && Object.prototype.hasOwnProperty.call(seedLabels, side) ? seedLabels[side] : null;
  return `${own || `Seed ${slotOf(side)}`} · TBD`;
}
export function groupOf(side, rowByCode){
  const base = baseTeamOf(side, rowByCode);
  const row = base ? rowByCode.get(base) : null;
  return row ? bracketKeyOf(row.bracket) : null;
}
export function stageLabel(side, rowByCode){
  const stage = stageOf(side);
  if(stage === null){
    const g = groupOf(side, rowByCode);
    return g === null ? 'Bracket' : `Bracket ${g}`;
  }
  return STAGES[stage] ? STAGES[stage].label : stage;
}
/**
 * A match code's pair label. `pairs` is the event's (EventConfig.pairs). A pair
 * number the event doesn't list reads "Pair <n>" rather than blank, so a
 * workbook mistake shows; a code with no pair number has no label. A playoff
 * matchup's tiebreaker game (a code ending "_TB", deciders.js) reads "Tiebreaker" / "TB".
 */
export function pairLabel(code, short, pairs = PAIRS){
  if(isDeciderCode(code)) return short ? 'TB' : 'Tiebreaker';
  const n = pairOf(code);
  if(n === null) return '';
  const p = pairs[n];
  return p ? (short ? p.short : p.full) : `Pair ${n}`;
}

// ---- Matchups ---------------------------------------------------------------------------------

/**
 * ms = the matchup's matches (same matchUp). `scoring` "points" (the default): won
 * on total points across its matches; pair wins never decide it. "games": won on
 * matches won (`pairs1`/`pairs2`), then total points; equal on both is a tie.
 * state: 'not-started' | 'in-progress' | 'final' | 'tie'; winner: 1 | 2 | null
 */
export function teamMatchupResult(ms, scoring = 'points'){
  const side1 = sideOf(ms[0].t1), side2 = sideOf(ms[0].t2);
  let pts1 = 0, pts2 = 0, pairs1 = 0, pairs2 = 0, played = 0;
  // A tiebreaker game the other games made unnecessary (deciders.js) is never played, so never counted.
  const skip = unneededDeciders(ms);
  ms.forEach(m => {
    if(!m.played || skip.has(m)) return;
    played++;
    // A row may list the two sides the other way round from the matchup's first (a tiebreaker added by hand).
    const [a, b] = sideOf(m.t1) === side1 ? [m.t1Score, m.t2Score] : [m.t2Score, m.t1Score];
    pts1 += a;
    pts2 += b;
    if(a > b) pairs1++;
    else if(b > a) pairs2++;
  });
  const total = ms.length - skip.size;
  let state, winner = null;
  if(played === 0) state = 'not-started';
  else if(played < total) state = 'in-progress';
  else if(scoring === 'games' && pairs1 !== pairs2){ state = 'final'; winner = pairs1 > pairs2 ? 1 : 2; }
  else if(pts1 === pts2) state = 'tie';
  else { state = 'final'; winner = pts1 > pts2 ? 1 : 2; }
  return { side1, side2, pts1, pts2, pairs1, pairs2, played, total, state, winner, scoring };
}

/**
 * Everything derived from a day's matches and standings:
 *   rowByCode  STANDINGSCSV teamCode -> row
 *   matchups   [{ matchUp, matches, side1, side2, stage, group, division, times, courts, result }]
 *              in the order of each matchup's lowest match number; division is the matchup's division
 *              (team-divisions.js, from STANDINGSCSV's division column), null on a day without one
 *   advancing  base team letters sitting in a playoff slot
 *   scoring    the event's teamScoring, echoed on the result for the views
 *   divisions  the day's divisions (team-divisions.js's divisionsOf)
 *   round2     a second round robin's brackets (team-rounds.js's round2Brackets), [] without one
 * `round2` is the event's second round robin (EventConfig.round2): with it, a matchup in the stage RR2 takes its Round 2
 * bracket number as its `group` (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §5.1).
 * @param {object[]} matches  sorted by match number
 * @param {object[]} standings
 */
export function buildTeamData(matches, standings, { scoring = 'points', round2 = null } = {}){
  const rowByCode = new Map(standings.map(s => [s.teamCode, s]));
  const divisions = divisionsOf(standings);

  const byMatchUp = new Map(); // insertion order = lowest match number first (matches are sorted)
  matches.forEach(m => {
    if(!m.matchUp) return;
    if(!byMatchUp.has(m.matchUp)) byMatchUp.set(m.matchUp, []);
    byMatchUp.get(m.matchUp).push(m);
  });
  const distinct = list => Array.from(new Set(list.filter(Boolean)));
  const hasRound2 = !!round2 && Object.keys(round2).length > 0;
  const round2Group = (matchUp, side1, side2) => {
    const [p1, p2] = matchUpSlots(matchUp);
    return round2BracketOfLetter(round2LetterOf(side1, rowByCode, p1), round2) ?? round2BracketOfLetter(round2LetterOf(side2, rowByCode, p2), round2);
  };
  const matchups = Array.from(byMatchUp.entries()).map(([matchUp, ms]) => {
    const side1 = sideOf(ms[0].t1), side2 = sideOf(ms[0].t2);
    const stage = stageOf(side1);
    return {
      matchUp, matches: ms, side1, side2,
      stage,
      group: hasRound2 && stage === ROUND2_STAGE ? round2Group(matchUp, side1, side2) : (groupOf(side1, rowByCode) ?? groupOf(side2, rowByCode)),
      division: divisionOfSide(side1, rowByCode, divisions) ?? divisionOfSide(side2, rowByCode, divisions),
      times: distinct(ms.map(m => m.time)),
      courts: distinct(ms.map(m => m.court)),
      result: teamMatchupResult(ms, scoring)
    };
  });

  // A team advances when its letter is the slot of any playoff side — the
  // organiser types it into the workbook (spec §4.3). A tiebreaker match's side (TB-) is not a step forward. With quarterfinals, that
  // is the eight QF-* qualifiers; any later slot is one of them anyway.
  const advancing = new Set();
  matches.forEach(m => [m.t1, m.t2].forEach(code => {
    const side = sideOf(code);
    if(stageOf(side) !== null && stageOf(side) !== 'TB'){
      const base = baseTeamOf(side, rowByCode);
      if(base) advancing.add(base);
    }
  }));
  return { rowByCode, matchups, advancing, scoring, divisions, round2: round2Brackets(matchups, rowByCode, round2) };
}

/**
 * Each side's record in the day's played group-stage matches, for "games"
 * scoring: matches won and lost, and points for and against. A match with equal
 * scores counts for neither side's W or L. A group-stage tiebreaker (codes ending
 * "_TB", deciders.js) is left out: it only settles a tie (teamRankBracket).
 * @param {object[]} matches  the day's matches
 * @returns {Map<string, { won:number, lost:number, pf:number, pa:number }>}  keyed by side
 */
export function teamGameRecords(matches){
  const out = new Map();
  const rec = side => {
    if(!out.has(side)) out.set(side, { won: 0, lost: 0, pf: 0, pa: 0 });
    return out.get(side);
  };
  matches.forEach(m => {
    if(!m.played || stageOf(sideOf(m.t1)) !== null || isDecider(m)) return;
    const a = rec(sideOf(m.t1)), b = rec(sideOf(m.t2));
    a.pf += m.t1Score; a.pa += m.t2Score;
    b.pf += m.t2Score; b.pa += m.t1Score;
    if(m.t1Score > m.t2Score){ a.won++; b.lost++; }
    else if(m.t2Score > m.t1Score){ b.won++; a.lost++; }
  });
  return out;
}

/**
 * Bracket ranking — the organiser's tiebreakers, in order:
 *   1. points scored (PF, from STANDINGSCSV)
 *   2. quotient (PF ÷ PA, from STANDINGSCSV)
 *   3. points scored head-to-head: among the teams still level after 1–2,
 *      the points each scored in its own played matches against the others
 *   4. pair wins: matches won in this bracket's played matches
 * Rows level on all four keep their STANDINGSCSV order (the sorts are stable).
 * Display only — the organiser decides who advances in the workbook (§4.3).
 * `options.measure` (the event's pointMeasure): "differential" makes step 2, and the "games" ranker's quotient
 * steps, PF - PA instead (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §5.4); without it, or
 * "quotient", nothing changes.
 * @param {object[]} rows     the bracket's standings rows
 * @param {object[]} matches  the day's matches
 */
export function teamRankBracket(rows, matches, scoring = 'points', options = {}){
  if(scoring === 'games') return teamRankBracketByGames(rows, matches, options);
  const groupMatches = matches.filter(m => m.played && stageOf(sideOf(m.t1)) === null);
  const second = options.measure === 'differential' ? (s => s.pf - (s.pa || 0)) : (s => s.quotient ?? -Infinity);
  const byPfQ = rows.slice().sort((a, b) =>
    (b.pf - a.pf) || (second(b) - second(a)));
  const out = [];
  for(let i = 0; i < byPfQ.length;){
    let j = i + 1;
    while(j < byPfQ.length && byPfQ[j].pf === byPfQ[i].pf && second(byPfQ[j]) === second(byPfQ[i])) j++;
    const tied = byPfQ.slice(i, j);
    if(tied.length > 1){
      const codes = new Set(tied.map(s => s.teamCode));
      const h2h = new Map(tied.map(s => [s.teamCode, 0]));
      const wins = new Map(tied.map(s => [s.teamCode, 0]));
      groupMatches.forEach(m => {
        const s1 = sideOf(m.t1), s2 = sideOf(m.t2);
        if(codes.has(s1) && codes.has(s2)){
          h2h.set(s1, h2h.get(s1) + m.t1Score);
          h2h.set(s2, h2h.get(s2) + m.t2Score);
        }
        if(wins.has(s1) && m.t1Score > m.t2Score) wins.set(s1, wins.get(s1) + 1);
        if(wins.has(s2) && m.t2Score > m.t1Score) wins.set(s2, wins.get(s2) + 1);
      });
      tied.sort((a, b) =>
        (h2h.get(b.teamCode) - h2h.get(a.teamCode)) ||
        (wins.get(b.teamCode) - wins.get(a.teamCode)));
    }
    out.push(...tied);
    i = j;
  }
  return out;
}

/**
 * Bracket ranking for "games" scoring (the Millennium Invitational's rules,
 * sage-docs/docs/specs/.../millennium-invitational-spec.md §1.1):
 *   1. matches won in the bracket's played group matches
 *   then, among teams level on wins:
 *   two teams   2a. head-to-head wins: matches won in their matchup against each other
 *               2b. head-to-head quotient: points for ÷ points against in those matches
 *   three+      2.  quotient (PF ÷ PA) over all their group matches; two still level go
 *                   to 2a–2b, three or more still level are left to the organiser
 * An event with `headToHeadQuotient: false` (events.json; Ladies' Dink,
 * sage-docs/docs/specs/.../ladies-dink-club-tournament-spec.md §1.1) skips 2b: two teams level on 2a go to the playoff.
 * Teams still level then go by their group-stage tiebreakers against each other (codes
 * ending "_TB", deciders.js): most won, two still level going to the two-team rules. A tiebreaker
 * counts for nothing else: not W, L, PF, PA or either quotient.
 * Teams level after all of that keep their STANDINGSCSV order (the sorts are stable).
 * Once every group match between the bracket's teams is played (a tiebreaker not being one), the
 * returned array carries `ties`: [{ codes, playoff }], one per such group, playoff 'game' for two
 * teams and 'round-robin' for three or more. Mid-bracket it is [].
 */
function teamRankBracketByGames(rows, matches, { headToHeadQuotient = true, measure = 'quotient' } = {}){
  const recs = teamGameRecords(matches);
  const recOf = code => recs.get(code) || { won: 0, lost: 0, pf: 0, pa: 0 };
  const all = matches.filter(m => stageOf(sideOf(m.t1)) === null);
  const group = all.filter(m => !isDecider(m));
  const tiebreakers = all.filter(m => m.played && isDecider(m));
  const quotient = measure === 'differential' ? (pf, pa) => pf - pa : (pf, pa) => pa > 0 ? pf / pa : (pf > 0 ? Infinity : 0);
  const ties = [];

  // Split a sorted list into runs that are level on key().
  const runs = (list, key) => {
    const out = [];
    for(let i = 0; i < list.length;){
      let j = i + 1;
      while(j < list.length && key(list[j]) === key(list[i])) j++;
      out.push(list.slice(i, j));
      i = j;
    }
    return out;
  };
  const byKey = (list, key) => runs(list.slice().sort((a, b) => key(b) - key(a)), key);

  // The tiebreakers each of these teams won against the others of them, as a ranking key.
  const tiebreakerWins = list => {
    const wins = new Map(list.map(s => [s.teamCode, 0]));
    tiebreakers.forEach(m => {
      const s1 = sideOf(m.t1), s2 = sideOf(m.t2);
      if(!wins.has(s1) || !wins.has(s2)) return;
      if(m.t1Score > m.t2Score) wins.set(s1, wins.get(s1) + 1);
      else if(m.t2Score > m.t1Score) wins.set(s2, wins.get(s2) + 1);
    });
    return s => wins.get(s.teamCode);
  };

  const twoTeams = pair => {
    const [x, y] = pair.map(s => s.teamCode);
    const h = { [x]: { won: 0, pf: 0, pa: 0 }, [y]: { won: 0, pf: 0, pa: 0 } };
    group.forEach(m => {
      if(!m.played) return;
      const s1 = sideOf(m.t1), s2 = sideOf(m.t2);
      if(!((s1 === x && s2 === y) || (s1 === y && s2 === x))) return;
      h[s1].pf += m.t1Score; h[s1].pa += m.t2Score;
      h[s2].pf += m.t2Score; h[s2].pa += m.t1Score;
      if(m.t1Score > m.t2Score) h[s1].won++;
      else if(m.t2Score > m.t1Score) h[s2].won++;
    });
    return byKey(pair, s => h[s.teamCode].won).flatMap(run => {
      if(run.length === 1) return run;
      return (headToHeadQuotient ? byKey(run, s => quotient(h[s.teamCode].pf, h[s.teamCode].pa)) : [run]).flatMap(r => {
        if(r.length === 1) return r;
        return byKey(r, tiebreakerWins(r)).flatMap(left => {
          if(left.length > 1) ties.push({ codes: left.map(s => s.teamCode), playoff: 'game' });
          return left;
        });
      });
    });
  };

  const out = byKey(rows, s => recOf(s.teamCode).won).flatMap(level => {
    if(level.length === 1) return level;
    if(level.length === 2) return twoTeams(level);
    return byKey(level, s => { const r = recOf(s.teamCode); return quotient(r.pf, r.pa); }).flatMap(run => {
      if(run.length === 1) return run;
      if(run.length === 2) return twoTeams(run);
      return byKey(run, tiebreakerWins(run)).flatMap(left => {
        if(left.length === 1) return left;
        if(left.length === 2) return twoTeams(left);
        ties.push({ codes: left.map(s => s.teamCode), playoff: 'round-robin' });
        return left;
      });
    });
  });

  // A tie is only final once the bracket's round robin is: every group match between its teams played.
  const codes = new Set(rows.map(s => s.teamCode));
  const own = group.filter(m => codes.has(sideOf(m.t1)) && codes.has(sideOf(m.t2)));
  out.ties = own.length && own.every(m => m.played) ? ties : [];
  return out;
}

// ---- Rosters (the snapshot's facilities[].rosterCsv: teamCode, player, level, gender) ---------------

/** @param {string[][]} rows  parseCSV of a rosterCsv */
export function teamRowsToRoster(rows){
  if(rows.length < 2) return [];
  const header = rows[0].map(h => h.trim());
  const idx = name => header.indexOf(name);
  const iCode = idx('teamCode'), iPlayer = idx('player'), iLevel = idx('level'), iGender = idx('gender');
  if(iCode < 0 || iPlayer < 0) return [];
  const cell = (row, i) => i > -1 ? (row[i] || '').trim() : '';
  return rows.slice(1)
    .map(row => ({ teamCode: cell(row, iCode), player: cell(row, iPlayer), level: cell(row, iLevel), gender: cell(row, iGender) }))
    .filter(r => r.teamCode && r.player);
}

/**
 * Every facility's roster rows, and the same by team in sheet order.
 * @returns {{ roster: object[], byCode: Map<string, object[]> }}
 */
export function buildTeamRoster(snapshot){
  const roster = ((snapshot && snapshot.facilities) || []).flatMap(f => teamRowsToRoster(parseCSV(f.rosterCsv || '')));
  const byCode = new Map();
  roster.forEach(r => {
    if(!byCode.has(r.teamCode)) byCode.set(r.teamCode, []);
    byCode.get(r.teamCode).push(r);
  });
  return { roster, byCode };
}

/** A team's players, lowest level first (sheet order within a level). */
export function teamRosterOf(byCode, teamCode){
  const list = byCode.get(teamCode) || [];
  const rank = r => { const n = parseFloat(r.level); return isNaN(n) ? Infinity : n; };
  return list.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(x => x.r);
}

/** "3.5" -> "Level 3.5"; anything else as written. */
export const teamLevelLabel = v => /^\d+(\.\d+)?$/.test(v) ? `Level ${v}` : v;
