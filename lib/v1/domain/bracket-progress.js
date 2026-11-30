// Mission Control's Bracket progress card (sage-docs/docs/specs/.../pampanga-interclub-year-end-2026-spec.md §6.5, §6.6,
// §7.12): a row per bracket of the round the standings wall shows (team-wall.js's wallStandingsPlan), so the desk and
// the crowd see the same round. A bracket being played shows how many of its matchups are settled; a finished one
// shows who won it and where they go next, and whether the organiser has typed them into that slot yet (Q28): the
// reminder for the typed slots. A bracket left level where it matters reads Tied, for the organiser's tiebreaker match.
//
//   view 'round1'        Choice's Round 1 brackets A to N, each feeding RR2-<letter>
//   view 'round2'        Choice's Round 2 brackets 1 to 4, each feeding SF-<n>
//   view 'groups'        a division's brackets (Select's A to D), each feeding its quarterfinal slots (QF-1A, QF-2A)
//   view 'eliminations'  a division of one bracket (Prime), one row feeding its semifinal slots (SF-P1 ... SF-P4)
//   view 'playoffs'      each playoff matchup: the quarterfinals, the semifinals, Gold and Bronze. A quarterfinal's or a
//                        semifinal's winner goes to the next stage's slot of the same number (QF3 -> SF-S3, SF1 ->
//                        Fi-1), a semifinal's loser to Bronze's (SF1 -> Br-1), as §4.1 lays the slots out
//
// Pure functions of the DayModel; nothing here reads the clock or the page.

import { standingsStructure, matchupSettled, slotsNamed, rankBracket, bracketAdvance, PLAYOFF_STAGES } from './team-stages.js';
import { isGroupTeamCode, baseTeamOf, teamNameOf, slotOf } from './teams.js';
import { bracketKeyOf } from './brackets.js';
import { bracketMatchups, isPrimeDivision } from './team-ranking.js';
import { matchUpSlots } from './team-rounds.js';
import { unneededDeciders } from './deciders.js';

/** How a view reads in the card's title ("Bracket progress · Round 1"). */
export const PROGRESS_VIEW_LABEL = { round1: 'Round 1', round2: 'Round 2', groups: 'Groups', eliminations: 'Eliminations', playoffs: 'Playoffs' };

const nameOf = (model, code) => (code ? (teamNameOf(code, model.team.rowByCode) || code) : '');
const andList = list => list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;

/** A slot's order within its stage: its number, then the rest ("QF-1A" < "QF-1B" < "QF-2A"; "SF-S1" < "SF-S2"). */
function slotOrder(slot){
  const s = String(slotOf(slot) ?? '');
  const n = /(\d+)/.exec(s);
  return [n ? parseInt(n[1], 10) : Infinity, s.replace(/\d+/, '')];
}
const bySlot = (x, y) => { const a = slotOrder(x), b = slotOrder(y); return a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0); };

/**
 * Who goes where once a bracket or a matchup is settled, and what the row reads:
 *   moves  [{ team, name, slot, filled, holds }]: `team` should go into `slot`; `filled` once the slot holds it;
 *          `holds` the team the slot holds instead (a different code typed), or null
 *   state  'in' (every move made: ✓) or 'type' (a move still to make: amber, with Done)
 */
function movesOf(model, pairs){
  const named = slotsNamed(model);
  const moves = pairs.filter(p => p.slot).map(({ team, slot }) => {
    const now = named.get(slot);
    const typed = now ? now.team : null;
    return { team, name: nameOf(model, team), slot, filled: typed === team, holds: typed && typed !== team ? typed : null };
  });
  return { moves, state: moves.every(m => m.filled) ? 'in' : 'type' };
}

/** "B2 won · in RR2-B ✓" or "B2 won · type B2 into RR2-B" (and every move still to make). */
// A row the desk has ticked Done reads tickedText: "B2 won · B2 into RR2-B, ticked off".
function tickedText(lead, moves){ return `${lead} · ${andList(moves.filter(m => !m.filled).map(m => `${m.team} into ${m.slot}`))}, ticked off`; }
function movesText(lead, moves, state){
  if(state === 'in') return `${lead} · in ${andList(moves.map(m => m.slot))} ✓`;
  const left = moves.filter(m => !m.filled);
  return `${lead} · type ${andList(left.map(m => `${m.team} into ${m.slot}${m.holds ? ` (it holds ${m.holds})` : ''}`))}`;
}

/**
 * One group-stage bracket's row: { key, label, unit: 'matchups', done, total, state, text, moves, tied, doneKey }.
 *   state  'not-started' | 'playing' | 'tie' | 'type' | 'in'
 * `rows` are the bracket's table rows (a Round 2 bracket's seats), `teamOf(row)` the team a row is.
 */
