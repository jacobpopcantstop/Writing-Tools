'use strict';

// The Courius shell: modes, workspaces, menus, scripts, navigator, import and
// export, and the other Writing Tools running inside the app.

const $ = (id) => document.getElementById(id);
const icon = (name) => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const modKey = isMac ? '⌘' : 'Ctrl+';
const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
const isPro = () => prefs.mode === 'pro';

// ===== Dialogs and menus =====

const SHEET = $('sheet');
let sheetDone = null;
// Answers whoever opened the box that is on its way out.
function settleSheet() {
  const done = sheetDone;
  const answer = SHEET.returnValue || '';
  sheetDone = null;
  SHEET.returnValue = '';
  if (done) done(answer);
}
function openSheet(title, html, opts) {
  const o = opts || {};
  closeMenu();
  if (SHEET.open) SHEET.close();
  settleSheet();
  SHEET.className = o.wide ? 'wide' : '';
  SHEET.setAttribute('aria-labelledby', 'sheet-title');
  SHEET.innerHTML = '<div class="sheet-top"><h2 id="sheet-title">' + escapeHtml(title) + '</h2><button type="button" class="icon-btn" data-close aria-label="Close">' + icon('x') + '</button></div>' +
    '<div class="sheet-body">' + html + '</div>' + (o.foot ? '<div class="sheet-foot">' + o.foot + '</div>' : '');
  SHEET.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => SHEET.close()));
  SHEET.tabIndex = -1;
  SHEET.showModal();
  SHEET.focus();
  return new Promise((resolve) => { sheetDone = resolve; });
}
// Browsers send "close" a moment later. If another box is open by then, it is
// not the one that closed, and must not be answered.
SHEET.addEventListener('close', () => { if (!SHEET.open) settleSheet(); });
SHEET.addEventListener('mousedown', (e) => { if (e.target === SHEET) SHEET.close(); });

// Asks a yes/no question, or for text when `value` is given.
function ask(o) {
  const hasInput = o.value != null;
  const done = openSheet(o.title, '<form method="dialog" id="ask-form">' + (o.text ? '<p>' + escapeHtml(o.text) + '</p>' : '') +
    (hasInput ? '<input class="field" id="ask-value" value="' + escapeHtml(o.value) + '" aria-label="' + escapeHtml(o.title) + '" autocomplete="off">' : '') +
    (o.check ? '<label class="check"><input type="checkbox" id="ask-check" checked> ' + escapeHtml(o.check) + '</label>' : '') + '</form>', {
    foot: '<button type="button" class="btn" data-close2>Cancel</button><button type="submit" form="ask-form" value="ok" class="btn ' + (o.danger ? 'danger' : 'primary') + '">' + escapeHtml(o.ok || 'OK') + '</button>'
  });
  SHEET.querySelector('[data-close2]').addEventListener('click', () => SHEET.close());
  const input = $('ask-value');
  const check = $('ask-check');
  if (input) { input.focus(); input.select(); } else SHEET.querySelector('.sheet-foot [type="submit"]').focus();
  return done.then((v) => {
    if (v !== 'ok') return null;
    const text = input ? input.value.trim() : true;
    return check ? { value: text, checked: check.checked } : text;
  });
}

const MENU = $('menu');
let menuAnchor = null;
function closeMenu() {
  if (MENU.hidden) return;
  MENU.hidden = true;
  if (menuAnchor) menuAnchor.setAttribute('aria-expanded', 'false');
  menuAnchor = null;
}
function openMenu(anchor, items) {
  if (menuAnchor === anchor) { closeMenu(); return; }
  closeMenu();
  menuAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  MENU.innerHTML = '';
  items.filter(Boolean).forEach((it) => {
    if (it === '-') { MENU.appendChild(document.createElement('hr')); return; }
    if (it.heading) { MENU.appendChild(Object.assign(document.createElement('h3'), { textContent: it.heading })); return; }
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', it.checked == null ? 'menuitem' : 'menuitemcheckbox');
    if (it.checked != null) b.setAttribute('aria-checked', String(!!it.checked));
    if (it.danger) b.className = 'danger';
    b.innerHTML = (it.checked != null ? '<span class="tick">' + (it.checked ? icon('check') : '') + '</span>' : it.icon ? icon(it.icon) : '') +
      '<span>' + escapeHtml(it.label) + '</span>' + (it.hint ? '<kbd>' + escapeHtml(it.hint) + '</kbd>' : '');
    b.addEventListener('click', () => { closeMenu(); it.run(); });
    MENU.appendChild(b);
  });
  MENU.hidden = false;
  const r = anchor.getBoundingClientRect();
  MENU.style.top = Math.min(r.bottom + 6, window.innerHeight - MENU.offsetHeight - 8) + 'px';
  MENU.style.left = Math.max(8, Math.min(r.right - MENU.offsetWidth, window.innerWidth - MENU.offsetWidth - 8)) + 'px';
  if (r.left < window.innerWidth / 2) MENU.style.left = Math.max(8, r.left) + 'px';
  const first = MENU.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}
document.addEventListener('mousedown', (e) => {
  if (!MENU.hidden && !MENU.contains(e.target) && !(menuAnchor && menuAnchor.contains(e.target))) closeMenu();
});
MENU.addEventListener('keydown', (e) => {
  const items = Array.from(MENU.querySelectorAll('button'));
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const a = menuAnchor; closeMenu(); if (a) a.focus(); }
  if (e.key === 'Tab') { e.preventDefault(); const a = menuAnchor; closeMenu(); if (a) a.focus(); }
  if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1].focus(); }
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
});

// ===== Theme =====

const THEMES = ['dark', 'light', 'sepia', 'contrast'];
const THEME_LOOK = { dark: 'moon', light: 'sun', sepia: 'sepia', contrast: 'contrast' };
const isDarkTheme = (name) => name === 'dark' || name === 'contrast';
const THEME_KEY = 'courius_theme_v2';
function currentTheme() { return document.body.dataset.theme; }
function applyTheme(name) {
  const theme = THEMES.includes(name) ? name : 'dark';
  document.body.dataset.theme = theme;
  document.documentElement.setAttribute('data-wt-theme', isDarkTheme(theme) ? 'dark' : 'light');
  if (window.WTTheme) WTTheme.setColorSchemeMeta(isDarkTheme(theme) ? 'dark' : 'light');
  $('theme-btn').innerHTML = icon(THEME_LOOK[theme]);
  $('theme-btn').title = 'Theme: ' + (theme === 'contrast' ? 'high contrast' : theme) + ' (' + modKey + 'D)';
}
function toggleTheme() { setTheme(THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length]); }
function setTheme(next) {
  applyTheme(next);
  safeSet(THEME_KEY, next);
  // The other tools only know light and dark.
  safeSet('writingtools_theme', isDarkTheme(next) ? 'dark' : 'light');
}

// ===== Modes, workspaces, panels =====

