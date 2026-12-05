// The staff check-in list: reads each facility's people from sage-tools-api (GET .../people) and marks them
// through the same API. The facility workbook itself is never read from the browser. Nothing polls: the list
// is read when the view opens, when the page comes back into view, on Refresh, and when the host tells the
// view a facility changed (changed) or the live socket came back (setLive); see
// sage-docs/docs/specs/.../attendance-push-spec.md.
// Control Center's Attendance tab and the per-event desk page both use it; everything that differs between
// them is passed to createAttendanceView. Its stylesheet is lib/v1/css/attendance.css.

import { attClockTime, parseAttendanceCsv, groupForDesk } from '../domain/attendance.js';

// One more read this long after a read of everything: the API may serve a list up to 10 s old from another
// instance's cache, and a page that wasn't listening missed the nudges that would have corrected it. This is
// sage-tools-api's PEOPLE_CACHE_MS + 1 s, the same value as ATTENDANCE_SETTLE_MS in data/attendance-signal.js;
// a view may not import data/, so it keeps its own copy.
const FOLLOW_UP_MS = 11000;

// After a mark, this device re-reads the list once taps have stopped for this long, not after every tap: during
// a check-in rush each re-read is a Google Sheets read, and the Sheets quota is per minute.
const MARK_RELOAD_MS = 2000;

