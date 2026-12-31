'use strict';

// Writing together. A shared script keeps a WTSync document beside the page:
// every edit on the page goes into it, and everything other writers did comes
// back out of it, line by line, without moving your caret or your undo.
//
// Saved copies: the page is saved to localStorage as always. Changes made
// since the last full save of the shared document go next to it in the same
// moment (the "tail"), so the two can never disagree after a crash.

const Live = {
  session: null, docId: '', info: null, waiting: false, links: [], status: '', release: null,
  change: null, queue: [], drainTimer: 0, composing: false, heldSince: 0, applying: false,
  unsaved: [], tail: [], commitTimer: 0, caretBefore: null, others: [], box: null, view: null
};
const LIVE_BTN = $('live-btn');
const LIVE_LAYER = $('live-layer');
const LIVE_TAIL = 'writingtools_courius_live_tail_';
const LIVE_ME = 'writingtools_courius_live_me_v1';
const CAN_FOLDER = typeof window.showDirectoryPicker === 'function';
const CAN_LINK = typeof window.RTCPeerConnection === 'function';
const WRITER_COLORS = ['#2563c9', '#157a3c', '#b8400c', '#6b46e5', '#0f7069', '#b3185b'];
const SHARED_SETTINGS = ['paper', 'autoContd', 'sceneNumbers', 'boldHeadings', 'numbersLocked', 'pagesLocked', 'revision', 'topRevision', 'header', 'watermark', 'target', 'template'];
const SHARED_TITLE = ['on'].concat(TITLE_FIELDS.map((f) => f[0]));

