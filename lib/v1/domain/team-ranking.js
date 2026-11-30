// Team bracket rankings built on matchups (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §2,
// §3, §5.4): the Pampanga Inter-Club's, chosen by events.json's `teamRanking: "inter-club"`, and the point measure
// (`pointMeasure`) its tables show and its rankings compare. Every other team event keeps teams.js's rankers.
//
// A bracket's record is counted from its matchups (buildTeamData's, each with its teamMatchupResult), so a
// matchup is won as the event decides it (on matches won, for an inter-club event) and a decider the other matches
// made unnecessary is never counted (deciders.js). Display only: the organiser decides who advances by typing it
// into the workbook's next slot.

import { sideOf, stageOf } from './teams.js';
import { isDecider, unneededDeciders } from './deciders.js';

/** The two point measures (events.json `pointMeasure`): points for minus against, or for over against. */
export const POINT_MEASURES = ['differential', 'quotient'];

/**
 * A record's point measure as a number for ranking: PF - PA, or PF / PA (Infinity for points scored and none
 * conceded, 0 for none either way).
 * @param {{ pf: number, pa: number }} rec
 * @param {'differential'|'quotient'} [measure]
 */
export function measureOf(rec, measure = 'quotient'){
  if(measure === 'differential') return rec.pf - rec.pa;
  return rec.pa > 0 ? rec.pf / rec.pa : (rec.pf > 0 ? Infinity : 0);
}

/** A measure's column heading: "PD" or "Q". */
export function measureLabel(measure){ return measure === 'differential' ? 'PD' : 'Q'; }

/** A measure's name in words, for a table's key. */
export function measureName(measure){ return measure === 'differential' ? 'point differential (PF − PA)' : 'quotient (PF ÷ PA)'; }

/**
 * A record's measure as a table shows it: "+11", "−7", "0" for the differential; three decimals for the quotient;
 * "—" before any point is in.
 * @param {{ pf: number, pa: number }} rec
 * @param {'differential'|'quotient'} [measure]
 */
export function measureText(rec, measure = 'quotient'){
  if(rec.pf + rec.pa === 0) return '—';
  if(measure === 'differential'){
    const d = rec.pf - rec.pa;
    return d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '0';
  }
  return rec.pa > 0 ? (rec.pf / rec.pa).toFixed(3) : '—';
}

/**
 * The match points a matchup result gives a side (§3): won 2-0 3, won 2-1 2, lost 1-2 1, lost 0-2 0. In general:
 * a winner 3 when the loser won no match, else 2; a loser 1 when it won a match, else 0. Nothing before it is final.
 * @param {{ state: string, winner: 1|2|null, pairs1: number, pairs2: number }} result
 * @param {1|2} n  the side
 */
export function matchPointsOf(result, n){
  if(!result || result.state !== 'final' || result.winner === null) return 0;
  const mine = n === 1 ? result.pairs1 : result.pairs2, theirs = n === 1 ? result.pairs2 : result.pairs1;
  return result.winner === n ? (theirs === 0 ? 3 : 2) : (mine > 0 ? 1 : 0);
}

/**
 * Each side's record in a bracket's matchups: matchups won and lost (final matchups), matches won and lost, points
 * for and against, match points, matchups played (final) and matchups listed. A match the matchup's other matches
 * made unnecessary (an unneeded decider) counts for nothing.
 * @param {object[]} matchups  buildTeamData's matchups, the bracket's
 * @param {{ deciderPoints?: boolean }} [options]  deciderPoints false: a decider's points count for no PF or PA
 *   (Prime's point differential is MD and WD only, §3); its win still counts for the matchup
 * @returns {Map<string, { muWon:number, muLost:number, won:number, lost:number, pf:number, pa:number,
 *                         matchPoints:number, played:number, matchups:number }>}  keyed by side
 */
