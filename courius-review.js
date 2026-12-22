'use strict';

// Reviewing someone else's version of the open script, change by change.
// The deciding is in courius-merge.js; this file reads the page into units,
// draws the choices and writes the result back as one undoable edit.

// A unit is one line, or a side-by-side pair. Blank lines, import markers and
// the hidden lines of an omitted scene travel with the unit above them.
function unitsFrom(nodes) {
  const units = [];
  const lead = [];
  let hiding = null;
  Array.from(nodes).forEach((node) => {
    if (isTitlePage(node)) return;
    const divider = node.className === 'scene-heading' || node.className === 'act';
    if (hiding && !divider) { hiding.nodes.push(node); return; }
    hiding = null;
    const dual = isDualWrapper(node);
    const text = isMarker(node) ? '' : dual ? Array.from(node.querySelectorAll('.dual-col > div'), (l) => getPureText(l).trim()).join('\n') : getPureText(node).trim();
    if (!text) { (units.length ? units[units.length - 1].nodes : lead).push(node); return; }
    const omitted = divider && node.hasAttribute('data-omit');
    const unit = { type: dual ? 'dual' : node.className, text: omitted ? 'OMITTED' : text, note: node.getAttribute('data-note') || '', noteColor: node.getAttribute('data-note-color') || '', nodes: [node] };
    units.push(unit);
    if (omitted) hiding = unit;
  });
  return { units: units, lead: lead };
}
function readVersion(html) {
  const box = document.createElement('div');
  box.appendChild(parseScriptHtml(html));
  const title = box.querySelector('.title-page-container');
  return Object.assign(unitsFrom(box.children), { title: title ? readTitlePage(title) : {} });
}

// The scripts here that a new file looks like a version of, closest first.
function lookalikes(html) {
  const theirs = readVersion(html).units;
  if (theirs.length < 6) return [];
  return getDocs().slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 12).map((d) => {
    const own = d.id === getActiveDocId() ? getEditorHtmlForStorage() : getDocContent(d.id);
    return { doc: d, score: WTMerge.similarity(readVersion(own).units, theirs) };
  }).filter((x) => x.score >= 0.4).sort((a, b) => b.score - a.score);
}

async function guessBase(theirs) {
  let drafts = [];
  try { drafts = await Drafts.list(getActiveDocId()); } catch (_) {}
  const best = WTMerge.bestBase(theirs, drafts.map((d) => ({ draft: d, units: readVersion(d.html).units })));
  return best ? { units: best.units, label: (best.draft.name || 'the automatic copy') + ' from ' + ago(best.draft.at) } : null;
}

const WHO = { theirs: 'Changed by them', mine: 'Changed by you', both: 'Changed by both', unknown: 'Different' };
const TITLE_LABELS = { title: 'Title', credit: 'Credit', author: 'Author', contact: 'Contact', draft: 'Draft' };

