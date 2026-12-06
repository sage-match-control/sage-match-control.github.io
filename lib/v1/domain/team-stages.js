// A team day's stages, for the views that follow them (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md
// §6.2, §6.4, §6.6): the Hub's Standings tabs and their dropdown, the stage a day or a division is in now (the tab
// the Hub opens on, and the view the standings wall shows by itself), where a bracket's teams go next, and one team's
// path through the day for Match Finder's summary card.
//
// A day has one of two shapes, read from its data:
//   rounds     a second round robin (Choice, Day 1): tabs Round 1 · Round 2 · Playoffs
//   divisions  two divisions or more (Select and Prime, Day 2): a tab per division, its stage in the dropdown
// Any other team day (every past team event) has neither, and standingsStructure answers null for it.
//
// Pure functions of the DayModel (domain/model.js); nothing here reads the clock.

import { stageOf, slotOf, baseTeamOf, sideLabel, isGroupTeamCode, STAGES } from './teams.js';
import { bracketKeyOf, compareBrackets } from './brackets.js';
import { ROUND2_STAGE, matchUpSlots } from './team-rounds.js';
import { rankInterClub, rankPrime, isPrimeDivision, teamBracketRecords, bracketMatchups } from './team-ranking.js';

/** The playoff stages, in the order a team meets them. */
export const PLAYOFF_STAGES = ['QF', 'SF', 'Br', 'Fi'];
const isPlayoff = stage => PLAYOFF_STAGES.includes(stage);

/** A playoff stage as this event names it: the Final is the Gold match (§2). */
export const PLAYOFF_LABEL = { QF: 'Quarterfinal', SF: 'Semifinal', Br: 'Bronze', Fi: 'Gold' };
const PLAYOFF_PLURAL = { QF: 'Quarterfinals', SF: 'Semifinals', Br: 'Bronze match', Fi: 'Gold match' };

/** A matchup that needs nothing more: final, level, or with no match needed (an unneeded tiebreaker match). */
export function matchupSettled(model, mu){
  const r = mu.result;
  if(r && (r.state === 'final' || r.state === 'tie')) return true;
  return !!model.unneededGames && mu.matches.length > 0 && mu.matches.every(m => model.unneededGames.has(m));
}

const allSettled = (model, list) => list.length > 0 && list.every(mu => matchupSettled(model, mu));

/** The day's group-stage brackets of `division` (null: every team's), in bracket order. */
function bracketsOf(model, division = null){
  const keys = new Set();
  model.standings.forEach(s => {
    if(!isGroupTeamCode(s.teamCode) || (division !== null && (s.division || '').trim() !== division)) return;
    const k = bracketKeyOf(s.bracket);
    if(k !== null && k !== undefined) keys.add(k);
  });
  return [...keys].sort(compareBrackets);
}

const bracketName = k => typeof k === 'string' && k.length > 1 ? k : `Bracket ${k}`;
const roundTwo = model => (model.team && model.team.matchups || []).filter(mu => mu.stage === ROUND2_STAGE);
const groupStage = (model, division = null) => (model.team && model.team.matchups || [])
  .filter(mu => mu.stage === null && (division === null || mu.division === division));
const playoffsOf = (model, division = null) => (model.team && model.team.matchups || [])
  .filter(mu => isPlayoff(mu.stage) && (division === null || mu.division === division));

/**
 * The day's Standings tabs, or null for a day of neither shape.
 *   { kind: 'rounds' | 'divisions', label: the dropdown's name,
 *     tabs: [{ key, label, choices: [{ key, label }] }] }
 * A choice's key is 'all', 'playoffs', 'eliminations' or a bracket's key as a string ('A', '1'). Playoffs on a
 * day of rounds is a tab of its own with no choices.
 */
