// The Pampanga Inter-Club's three phone screenshots for its hub board, into shots/ beside this file.
// Run from anywhere: node _templates/hub-pubmat/events/pampanga-interclub-2026/capture.mjs
//
// The Hub is loaded from this repo's own fixture _fixtures/pampanga-interclub-2026/day1-mid.json (Dec 5, the
// 12:45 PM slot on court; the page's clock is held at 12:47 PM), with EVERY player and team name replaced by an
// invented one and the club logos (display.teamLogos) left out, so the board shows no real player or club. Any
// request leaving localhost is refused, so nothing live is read.
//
//   hub-live.png       Live Matches, from the top of the page
//   hub-finder.png     Match Finder for a team on court now, scrolled to its team summary card
//   hub-standings.png  Standings, Round 1, that team's bracket
//
// Like ../../capture.mjs it borrows sage-tools-api's puppeteer and drives the installed Chrome.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const HERE = import.meta.dirname;
const require = createRequire(import.meta.url);
const SITE = path.resolve(HERE, '../../../..');
const puppeteer = require(path.resolve(SITE, '../sage-tools-api/node_modules/puppeteer'));

const EVENT = 'pampanga-interclub-2026';
const FIXTURE = 'day1-mid';
const NOW = '2026-12-05T04:47:12Z'; // 12:47 PM in Manila
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 5174;
const OUT = path.join(HERE, 'shots');

// ---- Invented names ----
const FIRST_F = ['Alma','Bianca','Carla','Dina','Elsa','Faye','Gemma','Hilda','Iris','Joy','Kaye','Lorna','Mae','Nora','Olive','Pia','Queenie','Rhea','Sheila','Tess','Uma','Vicky','Wilma','Xyra','Yvette','Zara'];
const FIRST_M = ['Arvin','Bong','Carlo','Dodong','Enzo','Ferdie','Gilbert','Hector','Ivan','Jomar','Karlo','Leandro','Marco','Noel','Oscar','Paolo','Quino','Ramil','Santi','Teodoro','Ulysses','Vince','Wendell','Xander','Yuri','Zandro'];
const LAST = ['Abadilla','Bautista','Cabrera','Dimaculangan','Espiritu','Fajardo','Galang','Hernandez','Ilagan','Jimenez','Katigbak','Lising','Manalo','Nepomuceno','Ocampo','Pangilinan','Quiambao','Robles','Sicat','Tuazon','Umali','Velasco','Yumul','Zamora','Alvarez','Buenaventura','Canlas','David','Enriquez','Flores','Guevarra','Henson','Infante','Lacanilao','Mallari','Nunag','Panlilio','Reyes-Lim','Salenga','Tolentino'];
const CLUBS = ['Kitchen Line','Third Shot','Erne Alley','Dink Republic','Baseline Brigade','Soft Game Collective','Crosscourt Crew','Net Ninjas','Spin Doctors','Lob City','Paddle Pals','Volley Llamas','Drop Zone','Two-Bounce','Rally Point','Sideout Society','Golden Kitchen','Smash Cartel','Reset Club','Pinoy Paddlers','Acacia Dinkers','Mango Court','Sunset Smashers','Riverbank Rallies','Tamarind Paddle','Bamboo Court','Sampaguita PC','Carabao Dinkers'];

// ---- CSV ----
const lines = s => s.split(/\r?\n/);
const parseRow = l => { const out = []; let cur = '', q = false;
  for (let i = 0; i < l.length; i++) { const c = l[i];
    if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; }
  out.push(cur); return out; };
const csvCell = v => /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
const mapCsv = (csv, fn) => { const ls = lines(csv); const head = parseRow(ls[0]);
  return [ls[0], ...ls.slice(1).filter(Boolean).map(l => { const r = parseRow(l);
    const o = Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])); fn(o); return head.map(h => csvCell(o[h])).join(','); })].join('\r\n'); };