const LiveStore = (() => {
  let opening = null;
  const openDb = () => opening || (opening = new Promise((resolve, reject) => {
    const req = indexedDB.open('writingtools_courius_live', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('state', { keyPath: 'docId' }); req.result.createObjectStore('folders', { keyPath: 'docId' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  }));
  const run = async (store, mode, work) => {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = work(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: (store, id) => run(store, 'readonly', (s) => s.get(id)),
    put: (store, rec) => run(store, 'readwrite', (s) => s.put(rec)),
    remove: (store, id) => run(store, 'readwrite', (s) => s.delete(id))
  };
})();

function me() {
  let id = localStorage.getItem(LIVE_ME) || '';
  if (!/^[\w-]{8,24}$/.test(id)) { id = WTSync.newId(); safeSet(LIVE_ME, id); }
  return { id: id, name: prefs.coName || 'Someone' };
}
function liveInfo(docId) { const doc = getDocs().find((d) => d.id === docId); return (doc && doc.live) || null; }
function setLiveInfo(docId, patch) {
  const docs = getDocs();
  const doc = docs.find((d) => d.id === docId);
  if (!doc) return null;
  if (patch) doc.live = Object.assign({}, doc.live, patch); else delete doc.live;
  saveDocs(docs);
  if (docId === Live.docId) Live.info = doc.live || null;
  return doc.live || null;
}
function forgetLive(docId) {
  localStorage.removeItem(LIVE_TAIL + docId);
  LiveStore.remove('state', docId).catch(() => {});
  WTChanges.forget(docId);
  LiveStore.remove('folders', docId).catch(() => {});
}
const inviteLink = (info) => location.origin + location.pathname + '#live/' + info.id + '/' + info.key;

// ===== The page and the shared script =====

let lineIds = new WeakMap();
let lineNodes = new Map();
let dualIds = new WeakMap();
let lineReads = new WeakMap();

function readLine(node, dual) {
  const stamp = readElement(node);
  let s = lineReads.get(node);
  if (!s || s.stamp !== stamp) {
    const attrs = {};
    BLOCK_ATTRS.forEach((name) => { if (node.hasAttribute(name)) attrs[name] = node.getAttribute(name); });
    s = { stamp: stamp, type: node.className, attrs: attrs, runs: blockRuns(node).map((r) => Object.assign(r, { text: r.text.replace(/\u00a0/g, ' ') })) };
    lineReads.set(node, s);
  }
  return { id: lineIds.get(node), type: s.type, runs: s.runs, attrs: s.attrs, dual: dual || '' };
}
function readTitleShare() {
  const tp = EDITOR.querySelector(':scope > .title-page-container');
  const out = { on: tp ? '1' : '' };
  const text = readTitlePage(tp);
  TITLE_FIELDS.forEach(([key]) => { out[key] = text[key] || ''; });
  return out;
}

// Sends the page's edits into the shared script.
function pushPage(how) {
  if (!Live.session || Live.waiting) return;
  flushMutations();
  const nodes = [];
  const lines = [];
  const take = (node, dual) => { nodes.push(node); lines.push(readLine(node, dual)); };
  Array.from(EDITOR.children).forEach((node) => {
    if (isTitlePage(node) || isMarker(node)) return;
    if (!isDualWrapper(node)) { take(node); return; }
    if (!dualIds.has(node)) dualIds.set(node, WTSync.newId());
    Array.from(node.children).forEach((col, side) => Array.from(col.children).forEach((l) => take(l, dualIds.get(node) + ':' + side)));
  });
  const at = document.activeElement === EDITOR && window.getSelection().isCollapsed ? nodes.indexOf(caretBlock()) : -1;
  if (at >= 0) lines[at].caret = caretOffset(nodes[at]);
  const ids = Live.session.push({ lines: lines, title: readTitleShare() }, how);
  lineNodes = new Map();
  nodes.forEach((node, i) => {
    lineIds.set(node, ids[i]);
    lineNodes.set(ids[i], node);
    if (isDualBlock(node)) dualIds.set(node.parentElement.parentElement, Live.session.read(ids[i]).dual.split(':')[0]);
  });
}

function drawLine(node, l) {
  const now = readLine(node);
  if (now.type !== l.type) node.className = l.type;
  const same = now.runs.length === l.runs.length && now.runs.every((r, i) => r.text === l.runs[i].text && r.b === l.runs[i].b && r.i === l.runs[i].i && r.u === l.runs[i].u);
  if (!same) fillRuns(node, l.runs);
  BLOCK_ATTRS.forEach((name) => {
    if (l.attrs[name] != null) { if (now.attrs[name] !== l.attrs[name]) node.setAttribute(name, l.attrs[name]); } else if (now.attrs[name] != null) node.removeAttribute(name);
  });
}
function lineNode(id) {
  let node = lineNodes.get(id);
  if (node) return node;
  const l = Live.session.read(id);
  node = document.createElement('div');
  node.className = l.type;
  fillRuns(node, l.runs);
  BLOCK_ATTRS.forEach((name) => { if (l.attrs[name] != null) node.setAttribute(name, l.attrs[name]); });
  lineIds.set(node, id);
  lineNodes.set(id, node);
  return node;
}
// Puts `want` in order inside `parent`, moving as few lines as possible.
function arrange(parent, want) {
  const set = new Set(want);
  const at = new Map();
  Array.from(parent.children).forEach((n) => {
    if (set.has(n)) at.set(n, at.size);
    else if (!isMarker(n) && !isTitlePage(n)) n.remove();
  });
  const have = want.filter((n) => at.has(n));
  const rise = WTSync.longestRise(have.map((n) => at.get(n)));
  const stay = new Set(have.filter((_, i) => rise.has(i)));
  let next = null;
  for (let i = want.length - 1; i >= 0; i -= 1) {
    if (!stay.has(want[i])) parent.insertBefore(want[i], next);
    next = want[i];
  }
}
function drawOrder() {
  const ids = Live.session.list();
  const wrappers = new Map(Array.from(EDITOR.querySelectorAll(':scope > .dual-dialogue'), (w) => [dualIds.get(w), w]));
  const tops = [];
  for (let i = 0; i < ids.length;) {
    const group = Live.session.read(ids[i]).dual.split(':')[0];
    if (!group) { tops.push(lineNode(ids[i])); i += 1; continue; }
    const sides = [[], []];
    const run = [];
    while (i < ids.length && Live.session.read(ids[i]).dual.split(':')[0] === group) {
      sides[Number(Live.session.read(ids[i]).dual.split(':')[1])].push(lineNode(ids[i]));
      run.push(lineNode(ids[i]));
      i += 1;
    }
    if (!sides[0].length || !sides[1].length) { tops.push(...run); continue; }
    const w = wrappers.get(group) || buildDualWrapper();
    wrappers.delete(group);
    dualIds.set(w, group);
    arrange(w.children[0], sides[0]);
    arrange(w.children[1], sides[1]);
    tops.push(w);
  }
  arrange(EDITOR, tops);
  if (!tops.length) EDITOR.appendChild(makeLine('scene-heading'));
  const live = new Set(ids);
  lineNodes.forEach((_, id) => { if (!live.has(id)) lineNodes.delete(id); });
}
function drawTitle() {
  const want = Live.session.title();
  let tp = EDITOR.querySelector(':scope > .title-page-container');
  if (!want.on) { if (tp) tp.remove(); return; }
  if (!tp) { EDITOR.prepend(buildTitlePage(want)); return; }
  const now = readTitlePage(tp);
  const fresh = buildTitlePage(Object.assign({ credit: '' }, want));
  TITLE_FIELDS.forEach(([key, cls]) => {
    if ((now[key] || '') !== (want[key] || '')) tp.querySelector('.' + cls).replaceChildren(...Array.from(fresh.querySelector('.' + cls).childNodes));
  });
}

// --- Keeping your place while the page changes under you
function holdCaret() {
  const sel = window.getSelection();
  if (document.activeElement !== EDITOR || !sel.rangeCount) return null;
  const field = titleField(sel.anchorNode);
  if (field) return { field: field.className, offset: offsetIn(field, sel.anchorNode, sel.anchorOffset) };
  const spot = (node, offset) => {
    const block = getBlock(node);
    const id = block && lineIds.get(block);
    return id ? { anchor: Live.session.anchor(id, offsetIn(block, node, offset)), at: Live.session.list().indexOf(id), before: Live.session.list() } : null;
  };
  const a = spot(sel.anchorNode, sel.anchorOffset);
  const f = sel.isCollapsed ? a : spot(sel.focusNode, sel.focusOffset);
  return a && f ? { a: a, f: f } : null;
}
function spotNow(held) {
  const at = Live.session.resolve(held.anchor);
  if (at && lineNodes.has(at.id) && Live.session.list().includes(at.id)) return { node: lineNodes.get(at.id), offset: at.offset };
  // The line is gone; the end of the one before it is the nearest home.
  for (let i = held.at - 1; i >= 0; i -= 1) { const node = lineNodes.get(held.before[i]); if (node) return { node: node, offset: getPureText(node).length }; }
  const first = getFlatBlocks()[0];
  return first ? { node: first, offset: 0 } : null;
}
function restoreCaret(held) {
  if (!held) return;
  const sel = window.getSelection();
  if (held.field) {
    const field = EDITOR.querySelector('.' + held.field);
    if (field && !(sel.rangeCount && field.contains(sel.anchorNode) && offsetIn(field, sel.anchorNode, sel.anchorOffset) === held.offset)) setCaret(field, held.offset);
    return;
  }
  const a = spotNow(held.a);
  const f = held.f === held.a ? a : spotNow(held.f);
  if (!a || !f) return;
  const right = (s, node, offset) => sel.rangeCount && s.node.contains(node) && offsetIn(s.node, node, offset) === s.offset;
  if (right(a, sel.anchorNode, sel.anchorOffset) && right(f, sel.focusNode, sel.focusOffset)) return;
  const from = locate(a.node, a.offset);
  const to = locate(f.node, f.offset);
  if (document.activeElement !== EDITOR) EDITOR.focus({ preventScroll: true });
  sel.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
}
function holdScroll() {
  if (document.body.dataset.workspace !== 'write') return null;
  const m = MAIN.getBoundingClientRect();
  const seen = (n) => { const r = n.getBoundingClientRect(); return r.bottom > m.top && r.top < m.bottom; };
  const mine = currentBlock();
  if (mine && seen(mine)) return { node: mine, top: mine.getBoundingClientRect().top };
  // First line on screen, found by halving since lines run top to bottom.
  const flat = getFlatBlocks();
  let lo = 0;
  let hi = flat.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (flat[mid].getBoundingClientRect().bottom <= m.top) lo = mid + 1; else hi = mid; }
  return flat[lo] ? { node: flat[lo], top: flat[lo].getBoundingClientRect().top } : null;
}

function drawChange(change) {
  if (!change) return;
  flushMutations();
  const own = Array.from(dirtyLines);
  const shown = Live.session.list();
  const has = new Set(shown);
  const drawn = [];
  let order = change.order;
  change.lines.forEach((id) => {
    const node = lineNodes.get(id);
    if (!has.has(id)) return;
    if (!node) { order = true; return; }
    const l = Live.session.read(id);
    drawLine(node, l);
    drawn.push(node);
    if (l.dual || isDualBlock(node)) order = true;
  });
  if (order) drawOrder();
  if (change.title) drawTitle();
  // Other people's words must not be marked as this writer's revisions.
  flushMutations();
  dirtyLines.forEach((node) => lastText.set(node, getPureText(node)));
  dirtyLines.clear();
  own.forEach((node) => { if (!drawn.includes(node)) dirtyLines.add(node); });
  drawn.forEach((node) => { if (node === caretBlock()) hideDropdown(); });
  if (change.settings || change.beats) takeSettings();
}
// A shared setting is taken only if this page could have set it itself.
const okSetting = {
  paper: (v) => Object.prototype.hasOwnProperty.call(WTLayout.PAPER, v), template: (v) => /^[\w -]{0,40}$/.test(v),
  header: (v) => v.length < 300, watermark: (v) => v.length < 300, target: (v) => v >= 0 && v <= 5000,
  revision: (v) => Number.isInteger(v) && v >= 0 && v <= 40, topRevision: (v) => Number.isInteger(v) && v >= 0 && v <= 40
};
function takeSettings() {
  const theirs = Live.session.settings();
  const now = docSettings();
  const patch = {};
  SHARED_SETTINGS.forEach((k) => {
    const v = theirs[k] == null ? DEFAULT_DOC_SETTINGS[k] : theirs[k];
    if (typeof v === typeof DEFAULT_DOC_SETTINGS[k] && v !== now[k] && (!okSetting[k] || okSetting[k](v))) patch[k] = v;
  });
  const beats = Live.session.beats().filter((b) => b.length < 5000).slice(0, 2000);
  if (JSON.stringify(beats) !== JSON.stringify(now.beats || [])) patch.beats = beats;
  if (!Object.keys(patch).length) return;
  Live.applying = true;
  setDocSettings(patch);
  Live.applying = false;
}
onDocSettings = (patch) => {
  if (Live.applying || !Live.session || Live.waiting) return;
  shareSettings(patch);
  scheduleSave();
};
function shareSettings(patch, how) {
  const out = {};
  SHARED_SETTINGS.forEach((k) => { if (k in patch) out[k] = patch[k]; });
  Live.session.push(Object.assign({ settings: out }, patch.beats ? { beats: patch.beats } : {}), how);
}

// --- Receiving
function noteChange(c) {
  const all = Live.change || (Live.change = { lines: new Set(), order: false, title: false, settings: false, beats: false });
  c.lines.forEach((id) => all.lines.add(id));
  ['order', 'title', 'settings', 'beats'].forEach((k) => { all[k] = all[k] || c[k]; });
}
function receiveLive(update, from, done) {
  if (!Live.session) return;
  if (!Live.queue.length && !update.length) { if (done) done(); return; }
  if (!Live.queue.length) Live.heldSince = Date.now();
  Live.queue.push([update, from, done]);
  if (!Live.drainTimer) Live.drainTimer = setTimeout(drainLive, 60);
}
function sharingLine() {
  const block = caretBlock();
  const id = block && lineIds.get(block);
  return !!id && writers().some((p) => p.here && p.caret && p.caret.l === id);
}
function drainLive() {
  clearTimeout(Live.drainTimer);
  Live.drainTimer = 0;
  if (!Live.session || !Live.queue.length) return;
  // Redrawing a line would break off a word being composed in it (Japanese,
  // accents, most phone keyboards), so wait a moment for it to be finished.
  // Other lines can be drawn meanwhile.
  if (Live.composing && Date.now() - Live.heldSince < (sharingLine() ? 8000 : 1200)) { Live.drainTimer = setTimeout(drainLive, 250); return; }
  pushPage();
  const held = Live.waiting ? null : holdCaret();
  const scroll = Live.waiting ? null : holdScroll();
  const queue = Live.queue;
  Live.queue = [];
  queue.forEach(([update, from, done]) => {
    try { if (update.length) Live.session.apply(update, from); } catch (_) {}
    if (done) done();
  });
  if (Live.waiting) { if (!Live.session.empty()) welcomeIn(); return; }
  syncName();
  syncBox();
  syncView();
  if (!Live.change) return;
  const change = Live.change;
  Live.change = null;
  drawChange(change);
  restoreCaret(held);
  settle(scroll);
}
function settle(scroll) {
  rebaseHistory();
  scheduleSave();
  updateEmptyHint();
  revealCaret = false;
  if (layoutFrame) cancelAnimationFrame(layoutFrame);
  relayout();
  if (scroll && scroll.node.isConnected) MAIN.scrollTop += scroll.node.getBoundingClientRect().top - scroll.top;
  onSelection();
}
EDITOR.addEventListener('compositionstart', () => { Live.composing = true; });
EDITOR.addEventListener('compositionend', () => { Live.composing = false; if (Live.queue.length) setTimeout(drainLive, 0); });
EDITOR.addEventListener('blur', () => { Live.composing = false; });

// --- Undo that only takes back your own changes
function sharedStep(which) {
  pushPage();
  const stack = Live.session.undoer[which + 'Stack'];
  Live.editLabel = (stack.length && stack[stack.length - 1].meta.get('label')) || '';
  const step = Live.session[which]();
  const change = Live.change;
  Live.change = null;
  const before = History.stack[History.index].blocks;
  if (!step || !change) { say(which === 'undo' ? 'Nothing of yours to undo' : 'Nothing to redo'); return; }
  drawChange(change);
  hideDropdown();
  const at = step.meta.get('caret');
  const node = (at && Live.session.list().includes(at.id) && lineNodes.get(at.id)) || Array.from(change.lines, (id) => lineNodes.get(id)).find(Boolean);
  if (node && document.body.dataset.workspace === 'write') {
    EDITOR.focus({ preventScroll: true });
    setCaret(node, at && lineNodes.get(at.id) === node ? Math.min(at.offset, getPureText(node).length) : getPureText(node).length);
  }
  rebaseHistory();
  tellWords(which, Live.editLabel, WTWriting.shift(before, History.stack[History.index].blocks));
  afterChange();
}
function caretSpot() {
  const block = caretBlock();
  const id = block && lineIds.get(block);
  return id ? { id: id, offset: caretOffset(block) } : null;
}

// A name given by hand is everyone's. Names Courius made up follow the first
// scene in each copy, so there is nothing to send.
function syncName() {
  const doc = getActiveDoc();
  if (!Live.session || Live.waiting || !Live.info || !doc) return;
  const theirs = Live.session.name();
  const had = Live.info.name || '';
  if (doc.auto === false && doc.name !== had) {
    if (doc.name !== theirs.name || theirs.auto) Live.session.push({ meta: { name: doc.name, auto: false } }, { seed: true });
    setLiveInfo(Live.docId, { name: doc.name });
  } else if (!theirs.auto && theirs.name && theirs.name !== had) {
    const name = theirs.name.slice(0, 80);
    const docs = getDocs();
    Object.assign(docs.find((d) => d.id === doc.id), { name: name, auto: false });
    saveDocs(docs);
    setLiveInfo(Live.docId, { name: name });
    refreshDocName();
  }
}

// Whether the mailbox is used is one decision for the whole script.
function syncBox() {
  if (!Live.session || Live.waiting || !Live.info || !Live.info.link) return;
  const want = Live.session.box();
  if (want === 'off' && Live.info.box !== false) { setLiveInfo(Live.docId, { box: false }); stopTransport('box'); }
  if (want === 'on' && Live.info.box === false) { setLiveInfo(Live.docId, { box: undefined }); startBox(); }
}
function useBox(on) {
  if (!Live.session || Live.waiting) return;
  Live.session.push({ meta: { box: on ? 'on' : 'off' } }, { seed: true });
  setLiveInfo(Live.docId, { box: on ? undefined : false });
  if (!on && Live.session.view()) useView(false);
  const box = transport('box');
  if (!on && box) { box.close(); stopTransport('box'); Live.box = null; }
  if (on && !box) startBox(true);
  scheduleSave();
}
const boxUrl = () => (typeof prefs.liveMailbox === 'string' ? prefs.liveMailbox : COURIUS_MAILBOX);
const mayBox = (info) => !!(info && info.link && info.key && info.box !== false && boxUrl());

// ===== The view-only link =====
// See courius-view.js. The link is one decision for the whole script: `view`
// in the shared script is what it is made with, and every co-writer who has
// the script open shows it to the readers.

const VIEW_OFF = 'writingtools_courius_view_off';
// Made from the shared script itself, never from what is on screen, so that a
// link can only ever show the script it was made for.
function viewLook(session, docId) {
  if (Live.session !== session || Live.waiting) return null;
  const els = [];
  let pair = 0;
  let was = '';
  let skipping = false;
  session.list().forEach((id) => {
    const l = session.read(id);
    const has = (name) => l.attrs[name] !== undefined;
    const el = { type: l.type, text: l.runs.map((r) => r.text).join(''), num: l.attrs['data-num'] };
    if (l.runs.some((r) => r.b || r.i || r.u)) el.runs = l.runs;
    if (has('data-omit')) { el.omit = true; el.text = 'OMITTED'; }
    if (has('data-brk')) el.pageBreak = true;
    if (has('data-lp')) el.lock = { label: l.attrs['data-lp'], offset: Number(l.attrs['data-lo']) || 0 };
    if (l.dual) {
      if (skipping) return;
      const at = l.dual.split(':');
      if (at[0] !== was) { was = at[0]; pair += 1; }
      el.dual = pair;
      el.side = Number(at[1]) || 0;
    } else {
      was = '';
      if (l.type === 'scene-heading' || l.type === 'act') skipping = !!el.omit;
      else if (skipping) return;
    }
    els.push(el);
  });
  const title = session.title();
  const doc = getDocs().find((d) => d.id === docId) || {};
  return WTView.snapshot(els, Object.assign({}, DEFAULT_DOC_SETTINGS, session.settings(), { name: doc.name, title: title.on ? title : null }));
}
function syncView() {
  const able = !!Live.session && !Live.waiting && mayBox(Live.info);
  const salt = able ? Live.session.view() : '';
  if (Live.view && Live.view.salt !== salt) { Live.view.stop(true); Live.view = null; }
  if (!Live.session || Live.waiting) return;
  // Kept beside the script, for when it is deleted without being opened.
  const alone = !Array.from(Live.session.people().keys()).some((id) => id !== me().id);
  if ((Live.info.view || '') !== salt || (salt && !!Live.info.viewAlone !== alone)) setLiveInfo(Live.docId, { view: salt || undefined, viewAlone: (salt && alone) || undefined });
  const box = transport('box');
  // Not before this copy has caught up: a co-writer may have turned it off.
  if (!salt || Live.view || !box || box.state !== 'ok') return;
  const session = Live.session;
  const docId = Live.docId;
  Live.view = WTView.publisher({ url: boxUrl(), id: Live.info.id, key: Live.info.key, salt: salt, look: () => viewLook(session, docId), changed: () => { if (SHEET.open && SHEET.querySelector('#live-view')) fillLive(); } });
  Live.view.start().catch(() => {});
}
function useView(on) {
  if (!Live.session || Live.waiting) return;
  const salt = Live.session.view();
  if (!!salt === on) return;
  Live.session.push({ meta: { view: on ? WTSync.newId() + WTSync.newId() : '' } }, { seed: true });
  syncView();
  if (salt) closeView(Live.info, salt);
  scheduleSave();
}
// The script must really be gone from the mailbox, even if there is no
// connection at the moment, so what is still to be emptied is written down.
function closeView(info, salt) {
  if (!boxUrl() || !info || !info.key || !salt) return;
  safeSet(VIEW_OFF, JSON.stringify(readJson(VIEW_OFF, []).concat([{ id: info.id, key: info.key, salt: salt }]).slice(-50)));
  closeViews();
}
let closingViews = null;
function closeViews() {
  if (closingViews || !boxUrl()) return closingViews;
  closingViews = (async () => {
    for (const v of readJson(VIEW_OFF, [])) {
      const done = await WTView.close({ url: boxUrl(), id: v.id, key: v.key, salt: v.salt }).catch(() => false);
      if (done) safeSet(VIEW_OFF, JSON.stringify(readJson(VIEW_OFF, []).filter((x) => x.salt !== v.salt)));
    }
  })().finally(() => {
    closingViews = null;
    if (!readJson(VIEW_OFF, []).length) localStorage.removeItem(VIEW_OFF); else setTimeout(closeViews, 60000);
  });
  return closingViews;
}
window.addEventListener('online', closeViews);
setTimeout(() => { if (localStorage.getItem(VIEW_OFF)) closeViews(); }, 4000);
// Leaving a shared script for good. If nobody else writes in it, nobody could
// ever turn the link off, so it goes too.
function leaveView(info) {
  if (!info.view || !info.viewAlone) return;
  if (Live.view && Live.view.salt === info.view) { Live.view.stop(true); Live.view = null; }
  closeView(info, info.view);
}

// ===== Saving the shared script =====

function persistLive() {
  if (!Live.session || Live.waiting || !Live.info) return;
  pushPage();
  syncName();
  if (!Live.unsaved.length && Live.info.mark) return;
  Live.tail.push(...Live.unsaved);
  Live.unsaved = [];
  const mark = WTSync.newId();
  setLiveInfo(Live.docId, { mark: mark });
  Live.mark = mark;
  const tail = Live.tail.length ? WTYjs.mergeUpdates(Live.tail) : new Uint8Array(0);
  Live.tail = tail.length ? [tail] : [];
  // A long tail goes straight to the bigger store.
  if (tail.length < 60000) safeSet(LIVE_TAIL + Live.docId, JSON.stringify({ mark: mark, update: WTSync.toBase64(tail) }));
  clearTimeout(Live.commitTimer);
  Live.commitTimer = setTimeout(commitLive, tail.length < 60000 ? 1500 : 0);
}
async function commitLive() {
  clearTimeout(Live.commitTimer);
  if (!Live.session || Live.waiting || !Live.mark) return;
  const docId = Live.docId;
  const mark = Live.mark;
  const session = Live.session;
  const box = transport('box');
  if (box) Live.box = box.position();
  try {
    await LiveStore.put('state', { docId: docId, mark: mark, state: session.state(), at: Date.now(), box: Live.box });
    // Anything saved while this was writing keeps its own tail.
    if (Live.session !== session) { if (tailMark(docId) === mark) localStorage.removeItem(LIVE_TAIL + docId); return; }
    if (Live.mark === mark) { Live.tail = []; localStorage.removeItem(LIVE_TAIL + docId); }
  } catch (_) {}
}
function readTail(docId) {
  const t = readJson(LIVE_TAIL + docId, null);
  if (!t || typeof t.update !== 'string') return null;
  try { return { mark: t.mark, update: WTSync.fromBase64(t.update) }; } catch (_) { return null; }
}
function tailMark(docId) { const t = readTail(docId); return t && t.mark; }
saveListeners.push(persistLive);

// ===== Starting and stopping =====

function makeSession() {
  const s = WTSync.open(WTYjs, { types: ELEMENT_TYPES, attrs: BLOCK_ATTRS, title: SHARED_TITLE, settings: SHARED_SETTINGS, me: () => me().id });
  s.onChange(noteChange);
  s.undoer.on('stack-item-added', (e) => {
    e.stackItem.meta.set('label', Live.editLabel || '');
    e.stackItem.meta.set('caret', e.type === 'undo' ? Live.caretBefore : caretSpot());
  });
  s.onUpdate((update, from) => {
    Live.unsaved.push(update);
    WTChanges.soon();
    // Only what came by a connection has a kind; typing and undo do not.
    if (Live.view) Live.view.touch(!(from && from.kind));
    if (Live.box && !transport('box')) Live.box.clean = false;
    Live.links.forEach((t) => { if (t !== from) t.send(update, from); });
  });
  return s;
}
const hub = {
  vector: () => Live.session.vector(), diff: (v) => (Live.session ? Live.session.diff(v) : new Uint8Array(0)), state: () => Live.session.state(),
  ready: () => !!Live.session && !Live.waiting,
  about: () => ({ id: Live.info.id, key: Live.info.key, name: (getActiveDoc() || {}).name || 'Shared script' }),
  card: () => Object.assign(me(), Live.session && !Live.waiting ? shareCaret() : {}),
  receive: receiveLive,
  link: () => transport('link'),
  // The mailbox has everything. Remember that, so the next visit starts there.
  settled: () => { clearTimeout(Live.commitTimer); Live.commitTimer = setTimeout(() => { if (Live.unsaved.length) persistLive(); else commitLive(); }, 1500); },
  boxClosed: () => {
    setLiveInfo(Live.docId, { box: false });
    stopTransport('box');
    if (!Live.waiting && Live.session) Live.session.push({ meta: { box: 'off' } }, { seed: true });
  },
  // Another computer has this browser's id, perhaps because the browser's data
  // was copied. Take a new one, or each would overwrite the other's file.
  clash: () => {
    localStorage.removeItem(LIVE_ME);
    signIn();
    const folder = transport('folder');
    if (Live.info && Live.info.file) setLiveInfo(Live.docId, { file: folderFile() });
    setTimeout(() => { if (folder && transport('folder') === folder) startFolder(folder.dir); Live.links.forEach((t) => t.wave()); }, 0);
  },
  changed: (what) => { if (what === 'caret') drawCarets(); else liveChanged(what); }
};
function shareCaret() {
  const sel = window.getSelection();
  if (!sel.rangeCount || !EDITOR.contains(sel.focusNode)) {
    const block = currentBlock();
    return { caret: block && lineIds.has(block) ? Live.session.anchor(lineIds.get(block), getPureText(block).length) : null };
  }
  const spot = (node, offset) => { const b = getBlock(node); return b && lineIds.has(b) ? Live.session.anchor(lineIds.get(b), offsetIn(b, node, offset)) : null; };
  return { caret: spot(sel.focusNode, sel.focusOffset), other: sel.isCollapsed ? null : spot(sel.anchorNode, sel.anchorOffset) };
}

function detachLive() {
  if (Live.view) { Live.view.stop(); Live.view = null; }
  if (Live.session) {
    WTChanges.end();
    if (Live.unsaved.length || Live.tail.length) commitLive();
    Live.links.forEach((t) => t.stop());
    Live.session.close();
  }
  if (Live.release) { Live.release(); Live.release = null; }
  clearTimeout(Live.drainTimer);
  Object.assign(Live, { session: null, info: null, docId: '', waiting: false, links: [], status: '', change: null, queue: [], drainTimer: 0, unsaved: [], tail: [], mark: '', caretBefore: null, others: [], box: null });
  lineIds = new WeakMap();
  lineNodes = new Map();
  dualIds = new WeakMap();
  sharedUndo = null;
  EDITOR.contentEditable = 'true';
  drawCarets();
  drawLive();
}

// Only one tab may speak for a script; two would overwrite each other's file.
// A tab that comes second says so, and takes over when the first one is done.
function claimScript(id, onWait) {
  if (!navigator.locks) return Promise.resolve('at once');
  return new Promise((resolve) => {
    const quit = new AbortController();
    let letGo = null;
    let waited = false;
    const slow = setTimeout(() => { waited = true; onWait(); }, 700);
    Live.release = () => { clearTimeout(slow); quit.abort(); if (letGo) letGo(); resolve(''); };
    navigator.locks.request('courius-live-' + id, { signal: quit.signal }, () => {
      clearTimeout(slow);
      resolve(waited ? 'later' : 'at once');
      return new Promise((done) => { letGo = done; });
    }).catch(() => { clearTimeout(slow); if (!quit.signal.aborted) resolve('at once'); });
  });
}

// The tab standing by can ask for the pen. The other one saves and lets go.
const tabs = navigator.locks && window.BroadcastChannel ? new BroadcastChannel('courius-live') : null;
if (tabs) {
  tabs.onmessage = async (e) => {
    if (!Live.session || !e.data || e.data.give !== Live.info.id) return;
    const session = Live.session;
    if (!Live.waiting) { saveNow('live'); await commitLive(); }
    if (Live.session !== session) return;
    detachLive();
    attachLive();
  };
}

let attachTurn = 0;
async function attachLive() {
  const docId = getActiveDocId();
  if (Live.session && Live.docId === docId) {
    // Same script, rebuilt page: another tab, or a restored copy.
    if (!Live.waiting) { pushPage({ fresh: true }); scheduleSave(); }
    return;
  }
  // Already standing by for the tab that has the pen; the page just caught up.
  if (Live.status === 'elsewhere' && Live.docId === docId && liveInfo(docId)) return;
  detachLive();
  let info = liveInfo(docId);
  if (!info) return;
  const turn = ++attachTurn;
  const stale = () => turn !== attachTurn || docId !== getActiveDocId();
  Live.docId = docId;
  Live.info = info;
  Live.status = 'loading';
  Live.waiting = !!info.waiting;
  drawLive();
  let rec = null;
  let tail = null;
  try { await loadScript('vendor/yjs/yjs.min.js'); } catch (_) {
    if (!stale()) { Live.status = 'broken'; drawLive(); }
    return;
  }
  if (stale()) return;
  const claim = await claimScript(info.id, () => {
    if (stale()) return;
    // What is typed here would be overwritten by the other tab's next save.
    Live.status = 'elsewhere';
    EDITOR.contentEditable = 'false';
    drawLive();
  });
  if (!claim || stale()) return;
  if (claim === 'later') {
    // The other tab has just saved and gone. Let its last save arrive here.
    await new Promise((done) => setTimeout(done, 250));
    if (stale()) return;
  }
  info = liveInfo(docId);
  if (!info) { detachLive(); return; }
  Live.info = info;
  Live.waiting = !!info.waiting;
  EDITOR.contentEditable = 'true';
  rec = await LiveStore.get('state', docId).catch(() => null);
  tail = readTail(docId);
  if (stale()) return;
  if (!rec && !tail && !info.waiting && !info.seed) {
    // Restored from a backup, or the browser threw the shared copy away.
    setLiveInfo(docId, null);
    detachLive();
    say('This copy is no longer connected to your co-writers. Join again from their invite to reconnect.');
    return;
  }
  Live.session = makeSession();
  if (rec) Live.session.apply(rec.state, 'saved');
  if (tail) Live.session.apply(tail.update, 'saved');
  Live.change = null;
  Live.unsaved = [];
  Live.status = '';
  if (tail) Live.tail = [tail.update];
  Live.box = (rec && rec.box) || null;
  if (Live.box && tail) Live.box.clean = false;
  if (info.waiting && Live.session.empty()) startWaiting();
  else if (info.seed) {
    pushPage({ seed: true });
    shareSettings(docSettings(), { seed: true });
    const doc = getActiveDoc();
    Live.session.push({ meta: { name: doc.name, auto: doc.auto !== false } }, { seed: true });
    setLiveInfo(docId, { seed: undefined, name: doc.name });
    begin();
    saveNow('live');
  } else {
    const latest = tail ? tail.mark : rec.mark;
    Live.mark = latest;
    Live.session.forget();
    if (info.mark && info.mark !== latest && !(rec && info.mark === rec.mark)) {
      // The page came from somewhere else, such as an old backup. The shared
      // script wins, and the page is kept as a draft.
      await Drafts.save({ docId: docId, name: 'Before reconnecting', auto: false, html: getEditorHtmlForStorage(), pages: layout ? layout.pages.length : 0, words: 0 }).catch(() => {});
      if (stale()) return;
      drawAll();
      say('Loaded the shared version. What was here is saved under Drafts.');
    } else { pushPage({ seed: true }); shareSettings(docSettings(), { seed: true }); }
    begin();
  }
  openLinks(turn);
}
docListeners.push(attachLive);
// Sharing began in another tab: stand by to take over from it.
window.addEventListener('storage', (e) => {
  if (e.key !== DOCS_INDEX_KEY || Live.docId || !liveInfo(getActiveDocId())) return;
  setTimeout(() => { if (!Live.docId && liveInfo(getActiveDocId())) attachLive(); }, 3000);
});

function signIn() { if (Live.session && !Live.waiting && prefs.coName) Live.session.join(me().id, me().name); }
function begin() {
  WTChanges.begin(Live.docId);
  signIn();
  sharedUndo = { undo: () => sharedStep('undo'), redo: () => sharedStep('redo') };
  Live.caretBefore = caretSpot();
  drawLive();
}
function drawAll() {
  Array.from(EDITOR.children).forEach((n) => n.remove());
  lineNodes = new Map();
  drawChange({ lines: new Set(), order: true, title: true, settings: true, beats: true });
  seedTexts();
  settle(null);
}
function startWaiting() {
  Live.waiting = true;
  EDITOR.contentEditable = 'false';
  drawLive();
}
// The first full copy has arrived.
function welcomeIn() {
  const docId = Live.docId;
  Live.waiting = false;
  Live.change = null;
  EDITOR.contentEditable = 'true';
  setLiveInfo(docId, { waiting: undefined });
  const named = Live.session.name();
  const docs = getDocs();
  const doc = docs.find((d) => d.id === docId);
  if (doc && named.name) { doc.name = named.name.slice(0, 80); doc.auto = named.auto; saveDocs(docs); setLiveInfo(docId, { name: doc.name }); refreshDocName(); }
  drawAll();
  begin();
  saveNow('live');
  commitLive();
  toTop();
  Live.links.forEach((t) => { if (t.now) t.now(); t.wave(); });
  say('You are in. Everything you type is shared.', 'success');
}

async function openLinks(turn) {
  const docId = Live.docId;
  if (Live.info.link && CAN_LINK) startLink();
  if (mayBox(Live.info)) startBox();
  if (Live.info.folder && CAN_FOLDER) {
    const rec = await LiveStore.get('folders', docId).catch(() => null);
    if (turn !== attachTurn) return;
    if (rec) startFolder(rec.dir);
  }
}
function startLink() {
  const t = linkTransport(hub, Live.info.id, Live.info.key, prefs.liveRelays);
  Live.links.push(t);
  t.start().catch(() => { t.state = 'offline'; liveChanged(); });
  liveChanged();
}
function startBox(reopen) {
  if (transport('box') || !mayBox(Live.info)) return;
  const t = boxTransport(hub, Live.info.id, Live.info.key, boxUrl(), Live.box, reopen);
  Live.links.push(t);
  t.start().catch(() => { t.state = 'unreached'; liveChanged(); });
  liveChanged();
}
function startFolder(dir) {
  if (transport('folder')) stopTransport('folder');
  const t = folderTransport(hub, dir, Live.info.file);
  Live.links.push(t);
  t.start();
  liveChanged();
}
function stopTransport(kind) {
  Live.links = Live.links.filter((t) => { if (t.kind === kind) t.stop(); return t.kind !== kind; });
  liveChanged();
}
const transport = (kind) => Live.links.find((t) => t.kind === kind);

async function askName() {
  if (prefs.coName) return true;
  const name = await ask({ title: 'What should others call you?', text: 'Your name shows beside your cursor while you write together.', value: '', ok: 'Continue' });
  if (!name || !String(name).trim()) return false;
  setPref('coName', String(name).trim().slice(0, 40));
  return true;
}
// Turns the open script into a shared one, if it is not one already.
async function shareScript(patch) {
  if (Live.session) { setLiveInfo(Live.docId, patch); return true; }
  if (Live.status === 'broken') { setLiveInfo(Live.docId, patch); await attachLive(); return !!Live.session; }
  if (Live.status) return false;
  const doc = getActiveDoc();
  await Drafts.save({ docId: doc.id, name: 'Before writing together', auto: false, html: getEditorHtmlForStorage(), pages: layout ? layout.pages.length : 0, words: layout ? getReport().words : 0 }).catch(() => {});
  setLiveInfo(doc.id, Object.assign({ id: WTSync.newId() + WTSync.newId(), key: WTSync.newId() + WTSync.newId() + WTSync.newId(), seed: true }, patch));
  await attachLive();
  return !!Live.session;
}
async function shareByLink() {
  if (!(await askName())) return;
  const had = !!transport('link');
  say('Making your invite link…');
  if (!(await shareScript({ link: true }))) { sayNoLink(); return; }
  if (!had && !transport('link') && CAN_LINK) startLink();
  startBox();
  openLive();
  copyInvite(true);
}
function sayNoLink() {
  if (Live.status === 'elsewhere') say('This script is open in another tab. Invite people from there.', 'error');
  else say(Live.status === 'broken' ? 'No invite link yet: part of Courius did not load. Check your connection and try again.' : 'The invite link is not ready yet. Try again in a moment.', 'error');
}
// Only to show it: a shared script with a view-only link.
async function shareToRead() {
  say('Making your view-only link…');
  if (!(await shareScript({ link: true, toRead: true }))) { sayNoLink(); return; }
  if (!transport('link') && CAN_LINK) startLink();
  startBox();
  useView(true);
  openLive();
}
async function shareByFolder() {
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'courius-together', mode: 'readwrite' }); } catch (_) { return; }
  if (!(await askName())) return;
  const title = ((getActiveDoc() || {}).name || 'Script').replace(/[\\/:*?"<>|.]+/g, ' ').trim().slice(0, 60) || 'Script';
  try {
    const shared = await findShared(dir);
    const here = Live.info && shared.find((s) => s.id === Live.info.id);
    const home = here ? here.dir : await dir.getDirectoryHandle(title + ' (writing together)', { create: true });
    await useFolder(home);
  } catch (err) { say('Courius could not write to that folder.', 'error'); return; }
  openLive();
}
const folderFile = () => (me().name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Writer') + ' ' + me().id.slice(0, 4) + '.courius';
async function useFolder(dir) {
  // Live too whenever you happen to be online together.
  if (!(await shareScript({ folder: true, link: true, file: folderFile() }))) return;
  await LiveStore.put('folders', { docId: Live.docId, dir: dir });
  stopTransport('folder');
  startFolder(dir);
  if (!transport('link') && CAN_LINK) startLink();
  startBox();
}

// Joining makes a new script here and fills it with the shared one.
async function joinShared(info, dir) {
  const have = getDocs().find((d) => d.live && d.live.id === info.id);
  if (have) {
    if (have.id !== getActiveDocId()) switchDoc(have.id);
    setWorkspace('write');
    if (dir) { await attachLive(); await LiveStore.put('folders', { docId: have.id, dir: dir }); setLiveInfo(have.id, { folder: true, file: folderFile() }); if (Live.session) { stopTransport('folder'); startFolder(dir); } }
    say('You are already part of this script.');
    return;
  }
  const here = getActiveDoc();
  const untouched = here && here.auto && !here.live && !getFlatBlocks().some((b) => getPureText(b).trim()) && !EDITOR.querySelector('.title-page-container');
  const docId = addDoc(info.name || 'Shared script', '', {}, false);
  if (!docId) return;
  if (untouched) { saveDocs(getDocs().filter((d) => d.id !== here.id)); removeDocContent(here.id); }
  if (dir) await LiveStore.put('folders', { docId: docId, dir: dir });
  setLiveInfo(docId, { id: info.id, key: info.key, waiting: true, link: !!info.key, folder: !!dir, file: dir ? folderFile() : '' });
  await attachLive();
}
async function joinByFolder() {
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'courius-together', mode: 'readwrite' }); } catch (_) { return; }
  const list = await findShared(dir).catch(() => []);
  if (!list.length) { say('No shared script in that folder yet. If your co-writer just shared it, give the sync app a minute.', 'error'); return; }
  if (!(await askName())) return;
  if (list.length === 1) { joinShared(list[0], list[0].dir); return; }
  openSheet('Which script?', '<ul class="rows">' + list.map((s, i) => '<li><button type="button" class="row-main" data-pick="' + i + '"><strong>' + escapeHtml(s.name) + '</strong><span>' + escapeHtml(s.people.join(', ')) + ' · ' + escapeHtml(ago(s.at)) + '</span></button></li>').join('') + '</ul>');
  SHEET.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { SHEET.close(); const s = list[Number(b.dataset.pick)]; joinShared(s, s.dir); }));
}
const INVITE = /#live\/([\w-]{6,40})\/([\w-]{16,64})/;
function routeLive() {
  const m = location.hash.match(INVITE);
  if (!m) return false;
  // The key should not stay in the address bar or the history.
  history.replaceState(null, '', location.pathname + location.search);
  setWorkspace('write');
  answerInvite({ id: m[1], key: m[2] });
  return true;
}
async function answerInvite(info) {
  if (getDocs().some((d) => d.live && d.live.id === info.id)) { joinShared(info); return; }
  const name = await ask({ title: 'Write together', text: 'Someone shared a script with you. Courius will connect your browser to theirs. Nothing you already have here is shared. What should they call you?', value: prefs.coName || '', ok: 'Join' });
  if (!name || !String(name).trim()) return;
  setPref('coName', String(name).trim().slice(0, 40));
  joinShared(info);
}