export function standingsStructure(model){
  if(!model || !model.team) return null;
  if(roundTwo(model).length){
    const r1 = bracketsOf(model);
    const r2 = (model.team.round2 || []).map(b => b.bracket);
    return {
      kind: 'rounds', label: 'Bracket',
      tabs: [
        { key: 'round1', label: 'Round 1', choices: [{ key: 'all', label: 'All brackets' }, ...r1.map(k => ({ key: String(k), label: bracketName(k) }))] },
        { key: 'round2', label: 'Round 2', choices: [{ key: 'all', label: 'All brackets' }, ...r2.map(k => ({ key: String(k), label: `Bracket ${k}` }))] },
        { key: 'playoffs', label: 'Playoffs', choices: [] },
      ],
    };
  }
  const divisions = model.team.divisions ? model.team.divisions.all : [];
  if(divisions.length >= 2){
    return {
      kind: 'divisions', label: 'Show',
      tabs: divisions.map(d => {
        const brackets = bracketsOf(model, d);
        const groups = brackets.length === 1
          ? [{ key: 'eliminations', label: 'Eliminations' }]
          : [{ key: 'all', label: 'All brackets' }, ...brackets.map(k => ({ key: String(k), label: bracketName(k) }))];
        return { key: d, label: d, choices: [...groups, { key: 'playoffs', label: 'Playoffs' }] };
      }),
    };
  }
  return null;
}

/**
 * The stage a day of rounds is in now: 'round1' until every Round 1 matchup is settled, then 'round2' until every
 * Round 2 matchup is, then 'playoffs' (§6.2: the standings wall moves on when a round's last matchup is played).
 * 'round1' while the day is not live.
 */
export function dayStage(model){
  if(!model.isLive) return 'round1';
  if(!allSettled(model, groupStage(model))) return 'round1';
  const r2 = roundTwo(model);
  if(r2.length && !allSettled(model, r2)) return 'round2';
  return 'playoffs';
}

/**
 * The stage a division is in now: its group stage ('groups', or 'eliminations' for a division of one bracket)
 * until every one of its group-stage matchups is settled, then 'playoffs'. The group stage while the day is not live.
 */
export function divisionStage(model, division){
  const group = bracketsOf(model, division).length === 1 ? 'eliminations' : 'groups';
  if(!model.isLive) return group;
  return allSettled(model, groupStage(model, division)) ? 'playoffs' : group;
}

/**
 * What the Standings open on by themselves: { tab, choice } (choice null for a tab without choices). On a day of
 * rounds, the round in play; on a day of divisions, `tab` (default the first division) at its division's stage.
 */
export function autoStandingsView(model, structure = standingsStructure(model), tab = null){
  if(!structure) return null;
  if(structure.kind === 'rounds'){
    const stage = dayStage(model);
    return { tab: stage, choice: stage === 'playoffs' ? null : 'all' };
  }
  const t = structure.tabs.find(x => x.key === tab) || structure.tabs[0];
  const stage = divisionStage(model, t.key);
  return { tab: t.key, choice: stage === 'playoffs' ? 'playoffs' : t.choices[0].key };
}

/**
 * The view to show, from what the reader chose last (`saved`: { tab, choice, auto }) and what the day would open
 * on now. The saved choice holds while the day is still at the stage it was saved at (`auto`, autoSignature's);
 * once the play has moved on, the Standings open on the new stage. A saved tab or choice the day doesn't have is
 * dropped.
 */
export function resolveStandingsView(structure, saved, model){
  if(!structure) return null;
  const tabOk = saved && structure.tabs.find(t => t.key === saved.tab);
  if(tabOk && saved.auto === autoSignature(model, structure, saved.tab)){
    const choiceOk = tabOk.choices.length === 0 ? null : (tabOk.choices.find(c => c.key === saved.choice) || tabOk.choices[0]).key;
    return { tab: tabOk.key, choice: choiceOk };
  }
  return autoStandingsView(model, structure, tabOk ? saved.tab : null);
}

/** The stage a saved view is checked against: the day's (rounds) or the tab's division's (divisions). */
export function autoSignature(model, structure, tab){
  if(!structure) return null;
  return structure.kind === 'rounds' ? dayStage(model) : divisionStage(model, tab);
}

