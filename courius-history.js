/**
 * Courius - who changed what in a shared script
 *
 * Every line of a shared script carries who changed it last and when. This
 * file keeps a list of those changes, with the words before and after, in
 * this browser. Changes made while you were away are found the same way, by
 * comparing what arrives with the script as you left it.
 *
 * An entry is { line, who, at, scene, before, after, moved, fresh }.
 * before and after are { type, runs, note }, or null when the line was not
 * there. fresh means: made while you were away and not looked at yet.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WTHistory = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const JOIN = 15 * 60000;
  const words = (v) => (v ? v.runs.map((r) => r.text).join('') : '');
  const same = (a, b) => (!a || !b ? !a === !b : a.type === b.type && a.note === b.note && words(a) === words(b));
  // An empty line counts as no line.
  const some = (v) => (v && (words(v).trim() || v.note) ? v : null);

  // session is the shared script, from courius-sync.js. log is what an
  // earlier visit left behind, oldest first.
  function track(session, log) {
    let base = new Map();
    let over = new Map();   // for each scene heading, the one above it
    const take = (id) => { const l = session.read(id); return { type: l.type, runs: l.runs.map((r) => Object.assign({}, r)), note: l.attrs['data-note'] || '' }; };
    function headings() {
      const out = new Map();
      let last = '';
      session.list().forEach((id) => { if (session.read(id).type === 'scene-heading') { out.set(id, last); last = id; } });
      return out;
    }
    function start() {
      base = new Map(session.list().map((id) => [id, take(id)]));
      over = headings();
      session.touched();
    }
    // Turns what changed since the last call into entries. Returns the ones
    // that are new or different, and the ones that cancelled out.
    function collect(o) {
      const ids = session.touched();
      const out = { put: new Set(), drop: new Set() };
      if (!ids.length) return out;
      const sceneOf = new Map();
      let scene = '';
      session.list().forEach((id) => { const l = session.read(id); if (l.type === 'scene-heading') scene = words(l).trim(); sceneOf.set(id, scene); });
      const now = headings();
      ids.forEach((id) => {
        const before = some(base.get(id));
        const line = session.isShown(id) ? take(id) : null;
        const after = some(line);
        const moved = !!before && !!after && over.has(id) && now.has(id) && over.get(id) !== now.get(id);
        const by = session.signed(id);
        if (line) base.set(id, line); else base.delete(id);
        if (!by || (same(before, after) && !moved)) return;
        const above = line ? id : session.above(id);
        // More of the same: one entry for a line someone is busy with.
        let old = null;
        for (let i = log.length - 1; i >= 0 && log[i].at > by.at - JOIN; i -= 1) if (log[i].line === id) { old = log[i]; break; }
        const e = old && old.who === by.id && same(old.after, before) ? old : null;
        if (e) {
          Object.assign(e, { after: after, at: Math.max(e.at, by.at), moved: e.moved || moved, scene: sceneOf.get(above) || e.scene });
          if (same(e.before, e.after) && !e.moved) { log.splice(log.indexOf(e), 1); out.put.delete(e); out.drop.add(e); return; }
          out.put.add(e);
          return;
        }
        const entry = { line: id, who: by.id, at: by.at, scene: sceneOf.get(above) || '', before: before, after: after, moved: moved, fresh: !!(o && o.away(by)) };
        log.push(entry);
        out.put.add(entry);
      });
      over = now;
      return out;
    }
    // Newest first; what one person did in one scene in one go belongs together.
    function groups(who) {
      const place = session.places();
      const at = (e) => (place.has(e.line) ? place.get(e.line) : -1);
      const out = [];
      log.filter((e) => !who || e.who === who).slice().sort((a, b) => Number(!!b.fresh) - Number(!!a.fresh) || b.at - a.at).forEach((e) => {
        const g = out.find((x) => x.who === e.who && x.scene === e.scene && x.fresh === !!e.fresh && x.from - e.at < 30 * 60000);
        if (g) { g.list.push(e); g.from = Math.min(g.from, e.at); } else out.push({ who: e.who, scene: e.scene, fresh: !!e.fresh, at: e.at, from: e.at, list: [e] });
      });
      out.forEach((g) => g.list.sort((a, b) => at(a) - at(b)));
      return out;
    }
    // Whether a line still is what this entry left it as.
    const stands = (e) => same(e.after, some(session.isShown(e.line) ? take(e.line) : null));
    return { log: log, start: start, collect: collect, groups: groups, stands: stands };
  }
  return { track: track, words: words };
});

if (typeof document !== 'undefined') {
  const HISTORY_KEEP = 2000;
  const HistoryStore = (() => {
    let opening = null;
    const open = () => opening || (opening = new Promise((resolve, reject) => {
      const req = indexedDB.open('writingtools_courius_history', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('entries', { keyPath: 'id' }).createIndex('doc', 'docId');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { opening = null; reject(req.error); };
    }));
    const run = async (mode, work) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('entries', mode);
        const req = work(tx.objectStore('entries'));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    };
    return {
      list: async (docId) => ((await run('readonly', (s) => s.index('doc').getAll(docId))) || []).sort((a, b) => a.at - b.at),
      save: (put, drop) => run('readwrite', (s) => { put.forEach((e) => s.put(e)); drop.forEach((e) => s.delete(e.id)); }),
      forget: async (docId) => { const keys = await run('readonly', (s) => s.index('doc').getAllKeys(docId)); if (keys.length) await run('readwrite', (s) => { keys.forEach((k) => s.delete(k)); }); }
    };
  })();

  window.WTChanges = (() => {
    let now = null;    // { docId, track, opened }
    let timer = 0;
    let hiddenAt = 0;
    let n = 0;
    const nameOf = (id) => (id === me().id ? 'You' : (Live.session && Live.session.people().get(id)) || (writers().find((p) => p.id === id) || {}).name || 'Someone');

    // Called once the script as you left it is open, before anything arrives.
    async function begin(docId) {
      const session = Live.session;
      const mine = now = { docId: docId, opened: Date.now(), track: null };
      const t = WTHistory.track(session, []);
      t.start();
      const old = await HistoryStore.list(docId).catch(() => []);
      if (now !== mine || Live.session !== session) return;
      t.log.push(...old);
      mine.track = t;
      collect();
    }
    function end() { if (now && now.track) collect(); now = null; clearTimeout(timer); $('away-alert').hidden = true; }
    function soon() { if (now && !timer) timer = setTimeout(() => { timer = 0; collect(); }, 2000); }
    function collect() {
      if (!now || !now.track || !Live.session) return;
      const mine = me().id;
      const { put, drop } = now.track.collect({ away: (by) => by.id !== mine && (by.at < now.opened - 60000 || (hiddenAt && Date.now() - hiddenAt > 60000)) });
      if (!put.size && !drop.size) return;
      put.forEach((e) => { if (!e.id) { n += 1; e.id = now.docId + ':' + Date.now().toString(36) + ':' + n; e.docId = now.docId; } });
      const extra = now.track.log.length > HISTORY_KEEP ? now.track.log.splice(0, now.track.log.length - HISTORY_KEEP) : [];
      HistoryStore.save(Array.from(put).filter((e) => !extra.includes(e)), Array.from(drop).filter((e) => e.id).concat(extra)).catch(() => {});
      tell();
      if (SHEET.open && SHEET.querySelector('#changes')) draw();
    }
    const names = (ids) => { const list = Array.from(new Set(ids)).map(nameOf); return list.length > 2 ? list.slice(0, 2).join(', ') + ' and ' + (list.length - 2) + (list.length === 3 ? ' other' : ' others') : list.join(' and '); };
    // The line above the page: what happened while you were gone.
    function tell() {
      const bar = $('away-alert');
      const fresh = now && now.track && !document.hidden ? now.track.log.filter((e) => e.fresh) : [];
      if (!fresh.length) { bar.hidden = true; return; }
      const text = names(fresh.map((e) => e.who)) + ' changed ' + fresh.length + (fresh.length === 1 ? ' line' : ' lines') + ' while you were away.';
      if (bar.firstElementChild.textContent !== text) bar.firstElementChild.textContent = text;
      bar.hidden = false;
    }
    function seen() {
      if (!now || !now.track) return;
      const fresh = now.track.log.filter((e) => e.fresh);
      fresh.forEach((e) => { delete e.fresh; });
      if (fresh.length) HistoryStore.save(fresh, []).catch(() => {});
      tell();
    }

    // ----- The list -----
    let who = '';
    let shownGroups = [];
    function show() {
      if (!now || !now.track) { say('Changes are kept once a script is shared.'); return; }
      collect();
      who = '';
      openSheet('Changes', '<div id="changes"></div>', { wide: true }).then(seen);
      draw();
    }
    const side = (v, cls, other) => {
      const label = '<span class="sr-only">' + (cls === 'del' ? 'Before: ' : 'After: ') + '</span>';
      const text = WTHistory.words(v);
      return '<p class="' + cls + ' ' + v.type + '">' + label + (other ? markWords(text, WTHistory.words(other)) : escapeHtml(text) || '<em>(empty line)</em>') + '</p>';
    };
    function row(e) {
      const b = e.before;
      const a = e.after;
      const changed = !b || !a || b.type !== a.type || WTHistory.words(b) !== WTHistory.words(a);
      let out = '';
      if (changed) out += (b && WTHistory.words(b).trim() ? side(b, 'del', a) : '') + (a && WTHistory.words(a).trim() ? side(a, 'add', b) : '');
      else if (!e.moved) out += '<p class="' + a.type + '">' + escapeHtml(WTHistory.words(a)) + '</p>';
      if (e.moved && a) out += '<p class="remark">Moved the scene ' + escapeHtml(WTHistory.words(a)) + '</p>';
      if (a && a.note !== (b ? b.note : '')) out += '<p class="remark">' + (a.note ? 'Note: ' + escapeHtml(a.note) : 'Took the note off') + '</p>';
      return out;
    }
    const count = (k, what) => (k ? k + ' ' + what : '');
    function draw() {
      const root = $('changes');
      if (!root || !now || !now.track) return;
      const log = now.track.log;
      const people = Array.from(new Set(log.map((e) => e.who))).sort((a, b) => Number(b === me().id) - Number(a === me().id));
      if (who && !people.includes(who)) who = '';
      const groups = shownGroups = now.track.groups(who).slice(0, 150);
      const colors = new Map(writers().map((p) => [p.id, p.color]));
      let part = '';
      const cards = groups.map((g, i) => {
        const added = g.list.filter((e) => !e.before && e.after).length;
        const cut = g.list.filter((e) => e.before && !e.after).length;
        const moved = g.list.filter((e) => e.moved).length;
        const what = [count(added, 'added'), count(g.list.length - added - cut - moved, 'changed'), count(cut, 'deleted'), count(moved, 'moved')].filter(Boolean).join(', ');
        const can = g.list.some((e) => !e.moved && now.track.stands(e));
        const there = g.list.some((e) => Live.session.isShown(e.line));
        const title = g.fresh ? 'While you were away' : 'Earlier';
        const head = title !== part && (part || g.fresh) ? '<li class="part"><h3>' + title + '</h3></li>' : '';
        part = title;
        return head + '<li class="change" data-g="' + i + '"><div class="change-top"><h4 id="hg-' + i + '"><span class="face" style="background:' + (colors.get(g.who) || 'var(--muted)') + '" aria-hidden="true">' + escapeHtml(initial(nameOf(g.who))) + '</span>' + escapeHtml(nameOf(g.who)) + '</h4><span class="muted">' + escapeHtml(ago(g.at)) + '</span></div>' +
          '<p class="muted">' + escapeHtml(g.scene ? WTLayout.upper(g.scene) + ' · ' : '') + what + '</p><div class="diff">' + g.list.slice(0, 40).map(row).join('') + (g.list.length > 40 ? '<p class="skip">and ' + (g.list.length - 40) + ' more</p>' : '') + '</div>' +
          '<div class="review-all">' + (there ? '<button type="button" class="btn small" data-h="go" aria-describedby="hg-' + i + '">Go there</button>' : '') + (can ? '<button type="button" class="btn small" data-h="back" aria-describedby="hg-' + i + '">Put it back</button>' : g.list.every((e) => e.moved) ? '' : '<span class="muted">Changed again since</span>') + '</div></li>';
      }).join('');
      const html = (people.length > 1 ? '<label class="lab">Show changes by<select class="field" id="changes-who"><option value="">Everyone</option>' + people.map((id) => '<option value="' + escapeHtml(id) + '"' + (id === who ? ' selected' : '') + '>' + escapeHtml(nameOf(id)) + '</option>').join('') + '</select></label>' : '') +
        (groups.length ? '<ol class="changes">' + cards + '</ol>' : '<p class="empty">Nothing yet. From now on you see here who changed what, with the words before and after.</p>');
      if (root.dataset.html === html) return;
      keepFocus(root, () => { root.innerHTML = html; });
      root.dataset.html = html;
    }
    SHEET.addEventListener('change', (e) => { if (e.target.id === 'changes-who') { who = e.target.value; draw(); } });
    SHEET.addEventListener('click', (e) => {
      const b = e.target.closest('[data-h]');
      if (!b) return;
      const g = shownGroups[Number(b.closest('[data-g]').dataset.g)];
      if (b.dataset.h === 'go') {
        const at = g.list.find((x) => Live.session.isShown(x.line));
        const node = at && lineNodes.get(at.line);
        SHEET.close();
        setWorkspace('write');
        if (node) goToBlock(node);
      } else putBack(g);
    });
    // Returns the lines of one entry to what they were, as an edit of yours.
    function putBack(g) {
      const list = g.list.filter((e) => !e.moved && now.track.stands(e));
      SHEET.close();
      setWorkspace('write');
      let first = null;
      const under = new Map();
      list.forEach((e) => {
        let node = Live.session.isShown(e.line) ? lineNodes.get(e.line) : null;
        if (!e.before) { if (node) removeLine(node); return; }
        if (!node) {
          node = makeLine(e.before.type);
          const spot = Live.session.above(e.line);
          const above = under.get(spot) || lineNodes.get(spot);
          const top = above && (above.closest('.dual-dialogue') || above);
          if (top) top.after(node); else { const title = EDITOR.querySelector(':scope > .title-page-container'); if (title) title.after(node); else EDITOR.prepend(node); }
          // Several lines in a row go back one under the other.
          under.set(spot, node);
        }
        node.className = e.before.type;
        fillRuns(node, e.before.runs.map((r) => Object.assign({}, r)));
        if (e.before.note) node.setAttribute('data-note', e.before.note); else node.removeAttribute('data-note');
        first = first || node;
      });
      if (!getFlatBlocks().length) EDITOR.appendChild(makeLine('scene-heading'));
      contentChanged('edit', 'putting changes back');
      freshLayout();
      if (first && first.isConnected) goToBlock(first);
      say('Put back ' + list.length + (list.length === 1 ? ' line' : ' lines') + '. Undo takes that back.', 'success');
    }
    function removeLine(node) {
      const pair = node.closest('.dual-dialogue');
      node.remove();
      if (pair && !pair.querySelector('.dual-col > div')) pair.remove();
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { collect(); hiddenAt = Date.now(); return; }
      collect();
      hiddenAt = 0;
      tell();
    });
    return { begin: begin, end: end, soon: soon, collect: collect, show: show, seen: seen, nameOf: nameOf, forget: (docId) => HistoryStore.forget(docId).catch(() => {}) };
  })();
}
