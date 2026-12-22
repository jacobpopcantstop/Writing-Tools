'use strict';

// Pro mode: inspector (scene details, breakdown, alternates, revisions,
// drafts, format check), board, reports and the table read.

const CARD_COLORS = Object.keys(WTScreenplay.CARD_COLORS);
const STATUSES = ['', 'Idea', 'Drafting', 'Needs work', 'Done'];
const BREAKDOWN = ['Props', 'Wardrobe', 'Makeup', 'Extras', 'Vehicles', 'Effects', 'Sound', 'Set'];

function setAttr(node, name, value) {
  if (value) node.setAttribute(name, value); else node.removeAttribute(name);
}
function readBreakdown(node) {
  try { return JSON.parse(node.getAttribute('data-bd') || '{}') || {}; } catch (_) { return {}; }
}
function swatches(current) {
  return '<div class="swatches">' + [''].concat(CARD_COLORS).map((c) => '<button type="button" data-tint="' + c + '" data-color-set="' + c + '" aria-pressed="' + (c === (current || '')) + '" aria-label="' + (c || 'no color') + '"></button>').join('') + '</div>';
}

// ===== Inspector =====

let insTab = 'scene';
let insKey = '';
$('inspector-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ins]');
  if (b) { insTab = b.dataset.ins; insKey = ''; renderInspector(); }
});

function renderInspector() {
  if (!layout || !document.body.hasAttribute('data-inspector')) return;
  document.querySelectorAll('[data-ins]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ins === insTab)));
  ({ scene: inspectScene, revise: inspectRevise, drafts: inspectDrafts, check: inspectCheck })[insTab]($('inspector-body'));
}
function showInspector(tab) {
  if (!isPro()) setMode('pro');
  insTab = tab;
  insKey = '';
  togglePanel('inspector', true);
}

function inspectScene(body) {
  const block = currentBlock();
  const at = sceneAt(block);
  const r = getReport();
  const s = r.scenes[at];
  const headNode = s ? layout.elements[s.el].node : null;
  const alts = block && !isDualWrapper(block) ? readAlts(block) : null;
  const canAlt = block && ['action', 'dialogue', 'parenthetical'].includes(block.className);
  const key = ['scene', at, headNode && headNode.getAttribute('data-color'), headNode && headNode.getAttribute('data-status'), headNode && headNode.hasAttribute('data-omit'), s && s.cast.join(), block && block.className, alts && JSON.stringify(alts), block && block.hasAttribute('data-brk')].join('|');
  const facts = s ? 'Page ' + s.pageLabel + ' · ' + WTLayout.formatEighths(s.eighths) + (s.eighths > 8 ? ' pages' : ' page') + ' · ' + runtime(Math.round(s.lines / layout.linesPerPage * 60)) + ' · ' + s.words + ' words' : '';
  if (key === insKey && body.querySelector('.facts, .empty')) {
    const f = body.querySelector('.facts');
    if (f) f.textContent = facts;
    const syn = body.querySelector('#ins-syn');
    if (syn && document.activeElement !== syn && headNode) syn.value = headNode.getAttribute('data-syn') || '';
    return;
  }
  insKey = key;
  if (!s) {
    body.innerHTML = '<p class="empty">Put the cursor in a scene to see its details.</p>';
    return;
  }
  const bd = readBreakdown(headNode);
  const found = capsInScene(s, r).filter((w) => !Object.values(bd).join(',').toUpperCase().split(/\s*,\s*/).includes(w));
  body.innerHTML = '<h2 class="scene-name">' + escapeHtml(s.number) + '. ' + escapeHtml(s.location || 'Untitled scene') + '</h2><p class="facts">' + facts + '</p>' +
    '<label>Synopsis<textarea class="field" id="ins-syn" rows="3" placeholder="What happens, in a line">' + escapeHtml(headNode.getAttribute('data-syn') || '') + '</textarea></label>' +
    '<div class="pair"><div><span class="lab">Color</span>' + swatches(headNode.getAttribute('data-color')) + '</div></div>' +
    '<label>Status<select class="field" id="ins-status">' + STATUSES.map((x) => '<option' + (x === (headNode.getAttribute('data-status') || '') ? ' selected' : '') + ' value="' + x + '">' + (x || 'None') + '</option>').join('') + '</select></label>' +
    (s.cast.length ? '<div><span class="lab">Speaking</span><div class="chips">' + s.cast.map((c) => '<button type="button" class="chip" data-char="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>').join('') + '</div></div>' : '') +
    (canAlt ? '<section><h4>Alternate lines</h4>' + altsHtml(block, alts) + '</section>' : '') +
    '<details' + (Object.keys(bd).length ? ' open' : '') + '><summary>Breakdown</summary>' +
    (found.length ? '<p class="muted">In capitals in this scene. Tap to add to Props.</p><div class="chips">' + found.map((w) => '<button type="button" class="chip add" data-found="' + escapeHtml(w) + '">+ ' + escapeHtml(w) + '</button>').join('') + '</div>' : '') +
    BREAKDOWN.map((c) => '<label class="row">' + c + '<input class="field" data-bd-set="' + c + '" value="' + escapeHtml(bd[c] || '') + '" placeholder="Comma separated"></label>').join('') + '</details>' +
    '<div class="stack"><button type="button" class="btn" data-scene-do="brk">' + (block.hasAttribute('data-brk') ? 'Remove page break' : 'Start this line on a new page') + '</button>' +
    '<button type="button" class="btn" data-scene-do="omit">' + (s.omitted ? 'Restore scene' : 'Omit scene, keep its number') + '</button></div>';

  $('ins-syn').addEventListener('input', () => { setAttr(headNode, 'data-syn', $('ins-syn').value.trim()); contentChanged('note'); });
  $('ins-status').addEventListener('change', () => { setAttr(headNode, 'data-status', $('ins-status').value); contentChanged('edit', 'status'); });
  body.querySelectorAll('[data-color-set]').forEach((b) => b.addEventListener('click', () => { setAttr(headNode, 'data-color', b.dataset.colorSet); contentChanged('edit', 'scene color'); }));
  body.querySelectorAll('[data-char]').forEach((b) => b.addEventListener('click', () => openCharacter(b.dataset.char)));
  const saveBd = () => {
    const next = {};
    body.querySelectorAll('[data-bd-set]').forEach((i) => { if (i.value.trim()) next[i.dataset.bdSet] = i.value.trim(); });
    setAttr(headNode, 'data-bd', Object.keys(next).length ? JSON.stringify(next) : '');
    contentChanged('note');
  };
  body.querySelectorAll('[data-bd-set]').forEach((i) => i.addEventListener('input', saveBd));
  body.querySelectorAll('[data-found]').forEach((b) => b.addEventListener('click', () => {
    const props = body.querySelector('[data-bd-set="Props"]');
    props.value = props.value.trim() ? props.value.trim().replace(/,$/, '') + ', ' + b.dataset.found.toLowerCase() : b.dataset.found.toLowerCase();
    b.remove();
    saveBd();
  }));
  body.querySelector('[data-scene-do="omit"]').addEventListener('click', () => omitScene(at));
  body.querySelector('[data-scene-do="brk"]').addEventListener('click', () => { setAttr(block, 'data-brk', block.hasAttribute('data-brk') ? '' : '1'); contentChanged('edit', 'page break'); });
  wireAlts(body, block);
}

function omitScene(index) {
  const s = layout.scenes[index];
  const node = layout.elements[s.el].node;
  if (!s.omitted && !docSettings().sceneNumbers) setDocSettings({ sceneNumbers: true });
  setAttr(node, 'data-omit', s.omitted ? '' : '1');
  contentChanged('edit', s.omitted ? 'restore scene' : 'omit scene');
  say(s.omitted ? 'Scene restored' : 'Scene omitted. Its text is kept and can be restored.');
}

// Words written in capitals in action lines are usually props or sounds.
function capsInScene(s, r) {
  const names = new Set(r.cast.map((c) => c.name));
  const out = [];
  for (let i = s.el + 1; i <= s.last; i += 1) {
    const el = layout.elements[i];
    if (el.type !== 'action') continue;
    (el.text.match(/(?<![\p{L}\p{N}])[\p{Lu}][\p{Lu}'\u2019-]{2,}(?: [\p{Lu}][\p{Lu}'\u2019-]{2,})*/gu) || []).forEach((w) => {
      if (!names.has(w) && !Array.from(names).some((n) => n.split(' ').includes(w)) && !out.includes(w)) out.push(w);
    });
  }
  return out.slice(0, 12);
}

