'use strict';

// Courius storage. The ACTIVE script always lives in STORAGE_KEY so handoffs
// from other tools, cross-tab sync and the hub keep working; every other
// script is parked under its own key and listed in DOCS_INDEX_KEY. Named
// drafts go to IndexedDB, which has room for them.

const STORAGE_KEY = 'writingtools_courius_storage';
const STORAGE_REV_KEY = 'writingtools_courius_revision_v1';
const STORAGE_SNAPSHOTS_KEY = 'writingtools_courius_snapshots_v1';
const DOCS_INDEX_KEY = 'writingtools_courius_docs_v1';
const ACTIVE_DOC_KEY = 'writingtools_courius_active_doc_v1';
const DOC_CONTENT_PREFIX = 'writingtools_courius_doc_';
const OPEN_REQUEST_KEY = 'writingtools_courius_open_request_v1';
const UPDATED_AT_KEY = 'writingtools_courius_updated_at';
const PREFS_KEY = 'writingtools_courius_prefs_v1';

const COURIUS_TAB_ID = 'courius-' + Math.random().toString(36).slice(2, 10);
let localKnownRevision = 0;

// --- Safe writes ---------------------------------------------------------------
// localStorage holds about five million characters for the whole suite. When
// it fills up, parked scripts are compressed and then old recovery copies are
// dropped before any script is refused.
let storageFull = false;
function safeSet(key, value) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      localStorage.setItem(key, value);
      if (storageFull) { storageFull = false; onStorageHealth(false); }
      return true;
    } catch (_) {
      if (attempt === 0 && WTPack.makeRoom(localStorage)) continue;
      const snaps = key === STORAGE_SNAPSHOTS_KEY ? [] : getSnapshotList();
      if (!snaps.length) break;
      try {
        const keep = snaps.slice(0, Math.floor(snaps.length / 2));
        if (keep.length) localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify(keep));
        else localStorage.removeItem(STORAGE_SNAPSHOTS_KEY);
      } catch (__) { break; }
    }
  }
  if (key !== STORAGE_SNAPSHOTS_KEY) { storageFull = true; onStorageHealth(true); }
  return false;
}
let onStorageHealth = () => {};

function readJson(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    return parsed == null ? fallback : parsed;
  } catch (_) {
    return fallback;
  }
}

// --- Preferences ------------------------------------------------------------------
const DEFAULT_PREFS = {
  mode: 'simple',        // simple | pro
  nav: null,             // panel open? null = the mode's default
  inspector: null,
  zoom: 'fit',
  view: 'pages',         // pages | flow
  focus: false,
  typewriter: false,
  capitals: true,        // first letter of a sentence
  smartQuotes: false,
  notesHidden: false,
  goal: 0,
  pageFont: 'courier',   // courier | legible, on screen only
  copySnooze: 0,
  shortcuts: '',
  coName: '',            // the name co-writers see
  liveRelays: [],        // introduction servers for live links; empty = the built-in list
  voices: {}
};
let prefs = Object.assign({}, DEFAULT_PREFS, readJson(PREFS_KEY, {}));
function setPref(key, value) {
  prefs[key] = value;
  safeSet(PREFS_KEY, JSON.stringify(prefs));
}

// --- Script index --------------------------------------------------------------------
function getDocs() {
  const docs = readJson(DOCS_INDEX_KEY, []);
  return Array.isArray(docs) ? docs : [];
}
function saveDocs(docs) { return safeSet(DOCS_INDEX_KEY, JSON.stringify(docs)); }
function getActiveDocId() { return localStorage.getItem(ACTIVE_DOC_KEY) || ''; }
function setActiveDocId(id) { safeSet(ACTIVE_DOC_KEY, String(id || '')); }
function getActiveDoc() { return getDocs().find((d) => d.id === getActiveDocId()) || null; }
function newDocId() { return 'doc_' + Date.now() + '_' + Math.floor(Math.random() * 100000); }
// Read and write parked scripts only through these: they may be compressed.
function getDocContent(id) { return WTPack.unpack(localStorage.getItem(DOC_CONTENT_PREFIX + id) || ''); }
function setDocContent(id, html) {
  const text = String(html || '');
  return safeSet(DOC_CONTENT_PREFIX + id, WTPack.parked(localStorage, text)) || safeSet(DOC_CONTENT_PREFIX + id, WTPack.pack(text));
}
function removeDocContent(id) { localStorage.removeItem(DOC_CONTENT_PREFIX + id); }