function setMode(mode) {
  setPref('mode', mode === 'pro' ? 'pro' : 'simple');
  document.body.dataset.mode = prefs.mode;
  document.querySelectorAll('[data-mode-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modeSet === prefs.mode)));
  if (!isPro() && ['board', 'reports'].includes(document.body.dataset.workspace)) setWorkspace('write');
  applyPanels();
  if (layout) { scheduleLayout(); renderInspector(); }
}

function panelOpen(name) {
  if (isPhone()) return document.body.dataset['sheet'] === name;
  return prefs[name] == null ? isPro() : prefs[name];
}
function applyPanels() {
  document.body.toggleAttribute('data-nav', panelOpen('nav'));
  document.body.toggleAttribute('data-inspector', isPro() && panelOpen('inspector') && !document.body.hasAttribute('data-dock'));
  $('nav-toggle').setAttribute('aria-pressed', String(panelOpen('nav')));
  $('inspector-toggle').setAttribute('aria-pressed', String(document.body.hasAttribute('data-inspector')));
  $('dock-btn').setAttribute('aria-pressed', String(document.body.hasAttribute('data-dock')));
  if (panelOpen('nav')) renderNav();
  if (document.body.hasAttribute('data-inspector')) renderInspector();
  applyZoom();
}
function togglePanel(name, force) {
  const open = force == null ? !(name === 'inspector' ? document.body.hasAttribute('data-inspector') : panelOpen(name)) : force;
  if (isPhone()) {
    if (open) document.body.dataset.sheet = name; else delete document.body.dataset.sheet;
  } else setPref(name, open);
  if (name === 'inspector' && open) setDock(false);
  if (open && document.body.dataset.workspace !== 'write') setWorkspace('write');
  applyPanels();
}

const WORKSPACES = ['write', 'board', 'ideas', 'reports'];
// A hidden pane ignores scrollTop, so remember the request until it shows.
let topWhenShown = false;
function toTop() {
  MAIN.scrollTop = 0;
  topWhenShown = document.body.dataset.workspace !== 'write';
}

function setWorkspace(name, detail) {
  const ws = WORKSPACES.includes(name) ? name : 'write';
  if (!isPro() && (ws === 'board' || ws === 'reports')) setMode('pro');
  document.body.dataset.workspace = ws;
  delete document.body.dataset.sheet;
  if (ws !== 'write' && Read.on) stopRead();
  document.querySelectorAll('[data-ws]').forEach((b) => b.setAttribute('aria-current', b.dataset.ws === ws ? 'page' : 'false'));
  if (ws === 'ideas') openTool(detail || Tools.active || 'BeatHive');
  if (ws === 'board') renderBoard();
  if (ws === 'reports') renderReports();
  applyPanels();
  if (ws === 'write' && topWhenShown) toTop();
  if (ws === 'write') { scheduleLayout(); if (!isPhone()) EDITOR.focus({ preventScroll: true }); }
  const hash = ws === 'write' ? '' : '#' + ws + (ws === 'ideas' ? '/' + Tools.active.toLowerCase() : '');
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
}

function applyZoom() {
  const phone = isPhone();
  document.body.dataset.view = phone ? 'flow' : prefs.view;
  let z = 1;
  if (!phone) {
    if (prefs.zoom === 'fit') {
      const room = MAIN.clientWidth - 48;
      z = room > 0 ? Math.max(0.5, Math.min(1.1, room / 816)) : 1;
    } else z = Number(prefs.zoom) || 1;
  }
  DESK.style.zoom = z === 1 ? '' : String(Math.round(z * 1000) / 1000);
  $('zoom').value = String(prefs.zoom);
  scheduleNotes();
}
function setPageFont(name) {
  if (name !== prefs.pageFont) setPref('pageFont', name === 'legible' ? 'legible' : 'courier');
  document.body.dataset.font = prefs.pageFont;
}
function setFocusMode(on) {
  setPref('focus', on);
  document.body.toggleAttribute('data-focus', on);
  $('focus-btn').setAttribute('aria-pressed', String(on));
  applyZoom();
}
function setTypewriter(on) {
  setPref('typewriter', on);
  document.body.toggleAttribute('data-typewriter', on);
  ensureCaretVisible();
}
if (window.ResizeObserver) {
  let width = 0;
  new ResizeObserver(() => {
    if (Math.abs(MAIN.clientWidth - width) < 2) return;
    width = MAIN.clientWidth;
    const view = document.body.dataset.view;
    applyZoom();
    if (view !== document.body.dataset.view) scheduleLayout();
  }).observe(MAIN);
}

// ===== Scripts =====

function refreshDocName() {
  const doc = getActiveDoc();
  const name = (doc && doc.name) || 'Untitled Script';
  $('active-doc-name').textContent = name;
  document.title = name + ' · Courius';
}

const docListeners = [];
function loadEditor(html) {
  if (Read.on) stopRead();
  EDITOR.textContent = '';
  EDITOR.appendChild(parseScriptHtml(html));
  if (!getFlatBlocks().length) EDITOR.appendChild(makeLine('scene-heading'));
  lastFocusedBlock = null;
  activeLine = null;
  forgetSettings();
  flushMutations();
  seedTexts();
  resetHistory();
  updateEmptyHint();
  hideDropdown();
  if (layoutFrame) cancelAnimationFrame(layoutFrame);
  revealCaret = false;
  relayout();
  refreshDocName();
  STATUS.textContent = 'Saved';
  docListeners.forEach((fn) => fn());
}

function parkActive() {
  const html = getEditorHtmlForStorage();
  saveNow('doc-switch');
  return setDocContent(getActiveDocId(), html);
}

function switchDoc(id, quiet) {
  if (id === getActiveDocId()) return true;
  if (!getDocs().some((d) => d.id === id)) return false;
  if (!parkActive()) { say('Storage is full, so the open script could not be put away. Nothing was switched.', 'error'); return false; }
  autoDraft(true);
  setActiveDocId(id);
  claimActiveBuffer(getDocContent(id));
  removeDocContent(id);
  loadEditor(localStorage.getItem(STORAGE_KEY));
  toTop();
  if (document.body.dataset.workspace === 'board') renderBoard();
  if (document.body.dataset.workspace === 'reports') renderReports();
  if (!quiet && !isPhone()) goToBlock(getFlatBlocks().pop());
  return true;
}

// Adds a script and opens it. `html` empty = one blank scene heading.
function addDoc(name, html, pro, auto) {
  if (!parkActive()) { say('Storage is full, so a new script could not be added.', 'error'); return null; }
  autoDraft(true);
  const id = newDocId();
  const docs = getDocs();
  docs.unshift({ id: id, name: name || defaultDocName(), auto: auto !== false, updatedAt: Date.now(), pro: Object.assign({}, DEFAULT_DOC_SETTINGS, pro) });
  if (!saveDocs(docs)) return null;
  setActiveDocId(id);
  claimActiveBuffer(html || '');
  loadEditor(html || '');
  setWorkspace('write');
  toTop();
  if (!isPhone()) goToBlock(getFlatBlocks()[0], 0);
  return id;
}

// A short script that teaches the page by being one.
const EXAMPLE = `INT. WRITERS' ROOM - NIGHT

MAYA (30s, third coffee) stares at a blank page. JO (50s, unbothered) eats soup.

This is action. It says what we see and hear. The line above it, in capitals, is a scene heading: inside or outside, where, and when. [[This is a note. Notes stay with their line and never print.]]

MAYA
How do I get someone to talk?

JO
(mouth full)
Enter for a new line. Then Tab until the toolbar says Character.

MAYA
And after the name?

JO
Enter again. Now you're in dialogue.

Maya types INT. and Courius starts offering places she has already used. She presses Tab to take one.

MAYA
It finished my sentence.

JO
It does that. Keep typing if it's wrong.

> CUT TO:

EXT. PARKING LOT - DAWN

They walk to their cars. The sky is the color of soup.

MAYA
How do people read it?

JO
Export. PDF for anyone, FDX for people with Final Draft.

MAYA
And where is it now?

JO
On this computer, in this browser. Nobody else has it.

A long pause.

JO
So save a copy.

Jo drives off. Maya is still there, laptop open on the hood, saving.
`;
const FORMATS = {
  example: { label: 'Example', note: 'A short scene that shows how it works' },
  blank: { label: 'Blank script', note: 'Just a page' },
  sketch: { label: 'Sketch', note: '3 to 6 pages', target: 5, template: 'sketch' },
  half: { label: 'Half-hour pilot', note: 'About 30 pages, cold open to tag', target: 30, template: 'half', acts: ['COLD OPEN', 'ACT ONE', 'ACT TWO', 'ACT THREE', 'TAG'] },
  hour: { label: 'One-hour pilot', note: 'About 60 pages, five acts', target: 60, template: 'hour', acts: ['TEASER', 'ACT ONE', 'ACT TWO', 'ACT THREE', 'ACT FOUR', 'ACT FIVE'] },
  feature: { label: 'Feature', note: 'About 110 pages', target: 110, template: 'feature' }
};
function newScript(kind) {
  if (kind === 'example') { openExample(); return; }
  const f = FORMATS[kind] || FORMATS.blank;
  let html = '';
  if (kind && kind !== 'blank') {
    const box = document.createElement('div');
    if (kind !== 'sketch') box.appendChild(buildTitlePage());
    (f.acts || []).forEach((act) => {
      box.appendChild(buildBlock({ type: 'act', text: act }));
      box.appendChild(makeLine('scene-heading'));
    });
    if (!f.acts) box.appendChild(makeLine('scene-heading'));
    html = box.innerHTML;
  }
  if (addDoc(defaultDocName(), html, { target: f.target || 0, template: f.template || '' })) {
    const head = EDITOR.querySelector(':scope > .scene-heading');
    if (head && !isPhone()) goToBlock(head, 0);
  }
}

function openExample() {
  const doc = WTScreenplay.parseFountain(EXAMPLE);
  const here = getActiveDoc();
  const emptyPage = here && here.auto && !getFlatBlocks().some((b) => getPureText(b).trim());
  if (!addDoc('The Example Script', docToHtml(doc), { target: 0, template: '' }, false)) return;
  // An untouched first script would only be left behind.
  if (emptyPage) { const rest = getDocs().filter((d) => d.id !== here.id); if (rest.length) { saveDocs(rest); removeDocContent(here.id); } }
  setWorkspace('write');
  MAIN.scrollTop = 0;
}
function showWelcome() {
  $('welcome').hidden = getDocs().length > 1 || EDITOR.querySelector('.title-page-container') !== null || getFlatBlocks().some((b) => getPureText(b).trim());
}
layoutListeners.push(showWelcome);
EDITOR.addEventListener('input', () => { if (!$('welcome').hidden) showWelcome(); });

async function renameScript(id) {
  const doc = getDocs().find((d) => d.id === id);
  if (!doc) return;
  const name = await ask({ title: 'Rename script', value: doc.name || '', ok: 'Rename' });
  if (!name) return;
  const docs = getDocs();
  Object.assign(docs.find((d) => d.id === id), { name: String(name).slice(0, 80), auto: false });
  saveDocs(docs);
  refreshDocName();
  if (id === getActiveDocId()) scheduleSave();
}
function duplicateScript(id) {
  const docs = getDocs();
  const at = docs.findIndex((d) => d.id === id);
  if (at < 0) return;
  const html = id === getActiveDocId() ? getEditorHtmlForStorage() : getDocContent(id);
  const copy = Object.assign({}, docs[at], { id: newDocId(), copiedAt: 0, live: undefined, name: (docs[at].name || 'Untitled Script').slice(0, 70) + ' copy', auto: false, updatedAt: Date.now() });
  if (!setDocContent(copy.id, html)) { say('Storage is full, so the script could not be duplicated.', 'error'); return; }
  docs.splice(at + 1, 0, copy);
  saveDocs(docs);
}
async function deleteScript(id) {
  const docs = getDocs();
  const doc = docs.find((d) => d.id === id);
  if (!doc) return;
  const ok = await ask({ title: 'Delete “' + (doc.name || 'Untitled Script') + '”?', text: 'The script and its saved drafts are removed from this browser.', ok: 'Delete script', danger: true });
  if (!ok) return;
  if (doc.live) leaveView(doc.live);
  const html = id === getActiveDocId() ? getEditorHtmlForStorage() : getDocContent(id);
  saveRecoverySnapshot(html, 'deleted-script', { name: doc.name });
  const rest = docs.filter((d) => d.id !== id);
  if (id === getActiveDocId()) {
    clearTimeout(saveTimer);
    if (!rest.length) rest.push({ id: newDocId(), name: 'Untitled Script', auto: true, updatedAt: Date.now() });
    const next = rest.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    saveDocs(rest);
    setActiveDocId(next.id);
    claimActiveBuffer(getDocContent(next.id));
    removeDocContent(next.id);
    loadEditor(localStorage.getItem(STORAGE_KEY));
  } else {
    saveDocs(rest);
    removeDocContent(id);
  }
  Drafts.removeForDoc(id).catch(() => {});
  FileStore.remove(id).catch(() => {});
  forgetLive(id);
  say('Deleted. A copy is in Recovery if you change your mind.');
}

function ago(ts) {
  const t = typeof ts === 'number' ? ts : Date.parse(ts);
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  if (m < 60 * 24) return Math.round(m / 60) + ' hr ago';
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function openScripts() {
  saveNow('manual-save');
  const docs = getDocs().slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const rows = docs.map((d) => {
    const active = d.id === getActiveDocId();
    const words = d.words != null ? d.words : String(active ? getEditorHtmlForStorage() : getDocContent(d.id)).replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    return '<li class="' + (active ? 'on' : '') + '" data-id="' + escapeHtml(d.id) + '"><button type="button" class="row-main" data-do="open"><strong>' + escapeHtml(d.name || 'Untitled Script') + '</strong>' +
      '<span>' + (d.pages ? d.pages + (d.pages === 1 ? ' page' : ' pages') + ' · ' : '') + words.toLocaleString() + ' words · ' + escapeHtml(ago(d.updatedAt)) + (d.live ? ' · written together' : '') + '</span></button>' +
      '<button type="button" class="icon-btn" data-do="rename" title="Rename">' + icon('pencil') + '</button>' +
      '<button type="button" class="icon-btn" data-do="copy" title="Duplicate">' + icon('copy') + '</button>' +
      '<button type="button" class="icon-btn" data-do="delete" title="Delete">' + icon('trash') + '</button></li>';
  }).join('');
  const starts = Object.keys(FORMATS).map((k) => '<button type="button" class="start" data-new="' + k + '"><strong>' + FORMATS[k].label + '</strong><span>' + FORMATS[k].note + '</span></button>').join('');
  openSheet('Scripts', '<div class="starts">' + starts + '</div><ul class="rows">' + rows + '</ul>', {
    wide: true,
    foot: '<button type="button" class="btn" data-import>' + icon('upload') + 'Open PDF, FDX, Fountain or text</button><button type="button" class="btn" data-recovery>' + icon('history') + 'Recovery</button>'
  });
  SHEET.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', () => { SHEET.close(); newScript(b.dataset.new); }));
  SHEET.querySelector('[data-import]').addEventListener('click', () => { SHEET.close(); openFromComputer(); });
  SHEET.querySelector('[data-recovery]').addEventListener('click', openRecovery);
  SHEET.querySelectorAll('.rows [data-do]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.closest('li').dataset.id;
    if (b.dataset.do === 'open') { SHEET.close(); switchDoc(id); setWorkspace('write'); return; }
    if (b.dataset.do === 'copy') duplicateScript(id);
    if (b.dataset.do === 'rename') await renameScript(id);
    if (b.dataset.do === 'delete') await deleteScript(id);
    openScripts();
  }));
}

