// A team day of two divisions as the Hub shows it (lib/v1/domain/team-division-view.js; sage-docs/docs/specs/.../
// pampanga-interclub-year-end-2026-spec.md §6.6): the day's divisions, a team's name without its own division, a
// place named with its division, a division's colour and matchups; and a day of one division or none left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { eventConfigFrom } from '../../../lib/v1/data/registry.js';
import { teamNameOf } from '../../../lib/v1/domain/teams.js';
import {
  dayDivisions, stripDivision, withDivisionNames, teamDivision, divisionPlace, divisionColor, matchupsOfDivision,
} from '../../../lib/v1/domain/team-division-view.js';

const NL = String.fromCharCode(10);
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';
const row = (n, matchUp, x, y, p) => `${n},${matchUp},,9:00 AM,Court ${n},${x}_${p},A ${x},B ${x},,${y}_${p},A ${y},B ${y},`;
const event = (extra = {}) => eventConfigFrom({ events: { e: { type: 'team', teamRanking: 'inter-club', days: {}, ...extra } } }, 'e');
const modelOf = (ev, standings, rows) => buildDayModel(ev, { key: 'd2' },
  { isLive: true, facilities: [{ name: 'F', matchesCsv: [HEADER, ...rows].join(NL), standingsCsv: standings }] }, { alwaysLive: true });

const DAY2 = ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division',
  'SA1,Bangers Team 1 (Select),0,0,-,A,Select', 'SA2,Cabalen ( select ),0,0,-,A,Select',
  'PA,Bangers Team 1 (Prime),0,0,-,Prime,Prime', 'PB,Skycourt (Rooftop),0,0,-,Prime,Prime'].join(NL);
const day2 = (extra) => modelOf(event(extra), DAY2, [row(1, 'SA1 v SA2', 'SA1', 'SA2', 1), row(2, 'SA1 v SA2', 'SA1', 'SA2', 2), row(3, 'PA v PB', 'PA', 'PB', 1)]);

test('dayDivisions: a day of two divisions has them, in STANDINGSCSV order; one division or none has none', () => {
  assert.deepEqual(dayDivisions(day2()), ['Select', 'Prime']);
  const one = modelOf(event(), ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division', 'A1,Team A1,0,0,-,A,Choice', 'A2,Team A2,0,0,-,A,Choice'].join(NL),
    [row(1, 'A1 v A2', 'A1', 'A2', 1)]);
  assert.deepEqual(dayDivisions(one), []);
  const none = modelOf(event(), ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket', 'A1,Team A1,0,0,-,A', 'A2,Team A2,0,0,-,A'].join(NL),
    [row(1, 'A1 v A2', 'A1', 'A2', 1)]);
  assert.deepEqual(dayDivisions(none), []);
  assert.deepEqual(dayDivisions(null), []);
});

test('stripDivision: only its own division in brackets at the end, whatever the case and spacing', () => {
  assert.equal(stripDivision('Bangers Team 1 (Select)', 'Select'), 'Bangers Team 1');
  assert.equal(stripDivision('Cabalen ( select )', 'Select'), 'Cabalen');
  assert.equal(stripDivision('Bangers Team 1 (Prime)', 'Select'), 'Bangers Team 1 (Prime)', 'another division stays');
  assert.equal(stripDivision('Skycourt (Rooftop)', 'Prime'), 'Skycourt (Rooftop)', 'a bracket that is not the division stays');
  assert.equal(stripDivision('(Prime)', 'Prime'), '(Prime)', 'never left empty');
  assert.equal(stripDivision('Team (A+B)', 'A+B'), 'Team', 'the division is matched as text, not a pattern');
  assert.equal(stripDivision('', 'Prime'), '');
  assert.equal(stripDivision('Cabalen (Prime)', ''), 'Cabalen (Prime)');
});

test('withDivisionNames: every view reading the rows gets the shorter name; a day without divisions is untouched', () => {
  const m = withDivisionNames(day2());
  assert.deepEqual(m.standings.map(s => s.teamName), ['Bangers Team 1', 'Cabalen', 'Bangers Team 1', 'Skycourt (Rooftop)']);
  assert.equal(teamNameOf('SA1', m.team.rowByCode), 'Bangers Team 1', 'rowByCode holds the same rows');
  assert.equal(teamNameOf('PA', m.team.rowByCode), 'Bangers Team 1');

  const one = modelOf(event(), ['teamCode,teamName,totalPoints,totalOpponentPoints,quotient,bracket,division', 'A1,Club (Choice),0,0,-,A,Choice', 'A2,Team A2,0,0,-,A,Choice'].join(NL),
    [row(1, 'A1 v A2', 'A1', 'A2', 1)]);
  assert.equal(withDivisionNames(one).standings[0].teamName, 'Club (Choice)', 'one division: names kept');
});

test('teamDivision, divisionPlace, divisionColor, matchupsOfDivision', () => {
  const m = day2({ divisions: { Select: '#3E5C76', Prime: '#8E3B46' } });
  assert.equal(teamDivision(m, 'SA1'), 'Select');
  assert.equal(teamDivision(m, 'PB'), 'Prime');
  assert.equal(teamDivision(m, 'ZZ'), null);
  assert.equal(teamDivision(m, null), null);

  assert.equal(divisionPlace('Select', 'A'), 'Select · Bracket A');
  assert.equal(divisionPlace('Prime', 'Prime'), 'Prime');
  assert.equal(divisionPlace('Select', 'Gold'), 'Select', 'a word bracket is not repeated');
  assert.equal(divisionPlace('Select', null), 'Select');
  assert.equal(divisionPlace(null, 'A'), 'Bracket A');
  assert.equal(divisionPlace(null, null), '');

  assert.equal(divisionColor(m, 'Prime'), '#8E3B46');
  assert.equal(divisionColor(m, 'Choice'), null);
  assert.equal(divisionColor(day2(), 'Prime'), null, 'no colours in events.json');

  assert.deepEqual(matchupsOfDivision(m, 'Select').map(mu => mu.matchUp), ['SA1 v SA2']);
  assert.deepEqual(matchupsOfDivision(m, 'Prime').map(mu => mu.matchUp), ['PA v PB']);
  assert.equal(matchupsOfDivision(m, null).length, 2);
});
