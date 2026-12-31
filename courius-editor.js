'use strict';

// The Courius script editor: a contenteditable page whose blocks are plain
// <div class="{element}"> lines. The DOM is the document. Everything the app
// adds for display (page gaps, scene numbers, the active line) is a transient
// attribute or lives in the #sheets layer, and never reaches storage.

const EDITOR = document.getElementById('page');
const MAIN = document.getElementById('editor-container');
const DESK = document.getElementById('desk');
const SHEETS = document.getElementById('sheets');
const STATUS = document.getElementById('save-status');
const DROPDOWN = document.getElementById('autocomplete-dropdown');

const ELEMENT_CYCLE = ['scene-heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition'];
const ELEMENT_TYPES = ELEMENT_CYCLE.concat(['shot', 'act']);
const SPEECH_TYPES = ['character', 'parenthetical', 'dialogue'];
const UPPER_TYPES = ['scene-heading', 'character', 'transition', 'shot', 'act'];
const NEXT_ELEMENT = {
  'scene-heading': 'action', 'action': 'action', 'character': 'dialogue', 'parenthetical': 'dialogue',
  'dialogue': 'action', 'transition': 'scene-heading', 'shot': 'action', 'act': 'scene-heading'
};
const DISPLAY_NAMES = {
  'scene-heading': 'Scene Heading', 'action': 'Action', 'character': 'Character', 'dialogue': 'Dialogue',
  'parenthetical': 'Parenthetical', 'transition': 'Transition', 'shot': 'Shot', 'act': 'Act'
};
// Attributes that are part of the script. Anything else is dropped on load.
const BLOCK_ATTRS = ['data-note', 'data-note-color', 'data-syn', 'data-color', 'data-status', 'data-num', 'data-omit',
  'data-bd', 'data-alts', 'data-alt', 'data-rev', 'data-rev-from', 'data-lp', 'data-lo', 'data-brk'];

const LINE = 16;       // px per script line at 100%
const PAGE_GAP = 28;   // px between sheets

const isMac = /Mac|iP(hone|ad|od)/.test(navigator.platform || '');

function escapeHtml(text) {
  return String(text == null ? '' : text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function say(message, kind) {
  if (window.WTToast && typeof window.WTToast.notify === 'function') window.WTToast.notify(message, kind || 'info');
  else STATUS.textContent = message;
}

// Speaks to screen readers without showing anything.
let announceTimer = 0;
function announce(text, delay) {
  const live = document.getElementById('sr-live');
  clearTimeout(announceTimer);
  live.textContent = '';
  if (text) announceTimer = setTimeout(() => { live.textContent = text; }, delay || 80);
}

// ===== Reading blocks =====

function isTitlePage(node) { return !!(node && node.classList && node.classList.contains('title-page-container')); }
function isMarker(node) { return !!(node && node.classList && node.classList.contains('courius-import-marker')); }
function isDualWrapper(node) { return !!(node && node.classList && node.classList.contains('dual-dialogue')); }
function isDualBlock(block) { return !!(block && block.parentElement && block.parentElement.classList.contains('dual-col')); }

// The line that holds `node`: a direct child of the page, a line inside a
// dual-dialogue column, or the title page. Null when outside the script.
function getBlock(node) {
  let n = node && node.nodeType === 3 ? node.parentNode : node;
  if (!n || n === EDITOR || !EDITOR.contains(n)) return null;
  while (n.parentElement && n.parentElement !== EDITOR && !n.parentElement.classList.contains('dual-col')) n = n.parentElement;
  return n;
}

// Every script line in reading order, dual columns flattened left to right.
function getFlatBlocks() {
  const out = [];
  Array.from(EDITOR.children).forEach((node) => {
    if (isTitlePage(node) || isMarker(node)) return;
    if (isDualWrapper(node)) node.querySelectorAll(':scope > .dual-col > div').forEach((line) => out.push(line));
    else out.push(node);
  });
  return out;
}

// The text of a line with its bold/italic/underline, as [{ text, b, i, u }].
// Skips the grey autocomplete ghost.
function blockRuns(block) {
  const first = block.firstChild;
  if (first && first.nodeType === 3 && !first.nextSibling) return first.data ? [{ text: first.data, b: false, i: false, u: false }] : [];
  const runs = [];
  const push = (text, st) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && last.b === st.b && last.i === st.i && last.u === st.u) last.text += text;
    else runs.push({ text: text, b: st.b, i: st.i, u: st.u });
  };
  const walk = (node, st) => {
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) { push(n.data, st); return; }
      if (n.nodeType !== 1 || n.classList.contains('suggestion')) return;
      if (n.tagName === 'BR') { push('\n', st); return; }
      const tag = n.tagName;
      walk(n, {
        b: st.b || tag === 'B' || tag === 'STRONG',
        i: st.i || tag === 'I' || tag === 'EM',
        u: st.u || tag === 'U'
      });
    });
  };
  walk(block, { b: false, i: false, u: false });
  // A trailing <br> only props the line open.
  const last = runs[runs.length - 1];
  if (last && /\n$/.test(last.text)) {
    last.text = last.text.slice(0, -1);
    if (!last.text) runs.pop();
  }
  return runs;
}

function getPureText(block) {
  return blockRuns(block).map((r) => r.text).join('').replace(/\u00a0/g, ' ');
}

function ghostOf(block) { return block ? block.querySelector('.suggestion') : null; }
function clearGhost(block) {
  const ghost = ghostOf(block);
  if (!ghost) return;
  ghost.remove();
  if (!block.childNodes.length) block.innerHTML = '<br>';
}

// ===== Caret =====

// Where text offset `offset` sits in the DOM, ignoring ghosts.
function locate(block, offset) {
  let left = offset;
  let lastText = null;
  let found = null;
  const walk = (node) => {
    for (let i = 0; i < node.childNodes.length && !found; i += 1) {
      const n = node.childNodes[i];
      if (n.nodeType === 3) {
        if (left <= n.data.length) { found = { node: n, offset: left }; return; }
        left -= n.data.length;
        lastText = n;
      } else if (n.nodeType === 1 && !n.classList.contains('suggestion')) {
        if (n.tagName === 'BR') {
          if (left === 0) { found = { node: node, offset: i }; return; }
          left -= 1;
        } else walk(n);
      }
    }
  };
  walk(block);
  if (found) return found;
  return lastText ? { node: lastText, offset: lastText.data.length } : { node: block, offset: 0 };
}

function offsetIn(block, node, offset) {
  const range = document.createRange();
  range.setStart(block, 0);
  try { range.setEnd(node, offset); } catch (_) { return 0; }
  const box = document.createElement('div');
  box.appendChild(range.cloneContents());
  box.querySelectorAll('.suggestion').forEach((n) => n.remove());
  let n = 0;
  const walk = (el) => el.childNodes.forEach((c) => {
    if (c.nodeType === 3) n += c.data.length;
    else if (c.tagName === 'BR') n += 1;
    else walk(c);
  });
  walk(box);
  return n;
}

function setCaret(block, offset, endOffset) {
  if (!block) return;
  const at = locate(block, Math.max(0, offset));
  const range = document.createRange();
  range.setStart(at.node, at.offset);
  if (endOffset != null) {
    const to = locate(block, endOffset);
    range.setEnd(to.node, to.offset);
  } else range.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}
function placeCaretAtEnd(block) { setCaret(block, getPureText(block).length); }

function caretBlock() {
  const sel = window.getSelection();
  const block = sel.rangeCount ? getBlock(sel.focusNode) : null;
  return block && !isTitlePage(block) && !isMarker(block) && !isDualWrapper(block) ? block : null;
}
function caretOffset(block) {
  const sel = window.getSelection();
  return sel.rangeCount && block.contains(sel.focusNode) ? offsetIn(block, sel.focusNode, sel.focusOffset) : 0;
}
// The line the writer is on, even while focus is in a side panel.
let lastFocusedBlock = null;
function currentBlock() {
  const live = document.activeElement === EDITOR ? caretBlock() : null;
  if (live) return live;
  return lastFocusedBlock && EDITOR.contains(lastFocusedBlock) ? lastFocusedBlock : null;
}

function goToBlock(block, offset) {
  if (!block || !EDITOR.contains(block)) return;
  EDITOR.focus({ preventScroll: true });
  setCaret(block, offset == null ? getPureText(block).length : offset);
  lastFocusedBlock = block;
  const r = block.getBoundingClientRect();
  const m = MAIN.getBoundingClientRect();
  MAIN.scrollTop += r.top - m.top - m.height * 0.3;
  onSelection();
}

function ensureCaretVisible() {
  const sel = window.getSelection();
  if (!sel.rangeCount || document.activeElement !== EDITOR) return;
  const block = getBlock(sel.focusNode);
  if (!block) return;
  let r = sel.getRangeAt(0).getBoundingClientRect();
  if (!r.height) r = block.getBoundingClientRect();
  const m = MAIN.getBoundingClientRect();
  if (prefs.typewriter) {
    MAIN.scrollTop += r.top - (m.top + m.height * 0.42);
    return;
  }
  const low = m.bottom - Math.min(90, m.height * 0.2);
  const high = m.top + 24;
  if (r.bottom > low) MAIN.scrollTop += r.bottom - low;
  else if (r.top < high) MAIN.scrollTop -= high - r.top;
}

// ===== Building blocks =====

function fillRuns(block, runs) {
  block.textContent = '';
  (runs || []).forEach((r) => {
    if (!r.text) return;
    let host = block;
    [['b', 'b'], ['i', 'i'], ['u', 'u']].forEach(([key, tag]) => {
      if (!r[key]) return;
      const wrap = document.createElement(tag);
      host.appendChild(wrap);
      host = wrap;
    });
    String(r.text).split('\n').forEach((part, i) => {
      if (i) host.appendChild(document.createElement('br'));
      if (part) host.appendChild(document.createTextNode(part));
    });
  });
  if (!block.textContent) block.innerHTML = '<br>';
  else if (/\n$/.test(runs[runs.length - 1].text)) block.appendChild(document.createElement('br'));
}