// Handoffs, automatic snapshots and conflicts in one list.
function openRecovery() {
  const imports = WTCourius.getImportHistory().map((x) => ({ name: 'From ' + x.source, at: x.createdAt, html: x.payload }));
  const reasons = { 'save-conflict': 'Conflict with another tab', 'remote-sync': 'Before syncing from another tab', 'deleted-script': 'Deleted script', 'pre-reset': 'Before clearing' };
  const snaps = getSnapshotList().map((x) => ({ name: (x.meta && x.meta.name) || reasons[x.reason] || String(x.reason).replace(/-/g, ' '), at: x.at, html: WTPack.unpack(String(x.payload || '')) }));
  const all = snaps.concat(imports).filter((x) => x.html).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 40);
  openSheet('Recovery', all.length ? '<p class="muted">Safety copies Courius made for you, plus everything other tools sent over. Opening one adds it as a new script.</p><ul class="rows">' + all.map((x, i) => {
    const text = x.html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();
    return '<li><button type="button" class="row-main" data-i="' + i + '"><strong>' + escapeHtml(x.name) + '</strong><span>' + escapeHtml(ago(x.at)) + ' · ' + escapeHtml(text.slice(0, 120) || 'Empty') + '</span></button></li>';
  }).join('') + '</ul>' : '<p class="muted">Nothing here yet. Courius keeps a copy whenever a script is deleted or two tabs disagree.</p>');
  SHEET.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
    const x = all[Number(b.dataset.i)];
    SHEET.close();
    addDoc('Recovered: ' + x.name, x.html, {}, false);
  }));
}

function consumeOpenRequest() {
  const req = readJson(OPEN_REQUEST_KEY, null);
  localStorage.removeItem(OPEN_REQUEST_KEY);
  if (!req || !getDocs().some((d) => d.id === req.id)) return;
  switchDoc(req.id);
  setWorkspace('write');
  say('Opened as a new script');
}

window.addEventListener('storage', (e) => {
  if (e.key === 'writingtools_theme' && e.newValue) {
    // Sepia and high contrast already count as light and dark.
    if ((e.newValue === 'light') === isDarkTheme(currentTheme())) applyTheme(e.newValue === 'light' ? 'light' : 'dark');
    return;
  }
  if (e.key === OPEN_REQUEST_KEY && e.newValue) { consumeOpenRequest(); return; }
  if (e.key === DOCS_INDEX_KEY) { forgetSettings(); return; }
  if (e.key !== STORAGE_REV_KEY) return;
  const rev = parseInt(e.newValue || '0', 10) || 0;
  if (rev <= localKnownRevision) return;
  const remote = localStorage.getItem(STORAGE_KEY) || '';
  const mine = getEditorHtmlForStorage();
  if (remote.trim() !== mine.trim()) {
    saveRecoverySnapshot(mine, 'remote-sync');
    loadEditor(remote);
    STATUS.textContent = 'Updated from another tab';
  }
  localKnownRevision = rev;
});

// ===== Import =====