export function teamBracketRecords(matchups, { deciderPoints = true } = {}){
  const out = new Map();
  const rec = side => {
    if(!out.has(side)) out.set(side, { muWon: 0, muLost: 0, won: 0, lost: 0, pf: 0, pa: 0, matchPoints: 0, played: 0, matchups: 0 });
    return out.get(side);
  };
  (matchups || []).forEach(mu => {
    const a = rec(mu.side1), b = rec(mu.side2);
    a.matchups++; b.matchups++;
    const skip = unneededDeciders(mu.matches);
    mu.matches.forEach(m => {
      if(!m.played || skip.has(m)) return;
      const [x, y] = sideOf(m.t1) === mu.side1 ? [m.t1Score, m.t2Score] : [m.t2Score, m.t1Score];
      if(x > y){ a.won++; b.lost++; } else if(y > x){ b.won++; a.lost++; }
      if(!deciderPoints && isDecider(m)) return;
      a.pf += x; a.pa += y;
      b.pf += y; b.pa += x;
    });
    const r = mu.result;
    if(r && r.state === 'final' && r.winner !== null){
      a.played++; b.played++;
      (r.winner === 1 ? a : b).muWon++;
      (r.winner === 1 ? b : a).muLost++;
      a.matchPoints += matchPointsOf(r, 1);
      b.matchPoints += matchPointsOf(r, 2);
    }
  });
  return out;
}

const EMPTY = Object.freeze({ muWon: 0, muLost: 0, won: 0, lost: 0, pf: 0, pa: 0, matchPoints: 0, played: 0, matchups: 0 });

// Split a list, sorted by key() highest first, into runs level on key(). Stable: a run keeps the list's order.
const runs = (list, key) => {
  const sorted = list.slice().sort((a, b) => key(b) - key(a));
  const out = [];
  for(let i = 0; i < sorted.length;){
    let j = i + 1;
    while(j < sorted.length && key(sorted[j]) === key(sorted[i])) j++;
    out.push(sorted.slice(i, j));
    i = j;
  }
  return out;
};

/** Matchups won by each of `codes` against the others of them, in final matchups. */
const headToHeadWins = (codes, matchups) => {
  const set = new Set(codes), wins = new Map(codes.map(c => [c, 0]));
  matchups.forEach(mu => {
    const r = mu.result;
    if(!set.has(mu.side1) || !set.has(mu.side2) || !r || r.state !== 'final' || r.winner === null) return;
    const w = r.winner === 1 ? mu.side1 : mu.side2;
    wins.set(w, wins.get(w) + 1);
  });
  return wins;
};

/** A bracket's round robin is over: it has matchups and every one is final. */
const bracketDone = matchups => matchups.length > 0 && matchups.every(mu => mu.result && (mu.result.state === 'final' || mu.result.state === 'tie'));

/**
 * The Pampanga Inter-Club's Choice and Select ranking (§2):
 *   1. matchups won
 *   then, among teams level on it:
 *   two teams     their head-to-head matchup
 *   three or more matches won, then the point measure, both over the whole bracket; two left level go to their
 *                 head-to-head matchup, three or more still level are Tied (the organiser's tiebreaker match)
 * Teams still level keep their STANDINGSCSV order. Once the bracket's matchups are all final, the returned array
 * carries `ties`: [{ codes, playoff: 'tiebreaker' }], one per group still level; before that, [].
 * @param {object[]} rows      the bracket's rows, each with a teamCode (a side of its matchups)
 * @param {object[]} matchups  the bracket's matchups (buildTeamData's)
 * @param {{ measure?: 'differential'|'quotient' }} [options]  the event's pointMeasure; default the differential
 */
export function rankInterClub(rows, matchups, { measure = 'differential' } = {}){
  const recs = teamBracketRecords(matchups);
  const recOf = s => recs.get(s.teamCode) || EMPTY;
  const ties = [];
  const two = pair => {
    const wins = headToHeadWins(pair.map(s => s.teamCode), matchups);
    return runs(pair, s => wins.get(s.teamCode)).flatMap(run => {
      if(run.length > 1) ties.push({ codes: run.map(s => s.teamCode), playoff: 'tiebreaker' });
      return run;
    });
  };
  const out = runs(rows, s => recOf(s).muWon).flatMap(level => {
    if(level.length === 1) return level;
    if(level.length === 2) return two(level);
    return runs(level, s => recOf(s).won).flatMap(run => {
      if(run.length === 1) return run;
      if(run.length === 2) return two(run);
      return runs(run, s => measureOf(recOf(s), measure)).flatMap(left => {
        if(left.length === 1) return left;
        if(left.length === 2) return two(left);
        ties.push({ codes: left.map(s => s.teamCode), playoff: 'tiebreaker' });
        return left;
      });
    });
  });
  out.ties = bracketDone(matchups) ? ties : [];
  return out;
}

/** A team event's group-stage matchups of one bracket: `group` as buildTeamData keys it (bracketKeyOf). */
export function bracketMatchups(matchups, group){
  return (matchups || []).filter(mu => stageOf(mu.side1) === null && mu.group === group);
}