// name: what to call their version. o.baseHtml: the copy both came from, when
// it is known. o.done runs after merging.
async function startReview(name, html, o) {
  const opts = o || {};
  const theirs = readVersion(html);
  const mine = unitsFrom(EDITOR.children);
  const base = opts.baseHtml ? { units: readVersion(opts.baseHtml).units, label: 'the last copy saved to the file' } : await guessBase(theirs.units);
  const plan = WTMerge.plan(mine.units, theirs.units, base && base.units);
  const myTitle = collectTitlePage();
  const titleRows = Object.keys(TITLE_LABELS).filter((k) => theirs.title[k] && String(theirs.title[k]).trim() !== String(myTitle[k] || '').trim() && !(k === 'credit' && !myTitle.title));
  if (titleRows.length) plan.changes.unshift({ kind: 'title', who: 'unknown', pick: myTitle.title ? 'mine' : 'theirs', rows: [] });

  if (!plan.changes.length) {
    say(name + ' matches this script. There is nothing to merge.', 'success');
    if (opts.done) opts.done(false);
    return;
  }
  const startHtml = getEditorHtmlForStorage();
  const count = (who) => plan.changes.filter((c) => c.who === who).length;
  const n = plan.changes.length;
  const intro = plan.known
    ? 'Compared with ' + base.label + ', which both versions came from. ' + [[count('theirs'), 'by them'], [count('mine'), 'by you'], [count('both'), 'by both of you']].filter((x) => x[0]).map((x) => x[0] + ' ' + x[1]).join(', ') + '.'
    : 'Courius has no earlier copy that both versions came from, so it cannot tell who changed what. Your version stays unless you take theirs.';

  // Which scene each change is in, so a decision can be made without scrolling.
  let where = 'Before the first scene';
  const scene = new Map();
  plan.rows.forEach((r) => {
    const u = r.a || r.b;
    if (u.type === 'scene-heading') where = WTLayout.upper(u.text);
    if (r.change && !scene.has(r.change)) scene.set(r.change, where);
  });
  const line = (u, cls, other) => '<p class="' + cls + ' ' + (u.type === 'dual' ? 'action' : u.type) + '">' + (cls === 'same' ? '' : '<span class="sr-only">' + (cls === 'mine' ? 'Yours: ' : 'Theirs: ') + '</span>') + (other ? markWords(u.text, other.text) : escapeHtml(u.text)) + '</p>';
  const body = (c) => {
    if (c.kind === 'title') return titleRows.map((k) => '<p class="field-name">' + TITLE_LABELS[k] + '</p>' + (myTitle[k] ? '<p class="mine">' + escapeHtml(myTitle[k]) + '</p>' : '') + '<p class="theirs">' + escapeHtml(theirs.title[k]) + '</p>').join('');
    if (c.kind === 'note') return line(c.rows[0].a, 'same') + '<p class="theirs">Note: ' + escapeHtml(c.rows[0].b.note) + '</p>';
    return c.rows.map((r) => (r.op === 'edit' ? line(r.a, 'mine', r.b) + line(r.b, 'theirs', r.a) : r.op === 'add' ? line(r.b, 'theirs') : line(r.a, 'mine'))).join('');
  };
  const choice = (c) => {
    if (c.kind === 'add') return ['Leave out', 'Add it'];
    if (c.kind === 'del') return ['Keep it', 'Cut it'];
    if (c.kind === 'note') return ['Leave out', 'Add note'];
    return ['Keep mine', 'Take theirs'];
  };
  const what = (c) => ({ edit: 'Reworded', note: 'They left a note', title: 'The wording differs' }[c.kind] ||
    { theirsadd: 'They added this', theirsdel: 'They cut this', mineadd: 'You cut this', minedel: 'You added this' }[c.who + c.kind] || (c.kind === 'add' ? 'Only in their version' : 'Only in your version'));
  const cards = plan.changes.map((c, i) => {
    const labels = choice(c);
    return '<li class="change" data-change="' + i + '" data-who="' + c.who + '"><div class="change-top"><h3 id="chg-' + i + '">' + escapeHtml(c.kind === 'title' ? 'Title page' : scene.get(c)) + '</h3><span class="chip who">' + (c.kind === 'title' ? 'Different' : WHO[c.who]) + '</span></div>' +
      '<p class="muted">' + what(c) + '</p><div class="diff">' + body(c) + '</div>' +
      '<div class="seg" role="group" aria-labelledby="chg-' + i + '"><button type="button" data-pick="mine">' + labels[0] + '</button><button type="button" data-pick="theirs">' + labels[1] + '</button></div></li>';
  }).join('');

  openSheet('Review ' + name, '<p>' + n + (n === 1 ? ' difference. ' : ' differences. ') + escapeHtml(intro) + '</p>' +
    '<div class="review-all"><button type="button" class="btn small" data-all="mine">Keep all of mine</button><button type="button" class="btn small" data-all="theirs">Take all of theirs</button>' + (plan.known && n > 1 ? '<button type="button" class="btn small" data-all="auto">Keep both writers’ work</button>' : '') + '</div>' +
    '<ol class="changes">' + cards + '</ol>', {
    wide: true,
    foot: '<span class="grow muted" id="review-count" role="status"></span><button type="button" class="btn" id="review-open">Open theirs separately</button><button type="button" class="btn primary" id="review-go">Merge</button>'
  });
  const automatic = plan.changes.map((c) => c.pick);
  const paint = () => {
    SHEET.querySelectorAll('.change').forEach((li, i) => {
      li.dataset.picked = plan.changes[i].pick;
      li.querySelectorAll('[data-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pick === plan.changes[i].pick)));
    });
    const taking = plan.changes.filter((c) => c.pick === 'theirs').length;
    $('review-count').textContent = 'Taking ' + taking + ' of ' + n + ' from them';
    $('review-go').textContent = taking ? 'Merge ' + taking + (taking === 1 ? ' change' : ' changes') : 'Keep my version';
  };
  paint();
  SHEET.querySelector('.sheet-body').addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick]');
    const all = e.target.closest('[data-all]');
    if (pick) plan.changes[Number(pick.closest('[data-change]').dataset.change)].pick = pick.dataset.pick;
    if (all) plan.changes.forEach((c, i) => { c.pick = all.dataset.all === 'auto' ? automatic[i] : all.dataset.all; });
    if (pick || all) paint();
  });
  $('review-open').addEventListener('click', () => { SHEET.close(); addDoc(name, html, {}, false); });
  $('review-go').addEventListener('click', async () => {
    SHEET.close();
    if (getEditorHtmlForStorage() !== startHtml) { say('The script changed while you were reviewing. Open the review again.', 'error'); return; }
    const taking = plan.changes.filter((c) => c.pick === 'theirs').length;
    if (taking) {
      await autoDraft(true, 'Before merging ' + name);
      applyMerge(plan, mine, theirs, titleRows);
      say('Merged ' + taking + (taking === 1 ? ' change' : ' changes') + '. Undo takes it back.', 'success');
    }
    if (opts.done) opts.done(true);
  });
}