async function importFile(file, handle) {
  if (!file || await openLinked(handle)) return;
  let doc = null;
  const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
  if (isPdf) {
    say('Reading ' + file.name + '…');
    try {
      const pages = await WTPdfImport.read(new Uint8Array(await file.arrayBuffer()));
      if (!pages.some((p) => p.items.length)) { say('This PDF is a scan with no text in it, so there is nothing to import.', 'error'); return; }
      doc = WTPdfImport.toDocument(pages);
    } catch (err) {
      say(err && err.name === 'PasswordException' ? 'This PDF has a password. Save a copy without one and try again.' : 'This PDF could not be read. Nothing was changed.', 'error');
      return;
    }
  } else try {
    doc = parseScriptText(await file.text(), file.name);
  } catch (_) { doc = null; }
  if (!doc || !doc.elements.length) { say('No script found in ' + file.name + '. Nothing was changed.', 'error'); return; }
  const name = file.name.replace(/\.[^.]+$/, '');
  const html = docToHtml(doc);
  const twin = lookalikes(html)[0];
  if (twin) {
    const answer = await askVersion(twin, file.name);
    if (!answer) return;
    if (answer === 'review') {
      if (twin.doc.id !== getActiveDocId() && !switchDoc(twin.doc.id)) return;
      setWorkspace('write');
      startReview(file.name, html);
      return;
    }
  }
  if (!addDoc(doc.title || name, html, importSettings(doc), false)) return;
  offerFile(handle);
  say(isPdf ? 'Imported ' + file.name + '. PDFs hold no line types, so give it a quick read.' : 'Imported ' + file.name + ' as a new script');
}
// A co-writer's file usually comes back under a new name.
function askVersion(twin, name) {
  const own = escapeHtml(twin.doc.name || 'Untitled Script');
  const done = openSheet('Is this a version of “' + (twin.doc.name || 'Untitled Script') + '”?', '<p>' + escapeHtml(name) + (twin.score > 0.999 ? ' has the same words as ' + own + '.' : ' shares ' + Math.round(twin.score * 100) + '% of its lines with ' + own + '. You can go through what changed and choose what to keep.') + '</p>', {
    foot: '<button type="button" class="btn" data-answer="new">Open as a new script</button><button type="button" class="btn primary" data-answer="review">Review the changes</button>'
  });
  SHEET.querySelectorAll('[data-answer]').forEach((b) => b.addEventListener('click', () => SHEET.close(b.dataset.answer)));
  SHEET.querySelector('.btn.primary').focus();
  return done;
}
function importSettings(doc) {
  const heads = doc.elements.filter((e) => e.type === 'scene-heading');
  const numbered = heads.some((e) => e.num);
  const top = doc.elements.reduce((n, e) => Math.max(n, Number(e.rev) || 0), 0);
  return { sceneNumbers: numbered, numbersLocked: numbered, topRevision: top, boldHeadings: !!doc.boldHeadings };
}
function docToHtml(doc) {
  const box = document.createElement('div');
  if (doc.title || doc.author || doc.contact) box.appendChild(buildTitlePage(doc));
  let wrapper = null;
  let dual = null;
  doc.elements.forEach((el) => {
    let text = el.type === 'character' ? el.text.replace(/\s*\(\s*CONT['\u2019]?D\s*\.?\s*\)/ig, '') : el.text;
    // Courius adds (CONT'D) itself, so imported ones would double up.
    const item = text !== el.text ? Object.assign({}, el, { text: text, runs: null }) : el;
    if (el.dual) {
      if (dual !== el.dual) { dual = el.dual; wrapper = buildDualWrapper(); box.appendChild(wrapper); }
      const cues = wrapper.querySelectorAll('.character').length + (el.type === 'character' ? 1 : 0);
      wrapper.children[el.side != null ? el.side : cues >= 2 ? 1 : 0].appendChild(buildBlock(item));
      return;
    }
    dual = null;
    box.appendChild(buildBlock(item));
  });
  return box.innerHTML;
}
$('file-input').addEventListener('change', (e) => { importFile(e.target.files[0]); e.target.value = ''; });
window.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  const file = e.dataTransfer && e.dataTransfer.files[0];
  if (!file) return;
  e.preventDefault();
  const item = e.dataTransfer.items && e.dataTransfer.items[0];
  const handle = item && item.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : null;
  Promise.resolve(handle).then((h) => importFile(file, h && h.kind === 'file' ? h : null));
});

// ===== Export =====

function freshLayout() {
  if (layoutFrame) { cancelAnimationFrame(layoutFrame); }
  relayout();
  return layout;
}

// The script as exporters want it: (CONT'D) written out, scene numbers and
// lengths attached, omitted scenes marked.
function exportDoc() {
  const lay = freshLayout();
  const pro = docSettings();
  const scenes = {};
  lay.scenes.forEach((s) => { scenes[s.el] = s; });
  const elements = lay.elements.map((el, i) => {
    const out = { type: el.type, text: el.text };
    ['runs', 'dual', 'side', 'syn', 'color', 'note', 'noteColor', 'rev', 'revRanges', 'omit', 'pageBreak'].forEach((k) => { if (el[k] != null) out[k] = el[k]; });
    // The text of an omitted scene stays in Courius; other apps see the word.
    if (el.omit) { out.text = 'OMITTED'; delete out.runs; }
    if (lay.contd[i]) {
      out.text = el.text.trim() + ' ' + WTLayout.CONTD;
      if (el.runs) out.runs = el.runs.concat([{ text: ' ' + WTLayout.CONTD }]);
    }
    const s = scenes[i];
    if (s) {
      if (pro.sceneNumbers) out.num = s.number;
      out.length = WTLayout.formatEighths(s.eighths);
      out.page = s.pageLabel;
    }
    return out;
  }).filter((el) => el.text.trim() || el.type === 'action');
  while (elements.length && !elements[elements.length - 1].text.trim()) elements.pop();
  const tp = collectTitlePage();
  return Object.assign({ elements: elements }, tp);
}

function fileName(ext) {
  const doc = getActiveDoc();
  const name = collectTitlePage().title || (doc && doc.name) || 'script';
  return (name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'script') + '.' + ext;
}
function download(data, type, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  say('Downloaded ' + name, 'success');
}
function downloadFDX() { download(WTScreenplay.buildFdx(exportDoc()), 'application/xml', fileName('fdx')); markShared(); }
function downloadRTF() { download(WTScreenplay.buildRtf(exportDoc()), 'application/rtf', fileName('rtf')); }
function downloadFountain() { download(WTScreenplay.buildFountain(exportDoc()), 'text/plain;charset=utf-8', fileName('fountain')); markShared(); }
function copyCritiquePrompt() {
  const text = WTScreenplay.buildCritiquePrompt(exportDoc());
  navigator.clipboard.writeText(text).then(() => say('Copied. Paste it into any AI chat.', 'success'), () => say('Your browser blocked the copy.', 'error'));
}

let pdfFonts = null;
function loadPdfFonts() {
  if (!pdfFonts) {
    const files = { regular: 'Regular', bold: 'Bold', italic: 'Italic', bolditalic: 'BoldItalic' };
    pdfFonts = Promise.all(Object.keys(files).map((k) => fetch('fonts/CourierPrime-' + files[k] + '.ttf').then((r) => {
      if (!r.ok) throw new Error('font');
      return r.arrayBuffer();
    }).then((b) => [k, new Uint8Array(b)]))).then(Object.fromEntries);
    pdfFonts.catch(() => { pdfFonts = null; });
  }
  return pdfFonts;
}
async function downloadPDF(options, name) {
  let fonts;
  try { fonts = await loadPdfFonts(); } catch (_) {
    say('The PDF fonts could not be loaded. Use Print and choose “Save as PDF” instead.', 'error');
    return;
  }
  const lay = freshLayout();
  const pro = docSettings();
  const o = Object.assign({
    sceneNumbers: pro.sceneNumbers, boldHeadings: pro.boldHeadings, header: pro.header, watermark: pro.watermark,
    revisionMarks: pro.topRevision > 0
  }, options);
  const out = WTPdf.build(lay, collectTitlePage(), o, fonts);
  download(out.bytes, 'application/pdf', name || fileName('pdf'));
  if (out.missing.length) say('Courier Prime has no ' + out.missing.slice(0, 5).join(' ') + ', shown as “?” in the PDF. Print keeps them.', 'error');
}

function openPdfOptions() {
  const pro = docSettings();
  const cast = WTLayout.analyze(freshLayout()).cast.map((c) => c.name);
  const tick = (id, label, on) => '<label class="check"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> ' + label + '</label>';
  const tp = collectTitlePage();
  openSheet('Export PDF', '<form id="pdf-form" method="dialog" class="form">' +
    tick('pdf-title', 'Title page', true) + (tp.title ? '' : '<p class="muted">This script has no title page yet. Add one from the More menu.</p>') +
    tick('pdf-numbers', 'Scene numbers', pro.sceneNumbers) + tick('pdf-bold', 'Bold scene headings', pro.boldHeadings) +
    (pro.topRevision ? tick('pdf-rev', 'Revision asterisks', true) + tick('pdf-color', 'Color revised words', false) : '') +
    '<label>Paper<select class="field" id="pdf-paper"><option value="letter">US Letter</option><option value="a4"' + (pro.paper === 'a4' ? ' selected' : '') + '>A4</option></select></label>' +
    '<label>Header, on every page after the first<input class="field" id="pdf-header" value="' + escapeHtml(pro.header) + '" placeholder="Blue revisions, 12/21"></label>' +
    '<label>Watermark<input class="field" id="pdf-water" value="' + escapeHtml(pro.watermark) + '" placeholder="Reader’s name"></label>' +
    '<label>Highlight a character<select class="field" id="pdf-high"><option value="">Nobody</option>' + cast.map((c) => '<option>' + escapeHtml(c) + '</option>').join('') + '</select></label>' +
    '<label class="check" id="pdf-sides-row" hidden><input type="checkbox" id="pdf-sides"> Sides: only pages this character is on</label></form>', {
    foot: '<button type="button" class="btn" id="pdf-print">Print instead</button><button type="button" class="btn primary" id="pdf-go">' + icon('download') + 'Download PDF</button>'
  });
  $('pdf-high').addEventListener('change', () => { $('pdf-sides-row').hidden = !$('pdf-high').value; });
  const store = () => {
    setDocSettings({ sceneNumbers: $('pdf-numbers').checked, boldHeadings: $('pdf-bold').checked, paper: $('pdf-paper').value, header: $('pdf-header').value.trim(), watermark: $('pdf-water').value.trim() });
  };
  $('pdf-print').addEventListener('click', () => { store(); SHEET.close(); freshLayout(); window.print(); });
  $('pdf-go').addEventListener('click', () => {
    store();
    const who = $('pdf-high').value;
    const o = { titlePage: $('pdf-title').checked, highlight: who, revisionMarks: !!($('pdf-rev') && $('pdf-rev').checked) };
    if ($('pdf-color') && $('pdf-color').checked) o.revisionColor = (el) => revisionColor(el.rev).hex;
    const sides = who && $('pdf-sides').checked;
    SHEET.close();
    if (sides) { o.onlyPages = pagesWith(who); o.titlePage = false; }
    downloadPDF(o, sides ? fileName('pdf').replace(/\.pdf$/, '-sides-' + who.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.pdf') : '');
  });
}
function pagesWith(name) {
  freshLayout();
  let who = '';
  const mine = layout.elements.map((el) => {
    if (el.type === 'character') who = WTLayout.cueName(el.text);
    else if (el.type !== 'dialogue' && el.type !== 'parenthetical') who = '';
    return who === name;
  });
  return layout.pages.filter((p) => p.items.some((it) => {
    const b = layout.blocks[it.block];
    for (let i = b.first; i <= b.last; i += 1) if (mine[i]) return true;
    return false;
  })).map((p) => p.index);
}

function exportMenu() {
  openMenu($('export-btn'), [
    Files.can && !Files.rec ? { label: 'Save to a file as you write…', icon: 'file-text', run: saveToFile } : null,
    Files.can && !Files.rec ? '-' : null,
    { label: 'PDF', hint: '.pdf', run: () => (isPro() ? openPdfOptions() : downloadPDF()) },
    { label: 'Final Draft', hint: '.fdx', run: downloadFDX },
    { label: 'Fountain', hint: '.fountain', run: downloadFountain },
    { label: 'Word', hint: '.rtf', run: downloadRTF },
    '-',
    isPro() ? null : { label: 'PDF options…', run: openPdfOptions },
    { label: 'Print…', hint: modKey + 'P', run: () => window.print() },
    { label: 'Copy AI critique prompt', run: copyCritiquePrompt }
  ]);
}

// Print uses the same line-by-line layout as the PDF, so page breaks match.
function buildPrintPages() {
  freshLayout();
  const pro = docSettings();
  const old = $('print-pages');
  if (old) old.remove();
  const holder = document.createElement('div');
  holder.id = 'print-pages';
  const sheet = () => {
    const s = document.createElement('div');
    s.className = 'print-sheet';
    s.style.height = 'calc(' + layout.paper.height + 'in - 1px)';
    holder.appendChild(s);
    return s;
  };
  const put = (s, chars, line, text, cls) => {
    const d = document.createElement('div');
    d.style.left = 'calc(1.5in + ' + chars + 'ch)';
    d.style.top = 'calc(1in + ' + line * 12 + 'pt)';
    if (cls) d.className = cls;
    if (typeof text === 'string') d.textContent = text; else text.forEach((n) => d.appendChild(n));
    s.appendChild(d);
  };
  const tp = collectTitlePage();
  if (tp.title || tp.author || tp.contact) {
    const s = sheet();
    s.appendChild(EDITOR.querySelector(':scope > .title-page-container').cloneNode(true));
  }
  const scenes = {};
  layout.scenes.forEach((s) => { scenes[s.el] = s; });
  const stars = pro.topRevision ? revisionStars() : {};
  layout.pages.forEach((p) => {
    const s = sheet();
    (stars[p.index] || []).forEach((x) => put(s, 61.5, x.y, '*'));
    if (p.index) put(s, 60 - p.label.length - 1, -3, p.label + '.');
    if (pro.header && p.index) put(s, 0, -3, pro.header);
    p.items.forEach((it) => {
      if (it.more) { put(s, 20, it.y, '(MORE)'); return; }
      if (it.contd) { put(s, 20, it.y, it.text); return; }
      const b = layout.blocks[it.block];
      for (let i = it.from; i < it.to; i += 1) {
        (b.lines[i].cells || [b.lines[i]]).forEach((c) => {
          if (!c) return;
          const x = c.align === 'right' ? 60 - c.text.length : c.align === 'center' ? (60 - c.text.length) / 2 : c.x;
          const el = layout.elements[c.el];
          const nodes = [];
          let pos = 0;
          (el.runs || [{ text: c.text, whole: true }]).forEach((r) => {
            const from = r.whole ? 0 : Math.max(c.start, pos) - c.start;
            const to = r.whole ? c.text.length : Math.min(c.end, pos + r.text.length) - c.start;
            pos += r.text.length;
            if (to <= from) return;
            const span = document.createElement('span');
            span.textContent = c.text.slice(from, to);
            span.className = (r.b ? 'b ' : '') + (r.i ? 'it ' : '') + (r.u ? 'u' : '');
            nodes.push(span);
          });
          put(s, x, it.y + i - it.from, nodes, el.type === 'act' ? 'u' : el.type === 'scene-heading' && pro.boldHeadings ? 'b' : '');
        });
        if (i === 0 && pro.sceneNumbers && scenes[b.first]) {
          put(s, -2 - scenes[b.first].number.length, it.y, scenes[b.first].number);
          put(s, 60 - scenes[b.first].number.length, it.y, scenes[b.first].number);
        }
      }
    });
  });
  document.body.appendChild(holder);
  let style = $('print-size');
  if (!style) { style = document.createElement('style'); style.id = 'print-size'; document.head.appendChild(style); }
  style.textContent = '@page { size: ' + (pro.paper === 'a4' ? 'A4' : 'letter') + '; margin: 0; }';
}
window.addEventListener('beforeprint', buildPrintPages);
window.addEventListener('afterprint', () => { const h = $('print-pages'); if (h) h.remove(); });

// ===== Title page =====

async function toggleTitlePage() {
  const tp = EDITOR.querySelector(':scope > .title-page-container');
  if (tp) {
    const has = Object.keys(collectTitlePage()).some((k) => k !== 'credit');
    if (has && !(await ask({ title: 'Remove the title page?', text: 'You can undo this.', ok: 'Remove', danger: true }))) return;
    tp.remove();
    contentChanged('edit', 'title page');
    return;
  }
  setWorkspace('write');
  const doc = getActiveDoc();
  EDITOR.prepend(buildTitlePage({ title: doc && !doc.auto ? doc.name : '' }));
  contentChanged('edit', 'title page');
  freshLayout();
  MAIN.scrollTop = 0;
  const field = EDITOR.querySelector('.tp-title');
  field.focus({ preventScroll: true });
}

// ===== Navigator =====

let navTab = 'scenes';
let navFilter = '';
let report = null;          // WTLayout.analyze result for the current layout
function getReport() {
  if (!report || report.layout !== layout) { report = WTLayout.analyze(layout); report.layout = layout; }
  return report;
}

function sceneAt(block) {
  if (!layout || !block) return -1;
  const i = layout.elements.findIndex((e) => e.node === block);
  return i < 0 ? -1 : getReport().sceneOf[i];
}

// Lists are redrawn as the script changes. Whoever is moving through one with
// the keyboard keeps their place.
function keepFocus(list, draw) {
  const el = document.activeElement;
  let find = '';
  if (el && list.contains(el)) {
    const item = el.closest('[data-scene], [data-line], [data-name]');
    const key = item && ['scene', 'line', 'name'].find((k) => item.dataset[k] !== undefined);
    if (key) {
      const own = item === el ? '' : el.dataset.b ? ' [data-b="' + el.dataset.b + '"]' : el.dataset.cast ? ' [data-cast="' + el.dataset.cast + '"]' : '';
      find = item.tagName.toLowerCase() + '[data-' + key + '="' + CSS.escape(item.dataset[key]) + '"]' + own;
    }
  }
  draw();
  const again = find && list.querySelector(find);
  if (again && document.activeElement !== again) again.focus({ preventScroll: true });
}
function renderNav() { if (layout) keepFocus($('nav-list'), drawNav); }
function drawNav() {
  document.querySelectorAll('[data-nav]').forEach((b) => { if (b.tagName === 'BUTTON') b.setAttribute('aria-selected', String(b.dataset.nav === navTab)); });
  const r = getReport();
  const list = $('nav-list');
  const q = navFilter.trim().toUpperCase();
  $('nav-filter').placeholder = { scenes: 'Filter by place, person or word', cast: 'Filter characters', notes: 'Filter notes' }[navTab];
  if (navTab === 'scenes') {
    const here = sceneAt(currentBlock());
    let html = '';
    let shown = 0;
    r.scenes.forEach((s, i) => {
      if (q) {
        let hay = s.heading + ' ' + (layout.elements[s.el].syn || '') + ' ' + s.cast.join(' ');
        if (!hay.toUpperCase().includes(q)) {
          hay = '';
          for (let e = s.el; e <= s.last; e += 1) hay += layout.elements[e].text + ' ';
          if (!hay.toUpperCase().includes(q)) return;
        }
      }
      const prev = layout.elements[s.el - 1];
      if (prev && prev.type === 'act' && !/^\s*END/i.test(prev.text)) html += '<h3 class="nav-act">' + escapeHtml(prev.text) + '</h3>';
      const el = layout.elements[s.el];
      shown += 1;
      html += '<button type="button" class="scene-row' + (i === here ? ' on' : '') + (s.omitted ? ' omitted' : '') + '" draggable="true" data-scene="' + i + '"' + (el.color ? ' data-tint="' + escapeHtml(el.color) + '"' : '') + '>' +
        '<span class="num">' + escapeHtml(s.number) + '</span><span class="what"><strong>' + escapeHtml(s.location || (s.omitted ? 'OMITTED' : 'Untitled scene')) + '</strong>' +
        '<small>' + escapeHtml([s.setting, s.time].filter(Boolean).join(' · ')) + '</small>' +
        (el.syn ? '<em>' + escapeHtml(el.syn) + '</em>' : '') + '</span><span class="len">' + WTLayout.formatEighths(s.eighths) + '</span></button>';
    });
    list.innerHTML = html || '<p class="empty">' + (q ? 'No scenes match.' : 'Start a line with INT. or EXT. to add a scene.') + '</p>';
    $('nav-tabs').querySelector('[data-nav="scenes"]').textContent = 'Scenes' + (r.scenes.length ? ' ' + (q ? shown + '/' : '') + r.scenes.length : '');
    const on = list.querySelector('.on');
    if (on && document.activeElement !== $('nav-filter')) on.scrollIntoView({ block: 'nearest' });
  } else if (navTab === 'cast') {
    const total = r.dialogueWords || 1;
    list.innerHTML = r.cast.filter((c) => !q || c.name.includes(q)).map((c) =>
      '<div class="cast-row" data-name="' + escapeHtml(c.name) + '"><button type="button" class="what" data-cast="find"><strong>' + escapeHtml(c.name) + '</strong><small>' +
      c.speeches + (c.speeches === 1 ? ' speech' : ' speeches') + ' · ' + c.scenes.length + (c.scenes.length === 1 ? ' scene' : ' scenes') + ' · ' + Math.round(c.words / total * 100) + '%</small></button>' +
      '<button type="button" class="icon-btn" data-cast="rename" title="Rename everywhere">' + icon('pencil') + '</button></div>').join('') || '<p class="empty">Nobody speaks yet.</p>';
  } else {
    const notes = layout.elements.filter((el) => el.note && (!q || el.note.toUpperCase().includes(q)));
    list.innerHTML = notes.map((el) => '<button type="button" class="note-row" data-color="' + escapeHtml(el.noteColor || 'yellow') + '" data-line="' + layout.elements.indexOf(el) + '"><strong>' + escapeHtml(el.note) + '</strong><small>' + escapeHtml(el.text.slice(0, 60)) + '</small></button>').join('') ||
      '<p class="empty">No notes yet. ' + (isMac ? 'Option' : 'Alt') + '+N adds one to the current line.</p>';
  }
}
$('nav-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-nav]');
  if (!b) return;
  navTab = b.dataset.nav;
  navFilter = '';
  $('nav-filter').value = '';
  renderNav();
});
$('nav-filter').addEventListener('input', () => { navFilter = $('nav-filter').value; renderNav(); });
$('nav-list').addEventListener('click', async (e) => {
  const scene = e.target.closest('[data-scene]');
  const note = e.target.closest('.note-row');
  const cast = e.target.closest('[data-cast]');
  if (scene) { const s = layout.scenes[Number(scene.dataset.scene)]; leaveSheet(); goToBlock(layout.elements[s.el].node); }
  if (note) { const node = layout.elements[Number(note.dataset.line)].node; leaveSheet(); goToBlock(node); openNote(node); }
  if (cast) {
    const name = cast.closest('.cast-row').dataset.name;
    if (cast.dataset.cast === 'find') { navTab = 'scenes'; navFilter = name; renderNav(); $('nav-filter').value = name; return; }
    askRename(name);
  }
});
async function askRename(name) {
  const got = await ask({ title: 'Rename ' + name, value: name, ok: 'Rename', check: 'Also change the name in action and dialogue' });
  if (!got || !got.value || WTLayout.upper(got.value) === name) return;
  const n = renameCharacter(name, got.value, got.checked);
  say('Renamed in ' + n + (n === 1 ? ' line' : ' lines'), 'success');
}
function leaveSheet() { if (isPhone()) { delete document.body.dataset.sheet; applyPanels(); } }

// --- Moving whole scenes
function sceneNodes(index) {
  const s = layout.scenes[index];
  const nodes = [];
  let n = s && layout.elements[s.el].node;
  while (n) {
    nodes.push(n);
    n = n.nextElementSibling;
    if (n && (n.className === 'scene-heading' || n.className === 'act')) break;
  }
  return nodes;
}
// Moves scene `from` so it sits just before scene `to` (or last if past the end).
function moveScene(from, to) {
  if (from === to || from + 1 === to) return;
  const nodes = sceneNodes(from);
  if (!nodes.length) return;
  if (to < layout.scenes.length) {
    const target = layout.elements[layout.scenes[to].el].node;
    nodes.forEach((n) => target.before(n));
  } else {
    let last = sceneNodes(layout.scenes.length - 1).pop();
    nodes.forEach((n) => { last.after(n); last = n; });
  }
  contentChanged('edit', 'scene move');
  freshLayout();
  if (docSettings().pagesLocked) say('Pages are locked, so moving a scene can leave short pages. Unlock them in Revise to reflow.');
}
// Drag and drop for any list whose items carry data-scene.
function wireSceneDrag(list, axis) {
  let from = -1;
  const clear = () => list.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
  const spot = (e) => {
    const item = e.target.closest('[data-scene]');
    if (!item) return null;
    const r = item.getBoundingClientRect();
    const after = axis === 'x' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    return { item: item, after: after };
  };
  list.addEventListener('dragstart', (e) => {
    const item = e.target.closest('[data-scene]');
    if (!item) return;
    from = Number(item.dataset.scene);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.textContent);
    item.classList.add('dragging');
  });
  list.addEventListener('dragover', (e) => {
    if (from < 0) return;
    e.preventDefault();
    const s = spot(e);
    clear();
    if (s) s.item.classList.add(s.after ? 'drop-after' : 'drop-before');
  });
  list.addEventListener('drop', (e) => {
    if (from < 0) return;
    e.preventDefault();
    const s = spot(e);
    clear();
    if (s) moveScene(from, Number(s.item.dataset.scene) + (s.after ? 1 : 0));
    from = -1;
  });
  list.addEventListener('dragend', () => { from = -1; clear(); list.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging')); });
}
wireSceneDrag($('nav-list'), 'y');

// ===== Status bar and sprint timer =====

function renderStatus() {
  if (!layout) return;
  const r = getReport();
  const block = currentBlock();
  const at = block ? layout.elements.findIndex((e) => e.node === block) : -1;
  const info = at >= 0 ? layout.info[at] : null;
  const page = info ? layout.pages[info.page].label : layout.pages[0].label;
  $('page-count').textContent = 'Page ' + page + ' of ' + layout.pages[layout.pages.length - 1].label;
  const s = at >= 0 && r.sceneOf[at] >= 0 ? r.scenes[r.sceneOf[at]] : null;
  $('where').textContent = s ? 'Scene ' + s.number + (isPro() ? ' · ' + WTLayout.formatEighths(s.eighths) + ' pg' : '') : '';
  const target = docSettings().target;
  $('length').textContent = r.words.toLocaleString() + ' words · ' + runtime(r.seconds) + (isPro() && target ? ' · ' + Math.round(layout.eighths / 8 / target * 100) + '% of ' + target + ' pages' : '');
  const notes = layout.elements.filter((e) => e.note != null).length;
  $('notes-toggle').hidden = !notes;
  $('notes-toggle').textContent = (prefs.notesHidden ? 'Show ' : 'Hide ') + notes + (notes === 1 ? ' note' : ' notes');
  $('goal-btn').hidden = !prefs.goal;
  if (prefs.goal) {
    const n = wordsToday();
    $('goal-btn').textContent = n.toLocaleString() + ' / ' + prefs.goal.toLocaleString() + ' today';
    $('goal-btn').style.setProperty('--done', Math.min(100, n / prefs.goal * 100) + '%');
    $('goal-btn').classList.toggle('met', n >= prefs.goal);
  }
}
function runtime(seconds) {
  const m = Math.round(seconds / 60);
  if (seconds < 60) return '~' + seconds + ' sec';
  return m < 60 ? '~' + m + ' min' : '~' + Math.floor(m / 60) + ' hr ' + (m % 60 ? m % 60 + ' min' : '');
}

const TIMER_KEY = 'writingtools_courius_timer_v1';
const Timer = { left: 1500, endsAt: 0, tick: 0 };
function timerLeft() { return Timer.endsAt ? Math.max(0, Math.round((Timer.endsAt - Date.now()) / 1000)) : Timer.left; }
function drawTimer() {
  const s = timerLeft();
  $('writing-timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  $('writing-timer-btn').classList.toggle('running', !!Timer.endsAt);
  if (Timer.endsAt && s <= 0) ringTimer();
}
function runTimer(on) {
  if (on) { if (Timer.left <= 0) Timer.left = 1500; Timer.wrote = wordsToday(); Timer.endsAt = Date.now() + Timer.left * 1000; } else { Timer.left = timerLeft(); Timer.endsAt = 0; }
  clearInterval(Timer.tick);
  if (Timer.endsAt) Timer.tick = setInterval(drawTimer, 500);
  safeSet(TIMER_KEY, JSON.stringify({ duration: Timer.left, isRunning: !!Timer.endsAt, updatedAt: Date.now() }));
  drawTimer();
}
function ringTimer() {
  Timer.left = 1500;
  Timer.endsAt = 0;
  runTimer(false);
  const wrote = Timer.wrote == null ? 0 : wordsToday() - Timer.wrote;
  say(wrote > 0 ? 'Sprint finished: ' + plural(wrote, 'word') : 'Sprint finished', 'success');
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [660, 880, 660].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + i * 0.22;
      osc.frequency.value = f;
      osc.connect(gain).connect(ctx.destination);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  } catch (_) {}
}
$('writing-timer-btn').addEventListener('click', () => runTimer(!Timer.endsAt));
$('writing-timer-btn').addEventListener('dblclick', async () => {
  runTimer(false);
  const v = await ask({ title: 'Sprint length', text: 'Minutes', value: String(Math.max(1, Math.round(Timer.left / 60))), ok: 'Set' });
  if (v != null) { Timer.left = Math.max(1, Math.min(600, parseFloat(v) || 25)) * 60; runTimer(false); }
});

// ===== The other Writing Tools, inside Courius =====

const TOOL_LIST = [
  { id: 'BeatHive', path: 'BeatHive.html', label: 'Beats', note: 'Premises and beat ladders' },
  { id: 'Joterie', path: 'Joterie.html', label: 'Brainstorm', note: 'Timed jotting' },
  { id: 'Synax', path: 'Synax.html', label: 'Words and twists', note: 'Word sparks, and this but that' },
  { id: 'FeedbackForm', path: 'FeedbackForm.html', label: 'Feedback', note: 'Notes on a draft' }
];
const Tools = { active: 'BeatHive', frames: {} };
$('tool-tabs').innerHTML = '<div role="tablist" aria-label="Idea tools">' + TOOL_LIST.map((t) => '<button type="button" role="tab" data-tool="' + t.id + '" title="' + t.note + '">' + t.label + '</button>').join('') +
  '</div><span class="grow"></span><button type="button" class="icon-btn wide" data-act="dock" title="Beside the script">' + icon('beside') + '</button>' +
  '<button type="button" class="icon-btn only-dock" data-act="undock-full" title="Full width">' + icon('full') + '</button>' +
  '<button type="button" class="icon-btn only-dock" data-act="dock" aria-label="Close tools">' + icon('x') + '</button>';
$('tool-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) openTool(b.dataset.tool); });

function toolById(id) {
  const key = String(id || '').toLowerCase().replace(/\.html.*$/, '').replace(/^.*\//, '');
  return TOOL_LIST.find((t) => t.id.toLowerCase() === (isTwists(key) ? 'synax' : key));
}
// Twists used to be a page of its own, and old links still ask for it.
const isTwists = (id) => /^(thisbutthat|twists)\b/i.test(String(id || ''));
function openTool(id) {
  const tool = toolById(id) || TOOL_LIST[0];
  const src = tool.path + '?embed=1' + (isTwists(id) ? '#twists' : '');
  Tools.active = tool.id;
  safeSet('writingtools_theme', isDarkTheme(currentTheme()) ? 'dark' : 'light');
  if (!Tools.frames[tool.id]) {
    const f = document.createElement('iframe');
    f.src = src;
    f.title = tool.label;
    $('tool-frames').appendChild(f);
    Tools.frames[tool.id] = f;
  } else if (isTwists(id)) Tools.frames[tool.id].contentWindow.location.replace(new URL(src, location.href));
  Object.keys(Tools.frames).forEach((k) => { Tools.frames[k].hidden = k !== tool.id; });
  $('tool-tabs').querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tool === tool.id)));
  if (document.body.dataset.workspace === 'ideas') history.replaceState(null, '', location.pathname + location.search + '#ideas/' + tool.id.toLowerCase());
}
function setDock(on, tool) {
  if (on && isPhone()) { setWorkspace('ideas', tool); return; }
  document.body.toggleAttribute('data-dock', !!on);
  if (on) {
    if (document.body.dataset.workspace !== 'write') setWorkspace('write');
    openTool(tool || Tools.active);
  }
  applyPanels();
}
// Opens a suite page without leaving the app where that is possible.
function openSuitePath(path) {
  const name = String(path || '').split(/[?#]/)[0].replace(/^.*\//, '');
  if (/^Courius\.html$/i.test(name)) { consumeOpenRequest(); setWorkspace('write'); return; }
  const tool = /#twists$/i.test(path) ? toolById('twists') : toolById(name);
  const id = tool && (/#twists$/i.test(path) || isTwists(name)) ? 'Twists' : tool && tool.id;
  if (!tool) { window.open(path, '_blank', 'noopener'); return; }
  if (document.body.hasAttribute('data-dock') && document.body.dataset.workspace === 'write') openTool(id);
  else setWorkspace('ideas', id);
}
let clipText = '';
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || !e.data || !e.data.wt) return;
  if (!Object.values(Tools.frames).some((f) => f.contentWindow === e.source)) return;
  if (e.data.wt === 'open') openSuitePath(e.data.path);
  if (e.data.wt === 'palette' && window.WTCommandPalette) WTCommandPalette.open();
  if (e.data.wt === 'copied') {
    clipText = String(e.data.text || '').trim();
    const bar = $('tool-clip');
    bar.hidden = !clipText;
    if (clipText) {
      bar.innerHTML = '<span></span><button type="button" class="btn primary" data-clip="script">Add to script</button><button type="button" class="btn" data-clip="note">Add as note</button><button type="button" class="icon-btn" data-clip="x" aria-label="Dismiss">' + icon('x') + '</button>';
      bar.firstChild.textContent = 'Copied: ' + clipText.replace(/\s+/g, ' ').slice(0, 90);
    }
  }
});
$('tool-clip').addEventListener('click', (e) => {
  const b = e.target.closest('[data-clip]');
  if (!b) return;
  $('tool-clip').hidden = true;
  if (b.dataset.clip === 'x') return;
  const near = currentBlock() || getFlatBlocks().pop();
  if (b.dataset.clip === 'note') {
    const had = near.getAttribute('data-note');
    near.setAttribute('data-note', had ? had + '\n\n' + clipText : clipText);
    if (!near.hasAttribute('data-note-color')) near.setAttribute('data-note-color', 'yellow');
    contentChanged('edit', 'note');
    say('Added as a note on the current line', 'success');
    return;
  }
  const lines = clipText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  insertBlocks(lines.length > 1 && WTScreenplay.parsePlainScript(clipText).length ? WTScreenplay.parsePlainScript(clipText).map(buildBlock) : lines.map((l) => buildBlock({ type: 'action', text: l })), near, 'insert');
  setWorkspace('write');
  say('Added to the script', 'success');
});

// ===== Settings and help =====

function openSettings() {
  const pro = docSettings();
  const tick = (id, label, on, note) => '<label class="check"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> <span>' + label + (note ? '<small>' + note + '</small>' : '') + '</span></label>';
  openSheet('Settings', '<div class="form"><h3>This script</h3>' +
    tick('s-contd', 'Add (CONT’D) automatically', pro.autoContd, 'When the same character speaks again in a scene') +
    tick('s-num', 'Scene numbers', pro.sceneNumbers) + tick('s-bold', 'Bold scene headings', pro.boldHeadings) +
    '<div class="pair"><label>Paper<select class="field" id="s-paper"><option value="letter">US Letter</option><option value="a4"' + (pro.paper === 'a4' ? ' selected' : '') + '>A4</option></select></label>' +
    '<label>Target pages<input class="field" type="number" min="0" id="s-target" value="' + (pro.target || '') + '" placeholder="None"></label></div>' +
    '<h3>Display</h3><div class="pair"><label>Theme<select class="field" id="s-theme">' + [['dark', 'Dark'], ['light', 'Light'], ['sepia', 'Sepia'], ['contrast', 'High contrast']].map(([v, l]) => '<option value="' + v + '"' + (v === currentTheme() ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<label>Page font on screen<select class="field" id="s-font"><option value="courier">Courier Prime</option><option value="legible"' + (prefs.pageFont === 'legible' ? ' selected' : '') + '>Atkinson Hyperlegible</option></select></label></div><p class="muted">Atkinson Hyperlegible is drawn for low vision. Pages break in the same places, and exports stay in Courier.</p>' +
    '<h3>Writing</h3>' + tick('s-flow', 'Show page breaks as you write', prefs.view === 'pages') + tick('s-type', 'Typewriter scrolling', prefs.typewriter, 'Keeps the line you are on near the middle') +
    tick('s-cap', 'Capitalize sentences', prefs.capitals, 'The first letter of each sentence, in action and dialogue') +
    tick('s-smart', 'Curly quotes', prefs.smartQuotes) +
    '<label>Typing shortcuts, one per line<textarea class="field" id="s-short" rows="4" placeholder="bt = bartender&#10;sfx = SOUND EFFECT:">' + escapeHtml(prefs.shortcuts) + '</textarea></label></div>', {
    foot: '<button type="button" class="btn primary" id="s-save">Done</button>'
  }).then(() => {});
  const apply = () => {
    setDocSettings({ autoContd: $('s-contd').checked, sceneNumbers: $('s-num').checked, boldHeadings: $('s-bold').checked, paper: $('s-paper').value, target: Math.max(0, parseInt($('s-target').value, 10) || 0) });
    setPref('view', $('s-flow').checked ? 'pages' : 'flow');
    setPref('smartQuotes', $('s-smart').checked);
    setPref('capitals', $('s-cap').checked);
    applyCapitals();
    setPref('shortcuts', $('s-short').value);
    setTypewriter($('s-type').checked);
    if ($('s-theme').value !== currentTheme()) setTheme($('s-theme').value);
    setPageFont($('s-font').value);
    applyZoom();
    scheduleLayout();
  };
  SHEET.querySelector('.form').addEventListener('change', apply);
  $('s-save').addEventListener('click', () => { apply(); SHEET.close(); });
}

function openHelp() {
  const alt = isMac ? '⌥' : 'Alt+';
  const rows = [
    ['Writing', [['Change line type', 'Tab / Shift+Tab'], ['Change line type by touch', 'Swipe it right or left'], ['Set line type directly', alt + '1 to 8'], ['Pick a line type', 'Enter on an empty line'], ['Accept a suggestion', 'Tab or Enter'], ['Split a line', 'Enter mid-line'], ['Dual dialogue', alt + 'D'], ['Parenthetical', '( on an empty dialogue line'], ['Em dash', '--'], ['Bold, italic, underline', modKey + 'B, I, U'], ['Undo, redo', modKey + 'Z, ' + (isMac ? '⇧⌘Z' : 'Ctrl+Y')]]],
    ['Getting around', [['Every command', modKey + 'K'], ['Find and replace', modKey + 'F'], ['Scenes', alt + 'S'], ['Inspector', alt + 'I'], ['Scripts', modKey + 'O'], ['Focus mode', modKey + '.'], ['Next part of the window', 'F6'], ['Move the chosen scene', alt + '↑ ↓'], ['Theme', modKey + 'D'], ['Save now', modKey + 'S'], ['Print', modKey + 'P']]],
    ['Working on a draft', [['Note on this line', alt + 'N'], ['Switch between alternate lines', alt + '↑ ↓'], ['Table read: play or pause', alt + 'P']]]
  ];
  openSheet('Keyboard shortcuts', '<div class="keys">' + rows.map(([h, list]) => '<section><h3>' + h + '</h3>' + list.map(([a, b]) => '<div><span>' + a + '</span><kbd>' + b + '</kbd></div>').join('') + '</section>').join('') + '</div>', { wide: true });
}

async function clearScript() {
  if (!(await ask({ title: 'Clear this script?', text: 'Every line is removed. You can undo, and a copy goes to Recovery.', ok: 'Clear script', danger: true }))) return;
  saveRecoverySnapshot(getEditorHtmlForStorage(), 'pre-reset');
  EDITOR.textContent = '';
  EDITOR.appendChild(makeLine('scene-heading'));
  contentChanged('edit', 'clear');
  goToBlock(getFlatBlocks()[0], 0);
}

function moreMenu() {
  const has = isTitlePage(EDITOR.firstElementChild);
  openMenu($('more-btn'), [
    isPhone() ? { label: isPro() ? 'Switch to Simple' : 'Switch to Pro', icon: 'settings', run: () => setMode(isPro() ? 'simple' : 'pro') } : null,
    isPhone() ? { label: 'Scenes, cast and notes', icon: 'list', run: () => togglePanel('nav', true) } : null,
    isPhone() && isPro() ? { label: 'Inspector', icon: 'panel-right', run: () => togglePanel('inspector', true) } : null,
    isPhone() ? { label: 'Theme', icon: 'sun', run: toggleTheme } : null,
    { label: 'New script…', icon: 'plus', run: openScripts },
    { label: 'Open PDF, FDX, Fountain or text…', icon: 'upload', run: openFromComputer },
    { label: 'Write together…', icon: 'users', run: openLive },
    ...(Live.session && !Live.waiting ? [{ label: 'See who changed what', icon: 'history', run: () => WTChanges.show() }] : []),
    { label: 'Review a co-writer’s version…', icon: 'compare', run: reviewFromFile },
    '-',
    { label: 'Find and replace', icon: 'search', hint: modKey + 'F', run: () => { setWorkspace('write'); openFind(); } },
    { label: has ? 'Remove title page' : 'Add title page', icon: 'file-text', run: toggleTitlePage },
    { label: 'Table read', icon: 'voice', run: () => startTableRead() },
    { label: 'Your writing and goal…', icon: 'flag', run: openWriting },
    '-',
    { label: 'Settings', icon: 'settings', run: openSettings },
    { label: 'Keyboard shortcuts', icon: 'keyboard', hint: '?', run: openHelp },
    { label: 'Recovery', icon: 'history', run: openRecovery },
    { label: 'Clear script…', icon: 'trash', danger: true, run: clearScript },
    { label: 'Writing Tools home', icon: 'home', run: () => { location.href = 'index.html'; } }
  ]);
}

// Commands for the palette (Ctrl+K).
function paletteCommands() {
  const c = (title, desc, run, keys) => ({ id: 'cr-' + title, title: title, desc: desc || '', keys: 'courius ' + (keys || ''), run: run });
  const list = [
    c('Export PDF', 'Industry layout, embedded font', () => (isPro() ? openPdfOptions() : downloadPDF()), 'download'),
    c('Export Final Draft', 'FDX file', downloadFDX, 'fdx download'), c('Export Fountain', 'Plain text screenplay', downloadFountain), c('Export Word', 'RTF file', downloadRTF, 'docx rtf'),
    c('Find and Replace', '', () => { setWorkspace('write'); openFind(); }, 'search'), c('Scripts', 'Open, start, rename or delete', openScripts, 'files new'),
    c(isPro() ? 'Switch to Simple mode' : 'Switch to Pro mode', '', () => setMode(isPro() ? 'simple' : 'pro'), 'mode'),
    c('Write', 'Go to the script', () => setWorkspace('write')), c('Board', 'Scene cards and structure', () => setWorkspace('board'), 'cards outline'), c('Reports', 'Scenes, cast, locations', () => setWorkspace('reports'), 'stats breakdown'),
    c('Table Read', 'Hear the script out loud', startTableRead, 'voice speech listen'), c('Focus mode', 'Hide everything but the page', () => setFocusMode(!prefs.focus)), c('Typewriter scrolling', '', () => setTypewriter(!prefs.typewriter)),
    c('Title Page', 'Add or remove', toggleTitlePage), c('Settings', '', openSettings, 'preferences'), c('Keyboard Shortcuts', '', openHelp, 'help'), c('High contrast', 'Theme', () => setTheme('contrast'), 'accessibility theme'), c('Write Together', 'Invite someone, or join them', openLive, 'live share collaborate co-write google drive folder link'), c('Review a Co-writer’s Version', 'Merge changes from a file', reviewFromFile, 'merge compare collaborate'), c('Save to a File', 'Keep a copy on this computer', saveToFile, 'disk backup sync'), c('Your Writing', 'Words and time by day, streak and daily goal', openWriting, 'daily word goal stats statistics streak progress productivity'), c('Copy Sketch Critique Prompt', 'For any AI chat', copyCritiquePrompt)
  ].concat(proCommands().map((x) => c(x[0], x[1], x[2], x[3])));
  TOOL_LIST.forEach((t) => list.push(c(t.label, t.note + ' (' + t.id + ')', () => openSuitePath(t.path), t.id)));
  list.push(c('Twists', 'Bend a trending topic: this, but that', () => openSuitePath('Synax.html#twists'), 'thisbutthat premise topic wikipedia'));
  if (layout) layout.scenes.forEach((s) => { if (s.heading.trim()) list.push(c(s.number + '. ' + WTLayout.upper(s.heading), 'Go to scene', () => { setWorkspace('write'); goToBlock(layout.elements[s.el].node); }, 'scene')); });
  return list;
}
window.WTToolActions = {
  commands: paletteCommands,
  toggleTheme: toggleTheme,
  openTool: openSuitePath,
  ownTrigger: true
};

// ===== Wiring =====

const ACTIONS = {
  nav: () => togglePanel('nav'), inspector: () => togglePanel('inspector'), dual: toggleDualDialogue, note: addNote,
  find: () => ($('find-bar').hidden ? openFind() : closeFind()), undo: undo, redo: redo,
  focus: () => setFocusMode(!prefs.focus), dock: () => setDock(!document.body.hasAttribute('data-dock') || document.body.dataset.workspace !== 'write'),
  'undock-full': () => { setDock(false); setWorkspace('ideas'); }, read: () => startTableRead(),
  rescue: () => download(WTScreenplay.buildFountain(exportDoc()), 'text/plain;charset=utf-8', fileName('fountain')), scripts: openScripts,
  example: openExample, 'open-file': () => openFromComputer()
};
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act && ACTIONS[act.dataset.act]) ACTIONS[act.dataset.act]();
  const ws = e.target.closest('[data-ws]');
  if (ws) setWorkspace(ws.dataset.ws);
  const mode = e.target.closest('[data-mode-set]');
  if (mode) setMode(mode.dataset.modeSet);
});
// Toolbar buttons must not take the caret out of the script.
$('toolbar').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
$('element-bar').addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) { changeElementType(b.dataset.type); swipeTip(); } });
document.querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => toggleStyle(b.dataset.style)));
$('doc-btn').addEventListener('click', openScripts);
$('export-btn').addEventListener('click', exportMenu);
$('more-btn').addEventListener('click', moreMenu);
$('theme-btn').addEventListener('click', toggleTheme);
$('palette-btn').addEventListener('click', () => WTCommandPalette.open());
$('notes-toggle').addEventListener('click', () => { setNotesHidden(!prefs.notesHidden); renderStatus(); });
$('goal-btn').addEventListener('click', () => openWriting());
$('zoom').addEventListener('change', () => { setPref('zoom', $('zoom').value); applyZoom(); });