async function stopLive() {
  if (!Live.info) return;
  const waiting = Live.waiting;
  if (!waiting && !(await ask({ title: 'Stop writing together?', text: 'You keep the script as it is now, and so does everyone else. Changes stop going back and forth. You can review each other’s versions later.' + (!Live.info.view ? '' : Live.info.viewAlone ? ' The view-only link stops working.' : ' The view-only link stays on for your co-writers. To end it, turn it off first.'), ok: 'Stop' }))) return;
  const docId = Live.docId || getActiveDocId();
  if (!waiting) saveNow('live');
  leaveView(Live.info);
  if (Live.view) { Live.view.stop(); Live.view = null; }
  Live.links.forEach((t) => t.stop());
  Live.links = [];
  setLiveInfo(docId, null);
  detachLive();
  clearTimeout(Live.commitTimer);
  forgetLive(docId);
  resetHistory();
  if (waiting) {
    // Nothing ever arrived, so there is no script to keep.
    const rest = getDocs().filter((d) => d.id !== docId);
    if (rest.length) { switchDoc(rest[0].id, true); saveDocs(getDocs().filter((d) => d.id !== docId)); removeDocContent(docId); }
  }
}

// ===== What you see =====

function writers() {
  const all = new Map();
  // News by the direct link is always fresher than the same news by the
  // mailbox, even if that arrives later; unless the link has gone quiet.
  const age = (p, kind) => (p.here ? (p.at || 0) + (kind === 'link' ? 15000 : 0) : 0);
  const ages = new Map();
  Live.links.forEach((t) => t.people.forEach((p, peer) => {
    const old = all.get(p.id);
    const fresh = age(p, t.kind);
    if (old && !(fresh > ages.get(p.id))) return;
    ages.set(p.id, fresh);
    all.set(p.id, Object.assign({ peer: peer }, p, { at: Math.max(p.at || 0, (old && old.at) || 0) }));
  }));
  // Everyone works the colors out from the same list, so they match.
  const ids = Array.from(all.keys()).concat(me().id).sort();
  const taken = new Map();
  ids.forEach((id) => {
    let c = Array.from(id).reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % WRITER_COLORS.length;
    for (let i = 0; i < WRITER_COLORS.length && taken.has(c) && taken.size < WRITER_COLORS.length; i += 1) c = (c + 1) % WRITER_COLORS.length;
    taken.set(c, id);
    if (all.has(id)) all.get(id).color = WRITER_COLORS[c];
  });
  all.delete(me().id);
  return Array.from(all.values()).sort((a, b) => Number(b.here) - Number(a.here) || b.at - a.at);
}
function liveStatus() {
  if (Live.status === 'loading') return 'Opening the shared script…';
  if (Live.status === 'elsewhere') return 'Open in another tab. You can write in one tab at a time.';
  if (Live.status === 'broken') return 'The co-writing code did not load. Check your connection and reload.';
  const link = transport('link');
  const folder = transport('folder');
  const box = transport('box');
  const here = writers().some((p) => p.here);
  const out = [];
  if (box && !Live.waiting && box.state === 'ok') {
    out.push(here ? 'Live. Changes arrive as they are typed.' : box.pending() ? 'Sending your latest changes…' : 'Everything you wrote is in the mailbox. Your co-writers get it when they open the script.');
  } else if (box && !Live.waiting && box.state === 'full') {
    out.push('The mailbox has no room for this script. Changes still go to co-writers who have it open at the same time.');
  } else if (link) {
    const waiting = 'It arrives when someone who has it opens it. If they have it open now, check that you have the whole invite link.';
    out.push({
      connecting: 'Connecting…', alone: Live.waiting ? waiting : 'Connected. Nobody else is here right now; changes are kept and sent when they are.',
      together: Live.waiting ? 'Others are here, but nobody has the script open yet.' : 'Live. Changes arrive as they are typed.', unreached: 'Cannot reach any of the servers that introduce your browsers. Your network may block them. Still trying.', offline: 'You are offline. Keep writing; changes are sent when you are back.',
      blocked: link.trouble === 'key' ? Live.waiting ? 'This invite link does not fit the script. Part of it may be missing. Ask for the link again.' : 'Someone tried to join with a link that does not match. Send the invite again.' : 'Found someone, but the two networks will not connect directly. Try another network or a phone hotspot, or use a shared folder.'
    }[box && box.state === 'ok' && link.trouble !== 'key' ? 'alone' : link.state]);
    if (box && box.state === 'unreached') out.push('The mailbox cannot be reached right now, so changes only go to people who are here at the same time. Still trying.');
  } else if (box) out.push({ connecting: 'Connecting…', ok: 'It arrives when someone who has it opens it.', offline: 'You are offline. Keep writing; changes are sent when you are back.', unreached: 'The mailbox cannot be reached right now. Keep writing; changes are sent when it can.', full: '' }[box.state]);
  if (folder) {
    out.push({
      connecting: 'Reading the folder…', ok: 'Saving to ' + folder.name + '. Others get it when your sync app copies it.',
      ask: 'Your browser needs your permission again to use the folder.', missing: 'The folder ' + folder.name + ' was moved or deleted.'
    }[folder.state]);
  } else if (Live.info && Live.info.folder) out.push('Choose the shared folder again to reconnect it.');
  return out.join(' ');
}
function lastEdits() {
  const out = new Map();
  Live.session.places().forEach((_, id) => { const by = Live.session.signed(id); if (by && by.at > (out.get(by.id) || 0)) out.set(by.id, by.at); });
  return out;
}
const initial = (name) => (Array.from(String(name).trim())[0] || '?').toUpperCase();
function drawLive() {
  const on = !!Live.info;
  const people = on ? writers() : [];
  const folder = transport('folder');
  const link = transport('link');
  const box = transport('box');
  const bad = Live.status === 'broken' || Live.status === 'elsewhere' || (folder && /ask|missing/.test(folder.state)) || (link && /blocked|unreached/.test(link.state) && !folder && !(box && box.state === 'ok')) || (box && box.state === 'full');
  const here = people.filter((p) => p.here);
  document.body.toggleAttribute('data-live', on);
  document.body.toggleAttribute('data-live-wait', Live.waiting);
  const closed = Live.waiting || Live.status === 'elsewhere';
  document.querySelectorAll('#toolbar > *, #board, #inspector').forEach((n) => { if (n.id !== 'nav-toggle') n.inert = closed; });
  LIVE_BTN.dataset.state = !on ? 'off' : bad ? 'trouble' : here.length ? 'together' : 'alone';
  const label = !on ? 'Write together' : bad ? 'Writing together: needs attention' : here.length ? 'Writing together with ' + here.map((p) => p.name).join(', ') : 'Writing together, nobody else is here';
  LIVE_BTN.innerHTML = icon('users') + here.slice(0, 3).map((p) => '<span class="face" style="background:' + p.color + '">' + escapeHtml(initial(p.name)) + '</span>').join('') + (here.length > 3 ? '<span class="more">+' + (here.length - 3) + '</span>' : '') + (on && !here.length ? '<i class="light"></i>' : '');
  LIVE_BTN.setAttribute('aria-label', label);
  LIVE_BTN.title = label;
  const wait = $('live-wait');
  wait.hidden = !Live.waiting && Live.status !== 'elsewhere' && !(folder && folder.state === 'ask');
  if (!wait.hidden) {
    const text = Live.waiting && Live.status !== 'elsewhere' ? 'Waiting for the script. ' + liveStatus() : Live.status === 'elsewhere' ? 'You are writing this shared script in another tab. This one follows along.' : 'Reconnect ' + folder.name + ' to keep sharing changes with your co-writers.';
    if (wait.firstElementChild.textContent !== text) wait.firstElementChild.textContent = text;
    wait.querySelector('[data-act="live-cancel"]').hidden = !Live.waiting || Live.status === 'elsewhere';
    wait.querySelector('[data-act="live-here"]').hidden = Live.status !== 'elsewhere' || !tabs;
    wait.querySelector('[data-act="live"]').hidden = Live.status === 'elsewhere' && !!tabs;
    wait.querySelector('[data-act="live"]').textContent = folder && folder.state === 'ask' ? 'Reconnect' : 'Details';
  }
  if (SHEET.open && SHEET.querySelector('#live-panel')) fillLive();
}
function liveChanged(what) {
  if (what === 'people') {
    const now = writers().filter((p) => p.here);
    const was = Live.others;
    now.filter((p) => !was.some((w) => w.id === p.id)).forEach((p) => { say(p.name + ' is here', 'success'); });
    was.filter((w) => !now.some((p) => p.id === w.id)).forEach((w) => announce(w.name + ' left'));
    Live.others = now;
  }
  syncView();
  drawLive();
  drawCarets();
}

