/**
 * Courius - moving to its own address
 *
 * Browsers keep saved work apart for every address. When Courius gets a new
 * one, the old address offers to bring everything along: it opens the new
 * address and hands the work over from window to window. Nothing travels over
 * the internet, and nothing is deleted at the old address.
 *
 * The new address asks before it takes anything, and takes it before the
 * editor starts, so the script on the page never meets half a move.
 */
'use strict';

// Where Courius lives now. Empty: it has not moved.
const COURIUS_HOME = 'https://dadskeleton.com/courius/';
const COURIUS_OLD = ['https://jacobpopcantstop.github.io/Writing-Tools/Courius.html'];
// Until then, a new visitor is told that older scripts are at the old address.
const COURIUS_TELL_UNTIL = Date.UTC(2027, 5, 1);

const WTMove = (() => {
  // Tests set both in the preferences.
  const home = () => (typeof prefs.home === 'string' ? prefs.home : COURIUS_HOME);
  const oldPages = () => (Array.isArray(prefs.oldHomes) ? prefs.oldHomes : COURIUS_OLD);
  const old = () => oldPages().map((page) => new URL(page).origin);
  const homeOrigin = () => { try { return new URL(home()).origin; } catch (_) { return ''; } };
  const DONE = 'writingtools_courius_moved_v1';   // at the old address
  const CAME = 'writingtools_courius_came_v1';    // at the new one
  const TAIL = 'writingtools_courius_live_tail_';
  const waitFor = (ms) => new Promise((done) => setTimeout(done, ms));

  // ----- The old address -----

  const away = () => !!homeOrigin() && homeOrigin() !== location.origin && old().includes(location.origin);
  // At the new address, with nothing written yet: someone may be looking for
  // the scripts they left at the old one.
  function point() {
    const docs = getDocs();
    if (homeOrigin() !== location.origin || !oldPages().length || Date.now() > COURIUS_TELL_UNTIL || prefs.moveTold || localStorage.getItem(CAME) || Live.waiting || docs.length > 1 || !docs.every((d) => d.auto) || EDITOR.textContent.trim()) return;
    const bar = $('move-alert');
    bar.querySelector('span').textContent = 'Wrote in Courius before? Your scripts are still at its old address.';
    bar.querySelector('[data-act="move"]').hidden = true;
    bar.querySelector('[data-act="move-go"]').textContent = 'Get them';
    bar.querySelector('[data-act="move-later"]').textContent = 'Dismiss';
    bar.hidden = false;
    EDITOR.addEventListener('input', () => { bar.hidden = true; }, { once: true });
  }
  function offer() {
    if (!away()) { point(); return; }
    if ((prefs.moveSnooze || 0) > Date.now()) return;
    const bar = $('move-alert');
    const moved = !!localStorage.getItem(DONE);
    const address = home().replace(/^https?:\/\//, '').replace(/\/$/, '');
    bar.querySelector('span').textContent = moved ? 'Your scripts are now at ' + address + '. What you write here stays here.' : 'Courius has moved to ' + address + '. Your scripts can come along.';
    bar.querySelector('[data-act="move"]').hidden = moved;
    bar.querySelector('[data-act="move-go"]').textContent = moved ? 'Go there' : 'Open it without them';
    bar.hidden = false;
  }
  async function pack() {
    saveNow('Moving');
    if (Live.session) await commitLive().catch(() => {});
    const tails = {};
    for (let i = 0; i < localStorage.length; i += 1) { const k = localStorage.key(i); if (k.indexOf(TAIL) === 0) tails[k] = localStorage.getItem(k); }
    const shared = [];
    for (const doc of getDocs().filter((d) => d.live)) { const row = await LiveStore.get('state', doc.id).catch(() => null); if (row) shared.push(row); }
    return { data: WTPack.collect(localStorage), drafts: await Drafts.all().catch(() => []), shared: shared, tails: tails, scripts: getDocs().length };
  }
  async function send() {
    // Opened at the click, or the browser takes it for an advert.
    const win = window.open(home() + '#move', '_blank');
    if (!win) { say('Your browser blocked the new window. Allow pop-ups for this page and try again.', 'error'); return; }
    const to = homeOrigin();
    const packed = pack();
    const heard = async (e) => {
      if (e.source !== win || e.origin !== to || !e.data) return;
      if (e.data.wt === 'move-ready') win.postMessage({ wt: 'move', load: await packed }, to);
      if (e.data.wt === 'moved') { window.removeEventListener('message', heard); safeSet(DONE, String(Date.now())); offer(); }
    };
    window.addEventListener('message', heard);
  }

  // ----- The new address -----

  const arriving = () => location.hash === '#move' && !!window.opener && window.opener !== window;
  const clean = () => history.replaceState(null, '', location.pathname + location.search);
  async function take(load) {
    if (!load || !load.data || !Object.keys(load.data).some(WTPack.ours)) throw new Error('Nothing came along. Please try again from the old address.');
    const entries = Object.assign({}, load.data);
    delete entries[DONE];
    // The empty page a first visit leaves behind is not a script.
    const words = (id) => (id === getActiveDocId() ? localStorage.getItem(STORAGE_KEY) || '' : getDocContent(id)).replace(/<[^>]*>|&nbsp;|\s/g, '');
    const here = new Set(getDocs().filter((d) => !d.auto || words(d.id)).map((d) => d.id));
    let coming = [];
    try { coming = JSON.parse(entries[DOCS_INDEX_KEY] || '[]').filter((d) => d && !here.has(d.id)); } catch (_) {}
    entries[DOCS_INDEX_KEY] = JSON.stringify(coming);
    // A script that is already here may be newer: it stays as it is, and so
    // does the one that is open. The second time, that goes for everything.
    here.forEach((id) => { delete entries[DOC_CONTENT_PREFIX + id]; });
    if (here.size) {
      const open = entries[ACTIVE_DOC_KEY];
      if (coming.some((d) => d.id === open)) entries[DOC_CONTENT_PREFIX + open] = entries[STORAGE_KEY] || '';
      delete entries[ACTIVE_DOC_KEY];
      delete entries[STORAGE_KEY];
    } else if (coming.length) getDocs().forEach((d) => { removeDocContent(d.id); });
    if (localStorage.getItem(CAME)) Object.keys(entries).forEach((k) => { if (k !== DOCS_INDEX_KEY && localStorage.getItem(k) != null) delete entries[k]; });
    const before = localStorage.getItem(DOCS_INDEX_KEY);
    if (!here.size && coming.length) localStorage.removeItem(DOCS_INDEX_KEY);
    if (!WTPack.restore(localStorage, entries)) {
      if (before) safeSet(DOCS_INDEX_KEY, before);
      throw new Error('Your work does not fit in this browser’s storage here. Nothing was changed.');
    }
    // The open script is never parked as well.
    removeDocContent(getActiveDocId());
    safeSet(CAME, String(Date.now()));
    let whole = true;
    if (Array.isArray(load.drafts) && load.drafts.length) await Drafts.putAll(load.drafts).catch(() => { whole = false; });
    for (const row of Array.isArray(load.shared) ? load.shared : []) if (row && typeof row.docId === 'string' && !here.has(row.docId)) await LiveStore.put('state', row).catch(() => { whole = false; });
    Object.keys(load.tails || {}).forEach((k) => { if (k.indexOf(TAIL) === 0 && !here.has(k.slice(TAIL.length)) && typeof load.tails[k] === 'string') safeSet(k, load.tails[k]); });
    return whole;
  }
  /** Runs before the editor starts. True when the page is about to load again. */
  async function receive() {
    const from = window.opener;
    let origin = '';
    const load = await Promise.race([waitFor(20000), new Promise((done) => {
      window.addEventListener('message', (e) => { if (e.source === from && old().includes(e.origin) && e.data && e.data.wt === 'move') { origin = e.origin; done(e.data.load); } });
      old().forEach((o) => { try { from.postMessage({ wt: 'move-ready' }, o); } catch (_) {} });
    })]);
    clean();
    if (!load) return false;
    const here = getDocs().length;
    const n = load.scripts || 0;
    const yes = await ask({ title: 'Bring your work along?', text: (n === 1 ? 'One script' : n + ' scripts') + ', your notes and your settings come from the old address. They stay there too.' + (here ? ' Scripts you already have here stay as they are.' : ''), ok: 'Bring everything' });
    if (!yes) return false;
    try {
      const whole = await take(load);
      from.postMessage({ wt: 'moved' }, origin);
      try { sessionStorage.setItem(DONE, whole ? 'yes' : 'partly'); } catch (_) {}
      location.reload();
      return true;
    } catch (err) { say(err.message, 'error'); return false; }
  }
  function greet() {
    let was = null;
    try { was = sessionStorage.getItem(DONE); sessionStorage.removeItem(DONE); } catch (_) {}
    if (was) say(was === 'yes' ? 'Everything is here. Bookmark this page.' : 'Your scripts are here, but this browser could not store all saved drafts.', was === 'yes' ? 'success' : 'error');
  }

  async function start() {
    if (arriving() && await receive()) return;
    if (location.hash === '#move') clean();
    boot();
    offer();
    greet();
  }
  ACTIONS.move = send;
  ACTIONS['move-go'] = () => { location.href = !away() ? oldPages()[0] : home() + (/^#live\//.test(location.hash) ? location.hash : ''); };
  ACTIONS['move-later'] = () => { if (away()) setPref('moveSnooze', Date.now() + 3 * 86400000); else setPref('moveTold', true); $('move-alert').hidden = true; };
  return { start: start };
})();