$('find-bar').addEventListener('submit', (e) => e.preventDefault());
$('find-bar').addEventListener('input', () => runFind(false));
$('find-bar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-find]');
  if (!b) return;
  const d = b.dataset.find;
  if (d === 'close') closeFind(); else if (d === 'replace') replaceOne(); else if (d === 'all') replaceAll(); else stepFind(Number(d));
});
$('find-bar').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  e.preventDefault();
  if (e.target.id === 'replace-query') replaceOne(); else stepFind(e.shiftKey ? -1 : 1);
});

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') || e.target.isContentEditable;
  if (SHEET.open) return;
  const key = String(e.key || '').toLowerCase();
  const take = (fn) => { e.preventDefault(); fn(); };
  if (mod && !e.altKey) {
    if (key === 'f' && !e.shiftKey) take(() => { setWorkspace('write'); openFind(); });
    else if (key === 's') take(saveEverywhere);
    else if (key === 'd') take(toggleTheme);
    else if (key === 'o') take(openScripts);
    else if (key === '.') take(() => setFocusMode(!prefs.focus));
    else if (key === 'z' && !typing) take(e.shiftKey ? redo : undo);
    return;
  }
  if (e.altKey && !mod) {
    const digit = /^Digit([1-8])$/.exec(e.code);
    if (digit) take(() => changeElementType(ELEMENT_TYPES[Number(digit[1]) - 1]));
    else if (e.code === 'KeyD') take(toggleDualDialogue);
    else if (e.code === 'KeyN') take(addNote);
    else if (e.code === 'KeyS') take(() => togglePanel('nav'));
    else if (e.code === 'KeyI') take(() => { if (!isPro()) setMode('pro'); togglePanel('inspector'); });
    else if (e.code === 'KeyZ') take(undo);
    else if (e.code === 'KeyP') take(startTableRead);
    return;
  }
  if (e.key === 'F6') take(() => nextRegion(e.shiftKey ? -1 : 1));
  if (e.key === '?' && !typing) take(openHelp);
  if (e.key === 'Escape') {
    if (!$('find-bar').hidden) take(closeFind);
    else if (Read.on) take(stopRead);
    else if (document.body.dataset.sheet) take(() => { delete document.body.dataset.sheet; applyPanels(); });
    else if (prefs.focus) take(() => setFocusMode(false));
  }
});