const FIELD_ATTRS = {
  num: 'data-num', syn: 'data-syn', color: 'data-color', status: 'data-status',
  note: 'data-note', noteColor: 'data-note-color', rev: 'data-rev', revFrom: 'data-rev-from'
};
function buildBlock(el) {
  const div = document.createElement('div');
  div.className = ELEMENT_TYPES.includes(el.type) ? el.type : 'action';
  let runs = el.runs && el.runs.length ? el.runs : [{ text: String(el.text || '') }];
  if (div.className === 'parenthetical' && !/^\s*\(/.test(el.text || '')) {
    runs = [{ text: '(' }].concat(runs, [{ text: ')' }]);
  }
  fillRuns(div, runs);
  Object.keys(FIELD_ATTRS).forEach((key) => { if (el[key]) div.setAttribute(FIELD_ATTRS[key], el[key]); });
  if (el.omit) div.setAttribute('data-omit', '1');
  if (el.pageBreak) div.setAttribute('data-brk', '1');
  return div;
}

function buildDualWrapper() {
  const wrapper = document.createElement('div');
  wrapper.className = 'dual-dialogue';
  for (let i = 0; i < 2; i += 1) wrapper.appendChild(Object.assign(document.createElement('div'), { className: 'dual-col' }));
  return wrapper;
}

const TITLE_FIELDS = [
  ['title', 'tp-title', 'TITLE'], ['credit', 'tp-by', 'Written by'], ['author', 'tp-author', 'Author Name'],
  ['contact', 'tp-contact', 'Contact Info'], ['draft', 'tp-draft', 'Draft date']
];
function buildTitlePage(values) {
  const v = values || {};
  const tp = document.createElement('div');
  tp.className = 'title-page-container';
  tp.contentEditable = 'false';
  TITLE_FIELDS.forEach(([key, cls, label]) => {
    const field = document.createElement('div');
    field.className = cls;
    field.contentEditable = 'true';
    field.setAttribute('data-placeholder', label);
    field.setAttribute('aria-label', label);
    const text = v[key] == null && key === 'credit' ? 'Written by' : String(v[key] || '');
    text.split('\n').forEach((line, i) => {
      if (i) field.appendChild(document.createElement('br'));
      if (line) field.appendChild(document.createTextNode(line));
    });
    tp.appendChild(field);
  });
  return tp;
}
function fieldText(node) {
  if (!node) return '';
  let out = '';
  const walk = (el) => el.childNodes.forEach((c) => {
    if (c.nodeType === 3) out += c.data;
    else if (c.tagName === 'BR') out += '\n';
    else { if (/^(DIV|P)$/.test(c.tagName) && out && !/\n$/.test(out)) out += '\n'; walk(c); }
  });
  walk(node);
  return out.replace(/\u00a0/g, ' ').trim();
}
// Older scripts saved the placeholder words as if they were real text.
function readTitlePage(tp) {
  const out = {};
  if (!tp) return out;
  TITLE_FIELDS.forEach(([key, cls, label]) => {
    const text = fieldText(tp.querySelector('.' + cls));
    if (text && text !== label) out[key] = text;
    else if (key === 'credit' && text) out[key] = text;
  });
  return out;
}
function collectTitlePage() { return readTitlePage(EDITOR.querySelector(':scope > .title-page-container')); }

function buildMarker(source, stamp) {
  const div = document.createElement('div');
  div.className = 'courius-import-marker';
  div.contentEditable = 'false';
  const badge = document.createElement('span');
  badge.className = 'context-source-badge';
  badge.textContent = String(source || 'import');
  badge.title = String(stamp || '');
  div.appendChild(badge);
  return div;
}

// ===== Loading saved or handed-off HTML =====
// Parsed in an inert document, then rebuilt from known parts only, so nothing
// a page or an old draft contains can run or leak styling into the script.
function parseScriptHtml(html) {
  const body = new DOMParser().parseFromString('<body>' + String(html || '') + '</body>', 'text/html').body;
  const out = document.createDocumentFragment();
  const known = (node) => Array.from(node.classList || []).find((c) => ELEMENT_TYPES.includes(c));
  const line = (node, fallback) => {
    const type = known(node) || fallback || 'action';
    const div = document.createElement('div');
    div.className = type;
    fillRuns(div, blockRuns(node).map((r) => Object.assign(r, { text: r.text.replace(/\u00a0/g, ' ') })));
    BLOCK_ATTRS.forEach((name) => { if (node.hasAttribute(name)) div.setAttribute(name, node.getAttribute(name)); });
    return div;
  };
  const visit = (node, into) => {
    if (node.nodeType === 3) {
      if (node.data.trim()) into.appendChild(buildBlock({ type: 'action', text: node.data.trim() }));
      return;
    }
    if (node.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|EMBED|SVG|MATH|LINK|META|FORM)$/i.test(node.tagName)) return;
    if (node.classList.contains('title-page-container')) {
      if (!out.querySelector('.title-page-container')) out.prepend(buildTitlePage(readTitlePage(node)));
      return;
    }
    if (node.classList.contains('courius-import-marker') || node.classList.contains('snapshot-marker')) {
      const badge = node.querySelector('.context-source-badge');
      const meta = node.querySelector('.context-source-meta');
      into.appendChild(buildMarker(badge ? badge.textContent : 'import', meta ? meta.textContent : ''));
      return;
    }
    if (node.classList.contains('dual-dialogue')) {
      const wrapper = buildDualWrapper();
      const cols = Array.from(node.querySelectorAll('.dual-col')).slice(0, 2);
      cols.forEach((col, i) => Array.from(col.children).forEach((l) => wrapper.children[i].appendChild(line(l, 'dialogue'))));
      if (wrapper.children[0].children.length && wrapper.children[1].children.length) into.appendChild(wrapper);
      else wrapper.querySelectorAll('.dual-col > div').forEach((l) => into.appendChild(l));
      return;
    }
    if (!known(node) && node.querySelector('div,p')) {
      Array.from(node.childNodes).forEach((c) => visit(c, into));
      return;
    }
    const legacy = !known(node) || known(node) === 'action' ? node.textContent.trim().match(/^---\s+(.+?)\s+·\s+(.+?)\s+---$/) : null;
    if (legacy) { into.appendChild(buildMarker(legacy[1], legacy[2])); return; }
    if (node.tagName === 'BR') return;
    into.appendChild(line(node));
  };
  Array.from(body.childNodes).forEach((n) => visit(n, out));
  return out;
}

// ===== Change tracking =====
// Reading thousands of lines on every keystroke would be slow, so each line's
// parsed form and HTML are cached until a mutation touches it.
let htmlCache = new WeakMap();
let elementCache = new WeakMap();
const lastText = new WeakMap();
const dirtyLines = new Set();

function touch(node) {
  if (!node || node === EDITOR || !EDITOR.contains(node)) return;
  let top = node.nodeType === 3 ? node.parentNode : node;
  while (top && top.parentElement !== EDITOR) top = top.parentElement;
  if (!top) return;
  htmlCache.delete(top);
  const block = getBlock(node);
  if (isDualWrapper(block)) {
    block.querySelectorAll('.dual-col > div').forEach((l) => { elementCache.delete(l); dirtyLines.add(l); });
  } else if (block) {
    elementCache.delete(block);
    dirtyLines.add(block);
  }
}
function absorb(records) {
  records.forEach((r) => {
    if (r.type === 'childList') r.addedNodes.forEach(touch);
    touch(r.target);
  });
}
const observer = new MutationObserver((records) => absorb(records));
observer.observe(EDITOR, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: BLOCK_ATTRS.concat(['class']) });
function flushMutations() { absorb(observer.takeRecords()); }

function readElement(node) {
  let el = elementCache.get(node);
  if (el) return el;
  const runs = blockRuns(node);
  el = { type: node.className, text: runs.map((r) => r.text).join('').replace(/\u00a0/g, ' '), node: node };
  if (runs.some((r) => r.b || r.i || r.u)) el.runs = runs.map((r) => Object.assign(r, { text: r.text.replace(/\u00a0/g, ' ') }));
  const get = (name) => node.getAttribute(name) || '';
  Object.keys(FIELD_ATTRS).forEach((key) => { if (node.hasAttribute(FIELD_ATTRS[key])) el[key] = get(FIELD_ATTRS[key]); });
  if (el.rev) {
    el.rev = Number(el.rev) || 0;
    el.revRanges = WTLayout.changedRanges(node.hasAttribute('data-rev-from') ? get('data-rev-from') : null, el.text);
  }
  if (node.hasAttribute('data-omit')) el.omit = true;
  if (node.hasAttribute('data-brk')) el.pageBreak = true;
  if (node.hasAttribute('data-lp')) el.lock = { label: get('data-lp'), offset: Number(get('data-lo')) || 0 };
  if (el.omit) {
    // The heading stays in the script; the page shows OMITTED in its place.
    el.realText = el.text;
    el.text = 'OMITTED';
    delete el.runs;
  }
  elementCache.set(node, el);
  return el;
}

function readElements() {
  flushMutations();
  const out = [];
  let dual = 0;
  let skipping = false;
  Array.from(EDITOR.children).forEach((node) => {
    if (isTitlePage(node) || isMarker(node)) return;
    if (isDualWrapper(node)) {
      if (skipping) return;
      dual += 1;
      Array.from(node.children).forEach((col, side) => Array.from(col.children).forEach((line) => {
        const el = readElement(line);
        el.dual = dual;
        el.side = side;
        out.push(el);
      }));
      return;
    }
    const el = readElement(node);
    if (el.dual) { delete el.dual; delete el.side; }
    if (el.type === 'scene-heading' || el.type === 'act') skipping = !!el.omit;
    else if (skipping) return;
    out.push(el);
  });
  return out;
}

const TRANSIENT = ['style', 'data-swipe', 'data-gap', 'data-pb', 'data-sn', 'data-contd', 'data-active', 'data-hide', 'data-note-active', 'data-reading', 'data-placeholder'];
function blockHtml(top) {
  let html = htmlCache.get(top);
  if (html != null) return html;
  const clone = top.cloneNode(true);
  clone.querySelectorAll('.suggestion').forEach((n) => n.remove());
  [clone].concat(Array.from(clone.querySelectorAll('*'))).forEach((n) => {
    TRANSIENT.forEach((name) => { if (!(name === 'data-placeholder' && /^tp-/.test(n.className))) n.removeAttribute(name); });
  });
  if (!clone.childNodes.length) clone.innerHTML = '<br>';
  html = clone.outerHTML;
  htmlCache.set(top, html);
  return html;
}
function getEditorHtmlForStorage() {
  flushMutations();
  return Array.from(EDITOR.children, blockHtml).join('');
}