// The tab's published CSV export. Nothing here reads it any more (fetchFacility goes through the API); it
// stays exported for the pages that still import it.
export function attendanceCsvUrl(sheetId){
  return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=ATTENDANCE`;
}

// GET one facility's people. Resolves to Person[]. Rejects with Error(body.error || "HTTP <status>")
// and err.status; a fetch that never got an answer rejects with no status.
export async function fetchPeople({ apiBase, token, day, facility }){
  const url = `${apiBase}/v3/days/${encodeURIComponent(day)}/facilities/${encodeURIComponent(facility)}/people`;
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` }, cache: 'no-store' });
  let body = null;
  try{ body = await res.json(); }catch(e){ /* not JSON */ }
  if(!res.ok){
    const err = new Error((body && typeof body.error === 'string' && body.error) || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

// PUT one person's check-in. Rejects with Error(body.error || "HTTP <status>")
// and err.status; a fetch that never got an answer rejects with no status.
export async function markPerson({ apiBase, token, day, facility, key, present }){
  const url = `${apiBase}/v3/days/${encodeURIComponent(day)}/facilities/${encodeURIComponent(facility)}/people/${encodeURIComponent(key)}/attendance`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ present }),
  });
  let body = null;
  try{ body = await res.json(); }catch(e){ /* not JSON */ }
  if(!res.ok){
    const err = new Error((body && typeof body.error === 'string' && body.error) || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

// POST several people's check-in at once (a whole team): one Sheets read and one write on the API's side.
// Resolves to { day, facility, present, people: [row], changed: [key], missing: [key] }. Rejects as markPerson does.
export async function markPeople({ apiBase, token, day, facility, keys, present }){
  const url = `${apiBase}/v3/days/${encodeURIComponent(day)}/facilities/${encodeURIComponent(facility)}/attendance-marks`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys, present }),
  });
  let body = null;
  try{ body = await res.json(); }catch(e){ /* not JSON */ }
  if(!res.ok){
    const err = new Error((body && typeof body.error === 'string' && body.error) || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}


// The attendance UI. Renders into `root`; returns { refresh(), destroy(), setShowWithdrawn(v), changed(facility), setLive(open) }.
//   changed(facility)  a nudge: re-read that facility (only), if this view shows it and the page is visible
//   setLive(open)      whether the live socket is open: false shows "Live updates are off…"; true hides it
//                      and, if it follows an earlier false, reads everything once to catch up
//   mode        'console' (Control Center: loads every facility, so counts are complete) | 'desk'
//   apiBase     sage-tools-api's base URL
//   getToken    () => bearer token, or null when not signed in (nothing is read, the list asks to sign in)
//   event, day  the event key and the day key
//   facilities  [{ name, sheetId }]  (sheetId only says the facility has a workbook; it is not read here)
//   type        'dual-meet' | 'standard' | 'team'
//   teamName    code => string | null           (team events)
//   categoryLabel code => string                (standard / dual meet)
//   notify      optional (kind, text) => void   messages go here when given, else to the status line
//   onData      optional (facilities) => void   [{ name, people, loaded }] after every load and mark
//   showWithdrawn  optional initial value
//   pollMs      optional: re-read the lists this often (ms). The apps no longer pass it, so nothing polls
//   fixture     a fixture name (localhost only): read /_fixtures/<event>/attendance-<facility>-<fixture>.csv
//               and mark in memory; add ?attfail to the page URL and the first mark fails.
export function createAttendanceView(opts){
  const root = opts.root;
  const facilities = (opts.facilities || []).filter(f => f && f.name && f.sheetId);
  const isTeam = opts.type === 'team';
  const fixture = opts.fixture || null;
  const venueKey = `sage.attendance.venue.${opts.day}`;
  const filterKey = `sage.attendance.filter.${opts.day}`;

  const store = {
    get(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } },
    set(k, v){ try{ localStorage.setItem(k, v); }catch(e){} },
    del(k){ try{ localStorage.removeItem(k); }catch(e){} },
  };

  const st = {
    venue: (facilities.find(f => f.name === store.get(venueKey)) || facilities[0] || {}).name || null,
    filter: store.get(filterKey) || 'all',
    search: '',
    showWithdrawn: !!opts.showWithdrawn,
    data: new Map(facilities.map(f => [f.name, { people: [], loaded: false }])),
    saving: new Set(),
    loadSeq: 0,
    facilitySeq: new Map(),     // facility name -> the seq of the newest load that included it
    followUp: null,             // the timer of the one follow-up read (FOLLOW_UP_MS)
    markReload: null,           // the timer of the re-read after marks (MARK_RELOAD_MS)
    liveWas: null,              // the last setLive value; null before the first call
    loadMsg: null, markMsg: null,
    destroyed: false,
    signedOut: false,
    failOnce: !!fixture && new URLSearchParams(location.search).has('attfail'),
    focusKey: null,
    confirming: null,           // while the dialog is open: { kind: 'unmark', facility, key } ("Mark not present?")
                                // or { kind: 'team', facility, keys } ("Check in the whole team?")
  };

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if(cls) e.className = cls;
    if(text !== undefined) e.textContent = text;
    return e;
  };

  // ---- skeleton: built once, so typing in the search box never loses focus ----
  root.textContent = '';
  const box = el('div', 'att-root');
  const venuesEl = el('div', 'att-venues');
  const bar = el('div', 'att-bar');
  const searchEl = el('input');
  searchEl.type = 'search';
  searchEl.placeholder = 'Search a name, team or shirt size';
  searchEl.autocomplete = 'off';
  searchEl.setAttribute('aria-label', 'Search a name, team or shirt size');
  const refreshBtn = el('button', '', 'Refresh');
  refreshBtn.type = 'button';
  bar.append(searchEl, refreshBtn);
  // Its own element, not a say() message: in Control Center those become toasts, and this line has to stay.
  const liveOffEl = el('div', 'att-live-off', 'Live updates are off. Press Refresh to see marks from other devices.');
  liveOffEl.hidden = true;
  const countEl = el('div', 'att-count');
  const catbar = el('div', 'att-catbar');
  const catrow = el('div', 'att-catrow');
  const chipsEl = el('div', 'att-chips');
  const jumpEl = el('select', 'att-jump');
  jumpEl.setAttribute('aria-label', 'Jump to a section');
  catrow.append(chipsEl, jumpEl);
  const statusEl = el('div', 'att-status');
  statusEl.setAttribute('role', 'status');
  catbar.append(catrow, statusEl);
  const listEl = el('div', 'att-list');
  // Turning a present player's switch off asks first: a stray tap on a phone would otherwise clear a check-in
  // and its time. Marking someone in never asks. Inside .att-root, so the page's --att-* tokens reach it.
  const confirmEl = el('dialog', 'att-confirm');
  confirmEl.setAttribute('aria-labelledby', 'attConfirmTitle');
  const confirmTitle = el('h2', 'att-confirm-title');
  confirmTitle.id = 'attConfirmTitle';
  const confirmText = el('p', 'att-confirm-text');
  const confirmBtns = el('div', 'att-confirm-btns');
  const keepBtn = el('button', 'att-confirm-no', 'Keep present');
  keepBtn.type = 'button';
  const unmarkBtn = el('button', 'att-confirm-yes', 'Mark not present');
  unmarkBtn.type = 'button';
  confirmBtns.append(keepBtn, unmarkBtn);
  const confirmBody = el('div', 'att-confirm-body');      // the padding is here, so a click on the dialog itself is the backdrop
  confirmBody.append(confirmTitle, confirmText, confirmBtns);
  confirmEl.append(confirmBody);
  box.append(venuesEl, bar, liveOffEl, countEl, catbar, listEl, confirmEl);
  root.append(box);

  // ---- helpers ----
  const rec = () => st.data.get(st.venue) || { people: [], loaded: false };
  const shown = () => (st.signedOut ? { people: [], loaded: false } : rec());    // signed out: none of what an earlier load held
  const canMark = () => !!fixture || !!(opts.getToken && opts.getToken());
  const findPerson = (facility, key) => (st.data.get(facility) || { people: [] }).people.find(p => p.key === key);
  const stamp = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ` +
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  function groups(){
    return groupForDesk(shown().people, {
      type: opts.type, teamName: opts.teamName, categoryLabel: opts.categoryLabel, showWithdrawn: st.showWithdrawn,
    });
  }
  const tally = people => {
    const unique = new Map();
    people.forEach(p => unique.set(p.key, p));
    const list = [...unique.values()];
    return { present: list.filter(p => p.present).length, total: list.length };
  };
  const sectionPeople = sec => sec.cards.flatMap(c => c.players);

  function matches(card){
    const q = st.search.trim().toLowerCase();
    if(!q) return true;
    return String(card.teamCode).toLowerCase().includes(q) ||
      card.players.some(p => p.player.toLowerCase().includes(q) || (p.shirt || '').toLowerCase() === q);
  }

  // ---- messages ----
  function say(kind, text, source){
    // A host that wants messages as toasts gets only the ones worth a toast: an
    // in-progress "Loading…" would never be replaced, and a success says nothing.
    if(opts.notify){ if(text && kind !== 'loading') opts.notify(kind, text); return; }
    st[source] = text ? { kind, text } : null;
    renderStatus();
  }
  function renderStatus(){
    const m = st.markMsg || st.loadMsg;
    statusEl.textContent = m ? m.text : '';
    statusEl.classList.toggle('att-error', !!m && m.kind === 'error');
  }

  // ---- rendering ----
  function renderVenues(){
    venuesEl.textContent = '';
    venuesEl.style.display = facilities.length > 1 ? '' : 'none';
    facilities.forEach(f => {
      const b = el('button', '', f.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(f.name === st.venue));
      b.addEventListener('click', () => {
        if(f.name === st.venue) return;
        st.venue = f.name;
        store.set(venueKey, f.name);
        render();
        load();
      });
      venuesEl.append(b);
    });
  }

  function playerRow(facility, card, p){
    const k = `${facility}|${p.key}`;
    const saving = st.saving.has(k);
    const row = el('label', 'att-player' + (p.present ? ' att-in' : ''));
    const who = el('span', 'att-who');
    const name = el('span', 'att-name', p.player);
    if(p.shirt) name.append(el('span', 'att-shirt', p.shirt));
    if(p.withdrawn) name.append(el('span', 'att-tag', 'Withdrawn'));
    who.append(name);
    const time = saving ? 'Saving…' : (p.present && p.timeIn ? `In ${attClockTime(p.timeIn)}` : '');
    if(time) who.append(el('span', 'att-time', time));
    const sw = el('input', 'att-switch');
    sw.type = 'checkbox';
    sw.setAttribute('role', 'switch');
    sw.checked = p.present;
    sw.disabled = saving || !canMark();
    sw.dataset.k = p.key;
    sw.setAttribute('aria-label', `${p.player} present`);
    sw.addEventListener('change', () => {
      st.focusKey = p.key;
      if(!sw.checked && p.present){
        sw.checked = true;                                  // stays on until the dialog says otherwise
        askUnmark(facility, p.key);
        return;
      }
      toggle(facility, p.key, sw.checked);
    });
    row.append(who, sw);
    return row;
  }

  // The card's people not yet in: not withdrawn, not present, not being saved on this device.
  function notIn(facility, card){
    return card.players.filter(p => !p.withdrawn && !p.present && !st.saving.has(`${facility}|${p.key}`));
  }

  // "Check in team (8)" on a team's card, "Check in both" on a pair's: asks first, then marks them all at once.
  function allButton(facility, card, waiting){
    const label = isTeam ? `Check in team (${waiting.length})` : (card.players.length === 2 ? 'Check in both' : `Check in all (${waiting.length})`);
    const b = el('button', 'att-all', label);
    b.type = 'button';
    b.addEventListener('click', () => askAll(facility, card));
    return b;
  }

  function render(){
    renderVenues();
    const r = shown();
    const live = r.people.filter(p => !p.withdrawn);
    const t = tally(live);
    countEl.textContent = live.length ? `${t.present} / ${t.total} in` : '';

    const secs = groups();
    if(st.filter !== 'all' && !secs.some(s => s.id === st.filter)){
      st.filter = 'all';
      store.del(filterKey);
    }
    renderChips(secs);

    listEl.textContent = '';
    if(!facilities.length){
      listEl.append(el('p', 'att-empty', 'No facility on this day has a workbook yet.'));
    }else if(st.signedOut){
      listEl.append(el('p', 'att-empty', 'Sign in to see attendance.'));
    }else if(!r.loaded){
      listEl.append(el('p', 'att-empty', 'Loading…'));
    }else if(r.people.length === 0){
      listEl.append(el('p', 'att-empty', 'No roster yet — the operator runs Update roster in Control Center.'));
    }else if(secs.length === 0){
      listEl.append(el('p', 'att-empty', 'No one to show. Everyone on this roster is withdrawn.'));
    }else{
      let shown = 0;
      secs.forEach((sec, n) => {
        if(st.filter !== 'all' && sec.id !== st.filter) return;
        const cards = sec.cards.filter(matches);
        if(!cards.length) return;
        shown++;
        const section = el('section', 'att-sec');
        const h = el('h2', '', sec.label);
        h.id = `att-sec-${n}`;
        const tl = tally(sectionPeople(sec));
        h.append(el('span', '', `${tl.present} / ${tl.total}`));
        section.append(h);
        cards.forEach(card => {
          const ready = card.players.length > 0 && card.players.every(p => p.present);
          const pair = el('div', 'att-pair' + (ready ? ' att-ready' : ''));
          const headText = isTeam ? '' : card.teamCode;
          const waiting = notIn(st.venue, card);
          const all = waiting.length >= 2 && canMark() ? allButton(st.venue, card, waiting) : null;
          if(headText || ready || all){
            const head = el('div', 'att-pair-head', headText);
            if(all) head.append(all);
            if(ready) head.append(el('span', 'att-badge', 'Ready'));
            pair.append(head);
          }
          card.players.forEach(p => pair.append(playerRow(st.venue, card, p)));
          section.append(pair);
        });
        listEl.append(section);
      });
      if(!shown) listEl.append(el('p', 'att-empty', 'No one matches that search.'));
    }

    if(st.focusKey && !confirmEl.open){                    // the list is inert behind the open dialog
      const sw = listEl.querySelector(`.att-switch[data-k="${CSS.escape(st.focusKey)}"]:not(:disabled)`);
      if(sw){ sw.focus({ preventScroll: true }); st.focusKey = null; }
    }
    renderStatus();
    if(opts.onData){
      opts.onData(facilities.map(f => ({ name: f.name, people: st.data.get(f.name).people, loaded: st.data.get(f.name).loaded })));
    }
  }

  function renderChips(secs){
    chipsEl.textContent = '';
    const q = st.search.trim().toLowerCase();
    const chip = (id, label, tl, dim) => {
      const b = el('button', 'att-chip' + (dim ? ' att-dim' : ''), `${label} ${tl.present}/${tl.total}`);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(st.filter === id));
      b.addEventListener('click', () => {
        st.filter = id;
        if(id === 'all') store.del(filterKey); else store.set(filterKey, id);
        render();
      });
      chipsEl.append(b);
    };
    chip('all', 'All', tally(secs.flatMap(sectionPeople)), false);
    secs.forEach(sec => chip(sec.id, sec.label, tally(sectionPeople(sec)), !!q && !sec.cards.some(matches)));

    jumpEl.textContent = '';
    jumpEl.style.display = st.filter === 'all' && secs.length > 1 ? '' : 'none';
    const first = el('option', '', 'Jump to…');
    first.value = '';
    jumpEl.append(first);
    secs.forEach((sec, n) => {
      const o = el('option', '', sec.label);
      o.value = String(n);
      jumpEl.append(o);
    });
  }

  // ---- loading ----
  async function fetchFacility(f){
    if(fixture){
      const res = await fetch(`/_fixtures/${encodeURIComponent(opts.event)}/attendance-${encodeURIComponent(f.name.toLowerCase().replace(/\s+/g, '-'))}-${encodeURIComponent(fixture)}.csv`, { cache: 'no-store' });
      if(res.status === 400 || res.status === 404) return [];
      if(!res.ok) throw Object.assign(new Error(`The attendance sheet replied ${res.status}.`), { status: res.status });
      return parseAttendanceCsv(await res.text());
    }
    // A facility with no ATTENDANCE tab yet answers [] ("no roster"), not an error.
    return fetchPeople({ apiBase: opts.apiBase, token: opts.getToken && opts.getToken(), day: opts.day, facility: f.name });
  }

  // What a failed read says: the API's message, with what to do about it.
  function loadFailure(err){
    let text = err.status === undefined ? "Couldn't reach the server. Check this device's connection." : err.message;
    if(err.status === 403) text += ' Ask the operator for a new desk link.';
    if(err.status === 401) text += opts.mode === 'console' ? ' Sign in again.' : ' This desk link has expired.';
    return text;
  }

  // The one follow-up read, FOLLOW_UP_MS after the latest read of everything. A newer such read restarts it;
  // the follow-up's own load schedules nothing, so this is never a poll.
  function scheduleFollowUp(){
    clearTimeout(st.followUp);
    st.followUp = setTimeout(() => { st.followUp = null; if(!document.hidden) load(true); }, FOLLOW_UP_MS);
  }

  // quiet   no "Loading…" message
  // only    a facility name: read that facility alone (a nudge)
  // follow  a read of everything the view shows that gets the follow-up: the first load, coming back into
  //         view, catching up after the socket returned, refresh()
  async function load(quiet, only, follow){
    if(st.destroyed) return;
    const seq = ++st.loadSeq;
    // Signed out (Control Center only; a desk always has its link): read nothing, ask to sign in.
    if(!fixture && !(opts.getToken && opts.getToken())){
      st.signedOut = true;
      st.facilitySeq.clear();                             // a reply still in flight is superseded, as before
      say('ok', '', 'loadMsg');
      render();
      return;
    }
    st.signedOut = false;
    const targets = only ? facilities.filter(f => f.name === only)
      : (opts.mode === 'console' ? facilities : facilities.filter(f => f.name === st.venue));
    if(!targets.length){ render(); return; }
    targets.forEach(f => st.facilitySeq.set(f.name, seq));
    if(!quiet) say('loading', 'Loading…', 'loadMsg');
    const results = await Promise.all(targets.map(f => fetchFacility(f).then(people => ({ f, people }), error => ({ f, error }))));
    if(st.destroyed) return;
    if(follow && !fixture) scheduleFollowUp();
    // Only a newer load of the same facility supersedes this one's reply for it; the others' data still applies.
    const current = results.filter(({ f }) => st.facilitySeq.get(f.name) === seq);
    if(!current.length) return;                           // all superseded: drop this reply
    const failures = [];
    current.forEach(({ f, people, error }) => {
      if(error){ failures.push(`Could not load ${f.name}: ${loadFailure(error)}`); return; }
      const slot = st.data.get(f.name);
      // Someone this device is still saving keeps their local state: the sheet may not have the change yet.
      const old = new Map(slot.people.map(p => [p.key, p]));
      people.forEach(p => {
        const mine = st.saving.has(`${f.name}|${p.key}`) && old.get(p.key);
        if(mine){ p.present = mine.present; p.timeIn = mine.timeIn; }
      });
      slot.people = people;
      slot.loaded = true;
    });
    if(failures.length) say('error', failures.join(' '), 'loadMsg');
    else say('ok', '', 'loadMsg');
    render();
  }

  // ---- marking ----
  async function doMark(facility, key, present){
    if(fixture){
      if(st.failOnce){ st.failOnce = false; throw Object.assign(new Error('Simulated failure (fixture)'), { status: 500 }); }
      const p = findPerson(facility, key);
      return { key, player: p ? p.player : key, present, timeIn: present ? stamp(new Date()) : '', withdrawn: p ? p.withdrawn : false };
    }
    return markPerson({ apiBase: opts.apiBase, token: opts.getToken && opts.getToken(), day: opts.day, facility, key, present });
  }

  function markFailure(err, player){
    let text;
    if(err.status === undefined) text = "Couldn't reach the server. Check this device's connection.";
    else text = String(err.message || '').startsWith('{') ? `HTTP ${err.status}` : err.message;
    if(err.status === 403) text += ' Ask the operator for a new desk link.';
    if(err.status === 401) text += opts.mode === 'console' ? ' Sign in again.' : ' This desk link has expired.';
    return `Not saved (${player}): ${text}`;
  }

  async function toggle(facility, key, want){
    const person = findPerson(facility, key);
    if(!person) return;
    const before = { present: person.present, timeIn: person.timeIn };
    const k = `${facility}|${key}`;
    person.present = want;
    if(!want) person.timeIn = '';
    st.saving.add(k);
    render();
    let ok = false;
    try{
      const res = await doMark(facility, key, want);
      const p = findPerson(facility, key);                 // a load may have replaced the object meanwhile
      if(p){ p.present = !!res.present; p.timeIn = res.timeIn || ''; }
      say('ok', '', 'markMsg');
      ok = true;
    }catch(err){
      const p = findPerson(facility, key);
      if(p){ p.present = before.present; p.timeIn = before.timeIn; }
      say('error', markFailure(err, person.player), 'markMsg');
    }finally{
      st.saving.delete(k);
      render();
    }
    if(ok) scheduleMarkReload();                            // see the other devices' marks once the taps stop
  }

  // One re-read MARK_RELOAD_MS after the latest successful mark: a burst of taps costs one read, not one each.
  function scheduleMarkReload(){
    if(fixture) return;
    clearTimeout(st.markReload);
    st.markReload = setTimeout(() => { st.markReload = null; if(!document.hidden) load(true); }, MARK_RELOAD_MS);
  }

  // Several people of one facility at once, in one request.
  async function doMarkMany(facility, keys, present){
    if(fixture){
      if(st.failOnce){ st.failOnce = false; throw Object.assign(new Error('Simulated failure (fixture)'), { status: 500 }); }
      const at = stamp(new Date());
      const people = keys.map(key => findPerson(facility, key)).filter(Boolean)
        .map(p => ({ key: p.key, player: p.player, present, timeIn: present ? (p.timeIn || at) : '', withdrawn: p.withdrawn }));
      return { people, changed: keys, missing: [] };
    }
    return markPeople({ apiBase: opts.apiBase, token: opts.getToken && opts.getToken(), day: opts.day, facility, keys, present });
  }

  async function toggleMany(facility, keys){
    const people = keys.map(key => findPerson(facility, key)).filter(p => p && !p.present && !st.saving.has(`${facility}|${p.key}`));
    if(!people.length) return;
    const before = new Map(people.map(p => [p.key, { present: p.present, timeIn: p.timeIn }]));
    people.forEach(p => { p.present = true; st.saving.add(`${facility}|${p.key}`); });
    render();
    let ok = false;
    try{
      const res = await doMarkMany(facility, people.map(p => p.key), true);
      (res.people || []).forEach(r => {
        const p = findPerson(facility, r.key);             // a load may have replaced the objects meanwhile
        if(p){ p.present = !!r.present; p.timeIn = r.timeIn || ''; }
      });
      (res.missing || []).forEach(key => {
        const p = findPerson(facility, key);
        if(p){ p.present = before.get(key).present; p.timeIn = before.get(key).timeIn; }
      });
      say(res.missing && res.missing.length ? 'error' : 'ok',
        res.missing && res.missing.length ? `Not on the roster any more, not saved: ${res.missing.length}. Press Refresh.` : '', 'markMsg');
      ok = true;
    }catch(err){
      people.forEach(person => {
        const p = findPerson(facility, person.key);
        const b = before.get(person.key);
        if(p){ p.present = b.present; p.timeIn = b.timeIn; }
      });
      say('error', markFailure(err, `${people.length} people`), 'markMsg');
    }finally{
      people.forEach(p => st.saving.delete(`${facility}|${p.key}`));
      render();
    }
    if(ok) scheduleMarkReload();
  }

  // ---- confirming: an unmark, or a whole team's check-in ----
  function openConfirm(title, text, yesLabel, go){
    confirmTitle.textContent = title;
    confirmText.textContent = text;
    unmarkBtn.textContent = yesLabel;
    keepBtn.textContent = go ? 'Cancel' : 'Keep present';
    unmarkBtn.classList.toggle('att-confirm-go', go);
    if(!confirmEl.open) confirmEl.showModal();
    keepBtn.focus();                                        // Enter or a second stray tap changes nothing
  }
  function askUnmark(facility, key){
    const person = findPerson(facility, key);
    if(!person) return;
    st.confirming = { kind: 'unmark', facility, key };
    openConfirm(`Mark ${person.player} not present?`,
      person.timeIn ? `Checked in at ${attClockTime(person.timeIn)}. This clears the check-in and its time.` : 'This clears the check-in.',
      'Mark not present', false);
  }
  // One stray tap would otherwise check in a whole team, and undoing it is one confirmed unmark each.
  function askAll(facility, card){
    const waiting = notIn(facility, card);
    if(!waiting.length) return;
    st.confirming = { kind: 'team', facility, keys: waiting.map(p => p.key) };
    const who = isTeam ? (opts.teamName && opts.teamName(card.teamCode)) || `Team ${card.teamCode}` : card.teamCode;
    openConfirm(`Check in ${waiting.length} from ${who}?`, waiting.map(p => p.player).join(', '),
      `Check in ${waiting.length}`, true);
  }
  function closeConfirm(){
    st.confirming = null;
    if(confirmEl.open) confirmEl.close();
    render();                                               // puts focus back on the switch (st.focusKey)
  }
  keepBtn.addEventListener('click', closeConfirm);
  unmarkBtn.addEventListener('click', () => {
    const c = st.confirming;
    closeConfirm();
    if(!c) return;
    if(c.kind === 'team'){ toggleMany(c.facility, c.keys); return; }
    const p = findPerson(c.facility, c.key);                // another device may have unmarked them meanwhile
    if(p && p.present && !st.saving.has(`${c.facility}|${c.key}`)) toggle(c.facility, c.key, false);
  });
  confirmEl.addEventListener('cancel', e => { e.preventDefault(); closeConfirm(); });   // Esc
  confirmEl.addEventListener('click', e => { if(e.target === confirmEl) closeConfirm(); });   // the backdrop

  // ---- events ----
  searchEl.addEventListener('input', () => { st.search = searchEl.value; render(); });
  refreshBtn.addEventListener('click', () => { st.markMsg = null; load(false, null, true); });
  jumpEl.addEventListener('change', () => {
    const target = document.getElementById(`att-sec-${jumpEl.value}`);
    jumpEl.value = '';
    if(!target) return;
    target.style.scrollMarginTop = `${catbar.offsetHeight + 8}px`;
    target.scrollIntoView({ block: 'start' });
  });
  const onVisible = () => { if(!document.hidden && !fixture) load(true, null, true); };
  document.addEventListener('visibilitychange', onVisible);
  // No timer without pollMs: setInterval(fn, undefined) would fire constantly. The apps no longer pass it.
  const timer = !fixture && typeof opts.pollMs === 'number' && opts.pollMs > 0
    ? setInterval(() => { if(!document.hidden) load(true); }, opts.pollMs)
    : null;

  render();
  load(false, null, true);

  return {
    refresh: () => load(false, null, true),
    setShowWithdrawn(v){ st.showWithdrawn = !!v; render(); },
    // A nudge: this facility's list changed. Hidden pages ignore it; the visibilitychange load catches up.
    changed(facility){
      if(st.destroyed || fixture || document.hidden) return;
      if(!facilities.some(f => f.name === facility)) return;
      if(opts.mode !== 'console' && facility !== st.venue) return;
      load(true, facility);
    },
    // Whether the live socket is open. After a drop, one read of everything catches up on missed nudges;
    // the first true loads nothing, since the view's own first load covers it.
    setLive(open){
      if(st.destroyed) return;
      const reconnected = !!open && st.liveWas === false;
      st.liveWas = !!open;
      liveOffEl.hidden = !!open;
      if(reconnected && !fixture) load(true, null, true);
    },
    destroy(){
      st.destroyed = true;
      if(timer) clearInterval(timer);
      clearTimeout(st.followUp);
      clearTimeout(st.markReload);
      document.removeEventListener('visibilitychange', onVisible);
      root.textContent = '';
    },
  };
}