// ---- where a bracket's teams go next ----------------------------------------------------------------------------

/**
 * Every placeholder slot the day's matchUps name ("RR2-A", "QF-1A", "SF-P1"), with the side now in it:
 * Map slot -> { slot, side, team (the typed team's code, or null), stage, division, matchup }.
 */
export function slotsNamed(model){
  const out = new Map();
  (model.team.matchups || []).forEach(mu => {
    const [a, b] = matchUpSlots(mu.matchUp);
    [[a, mu.side1], [b, mu.side2]].forEach(([slot, side]) => {
      if(!slot || out.has(slot) || stageOf(slot) === null) return;
      out.set(slot, { slot, side, team: baseTeamOf(side, model.team.rowByCode), stage: stageOf(slot), division: mu.division, matchup: mu });
    });
  });
  return out;
}

/**
 * Where a bracket's top teams go (§4.1's slots): { places, stage, text, slots: [{ slot, label, side, team }] }, or
 * null when no slot of the day is fed by it.
 *   round 'round1'  a Round 1 bracket letter feeds RR2-<letter>
 *   round 'round2'  a Round 2 bracket n feeds SF-<n>
 *   round 'groups'  a division's bracket <L> feeds slots <place><L> ("QF-1A", "QF-2A")
 *   round 'eliminations'  a division's one bracket feeds its first playoff stage's slots ("SF-P1" ... "SF-P4")
 * @param {object} model
 * @param {'round1'|'round2'|'groups'|'eliminations'} round
 * @param {string|number} bracket  the bracket's key
 * @param {string|null} [division]
 */
export function bracketAdvance(model, round, bracket, division = null){
  const named = slotsNamed(model);
  const seedLabels = (model.event && model.event.seedLabels) || {};
  const key = String(bracket);
  let slots = [];
  let stage = null;
  if(round === 'round1'){
    slots = [...named.values()].filter(s => s.stage === ROUND2_STAGE && slotOf(s.slot) === key);
    stage = ROUND2_STAGE;
  } else if(round === 'round2'){
    slots = [...named.values()].filter(s => s.slot === `SF-${key}`);
    stage = 'SF';
  } else if(round === 'groups'){
    slots = [...named.values()].filter(s => isPlayoff(s.stage) && (division === null || s.division === division) && new RegExp(`^\\d${key}$`).test(slotOf(s.slot)))
      .sort((x, y) => parseInt(slotOf(x.slot), 10) - parseInt(slotOf(y.slot), 10));
    stage = slots.length ? slots[0].stage : null;
  } else if(round === 'eliminations'){
    const own = [...named.values()].filter(s => isPlayoff(s.stage) && (division === null || s.division === division));
    const first = PLAYOFF_STAGES.find(st => own.some(s => s.stage === st));
    slots = own.filter(s => s.stage === first && /^[A-Za-z]?\d+$/.test(slotOf(s.slot)))
      .sort((x, y) => parseInt(slotOf(x.slot).replace(/^\D/, ''), 10) - parseInt(slotOf(y.slot).replace(/^\D/, ''), 10));
    stage = first || null;
  }
  if(round === 'groups' || round === 'eliminations'){
    const typed = typedOverSlots(model, round, key, division, slots);
    if(typed.length){
      const placeOf = s => s.place ?? (round === 'groups' ? parseInt(slotOf(s.slot), 10) : parseInt(slotOf(s.slot).replace(/^\D/, ''), 10));
      slots = [...slots, ...typed].sort((x, y) => placeOf(x) - placeOf(y));
      stage = stage || typed[0].stage;
    }
  }
  if(!slots.length) return null;
  const places = slots.length;
  const where = stage === ROUND2_STAGE ? `Round 2 · ${round2Name(model, key)}` : `the ${PLAYOFF_PLURAL[stage] || STAGES[stage]?.label || stage}`;
  const text = places === 1 ? `The winner goes to ${where}` : `The top ${places} go to ${where}`;
  return {
    places, stage, text,
    slots: slots.map(s => ({ slot: s.slot, label: seedLabels[s.slot] || s.slot, side: s.side, team: s.team })),
  };
}