// --- Other people's carets
let caretFrame = 0;
function drawCarets() {
  if (caretFrame) return;
  caretFrame = requestAnimationFrame(() => {
    caretFrame = 0;
    const people = Live.session && !Live.waiting && document.body.dataset.workspace === 'write' ? writers().filter((p) => p.here && p.caret) : [];
    const keep = new Set(people.map((p) => p.id));
    Array.from(LIVE_LAYER.children).forEach((n) => { if (!keep.has(n.dataset.who)) n.remove(); });
    if (!people.length) return;
    const m = MAIN.getBoundingClientRect();
    const dx = MAIN.scrollLeft - m.left;
    const dy = MAIN.scrollTop - m.top;
    people.forEach((p) => {
      let box = Array.from(LIVE_LAYER.children).find((n) => n.dataset.who === p.id);
      // Where they are runs ahead of what they typed there. So the last few
      // places are kept, and the newest one that is here already is shown.
      const trail = (box && box.trail) || [];
      const last = JSON.stringify(p.caret);
      if (trail[trail.length - 1] !== last) trail.push(last);
      let at = null;
      let i = trail.length;
      while (!at && i > 0) { i -= 1; at = Live.session.resolve(JSON.parse(trail[i])); }
      const news = !!at && (!box || box.caret !== trail[i]);
      const node = at && lineNodes.get(at.id);
      if (!node || !node.isConnected) { if (box) box.remove(); return; }
      if (!box) {
        box = document.createElement('div');
        box.dataset.who = p.id;
        box.innerHTML = '<b><span></span></b><div></div>';
        LIVE_LAYER.appendChild(box);
      }
      box.caret = trail[i];
      box.trail = trail.slice(Math.max(i, trail.length - 40));
      box.style.setProperty('--who', p.color);
      const spot = locate(node, at.offset);
      const range = document.createRange();
      range.setStart(spot.node, spot.offset);
      let r = Array.from(range.getClientRects()).pop();
      if (!r) { const b = node.getBoundingClientRect(); r = { left: b.left + parseFloat(getComputedStyle(node).paddingLeft || 0), top: b.top, height: 16 }; }
      const bar = box.firstChild;
      if (bar.firstChild.textContent !== p.name) bar.firstChild.textContent = p.name;
      const x = Math.round(r.left + dx);
      const y = Math.round(r.top + dy);
      // It slides along the words being typed. To any other place it goes at
      // once, and so it does when only the page around it moved.
      bar.toggleAttribute('data-slide', news && bar.y === y && Math.abs(bar.x - x) < 160);
      if (bar.x !== x || bar.y !== y) {
        bar.x = x;
        bar.y = y;
        bar.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        bar.style.setProperty('--h', Math.round(r.height || 16) + 'px');
      }
      // The name shows when they do something, not when this page does.
      if (news) {
        bar.setAttribute('data-new', '');
        clearTimeout(bar.timer);
        bar.timer = setTimeout(() => bar.removeAttribute('data-new'), 2500);
      }
      const other = Live.session.resolve(p.other);
      const from = other && lineNodes.get(other.id);
      const marks = [];
      if (from && from.isConnected) {
        const a = locate(from, other.offset);
        const pick = document.createRange();
        pick.setStart(a.node, a.offset);
        if (pick.comparePoint(spot.node, spot.offset) < 0) { pick.setStart(spot.node, spot.offset); pick.setEnd(a.node, a.offset); } else pick.setEnd(spot.node, spot.offset);
        Array.from(pick.getClientRects()).slice(0, 80).forEach((c) => { if (c.width > 1 && c.height < 40) marks.push('<i style="left:' + (c.left + dx) + 'px;top:' + (c.top + dy) + 'px;width:' + c.width + 'px;height:' + c.height + 'px"></i>'); });
      }
      const html = marks.join('');
      if (box.lastChild.innerHTML !== html) box.lastChild.innerHTML = html;
    });
  });
}
layoutListeners.push(drawCarets);
function goToWriter(id) {
  const p = writers().find((x) => x.id === id);
  const at = p && p.caret && Live.session.resolve(p.caret);
  const node = at && lineNodes.get(at.id);
  if (!node) return;
  SHEET.close();
  setWorkspace('write');
  goToBlock(node, at.offset);
}

