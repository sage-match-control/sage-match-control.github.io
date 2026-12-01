// A team bracket table's rows are all the same height, whatever the team name's length (views/teams.js teamCellHTML,
// css/teams.css): the name sits in a two-line box and stops at two lines, a row's Advances or Tied is a bar down its
// left edge with a key under the table, and nothing in the cell starts a line of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SITE_ROOT } from '../../helpers/paths.mjs';
import { buildDayModel } from '../../../lib/v1/domain/model.js';
import { groupTableHTML } from '../../../lib/v1/views/teams.js';

const LONG = 'Think & Dink Center x LK Coaching Team 2';
const HEADER = 'matchNumber,matchUp,court,Schedule,CourtAssignment,teamCode1,team1Player1,team1Player2,team1Score,teamCode2,team2Player1,team2Player2,team2Score';

const model = teamScoring => buildDayModel(
  { key: 'e', type: 'team', display: {}, days: [], title: 'E', teamScoring },
  { key: 'd', date: '2026-12-05' },
  { isLive: true, facilities: [{ name: 'Main', matchesCsv: [HEADER, `1,A v B,,1:00 PM,Court 1,A_1,a1,a2,11,B_1,b1,b2,5`].join('\n'),
    standingsCsv: `teamCode,teamName,bracket\nA,${LONG},1\nB,Cabalen,1` }] },
  { now: 0, alwaysLive: true },
);

test('a team cell holds the mark, the name with its full text on hover, and the chip in one box, with no line break', () => {
  for(const scoring of ['points', 'games']){
    const m = model(scoring);
    const html = groupTableHTML(m, '1', m.standings);
    assert.match(html, /<td class="tm"><span class="gt-team"><span class="gt-name" title="Think &amp; Dink Center x LK Coaching Team 2">Think &amp; Dink Center x LK Coaching Team 2<\/span><span class="chip">A<\/span><\/span><\/td>/, scoring);
    assert.match(html, /<span class="gt-name" title="Cabalen">Cabalen<\/span>/, scoring);
    assert.doesNotMatch(html, /<br>/, `${scoring}: nothing in a row starts a line of its own`);
    assert.doesNotMatch(html, /gt-legend|gt-row--/, `${scoring}: no flags, no key`);
  }
  // Control Center's public twin without the team letters: no chip.
  const m = model('games');
  assert.doesNotMatch(groupTableHTML(m, '1', m.standings, { teamLetters: false }), /class="chip"/);
});

test('teams.css: the name box is two lines tall, the name stops at two, and a flag is a bar, not a line', () => {
  const css = fs.readFileSync(path.join(SITE_ROOT, 'lib/v1/css/teams.css'), 'utf8');
  assert.match(css, /table\.gt td\.tm \.gt-team\{ display:flex; align-items:center; min-height:2\.6em; \}/, '2 × the cell\'s 1.3 line height');
  assert.match(css, /table\.gt td\.tm\{ font-weight:600; line-height:1\.3;/);
  assert.match(css, /table\.gt td\.tm \.gt-name\{[^}]*-webkit-line-clamp:2;[^}]*overflow:hidden;/);
  assert.match(css, /table\.gt tr\.gt-row--adv td\.rk\{ box-shadow:inset 4px 0 0 var\(--green-dark\); \}/);
  assert.match(css, /table\.gt tr\.gt-row--tied td\.rk\{ box-shadow:inset 4px 0 0 #B07A00; \}/);
  // Advances is written after Tied, so a team that is both shows Advances' bar.
  assert.ok(css.indexOf('tr.gt-row--adv td.rk') > css.indexOf('tr.gt-row--tied td.rk'));
});