/**
 * The bracket's next-round slots whose name the workbook has replaced with the team typed in ("QF-1C v QF-2B" read
 * "QF-SC5 v QF-2B" once SC5 is typed: the Pampanga Inter-Club's Day 2 workbook), with the place each one is, from
 * its position in the division's first playoff stage:
 *   groups        side 1 of a matchup is a bracket's 1st place, side 2 its 2nd ("QF-1A v QF-2D")
 *   eliminations  the stage's n-th matchup (in match order) is seed n v seed 2k + 1 - n, of k matchups
 *                 ("SF-P1 v SF-P4", "SF-P2 v SF-P3")
 * Each { slot (the name it had, "QF-1C"), side, team, stage, division, place }; a place `named` already holds is
 * skipped. Only teams of this bracket count.
 */
function typedOverSlots(model, round, key, division, named){
  const rowByCode = model.team.rowByCode;
  const own = (model.team.matchups || []).filter(mu => isPlayoff(mu.stage) && (division === null || mu.division === division));
  const stage = PLAYOFF_STAGES.find(st => own.some(mu => mu.stage === st));
  if(!stage) return [];
  const first = own.filter(mu => mu.stage === stage);
  const prefix = round === 'eliminations'
    ? ((named.map(s => /^([A-Za-z]?)\d+$/.exec(slotOf(s.slot))).find(Boolean) || [])[1] ?? (division || '').charAt(0).toUpperCase())
    : '';
  const placeOfName = s => round === 'groups' ? parseInt(slotOf(s.slot), 10) : parseInt(slotOf(s.slot).replace(/^\D/, ''), 10);
  const taken = new Set(named.map(placeOfName));
  const out = [];
  first.forEach((mu, i) => {
    matchUpSlots(mu.matchUp).forEach((name, n) => {
      if(!name) return;
      const team = slotOf(name);
      const row = rowByCode.get(team);
      if(!row || !isGroupTeamCode(team) || String(bracketKeyOf(row.bracket)) !== key) return;
      const place = round === 'groups' ? n + 1 : (n === 0 ? i + 1 : 2 * first.length - i);
      if(taken.has(place)) return;
      taken.add(place);
      out.push({ slot: `${stage}-${round === 'groups' ? `${place}${key}` : `${prefix}${place}`}`, side: n === 0 ? mu.side1 : mu.side2,
        team, stage, division: mu.division, place });
    });
  });
  return out;
}

const round2Name = (model, letter) => {
  const b = (model.team.round2 || []).find(x => x.from.includes(letter));
  if(b) return `Bracket ${b.bracket}`;
  const entry = Object.entries((model.event && model.event.round2) || {}).find(([, from]) => from.includes(letter));
  return entry ? `Bracket ${entry[0]}` : 'Round 2';
};

// ---- one team's path through the day -----------------------------------------------------------------------------

const EMPTY_REC = Object.freeze({ muWon: 0, muLost: 0, won: 0, lost: 0, pf: 0, pa: 0, matchPoints: 0, played: 0, matchups: 0 });

/**
 * A bracket's rows ranked as its table ranks them (rankInterClub, or rankPrime for Prime's), once any of its matches
 * is in: { ranked, recs (teamBracketRecords'), anyPlayed, rankOf(code) (a tie shares the higher rank), tieOf(code) }.
 * Given `advance` (bracketAdvance's, the next-round slots the bracket feeds), a team the workbook has typed into a
 * slot takes that slot's place whatever the rules say: the organiser's entry wins (owner, 6 Dec 2026). `teamOf(row)`
 * is the team a row is (a Round 2 seat's typed team); by default its teamCode.
 */