function defaultDocName() {
  const base = 'Untitled Script';
  const taken = new Set(getDocs().map((d) => String(d.name || '').trim()));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(base + ' ' + n)) n += 1;
  return base + ' ' + n;
}

// Settings that belong to one script rather than to the app.
const DEFAULT_DOC_SETTINGS = {
  paper: 'letter',
  autoContd: true,
  sceneNumbers: false,
  boldHeadings: false,
  numbersLocked: false,
  pagesLocked: false,
  revision: 0,           // active revision level, 0 = not revising
  topRevision: 0,        // highest level ever used
  header: '',
  watermark: '',
  beats: [],             // board cards that are not scenes yet
  target: 0,             // target length in pages
  template: ''
};
let settingsCache = null;
let settingsFor = '';
function docSettings() {
  const id = getActiveDocId();
  if (!settingsCache || settingsFor !== id) {
    const doc = getActiveDoc();
    settingsCache = Object.assign({}, DEFAULT_DOC_SETTINGS, doc && doc.pro);
    settingsFor = id;
  }
  return settingsCache;
}
let onDocSettings = () => {};
function setDocSettings(patch) {
  const next = Object.assign(docSettings(), patch);
  const docs = getDocs();
  const doc = docs.find((d) => d.id === getActiveDocId());
  if (doc) {
    doc.pro = next;
    saveDocs(docs);
  }
  onDocSettings(patch);
}
function forgetSettings() { settingsCache = null; }

// --- Recovery snapshots -----------------------------------------------------------------
const SNAPSHOT_LIMIT = 20;
const SNAPSHOT_CHARS = 600000; // as stored, which is several times what it holds
function getSnapshotList() {
  const list = readJson(STORAGE_SNAPSHOTS_KEY, []);
  return Array.isArray(list) ? list : [];
}
function saveRecoverySnapshot(html, reason, meta) {
  const payload = String(html || '').trim();
  if (!payload) return false;
  const snaps = getSnapshotList();
  snaps.unshift({
    id: 'snap_' + Date.now() + '_' + Math.floor(Math.random() * 100000),
    at: new Date().toISOString(),
    reason: String(reason || 'autosave'),
    sourceTab: COURIUS_TAB_ID,
    meta: meta && typeof meta === 'object' ? meta : {},
    payload: WTPack.pack(payload)
  });
  let total = 0;
  const keep = snaps.slice(0, SNAPSHOT_LIMIT).filter((s, i) => {
    total += String(s.payload || '').length;
    return i === 0 || total <= SNAPSHOT_CHARS;
  });
  while (keep.length) {
    if (safeSet(STORAGE_SNAPSHOTS_KEY, JSON.stringify(keep))) return true;
    keep.pop();
  }
  return false;
}

// --- Saving the active script ----------------------------------------------------------------
// 'ok' | 'conflict' (another tab saved something newer) | 'full'
function persistActive(html, reason) {
  const next = String(html || '');
  const currentRev = parseInt(localStorage.getItem(STORAGE_REV_KEY) || '0', 10) || 0;
  const stored = localStorage.getItem(STORAGE_KEY) || '';
  if (currentRev > localKnownRevision && stored.trim() !== next.trim()) {
    saveRecoverySnapshot(next, 'save-conflict', { reason: reason, baseRevision: localKnownRevision, remoteRevision: currentRev });
    return 'conflict';
  }
  if (!safeSet(STORAGE_KEY, next)) return 'full';
  const rev = Math.max(currentRev, localKnownRevision) + 1;
  safeSet(STORAGE_REV_KEY, String(rev));
  safeSet(UPDATED_AT_KEY, String(Date.now()));
  localKnownRevision = rev;
  return 'ok';
}

function claimActiveBuffer(html) {
  const ok = safeSet(STORAGE_KEY, String(html || ''));
  const rev = (parseInt(localStorage.getItem(STORAGE_REV_KEY) || '0', 10) || 0) + 1;
  safeSet(STORAGE_REV_KEY, String(rev));
  safeSet(UPDATED_AT_KEY, String(Date.now()));
  localKnownRevision = rev;
  return ok;
}