// --- Alternate lines: other versions of a line, one keystroke apart.
function readAlts(block) {
  try {
    const list = JSON.parse(block.getAttribute('data-alts') || 'null');
    if (!Array.isArray(list) || !list.length) return null;
    const on = Math.min(list.length - 1, Number(block.getAttribute('data-alt')) || 0);
    list[on] = getPureText(block);
    return { list: list, on: on };
  } catch (_) { return null; }
}
function writeAlts(block, list, on, text) {
  if (text != null) { block.textContent = text; if (!text) block.innerHTML = '<br>'; }
  if (list.length < 2) { block.removeAttribute('data-alts'); block.removeAttribute('data-alt'); return; }
  block.setAttribute('data-alts', JSON.stringify(list));
  block.setAttribute('data-alt', String(on));
}
function addAlternate(block) {
  const a = readAlts(block) || { list: [getPureText(block)], on: 0 };
  a.list.push('');
  writeAlts(block, a.list, a.list.length - 1, '');
  contentChanged('edit', 'alternate');
  EDITOR.focus({ preventScroll: true });
  setCaret(block, 0);
  onSelection();
}
function pickAlternate(block, index) {
  const a = readAlts(block);
  if (!a || !a.list[index] && a.list[index] !== '') return;
  let list = a.list;
  let on = index;
  // An alternate that was never written is not worth keeping.
  if (!list[a.on].trim() && list.length > 1) { list = list.filter((_, i) => i !== a.on); if (on > a.on) on -= 1; }
  writeAlts(block, list, on, list[on]);
  contentChanged('edit', 'alternate');
}
function cycleAlternate(block, delta) {
  const a = readAlts(block);
  if (!a) return false;
  pickAlternate(block, (a.on + delta + a.list.length) % a.list.length);
  placeCaretAtEnd(block);
  const b = readAlts(block);
  if (b) say('Version ' + (b.on + 1) + ' of ' + b.list.length);
  return true;
}
function altsHtml(block, a) {
  return (a ? '<ul class="alts">' + a.list.map((t, i) => '<li class="' + (i === a.on ? 'on' : '') + '"><button type="button" data-alt-pick="' + i + '">' + (escapeHtml(t) || '<em>Type the new version in the script</em>') + '</button>' +
    '<button type="button" class="icon-btn" data-alt-del="' + i + '" aria-label="Delete this version">' + icon('x') + '</button></li>').join('') + '</ul>' : '<p class="muted">Try another version of this line without losing this one.</p>') +
    '<button type="button" class="btn" data-alt-add>' + icon('plus') + 'Add a version</button>';
}
function wireAlts(body, block) {
  const add = body.querySelector('[data-alt-add]');
  if (add) add.addEventListener('click', () => addAlternate(block));
  body.querySelectorAll('[data-alt-pick]').forEach((b) => b.addEventListener('click', () => pickAlternate(block, Number(b.dataset.altPick))));
  body.querySelectorAll('[data-alt-del]').forEach((b) => b.addEventListener('click', () => {
    const a = readAlts(block);
    const i = Number(b.dataset.altDel);
    const list = a.list.filter((_, n) => n !== i);
    const on = i < a.on ? a.on - 1 : Math.min(a.on, list.length - 1);
    writeAlts(block, list, on, i === a.on ? list[on] : null);
    contentChanged('edit', 'alternate');
  }));
}

// ===== Revisions, scene numbers and page locking =====

function revisedLines() { return layout.elements.filter((el) => el.rev); }
function startRevision() {
  const pro = docSettings();
  const level = pro.topRevision + 1;
  autoDraft(true, 'Before ' + revisionColor(level).name + ' revision');
  setDocSettings({ revision: level, topRevision: level });
  say(revisionColor(level).name + ' revision started. Every change is now marked.', 'success');
  scheduleLayout();
}
function stepRevision(delta) {
  const flat = layout.elements;
  const here = flat.findIndex((e) => e.node === currentBlock());
  const list = flat.map((e, i) => (e.rev ? i : -1)).filter((i) => i >= 0);
  if (!list.length) return;
  const next = delta > 0 ? list.find((i) => i > here) : list.slice().reverse().find((i) => i < here);
  goToBlock(flat[next == null ? (delta > 0 ? list[0] : list[list.length - 1]) : next].node);
}
async function clearRevisions() {
  if (!(await ask({ title: 'Clear every revision mark?', text: 'The words stay as they are now. Only the marks and what each line used to say are removed.', ok: 'Clear marks', danger: true }))) return;
  getFlatBlocks().forEach((b) => { b.removeAttribute('data-rev'); b.removeAttribute('data-rev-from'); });
  setDocSettings({ revision: 0, topRevision: 0 });
  contentChanged('edit', 'clear marks');
  scheduleLayout();
}
function lockNumbers(on) {
  freshLayout();
  layout.scenes.forEach((s) => setAttr(layout.elements[s.el].node, 'data-num', on ? s.number : ''));
  setDocSettings(on ? { numbersLocked: true, sceneNumbers: true } : { numbersLocked: false });
  contentChanged('edit', on ? 'lock numbers' : 'unlock numbers');
  scheduleLayout();
}
function lockPages(on) {
  if (on) freshLayout();
  getFlatBlocks().forEach((b) => { b.removeAttribute('data-lp'); b.removeAttribute('data-lo'); });
  if (on) {
    layout.pages.forEach((p) => {
      const it = p.items.find((x) => !x.more && !x.contd);
      const b = it && layout.blocks[it.block];
      if (!b) return;
      const node = layout.elements[b.first].node;
      if (node.hasAttribute('data-lp')) return;
      node.setAttribute('data-lp', p.label);
      if (it.from && !b.lines[it.from].cells) node.setAttribute('data-lo', String(b.lines[it.from].start));
    });
  }
  setDocSettings({ pagesLocked: on });
  contentChanged('edit', on ? 'lock pages' : 'unlock pages');
  scheduleLayout();
}