function groupRow(model, { key, label, rows, matchups, prime, round, bracket, division, teamOf = r => r.teamCode }){
  const total = matchups.length;
  const done = matchups.filter(mu => matchupSettled(model, mu)).length;
  const base = { key, label, unit: 'matchups', done, total, moves: [], tied: [], doneKey: null };
  if(done < total || total === 0){
    const started = matchups.some(mu => mu.matches.some(m => m.played));
    return { ...base, state: started ? 'playing' : 'not-started', text: `${done} of ${total} matchups` };
  }
  const advance = bracketAdvance(model, round, bracket, division);
  const ranked = rankBracket(model, rows, matchups, prime);
  const places = advance ? advance.places : 1;
  // A tie that reaches the places that advance is the organiser's: Tied until they type who goes through.
  const tie = (ranked.ranked.ties || []).find(t => t.codes.some(c => ranked.rankOf(c) <= places));
  const teamAt = i => { const r = ranked.ranked[i]; return r ? teamOf(r) : null; };
  if(!advance) {
    const winner = teamAt(0);
    return { ...base, state: 'in', text: tie ? `Tied: ${tie.codes.join(', ')}` : `${nameOf(model, winner)} won` };
  }
  if(tie){
    const typed = advance.slots.every(s => s.team);
    if(typed){
      const moves = advance.slots.map(s => ({ team: s.team, name: nameOf(model, s.team), slot: s.slot, filled: true, holds: null }));
      return { ...base, state: 'in', moves, text: `${andList(moves.map(m => m.team))} · in ${andList(moves.map(m => m.slot))} ✓` };
    }
    const codes = tie.codes.map(c => { const r = rows.find(x => x.teamCode === c); return r ? (teamOf(r) || c) : c; });
    return { ...base, state: 'tie', tied: codes, text: `Tied: ${codes.join(', ')} · ${tie.playoff === 'organiser' ? 'the organiser decides' : 'tiebreaker match'}` };
  }
  const { moves, state } = movesOf(model, advance.slots.map((s, i) => ({ team: teamAt(i), slot: s.slot })));
  const lead = places === 1 ? `${moves[0].name} won` : `${andList(moves.map(m => m.name))} finished top ${places}`;
  return { ...base, state, moves, text: movesText(lead, moves, state), tickedText: tickedText(lead, moves), doneKey: doneKeyOf(key, moves) };
}

/** What the Done tick remembers: the row and the moves it was ticked for, so a changed result asks again. */
const doneKeyOf = (key, moves) => `${key}:${moves.map(m => `${m.team}>${m.slot}`).join(',')}`;

/** A division's (null: the day's) group-stage brackets, as the Standings' dropdown lists them. */
function groupBrackets(model, structure, view, division){
  if(structure.kind === 'rounds'){
    const tab = structure.tabs.find(t => t.key === 'round1');
    return tab.choices.filter(c => c.key !== 'all').map(c => c.key);
  }
  const own = model.standings.filter(s => isGroupTeamCode(s.teamCode) && (s.division || '').trim() === division);
  if(view === 'eliminations') return own.length ? [String(bracketKeyOf(own[0].bracket))] : [];
  const tab = structure.tabs.find(t => t.key === division);
  return tab ? tab.choices.filter(c => !['all', 'playoffs', 'eliminations'].includes(c.key)).map(c => c.key) : [];
}

const PLAYOFF_ROW = { QF: 'QF', SF: 'SF', Fi: 'Gold', Br: 'Bronze' };

/** The playoff rows of a division (null: the day's), in the order a team meets them. */
function playoffRows(model, division){
  const list = (model.team.matchups || []).filter(mu => PLAYOFF_STAGES.includes(mu.stage) && (division === null || mu.division === division));
  const named = [...slotsNamed(model).values()].filter(s => division === null || s.division === division);
  const slotsOf = stage => named.filter(s => s.stage === stage).map(s => s.slot).sort(bySlot);
  const firstSlot = mu => matchUpSlots(mu.matchUp)[0] || '';
  const rows = [];
  ['QF', 'SF', 'Fi', 'Br'].forEach(stage => {
    const own = list.filter(mu => mu.stage === stage).sort((a, b) => bySlot(firstSlot(a), firstSlot(b)));
    own.forEach((mu, i) => {
      const n = own.length > 1 ? i + 1 : null;
      const label = stage === 'QF' || stage === 'SF' ? `${PLAYOFF_ROW[stage]}${n ?? ''}` : PLAYOFF_ROW[stage];
      const skip = unneededDeciders(mu.matches);
      const needed = mu.matches.filter(m => !skip.has(m) && !(model.unneededGames && model.unneededGames.has(m)));
      const total = needed.length, done = needed.filter(m => m.played).length;
      const key = `${stage}-${i + 1}`;
      const base = { key, label, unit: 'matches', done, total, moves: [], tied: [], doneKey: null };
      const r = mu.result;
      if(!(r.state === 'final' && r.winner !== null)){
        return rows.push({ ...base, state: done > 0 ? 'playing' : 'not-started', text: `${done} of ${total} matches` });
      }
      const winner = baseTeamOf(r.winner === 1 ? mu.side1 : mu.side2, model.team.rowByCode);
      const loser = baseTeamOf(r.winner === 1 ? mu.side2 : mu.side1, model.team.rowByCode);
      if(stage === 'Fi' || stage === 'Br'){
        return rows.push({ ...base, state: 'in', text: `${nameOf(model, winner)} won ${PLAYOFF_ROW[stage]}` });
      }
      const next = stage === 'QF' ? [{ team: winner, slot: slotsOf('SF')[i] || null }]
        : [{ team: winner, slot: slotsOf('Fi')[i] || null }, { team: loser, slot: slotsOf('Br')[i] || null }];
      const { moves, state } = movesOf(model, next);
      if(!moves.length) return rows.push({ ...base, state: 'in', text: `${nameOf(model, winner)} won` });
      rows.push({ ...base, state, moves, text: movesText(`${nameOf(model, winner)} won`, moves, state), tickedText: tickedText(`${nameOf(model, winner)} won`, moves), doneKey: doneKeyOf(key, moves) });
    });
  });
  return rows;
}

