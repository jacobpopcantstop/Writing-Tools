/**
 * Courius - merging two versions of a script
 *
 * plan(mine, theirs, base) lists what differs between two versions, one
 * decision per change. A unit is { type, text } plus anything the caller
 * wants to keep with it. `base` is an older copy both came from. With it,
 * each change can be credited to one side; without it, nobody can tell.
 *
 * Plain JavaScript with no page access, so it can be tested on its own.
 */
(function (root) {
  'use strict';

  var Layout = typeof module !== 'undefined' && module.exports ? require('./courius-layout.js') : root.WTLayout;
  var CAPS = { 'scene-heading': 1, character: 1, transition: 1, shot: 1, act: 1 };

  // Apps disagree about curly quotes, spacing, capitals and (CONT'D).
  // None of those count as a change.
  function clean(type, text) {
    var t = String(text || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...')
      .replace(/\s*\u2014\s*|\s*--\s*/g, ' -- ').replace(/[\s\u00a0]+/g, ' ').trim();
    if (type === 'character') t = t.replace(/\s*\(\s*CONT'?D\s*\.?\s*\)/ig, '');
    return CAPS[type] ? Layout.upper(t) : t;
  }
  function plain(units) {
    return (units || []).map(function (u) { return { type: u.type, text: clean(u.type, u.text), unit: u }; })
      .filter(function (u) { return u.text; });
  }

  // How much two versions share, from 0 to 1.
  function similarity(a, b) {
    var A = plain(a);
    var B = plain(b);
    if (!A.length || !B.length) return 0;
    var seen = {};
    A.forEach(function (u) { var k = u.type + '|' + u.text; seen[k] = (seen[k] || 0) + 1; });
    var shared = 0;
    B.forEach(function (u) { var k = u.type + '|' + u.text; if (seen[k] > 0) { seen[k] -= 1; shared += 1; } });
    return 2 * shared / (A.length + B.length);
  }

  // The saved copy the other version most likely grew from. Later copies win
  // ties, because `candidates` comes newest first.
  function bestBase(theirs, candidates) {
    var best = null;
    var top = 0.3;
    (candidates || []).forEach(function (c) {
      var s = similarity(c.units, theirs);
      if (s > top) { top = s; best = c; }
    });
    return best;
  }

  function unchangedSince(base, next) {
    var kept = new Set();
    Layout.compare(base, next).forEach(function (o) { if (o.op === 'same') kept.add(o.b); });
    return kept;
  }

  function plan(mine, theirs, base) {
    var A = plain(mine);
    var B = plain(theirs);
    var known = !!(base && base.length);
    var O = known ? plain(base) : [];
    var oldMine = known ? unchangedSince(O, A) : null;
    var oldTheirs = known ? unchangedSince(O, B) : null;

    function author(op) {
      if (!known) return 'unknown';
      var a = op.a && oldMine.has(op.a);
      var b = op.b && oldTheirs.has(op.b);
      if (op.op === 'add') return b ? 'mine' : 'theirs';
      if (op.op === 'del') return a ? 'theirs' : 'mine';
      return a && !b ? 'theirs' : b && !a ? 'mine' : 'both';
    }

    var changes = [];
    var rows = [];
    var last = null;
    Layout.compare(A, B).forEach(function (op) {
      var row = { op: op.op, a: op.a && op.a.unit, b: op.b && op.b.unit, change: null };
      rows.push(row);
      if (op.op === 'same') {
        last = null;
        var note = String(row.b.note || '').trim();
        if (note && note !== String(row.a.note || '').trim()) {
          row.change = { kind: 'note', who: 'theirs', pick: 'theirs', rows: [row] };
          changes.push(row.change);
        }
        return;
      }
      var who = author(op);
      var type = (op.b || op.a).type;
      // Lines added or cut together are one decision, up to the next scene.
      var joins = last && op.op !== 'edit' && last.kind === op.op && last.who === who && type !== 'scene-heading' && type !== 'act';
      if (joins) last.rows.push(row);
      else {
        last = { kind: op.op, who: who, pick: who === 'theirs' ? 'theirs' : 'mine', rows: [row] };
        changes.push(last);
      }
      row.change = last;
      if (op.op === 'edit') last = null;
    });
    return { rows: rows, changes: changes, known: known };
  }

  // The merged script, in order: [{ use: 'mine'|'theirs'|'edit'|'note', a, b }].
  // 'edit' keeps my line, with whatever hangs on it, and takes their words.
  function result(p) {
    var out = [];
    p.rows.forEach(function (r) {
      var take = r.change && r.change.pick === 'theirs';
      if (r.op === 'same') out.push({ use: take ? 'note' : 'mine', a: r.a, b: r.b });
      else if (r.op === 'edit') out.push({ use: take ? 'edit' : 'mine', a: r.a, b: r.b });
      else if (r.op === 'add') { if (take) out.push({ use: 'theirs', b: r.b }); }
      else if (!take) out.push({ use: 'mine', a: r.a });
    });
    return out;
  }

  var api = { clean: clean, similarity: similarity, bestBase: bestBase, plan: plan, result: result };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WTMerge = api;
})(typeof window !== 'undefined' ? window : globalThis);