function inspectRevise(body) {
  const pro = docSettings();
  const lines = revisedLines();
  const key = ['revise', pro.revision, pro.topRevision, lines.length, pro.sceneNumbers, pro.numbersLocked, pro.pagesLocked].join('|');
  if (key === insKey) return;
  insKey = key;
  const now = pro.revision ? revisionColor(pro.revision) : null;
  const next = revisionColor(pro.topRevision + 1);
  const dot = (c) => '<span class="dot" style="background:' + c.hex + '"></span>';
  const counts = {};
  lines.forEach((l) => { counts[l.rev] = (counts[l.rev] || 0) + 1; });
  body.innerHTML = '<section><h4>Revision</h4>' +
    (now ? '<p>' + dot(now) + '<strong>' + now.name + '</strong> is on. Changed words get an asterisk in the margin.</p>' : '<p class="muted">Turn this on once a draft is out with readers or crew. Every line you change after that gets an asterisk.</p>') +
    Object.keys(counts).map((lv) => '<p class="facts">' + dot(revisionColor(Number(lv))) + revisionColor(Number(lv)).name + ': ' + counts[lv] + (counts[lv] === 1 ? ' line' : ' lines') + '</p>').join('') +
    '<div class="stack"><button type="button" class="btn ' + (now ? '' : 'primary') + '" data-r="start">' + dot(next) + 'Start ' + next.name + ' revision</button>' +
    (pro.topRevision ? '<button type="button" class="btn" data-r="toggle">' + (now ? 'Stop marking changes' : 'Keep marking as ' + revisionColor(pro.topRevision).name) + '</button>' : '') +
    (lines.length ? '<div class="pair"><button type="button" class="btn" data-r="prev">Previous change</button><button type="button" class="btn" data-r="next">Next change</button></div>' : '') +
    (pro.topRevision ? '<button type="button" class="btn" data-r="clear">Clear all marks…</button>' : '') + '</div></section>' +
    '<section><h4>Scene numbers</h4><label class="check"><input type="checkbox" id="r-num"' + (pro.sceneNumbers ? ' checked' : '') + '> Show scene numbers</label>' +
    '<p class="muted">' + (pro.numbersLocked ? 'Locked. A scene added after 12 becomes 12A.' : 'Lock them when the script goes into production, so nobody’s breakdown shifts.') + '</p>' +
    '<button type="button" class="btn" data-r="numbers">' + icon(pro.numbersLocked ? 'unlock' : 'lock') + (pro.numbersLocked ? 'Unlock and renumber' : 'Lock scene numbers') + '</button></section>' +
    '<section><h4>Pages</h4><p class="muted">' + (pro.pagesLocked ? 'Locked. New material spills onto A pages, so page 40 stays page 40.' : 'Locking keeps every page where it is. Longer pages spill onto 12A.') + '</p>' +
    '<button type="button" class="btn" data-r="pages">' + icon(pro.pagesLocked ? 'unlock' : 'lock') + (pro.pagesLocked ? 'Unlock pages' : 'Lock pages') + '</button></section>';
  const run = {
    start: startRevision,
    toggle: () => { setDocSettings({ revision: pro.revision ? 0 : pro.topRevision }); scheduleLayout(); },
    prev: () => stepRevision(-1), next: () => stepRevision(1), clear: clearRevisions,
    numbers: () => lockNumbers(!docSettings().numbersLocked), pages: () => lockPages(!docSettings().pagesLocked)
  };
  body.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { run[b.dataset.r](); renderInspector(); }));
  $('r-num').addEventListener('change', () => { setDocSettings({ sceneNumbers: $('r-num').checked }); scheduleLayout(); });
}
layoutListeners.push(() => {
  const pro = docSettings();
  const chip = $('revision-chip');
  const parts = [pro.revision ? revisionColor(pro.revision).name + ' revision' : '', pro.pagesLocked ? 'Pages locked' : ''].filter(Boolean);
  chip.hidden = !parts.length;
  chip.textContent = parts.join(' · ');
  chip.style.setProperty('--tag', pro.revision ? revisionColor(pro.revision).hex : 'transparent');
});
$('revision-chip').addEventListener('click', () => showInspector('revise'));

// ===== Drafts =====

const auto = { doc: '', html: '', at: 0 };
// Quietly keeps a copy at most every ten minutes, and before big changes.
async function autoDraft(force, name) {
  const doc = getActiveDoc();
  if (!doc) return;
  const html = getEditorHtmlForStorage();
  if (auto.doc !== doc.id) { auto.doc = doc.id; auto.html = html; auto.at = Date.now(); if (!name) return; }
  if (html === auto.html && !name) return;
  if (!force && Date.now() - auto.at < 600000) return;
  auto.html = html;
  auto.at = Date.now();
  try {
    await Drafts.save({ docId: doc.id, name: name || '', auto: true, html: html, pages: layout ? layout.pages.length : 0, words: layout ? getReport().words : 0 });
    if (insTab === 'drafts') { insKey = ''; renderInspector(); }
  } catch (_) {}
}
setInterval(() => autoDraft(false), 60000);

async function saveDraft() {
  const doc = getActiveDoc();
  const existing = await Drafts.list(doc.id).catch(() => []);
  const n = existing.filter((d) => !d.auto).length + 1;
  const name = await ask({ title: 'Save this draft', value: 'Draft ' + n, ok: 'Save draft' });
  if (!name) return;
  try {
    await Drafts.save({ docId: doc.id, name: name, auto: false, html: getEditorHtmlForStorage(), pages: layout.pages.length, words: getReport().words });
    if (navigator.storage && navigator.storage.persist && !/Firefox/.test(navigator.userAgent)) navigator.storage.persist().catch(() => {});
    say('Saved “' + name + '”', 'success');
  } catch (_) { say('This browser would not store the draft. Export a copy instead.', 'error'); }
  insKey = '';
  renderInspector();
}

async function inspectDrafts(body) {
  const id = getActiveDocId();
  if (insKey === 'drafts|' + id) return;
  insKey = 'drafts|' + id;
  let list = [];
  let failed = false;
  try { list = await Drafts.list(id); } catch (_) { failed = true; }
  if (insTab !== 'drafts') return;
  body.innerHTML = '<div class="stack"><button type="button" class="btn primary" data-d="save">' + icon('flag') + 'Save this draft</button></div>' +
    (failed ? '<p class="muted">This browser is blocking draft storage, which private windows often do.</p>' : '') +
    '<button type="button" class="btn" data-d="merge">' + icon('compare') + 'Review a co-writer’s version</button>' +
    (list.length ? '<ul class="drafts">' + list.map((d) => '<li data-id="' + d.id + '"><button type="button" class="row-main" data-d="compare"><strong>' + escapeHtml(d.name || 'Automatic copy') + '</strong><span>' + escapeHtml(ago(d.at)) + ' · ' + (d.pages || 1) + (d.pages > 1 ? ' pages' : ' page') + '</span></button>' +
      '<button type="button" class="icon-btn" data-d="delete" aria-label="Delete draft">' + icon('trash') + '</button></li>').join('') + '</ul>'
      : '<p class="muted">Saved drafts appear here. Courius also keeps an automatic copy every ten minutes while you write.</p>') +
    '<p class="muted">Drafts live in this browser. The backup on the Writing Tools home page includes them.</p>';
  body.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.d === 'save') { saveDraft(); return; }
    if (b.dataset.d === 'merge') { reviewFromFile(); return; }
    const draft = list.find((d) => d.id === b.closest('li').dataset.id);
    if (b.dataset.d === 'compare') { compareDraft(draft); return; }
    if (await ask({ title: 'Delete “' + (draft.name || 'Automatic copy') + '”?', ok: 'Delete draft', danger: true })) {
      await Drafts.remove(draft.id);
      insKey = '';
      renderInspector();
    }
  }));
}