// ===== Undo =====
// The browser's own undo loses its place whenever code edits the page, so
// Courius keeps its own history. States share the HTML strings of unchanged
// lines, which keeps hundreds of steps cheap even for a feature.
const History = { stack: [], index: -1, at: 0, kind: '' };
function caretPath() {
  const block = caretBlock();
  if (!block) return null;
  return { line: getFlatBlocks().indexOf(block), offset: caretOffset(block) };
}
function resetHistory() {
  flushMutations();
  History.stack = [{ blocks: Array.from(EDITOR.children, blockHtml), caret: caretPath(), label: '' }];
  History.index = 0;
  History.kind = '';
}
function recordHistory(kind, label) {
  flushMutations();
  const blocks = Array.from(EDITOR.children, blockHtml);
  const top = History.stack[History.index];
  const caret = caretPath();
  if (top && top.blocks.length === blocks.length && blocks.every((b, i) => b === top.blocks[i])) {
    if (caret) top.caret = caret;
    return false;
  }
  History.shift = top ? WTWriting.shift(top.blocks, blocks) : 0;
  const now = Date.now();
  const typing = kind === 'type' || kind === 'delete';
  const merge = typing && History.kind === kind && now - History.at < 1200 && History.index > 0 &&
    top.blocks.length === blocks.length && top.caret && caret && top.caret.line === caret.line;
  History.stack.length = History.index + 1;
  const state = { blocks: blocks, caret: caret, label: label || '' };
  if (merge) History.stack[History.index] = state;
  else {
    History.stack.push(state);
    if (History.stack.length > 400) History.stack.shift();
    History.index = History.stack.length - 1;
  }
  History.at = now;
  History.kind = kind;
  return true;
}
function restoreState(state) {
  flushMutations();
  const now = Array.from(EDITOR.children);
  const cur = now.map(blockHtml);
  const next = state.blocks;
  let s = 0;
  while (s < cur.length && s < next.length && cur[s] === next[s]) s += 1;
  let e = 0;
  while (e < cur.length - s && e < next.length - s && cur[cur.length - 1 - e] === next[next.length - 1 - e]) e += 1;
  const anchor = now[now.length - e] || null;
  now.slice(s, now.length - e).forEach((n) => n.remove());
  EDITOR.insertBefore(parseScriptHtml(next.slice(s, next.length - e).join('')), anchor);
  hideDropdown();
  flushMutations();
  seedTexts();
  const flat = getFlatBlocks();
  const target = state.caret && flat[Math.min(state.caret.line, flat.length - 1)];
  if (target) {
    EDITOR.focus({ preventScroll: true });
    setCaret(target, state.caret.offset);
  }
  History.kind = '';
  afterChange();
}
// Shared scripts bring their own undo, which leaves other people's work alone.
let sharedUndo = null;
function rebaseHistory() {
  flushMutations();
  const top = History.stack[History.index];
  if (top) top.blocks = Array.from(EDITOR.children, blockHtml);
}
function undo() {
  if (sharedUndo) { sharedUndo.undo(); return; }
  recordHistory('edit');
  if (History.index <= 0) { say('Nothing to undo'); return; }
  const label = History.stack[History.index].label;
  tellWords('undo', label, WTWriting.shift(History.stack[History.index].blocks, History.stack[History.index - 1].blocks));
  History.index -= 1;
  restoreState(History.stack[History.index]);
  if (label) say('Undid ' + label);
}
function redo() {
  if (sharedUndo) { sharedUndo.redo(); return; }
  if (History.index >= History.stack.length - 1) { say('Nothing to redo'); return; }
  History.index += 1;
  tellWords('redo', History.stack[History.index].label, WTWriting.shift(History.stack[History.index - 1].blocks, History.stack[History.index].blocks));
  restoreState(History.stack[History.index]);
}

// ===== Revisions =====
// While a revision is on, the first edit to a line remembers what the line
// said before, so only words that really changed get an asterisk.
function seedTexts() {
  dirtyLines.clear();
  getFlatBlocks().forEach((b) => lastText.set(b, getPureText(b)));
}
function trackRevisions() {
  const level = docSettings().revision;
  dirtyLines.forEach((block) => {
    if (!EDITOR.contains(block) || !ELEMENT_TYPES.includes(block.className)) return;
    const text = getPureText(block);
    const before = lastText.get(block);
    if (before === text) return;
    lastText.set(block, text);
    if (!level || (before === undefined && !text.trim())) return;
    if (Number(block.getAttribute('data-rev')) === level) {
      if (block.getAttribute('data-rev-from') === text) {
        block.removeAttribute('data-rev');
        block.removeAttribute('data-rev-from');
      }
      return;
    }
    block.setAttribute('data-rev', String(level));
    if (before && before.trim()) block.setAttribute('data-rev-from', before);
    else block.removeAttribute('data-rev-from');
  });
  dirtyLines.clear();
}

// ===== The one path every edit goes through =====
const layoutListeners = [];
const editListeners = [];
// Told how many words each of your own edits added or took away.
const wordListeners = [];
function tellWords(kind, label, delta) { wordListeners.forEach((fn) => fn(kind, label, delta)); }
let layout = null;
let layoutFrame = 0;
let saveTimer = 0;
let revealCaret = false;
let pasting = false;

function contentChanged(kind, label) {
  flushMutations();
  trackRevisions();
  if (!recordHistory(kind || 'edit', label)) return;
  editListeners.forEach((fn) => fn(kind || 'edit', label));
  tellWords(kind || 'edit', label, History.shift);
  afterChange();
}
function afterChange() {
  revealCaret = true;
  scheduleLayout();
  scheduleSave();
  updateEmptyHint();
}
// Name used by earlier versions and by other tools' tests.
function triggerSave() { contentChanged('edit'); }

function scheduleLayout() {
  if (!layoutFrame) layoutFrame = requestAnimationFrame(relayout);
}
function scheduleSave() {
  STATUS.textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow('autosave'), 700);
}

const saveListeners = [];
let conflictTold = false;
function saveNow(reason) {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const html = getEditorHtmlForStorage();
  const result = persistActive(html, reason);
  if (result === 'ok') {
    STATUS.textContent = 'Saved';
    conflictTold = false;
    touchActiveDoc();
    saveListeners.forEach((fn) => fn(reason));
  } else if (result === 'conflict') {
    STATUS.textContent = 'Newer copy in another tab';
    if (!conflictTold) say('Another tab saved this script. Your version is in Recovery.', 'error');
    conflictTold = true;
  } else {
    STATUS.textContent = 'Not saved: storage is full';
  }
  return result;
}

function deriveDocName() {
  const title = collectTitlePage().title;
  if (title) return title.replace(/\s+/g, ' ').slice(0, 48);
  const head = EDITOR.querySelector(':scope > .scene-heading');
  return head ? getPureText(head).trim().toUpperCase().slice(0, 48) : '';
}
function touchActiveDoc() {
  const docs = getDocs();
  const active = docs.find((d) => d.id === getActiveDocId());
  if (!active) return;
  active.updatedAt = Date.now();
  if (active.auto) active.name = deriveDocName() || active.name;
  if (layout) { active.pages = layout.pages.length; active.words = getReport().words; }
  saveDocs(docs);
  refreshDocName();
}

// ===== Page view =====

function isPaged() { return document.body.dataset.view === 'pages'; }
function pageHeightPx() { return Math.round(layout.paper.height * 96); }

const decorations = new WeakMap();
function decorate(node, d) {
  const key = JSON.stringify(d);
  if (decorations.get(node) === key) return;
  decorations.set(node, key);
  node.removeAttribute('style');
  if (d.mt != null) node.style.marginTop = d.mt + 'px';
  if (d.bands) {
    const pts = [];
    d.bands.forEach(([a, b]) => pts.push('0 ' + (a + 1) + 'px', '100% ' + (a + 1) + 'px', '100% ' + b + 'px', '0 ' + b + 'px'));
    node.style.setProperty('--fh', d.bands[d.bands.length - 1][1] + 'px');
    node.style.setProperty('--fs', 'polygon(' + pts.join(',') + ')');
    node.setAttribute('data-gap', '');
  } else node.removeAttribute('data-gap');
  [['pb', 'data-pb'], ['sn', 'data-sn']].forEach(([k, name]) => {
    if (d[k]) node.setAttribute(name, d[k]); else node.removeAttribute(name);
  });
  node.toggleAttribute('data-contd', !!d.contd);
  node.toggleAttribute('data-hide', !!d.hide);
}

function relayout() {
  layoutFrame = 0;
  const pro = docSettings();
  const els = readElements();
  layout = WTLayout.paginate(els, { paper: pro.paper, autoContd: pro.autoContd });
  drawPages(pro);
  if (revealCaret) { ensureCaretVisible(); revealCaret = false; }
  layoutListeners.forEach((fn) => fn(layout));
  scheduleNotes();
}

function drawPages(pro) {
  const paged = isPaged();
  const H = pageHeightPx();
  const step = H + PAGE_GAP;
  const titled = isTitlePage(EDITOR.firstElementChild);
  const base = titled ? step : 0;
  const els = layout.elements;
  const deco = layout.blocks.map(() => ({}));
  const Y = (page, line) => base + page * step + 96 + line * LINE;
  let prevEnd = base;
  layout.pages.forEach((p) => {
    let first = true;
    p.items.forEach((it) => {
      if (it.more || it.contd) return;
      const d = deco[it.block];
      const top = Y(p.index, it.y);
      if (it.from === 0) {
        if (paged && (first || p.index === 0)) d.mt = top - prevEnd;
        if (!paged && first && p.index) d.pb = p.label;
      } else if (paged) {
        const taken = (d.bands || []).reduce((n, b) => n + b[1] - b[0], 0);
        const at = it.from * LINE + taken;
        (d.bands || (d.bands = [])).push([at, at + top - prevEnd]);
      }
      if (paged && it.from === 0 && d.mt === layout.blocks[it.block].before * LINE) delete d.mt;
      prevEnd = top + (it.to - it.from) * LINE;
      first = false;
    });
  });

  const numbers = new Map();
  if (pro.sceneNumbers) layout.scenes.forEach((s) => numbers.set(s.el, s.number));
  const seen = new Set();
  layout.blocks.forEach((b, i) => {
    const el = els[b.first];
    const node = b.kind === 'dual' ? el.node.closest('.dual-dialogue') : el.node;
    const d = deco[i];
    if (numbers.has(b.first)) d.sn = numbers.get(b.first);
    if (layout.contd[b.first]) d.contd = true;
    decorate(node, d);
    seen.add(node);
  });
  // Lines inside an omitted scene are kept but not on any page.
  Array.from(EDITOR.children).forEach((node) => {
    if (!seen.has(node) && !isTitlePage(node) && !isMarker(node)) decorate(node, { hide: true });
  });

  EDITOR.classList.toggle('bold-headings', !!pro.boldHeadings);
  EDITOR.style.minHeight = paged ? base + layout.pages.length * step - PAGE_GAP + 'px' : '';
  DESK.style.setProperty('--page-h', H + 'px');
  drawSheets(paged, pro, base, step, titled);
  if (paged) correctDrift(Y);
}

const sheetCache = [];
function drawSheets(paged, pro, base, step, titled) {
  const wanted = [];
  if (paged) {
    if (titled) wanted.push({ top: 0, html: '' });
    const stars = pro.topRevision ? revisionStars() : {};
    layout.pages.forEach((p) => {
      let html = p.index ? '<span class="sheet-num">' + escapeHtml(p.label) + '.</span>' : '';
      if (pro.header && p.index) html += '<span class="sheet-head">' + escapeHtml(pro.header) + '</span>';
      p.items.forEach((it) => {
        if (it.more) html += '<span class="sheet-cont" style="top:' + (96 + it.y * LINE) + 'px">(MORE)</span>';
        if (it.contd) html += '<span class="sheet-cont" style="top:' + (96 + it.y * LINE) + 'px">' + escapeHtml(it.text) + '</span>';
      });
      (stars[p.index] || []).forEach((s) => {
        html += '<span class="sheet-star" style="top:' + (96 + s.y * LINE) + 'px;color:' + revisionColor(s.rev).hex + '">*</span>';
      });
      wanted.push({ top: base + p.index * step, html: html });
    });
  }
  wanted.forEach((w, i) => {
    let s = sheetCache[i];
    if (!s) {
      s = sheetCache[i] = { node: document.createElement('div'), html: null, top: null };
      s.node.className = 'sheet';
      SHEETS.appendChild(s.node);
    }
    if (s.top !== w.top) { s.node.style.top = w.top + 'px'; s.top = w.top; }
    if (s.html !== w.html) { s.node.innerHTML = w.html; s.html = w.html; }
  });
  while (sheetCache.length > wanted.length) sheetCache.pop().node.remove();
}