// F6 walks between the parts of the window, because Tab belongs to the page.
const REGIONS = ['topbar', 'toolbar', 'nav', 'page', 'inspector', 'board', 'reports', 'tools', 'statusbar'];
function nextRegion(step) {
  const open = REGIONS.map($).filter((n) => n.getClientRects().length);
  let i = open.findIndex((n) => n.contains(document.activeElement));
  if (i < 0) i = step > 0 ? -1 : 0;
  const to = open[(i + step + open.length) % open.length];
  if (to === EDITOR) { EDITOR.focus({ preventScroll: true }); if (!caretBlock()) goToBlock(currentBlock() || getFlatBlocks()[0]); announce('Script'); return; }
  const target = Array.from(to.querySelectorAll('[role="tab"][aria-selected="true"], button, a[href], input, select, textarea, iframe')).find((n) => !n.disabled && n.getClientRects().length);
  if (target) target.focus();
}
// Arrow keys move along any row of tabs.
document.addEventListener('keydown', (e) => {
  const tab = e.target.closest && e.target.closest('[role="tab"]');
  if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  const row = tab.closest('[role="tablist"]');
  const tabs = Array.from(row.querySelectorAll('[role="tab"]'));
  const i = tabs.indexOf(tab);
  const at = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  const label = row.getAttribute('aria-label');
  e.preventDefault();
  tabs[at].click();
  // Some panels redraw their tabs when one is chosen.
  const live = tabs[at].isConnected ? tabs[at] : document.querySelectorAll('[role="tablist"][aria-label="' + label + '"] [role="tab"]')[at];
  if (live) live.focus();
});
// Alt+Up and Alt+Down move the scene that has the focus.
document.addEventListener('keydown', (e) => {
  if (!e.altKey || e.ctrlKey || e.metaKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const item = e.target.closest && e.target.closest('.scene-row[data-scene], .card[data-scene]');
  if (!item || /^TEXTAREA$/.test(e.target.tagName)) return;
  e.preventDefault();
  const list = item.closest('#nav-list, #board');
  const from = Number(item.dataset.scene);
  const to = from + (e.key === 'ArrowDown' ? 1 : -1);
  if (to < 0 || to >= layout.scenes.length) return;
  moveScene(from, to > from ? to + 1 : to);
  if (list.id === 'board') renderBoard(); else renderNav();
  const row = list.querySelector('.scene-row[data-scene="' + to + '"], .card[data-scene="' + to + '"] [data-b="open"]');
  if (row) row.focus();
  announce('Moved to ' + (to + 1) + ' of ' + layout.scenes.length);
});

let selectionFrame = 0;
let spokenType = '';
selectionListeners.push((block) => {
  if (!block || document.activeElement !== EDITOR || block.className === spokenType) return;
  spokenType = block.className;
  announce(DISPLAY_NAMES[spokenType] || '');
});
selectionListeners.push((block) => {
  const type = block ? block.className : '';
  $('element-bar').querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
  $('dual-btn').setAttribute('aria-pressed', String(isDualBlock(block)));
  if (document.activeElement === EDITOR) {
    document.querySelectorAll('[data-style]').forEach((b) => {
      let on = false;
      try { on = document.queryCommandState(b.dataset.style); } catch (_) {}
      b.setAttribute('aria-pressed', String(on));
    });
  }
  if (!selectionFrame) {
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = 0;
      renderStatus();
      markNavScene();
      if (document.body.hasAttribute('data-inspector')) renderInspector();
      if (prefs.typewriter) ensureCaretVisible();
    });
  }
});
function markNavScene() {
  if (navTab !== 'scenes' || !document.body.hasAttribute('data-nav')) return;
  const here = sceneAt(currentBlock());
  $('nav-list').querySelectorAll('.scene-row').forEach((r) => r.classList.toggle('on', Number(r.dataset.scene) === here));
}