function elementsFromHtml(html) {
  const box = document.createElement('div');
  box.appendChild(parseScriptHtml(html));
  return Array.from(box.querySelectorAll('.' + ELEMENT_TYPES.join(',.'))).map((n) => ({ type: n.className, text: getPureText(n) }));
}
function markWords(text, other) {
  let at = 0;
  let out = '';
  WTLayout.changedRanges(other, text).forEach(([s, e]) => { out += escapeHtml(text.slice(at, s)) + '<mark>' + escapeHtml(text.slice(s, e)) + '</mark>'; at = e; });
  return out + escapeHtml(text.slice(at));
}
function compareDraft(draft) {
  const ops = WTLayout.compare(elementsFromHtml(draft.html), readElements());
  const changed = ops.filter((o) => o.op !== 'same').length;
  let gap = false;
  const rows = ops.map((o, i) => {
    if (o.op === 'same') {
      // Unchanged stretches fold away, keeping one line of context.
      const near = [ops[i - 1], ops[i + 1]].some((x) => x && x.op !== 'same');
      if (!near) { const first = !gap; gap = true; return first ? '<p class="skip">…</p>' : ''; }
      gap = false;
      return '<p class="' + o.b.type + '">' + escapeHtml(o.b.text) + '</p>';
    }
    gap = false;
    if (o.op === 'add') return '<p class="add ' + o.b.type + '">' + escapeHtml(o.b.text) + '</p>';
    if (o.op === 'del') return '<p class="del ' + o.a.type + '">' + escapeHtml(o.a.text) + '</p>';
    return '<p class="del ' + o.a.type + '">' + markWords(o.a.text, o.b.text) + '</p><p class="add ' + o.b.type + '">' + markWords(o.b.text, o.a.text) + '</p>';
  }).join('');
  openSheet((draft.name || 'Automatic copy') + ' and the script now', changed ? '<p class="legend"><span class="del">In that draft</span><span class="add">In the script now</span></p><div class="diff">' + rows + '</div>' : '<p>Nothing has changed since this draft.</p>', {
    wide: true,
    foot: '<button type="button" class="btn" id="cmp-open">Open as a new script</button><button type="button" class="btn primary" id="cmp-restore">Go back to this draft</button>'
  });
  $('cmp-open').addEventListener('click', () => { SHEET.close(); addDoc(((getActiveDoc() || {}).name || 'Script') + ', ' + (draft.name || 'earlier copy'), draft.html, {}, false); });
  $('cmp-restore').addEventListener('click', async () => {
    SHEET.close();
    await autoDraft(true, 'Before going back');
    EDITOR.textContent = '';
    EDITOR.appendChild(parseScriptHtml(draft.html));
    flushMutations();
    seedTexts();
    contentChanged('edit', 'going back to a draft');
    say('Back to “' + (draft.name || 'automatic copy') + '”. Undo returns you to where you were.', 'success');
  });
}

// ===== Format check =====