export function rankBracket(model, rows, matchups, prime, advance = null, teamOf = s => s.teamCode){
  return rankedBracket(model, rows, matchups, prime, advance, teamOf);
}

/**
 * `ranked` with the teams typed into `advance`'s slots moved to those slots' places (slot i is place i + 1), the
 * other rows filling the places left in `ranked`'s order. A tie with a typed team in it is dropped (the organiser
 * has settled it), and so is one whose teams are no longer side by side. Unchanged when no slot holds one of the rows.
 */
function followTyped(ranked, advance, teamOf){
  if(!advance || !advance.slots.some(x => x.team)) return ranked;
  const out = new Array(ranked.length).fill(null);
  const typed = new Set();
  advance.slots.forEach((x, i) => {
    if(!x.team || i >= out.length) return;
    const row = ranked.find(s => teamOf(s) === x.team);
    if(!row || typed.has(row)) return;
    out[i] = row;
    typed.add(row);
  });
  if(!typed.size) return ranked;
  const rest = ranked.filter(s => !typed.has(s));
  for(let i = 0, k = 0; i < out.length; i++) if(!out[i]) out[i] = rest[k++];
  const typedCodes = new Set([...typed].map(s => s.teamCode));
  const at = new Map(out.map((s, i) => [s.teamCode, i]));
  out.ties = (ranked.ties || []).filter(t => {
    if(t.codes.some(c => typedCodes.has(c))) return false;
    const places = t.codes.map(c => at.get(c)).sort((a, b) => a - b);
    return places.every((p, i) => i === 0 || p === places[i - 1] + 1);
  });
  return out;
}

/** A bracket's ranked rows, with each row's shared rank (a tie shares the higher one) and the ties. */
function rankedBracket(model, rows, matchups, prime, advance = null, teamOf = s => s.teamCode){
  const recs = teamBracketRecords(matchups, { deciderPoints: !prime });
  const anyPlayed = rows.some(s => { const r = recs.get(s.teamCode); return r && (r.won + r.lost > 0 || r.pf + r.pa > 0); });
  const computed = anyPlayed ? (prime ? rankPrime : rankInterClub)(rows, matchups, { measure: model.event.pointMeasure }) : rows.slice();
  const ranked = followTyped(computed, advance, teamOf);
  const ties = ranked.ties || [];
  const tieOf = code => ties.find(t => t.codes.includes(code)) || null;
  const rankOf = code => {
    const t = tieOf(code);
    const i = t ? ranked.findIndex(s => t.codes.includes(s.teamCode)) : ranked.findIndex(s => s.teamCode === code);
    return i + 1;
  };
  return { ranked, recs, anyPlayed, rankOf, tieOf };
}

/** A matchup's result from `side`'s point of view: 'won' | 'lost' | 'live' | 'upcoming' | 'level' and the text. */
function resultFor(model, mu, n){
  const r = mu.result;
  const mine = n === 1 ? r.pairs1 : r.pairs2, theirs = n === 1 ? r.pairs2 : r.pairs1;
  if(r.state === 'final' && r.winner !== null) return { state: r.winner === n ? 'won' : 'lost', text: `${r.winner === n ? 'Won' : 'Lost'} ${mine}–${theirs}` };
  if(r.state === 'tie') return { state: 'level', text: `Level ${mine}–${theirs}` };
  const live = model.isLive ? mu.matches.filter(m => m.liveCourt && !m.played) : [];
  if(live.length) return { state: 'live', text: `Live · ${courtsText(live.map(m => m.liveCourt))}${r.played ? ` · ${mine}–${theirs}` : ''}`, courts: live.map(m => m.liveCourt) };
  if(r.state === 'in-progress') return { state: 'live', text: `In progress · ${mine}–${theirs}` };
  return { state: 'upcoming', text: [mu.times[0], courtsText(mu.courts)].filter(Boolean).join(' · ') };
}