let panelTimer = 0;
layoutListeners.push(() => {
  renderStatus();
  clearTimeout(panelTimer);
  panelTimer = setTimeout(() => {
    if (document.body.hasAttribute('data-nav')) renderNav();
    if (document.body.hasAttribute('data-inspector')) renderInspector();
    const ws = document.body.dataset.workspace;
    if (ws === 'board') renderBoard();
    if (ws === 'reports') renderReports();
  }, 120);
});

// Keep the phone toolbar and the boxes above the on-screen keyboard. On an
// iPhone it covers the page, and only the visual viewport knows how much.
if (window.visualViewport) {
  const vv = window.visualViewport;
  const root = document.documentElement.style;
  const fit = () => {
    if (vv.scale > 1.02) return; // zoomed in, not covered
    const covered = window.innerHeight - vv.height > 120;
    document.body.toggleAttribute('data-covered', covered);
    document.body.toggleAttribute('data-keyboard', covered && isPhone());
    if (covered) {
      root.setProperty('--vh', vv.height + 'px');
      root.setProperty('--vt', vv.offsetTop + 'px');
    } else {
      // The stylesheet's own measure follows the browser's bars as they come and go.
      root.removeProperty('--vh');
      root.removeProperty('--vt');
    }
  };
  vv.addEventListener('resize', () => { fit(); if (isPhone() && vv.offsetTop) window.scrollTo(0, 0); setTimeout(ensureCaretVisible, 60); });
  vv.addEventListener('scroll', fit);
  window.addEventListener('resize', fit);
  document.addEventListener('focusout', () => setTimeout(fit, 400));
  fit();
}

