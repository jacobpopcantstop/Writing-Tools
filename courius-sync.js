/**
 * Courius - shared scripts
 *
 * One script that several people can change at once, on several computers,
 * online or not. Every copy keeps the same Yjs document: the order of the
 * lines, and each line's words, style and notes. Yjs guarantees that copies
 * which have seen the same edits are identical, in whatever order they
 * arrived. Nothing here touches the page, so it also runs in Node.
 *
 * A line is { id, type, runs: [{ text, b, i, u }], attrs: { name: value }, dual }
 * where dual is '' or 'group:0' / 'group:1' for the two sides of dual dialogue.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WTSync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LOCAL = 'local';
  const SEED = 'seed';
  const STYLES = ['b', 'i', 'u'];

  const newId = () => {
    const bytes = new Uint8Array(9);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => (b % 36).toString(36)).join('') + (Date.now() % 1296).toString(36);
  };

  // ----- Words -----

  const isLow = (code) => code >= 0xdc00 && code <= 0xdfff;
  // Pieces of `a` to replace to get `b`, last first so positions stay true.
  function textOps(a, b) {
    if (a === b) return [];
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s += 1;
    let e = 0;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e += 1;
    // Never split one emoji into two halves.
    while (s > 0 && (isLow(a.charCodeAt(s)) || isLow(b.charCodeAt(s)))) s -= 1;
    while (e > 0 && (isLow(a.charCodeAt(a.length - e)) || isLow(b.charCodeAt(b.length - e)))) e -= 1;
    const x = a.slice(s, a.length - e);
    const y = b.slice(s, b.length - e);
    const one = [{ at: s, del: x.length, ins: y }];
    if (x.length < 4 || y.length < 4) return one;
    // Several words changed: keep the ones between them, so someone else
    // typing there is not thrown out.
    const p = x.match(/\s+|[^\s]+/g) || [];
    const q = y.match(/\s+|[^\s]+/g) || [];
    if (p.length < 3 || q.length < 3 || p.length * q.length > 60000) return one;
    const w = q.length + 1;
    const t = new Uint16Array((p.length + 1) * w);
    for (let i = p.length - 1; i >= 0; i -= 1) {
      for (let j = q.length - 1; j >= 0; j -= 1) {
        t[i * w + j] = p[i] === q[j] ? t[(i + 1) * w + j + 1] + p[i].length : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
      }
    }
    const ops = [];
    let at = s;
    let open = null;
    let i = 0;
    let j = 0;
    while (i < p.length || j < q.length) {
      if (i < p.length && j < q.length && p[i] === q[j]) { at += p[i].length; i += 1; j += 1; open = null; continue; }
      if (!open) { open = { at: at, del: 0, ins: '' }; ops.push(open); }
      if (j >= q.length || (i < p.length && t[(i + 1) * w + j] >= t[i * w + j + 1])) { open.del += p[i].length; at += p[i].length; i += 1; } else { open.ins += q[j]; j += 1; }
    }
    return ops.reverse();
  }

  const styleOf = (r) => (r.b ? 1 : 0) | (r.i ? 2 : 0) | (r.u ? 4 : 0);
  const plain = (runs) => runs.map((r) => r.text).join('');
  function tidyRuns(runs) {
    const out = [];
    (runs || []).forEach((r) => {
      if (!r.text) return;
      const last = out[out.length - 1];
      if (last && styleOf(last) === styleOf(r)) last.text += r.text;
      else out.push({ text: r.text, b: !!r.b, i: !!r.i, u: !!r.u });
    });
    return out;
  }
  function deltaRuns(ytext) {
    return tidyRuns(ytext.toDelta().map((d) => {
      const f = d.attributes || {};
      return { text: typeof d.insert === 'string' ? d.insert : '', b: f.b, i: f.i, u: f.u };
    }));
  }
  const sameRuns = (a, b) => a.length === b.length && a.every((r, i) => r.text === b[i].text && styleOf(r) === styleOf(b[i]));

  function writeRuns(ytext, runs, had) {
    const next = tidyRuns(runs);
    const before = had || deltaRuns(ytext);
    if (sameRuns(before, next)) return;
    const from = plain(before);
    const to = plain(next);
    textOps(from, to).forEach((op) => {
      if (op.del) ytext.delete(op.at, op.del);
      if (op.ins) ytext.insert(op.at, op.ins);
    });
    const now = deltaRuns(ytext);
    if (sameRuns(now, next)) return;
    // Same words now; walk both and restyle the stretches that differ.
    const marks = (list) => { const out = []; let at = 0; list.forEach((r) => { out.push([at, at + r.text.length, styleOf(r)]); at += r.text.length; }); return out; };
    const a = marks(now);
    const b = marks(next);
    let i = 0;
    let j = 0;
    let at = 0;
    while (i < a.length && j < b.length) {
      const end = Math.min(a[i][1], b[j][1]);
      if (a[i][2] !== b[j][2]) {
        const want = {};
        STYLES.forEach((k, bit) => { if ((a[i][2] ^ b[j][2]) & (1 << bit)) want[k] = b[j][2] & (1 << bit) ? true : null; });
        ytext.format(at, end - at, want);
      }
      at = end;
      if (a[i][1] === end) i += 1;
      if (b[j][1] === end) j += 1;
    }
  }

  // ----- Order -----

  // Indexes of the longest run of positions that only goes up.
  function longestRise(list) {
    const tails = [];
    const prev = new Array(list.length).fill(-1);
    list.forEach((v, i) => {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (list[tails[mid]] < v) lo = mid + 1; else hi = mid; }
      if (lo) prev[i] = tails[lo - 1];
      tails[lo] = i;
    });
    const keep = new Set();
    for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) keep.add(k);
    return keep;
  }

  // Changes the shared list to `next`, touching as few entries as it can so
  // that lines nobody moved keep their place next to other people's edits.
  function writeOrder(yarray, next) {
    const now = yarray.toArray();
    let s = 0;
    while (s < now.length && s < next.length && now[s] === next[s]) s += 1;
    let e = 0;
    while (e < now.length - s && e < next.length - s && now[now.length - 1 - e] === next[next.length - 1 - e]) e += 1;
    const oldMid = now.slice(s, now.length - e);
    const newMid = next.slice(s, next.length - e);
    if (!oldMid.length && !newMid.length) return;
    const goal = new Map(newMid.map((id, i) => [id, i]));
    const seen = new Set();
    const shared = [];
    oldMid.forEach((id, i) => { if (goal.has(id) && !seen.has(id)) { seen.add(id); shared.push(i); } });
    const rise = longestRise(shared.map((i) => goal.get(oldMid[i])));
    const stay = new Set(shared.filter((_, k) => rise.has(k)));
    for (let i = oldMid.length - 1; i >= 0; i -= 1) {
      if (stay.has(i)) continue;
      let from = i;
      while (from > 0 && !stay.has(from - 1)) from -= 1;
      yarray.delete(s + from, i - from + 1);
      i = from;
    }
    const kept = new Set(Array.from(stay, (i) => oldMid[i]));
    let run = [];
    newMid.forEach((id, i) => {
      if (kept.has(id)) { if (run.length) { yarray.insert(s + i - run.length, run); run = []; } } else run.push(id);
    });
    if (run.length) yarray.insert(s + newMid.length - run.length, run);
  }

  // ----- Working out which line is which -----

  function closeness(a, b) {
    if (a === b) return 1;
    const n = Math.max(a.length, b.length);
    if (!n) return 1;
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s += 1;
    let e = 0;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e += 1;
    return (s + e) / n;
  }
  // Pairs [i, j] of lines that are the same line, both lists in order.
  function align(a, b, ka, kb) {
    const pairs = [];
    const step = (a0, a1, b0, b1) => {
      while (a0 < a1 && b0 < b1 && ka[a0] === kb[b0]) { pairs.push([a0, b0]); a0 += 1; b0 += 1; }
      while (a0 < a1 && b0 < b1 && ka[a1 - 1] === kb[b1 - 1]) { pairs.push([a1 - 1, b1 - 1]); a1 -= 1; b1 -= 1; }
      if (a0 >= a1 || b0 >= b1) return;
      // Lines that appear once on each side pin the two lists together.
      const count = new Map();
      for (let i = a0; i < a1; i += 1) { const c = count.get(ka[i]) || [0, 0, 0, 0]; c[0] += 1; c[2] = i; count.set(ka[i], c); }
      for (let j = b0; j < b1; j += 1) { const c = count.get(kb[j]); if (c) { c[1] += 1; c[3] = j; } }
      const once = Array.from(count.values()).filter((c) => c[0] === 1 && c[1] === 1).sort((x, y) => x[2] - y[2]);
      const rise = longestRise(once.map((c) => c[3]));
      const pins = once.filter((_, i) => rise.has(i));
      if (pins.length) {
        let i = a0;
        let j = b0;
        pins.forEach((c) => { step(i, c[2], j, c[3]); pairs.push([c[2], c[3]]); i = c[2] + 1; j = c[3] + 1; });
        step(i, a1, j, b1);
        return;
      }
      // What is left was edited: pair it up in order by likeness.
      if (a1 - a0 === 1 && b1 - b0 === 1) {
        if (a[a0].type === b[b0].type || closeness(plain(a[a0].runs), plain(b[b0].runs)) > 0.3) pairs.push([a0, b0]);
        return;
      }
      let from = a0;
      for (let j = b0; j < b1 && from < a1; j += 1) {
        const words = plain(b[j].runs);
        let best = -1;
        let score = 0.5;
        for (let i = from; i < Math.min(a1, from + 40); i += 1) {
          const c = closeness(plain(a[i].runs), words);
          if (c > score && words) { best = i; score = c; }
        }
        if (best >= 0) { pairs.push([best, j]); from = best + 1; }
      }
    };
    step(0, a.length, 0, b.length);
    return pairs;
  }
  const keyOf = (l) => l.type + '\u0001' + plain(l.runs);

  // Gives every line an id. Lines the page still knows keep theirs. Lines the
  // page rebuilt (after a reload, a merge, a restored draft) are matched to
  // the ones that went missing, so their history carries on.
  function adopt(known, read, lines) {
    const at = new Map(known.map((id, i) => [id, i]));
    const used = new Set();
    const ids = lines.map((l) => {
      if (!l.id || !at.has(l.id) || used.has(l.id)) return '';
      used.add(l.id);
      return l.id;
    });
    if (ids.every(Boolean)) return ids;
    let k = 0;
    while (k < lines.length) {
      if (ids[k]) { k += 1; continue; }
      let end = k;
      while (end < lines.length && !ids[end]) end += 1;
      const lo = k ? at.get(ids[k - 1]) + 1 : 0;
      const hi = end < lines.length ? at.get(ids[end]) : known.length;
      const lost = known.slice(lo, Math.max(lo, hi)).filter((id) => !used.has(id));
      if (lost.length) {
        const old = lost.map(read);
        const fresh = lines.slice(k, end);
        align(old, fresh, old.map(keyOf), fresh.map(keyOf)).forEach(([i, j]) => { ids[k + j] = lost[i]; used.add(lost[i]); });
      }
      k = end;
    }
    return ids.map((id) => id || newId());
  }

  // ----- The shared script -----

  const okAttr = {
    'data-color': (v) => /^[a-z]{0,16}$/i.test(v), 'data-note-color': (v) => /^[a-z]{0,16}$/i.test(v), 'data-status': (v) => v.length < 40,
    'data-num': (v) => v.length < 16, 'data-lp': (v) => v.length < 16, 'data-lo': (v) => /^\d{0,6}$/.test(v), 'data-alt': (v) => /^\d{0,3}$/.test(v),
    'data-rev': (v) => /^\d{0,3}$/.test(v), 'data-omit': (v) => v.length < 4, 'data-brk': (v) => v.length < 4
  };

  /**
   * Y       the Yjs library
   * o.types, o.attrs     what a line may be and carry; the rest is ignored
   * o.settings, o.title  names of the settings and title page fields to share
   */
  function open(Y, o) {
    const doc = new Y.Doc({ gc: true });
    const order = doc.getArray('order');
    const lines = doc.getMap('lines');
    const title = doc.getMap('title');
    const settings = doc.getMap('settings');
    const beats = doc.getArray('beats');
    const meta = doc.getMap('meta');
    const cache = new Map();
    const types = new Set(o.types);
    const attrs = new Set(o.attrs);
    const listeners = [];
    const senders = [];
    let ids = null;

    // Two people moving the same line at once leaves it in the list twice;
    // everyone agrees on the first one.
    function list() {
      if (ids) return ids;
      const seen = new Set();
      ids = order.toArray().filter((id) => {
        if (typeof id !== 'string' || seen.has(id) || !(lines.get(id) instanceof Y.Map)) return false;
        seen.add(id);
        return true;
      });
      return ids;
    }
    function read(id) {
      const have = cache.get(id);
      if (have) return have;
      const m = lines.get(id);
      const text = m && m.get('x');
      const type = m && m.get('t');
      const dual = m && m.get('d');
      const out = { id: id, type: types.has(type) ? type : 'action', runs: text instanceof Y.Text ? deltaRuns(text) : [], attrs: {}, dual: typeof dual === 'string' && /^[\w-]{1,24}:[01]$/.test(dual) ? dual : '' };
      if (m) m.forEach((v, k) => { if (attrs.has(k) && typeof v === 'string' && v.length < 200000 && (!okAttr[k] || okAttr[k](v))) out.attrs[k] = v; });
      cache.set(id, out);
      return out;
    }

    function writeLine(id, l) {
      let m = lines.get(id);
      if (!(m instanceof Y.Map)) {
        m = new Y.Map();
        const text = new Y.Text();
        m.set('t', l.type);
        m.set('x', text);
        if (l.dual) m.set('d', l.dual);
        Object.keys(l.attrs).forEach((k) => m.set(k, l.attrs[k]));
        lines.set(id, m);
        writeRuns(text, l.runs, []);
        return;
      }
      const was = read(id);
      if (was.type !== l.type) m.set('t', l.type);
      if (was.dual !== l.dual) { if (l.dual) m.set('d', l.dual); else m.delete('d'); }
      const text = m.get('x');
      if (text instanceof Y.Text) writeRuns(text, l.runs, was.runs);
      Object.keys(l.attrs).forEach((k) => { if (was.attrs[k] !== l.attrs[k]) m.set(k, l.attrs[k]); });
      Object.keys(was.attrs).forEach((k) => { if (l.attrs[k] == null) m.delete(k); });
    }
    const same = (a, b) => {
      if (a === b) return true;
      if (a.type !== b.type || a.dual !== b.dual || !sameRuns(a.runs, b.runs)) return false;
      const ka = Object.keys(a.attrs);
      return ka.length === Object.keys(b.attrs).length && ka.every((k) => a.attrs[k] === b.attrs[k]);
    };

    function writeMap(map, next, names) {
      names.forEach((k) => {
        if (!(k in next)) return;
        const v = next[k];
        if (v == null || v === '') { if (map.has(k)) map.delete(k); } else if (map.get(k) !== v) map.set(k, v);
      });
    }

    const undoer = new Y.UndoManager([order, lines, title], { trackedOrigins: new Set([LOCAL]), captureTimeout: 900 });

    // Takes the page as it is now. Returns the id of each line, in order.
    // now = { lines, title, settings, beats }; leave out what did not change.
    function push(now, how) {
      const h = how || {};
      let out = null;
      if (h.fresh) undoer.stopCapturing();
      doc.transact(() => {
        if (now.lines) {
          const tidy = now.lines.map((l) => ({ id: l.id, type: l.type, runs: tidyRuns(l.runs), attrs: l.attrs || {}, dual: l.dual || '' }));
          out = adopt(list(), read, tidy);
          const touched = [];
          tidy.forEach((l, i) => {
            const id = out[i];
            l.id = id;
            if (lines.has(id) && same(read(id), l)) return;
            writeLine(id, l);
            touched.push(id);
          });
          touched.forEach((id) => cache.delete(id));
          const cur = list();
          if (cur.length !== out.length || cur.some((id, i) => id !== out[i])) { writeOrder(order, out); ids = null; }
        }
        if (now.title) writeMap(title, now.title, o.title);
        if (now.settings) writeMap(settings, now.settings, o.settings);
        if (now.beats) writeBeats(now.beats);
        if (now.meta) writeMap(meta, now.meta, ['name', 'auto']);
      }, h.seed ? SEED : LOCAL);
      return out;
    }
    function writeBeats(next) {
      const now = beats.toArray();
      let s = 0;
      while (s < now.length && s < next.length && now[s] === next[s]) s += 1;
      let e = 0;
      while (e < now.length - s && e < next.length - s && now[now.length - 1 - e] === next[next.length - 1 - e]) e += 1;
      if (now.length - s - e) beats.delete(s, now.length - s - e);
      if (next.length - s - e) beats.insert(s, next.slice(s, next.length - e));
    }

    // Tells the page what somebody else (or undo) changed.
    let pending = null;
    const note = () => pending || (pending = { lines: new Set(), order: false, title: false, settings: false, beats: false });
    const mine = (tx) => tx.origin === LOCAL || tx.origin === SEED;
    order.observe((e, tx) => { ids = null; if (!mine(tx)) note().order = true; });
    lines.observeDeep((events, tx) => {
      events.forEach((e) => {
        if (e.target === lines) { ids = null; e.keysChanged.forEach((id) => { cache.delete(id); if (!mine(tx)) { note().lines.add(id); note().order = true; } }); } else { cache.delete(e.path[0]); if (!mine(tx)) note().lines.add(e.path[0]); }
      });
    });
    title.observe((e, tx) => { if (!mine(tx)) note().title = true; });
    settings.observe((e, tx) => { if (!mine(tx)) note().settings = true; });
    beats.observe((e, tx) => { if (!mine(tx)) note().beats = true; });
    doc.on('afterTransaction', (tx) => {
      const change = pending;
      pending = null;
      if (change) listeners.forEach((fn) => fn(change, tx.origin));
    });
    doc.on('update', (update, origin) => senders.forEach((fn) => fn(update, origin)));

    // A place in a line that stays put while others type around it.
    function anchor(id, offset) {
      const m = lines.get(id);
      const text = m && m.get('x');
      if (!(text instanceof Y.Text)) return null;
      return { l: id, p: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, Math.max(0, Math.min(offset, text.length)), -1)) };
    }
    function resolve(a) {
      if (!a || typeof a.l !== 'string') return null;
      const m = lines.get(a.l);
      const text = m && m.get('x');
      if (!(text instanceof Y.Text)) return null;
      try {
        const abs = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(a.p), doc);
        return { id: a.l, offset: abs && abs.type === text ? abs.index : 0 };
      } catch (_) { return null; }
    }

    return {
      doc: doc, undoer: undoer, list: list, read: read, push: push, anchor: anchor, resolve: resolve,
      onChange: (fn) => listeners.push(fn),
      onUpdate: (fn) => senders.push(fn),
      empty: () => !list().length,
      title: () => { const out = {}; o.title.forEach((k) => { if (typeof title.get(k) === 'string') out[k] = title.get(k); }); return out; },
      settings: () => { const out = {}; o.settings.forEach((k) => { if (settings.has(k)) out[k] = settings.get(k); }); return out; },
      beats: () => beats.toArray().filter((b) => typeof b === 'string'),
      name: () => ({ name: String(meta.get('name') || ''), auto: meta.get('auto') !== false }),
      state: () => Y.encodeStateAsUpdate(doc),
      vector: () => Y.encodeStateVector(doc),
      diff: (vector) => Y.encodeStateAsUpdate(doc, vector),
      apply: (update, from) => Y.applyUpdate(doc, update, from || 'remote'),
      undo: () => undoer.undo(),
      redo: () => undoer.redo(),
      close: () => { undoer.destroy(); doc.destroy(); }
    };
  }

  // ----- Text forms of a shared state -----

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromBase64(text) {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
    return out;
  }

  return { open: open, adopt: adopt, textOps: textOps, longestRise: longestRise, newId: newId, toBase64: toBase64, fromBase64: fromBase64, LOCAL: LOCAL };
});