function applyMerge(plan, mine, theirs, titleRows) {
  const take = (node) => { ['data-num', 'data-lp', 'data-lo', 'data-rev', 'data-rev-from'].forEach((a) => { node.removeAttribute(a); node.querySelectorAll('[' + a + ']').forEach((n) => n.removeAttribute(a)); }); return node; };
  const order = mine.lead.slice();
  WTMerge.result(plan).forEach((r) => {
    if (r.use === 'theirs') { order.push(take(r.b.nodes[0])); return; }
    const node = r.a.nodes[0];
    if (r.use === 'edit') {
      if (r.a.type === 'dual' || r.b.type === 'dual') { order.push(take(r.b.nodes[0]), ...r.a.nodes.slice(1)); return; }
      // My line stays, with its notes, color and scene number. The words change.
      node.className = r.b.type;
      fillRuns(node, blockRuns(r.b.nodes[0]));
    }
    if (r.use === 'note') {
      const own = node.getAttribute('data-note');
      node.setAttribute('data-note', own ? own + '\n\n' + r.b.note : r.b.note);
      node.setAttribute('data-note-color', r.b.noteColor || 'blue');
    }
    order.push(...r.a.nodes);
  });
  const first = plan.changes[0];
  let title = EDITOR.querySelector(':scope > .title-page-container');
  if (first && first.kind === 'title' && first.pick === 'theirs') {
    const values = Object.assign({}, collectTitlePage());
    titleRows.forEach((k) => { values[k] = theirs.title[k]; });
    const fresh = buildTitlePage(values);
    if (title) title.replaceWith(fresh); else EDITOR.prepend(fresh);
    title = fresh;
  }
  const keep = new Set(order);
  Array.from(EDITOR.children).forEach((n) => { if (n !== title && !keep.has(n)) n.remove(); });
  order.forEach((n) => EDITOR.appendChild(n));
  if (!getFlatBlocks().length) EDITOR.appendChild(makeLine('scene-heading'));
  contentChanged('edit', 'merging');
  freshLayout();
}

// Picks a file and goes straight to the review, whatever it looks like.
function reviewFromFile() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: $('file-input').accept });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    let doc = null;
    try {
      doc = /\.pdf$/i.test(file.name) ? WTPdfImport.toDocument(await WTPdfImport.read(new Uint8Array(await file.arrayBuffer()))) : parseScriptText(await file.text(), file.name);
    } catch (_) {}
    if (!doc || !doc.elements.length) { say('No script found in ' + file.name + '.', 'error'); return; }
    setWorkspace('write');
    startReview(file.name, docToHtml(doc));
  });
  input.click();
}