// Links from the hub: #new, #new/feature, #script/<id>, #simple, #pro, and
// the workspaces, such as #board or #ideas/synax.
function route() {
  if (routeLive()) return;
  const go = location.hash.match(/^#(new|script|simple|pro)(?:\/([\w-]+))?$/i);
  if (go) {
    const what = go[1].toLowerCase();
    if (what === 'simple' || what === 'pro') setMode(what);
    if (what === 'script' && go[2] !== getActiveDocId() && getDocs().some((d) => d.id === go[2])) switchDoc(go[2]);
    setWorkspace('write');
    if (what === 'new') { if (FORMATS[go[2]]) newScript(go[2]); else openScripts(); }
    return;
  }
  const m = location.hash.match(/^#(write|board|ideas|reports)(?:\/([\w]+))?/i);
  setWorkspace(m ? m[1].toLowerCase() : 'write', m && m[2]);
}
window.addEventListener('hashchange', route);

// Clicking into a docked tool: save first, so a handoff lands on current text.
window.addEventListener('blur', () => { if (saveTimer) saveNow('leaving'); });
window.addEventListener('pagehide', () => { if (saveTimer) saveNow('leaving'); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow('leaving'); });

function boot() {
  onStorageHealth = (full) => { $('storage-alert').hidden = !full; };
  const saved = localStorage.getItem(THEME_KEY);
  const suite = localStorage.getItem('writingtools_theme');
  applyTheme(saved || (window.matchMedia('(prefers-contrast: more)').matches ? 'contrast' : suite === 'light' ? 'light' : 'dark'));
  setPageFont(prefs.pageFont);
  $('palette-kbd').textContent = isMac ? '⌘K' : 'Ctrl K';
  if (localStorage.getItem('writingtools_courius_notes_hidden') === '1' && prefs.notesHidden === false) prefs.notesHidden = true;
  document.body.classList.toggle('notes-hidden', prefs.notesHidden);

  localKnownRevision = parseInt(localStorage.getItem(STORAGE_REV_KEY) || '0', 10) || 0;
  const html = localStorage.getItem(STORAGE_KEY) || '';
  let docs = getDocs();
  if (!docs.length) {
    docs = [{ id: newDocId(), name: 'Untitled Script', auto: true, updatedAt: Date.now() }];
    saveDocs(docs);
    setActiveDocId(docs[0].id);
  } else if (!docs.some((d) => d.id === getActiveDocId())) setActiveDocId(docs[0].id);

  setMode(prefs.mode);
  document.body.toggleAttribute('data-focus', prefs.focus);
  document.body.toggleAttribute('data-typewriter', prefs.typewriter);
  applyZoom();
  loadEditor(html);
  const timer = readJson(TIMER_KEY, null);
  if (timer && Number.isFinite(timer.duration) && timer.duration > 0) Timer.left = Math.round(timer.duration);
  drawTimer();
  route();
  consumeOpenRequest();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => scheduleLayout());
  if (!isPhone() && document.body.dataset.workspace === 'write') {
    const flat = getFlatBlocks();
    if (flat.length < 2) goToBlock(flat[0], 0);
  }
}