/** Court labels as one line: "Court 3", "Courts 1–3", "Courts 2, 5". */
export function courtsText(courts){
  const nums = courts.map(c => { const m = /(\d+)\s*$/.exec(String(c)); return m ? parseInt(m[1], 10) : null; });
  if(!nums.length) return '';
  if(nums.some(n => n === null)) return [...new Set(courts)].join(', ');
  const s = [...new Set(nums)].sort((a, b) => a - b);
  if(s.length === 1) return `Court ${s[0]}`;
  return s.every((v, i) => i === 0 || v === s[i - 1] + 1) ? `Courts ${s[0]}–${s[s.length - 1]}` : `Courts ${s.join(', ')}`;
}

const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;

/**
 * One team's day, for Match Finder's summary card (§6.4, §6.6):
 *   division     the team's division, or null
 *   prime        whether it plays by Prime's rules (match points, MD and WD only in PF and PA)
 *   standing     the group stage it is in last (Round 2 once it holds a Round 2 seat): { round, label, bracket,
 *                tab, choice, rank, of, rec, played, done, tied, ranked, progress }, or null; given `settled` (the
 *                Hub) rank is null and tied false until it says the bracket is settled (`ranked`), and progress
 *                { played, total } counts its matchups
 *   rounds       Progression: a row per stage reached, { name, text, state, tab, choice, opponent? }
 *   status       { text, kind } or null; kind 'live' | 'gold' | 'silver' | 'bronze' | 'in' | 'out'
 *   now          { kind: 'live' | 'next', matchup, side, opponent, when, score } or null
 * `tab` and `choice` say where in Standings a row's link opens (standingsStructure's keys); null on a day of
 * neither shape.
 * @param {object} model  the DayModel
 * @param {string} base   the team's group-stage code
 * @param {{ settled?: ((where: { round: string|null, bracket: string|number, division: string|null, matchups: object[] }) => boolean)|null }} [options]
 */