editListeners.push((kind, label) => {
  Live.editLabel = label || '';
  pushPage({ fresh: kind !== 'type' && kind !== 'delete' });
  if (Live.session) Live.caretBefore = caretSpot();
});
let waveLine = null;
selectionListeners.push((block) => {
  if (!Live.session || Live.waiting) return;
  // A new line starts a new undo step, as it does when writing alone.
  if (block !== waveLine) { waveLine = block; Live.session.undoer.stopCapturing(); }
  Live.caretBefore = caretSpot();
  Live.links.forEach((t) => t.wave());
});

// ===== The panel =====

// Phones and tablets have a menu that sends a link by message, mail or an app.
const CAN_SEND = typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;
// By itself right after the link is made. Phones only allow copying on a tap,
// and the link took a moment, so there it may not work.
function copyInvite(byItself) { if (Live.info) copyLink(inviteLink(Live.info), 'live-link', 'Invite link copied. Send it to your co-writer.', byItself); }
function copyLink(link, fieldId, done, byItself) {
  if (!link) return;
  const copied = navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject(new Error('no clipboard'));
  copied.then(() => say(done, 'success'), () => {
    if (byItself && CAN_SEND) { say('Your invite link is ready to send.', 'success'); return; }
    const field = $(fieldId);
    if (field) { field.focus(); field.setSelectionRange(0, field.value.length); }
    say('Copy the link from the box and send it.');
  });
}
function sendLink(title, link, orElse) {
  if (link) navigator.share({ title: title, url: link }).catch((err) => { if (!err || err.name !== 'AbortError') orElse(); });
}
const sendInvite = () => { if (Live.info) sendLink('Write with me in Courius', inviteLink(Live.info), copyInvite); };
const viewLink = () => (Live.view && Live.view.link) || '';
const copyView = () => copyLink(viewLink(), 'view-link', 'View-only link copied.');