function inspectCheck(body) {
  const issues = WTLayout.lint(layout);
  const key = 'check|' + issues.map((i) => i.el + i.code).join();
  if (key === insKey) return;
  insKey = key;
  const fixable = issues.filter((i) => i.fix && ['remove', 'collapse'].includes(i.fix.action));
  body.innerHTML = issues.length
    ? '<p class="facts">' + issues.length + (issues.length === 1 ? ' thing' : ' things') + ' to look at</p>' + (fixable.length > 1 ? '<div class="stack"><button type="button" class="btn" data-fixall>Fix ' + fixable.length + ' spacing problems</button></div>' : '') +
      '<ul class="issues">' + issues.slice(0, 200).map((x, i) => '<li><button type="button" class="row-main" data-go="' + i + '"><strong>' + escapeHtml(x.message) + '</strong><span>Page ' + layout.pages[layout.info[x.el].page].label + (layout.elements[x.el].text.trim() ? ' · ' + escapeHtml(layout.elements[x.el].text.trim().slice(0, 60)) : '') + '</span></button>' +
      (x.fix ? '<button type="button" class="btn small" data-fix="' + i + '">' + ({ remove: 'Remove', append: 'Add DAY', collapse: 'Fix', rename: 'Merge' })[x.fix.action] + '</button>' : '') + '</li>').join('') + '</ul>'
    : '<p class="empty">Clean. No orphaned dialogue, missing times of day, near-duplicate names or stray blank lines.</p>';
  const nodeOf = (x) => layout.elements[x.el].node;
  const fix = (x, node) => {
    if (x.fix.action === 'remove') node.remove();
    if (x.fix.action === 'append') { const n = getPureText(node).length; replaceRange(node, n, n, x.fix.text); }
    if (x.fix.action === 'collapse') { const t = getPureText(node); replaceRange(node, 0, t.length, t.replace(/([^.!?:"\u201d\u2019')\]\s]) {2,}/g, '$1 ')); }
    if (x.fix.action === 'rename') renameCharacter(x.fix.from, x.fix.to, false);
  };
  body.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => goToBlock(nodeOf(issues[Number(b.dataset.go)]))));
  body.querySelectorAll('[data-fix]').forEach((b) => b.addEventListener('click', () => { const x = issues[Number(b.dataset.fix)]; fix(x, nodeOf(x)); contentChanged('edit', 'fix'); }));
  const all = body.querySelector('[data-fixall]');
  if (all) all.addEventListener('click', () => { fixable.map((x) => [x, nodeOf(x)]).forEach(([x, n]) => fix(x, n)); contentChanged('edit', 'fixes'); });
}

// ===== Board =====

// Where the big turns usually land, as a share of the script.
const TEMPLATES = {
  sketch: { label: 'Sketch', marks: [[0, 'Normal world'], [12, 'First unusual thing'], [30, 'Game, beat 1'], [50, 'Game, beat 2'], [70, 'Game, beat 3'], [92, 'Button']] },
  half: { label: 'Half hour', marks: [[0, 'Cold open'], [10, 'Act one'], [38, 'Act two'], [68, 'Act three'], [93, 'Tag']] },
  hour: { label: 'One hour', marks: [[0, 'Teaser'], [9, 'Act one'], [28, 'Act two'], [46, 'Act three'], [64, 'Act four'], [82, 'Act five']] },
  feature: { label: 'Feature, three acts', marks: [[0, 'Opening'], [11, 'Inciting event'], [25, 'Act two'], [50, 'Midpoint'], [75, 'Low point'], [88, 'Climax']] }
};
let boardView = 'cards';

function renderBoard() { keepFocus($('board'), drawBoard); }
function drawBoard() {
  const root = $('board');
  if (!layout || (root.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName))) return;
  const pro = docSettings();
  const r = getReport();
  const total = Math.max(1, layout.totalLines);
  const scroll = root.scrollTop;
  const strip = r.scenes.map((s, i) => {
    const el = layout.elements[s.el];
    return '<button type="button" class="seg-scene" data-scene="' + i + '" data-tint="' + escapeHtml(el.color || '') + '" style="flex-grow:' + s.lines + '" data-tip="' + escapeHtml(s.number + '. ' + (s.location || 'Untitled') + '\n' + WTLayout.formatEighths(s.eighths) + ' pages, page ' + s.pageLabel + (el.syn ? '\n' + el.syn : '')) + '" aria-label="' + escapeHtml(s.number + ' ' + s.heading) + '"></button>';
  }).join('');
  const t = TEMPLATES[pro.template];
  const marks = t ? '<div class="marks">' + t.marks.map(([at, name], i) => '<span style="left:' + at + '%;max-width:' + ((t.marks[i + 1] || [100])[0] - at) + '%">' + name + '</span>').join('') + '</div>' : '';
  const card = (s, i) => {
    const el = layout.elements[s.el];
    return '<article class="card' + (s.omitted ? ' omitted' : '') + '" draggable="true" data-scene="' + i + '" data-tint="' + escapeHtml(el.color || '') + '">' +
      '<header><span class="num">' + escapeHtml(s.number) + '</span><button type="button" class="name" data-b="open">' + escapeHtml(s.location || 'Untitled scene') + '</button><button type="button" class="icon-btn" data-b="menu" aria-label="Scene options" aria-haspopup="menu">' + icon('more') + '</button></header>' +
      '<textarea data-b="syn" rows="1" placeholder="What happens?" aria-label="Synopsis">' + escapeHtml(el.syn || '') + '</textarea>' +
      '<footer><span>' + escapeHtml([s.setting, s.time].filter(Boolean).join(' ')) + '</span><span class="grow"></span>' + (el.status ? '<span class="chip">' + escapeHtml(el.status) + '</span>' : '') + '<span>' + WTLayout.formatEighths(s.eighths) + '</span></footer></article>';
  };
  let cards = '';
  r.scenes.forEach((s, i) => {
    const prev = layout.elements[s.el - 1];
    if (prev && prev.type === 'act' && !/^\s*END/i.test(prev.text)) cards += '<h3 class="act-head">' + escapeHtml(prev.text) + '</h3>';
    cards += card(s, i);
  });
  const beats = pro.beats || [];
  root.innerHTML = '<div class="page-head"><h1>Board</h1><div class="seg"><button type="button" data-view-set="cards" aria-pressed="' + (boardView === 'cards') + '">Cards</button><button type="button" data-view-set="outline" aria-pressed="' + (boardView === 'outline') + '">Outline</button></div><span class="grow"></span>' +
    '<label class="inline">Structure<select class="field" id="b-template"><option value="">None</option>' + Object.keys(TEMPLATES).map((k) => '<option value="' + k + '"' + (k === pro.template ? ' selected' : '') + '>' + TEMPLATES[k].label + '</option>').join('') + '</select></label>' +
    '<button type="button" class="btn" data-b="hive">' + icon('ideas') + 'From BeatHive</button><button type="button" class="btn primary" data-b="add">' + icon('plus') + 'Scene</button></div>' +
    (r.scenes.length ? '<div class="strip-wrap"><div class="strip">' + strip + '</div>' + marks + '</div>' : '') +
    '<div class="cards ' + boardView + '">' + (cards || '<p class="empty">No scenes yet. Add one, or bring in beats from BeatHive.</p>') + '</div>' +
    '<section class="beats"><h2>Loose beats</h2><p class="muted">Moments you know you want but have not placed. Turn one into a scene when it finds its spot.</p><ul>' +
    beats.map((b, i) => '<li><textarea rows="1" data-beat="' + i + '" aria-label="Beat">' + escapeHtml(b) + '</textarea><button type="button" class="btn small" data-beat-scene="' + i + '">Make scene</button><button type="button" class="icon-btn" data-beat-del="' + i + '" aria-label="Delete beat">' + icon('x') + '</button></li>').join('') +
    '</ul><form id="beat-form"><input class="field" id="beat-new" placeholder="Add a beat and press Enter" aria-label="New beat" autocomplete="off"></form></section>';
  root.scrollTop = scroll;
  root.querySelectorAll('textarea').forEach(fitArea);
}
function fitArea(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; }

function addScene(syn, heading, afterIndex) {
  const flat = getFlatBlocks();
  const nodes = [buildBlock({ type: 'scene-heading', text: heading || 'INT. ', syn: syn || '' }), makeLine('action')];
  if (flat.length === 1 && !getPureText(flat[0]).trim()) flat[0].replaceWith(nodes[0], nodes[1]);
  else {
    let last = afterIndex != null && layout.scenes[afterIndex] ? sceneNodes(afterIndex).pop() : EDITOR.lastElementChild;
    nodes.forEach((n) => { last.after(n); last = n; });
  }
  return nodes[0];
}
$('board').addEventListener('click', (e) => {
  const view = e.target.closest('[data-view-set]');
  if (view) { boardView = view.dataset.viewSet; renderBoard(); return; }
  const seg = e.target.closest('.seg-scene');
  if (seg) { const c = $('board').querySelector('.card[data-scene="' + seg.dataset.scene + '"]'); c.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.classList.add('ping'); setTimeout(() => c.classList.remove('ping'), 900); return; }
  const make = e.target.closest('[data-beat-scene]');
  const del = e.target.closest('[data-beat-del]');
  if (make || del) {
    const beats = docSettings().beats.slice();
    const i = Number((make || del).dataset[make ? 'beatScene' : 'beatDel']);
    const [text] = beats.splice(i, 1);
    setDocSettings({ beats: beats });
    if (make) { addScene(text); contentChanged('edit', 'new scene'); }
    freshLayout();
    renderBoard();
    return;
  }
  const b = e.target.closest('[data-b]');
  if (!b) return;
  const cardEl = b.closest('.card');
  const i = cardEl ? Number(cardEl.dataset.scene) : -1;
  if (b.dataset.b === 'open') { setWorkspace('write'); goToBlock(layout.elements[layout.scenes[i].el].node); }
  if (b.dataset.b === 'add') {
    const node = addScene('');
    contentChanged('edit', 'new scene');
    freshLayout();
    setWorkspace('write');
    goToBlock(node);
  }
  if (b.dataset.b === 'hive') bringBeats();
  if (b.dataset.b === 'menu') cardMenu(b, i);
});
$('board').addEventListener('input', (e) => {
  if (e.target.dataset.b === 'syn') {
    const i = Number(e.target.closest('.card').dataset.scene);
    setAttr(layout.elements[layout.scenes[i].el].node, 'data-syn', e.target.value.trim());
    contentChanged('note');
  }
  if (e.target.dataset.beat) {
    const beats = docSettings().beats.slice();
    beats[Number(e.target.dataset.beat)] = e.target.value;
    setDocSettings({ beats: beats });
  }
  if (e.target.tagName === 'TEXTAREA') fitArea(e.target);
});
$('board').addEventListener('change', (e) => { if (e.target.id === 'b-template') { setDocSettings({ template: e.target.value }); renderBoard(); } });
$('board').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('beat-new').value.trim();
  if (!text) return;
  setDocSettings({ beats: docSettings().beats.concat([text]) });
  $('beat-new').blur();
  renderBoard();
  $('beat-new').focus();
});
wireSceneDrag($('board'), 'x');
function cardMenu(anchor, i) {
  const s = layout.scenes[i];
  const node = layout.elements[s.el].node;
  const paint = (c) => () => { setAttr(node, 'data-color', c); contentChanged('edit', 'scene color'); };
  openMenu(anchor, [
    { label: 'Open in script', icon: 'write', run: () => { setWorkspace('write'); goToBlock(node); } },
    i ? { label: 'Move earlier', icon: 'up', run: () => moveScene(i, i - 1) } : null,
    i < layout.scenes.length - 1 ? { label: 'Move later', icon: 'down', run: () => moveScene(i, i + 2) } : null,
    { label: s.omitted ? 'Restore scene' : 'Omit scene', icon: 'x', run: () => omitScene(i) },
    { heading: 'Color' }, { label: 'None', checked: !node.getAttribute('data-color'), run: paint('') }
  ].concat(CARD_COLORS.map((c) => ({ label: c[0].toUpperCase() + c.slice(1), checked: node.getAttribute('data-color') === c, run: paint(c) }))));
}
// Pulls a BeatHive ladder onto the board as loose beats or as scenes.
function bringBeats() {
  const state = readJson('writingtools_beathive_v2', {});
  const lines = (l) => [l.base, l.weird].concat((l.rungs || []).map((x) => x && x.text), [l.button]).map((x) => String(x || '').trim()).filter(Boolean);
  const ladders = (Array.isArray(state.ladders) ? state.ladders : []).filter((l) => l && lines(l).length);
  openSheet('From BeatHive', ladders.length ? '<p class="muted">Bring a ladder in as loose beats you can place, or as scenes right away.</p><ul class="rows">' + ladders.map((l, i) =>
    '<li><div class="row-main"><strong>' + escapeHtml(String(l.name || l.game || 'Untitled ladder').slice(0, 90)) + '</strong><span>' + lines(l).length + ' beats</span></div><button type="button" class="btn small" data-l="' + i + '">As beats</button><button type="button" class="btn small" data-ls="' + i + '">As scenes</button></li>').join('') + '</ul>'
    : '<p>No ladders yet. Build one in BeatHive and it will show up here.</p>', { foot: '<button type="button" class="btn" id="hive-open">Open BeatHive</button>' });
  $('hive-open').addEventListener('click', () => { SHEET.close(); setWorkspace('ideas', 'BeatHive'); });
  SHEET.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => {
    setDocSettings({ beats: docSettings().beats.concat(lines(ladders[Number(b.dataset.l)])) });
    SHEET.close();
    renderBoard();
  }));
  SHEET.querySelectorAll('[data-ls]').forEach((b) => b.addEventListener('click', () => {
    lines(ladders[Number(b.dataset.ls)]).forEach((text) => addScene(text));
    contentChanged('edit', 'scenes from BeatHive');
    SHEET.close();
    freshLayout();
    renderBoard();
  }));
}