/**
 * The rows of one view: a division's (null on a day of rounds).
 * @param {object} model  the DayModel
 * @param {'round1'|'round2'|'groups'|'eliminations'|'playoffs'} view
 * @param {string|null} [division]
 * @returns {object[]} rows: { key, label, unit, done, total, state, text, moves, tied, doneKey, tickedText (a row to type) }
 */
export function bracketProgressRows(model, view, division = null){
  const structure = standingsStructure(model);
  if(!structure) return [];
  if(view === 'playoffs') return playoffRows(model, division);
  if(view === 'round2'){
    return (model.team.round2 || []).map(b => groupRow(model, {
      key: `R2-${b.bracket}`, label: String(b.bracket), rows: b.rows, matchups: b.matchups, prime: false,
      round: 'round2', bracket: b.bracket, division: null, teamOf: r => r.team,
    }));
  }
  const round = structure.kind === 'rounds' ? 'round1' : view;
  return groupBrackets(model, structure, view, division).map(k => {
    const key = bracketKeyOf(k);
    const rows = model.standings.filter(s => isGroupTeamCode(s.teamCode) && bracketKeyOf(s.bracket) === key);
    const prime = rows.length > 0 && rows.every(s => isPrimeDivision(s.division));
    return groupRow(model, {
      key: `${division || 'R1'}-${k}`, label: String(k), rows, matchups: bracketMatchups(model.team.matchups, key), prime,
      round, bracket: k, division,
    });
  });
}

/**
 * The card's sections, from what the standings wall shows (wallStandingsPlan): one on a day of rounds, one per half
 * on a day of divisions. null for a day the wall doesn't have.
 *   [{ division (null on a day of rounds), view, title ("Round 1", "Select · Groups"), fixed, rows }]
 */
export function bracketProgress(model, plan){
  if(!plan) return null;
  if(plan.kind === 'rounds') return [{ division: null, view: plan.view, title: PROGRESS_VIEW_LABEL[plan.view], fixed: plan.fixed, rows: bracketProgressRows(model, plan.view) }];
  return plan.halves.map(h => ({ division: h.division, view: h.view, title: `${h.division} · ${PROGRESS_VIEW_LABEL[h.view]}`, fixed: h.fixed, rows: bracketProgressRows(model, h.view, h.division) }));
}

/**
 * The §6.1 links for one day, for the Wall screens tile: the two schedule walls (the first two thirds of the courts
 * on the 49" ultrawide, the rest on the 29"), the live matches and standings walls and the operator board. The Hub
 * walls open on today's day by themselves, so today's links leave the day out (a wall PC left on overnight moves on);
 * for any other day (`pinDay`, a dry run before the day) they carry `day=` as the schedule links do.
 * @param {string} base      the event's folder ("/events/<event key>/")
 * @param {string} dayKey
 * @param {number} courts    the day's court count (18)
 * @param {{ pinDay?: boolean }} [options]
 * @returns {{ title, sub, href }[]}
 */
export function wallScreenLinks(base, dayKey, courts, { pinDay = false } = {}){
  const day = `day=${encodeURIComponent(dayKey)}`;
  const hub = view => `${base}index.html?${pinDay ? `${day}&` : ''}wall=${view}`;
  const n = Math.max(1, courts | 0);
  const cut = Math.max(1, Math.ceil(n * 2 / 3));
  const schedule = (from, to) => `${base}schedule.html?${day}&courts=${from}-${to}&wall=1`;
  const links = [{ title: `Schedule, courts 1–${cut}`, sub: 'Crowd · the wide ultrawide', href: schedule(1, cut) }];
  if(cut < n) links.push({ title: `Schedule, courts ${cut + 1}–${n}`, sub: 'Crowd · the ultrawide beside it', href: schedule(cut + 1, n) });
  links.push(
    { title: 'Live matches', sub: 'Crowd · TV', href: hub('live') },
    { title: 'Standings', sub: 'Crowd · TV', href: hub('standings') },
    { title: 'Operator board', sub: 'The desk · two halves, staff view', href: `${base}schedule.html?${day}&halves=1&staff=1` },
  );
  return links;
}