function revisionColor(level) {
  const list = WTScreenplay.REVISION_COLORS;
  return list[((level - 1) % (list.length - 1)) + 1];
}

// Which page lines hold revised words.
function revisionStars() {
  const out = {};
  layout.pages.forEach((p) => p.items.forEach((it) => {
    if (it.more || it.contd) return;
    const b = layout.blocks[it.block];
    for (let i = it.from; i < it.to; i += 1) {
      const cells = b.lines[i].cells || [b.lines[i]];
      const hit = cells.find((c) => {
        const el = c && layout.elements[c.el];
        return el && el.rev && el.revRanges.some((r) => r[0] < Math.max(c.end, c.start + 1) && r[1] > c.start);
      });
      if (hit) (out[p.index] || (out[p.index] = [])).push({ y: it.y + i - it.from, rev: layout.elements[hit.el].rev });
    }
  }));
  return out;
}

// The layout engine and the browser wrap text the same way, but fonts can
// still differ (a missing glyph, a fallback font). If a page start has
// drifted, nudge it so text always begins at the top of its sheet.
let drift = 0;
function correctDrift(Y) {
  const box = EDITOR.getBoundingClientRect();
  const scale = box.width / EDITOR.offsetWidth || 1;
  let applied = 0;
  drift = 0;
  const starts = [];
  layout.pages.forEach((p) => {
    const it = p.items.find((x) => !x.more && !x.contd && x.from === 0);
    if (!it || (p.index === 0 && it.block === 0)) return;
    const b = layout.blocks[it.block];
    const el = layout.elements[b.first];
    const node = b.kind === 'dual' ? el.node.closest('.dual-dialogue') : el.node;
    starts.push({ node: node, want: Y(p.index, it.y), got: (node.getBoundingClientRect().top - box.top) / scale, before: b.before });
  });
  starts.forEach((s) => {
    const off = Math.round(s.want - (s.got + applied));
    if (Math.abs(off) < 2) return;
    drift = Math.max(drift, Math.abs(off));
    const now = s.node.style.marginTop ? parseFloat(s.node.style.marginTop) : s.before * LINE;
    s.node.style.marginTop = Math.max(0, now + off) + 'px';
    decorations.delete(s.node);
    applied += off;
  });
}

// ===== Line structure =====

function makeLine(type) {
  const div = document.createElement('div');
  div.className = type;
  div.innerHTML = type === 'parenthetical' ? '()' : '<br>';
  return div;
}

function setBlockType(block, type) {
  const old = block.className;
  if (old === type) return;
  hideDropdown();
  clearGhost(block);
  const caret = document.activeElement === EDITOR && caretBlock() === block ? caretOffset(block) : -1;
  let shift = 0;
  if (old === 'parenthetical') {
    const text = getPureText(block);
    const lead = (text.match(/^\s*\(+\s*/) || [''])[0].length;
    const trail = (text.match(/\s*\)+\s*$/) || [''])[0].length;
    if (trail) replaceRange(block, text.length - trail, text.length, '');
    if (lead) replaceRange(block, 0, lead, '');
    shift = -lead;
  }
  block.className = type;
  if (type === 'parenthetical') {
    const text = getPureText(block);
    if (!text.trim().startsWith('(')) {
      replaceRange(block, text.length, text.length, ')');
      replaceRange(block, 0, 0, '(');
      shift = 1;
    }
  }
  if (!block.textContent) block.innerHTML = '<br>';
  if (caret >= 0) setCaret(block, Math.max(0, caret + shift));
}

// Swaps the text between two offsets, leaving styling around it alone.
function replaceRange(block, start, end, text) {
  const a = locate(block, start);
  const b = end === start ? a : locate(block, end);
  if (a.node === b.node && a.node.nodeType === 3) {
    a.node.replaceData(a.offset, b.offset - a.offset, text);
  } else {
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    range.deleteContents();
    if (text) {
      if (a.node.nodeType === 3 && a.node.isConnected) a.node.insertData(a.offset, text);
      else range.insertNode(document.createTextNode(text));
    }
  }
  if (!block.textContent) block.innerHTML = '<br>';
  else if (block.lastChild.nodeName === 'BR' && getPureText(block).indexOf('\n') === -1) block.lastChild.remove();
}

function createLine(type, after) {
  const div = makeLine(type);
  if (after) after.after(div); else EDITOR.appendChild(div);
  setCaret(div, type === 'parenthetical' ? 1 : 0);
  lastFocusedBlock = div;
  if (type === 'character') suggestNextSpeaker(div);
  return div;
}

function changeElementType(type) {
  const block = currentBlock() || getFlatBlocks().pop();
  if (!block) return;
  if (isDualBlock(block) && !SPEECH_TYPES.includes(type)) {
    say('Dual dialogue only holds character, parenthetical and dialogue lines.');
    return;
  }
  setBlockType(block, type);
  EDITOR.focus({ preventScroll: true });
  if (caretBlock() !== block) placeCaretAtEnd(block);
  if (type === 'character' && !getPureText(block).trim()) suggestNextSpeaker(block);
  contentChanged('edit', 'element change');
  onSelection();
}

// ----- Swiping a line sideways (touch) -----
// The further in a line stands, the further right it is dragged: action,
// dialogue, character. A long swipe goes two steps.
const SWIPE = {
  action: { right: ['dialogue', 'character'] },
  dialogue: { right: ['character'], left: ['action'] },
  parenthetical: { right: ['character'], left: ['dialogue', 'action'] },
  character: { left: ['dialogue', 'action'] },
  transition: { left: ['action'] }
};
const SWIPE_STEPS = [48, 132];
const SWIPE_NAMES = { action: 'Action', dialogue: 'Dialogue', character: 'Character' };
let swipe = null;
function swipeTarget(block, dx) {
  const to = ((SWIPE[block.className] || {})[dx > 0 ? 'right' : 'left'] || []).filter((t) => !isDualBlock(block) || SPEECH_TYPES.includes(t));
  const far = Math.abs(dx);
  const step = far >= SWIPE_STEPS[1] && to.length > 1 ? 1 : 0;
  return { type: to[step] || '', ready: to.length > 0 && far >= SWIPE_STEPS[0] };
}
// An empty line is lower than a fingertip. Just beside the line with the
// caret means that line.
function lineNear(y) {
  const block = currentBlock();
  const r = block && block.getBoundingClientRect();
  return r && y > r.top - 20 && y < r.bottom + 36 ? block : null;
}
function endSwipe(done) {
  const s = swipe;
  swipe = null;
  if (!s || !s.on) return;
  s.tag.remove();
  s.block.removeAttribute('data-swipe');
  s.block.style.removeProperty('--swipe');
  const to = swipeTarget(s.block, s.dx);
  if (!done || !to.ready || !s.block.isConnected || isTitlePage(s.block)) return;
  setBlockType(s.block, to.type);
  if (to.type === 'character' && !getPureText(s.block).trim() && caretBlock() === s.block) suggestNextSpeaker(s.block);
  contentChanged('edit', 'element change');
  onSelection();
  announce(SWIPE_NAMES[to.type]);
  if (prefs.swipeTip !== 'done') setPref('swipeTip', 'done');
}
// Said once, to someone who keeps reaching for the buttons on a touch screen.
function swipeTip() {
  if (prefs.swipeTip === 'done' || !window.matchMedia('(pointer: coarse)').matches) return;
  const n = (Number(prefs.swipeTip) || 0) + 1;
  setPref('swipeTip', n < 3 ? n : 'done');
  if (n === 3) say('Tip: swipe a line to the right or left to change what it is.');
}
EDITOR.addEventListener('touchstart', (e) => {
  endSwipe(false);
  if (e.touches.length !== 1 || !EDITOR.isContentEditable) return;
  const t = e.touches[0];
  // The edges of the screen belong to the phone: going back, or switching apps.
  if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
  const block = getBlock(e.target) || lineNear(t.clientY);
  if (!block || !SWIPE[block.className] || block.hasAttribute('data-omit') || titleField(e.target)) return;
  // With words selected, a finger moves the selection. A page wider than the
  // screen has to be able to scroll.
  if (!window.getSelection().isCollapsed || MAIN.scrollWidth > MAIN.clientWidth + 2) return;
  swipe = { block: block, x: t.clientX, y: t.clientY, at: Date.now(), dx: 0, on: false, tag: null };
}, { passive: true });
EDITOR.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  if (e.touches.length !== 1) { endSwipe(false); return; }
  const t = e.touches[0];
  const dx = t.clientX - swipe.x;
  const dy = t.clientY - swipe.y;
  if (!swipe.on) {
    if (Math.hypot(dx, dy) < 10) return;
    // Up and down is scrolling; a finger that rested first is placing the caret.
    if (Math.abs(dx) < Math.abs(dy) * 1.7 || Date.now() - swipe.at > 450) { swipe = null; return; }
    swipe.on = true;
    hideDropdown();
    swipe.tag = document.createElement('div');
    swipe.tag.id = 'swipe-tag';
    swipe.tag.setAttribute('aria-hidden', 'true');
    document.body.appendChild(swipe.tag);
    swipe.box = swipe.block.getBoundingClientRect();
    swipe.left = swipe.box.left + parseFloat(getComputedStyle(swipe.block).paddingLeft || 0);
    swipe.block.setAttribute('data-swipe', '');
  }
  if (e.cancelable) e.preventDefault();
  swipe.dx = dx;
  const to = swipeTarget(swipe.block, dx);
  const by = to.type ? Math.max(-150, Math.min(150, dx)) * 0.7 : Math.max(-14, Math.min(14, dx * 0.15));
  swipe.block.style.setProperty('--swipe', Math.round(by) + 'px');
  const tag = swipe.tag;
  if (tag.textContent !== (SWIPE_NAMES[to.type] || '')) tag.textContent = SWIPE_NAMES[to.type] || '';
  tag.toggleAttribute('data-ready', to.ready);
  tag.hidden = !to.type;
  const x = Math.max(8, Math.min(window.innerWidth - tag.offsetWidth - 8, swipe.left + by));
  tag.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(Math.max(4, swipe.box.top - 32)) + 'px)';
}, { passive: false });
EDITOR.addEventListener('touchend', (e) => {
  if (swipe && swipe.on && e.cancelable) e.preventDefault();
  endSwipe(true);
}, { passive: false });
EDITOR.addEventListener('touchcancel', () => endSwipe(false));

function toggleStyle(command) {
  if (document.activeElement !== EDITOR || !caretBlock()) return;
  document.execCommand('styleWithCSS', false, false);
  document.execCommand(command);
  onSelection();
}