export function teamPath(model, base, { settled = null } = {}){
  const rowByCode = model.team.rowByCode;
  const row = rowByCode.get(base);
  if(!row) return null;
  const structure = standingsStructure(model);
  const division = (row.division || '').trim() || null;
  const prime = isPrimeDivision(division);
  const seedLabels = (model.event && model.event.seedLabels) || {};
  const sideN = mu => baseTeamOf(mu.side1, rowByCode) === base ? 1 : baseTeamOf(mu.side2, rowByCode) === base ? 2 : 0;
  const own = model.team.matchups.filter(mu => sideN(mu) > 0);
  const opponentOf = mu => { const other = sideN(mu) === 1 ? mu.side2 : mu.side1; return sideLabel(other, rowByCode, seedLabels); };
  const tabFor = (round, bracket) => {
    if(!structure) return { tab: null, choice: null };
    if(structure.kind === 'rounds') return round === 'playoffs' ? { tab: 'playoffs', choice: null } : { tab: round, choice: String(bracket) };
    if(round === 'playoffs') return { tab: division, choice: 'playoffs' };
    return { tab: division, choice: round === 'eliminations' ? 'eliminations' : String(bracket) };
  };

  // Round 1 (or a division's group stage)
  const bracket = bracketKeyOf(row.bracket);
  const singleBracket = bracketsOf(model, division).length === 1 && structure && structure.kind === 'divisions';
  const r1Round = structure && structure.kind === 'divisions' ? (singleBracket ? 'eliminations' : 'groups') : 'round1';
  const r1Rows = model.standings.filter(s => isGroupTeamCode(s.teamCode) && bracketKeyOf(s.bracket) === bracket);
  const r1Matchups = bracketMatchups(model.team.matchups, bracket);
  const r1Advance = bracketAdvance(model, r1Round, bracket, division);
  const r1 = rankedBracket(model, r1Rows, r1Matchups, prime, r1Advance);
  const r1Label = r1Round === 'eliminations' ? 'Eliminations' : structure && structure.kind === 'rounds' ? `Round 1 · ${bracketName(bracket)}` : bracketName(bracket);
  // settled (the Hub: domain/bracket-settled.js's bracketSettled): a bracket it says is not settled yet has no rank and
  // no tie; `ranked` says which. Without it every bracket ranks (Control Center).
  const progressOf = list => ({ played: list.filter(mu => matchupSettled(model, mu)).length, total: list.length });
  const r1Ranked = !settled || settled({ round: structure ? r1Round : null, bracket, division, matchups: r1Matchups });
  const standings = [{
    round: r1Round, label: r1Label, bracket, ...tabFor(r1Round, bracket),
    rank: r1Ranked ? r1.rankOf(base) : null, of: r1Rows.length, rec: r1.recs.get(base) || EMPTY_REC, played: r1.anyPlayed,
    done: allSettled(model, r1Matchups), tied: r1Ranked && !!r1.tieOf(base) && allSettled(model, r1Matchups),
    advance: r1Advance, ranked: r1Ranked, progress: progressOf(r1Matchups),
  }];

  // Round 2, once the team holds one of its seats
  const seat = (model.team.round2 || []).find(b => b.rows.some(r => r.team === base));
  if(seat){
    const seatRow = seat.rows.find(r => r.team === base);
    const r2Advance = bracketAdvance(model, 'round2', seat.bracket, division);
    const r2 = rankedBracket(model, seat.rows, seat.matchups, false, r2Advance, r => r.team);
    const r2Ranked = !settled || settled({ round: 'round2', bracket: seat.bracket, division, matchups: seat.matchups });
    standings.push({
      round: 'round2', label: `Round 2 · Bracket ${seat.bracket}`, bracket: seat.bracket, ...tabFor('round2', seat.bracket),
      rank: r2Ranked ? r2.rankOf(seatRow.teamCode) : null, of: seat.rows.length, rec: r2.recs.get(seatRow.teamCode) || EMPTY_REC, played: r2.anyPlayed,
      done: allSettled(model, seat.matchups), tied: r2Ranked && !!r2.tieOf(seatRow.teamCode) && allSettled(model, seat.matchups),
      advance: r2Advance, ranked: r2Ranked, progress: progressOf(seat.matchups),
    });
  }

  // Progression: the group rows, then a row per playoff matchup the team is in
  const groupRow = s => {
    const advancing = s.advance && s.advance.slots.some(x => x.team === base);
    let text, state;
    if(!s.played){ text = `${s.of} teams · not started`; state = 'upcoming'; }
    else if(!s.ranked){
      // Held: the bracket's ranking waits for the workbook to fill the next round's slots.
      text = s.done ? `All ${s.progress.total} matchups played` : `${s.progress.played} of ${s.progress.total} matchups played`;
      state = advancing ? 'won' : s.done ? 'level' : 'live';
      if(advancing) text += ` · ${s.advance.stage === ROUND2_STAGE ? 'into Round 2' : `into the ${PLAYOFF_PLURAL[s.advance.stage]}`}`;
    }
    else if(s.done){
      text = `${s.tied ? 'Tied ' : 'Finished '}${ordinal(s.rank)} of ${s.of}`;
      state = advancing ? 'won' : (s.advance && !s.tied && s.rank > s.advance.places) ? 'lost' : 'level';
      if(advancing) text += ` · ${s.advance.stage === ROUND2_STAGE ? 'into Round 2' : `into the ${PLAYOFF_PLURAL[s.advance.stage]}`}`;
    } else { text = `#${s.rank} of ${s.of} now`; state = 'live'; }
    return { name: s.label, text, state, tab: s.tab, choice: s.choice };
  };
  const playoffMatchups = own.filter(mu => isPlayoff(mu.stage))
    .sort((a, b) => PLAYOFF_STAGES.indexOf(a.stage) - PLAYOFF_STAGES.indexOf(b.stage));
  const rounds = [
    ...standings.map(groupRow),
    ...playoffMatchups.map(mu => {
      const res = resultFor(model, mu, sideN(mu));
      return { name: PLAYOFF_LABEL[mu.stage], opponent: opponentOf(mu), text: res.text, state: res.state, ...tabFor('playoffs') };
    }),
  ];

  // The status
  const playing = model.isLive && own.some(mu => mu.matches.some(m => m.liveCourt && !m.played));
  const last = playoffMatchups[playoffMatchups.length - 1];
  const lastRes = last ? resultFor(model, last, sideN(last)) : null;
  const latest = standings[standings.length - 1];
  let status = null;
  if(playing) status = { text: 'Playing now', kind: 'live' };
  else if(last && last.stage === 'Fi' && lastRes.state === 'won') status = { text: 'Champions', kind: 'gold' };
  else if(last && last.stage === 'Fi' && lastRes.state === 'lost') status = { text: 'Runners-up', kind: 'silver' };
  else if(last && last.stage === 'Br' && lastRes.state === 'won') status = { text: 'Bronze medal', kind: 'bronze' };
  else if(last && last.stage === 'Br' && lastRes.state === 'lost') status = { text: '4th place', kind: 'out' };
  else if(last && lastRes.state !== 'won' && lastRes.state !== 'lost') status = { text: `In the ${PLAYOFF_PLURAL[last.stage]}`, kind: 'in' };
  else if(last && last.stage === 'QF' && lastRes.state === 'lost') status = { text: 'Out in the Quarterfinals', kind: 'out' };
  else if(last && lastRes.state === 'lost') status = { text: `Lost the ${PLAYOFF_LABEL[last.stage]}`, kind: 'in' };
  else if(last && lastRes.state === 'won') status = { text: `Won the ${PLAYOFF_LABEL[last.stage]}`, kind: 'in' };
  // A team typed into a Round 2 seat is in Round 2 from then on, before its first match there.
  else if(model.isLive && (latest.played || latest.round === 'round2')){
    const advancing = latest.advance && latest.advance.slots.some(x => x.team === base);
    const filled = latest.advance && latest.advance.slots.every(x => x.team);
    if(!latest.done) status = { text: latest.round === 'round2' ? 'In Round 2' : latest.round === 'round1' ? 'In Round 1' : latest.round === 'eliminations' ? 'In the eliminations' : 'In the group stage', kind: 'in' };
    else if(advancing) status = { text: latest.advance.stage === ROUND2_STAGE ? 'Into Round 2' : `Into the ${PLAYOFF_PLURAL[latest.advance.stage]}`, kind: 'in' };
    else if(latest.advance && !latest.tied && (filled || (latest.rank !== null && latest.rank > latest.advance.places))) status = { text: 'Did not advance', kind: 'out' };
    else if(latest.tied) status = { text: 'Tied', kind: 'in' };
  }

  // Playing now, or the next matchup
  let now = null;
  const liveMu = model.isLive ? own.find(mu => mu.matches.some(m => m.liveCourt && !m.played)) : null;
  const nextMu = liveMu || own.find(mu => !matchupSettled(model, mu));
  if(nextMu){
    const n = sideN(nextMu), r = nextMu.result;
    const liveCourts = nextMu.matches.filter(m => m.liveCourt && !m.played).map(m => m.liveCourt);
    now = {
      kind: liveMu ? 'live' : 'next', matchup: nextMu, opponent: opponentOf(nextMu),
      when: liveMu ? courtsText(liveCourts) : [nextMu.times[0], courtsText(nextMu.courts)].filter(Boolean).join(' · '),
      score: model.isLive && r.played > 0 ? `${n === 1 ? r.pairs1 : r.pairs2}–${n === 1 ? r.pairs2 : r.pairs1}` : null,
      stage: nextMu.stage === ROUND2_STAGE ? `Round 2 · Bracket ${nextMu.group}` : isPlayoff(nextMu.stage) ? PLAYOFF_LABEL[nextMu.stage]
        : nextMu.stage === 'TB' ? 'Tiebreaker' : standings[0].label,
    };
  }

  return { division, prime, standing: latest, standings, rounds, status, now };
}
