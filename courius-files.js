'use strict';

// Real files. Browsers that allow it (Chrome, Edge) can keep a script saved to
// a file on the computer, in a synced folder if the writer likes, and notice
// when someone else has changed it. Everywhere else, Courius reminds the
// writer to download a copy, because browser storage is not a safe only home.

const Files = { can: typeof window.showSaveFilePicker === 'function', state: 'none', rec: null, offer: null, timer: 0, queue: Promise.resolve() };
const FILE_KINDS = [
  { description: 'Final Draft script', accept: { 'application/xml': ['.fdx'] } },
  { description: 'Fountain script', accept: { 'text/plain': ['.fountain'] } }
];
const FILE_CHIP = $('file-chip');

// File handles can only be kept in IndexedDB.
const FileStore = (() => {
  let opening = null;
  const open = () => opening || (opening = new Promise((resolve, reject) => {
    const req = indexedDB.open('writingtools_courius_files', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'docId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  }));
  const run = async (mode, work) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const req = work(tx.objectStore('files'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return { get: (id) => run('readonly', (s) => s.get(id)), put: (rec) => run('readwrite', (s) => s.put(rec)), remove: (id) => run('readwrite', (s) => s.delete(id)), all: () => run('readonly', (s) => s.getAll()) };
})();

function fileText(kind) { return kind === 'fountain' ? WTScreenplay.buildFountain(exportDoc()) : WTScreenplay.buildFdx(exportDoc()); }
function parseScriptText(text, name) {
  if (/\.fdx$/i.test(name) || /^\s*<\?xml[\s\S]{0,400}<FinalDraft/.test(text)) {
    const xml = new DOMParser().parseFromString(text, 'text/xml');
    return xml.getElementsByTagName('parsererror').length ? null : WTScreenplay.parseFdxDocument(xml);
  }
  return WTScreenplay.parseFountain(text);
}

// ----- The chip beside the save status -----

function setFileState(state) {
  Files.state = state;
  const name = (Files.rec || Files.offer || {}).name || '';
  const text = {
    ok: name, saving: name, offer: 'Save back to ' + name, ask: 'Reconnect ' + name, changed: name + ' changed', missing: 'Cannot find ' + name, error: 'Cannot save ' + name
  }[state];
  FILE_CHIP.hidden = !text;
  if (!text) return;
  FILE_CHIP.dataset.state = state;
  FILE_CHIP.innerHTML = icon(state === 'ok' || state === 'saving' ? 'file-text' : state === 'offer' ? 'download' : 'history') + '<span></span>';
  FILE_CHIP.lastChild.textContent = text;
  FILE_CHIP.title = {
    ok: 'Saved to this file on your computer as you write', saving: 'Saving…', offer: 'Keep the file you opened up to date as you write',
    ask: 'Your browser needs your permission again to save to this file', changed: 'Something else changed this file. Click to choose what to do.',
    missing: 'The file was moved, renamed or deleted', error: 'The file could not be written'
  }[state];
  if (state === 'changed' || state === 'missing' || state === 'error') announce(text);
}

async function loadFileLink() {
  const id = getActiveDocId();
  Files.rec = null;
  if (!Files.offer || Files.offer.docId !== id) Files.offer = null;
  setFileState(Files.offer ? 'offer' : 'none');
  $('copy-alert').hidden = true;
  let rec = null;
  if (Files.can) try { rec = await FileStore.get(id); } catch (_) {}
  if (id !== getActiveDocId()) return;
  if (!rec) { checkCopies(); return; }
  Files.rec = rec;
  const allowed = rec.handle.queryPermission ? await rec.handle.queryPermission({ mode: 'readwrite' }) : 'granted';
  if (Files.rec !== rec) return;
  setFileState(allowed === 'granted' ? 'ok' : 'ask');
  $('copy-alert').hidden = true;
  // Catch the file up if the last session closed before it was written.
  if (allowed === 'granted' && !(await checkOutside()) && Files.rec === rec) writeFile();
}
docListeners.push(loadFileLink);

// ----- Writing -----

async function writeRecord(rec, text, force) {
  // Another tab may have written this file since we last looked.
  const known = await FileStore.get(rec.docId).catch(() => null);
  if (known && known.at > rec.at && known.name === rec.name) { rec.base = known.base; rec.mtime = known.mtime; }
  const file = await rec.handle.getFile();
  if (!force && rec.mtime && file.lastModified !== rec.mtime && (await file.text()) !== rec.base) return 'changed';
  if (rec.base !== text || force) {
    const out = await rec.handle.createWritable();
    await out.write(text);
    await out.close();
    rec.base = text;
  }
  rec.mtime = (await rec.handle.getFile()).lastModified;
  rec.at = Date.now();
  await FileStore.put(rec);
  return 'ok';
}
// One write at a time, always of the text the script had when it was asked.
function writeFile(force) {
  const rec = Files.rec;
  if (!rec || (!force && Files.state !== 'ok' && Files.state !== 'saving')) return Promise.resolve(false);
  clearTimeout(Files.timer);
  Files.timer = 0;
  const text = fileText(rec.kind);
  const show = (s) => { if (Files.rec === rec) setFileState(s); };
  show('saving');
  Files.queue = Files.queue.then(async () => {
    try {
      const result = await writeRecord(rec, text, force);
      show(result);
      if (result === 'ok') markCopied(rec.docId);
      return result === 'ok';
    } catch (err) {
      show(err && err.name === 'NotFoundError' ? 'missing' : err && err.name === 'NotAllowedError' ? 'ask' : 'error');
      return false;
    }
  });
  return Files.queue;
}
saveListeners.push((reason) => {
  checkCopies();
  if (!Files.rec || !['ok', 'saving'].includes(Files.state)) return;
  // Leaving this script or this page: write before the page moves on.
  if (reason === 'doc-switch' || reason === 'leaving') { writeFile(); return; }
  clearTimeout(Files.timer);
  Files.timer = setTimeout(() => writeFile(), 1500);
});

async function linkFile(handle) {
  const id = getActiveDocId();
  const rec = { docId: id, handle: handle, name: handle.name, kind: /\.(fountain|spmd|txt|md)$/i.test(handle.name) ? 'fountain' : 'fdx', base: '', mtime: 0, at: 0 };
  Files.rec = rec;
  Files.offer = null;
  const ok = await writeFile(true);
  if (ok) {
    $('copy-alert').hidden = true;
    if (navigator.storage && navigator.storage.persist && !/Firefox/.test(navigator.userAgent)) navigator.storage.persist().catch(() => {});
    say('Saving to ' + rec.name + ' as you write', 'success');
  } else say('Courius could not write to ' + rec.name + '.', 'error');
}
async function saveToFile() {
  if (!Files.can) { downloadFDX(); return; }
  let handle;
  try { handle = await window.showSaveFilePicker({ id: 'courius', suggestedName: fileName('fdx'), types: FILE_KINDS }); } catch (_) { return; }
  await linkFile(handle);
}
// Writing over a file another app made.
async function saveBack() {
  const offer = Files.offer;
  if (/\.fdx$/i.test(offer.name)) {
    const go = await ask({ title: 'Keep ' + offer.name + ' up to date?', text: 'Courius writes the script, notes, scene numbers, colors and revision marks. Anything else Final Draft keeps in this file, such as tags, macros and its own settings, would be lost. To keep the original, cancel and choose Save to a file in the Export menu.', ok: 'Save to this file' });
    if (!go || Files.offer !== offer) return;
  }
  const allowed = offer.handle.requestPermission ? await offer.handle.requestPermission({ mode: 'readwrite' }).catch(() => 'denied') : 'granted';
  if (allowed === 'granted') linkFile(offer.handle);
}
// A file already tied to a script opens that script again.
async function openLinked(handle) {
  if (!handle || !handle.isSameEntry) return false;
  let recs = [];
  try { recs = await FileStore.all(); } catch (_) {}
  for (const rec of recs) {
    if (!getDocs().some((d) => d.id === rec.docId) || !(await rec.handle.isSameEntry(handle).catch(() => false))) continue;
    if (rec.docId === getActiveDocId()) { setWorkspace('write'); if (Files.state === 'ok') await checkOutside(); return true; }
    if (!switchDoc(rec.docId)) return true;
    setWorkspace('write');
    return true;
  }
  return false;
}
async function unlinkFile() {
  const rec = Files.rec;
  if (!rec) return;
  await FileStore.remove(rec.docId).catch(() => {});
  Files.rec = null;
  setFileState('none');
  checkCopies();
  say('Courius will leave ' + rec.name + ' as it is now.');
}
async function reconnectFile() {
  const rec = Files.rec;
  const got = await rec.handle.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
  if (got !== 'granted' || Files.rec !== rec) return;
  setFileState('ok');
  if (!(await checkOutside())) writeFile();
}

// ----- Someone else changed the file -----

async function checkOutside() {
  const rec = Files.rec;
  if (!rec || Files.state !== 'ok') return false;
  try {
    const file = await rec.handle.getFile();
    if (!rec.mtime || file.lastModified === rec.mtime) return false;
    if ((await file.text()) === rec.base) { rec.mtime = file.lastModified; return false; }
    if (Files.rec !== rec) return false;
    setFileState('changed');
    return true;
  } catch (err) {
    if (Files.rec === rec) setFileState(err && err.name === 'NotFoundError' ? 'missing' : 'ask');
    return true;
  }
}
window.addEventListener('focus', () => { checkOutside(); });

async function reviewFile() {
  const rec = Files.rec;
  let doc = null;
  let file = null;
  let text = '';
  try { file = await rec.handle.getFile(); text = await file.text(); doc = parseScriptText(text, rec.name); } catch (_) {}
  if (!doc || !doc.elements.length) { say(rec.name + ' does not hold a script Courius can read.', 'error'); return; }
  const base = rec.base ? parseScriptText(rec.base, rec.name) : null;
  startReview(rec.name, docToHtml(doc), {
    baseHtml: base ? docToHtml(base) : '',
    done: () => {
      if (Files.rec !== rec) return;
      // What was reviewed is now the known copy. If the file has changed again
      // since, the write stops and asks again.
      rec.base = text;
      rec.mtime = file.lastModified;
      rec.at = Date.now();
      setFileState('ok');
      writeFile();
    }
  });
}

FILE_CHIP.addEventListener('click', () => {
  const s = Files.state;
  if (s === 'offer') { saveBack(); return; }
  if (s === 'ask') { reconnectFile(); return; }
  const rec = Files.rec;
  openMenu(FILE_CHIP, [
    s === 'changed' ? { label: 'Review what changed', icon: 'check', run: reviewFile } : null,
    s === 'changed' ? { label: 'Replace the file with this script', icon: 'upload', run: () => writeFile(true) } : null,
    s === 'missing' || s === 'error' ? { label: 'Try again', icon: 'history', run: () => writeFile(true) } : null,
    s === 'ok' ? { label: 'Save now', icon: 'check', hint: modKey + 'S', run: () => writeFile().then((ok) => { if (ok) say('Saved to ' + rec.name, 'success'); }) } : null,
    { label: 'Save to a different file…', icon: 'download', run: saveToFile },
    { label: 'Stop saving to this file', icon: 'x', run: unlinkFile }
  ]);
});

// Ctrl+S: everywhere the script is kept.
async function saveEverywhere() {
  if (saveNow('manual-save') !== 'ok') return;
  if (Files.rec && Files.state === 'ok') { if (await writeFile()) say('Saved to ' + Files.rec.name, 'success'); return; }
  say('Saved in this browser', 'success');
}

// ----- Opening -----

async function openFromComputer() {
  if (typeof window.showOpenFilePicker !== 'function') { $('file-input').click(); return; }
  let handles;
  try {
    handles = await window.showOpenFilePicker({ id: 'courius', types: [{ description: 'Scripts', accept: { 'application/xml': ['.fdx'], 'application/pdf': ['.pdf'], 'text/plain': ['.fountain', '.txt', '.md', '.spmd'] } }] });
  } catch (_) { return; }
  importFile(await handles[0].getFile(), handles[0]);
}
// Scripts double-clicked on the desktop, once Courius is installed as an app.
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (params) => {
    if (params.files && params.files.length) importFile(await params.files[0].getFile(), params.files[0]);
  });
}
function offerFile(handle) {
  if (!Files.can || !handle || !/\.(fdx|fountain)$/i.test(handle.name)) return;
  Files.offer = { docId: getActiveDocId(), handle: handle, name: handle.name };
  if (!Files.rec) setFileState('offer');
}

// ----- Is this script safe? -----

function markCopied(id) {
  const docs = getDocs();
  const doc = docs.find((d) => d.id === (id || getActiveDocId()));
  if (!doc) return;
  doc.copiedAt = Date.now();
  saveDocs(docs);
  if (doc.id === getActiveDocId()) $('copy-alert').hidden = true;
}
// Exporting is how versions get sent to people, so a draft is kept to compare
// their reply against.
function markShared() {
  markCopied();
  autoDraft(true, 'When you exported it');
}
const isSafari = /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);
const DAY = 86400000;
function checkCopies() {
  const bar = $('copy-alert');
  const doc = getActiveDoc();
  if (!doc || Files.rec || !bar.hidden) return;
  const started = Number((doc.id.match(/^doc_(\d{12,})/) || [])[1]) || 0;
  const safe = Math.max(doc.copiedAt || 0, Number(localStorage.getItem('writingtools_last_backup_v1')) || 0, started);
  const wait = isSafari ? 2 * DAY : 5 * DAY;
  if (Date.now() - safe < wait || (doc.updatedAt || 0) <= safe || Date.now() < (prefs.copySnooze || 0)) return;
  if (!layout || layout.pages.length < 2) return;
  const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  bar.querySelector('span').textContent = isSafari && !installed
    ? 'This script exists only in Safari, which can clear a site’s data after about a week without a visit. Keep a copy somewhere else.'
    : 'This script exists only in this browser. Clearing its data would erase it, so keep a copy somewhere else.';
  bar.querySelector('[data-act="keep-copy"]').textContent = Files.can ? 'Save to a file' : 'Download a copy';
  bar.hidden = false;
}
Object.assign(ACTIONS, {
  'keep-copy': saveToFile,
  'copy-later': () => { setPref('copySnooze', Date.now() + 3 * DAY); $('copy-alert').hidden = true; }
});