// A picture of a link, for a phone's camera. It is drawn here: the link holds
// the key to the script, so it must not go to a website that makes codes.
async function showQr(button, link, caption) {
  const open = button.getAttribute('aria-expanded') === 'true';
  const old = $('live-qr');
  if (old) old.remove();
  SHEET.querySelectorAll('.qr-btn').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  if (open || !link) return;
  try { await loadScript('vendor/qrcode/qrcode.min.js'); } catch (_) { say('The QR code did not load. Check your connection and try again.', 'error'); return; }
  if (!button.isConnected) return;
  const code = window.qrcode(0, 'M');
  code.addData(link, 'Byte');
  code.make();
  const n = code.getModuleCount();
  let path = '';
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (!code.isDark(y, x)) continue;
      let w = 1;
      while (x + w < n && code.isDark(y, x + w)) w += 1;
      path += 'M' + (x + 4) + ' ' + (y + 4) + 'h' + w + 'v1h-' + w + 'z';
      x += w;
    }
  }
  const figure = document.createElement('figure');
  figure.className = 'qr';
  figure.id = 'live-qr';
  figure.dataset.link = link;
  figure.innerHTML = '<svg viewBox="0 0 ' + (n + 8) + ' ' + (n + 8) + '" role="img" aria-label="QR code" shape-rendering="crispEdges"><path fill="#000" d="' + path + '"/></svg><figcaption>' + escapeHtml(caption) + '</figcaption>';
  button.closest('.join').after(figure);
  button.setAttribute('aria-expanded', 'true');
  figure.scrollIntoView({ block: 'nearest' });
}
const qrButton = (act, label) => '<button type="button" class="icon-btn qr-btn" data-live="' + act + '" aria-expanded="false" aria-label="' + label + '" title="' + label + '">' + icon('qr') + '</button>';
const CHECK_BTN = '<button type="button" class="btn" data-live="check">' + icon('check') + 'Check the connection</button>';
const liveFacts = () => '<details class="facts"><summary>How it works, and who can see what</summary>' +
  '<p>Everyone has the whole script in their own browser. Changes merge word by word, so two people can work on the same line, and nothing is lost if one of you was offline. If someone deletes a line you are writing in, the line stays.</p>' +
  '<p><strong>Invite link:</strong> the script goes straight from browser to browser, encrypted. Public relay servers only introduce the browsers, and your co-writers’ computers can see your IP address, as with a video call. ' + (boxUrl() ? '' : 'Some office and school networks block direct connections. ') + 'Anyone with the link can read and change the script, so send it privately.</p>' +
  (boxUrl() ? '<p><strong>Mailbox:</strong> your browser scrambles each change and leaves it in a mailbox on the internet, so co-writers get it even when you are away, and on networks that block direct connections. The key is only in the invite link: whoever runs the mailbox can see that something was sent, when, how much and from which address, but not the script or your names. A mailbox nobody opens for 90 days is emptied. Your own copy always stays here.</p>' : '') +
  (boxUrl() ? '<p><strong>View-only link:</strong> readers see the lines, scene numbers and title page as you write. They do not get your notes, your names or anything you deleted. The mailbox refuses whatever they send, and their link cannot be turned into an invite. Turning it off removes the script from it at once.</p>' : '') +
  '<p><strong>Shared folder:</strong> each writer saves one small file there. Whoever can open the folder can read the script. Courius never signs in to your Google Drive or Dropbox; it only uses the folder on this computer.</p></details>';