// ---- The fixture, every name invented ----
const snap = JSON.parse(fs.readFileSync(path.join(SITE, '_fixtures', EVENT, `${FIXTURE}.json`), 'utf8'));
const nameOf = new Map();
let nf = 0, nm = 0;
const fake = (real, gender) => {
  if (!real || /^bye$/i.test(real) || real.includes('_')) return real; // empty, BYE, or a placeholder code
  if (!nameOf.has(real)) {
    const man = gender === 'M';
    const i = man ? nm++ : nf++;
    nameOf.set(real, `${(man ? FIRST_M : FIRST_F)[i % 26]} ${LAST[(i * 7 + (man ? 3 : 0)) % LAST.length]}`);
  }
  return nameOf.get(real);
};
const teamName = new Map();
for (const f of snap.facilities) {
  f.rosterCsv = mapCsv(f.rosterCsv, o => { o.player = fake(o.player, o.gender); }); // first, so each player keeps their sex
  let c = 0;
  f.standingsCsv = mapCsv(f.standingsCsv, o => {
    const lap = Math.floor(c / CLUBS.length);
    o.teamName = CLUBS[c++ % CLUBS.length] + (lap ? ` Team ${lap + 1}` : '');
    o.club = '';
    teamName.set(o.teamCode, o.teamName);
  });
  f.matchesCsv = mapCsv(f.matchesCsv, o => {
    for (const k of ['team1Player1', 'team1Player2', 'team2Player1', 'team2Player2']) o[k] = fake(o[k]);
  });
}
const cfg = JSON.parse(fs.readFileSync(path.join(SITE, '_fixtures/config.json'), 'utf8'));
delete cfg.events[EVENT].display.teamLogos;
const body = { snap: JSON.stringify(snap), cfg: JSON.stringify(cfg) };

// The team for Match Finder and Standings: the first side of the first match on court
const live = lines(snap.facilities[0].matchesCsv).slice(1).map(parseRow).find(r => /^\d+$/.test(r[2]));
const liveCode = live[5].split('_')[0];
const TEAM = teamName.get(liveCode);
const BRACKET = liveCode.replace(/\d+$/, '');

// ---- Static server for the site ----
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.webp':'image/webp', '.jpg':'image/jpeg', '.ico':'image/x-icon', '.webmanifest':'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(SITE, p);
  if (!f.startsWith(SITE) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT);

fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ headless: true, executablePath: CHROME });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 820, deviceScaleFactor: 4, isMobile: true, hasTouch: true }); // 820 = the board's phone screen
await page.emulateTimezone('Asia/Manila');
await page.evaluateOnNewDocument(now => {
  const T = Date.parse(now), start = Date.now(), R = Date;
  globalThis.Date = class extends R { constructor(...a) { super(...(a.length ? a : [T + (R.now() - start)])); } static now() { return T + (R.now() - start); } };
}, NOW);
await page.setRequestInterception(true);
page.on('request', req => {
  const u = req.url();
  if (u.includes(`/_fixtures/${EVENT}/`)) req.respond({ status: 200, contentType: 'application/json', body: body.snap });
  else if (u.includes('/_fixtures/config.json')) req.respond({ status: 200, contentType: 'application/json', body: body.cfg });
  else if (!u.startsWith(`http://localhost:${PORT}`) && !/fonts\.(googleapis|gstatic)\.com/.test(u)) req.respond({ status: 404, body: '' });
  else req.continue();
});
await page.goto(`http://localhost:${PORT}/events/${EVENT}/?fixture=${FIXTURE}`, { waitUntil: 'networkidle0' });
await sleep(1500);

const view = async v => { await page.evaluate(v => document.querySelector(`.view-tab[data-view="${v}"]`).click(), v); await sleep(900); };
const scrollTo = async y => { await page.evaluate(y => window.scrollTo(0, y), Math.max(0, Math.round(y))); await sleep(500); };
const topOf = sel => page.$eval(sel, el => el.getBoundingClientRect().top + window.scrollY);
const shot = name => page.screenshot({ path: path.join(OUT, `${name}.png`) });

await view('live');
await scrollTo(0);
await shot('hub-live');

// The phone keeps the bar and the search box stuck at the top: the card goes just under them
await view('finder');
await page.type('#teamInput', TEAM, { delay: 20 });
await sleep(400);
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
await sleep(1200);
const cardTop = await topOf('.team-summary');
await scrollTo(cardTop - 600);
const stuck = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('body *')]
  .filter(e => ['sticky', 'fixed'].includes(getComputedStyle(e).position) && e.offsetParent !== null)
  .map(e => e.getBoundingClientRect()).filter(r => r.top < 300).map(r => r.bottom)));
await scrollTo(cardTop - stuck - 12);
// What has scrolled up behind the bar and the search box peeks through the gap between them: hide it
await page.evaluate(stuck => {
  const card = document.querySelector('.team-summary');
  for (const e of document.querySelectorAll('#results *')) {
    if (e.contains(card) || card.contains(e)) continue;
    if (e.getBoundingClientRect().top < stuck) e.style.visibility = 'hidden';
  }
}, stuck);
await shot('hub-finder');

await view('standings');
if (await page.$('[data-standings-select]')) { await page.select('[data-standings-select]', BRACKET); await sleep(900); }
await scrollTo(0);
await shot('hub-standings');

console.log(`shots/ written: Match Finder and Standings show ${TEAM} (Bracket ${BRACKET})`);
await browser.close();
server.close();