// ===== Reports =====

let reportTab = 'scenes';
function renderReports() {
  if (!layout) return;
  const root = $('reports');
  const r = getReport();
  const tile = (label, value, note) => '<div class="tile"><span>' + label + '</span><strong>' + value + '</strong>' + (note ? '<small>' + note + '</small>' : '') + '</div>';
  const talk = r.words ? Math.round(r.dialogueWords / Math.max(1, r.dialogueWords + r.actionWords) * 100) : 0;
  const longest = r.scenes.reduce((n, s) => Math.max(n, s.eighths), 1);
  const columns = r.scenes.map((s, i) => '<button type="button" data-scene="' + i + '" style="--h:' + Math.max(2, s.eighths / longest * 100) + '%" data-tip="' + escapeHtml(s.number + '. ' + (s.location || 'Untitled') + '\n' + WTLayout.formatEighths(s.eighths) + ' pages\n' + Math.round(s.dialogueWords / Math.max(1, s.dialogueWords + s.actionWords) * 100) + '% dialogue') + '" aria-label="Scene ' + escapeHtml(s.number) + ', ' + WTLayout.formatEighths(s.eighths) + ' pages"><i></i></button>').join('');
  const data = reportTable(reportTab, r);
  root.innerHTML = '<div class="page-head"><h1>Reports</h1><span class="grow"></span><button type="button" class="btn" data-writing>' + icon('flag') + 'Your writing</button></div><div class="tiles">' +
    tile('Pages', WTLayout.formatEighths(layout.eighths), layout.pages.length + (layout.pages.length === 1 ? ' sheet' : ' sheets')) + tile('Runtime', runtime(r.seconds).replace('~', ''), 'at a page a minute') +
    tile('Scenes', r.scenes.length, r.locations.length + (r.locations.length === 1 ? ' location' : ' locations')) + tile('Speaking parts', r.cast.length, r.speeches + ' speeches') +
    tile('Dialogue', talk + '%', 'of ' + (r.dialogueWords + r.actionWords).toLocaleString() + ' words') + '</div>' +
    (r.scenes.length > 1 ? '<figure class="columns"><figcaption>Scene length <span class="muted">longest ' + WTLayout.formatEighths(longest) + ' pages</span></figcaption><div style="max-width:' + r.scenes.length * 28 + 'px">' + columns + '</div></figure>' : '') +
    '<div class="tabs report-tabs"><div role="tablist" aria-label="Reports">' + [['scenes', 'Scenes'], ['cast', 'Characters'], ['places', 'Locations'], ['breakdown', 'Breakdown']].map(([k, l]) => '<button type="button" role="tab" data-report="' + k + '" aria-selected="' + (k === reportTab) + '">' + l + '</button>').join('') +
    '</div><span class="grow"></span><button type="button" class="btn small" data-csv>' + icon('download') + 'CSV</button></div>' +
    (data.rows.length ? '<div class="table-wrap"><table><thead><tr>' + data.head.map((h, i) => '<th' + (data.num.includes(i) ? ' class="n"' : '') + '>' + h + '</th>').join('') + '</tr></thead><tbody>' +
      data.rows.map((row, i) => '<tr' + (data.links ? ' data-link="' + escapeHtml(data.links[i]) + '" tabindex="0"' : '') + '>' + row.map((c, n) => '<td' + (data.num.includes(n) ? ' class="n"' : '') + '>' + (n === data.bar ? '<span class="share"><i style="width:' + parseFloat(c) + '%"></i></span>' : '') + escapeHtml(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
      : '<p class="empty">' + data.empty + '</p>');
}
function reportTable(tab, r) {
  if (tab === 'cast') {
    const total = Math.max(1, r.dialogueWords);
    return {
      head: ['Character', 'Speeches', 'Words', 'Share', 'Scenes', 'Longest speech', 'First appears'], num: [1, 2, 3, 4, 5], bar: 3, empty: 'Nobody speaks yet.',
      rows: r.cast.map((c) => [c.name, c.speeches, c.words, Math.round(c.words / total * 100) + '%', c.scenes.length, c.longest + ' words', c.scenes.length ? 'Scene ' + r.scenes[c.scenes[0]].number : '']), links: r.cast.map((c) => 'char:' + c.name)
    };
  }
  if (tab === 'places') {
    return {
      head: ['Location', 'Setting', 'Times', 'Scenes', 'Pages'], num: [3, 4], empty: 'Locations come from your scene headings.',
      rows: r.locations.map((l) => [l.name, l.settings.join(', '), l.times.join(', '), l.scenes.map((i) => r.scenes[i].number).join(', '), WTLayout.formatEighths(l.eighths)]), links: r.locations.map((l) => 'scene:' + l.scenes[0])
    };
  }
  if (tab === 'breakdown') {
    const rows = [];
    const links = [];
    r.scenes.forEach((s, i) => {
      const bd = readBreakdown(layout.elements[s.el].node);
      Object.keys(bd).forEach((k) => bd[k].split(',').map((x) => x.trim()).filter(Boolean).forEach((item) => { rows.push([k, item, s.number, s.location]); links.push('scene:' + i); }));
    });
    return { head: ['Category', 'Item', 'Scene', 'Location'], num: [], empty: 'Tag props, wardrobe and effects in the inspector’s Breakdown section and they collect here.', rows: rows, links: links };
  }
  return {
    head: ['No.', 'Set', 'Location', 'Time', 'Page', 'Length', 'Speaking', 'Synopsis', 'Status'], num: [5], empty: 'No scenes yet.',
    rows: r.scenes.map((s) => { const el = layout.elements[s.el]; return [s.number, s.setting, s.omitted ? 'OMITTED' : s.location, s.time, s.pageLabel, WTLayout.formatEighths(s.eighths), s.cast.join(', '), el.syn || '', el.status || '']; }),
    links: r.scenes.map((_, i) => 'scene:' + i)
  };
}
function followLink(link) {
  if (!link) return;
  if (link.startsWith('char:')) { openCharacter(link.slice(5)); return; }
  setWorkspace('write');
  goToBlock(layout.elements[layout.scenes[Number(link.slice(6))].el].node);
}
$('reports').addEventListener('click', (e) => {
  const tab = e.target.closest('[data-report]');
  if (tab) { reportTab = tab.dataset.report; renderReports(); return; }
  if (e.target.closest('[data-writing]')) { openWriting(); return; }
  if (e.target.closest('[data-csv]')) {
    const d = reportTable(reportTab, getReport());
    // A leading = + - @ would run as a formula in a spreadsheet.
    const cell = (v) => { const s = String(v == null ? '' : v); return '"' + (/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'; };
    download('\ufeff' + [d.head].concat(d.rows).map((row) => row.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8', fileName('csv').replace(/\.csv$/, '-' + reportTab + '.csv'));
    return;
  }
  const col = e.target.closest('[data-scene]');
  if (col) { followLink('scene:' + col.dataset.scene); return; }
  const row = e.target.closest('tr[data-link]');
  if (row) followLink(row.dataset.link);
});
$('reports').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('tr[data-link]')) followLink(e.target.dataset.link); });

// Everything one character says, in order: the fastest way to hear a voice drift.
function openCharacter(name) {
  const r = getReport();
  let who = '';
  let html = '';
  let scene = -1;
  layout.elements.forEach((el, i) => {
    if (el.type === 'character') { who = WTLayout.cueName(el.text); return; }
    if (el.type !== 'dialogue' && el.type !== 'parenthetical') { who = ''; return; }
    if (who !== name || !el.text.trim()) return;
    if (r.sceneOf[i] !== scene) { scene = r.sceneOf[i]; const s = r.scenes[scene]; html += '<h4>' + (s ? escapeHtml(s.number + '. ' + s.location) : 'Before the first scene') + '</h4>'; }
    html += '<button type="button" class="said ' + el.type + '" data-line="' + i + '">' + escapeHtml(el.text) + '</button>';
  });
  const c = r.cast.find((x) => x.name === name);
  openSheet(name, (c ? '<p class="facts">' + c.speeches + ' speeches · ' + c.words + ' words · longest ' + c.longest + '</p>' : '') + '<div class="lines">' + (html || '<p class="empty">No lines yet.</p>') + '</div>', {
    wide: true, foot: '<button type="button" class="btn" id="ch-rename">' + icon('pencil') + 'Rename</button><button type="button" class="btn" id="ch-sides">' + icon('download') + 'Sides PDF</button>'
  });
  SHEET.querySelectorAll('[data-line]').forEach((b) => b.addEventListener('click', () => { SHEET.close(); setWorkspace('write'); goToBlock(layout.elements[Number(b.dataset.line)].node); }));
  $('ch-rename').addEventListener('click', () => askRename(name));
  $('ch-sides').addEventListener('click', () => { SHEET.close(); downloadPDF({ highlight: name, onlyPages: pagesWith(name), titlePage: false }, fileName('pdf').replace(/\.pdf$/, '-sides-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.pdf')); });
}

// --- Shared tooltip for the strip and the columns.
const TIP = document.createElement('div');
TIP.id = 'tip';
TIP.hidden = true;
document.body.appendChild(TIP);
function showTip(target) {
  if (!target) { TIP.hidden = true; return; }
  const [first, ...rest] = target.dataset.tip.split('\n');
  TIP.innerHTML = '<strong>' + escapeHtml(first) + '</strong>' + rest.map((l) => '<span>' + escapeHtml(l) + '</span>').join('');
  // A dialog is drawn above the rest of the page, so the tip goes inside it.
  (target.closest('dialog') || document.body).appendChild(TIP);
  TIP.hidden = false;
  const r = target.getBoundingClientRect();
  TIP.style.left = Math.max(8, Math.min(r.left + r.width / 2 - TIP.offsetWidth / 2, window.innerWidth - TIP.offsetWidth - 8)) + 'px';
  TIP.style.top = (r.top - TIP.offsetHeight - 8 > 0 ? r.top - TIP.offsetHeight - 8 : r.bottom + 8) + 'px';
}
document.addEventListener('mouseover', (e) => showTip(e.target.closest ? e.target.closest('[data-tip]') : null));
document.addEventListener('focusin', (e) => showTip(e.target.closest('[data-tip]')));

// ===== Table read =====

const Read = { on: false, paused: false, at: 0, timer: 0, rate: 1, mute: '', action: true, run: 0 };
const speech = window.speechSynthesis || null;
function voices() { return speech ? speech.getVoices() : []; }
// Each character keeps the same voice; unassigned ones are spread across
// the voices the device has for the script's language.
function voiceFor(name) {
  const all = voices();
  if (!all.length) return null;
  const picked = all.find((v) => v.voiceURI === prefs.voices[name]);
  if (picked) return picked;
  const lang = (navigator.language || 'en').slice(0, 2);
  const pool = all.filter((v) => v.lang.slice(0, 2) === lang);
  const list = pool.length ? pool : all;
  if (!name) return list.find((v) => v.default) || list[0];
  const order = getReport().cast.findIndex((c) => c.name === name);
  return list[(order + 1) % list.length];
}
function readable(i) {
  const el = layout.elements[i];
  if (!el || !el.text.trim() || el.omit) return false;
  if (el.type === 'character' || el.type === 'parenthetical') return false;
  return el.type === 'dialogue' || Read.action;
}
function speakerAt(i) {
  for (let j = i; j >= 0; j -= 1) {
    if (layout.elements[j].type === 'character') return WTLayout.cueName(layout.elements[j].text);
    if (!['dialogue', 'parenthetical'].includes(layout.elements[j].type)) return '';
  }
  return '';
}
function startTableRead() {
  if (Read.on) { pauseRead(); return; }
  freshLayout();
  setWorkspace('write');
  const at = layout.elements.findIndex((e) => e.node === currentBlock());
  Read.on = true;
  Read.paused = false;
  Read.at = Math.max(0, at);
  if (!layout.elements.some((_, i) => readable(i))) { Read.on = false; say('There is nothing to read yet.'); return; }
  document.body.toggleAttribute('data-reading', true);
  drawReadBar();
  readFrom(Read.at);
}
function stopRead() {
  Read.on = false;
  Read.run += 1;
  clearTimeout(Read.timer);
  if (speech) speech.cancel();
  document.body.removeAttribute('data-reading');
  EDITOR.querySelectorAll('[data-reading]').forEach((n) => n.removeAttribute('data-reading'));
  $('read-bar').hidden = true;
}
function pauseRead() {
  Read.paused = !Read.paused;
  if (Read.paused) { Read.run += 1; clearTimeout(Read.timer); if (speech) speech.cancel(); drawReadBar(); } else readFrom(Read.at);
}
function stepRead(delta) {
  let i = Read.at + delta;
  while (i >= 0 && i < layout.elements.length && !readable(i)) i += delta;
  if (i < 0 || i >= layout.elements.length) return;
  Read.paused = false;
  readFrom(i);
}
function readFrom(start) {
  const run = Read.run += 1;
  clearTimeout(Read.timer);
  if (speech) speech.cancel();
  let i = start;
  while (i < layout.elements.length && !readable(i)) i += 1;
  if (i >= layout.elements.length) { stopRead(); say('End of script'); return; }
  Read.at = i;
  const el = layout.elements[i];
  const who = el.type === 'dialogue' ? speakerAt(i) : '';
  EDITOR.querySelectorAll('[data-reading]').forEach((n) => n.removeAttribute('data-reading'));
  el.node.setAttribute('data-reading', '');
  const r = el.node.getBoundingClientRect();
  const m = MAIN.getBoundingClientRect();
  if (r.top < m.top + 60 || r.bottom > m.bottom - 120) MAIN.scrollTop += r.top - m.top - m.height * 0.35;
  drawReadBar(who);
  const next = () => { if (Read.on && !Read.paused && Read.run === run) readFrom(i + 1); };
  const pace = Math.max(900, el.text.split(/\s+/).length / 2.6 * 1000 / Read.rate);
  const voice = voiceFor(who);
  // Your own part goes quiet for as long as it takes to say it.
  if (!voice || (Read.mute && who === Read.mute)) { Read.timer = setTimeout(next, pace); return; }
  const text = el.type === 'scene-heading' ? el.text.toLowerCase().replace(/^\s*int\.?\s*\/\s*ext\.?/, 'interior, exterior,').replace(/^\s*int\.?\s/, 'interior, ').replace(/^\s*ext\.?\s/, 'exterior, ') : el.text;
  const parts = text.match(/[^.!?]+[.!?]*["\u201d\u2019')]*\s*/g) || [text];
  parts.forEach((part, n) => {
    const u = new SpeechSynthesisUtterance(part);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = Read.rate;
    if (n === parts.length - 1) { u.onend = next; u.onerror = (e) => { if (e.error !== 'canceled' && e.error !== 'interrupted') Read.timer = setTimeout(next, pace); }; }
    speech.speak(u);
  });
}
function drawReadBar(who) {
  const bar = $('read-bar');
  bar.hidden = false;
  const cast = getReport().cast.map((c) => c.name);
  bar.innerHTML = '<button type="button" class="icon-btn" data-read="prev" aria-label="Previous line">' + icon('up') + '</button><button type="button" class="btn primary" data-read="pause">' + icon(Read.paused ? 'play' : 'pause') + (Read.paused ? 'Play' : 'Pause') + '</button><button type="button" class="icon-btn" data-read="next" aria-label="Next line">' + icon('down') + '</button>' +
    '<strong class="who">' + escapeHtml(who || (Read.paused ? 'Paused' : 'Narrator')) + (Read.mute && who === Read.mute ? ' · your line' : '') + '</strong>' +
    '<label>I’ll read<select class="field" data-read-set="mute"><option value="">Nobody</option>' + cast.map((c) => '<option' + (c === Read.mute ? ' selected' : '') + '>' + escapeHtml(c) + '</option>').join('') + '</select></label>' +
    '<label>Speed<select class="field" data-read-set="rate">' + [0.8, 1, 1.2, 1.5].map((x) => '<option value="' + x + '"' + (x === Read.rate ? ' selected' : '') + '>' + x + '×</option>').join('') + '</select></label>' +
    '<label class="check"><input type="checkbox" data-read-set="action"' + (Read.action ? ' checked' : '') + '> Action</label>' +
    (voices().length ? '<button type="button" class="btn" data-read="voices">' + icon('voice') + 'Voices</button>' : '<span class="muted">No voices on this device, so lines are timed silently.</span>') +
    '<button type="button" class="icon-btn" data-read="stop" aria-label="Stop table read">' + icon('x') + '</button>';
}
$('read-bar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-read]');
  if (b) ({ prev: () => stepRead(-1), next: () => stepRead(1), pause: pauseRead, stop: stopRead, voices: openVoices })[b.dataset.read]();
});
$('read-bar').addEventListener('change', (e) => {
  const k = e.target.dataset.readSet;
  if (k === 'mute') Read.mute = e.target.value;
  if (k === 'rate') Read.rate = Number(e.target.value);
  if (k === 'action') Read.action = e.target.checked;
  if (!Read.paused) readFrom(Read.at);
});
function openVoices() {
  if (!Read.paused) pauseRead();
  const all = voices();
  const row = (name, label) => { const now = voiceFor(name); return '<label class="row">' + escapeHtml(label) + '<select class="field" data-voice="' + escapeHtml(name) + '">' + all.map((v) => '<option value="' + escapeHtml(v.voiceURI) + '"' + (v === now ? ' selected' : '') + '>' + escapeHtml(v.name) + '</option>').join('') + '</select></label>'; };
  openSheet('Voices', '<div class="form">' + row('', 'Narrator') + getReport().cast.map((c) => row(c.name, c.name)).join('') + '</div>');
  SHEET.querySelectorAll('[data-voice]').forEach((s) => s.addEventListener('change', () => {
    prefs.voices[s.dataset.voice] = s.value;
    setPref('voices', prefs.voices);
    speech.cancel();
    const u = new SpeechSynthesisUtterance(s.dataset.voice ? 'Hi, I’m ' + s.dataset.voice.toLowerCase() + '.' : 'Fade in.');
    u.voice = all.find((v) => v.voiceURI === s.value);
    speech.speak(u);
  }));
}
if (speech) window.addEventListener('pagehide', () => speech.cancel());

// ===== Palette commands that belong to Pro =====

function proCommands() {
  const pro = docSettings();
  return [
    ['Save Draft', 'Keep a named copy to compare with later', saveDraft, 'version snapshot'],
    ['Compare Drafts', 'See what changed since a saved draft', () => showInspector('drafts'), 'diff history versions'],
    ['Format Check', 'Orphans, missing times, similar names', () => showInspector('check'), 'lint errors'],
    [pro.revision ? 'Stop Revision Marks' : 'Start Revision', 'Mark every change from here on', () => { if (pro.revision) { setDocSettings({ revision: 0 }); scheduleLayout(); } else { if (!isPro()) setMode('pro'); startRevision(); } }, 'asterisk colored pages'],
    [pro.numbersLocked ? 'Unlock Scene Numbers' : 'Lock Scene Numbers', '', () => lockNumbers(!pro.numbersLocked), 'production'],
    [pro.pagesLocked ? 'Unlock Pages' : 'Lock Pages', '', () => lockPages(!pro.pagesLocked), 'production'],
    ['Add Alternate Line', 'Another version of the current line', () => { const b = currentBlock(); if (b) addAlternate(b); }, 'alt version']
  ];
}
