/**
 * Writing Tools Suite - making room
 *
 * Browsers give the whole suite about five million characters, half that in
 * Safari. Scripts you are not writing in, and recovery copies, are stored
 * compressed once space gets short, which makes them several times smaller.
 * Nothing changes until then, and everything here reads both forms.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./vendor/lz-string/lz-string.min.js'));
  else root.WTPack = factory(root.LZString);
})(typeof self !== 'undefined' ? self : this, function (LZ) {
  'use strict';

  var MARK = '\u0001lz:';
  var CROWDED = 1500000;
  var DOCS = 'writingtools_courius_docs_v1';
  var ACTIVE = 'writingtools_courius_active_doc_v1';
  var OPEN = 'writingtools_courius_storage';
  var DOC = 'writingtools_courius_doc_';
  var SNAPS = 'writingtools_courius_snapshots_v1';

  function isPacked(value) { return typeof value === 'string' && value.slice(0, MARK.length) === MARK; }
  // Checked before anything is replaced, so a script can never be stored in a
  // form that does not open again.
  function pack(text) {
    if (isPacked(text) || text.length < 4000) return text;
    var out = MARK + LZ.compressToUTF16(text);
    return out.length < text.length && unpack(out) === text ? out : text;
  }
  function unpack(value) {
    return isPacked(value) ? LZ.decompressFromUTF16(value.slice(MARK.length)) || '' : value;
  }
  function keys(storage) {
    var list = [];
    for (var i = 0; i < storage.length; i += 1) list.push(storage.key(i));
    return list;
  }
  function used(storage) { return keys(storage).reduce(function (n, k) { return n + k.length + (storage.getItem(k) || '').length; }, 0); }
  // Compresses every parked script that is not yet. Returns whether that helped.
  function makeRoom(storage) {
    var saved = 0;
    keys(storage).forEach(function (k) {
      if (k.indexOf(DOC) !== 0) return;
      var was = storage.getItem(k) || '';
      var now = pack(was);
      if (now === was) return;
      try { storage.setItem(k, now); saved += was.length - now.length; } catch (_) {}
    });
    return saved > 0;
  }
  // How a parked script should be written right now.
  function parked(storage, text) {
    if (used(storage) + text.length < CROWDED) return text;
    makeRoom(storage);
    return pack(text);
  }

  // ----- Backup files -----

  // Who this browser is while writing together, and edits not yet filed, stay
  // here: another computer restored from a backup is another writer.
  function ours(key) { return key.indexOf('writingtools_courius_live_') !== 0 && (key.indexOf('writingtools_') === 0 || key.indexOf('thisButThat') === 0 || key === 'courius_theme_v2'); }
  function list(value) { try { var l = JSON.parse(value || '[]'); return Array.isArray(l) ? l : []; } catch (_) { return []; } }
  // Backups hold plain text, so they can be read without this suite.
  function collect(storage) {
    var data = {};
    keys(storage).filter(ours).forEach(function (k) {
      var v = storage.getItem(k);
      if (v == null) return;
      data[k] = unpack(v);
      if (k === SNAPS) data[k] = JSON.stringify(list(v).map(function (s) { return Object.assign({}, s, { payload: unpack(String(s.payload || '')) }); }));
    });
    return data;
  }
  /**
   * Puts a backup back. Scripts in it replace the copies here; scripts that
   * are only here stay in the list. Either all of it is restored or nothing.
   */
  function restore(storage, entries) {
    var before = {};
    keys(storage).filter(ours).forEach(function (k) { before[k] = storage.getItem(k); });
    var next = Object.assign({}, before);
    Object.keys(entries).filter(ours).forEach(function (k) { if (typeof entries[k] === 'string') next[k] = entries[k]; });

    if (typeof entries[DOCS] === 'string') {
      var theirs = list(entries[DOCS]);
      var kept = list(before[DOCS]).filter(function (d) { return d && !theirs.some(function (t) { return t.id === d.id; }); });
      var open = before[ACTIVE];
      if (kept.some(function (d) { return d.id === open; })) next[DOC + open] = before[OPEN] || '';
      next[DOCS] = JSON.stringify(theirs.concat(kept));
      // The script open in the backup is not parked as well.
      if (typeof entries[ACTIVE] === 'string') delete next[DOC + entries[ACTIVE]];
    }
    // Tabs that are open now see that something newer was saved.
    Object.keys(next).forEach(function (k) { if (/_revision_v1$/.test(k)) next[k] = String(Math.max(parseInt(next[k], 10) || 0, parseInt(before[k], 10) || 0) + 1); });

    var write = function (data) {
      keys(storage).filter(ours).forEach(function (k) { if (data[k] == null) storage.removeItem(k); });
      // Shrinking first leaves room for what grows.
      Object.keys(data).sort(function (a, b) { return data[a].length - (storage.getItem(a) || '').length - data[b].length + (storage.getItem(b) || '').length; })
        .forEach(function (k) { if (storage.getItem(k) !== data[k]) storage.setItem(k, data[k]); });
    };
    var size = Object.keys(next).reduce(function (n, k) { return n + next[k].length; }, 0);
    if (size > CROWDED) {
      Object.keys(next).forEach(function (k) { if (k.indexOf(DOC) === 0) next[k] = pack(next[k]); });
      if (next[SNAPS]) next[SNAPS] = JSON.stringify(list(next[SNAPS]).map(function (s) { return Object.assign({}, s, { payload: pack(String(s.payload || '')) }); }));
    }
    try { write(next); return true; } catch (_) {}
    delete next[SNAPS];
    try { write(next); return true; } catch (_) {}
    write(before);
    return false;
  }

  return { pack: pack, unpack: unpack, isPacked: isPacked, used: used, makeRoom: makeRoom, parked: parked, collect: collect, restore: restore, ours: ours, CROWDED: CROWDED };
});