// Splits at the caret when there is text after it, keeping the element.
function splitBlockAtCaret(block) {
  const sel = window.getSelection();
  if (!sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  if (!block.contains(range.startContainer)) return false;
  if (!range.collapsed) { range.deleteContents(); }
  clearGhost(block);
  const at = offsetIn(block, range.startContainer, range.startOffset);
  const tailText = getPureText(block).slice(at);
  if (!tailText.trim() || (block.className === 'parenthetical' && tailText.trim() === ')')) return false;
  const from = locate(block, at);
  const tail = document.createRange();
  tail.setStart(from.node, from.offset);
  tail.setEnd(block, block.childNodes.length);
  const moved = document.createElement('div');
  moved.className = block.className;
  moved.appendChild(tail.extractContents());
  const runs = blockRuns(moved);
  runs[0].text = runs[0].text.replace(/^[\s\u00a0]+/, '');
  fillRuns(moved, runs);
  const kept = blockRuns(block);
  if (kept.length) kept[kept.length - 1].text = kept[kept.length - 1].text.replace(/[\s\u00a0]+$/, '');
  fillRuns(block, kept);
  block.after(moved);
  setCaret(moved, 0);
  return true;
}

function handleEnter(block) {
  const type = block.className;
  if (dropdownOpen()) {
    if (drop.mode === 'elements') { hideDropdown(); onSelection(); return; }
    acceptFromDropdown();
    if (type === 'character') { createLine(NEXT_ELEMENT[type], block); contentChanged('enter'); onSelection(); return; }
    // A completed heading still needs its time of day; stay on the line.
    if (type === 'scene-heading' && !/\s[-\u2013\u2014]\s*\S/.test(getPureText(block))) { contentChanged('enter'); return; }
    createLine(NEXT_ELEMENT[type] || 'action', block);
    contentChanged('enter');
    onSelection();
    return;
  }
  // A visible suggestion is what the writer is agreeing to.
  if (ghostOf(block)) acceptGhost(block);
  else if (splitBlockAtCaret(block)) { contentChanged('enter'); onSelection(); return; }
  let text = getPureText(block).trim();
  if (type === 'parenthetical' && /^[()]*$/.test(text)) {
    setBlockType(block, 'dialogue');
    contentChanged('enter');
    onSelection();
    return;
  }
  if (isDualBlock(block) && handleDualEnter(block, type, !text)) { contentChanged('enter'); onSelection(); return; }
  if (!text) { showElementMenu(block); return; }
  let lineType = type;
  if (autoConvertLine(block, true)) lineType = block.className;
  createLine(NEXT_ELEMENT[lineType] || 'action', block);
  contentChanged('enter');
  onSelection();
}

const SCENE_START_RE = /^(?:INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)(?:\.|\s)/i;
const TRANSITION_LINE_RE = /^(?:(?:CUT|SMASH CUT|MATCH CUT|JUMP CUT|TIME CUT|DISSOLVE|FADE|WIPE|IRIS OUT|INTERCUT)(?: TO)?(?: WITH)?:|(?:CUT|FADE|SMASH CUT) TO BLACK[.:!]?|FADE OUT[.:!]?|BLACK ?OUT[.:!]?)$/i;
const ACT_LINE_RE = /^(?:(?:END OF )?(?:ACT (?:ONE|TWO|THREE|FOUR|FIVE|SIX|\d+|[IVX]+)|COLD OPEN|TEASER|TAG))$/;

// "INT. " or "CUT TO:" typed as action becomes what it plainly is.
function autoConvertLine(block, onEnter) {
  if (!block || isDualBlock(block)) return false;
  if (block.className !== 'action' && block.className !== 'character') return false;
  const text = getPureText(block).trim();
  if (!text) return false;
  let next = '';
  if (SCENE_START_RE.test(text + (onEnter ? ' ' : ''))) next = 'scene-heading';
  else if (TRANSITION_LINE_RE.test(text) && (onEnter || /:$/.test(text))) next = 'transition';
  else if (onEnter && ACT_LINE_RE.test(text)) next = 'act';
  if (!next) return false;
  setBlockType(block, next);
  uppercaseInPlace(block);
  return true;
}
function uppercaseInPlace(block) {
  const at = caretBlock() === block ? caretOffset(block) : -1;
  fillRuns(block, blockRuns(block).map((r) => Object.assign(r, { text: WTLayout.upper(r.text) })));
  if (at >= 0) setCaret(block, at);
}

// Browsers sometimes leave styled spans behind when lines are merged, or
// bare text after a select-all delete. Put the page back into plain lines.
function tidy() {
  const caret = window.getSelection().rangeCount ? window.getSelection().focusNode : null;
  Array.from(EDITOR.childNodes).forEach((n) => {
    if (n.nodeType === 3) {
      if (!n.data.trim()) { n.remove(); return; }
      const div = makeLine('action');
      n.replaceWith(div);
      div.textContent = n.data;
      placeCaretAtEnd(div);
    } else if (n.nodeName === 'BR') n.remove();
    else if (!ELEMENT_TYPES.includes(n.className) && !isTitlePage(n) && !isMarker(n) && !isDualWrapper(n)) n.className = 'action';
  });
  dirtyLines.forEach((block) => {
    if (!EDITOR.contains(block) || isTitlePage(block)) return;
    const stray = block.querySelector('span:not(.suggestion),font,strong,em,a,div,p,[style]');
    if (!stray) return;
    const at = caret && block.contains(caret) ? caretOffset(block) : -1;
    fillRuns(block, blockRuns(block));
    if (at >= 0) setCaret(block, at);
  });
  EDITOR.querySelectorAll(':scope > .dual-dialogue').forEach((w) => {
    const cols = Array.from(w.children);
    if (cols.length !== 2 || !cols.every((c) => c.classList.contains('dual-col') && c.firstElementChild)) unwrapDual(w);
  });
  if (!getFlatBlocks().length) {
    const div = makeLine('scene-heading');
    EDITOR.appendChild(div);
    if (document.activeElement === EDITOR) setCaret(div, 0);
  }
}

function updateEmptyHint() {
  const flat = getFlatBlocks();
  const empty = flat.length === 1 && flat[0].className === 'scene-heading' && !getPureText(flat[0]).trim() && !ghostOf(flat[0]);
  EDITOR.classList.toggle('is-empty', empty);
}

// ===== Typing =====

function titleField(node) {
  const el = node && node.nodeType === 3 ? node.parentElement : node;
  return el && el.closest ? el.closest('.title-page-container [contenteditable="true"]') : null;
}

let shortcutSource = null;
let shortcutMap = {};
function typingShortcuts() {
  if (shortcutSource !== prefs.shortcuts) {
    shortcutSource = prefs.shortcuts;
    shortcutMap = {};
    String(prefs.shortcuts || '').split('\n').forEach((line) => {
      const m = line.match(/^\s*(\S+)\s*=\s*(.+?)\s*$/);
      if (m) shortcutMap[m[1].toLowerCase()] = m[2];
    });
  }
  return shortcutMap;
}

// Replaces text just before the caret as part of typing `insert`.
function typeOver(block, count, insert) {
  const at = caretOffset(block);
  setCaret(block, at - count, at);
  document.execCommand('insertText', false, insert);
}

// A name suggested on an empty line must be gone before the first letter
// comes, or browsers put the letter inside it and it goes away with it.
function makeWay(block) {
  if (!ghostOf(block) || getPureText(block)) return false;
  clearGhost(block);
  setCaret(block, 0);
  return true;
}
EDITOR.addEventListener('compositionstart', () => { const block = caretBlock(); if (block) makeWay(block); });

// ----- A capital at the start of a sentence -----

const SHORT_FORM_RE = /(?:^|[\s("\u201c\u2018[])(?:mr|mrs|ms|dr|prof|st|sr|jr|vs|etc|(?:[a-z]\.)+[a-z]|[a-hj-z])\.$/i;
// `before` is the line up to the caret. When in doubt the answer is no: a
// missing capital is one keystroke, a wrong one is an annoyance.
function startsSentence(block, before) {
  const head = before.replace(/["'\u201c\u2018([\u00bf\u00a1]*$/, '');
  if (!head.trim()) {
    // Speech that only paused for a (parenthetical) goes on as it was.
    const aside = block.className === 'dialogue' && block.previousElementSibling;
    const said = aside && aside.className === 'parenthetical' && aside.previousElementSibling;
    return !(said && said.className === 'dialogue' && /[\p{L}\p{N},;]\s*$/u.test(getPureText(said)));
  }
  if (!/\s$/.test(head)) return false;
  const end = head.trimEnd();
  const stop = end.match(/([.!?]+)(["'\u201d\u2019)\]]*)$/);
  if (!stop || stop[1].includes('..')) return false;
  // "Stop!" he yells.
  if (/["'\u201d\u2019]/.test(stop[2]) && !stop[1].endsWith('.')) return false;
  return !SHORT_FORM_RE.test(end);
}
// The last capital made. Deleting it and typing the small letter again right
// away means that the writer wants the small one.
let madeCapital = null;
function capitalFor(block, before, data) {
  const first = Array.from(data)[0];
  const was = madeCapital;
  // The capital itself on its way in.
  if (was && was.block === block && was.at === before.length && data === was.put) return '';
  madeCapital = null;
  // A whole word from a phone's suggestions may be an "iPhone".
  if (!prefs.capitals || !/^\p{Ll}\P{Lu}*$/u.test(data) || !/^(?:action|dialogue)$/.test(block.className) || !startsSentence(block, before)) return '';
  if (was && was.block === block && was.at === before.length && was.letter === first) return '';
  const big = first.toUpperCase();
  if (big === first || Array.from(big).length > 1) return '';
  const put = big + data.slice(first.length);
  madeCapital = { block: block, at: before.length, letter: first, put: put };
  return put;
}
// Phone keyboards then show capitals by themselves where they can.
function applyCapitals() { EDITOR.setAttribute('autocapitalize', prefs.capitals ? 'sentences' : 'none'); }
applyCapitals();

EDITOR.addEventListener('beforeinput', (e) => {
  if (e.inputType === 'historyUndo') { e.preventDefault(); undo(); return; }
  if (e.inputType === 'historyRedo') { e.preventDefault(); redo(); return; }
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  if (titleField(sel.anchorNode)) {
    if (/^format/.test(e.inputType)) e.preventDefault();
    if (e.inputType === 'insertParagraph') { e.preventDefault(); document.execCommand('insertLineBreak'); }
    return;
  }
  const block = getBlock(sel.focusNode);
  if (!block) return;
  if (isTitlePage(block)) { e.preventDefault(); return; }
  const type = block.className;

  if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
    // Phone keyboards report Enter only here, never as a keydown.
    e.preventDefault();
    if (isMarker(block)) { createLine('action', block); contentChanged('enter'); } else handleEnter(block);
    return;
  }
  const cleared = /^insert/.test(e.inputType) && makeWay(block);
  if (e.inputType === 'deleteContentBackward' && sel.isCollapsed && handleBackspace(block)) { e.preventDefault(); return; }
  if (e.inputType !== 'insertText' || !e.data || e.isComposing) return;

  const before = sel.isCollapsed ? getPureText(block).slice(0, caretOffset(block)) : '';
  if (sel.isCollapsed) {
    if (e.data === '(' && type === 'dialogue' && !getPureText(block).trim()) {
      e.preventDefault();
      setBlockType(block, 'parenthetical');
      setCaret(block, 1);
      contentChanged('edit');
      onSelection();
      return;
    }
    if (e.data === ')' && type === 'parenthetical' && getPureText(block).slice(before.length) === ')') {
      e.preventDefault();
      setCaret(block, before.length + 1);
      return;
    }
    if (e.data === '-' && /[^-]-$|^-$/.test(before) && type !== 'scene-heading') {
      e.preventDefault();
      typeOver(block, 1, '\u2014');
      return;
    }
    if (/^[\s.,;:!?]$/.test(e.data)) {
      const word = (before.match(/\S+$/) || [''])[0];
      const full = word && typingShortcuts()[word.toLowerCase()];
      if (full) {
        e.preventDefault();
        typeOver(block, word.length, (UPPER_TYPES.includes(type) ? WTLayout.upper(full) : full) + e.data);
        return;
      }
    }
    if (prefs.smartQuotes && (e.data === '"' || e.data === "'")) {
      const open = !before || /[\s(\[\u2014\u2013-]$/.test(before);
      e.preventDefault();
      document.execCommand('insertText', false, e.data === '"' ? (open ? '\u201c' : '\u201d') : (open ? '\u2018' : '\u2019'));
      return;
    }
  }
  const capital = sel.isCollapsed ? capitalFor(block, before, e.data) : '';
  if (capital) {
    e.preventDefault();
    document.execCommand('insertText', false, capital);
    return;
  }
  // Safari has already chosen the spot, inside what was just cleared away.
  if (cleared || (UPPER_TYPES.includes(type) && WTLayout.upper(e.data) !== e.data)) {
    e.preventDefault();
    document.execCommand('insertText', false, UPPER_TYPES.includes(type) ? WTLayout.upper(e.data) : e.data);
  }
});

// Backspace at the start of a line, where the browser's merge would damage
// the title page, a marker or a dual block. Returns true when handled.
function handleBackspace(block) {
  const text = getPureText(block);
  if (block.className === 'parenthetical' && /^\(\s*\)$/.test(text) && caretOffset(block) <= 1) {
    setBlockType(block, 'dialogue');
    contentChanged('edit');
    onSelection();
    return true;
  }
  if (caretOffset(block) > 0) return false;
  clearGhost(block);
  if (isDualBlock(block) && !block.previousElementSibling) {
    if (!text.trim() && block.parentElement.children.length === 1) {
      const wrapper = block.closest('.dual-dialogue');
      block.remove();
      const target = wrapper.querySelector('.dual-col > div');
      unwrapDual(wrapper);
      if (target) placeCaretAtEnd(target);
      contentChanged('edit');
    }
    return true;
  }
  const prev = block.previousElementSibling;
  if (!prev || isTitlePage(prev)) return true;
  if (isMarker(prev)) { prev.remove(); contentChanged('edit'); return true; }
  if (isDualWrapper(prev)) {
    const last = prev.lastElementChild.lastElementChild;
    if (!text.trim()) block.remove();
    if (last) placeCaretAtEnd(last);
    contentChanged('edit');
    return true;
  }
  if (!text.trim() || !getPureText(prev).trim()) {
    // An empty line on either side just disappears; the line with words
    // keeps its element.
    if (!text.trim()) { block.remove(); placeCaretAtEnd(prev); } else prev.remove();
    contentChanged('delete');
    onSelection();
    return true;
  }
  return false;
}

EDITOR.addEventListener('input', (e) => {
  flushMutations();
  tidy();
  const field = titleField(window.getSelection().anchorNode);
  const block = field ? null : caretBlock();
  const typed = /^insert(Text|CompositionText|ReplacementText)$/.test(e.inputType || '');
  if (block && typed && !e.isComposing) {
    if (autoConvertLine(block, false)) onSelection();
    refreshAutofill(block);
  } else if (block) {
    clearGhost(block);
    hideDropdown();
  }
  if (pasting) contentChanged('edit', 'paste');
  else contentChanged(typed ? 'type' : /^delete/.test(e.inputType || '') ? 'delete' : 'edit');
});
EDITOR.addEventListener('compositionend', () => {
  const block = caretBlock();
  if (block) { autoConvertLine(block, false); refreshAutofill(block); contentChanged('type'); }
});

EDITOR.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && /^z$/i.test(e.key)) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && !e.altKey && !e.shiftKey && /^y$/i.test(e.key)) { e.preventDefault(); redo(); return; }
  if (titleField(window.getSelection().anchorNode)) return;
  const block = caretBlock();
  if (!block || e.isComposing) return;
  const open = dropdownOpen();

  if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    moveDropdown(e.key === 'ArrowDown' ? 1 : -1, false);
    return;
  }
  if (e.key === 'Escape' && (open || ghostOf(block))) {
    e.preventDefault();
    e.stopPropagation();
    hideDropdown();
    clearGhost(block);
    return;
  }
  if (open && drop.mode === 'elements' && e.key.length === 1 && !mod && !e.altKey) hideDropdown();

  if (e.key === 'Tab' && !mod && !e.altKey) {
    e.preventDefault();
    if (open && drop.mode === 'elements') { moveDropdown(e.shiftKey ? -1 : 1, true); return; }
    if (open && !e.shiftKey) { acceptFromDropdown(); contentChanged('edit'); return; }
    if (ghostOf(block) && !e.shiftKey) { acceptGhost(block); contentChanged('edit'); return; }
    clearGhost(block);
    const cycle = isDualBlock(block) ? SPEECH_TYPES : ELEMENT_CYCLE;
    const i = Math.max(0, cycle.indexOf(block.className));
    setBlockType(block, cycle[(i + (e.shiftKey ? -1 : 1) + cycle.length) % cycle.length]);
    if (block.className === 'character') suggestNextSpeaker(block);
    contentChanged('edit', 'element change');
    onSelection();
    return;
  }
  if (e.key === 'Enter' && !mod && !e.altKey) {
    e.preventDefault();
    handleEnter(block);
    return;
  }
  if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && typeof cycleAlternate === 'function') {
    if (cycleAlternate(block, e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
  }
});

// ===== Copy and paste =====

EDITOR.addEventListener('copy', copyLines);
EDITOR.addEventListener('cut', (e) => { if (copyLines(e)) document.execCommand('delete'); });
function copyLines(e) {
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed || titleField(sel.anchorNode)) return false;
  const range = sel.getRangeAt(0);
  const first = getBlock(range.startContainer);
  const last = getBlock(range.endContainer);
  if (!first || !last || first === last) return false;
  const box = document.createElement('div');
  box.appendChild(range.cloneContents());
  const clean = document.createElement('div');
  clean.appendChild(parseScriptHtml(box.innerHTML));
  clean.setAttribute('data-courius', '1');
  const lines = Array.from(clean.querySelectorAll('.' + ELEMENT_TYPES.join(',.'))).map((b) => ({ type: b.className, text: getPureText(b).trim() }));
  e.preventDefault();
  e.clipboardData.setData('text/html', clean.outerHTML);
  e.clipboardData.setData('text/plain', WTScreenplay.buildFountain({ elements: lines }).trim());
  return true;
}

EDITOR.addEventListener('paste', (e) => {
  e.preventDefault();
  const data = e.clipboardData;
  if (!data) return;
  const text = data.getData('text/plain');
  const html = data.getData('text/html');
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  if (titleField(sel.anchorNode)) { document.execCommand('insertText', false, text.trim()); return; }
  const block = caretBlock();
  if (/data-courius/.test(html) && block) {
    insertBlocks(Array.from(parseScriptHtml(html).children).filter((n) => !isTitlePage(n)), block);
    return;
  }
  const single = !/\S[^\S\n]*\n+\s*\S/.test(text.trim());
  if (single || !block) {
    let clean = text.replace(/\s*\n\s*/g, ' ').trim();
    if (block && UPPER_TYPES.includes(block.className)) clean = WTLayout.upper(clean);
    pasting = true;
    if (clean) document.execCommand('insertText', false, clean);
    pasting = false;
    return;
  }
  const els = WTScreenplay.parsePlainScript(text);
  if (els.length) insertBlocks(els.map(buildBlock), block);
});

function insertBlocks(nodes, near, label) {
  if (!nodes.length) return;
  const sel = window.getSelection();
  if (near && sel.rangeCount && !sel.isCollapsed && EDITOR.contains(sel.anchorNode)) document.execCommand('delete');
  hideDropdown();
  let anchor = near && EDITOR.contains(near) ? near : getFlatBlocks().pop();
  if (anchor) clearGhost(anchor);
  const target = anchor;
  if (isDualBlock(anchor)) anchor = anchor.closest('.dual-dialogue');
  const replace = target === anchor && target && !getPureText(target).trim() ? target : null;
  let last = anchor;
  nodes.forEach((n) => { if (last) last.after(n); else EDITOR.appendChild(n); last = n; });
  if (replace) replace.remove();
  const end = isDualWrapper(last) ? last.querySelector('.dual-col:last-child > div:last-child') : last;
  EDITOR.focus({ preventScroll: true });
  if (end) placeCaretAtEnd(end);
  contentChanged('edit', label || 'paste');
  onSelection();
}

// ===== Dual dialogue =====

function unwrapDual(wrapper) {
  wrapper.querySelectorAll('.dual-col > div').forEach((line) => wrapper.before(line));
  Array.from(wrapper.children).forEach((c) => { if (!c.classList.contains('dual-col')) wrapper.before(c); });
  wrapper.remove();
}

// The cue plus its parentheticals and dialogue around a top-level line.
function speechRange(block) {
  if (!block || block.parentElement !== EDITOR || !SPEECH_TYPES.includes(block.className)) return null;
  let start = block;
  while (start.className !== 'character') {
    start = start.previousElementSibling;
    if (!start || !SPEECH_TYPES.includes(start.className)) return null;
  }
  const lines = [start];
  let next = start.nextElementSibling;
  while (next && (next.className === 'parenthetical' || next.className === 'dialogue')) { lines.push(next); next = next.nextElementSibling; }
  return lines;
}

function toggleDualDialogue() {
  const block = currentBlock();
  if (!block) { say('Put the cursor in a character’s speech first.'); return; }
  const at = caretOffset(block);
  const existing = block.closest('.dual-dialogue');
  if (existing) unwrapDual(existing);
  else {
    const speech = speechRange(block);
    if (!speech) { say('Dual dialogue pairs two speeches. Put the cursor in one of them.'); return; }
    // Pair with the speech right before this one, or else the one right after.
    const before = speech[0].previousElementSibling;
    const after = speech[speech.length - 1].nextElementSibling;
    const prev = before && (before.className === 'dialogue' || before.className === 'parenthetical') ? speechRange(before) : null;
    const next = !prev && after && after.className === 'character' ? speechRange(after) : null;
    if (!prev && !next) { say('Dual dialogue needs two speeches back to back.'); return; }
    const wrapper = buildDualWrapper();
    const left = prev || speech;
    left[0].before(wrapper);
    left.forEach((l) => wrapper.children[0].appendChild(l));
    (prev ? speech : next).forEach((l) => wrapper.children[1].appendChild(l));
  }
  EDITOR.focus({ preventScroll: true });
  setCaret(block, at);
  contentChanged('edit', 'dual dialogue');
  onSelection();
}

// Finishing the left speech hops to the right one; finishing that steps out.
function handleDualEnter(block, type, isEmpty) {
  const col = block.parentElement;
  const wrapper = col.parentElement;
  const leaving = isEmpty || (type === 'dialogue' && block === col.lastElementChild);
  if (!leaving) {
    const next = NEXT_ELEMENT[type];
    createLine(SPEECH_TYPES.includes(next) ? next : 'dialogue', block);
    return true;
  }
  if (isEmpty && col.children.length > 1) block.remove();
  if (col === wrapper.firstElementChild) placeCaretAtEnd(wrapper.lastElementChild.lastElementChild);
  else createLine('action', wrapper);
  return true;
}

// ===== Autocomplete =====

const drop = { mode: 'text', block: null, items: [], index: 0 };
const CHARACTER_EXTENSIONS = ['V.O.', 'O.S.', 'O.C.', 'PRE-LAP', 'ON PHONE', 'FILTERED', 'INTO PHONE'];
const TIMES = ['DAY', 'NIGHT', 'MORNING', 'EVENING', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME'];
const TRANSITIONS = ['CUT TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'DISSOLVE TO:', 'FADE OUT.', 'BLACKOUT.', 'INTERCUT WITH:'];

function dropdownOpen() { return DROPDOWN.classList.contains('visible'); }
function hideDropdown() {
  DROPDOWN.classList.remove('visible');
  EDITOR.removeAttribute('aria-activedescendant');
  EDITOR.removeAttribute('aria-controls');
  drop.items = [];
  drop.block = null;
  drop.mode = 'text';
}

// Names, places and times already in the script, most used first. The line
// being typed is skipped so it is never suggested back to the writer.
function harvest(skip) {
  const names = new Map();
  const heads = new Map();
  const times = new Map(TIMES.map((t, i) => [t, -i / 100]));
  const count = (map, key, n) => map.set(key, (map.get(key) || 0) + (n || 1));
  readElements().forEach((el) => {
    if (el.node === skip || el.omit) return;
    if (el.type === 'character') { const n = WTLayout.cueName(el.text); if (n) count(names, n); }
    else if (el.type === 'scene-heading') {
      const h = WTLayout.parseHeading(el.text);
      const prefix = (WTLayout.upper(el.text).match(/^\s*(\S+?)[.\s]/) || ['', 'INT'])[1];
      if (h.setting && h.location) count(heads, prefix + '. ' + h.location);
      if (h.time) count(times, h.time);
    }
  });
  const sorted = (map) => Array.from(map.keys()).sort((a, b) => map.get(b) - map.get(a));
  return { names: sorted(names), heads: sorted(heads), times: sorted(times) };
}

// Who usually answers: the last different speaker in this scene, or before it.
function likelySpeaker(block) {
  const flat = getFlatBlocks();
  let last = '';
  for (let i = flat.indexOf(block) - 1; i >= 0; i -= 1) {
    if (flat[i].className !== 'character') continue;
    const name = WTLayout.cueName(getPureText(flat[i]));
    if (!name) continue;
    if (!last) last = name;
    else if (name !== last) return name;
  }
  return '';
}
function suggestNextSpeaker(block) {
  const name = likelySpeaker(block);
  if (!name || getPureText(block).trim()) return;
  block.innerHTML = '';
  block.appendChild(Object.assign(document.createElement('span'), { className: 'suggestion', textContent: name }));
  const sel = window.getSelection();
  sel.collapse(block, 0);
}

function matchesFor(block, raw) {
  const text = WTLayout.upper(raw).replace(/^\s+/, '');
  const type = block.className;
  const pool = harvest(block);
  let out = [];
  if (type === 'character') {
    const ext = text.match(/^(.+?)\s*\(([^)]*)$/);
    if (ext) {
      const typed = ext[2].replace(/\u2019/g, "'");
      return CHARACTER_EXTENSIONS.concat(["CONT'D"]).filter((x) => x.startsWith(typed)).map((x) => ext[1].trim() + ' (' + x + ')');
    }
    const likely = likelySpeaker(block);
    out = pool.names.filter((n) => n.startsWith(text)).sort((a, b) => (b === likely) - (a === likely));
  } else if (type === 'scene-heading') {
    const m = text.match(/^(.*?\s-\s+)([^-]*)$/) || (/\s-$/.test(text) ? [null, text + ' ', ''] : null);
    if (m) return pool.times.filter((t) => t.startsWith(m[2])).slice(0, 8).map((t) => m[1] + t).filter((v) => v !== text);
    if (/^(INT|EXT|I\/E|INT\/EXT|EST)\.?\s*$/.test(text)) {
      const p = text.replace(/[.\s]+$/, '') + '.';
      out = pool.heads.filter((h) => h.startsWith(p));
    } else if (/^[IE]/.test(text) && 'INT. EXT. INT./EXT. EST.'.split(' ').some((p) => p.startsWith(text))) {
      out = ['INT. ', 'EXT. ', 'INT./EXT. ', 'EST. '].filter((p) => p.startsWith(text)).concat(pool.heads.filter((h) => h.startsWith(text)));
    } else {
      out = pool.heads.filter((h) => h.startsWith(text));
      if (!SCENE_START_RE.test(text)) out = out.concat(pool.heads.filter((h) => h.slice(h.indexOf(' ') + 1).startsWith(text)));
      else {
        // The same place under the other prefix: INT. after an EXT. BAR.
        const loc = text.replace(SCENE_START_RE, '').trim();
        const p = text.slice(0, text.length - text.replace(SCENE_START_RE, '').length).trim();
        if (loc) out = out.concat(pool.heads.map((h) => h.slice(h.indexOf(' ') + 1)).filter((l) => l.startsWith(loc)).map((l) => p + ' ' + l));
      }
    }
  } else if (type === 'transition') out = TRANSITIONS.filter((t) => t.startsWith(text));
  return Array.from(new Set(out)).filter((v) => v.trim() !== text.trim()).slice(0, 8);
}

function refreshAutofill(block) {
  clearGhost(block);
  const text = getPureText(block);
  if (!['character', 'scene-heading', 'transition'].includes(block.className) || !text.trim() || caretOffset(block) < text.length) {
    hideDropdown();
    return;
  }
  const items = matchesFor(block, text);
  if (!items.length) { hideDropdown(); return; }
  const typed = WTLayout.upper(text);
  if (items[0].startsWith(typed)) {
    block.appendChild(Object.assign(document.createElement('span'), { className: 'suggestion', textContent: items[0].slice(typed.length) }));
  }
  drop.mode = 'text';
  drop.block = block;
  drop.items = items;
  drop.index = 0;
  showDropdown();
}

function showElementMenu(block) {
  drop.mode = 'elements';
  drop.block = block;
  drop.items = isDualBlock(block) ? SPEECH_TYPES.slice() : (prefs.mode === 'pro' ? ELEMENT_TYPES : ELEMENT_CYCLE).slice();
  drop.index = Math.max(0, drop.items.indexOf(block.className));
  showDropdown();
}

function showDropdown() {
  renderDropdown();
  DROPDOWN.classList.add('visible');
  EDITOR.setAttribute('aria-controls', DROPDOWN.id);
  if (drop.mode === 'text') announce(drop.items[0] + '. ' + (drop.items.length > 1 ? drop.items.length + ' suggestions, ' : 'Suggestion, ') + 'Tab accepts.', 500);
  const r = drop.block.getBoundingClientRect();
  const h = DROPDOWN.offsetHeight;
  const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const above = r.bottom + h + 8 > vh - 60 && r.top - h - 8 > 0;
  DROPDOWN.style.top = Math.max(8, above ? r.top - h - 6 : r.bottom + 6) + 'px';
  DROPDOWN.style.left = Math.max(8, Math.min(r.left, window.innerWidth - DROPDOWN.offsetWidth - 8)) + 'px';
}
function renderDropdown() {
  const menu = drop.mode === 'elements';
  DROPDOWN.innerHTML = '';
  drop.items.forEach((value, i) => {
    const item = document.createElement('div');
    item.className = 'autocomplete-item' + (i === drop.index ? ' active' : '');
    item.setAttribute('role', 'option');
    item.id = 'choice-' + i;
    item.setAttribute('aria-selected', String(i === drop.index));
    item.textContent = menu ? DISPLAY_NAMES[value] : value;
    item.addEventListener('mousedown', (e) => {
      e.preventDefault();
      drop.index = i;
      if (menu) { applyMenuChoice(); hideDropdown(); } else { acceptFromDropdown(); contentChanged('edit'); }
      onSelection();
    });
    DROPDOWN.appendChild(item);
  });
  const active = DROPDOWN.querySelector('.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
}
function moveDropdown(delta, wrap) {
  const n = drop.items.length;
  drop.index = wrap ? (drop.index + delta + n) % n : Math.max(0, Math.min(n - 1, drop.index + delta));
  if (drop.mode === 'elements') applyMenuChoice();
  renderDropdown();
  if (drop.mode === 'text') EDITOR.setAttribute('aria-activedescendant', 'choice-' + drop.index);
}
function applyMenuChoice() {
  const { block, items, index, mode } = drop;
  if (!block || block.className === items[index]) return;
  const keep = { items: items, index: index, mode: mode, block: block };
  setBlockType(block, items[index]);
  setCaret(block, items[index] === 'parenthetical' ? 1 : 0);
  Object.assign(drop, keep);
  DROPDOWN.classList.add('visible');
  contentChanged('edit', 'element change');
  onSelection();
}
function acceptFromDropdown() {
  const block = drop.block;
  const value = drop.items[drop.index];
  hideDropdown();
  if (!block || !value) return;
  clearGhost(block);
  block.textContent = value;
  placeCaretAtEnd(block);
}
function acceptGhost(block) {
  const ghost = ghostOf(block);
  const text = getPureText(block) + ghost.textContent;
  ghost.remove();
  hideDropdown();
  block.textContent = text;
  placeCaretAtEnd(block);
}

// ===== Selection =====

const selectionListeners = [];
let activeLine = null;
function onSelection() {
  const live = document.activeElement === EDITOR ? caretBlock() : null;
  if (live) lastFocusedBlock = live;
  const block = live || currentBlock();
  if (activeLine !== block) {
    if (activeLine) {
      activeLine.removeAttribute('data-active');
      if (ghostOf(activeLine)) { clearGhost(activeLine); if (dropdownOpen()) hideDropdown(); }
    }
    activeLine = block;
    if (block) block.setAttribute('data-active', '');
  }
  selectionListeners.forEach((fn) => fn(block));
}
document.addEventListener('selectionchange', () => {
  if (document.activeElement === EDITOR) onSelection();
});
document.addEventListener('mousedown', (e) => {
  if (!DROPDOWN.contains(e.target)) hideDropdown();
});
MAIN.addEventListener('scroll', () => { if (dropdownOpen()) hideDropdown(); }, { passive: true });
MAIN.addEventListener('mousedown', (e) => {
  // Clicking the desk around the page puts the caret at the end.
  if (e.target !== MAIN && e.target !== DESK) return;
  if (e.offsetX > MAIN.clientWidth) return;
  e.preventDefault();
  const last = getFlatBlocks().pop();
  EDITOR.focus({ preventScroll: true });
  if (!caretBlock() && last) placeCaretAtEnd(last);
});

// ===== Sticky notes =====
// A note lives on its line as data-note, so it travels with the script.

const NOTE_COLORS = ['yellow', 'pink', 'blue', 'green'];
const NOTES_LAYER = document.getElementById('notes-layer');
const noteCards = new Map();
let notesFrame = 0;
function scheduleNotes() { if (!notesFrame) notesFrame = requestAnimationFrame(layoutNotes); }

function addNote() {
  const block = currentBlock();
  if (!block) { say('Click into a line of the script, then add a note.'); return; }
  if (prefs.notesHidden) setNotesHidden(false);
  if (!block.hasAttribute('data-note')) {
    block.setAttribute('data-note', '');
    block.setAttribute('data-note-color', 'yellow');
  }
  openNote(block);
}
function openNote(block) {
  if (prefs.notesHidden) setNotesHidden(false);
  layoutNotes();
  const card = noteCards.get(block);
  if (!card) return;
  card.classList.add('open');
  layoutNotes();
  card.querySelector('textarea').focus({ preventScroll: true });
}
function removeNote(block) {
  ['data-note', 'data-note-color', 'data-note-active'].forEach((a) => block.removeAttribute(a));
  scheduleNotes();
  contentChanged('edit', 'note');
}
function setNotesHidden(hidden) {
  setPref('notesHidden', hidden);
  document.body.classList.toggle('notes-hidden', hidden);
  scheduleNotes();
}
function growNote(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

function createNoteCard(block) {
  const card = document.createElement('div');
  card.className = 'sticky-note';
  const ta = document.createElement('textarea');
  ta.rows = 2;
  ta.placeholder = 'Note…';
  ta.setAttribute('aria-label', 'Sticky note');
  ta.value = block.getAttribute('data-note') || '';
  ta.addEventListener('input', () => {
    block.setAttribute('data-note', ta.value);
    growNote(ta);
    scheduleNotes();
    contentChanged('note');
  });
  ta.addEventListener('focus', () => block.setAttribute('data-note-active', ''));
  ta.addEventListener('blur', () => {
    block.removeAttribute('data-note-active');
    card.classList.remove('open');
    if (!ta.value.trim() && block.hasAttribute('data-note')) removeNote(block);
    scheduleNotes();
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    ta.blur();
    if (EDITOR.contains(block)) { EDITOR.focus({ preventScroll: true }); placeCaretAtEnd(block); }
  });
  const tools = document.createElement('div');
  tools.className = 'note-tools';
  NOTE_COLORS.forEach((color) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'note-swatch';
    b.dataset.color = color;
    b.setAttribute('aria-label', color + ' note');
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      block.setAttribute('data-note-color', color);
      card.dataset.color = color;
      contentChanged('edit', 'note color');
    });
    tools.appendChild(b);
  });
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'note-del';
  del.textContent = 'Delete';
  del.addEventListener('mousedown', (e) => e.preventDefault());
  del.addEventListener('click', () => removeNote(block));
  tools.appendChild(del);
  card.append(ta, tools);
  card.addEventListener('click', () => {
    if (!card.classList.contains('compact') || card.classList.contains('open')) return;
    card.classList.add('open');
    layoutNotes();
    ta.focus({ preventScroll: true });
  });
  NOTES_LAYER.appendChild(card);
  noteCards.set(block, card);
  requestAnimationFrame(() => growNote(ta));
  return card;
}

function layoutNotes() {
  notesFrame = 0;
  const blocks = Array.from(EDITOR.querySelectorAll('[data-note]'));
  noteCards.forEach((card, block) => {
    if (blocks.includes(block)) return;
    card.remove();
    noteCards.delete(block);
  });
  if (!blocks.length || prefs.notesHidden || document.body.dataset.workspace !== 'write') return;
  const m = MAIN.getBoundingClientRect();
  const page = EDITOR.getBoundingClientRect();
  const right = page.right - m.left + MAIN.scrollLeft;
  const room = MAIN.clientWidth - right;
  const wide = room >= 170;
  const width = wide ? Math.min(230, room - 24) : Math.min(230, page.width - 40);
  let bottom = -Infinity;
  blocks.forEach((block) => {
    const rect = block.getBoundingClientRect();
    if (!rect.height) return;
    const card = noteCards.get(block) || createNoteCard(block);
    const open = card.classList.contains('open');
    card.classList.toggle('compact', !wide);
    card.dataset.color = block.getAttribute('data-note-color') || 'yellow';
    const ta = card.querySelector('textarea');
    if (document.activeElement !== ta && ta.value !== block.getAttribute('data-note')) ta.value = block.getAttribute('data-note');
    const y = Math.max(rect.top - m.top + MAIN.scrollTop - 4, bottom + 8);
    card.style.top = y + 'px';
    card.style.left = (wide ? right + 14 : right - (open ? width + 8 : 28)) + 'px';
    card.style.width = wide || open ? width + 'px' : '';
    if (wide || open) growNote(ta);
    bottom = y + card.offsetHeight;
  });
}
if (window.ResizeObserver) new ResizeObserver(scheduleNotes).observe(MAIN);

// ===== Find and replace =====

const Find = { matches: [], index: -1 };
function findOptions() {
  const val = (id) => document.getElementById(id);
  return { query: val('find-query').value, replace: val('replace-query').value, match: val('find-case').checked, scope: val('find-scope').value, whole: val('find-whole').checked };
}
function findRegex(o) {
  const body = o.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['\u2019]/g, "['\u2019]").replace(/["\u201c\u201d]/g, '["\u201c\u201d]');
  return new RegExp(o.whole ? '(?<![\\p{L}\\p{N}])' + body + '(?![\\p{L}\\p{N}])' : body, o.match ? 'gu' : 'giu');
}
function rangeFor(block, start, end) {
  const a = locate(block, start);
  const b = locate(block, end);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range;
}
function paintFind() {
  if (!window.CSS || !CSS.highlights || !window.Highlight) return;
  CSS.highlights.delete('find');
  CSS.highlights.delete('find-now');
  if (!Find.matches.length) return;
  const ranges = Find.matches.filter((m) => EDITOR.contains(m.block)).map((m) => rangeFor(m.block, m.start, m.end));
  CSS.highlights.set('find', new Highlight(...ranges));
  const now = Find.matches[Find.index];
  if (now && EDITOR.contains(now.block)) CSS.highlights.set('find-now', new Highlight(rangeFor(now.block, now.start, now.end)));
}
function runFind(keep) {
  const o = findOptions();
  const old = keep ? Find.index : -1;
  Find.matches = [];
  if (o.query) {
    const re = findRegex(o);
    getFlatBlocks().forEach((block) => {
      if (o.scope !== 'all' && block.className !== o.scope) return;
      if (block.closest('[data-hide]')) return;
      const text = getPureText(block);
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        Find.matches.push({ block: block, start: m.index, end: m.index + m[0].length });
        if (!m[0].length) re.lastIndex += 1;
      }
    });
  }
  Find.index = Find.matches.length ? Math.min(Math.max(old, 0), Find.matches.length - 1) : -1;
  if (!keep && Find.matches.length) {
    // Start from the caret, not from page one.
    const flat = getFlatBlocks();
    const here = flat.indexOf(currentBlock());
    const next = Find.matches.findIndex((m) => flat.indexOf(m.block) >= here);
    if (next > 0) Find.index = next;
  }
  showFind(!!o.query);
}
function showFind(searched) {
  document.getElementById('find-count').textContent = Find.matches.length ? (Find.index + 1) + ' of ' + Find.matches.length : searched ? 'No matches' : '';
  paintFind();
  const now = Find.matches[Find.index];
  if (!now) return;
  const r = now.block.getBoundingClientRect();
  const m = MAIN.getBoundingClientRect();
  if (r.top < m.top + 110 || r.bottom > m.bottom - 60) MAIN.scrollTop += r.top - m.top - m.height * 0.4;
}
function stepFind(delta) {
  if (!Find.matches.length) { runFind(false); return; }
  Find.index = (Find.index + delta + Find.matches.length) % Find.matches.length;
  showFind(true);
}
function replaceMatch(m, text) {
  const value = UPPER_TYPES.includes(m.block.className) ? WTLayout.upper(text) : text;
  replaceRange(m.block, m.start, m.end, value);
}
function replaceOne() {
  const now = Find.matches[Find.index];
  if (!now) return;
  replaceMatch(now, findOptions().replace);
  contentChanged('edit', 'replace');
  runFind(true);
}
function replaceAll() {
  const text = findOptions().replace;
  const n = Find.matches.length;
  if (!n) return;
  Find.matches.slice().reverse().forEach((m) => replaceMatch(m, text));
  contentChanged('edit', 'replace all');
  runFind(false);
  say('Replaced ' + n + (n === 1 ? ' match' : ' matches'));
}
function openFind() {
  const bar = document.getElementById('find-bar');
  const picked = document.activeElement === EDITOR ? window.getSelection().toString().trim() : '';
  bar.hidden = false;
  const input = document.getElementById('find-query');
  if (picked && picked.length < 60 && !picked.includes('\n')) input.value = picked;
  input.focus();
  input.select();
  runFind(false);
}
function closeFind() {
  const bar = document.getElementById('find-bar');
  if (bar.hidden) return;
  const now = Find.matches[Find.index];
  bar.hidden = true;
  Find.matches = [];
  paintFind();
  if (now && EDITOR.contains(now.block)) {
    EDITOR.focus({ preventScroll: true });
    setCaret(now.block, now.start, now.end);
  }
}

// Renames a character in every cue, and optionally wherever the name is
// written in action and dialogue. Returns the number of lines changed.
function renameCharacter(from, to, everywhere) {
  const next = WTLayout.upper(to).trim();
  if (!from || !next) return 0;
  let changed = 0;
  const title = (s) => s.toLowerCase().replace(/(^|[\s'’.-])\p{L}/gu, (c) => c.toUpperCase());
  const body = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['\u2019]");
  const re = new RegExp('(?<![\\p{L}\\p{N}])(' + body + '|' + title(body) + ')(?![\\p{L}\\p{N}])', 'gu');
  getFlatBlocks().forEach((block) => {
    const text = getPureText(block);
    if (block.className === 'character') {
      if (WTLayout.cueName(text) !== from) return;
      const lead = text.length - text.trimStart().length;
      const ext = text.trim().match(/\s*\(.*$/);
      replaceRange(block, lead, text.trimEnd().length - (ext ? ext[0].length : 0), next);
      changed += 1;
    } else if (everywhere && (block.className === 'action' || block.className === 'dialogue' || block.className === 'parenthetical')) {
      const hits = Array.from(text.matchAll(re));
      hits.reverse().forEach((m) => replaceRange(block, m.index, m.index + m[0].length, m[0] === m[0].toUpperCase() ? next : title(next)));
      if (hits.length) changed += 1;
    }
  });
  if (changed) contentChanged('edit', 'rename');
  return changed;
}