function openLive() {
  openSheet(Live.info ? 'Writing together' : 'Write together', '<div id="live-panel"></div>', {});
  SHEET.querySelector('#live-panel').dataset.kind = '';
  fillLive();
}
function fillLive() {
  const root = SHEET.querySelector('#live-panel');
  const kind = Live.info ? 'on' : 'off';
  if (root.dataset.kind !== kind) {
    root.dataset.kind = kind;
    root.innerHTML = kind === 'off'
      ? '<p>Two or more people, one script. Free, with no accounts. Everyone keeps their own copy.</p>' +
        '<div class="ways"><button type="button" class="start" data-live="link"' + (CAN_LINK || boxUrl() ? '' : ' disabled') + '>' + icon('link') + '<strong>Invite with a link</strong><span>' + (boxUrl() ? 'See each other type, or write at different times.' : CAN_LINK ? 'See each other type. You need to have the script open at the same time.' : 'This browser cannot connect directly to others.') + '</span></button>' +
        '<button type="button" class="start" data-live="folder"' + (CAN_FOLDER ? '' : ' disabled') + '>' + icon('folder') + '<strong>Use a shared folder</strong><span>' + (CAN_FOLDER ? 'Google Drive, Dropbox, iCloud or OneDrive on this computer. Works even when you are never online together.' : 'Needs Chrome or Edge on a computer.') + '</span></button>' +
        (boxUrl() ? '<button type="button" class="start" data-live="read">' + icon('eye') + '<strong>Let someone read along</strong><span>They see the script as you write it, but cannot change it.</span></button>' : '') + '</div>' +
        '<h3>Join someone</h3><form class="join" id="live-join"><input class="field" id="live-paste" placeholder="Paste the invite link" aria-label="Invite link" autocomplete="off"><button type="submit" class="btn">Join</button></form>' +
        (CAN_FOLDER ? '<button type="button" class="btn" data-live="join-folder">' + icon('folder') + 'Join from a shared folder</button>' : '') + CHECK_BTN + liveFacts()
      : '<p id="live-state" role="status"></p><ul class="rows" id="live-people"></ul>' +
        '<div id="live-invite"><h3>Invite to write</h3><p class="muted" id="live-warn" hidden>Whoever opens this link can change the script.</p>' + (CAN_SEND ? '<button type="button" class="btn primary send" data-live="send">' + icon('share') + 'Send invite link</button>' : '') + '<div class="join"><input class="field" id="live-link" readonly aria-label="Invite link"><button type="button" class="btn' + (CAN_SEND ? '' : ' primary') + '" data-live="copy">' + icon('copy') + 'Copy link</button>' + qrButton('qr', 'Show a QR code of the invite link') + '</div></div>' +
        (boxUrl() ? '<label class="check" id="live-box"><input type="checkbox"> Keep changes in the mailbox, scrambled, for people who are not here</label><div id="live-view"></div>' : '') +
        '<div class="stack" id="live-more"></div>' + CHECK_BTN + liveFacts() + '<div class="stack"><button type="button" class="btn danger" data-live="stop">Stop writing together</button></div>';
    const join = root.querySelector('#live-join');
    if (join) join.addEventListener('submit', (e) => {
      e.preventDefault();
      const pasted = $('live-paste').value.trim();
      // A link to read goes to the reading page.
      if (/\/View\.html#/.test(pasted) && WTView.LINK.test(pasted)) { SHEET.close(); location.href = 'View.html' + pasted.slice(pasted.indexOf('#')); return; }
      const m = pasted.match(INVITE);
      if (!m) { say('That is not a Courius invite link. It ends in #live/ and a long code.', 'error'); return; }
      SHEET.close();
      answerInvite({ id: m[1], key: m[2] });
    });
    const box = root.querySelector('#live-box input');
    if (box) box.addEventListener('change', () => { useBox(box.checked); liveChanged(); });
  }
  if (kind === 'off') return;
  const boxed = $('live-box');
  if (boxed) { boxed.hidden = !Live.info.link || Live.waiting; boxed.firstElementChild.checked = Live.info.box !== false; }
  $('live-state').textContent = liveStatus();
  fillView();
  const mine = '<li><span class="face" style="background:var(--muted)">' + escapeHtml(initial(me().name)) + '</span><div class="row-main"><strong>' + escapeHtml(me().name) + '</strong><span>You</span></div><button type="button" class="btn small" data-live="rename">Change name</button></li>';
  const list = writers().map((p) => '<li><span class="face" style="background:' + p.color + '">' + escapeHtml(initial(p.name)) + '</span><div class="row-main"><strong>' + escapeHtml(p.name) + '</strong><span>' + (p.here ? 'Here now' : 'Last change ' + escapeHtml(ago(p.at))) + '</span></div>' + (p.here && p.caret ? '<button type="button" class="btn small" data-live-go="' + escapeHtml(p.id) + '">Go to them</button>' : '') + '</li>').join('');
  // Co-writers who are away, from the changes they left behind.
  const near = new Set(writers().map((p) => p.id).concat(me().id));
  const away = Live.session && !Live.waiting ? Array.from(Live.session.people()).filter(([id]) => !near.has(id)) : [];
  const last = away.length ? lastEdits() : null;
  const rest = away.sort((a, b) => (last.get(b[0]) || 0) - (last.get(a[0]) || 0)).slice(0, 20).map(([id, name]) => '<li><span class="face" style="background:var(--muted)">' + escapeHtml(initial(name)) + '</span><div class="row-main"><strong>' + escapeHtml(name) + '</strong><span>' + (last.get(id) ? 'Last change ' + escapeHtml(ago(last.get(id))) : 'Not here now') + '</span></div></li>').join('');
  const people = $('live-people');
  if (people.dataset.html !== mine + list + rest) keepFocus(people, () => { people.innerHTML = mine + list + rest; people.dataset.html = mine + list + rest; });
  $('live-invite').hidden = !Live.info.link || Live.waiting;
  $('live-link').value = inviteLink(Live.info);
  const folder = transport('folder');
  const more = (Live.waiting ? [] : [['changes', 'history', 'See who changed what']]).concat(!Live.info.link ? [['link', 'link', 'Also invite with a link']] : []).concat(
    !CAN_FOLDER || Live.waiting ? [] : folder && folder.state === 'ask' ? [['folder-ask', 'folder', 'Reconnect ' + folder.name]] : [['folder', 'folder', folder && folder.state !== 'missing' ? 'Use a different folder' : Live.info.folder ? 'Choose the shared folder again' : mayBox(Live.info) ? 'Also use a shared folder' : 'Also use a shared folder, for when you are not online together']]);
  const html = more.map(([act, ic, label]) => '<button type="button" class="btn' + (act === 'folder-ask' ? ' primary' : '') + '" data-live="' + act + '">' + icon(ic) + escapeHtml(label) + '</button>').join('');
  if ($('live-more').dataset.html !== html) { $('live-more').innerHTML = html; $('live-more').dataset.html = html; }
}
function fillView() {
  const at = $('live-view');
  if (!at) return;
  const boxed = Live.info.box !== false;
  const on = !!(Live.session && Live.session.view());
  at.hidden = !Live.info.link || Live.waiting || !Live.session;
  const kind = on ? 'on' : boxed ? 'off' : 'no';
  if (at.dataset.kind !== kind) {
    at.dataset.kind = kind;
    at.innerHTML = '<h3>' + (on ? 'View-only link' : 'Let someone read along') + '</h3>' + (on
      ? (CAN_SEND ? '<button type="button" class="btn send" data-live="view-send">' + icon('share') + 'Send view-only link</button>' : '') +
        '<div class="join"><input class="field" id="view-link" readonly aria-label="View-only link"><button type="button" class="btn" data-live="view-copy">' + icon('copy') + 'Copy link</button>' + qrButton('view-qr', 'Show a QR code of the view-only link') + '</div>' +
        '<p class="muted" id="view-state" role="status"></p><button type="button" class="btn" data-live="view-off">Turn off the view-only link</button>'
      : '<p class="muted">A second link that shows the script as you write it. Readers cannot change it, and do not see your notes.' + (boxed ? '' : ' It needs the mailbox above.') + '</p>' +
        '<button type="button" class="btn" data-live="view-on"' + (boxed ? '' : ' disabled') + '>' + icon('eye') + 'Make a view-only link</button>');
  }
  // Shared only to show it: the link that lets people change the script must
  // not be the one that catches the eye.
  const first = on && !!Live.info.toRead && !!Live.info.viewAlone;
  const invite = $('live-invite');
  if (first !== (at.nextElementSibling === invite)) { if (first) invite.before(at); else $('live-box').after(at); }
  const main = (root, act) => root.querySelector('[data-live="' + act + (CAN_SEND ? 'send' : 'copy') + '"]');
  main(invite, '').classList.toggle('primary', !first);
  if (on) main(at, 'view-').classList.toggle('primary', first);
  $('live-warn').hidden = !on;
  if (!on) return;
  const v = Live.view;
  $('view-link').value = viewLink();
  const state = !v || v.state === 'connecting' ? 'Connecting…' : v.state !== 'ok' ? 'The mailbox cannot be reached right now. Readers see the script as it was.' : v.readers === 1 ? 'One person is reading.' : v.readers ? v.readers + ' people are reading.' : 'Nobody is reading right now.';
  if ($('view-state').textContent !== state) $('view-state').textContent = state;
}
SHEET.addEventListener('click', async (e) => {
  const go = e.target.closest('[data-live-go]');
  if (go) { goToWriter(go.dataset.liveGo); return; }
  const b = e.target.closest('[data-live]');
  if (!b) return;
  const act = b.dataset.live;
  if (act === 'link') { SHEET.close(); shareByLink(); }
  if (act === 'folder') { SHEET.close(); shareByFolder(); }
  if (act === 'join-folder') { SHEET.close(); joinByFolder(); }
  if (act === 'copy') copyInvite();
  if (act === 'send') sendInvite();
  if (act === 'qr') showQr(b, inviteLink(Live.info), 'Point a phone’s camera here to join. Whoever scans it can read and change the script.');
  if (act === 'read') { SHEET.close(); shareToRead(); }
  if (act === 'view-on') { useView(true); fillLive(); }
  if (act === 'view-off') { useView(false); fillLive(); say('The view-only link is off', 'success'); }
  if (act === 'view-copy') copyView();
  if (act === 'view-send') sendLink('Read along in Courius', viewLink(), copyView);
  if (act === 'view-qr') showQr(b, viewLink(), 'Point a phone’s camera here to read along. Readers cannot change the script.');
  if (act === 'changes') WTChanges.show();
  if (act === 'check') WTCheck.show();
  if (act === 'stop') { SHEET.close(); stopLive(); }
  if (act === 'folder-ask') { const f = transport('folder'); if (f && await f.ask().catch(() => false)) say('Reconnected', 'success'); }
  if (act === 'rename') {
    const name = await ask({ title: 'Your name', value: prefs.coName, ok: 'Save' });
    if (name && String(name).trim()) { setPref('coName', String(name).trim().slice(0, 40)); signIn(); Live.links.forEach((t) => t.wave()); }
    openLive();
  }
});
LIVE_BTN.addEventListener('click', openLive);
ACTIONS.live = async () => {
  const f = transport('folder');
  if (f && f.state === 'ask' && await f.ask().catch(() => false)) { say('Reconnected', 'success'); return; }
  openLive();
};
ACTIONS['live-cancel'] = stopLive;
ACTIONS.changes = () => WTChanges.show();
ACTIONS['away-ok'] = () => WTChanges.seen();
ACTIONS['live-here'] = () => { if (tabs && Live.info) tabs.postMessage({ give: Live.info.id }); };
window.addEventListener('pagehide', () => { if (Live.session && !Live.waiting) Live.links.forEach((t) => { if (t.kind === 'folder' && t.now) t.now(); }); });
drawLive();
