/**
 * Courius - view-only links
 *
 * A second link to a shared script. Whoever opens it sees the script as it is
 * being written and cannot change it, whatever program they use:
 *
 *   - Co-writers send the finished look of the page to a box of its own in the
 *     mailbox. They never read anything from there, so nothing a reader does
 *     can reach the script.
 *   - The mailbox lets only co-writers write to that box. Its name is a print
 *     (SHA-256) of a secret that is made from the invite key; the link holds
 *     the name and the key to read, and neither leads back to the secret or to
 *     the invite.
 *   - What is sent is what is printed: lines, styles, scene numbers and the
 *     title page. No notes, no names of co-writers, no old text.
 *
 * `salt` is a word the co-writers share inside the script. A new one makes a
 * new link; none means there is no link.
 *
 * Used by Courius (WTView.publisher) and by View.html (WTView.open).
 */
(function (root) {
  'use strict';

  const LINK = /#([A-Za-z0-9_-]{43})\/([A-Za-z0-9_-]{22})$/;
  const DEFLATED = 1;
  const PLAIN = 2;
  const bytes = (text) => new TextEncoder().encode(text);
  const url64 = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const hkdf = (salt, info) => ({ name: 'HKDF', hash: 'SHA-256', salt: bytes(salt), info: bytes(info) });
  const material = (secret) => crypto.subtle.importKey('raw', bytes(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);

  // From the invite key. One way only: `box` and `read` go into the link.
  async function derive(id, key, salt) {
    const from = await material(key);
    const make = async (what, bits) => new Uint8Array(await crypto.subtle.deriveBits(hkdf('courius-view-1 ' + id + ' ' + salt, what), from, bits));
    const secret = await make('write', 256);
    return { secret: secret, box: url64(new Uint8Array(await crypto.subtle.digest('SHA-256', secret))), read: url64(await make('read', 128)) };
  }
  const lockFor = async (read) => crypto.subtle.deriveKey(hkdf('courius-view-1', 'lock'), await material(read), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

  const through = async (data, stream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
  async function seal(lock, text) {
    let body = bytes(text);
    let format = PLAIN;
    if (typeof CompressionStream === 'function') { body = await through(body, new CompressionStream('deflate')); format = DEFLATED; }
    const plain = new Uint8Array(1 + body.length);
    plain[0] = format;
    plain.set(body, 1);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, lock, plain));
    const out = new Uint8Array(12 + sealed.length);
    out.set(iv);
    out.set(sealed, 12);
    return out;
  }
  async function unseal(lock, data) {
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, lock, data.subarray(12)));
    let body = plain.subarray(1);
    if (plain[0] === DEFLATED) {
      if (typeof DecompressionStream !== 'function') throw Object.assign(new Error('old browser'), { old: true });
      body = await through(body, new DecompressionStream('deflate'));
    } else if (plain[0] !== PLAIN) throw Object.assign(new Error('newer format'), { old: true });
    return new TextDecoder().decode(body);
  }

  // ----- What readers get -----

  const TYPES = ['scene-heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot', 'act'];
  const TITLES = ['title', 'credit', 'author', 'contact', 'draft'];
  // A list of what may leave, so nothing new slips out by itself.
  function snapshot(elements, about) {
    return {
      v: 1,
      name: String(about.name || ''),
      paper: about.paper === 'a4' ? 'a4' : 'letter',
      contd: about.autoContd !== false,
      nums: !!about.sceneNumbers,
      bold: !!about.boldHeadings,
      title: about.title ? TITLES.reduce((out, k) => { if (about.title[k]) out[k] = String(about.title[k]); return out; }, {}) : null,
      lines: elements.map((el) => {
        const line = [Math.max(0, TYPES.indexOf(el.type)), el.runs && !el.omit ? el.runs.map((r) => [r.text, (r.b ? 1 : 0) + (r.i ? 2 : 0) + (r.u ? 4 : 0)]) : String(el.text || '')];
        const more = {};
        if (el.num) more.n = String(el.num);
        if (el.omit) more.o = 1;
        if (el.pageBreak) more.p = 1;
        if (el.dual) more.d = [el.dual, el.side ? 1 : 0];
        if (el.lock) more.l = [String(el.lock.label), Number(el.lock.offset) || 0];
        if (Object.keys(more).length) line.push(more);
        return line;
      })
    };
  }
  // Back into what the layout engine takes. Anything odd becomes plain text.
  function elementsOf(shot) {
    return (Array.isArray(shot.lines) ? shot.lines : []).filter(Array.isArray).map((line) => {
      const more = line[2] || {};
      const runs = Array.isArray(line[1]) ? line[1].filter(Array.isArray).map((r) => ({ text: String(r[0]), b: !!(r[1] & 1), i: !!(r[1] & 2), u: !!(r[1] & 4) })) : null;
      const el = { type: TYPES[line[0]] || 'action', text: runs ? runs.map((r) => r.text).join('') : String(line[1] || '') };
      if (runs) el.runs = runs;
      if (more.n) el.num = String(more.n);
      if (more.o) el.omit = true;
      if (more.p) el.pageBreak = true;
      if (Array.isArray(more.d)) { el.dual = Number(more.d[0]) || 1; el.side = more.d[1] ? 1 : 0; }
      if (Array.isArray(more.l)) el.lock = { label: String(more.l[0]), offset: Number(more.l[1]) || 0 };
      return el;
    });
  }

  // ----- The connection, for both sides -----

  // on: { open(ws), text(msg), data(kind, bytes), state(name) }
  function line(url, box, on) {
    let ws = null;
    let stopped = false;
    let tries = 0;
    let again = 0;
    let heard = 0;
    let lastState = '';
    const state = (s) => { if (s !== lastState) { lastState = s; on.state(s); } };
    function connect() {
      clearTimeout(again);
      if (stopped || ws) return;
      if (!navigator.onLine) { state('offline'); return; }
      const mine = new WebSocket(url.replace(/^http/, 'ws').replace(/\/$/, '') + '/show/' + box);
      ws = mine;
      mine.binaryType = 'arraybuffer';
      heard = Date.now();
      const slow = setTimeout(() => { if (ws === mine && mine.readyState === 0) mine.close(); }, 15000);
      mine.onopen = () => { clearTimeout(slow); on.open(mine); };
      mine.onmessage = (e) => {
        heard = Date.now();
        if (ws !== mine || e.data === 'pong') return;
        if (typeof e.data === 'string') {
          const msg = JSON.parse(e.data);
          if (msg.t === 'ready') { tries = 0; state('ok'); }
          on.text(msg);
          return;
        }
        const m = new Uint8Array(e.data);
        on.data(m[0], m.subarray(m[0] === 2 ? 13 : 5));
      };
      mine.onclose = () => { if (ws === mine) lost(); };
    }
    function lost() {
      ws = null;
      if (stopped) return;
      tries += 1;
      state(!navigator.onLine ? 'offline' : tries > 3 ? 'unreached' : 'connecting');
      again = setTimeout(connect, Math.min(60000, 500 * Math.pow(2, tries)) * (0.7 + Math.random() * 0.6));
    }
    function hurry() { tries = 0; if (!ws) connect(); else beat(); }
    function beat() {
      if (!navigator.onLine) { if (ws) { const old = ws; lost(); old.close(); } return; }
      if (!ws || ws.readyState !== 1) return;
      const mine = ws;
      const at = Date.now();
      try { mine.send('ping'); } catch (_) {}
      setTimeout(() => { if (ws === mine && heard < at) { lost(); mine.close(); } }, 8000);
    }
    const seen = () => { if (!document.hidden) hurry(); };
    const beats = setInterval(beat, 25000);
    window.addEventListener('online', hurry);
    window.addEventListener('offline', beat);
    document.addEventListener('visibilitychange', seen);
    connect();
    return {
      send: (what) => { if (!ws || ws.readyState !== 1) return false; ws.send(what); return true; },
      stop: () => {
        stopped = true;
        clearTimeout(again);
        clearInterval(beats);
        window.removeEventListener('online', hurry);
        window.removeEventListener('offline', beat);
        document.removeEventListener('visibilitychange', seen);
        if (ws) ws.close(1000);
        ws = null;
      }
    };
  }

  // ----- Co-writers: showing the script -----

  // o: { url, id, key, salt, look() -> snapshot or null, changed() }
  function publisher(o) {
    const t = { salt: o.salt, link: '', readers: 0, state: 'connecting' };
    let keys = null;
    let lock = null;
    let wire = null;
    let writer = false;
    let stopped = false;
    let shown = null;      // what readers have on screen
    let stored = null;     // what someone who opens the link later gets
    let dirtySince = 0;
    let shownAt = 0;
    let liveTimer = 0;
    let storeTimer = 0;
    let count = 0;
    let work = Promise.resolve();
    const look = () => { const now = o.look(); return now ? JSON.stringify(now) : null; };
    const wrap = (text) => '{"at":' + Date.now() + ',"look":' + text + '}';

    function ship(kind, head, text) {
      work = work.then(async () => {
        const body = await seal(lock, wrap(text));
        const all = new Uint8Array(head + body.length);
        all[0] = kind;
        if (head === 5) new DataView(all.buffer).setUint32(1, (count = (count + 1) >>> 0));
        all.set(body, head);
        if (wire) wire.send(all);
      }).catch(() => {});
      return work;
    }
    function live() {
      liveTimer = 0;
      if (!writer || !t.readers) return;
      const text = look();
      if (text === null || text === shown) return;
      shown = text;
      shownAt = Date.now();
      ship(6, 1, text);
    }
    function store() {
      clearTimeout(storeTimer);
      storeTimer = 0;
      if (!writer) return;
      const text = look();
      dirtySince = 0;
      if (text === null || text === stored) return;
      stored = shown = text;
      ship(5, 5, text);
    }
    // mine: written here. Otherwise a co-writer shows it, and this copy only
    // makes sure in a while that the last word made it.
    t.touch = (mine) => {
      if (stopped || !writer) return;
      if (!dirtySince) dirtySince = Date.now();
      const now = Date.now();
      if (mine && t.readers && !liveTimer) liveTimer = setTimeout(live, Math.max(60, 1200 - (now - shownAt)));
      if (!mine && storeTimer) return;
      clearTimeout(storeTimer);
      storeTimer = setTimeout(store, mine ? Math.max(0, Math.min(3000, dirtySince + 20000 - now)) : 5000 + Math.random() * 3000);
    };
    t.flush = () => { if (storeTimer || liveTimer) store(); };
    const leaving = () => { if (document.hidden) t.flush(); };
    // off: the link is no more. Nothing is saved on the way out, or the script
    // would be back in a box that was just emptied; it is emptied once more.
    t.stop = (off) => {
      if (stopped) return;
      if (!off) t.flush();
      stopped = true;
      clearTimeout(liveTimer);
      clearTimeout(storeTimer);
      document.removeEventListener('visibilitychange', leaving);
      window.removeEventListener('pagehide', t.flush);
      const old = wire;
      work.then(() => {
        wire = null;
        if (!old) return;
        if (off) old.send(new Uint8Array([7]));
        old.stop();
      });
    };
    t.start = async () => {
      if (!crypto.subtle) { t.state = 'unreached'; o.changed(); return; }
      keys = await derive(o.id, o.key, o.salt);
      lock = await lockFor(keys.read);
      if (stopped) return;
      t.link = new URL('View.html', location.href.replace(/[?#].*$/, '')).href + '#' + keys.box + '/' + keys.read;
      document.addEventListener('visibilitychange', leaving);
      window.addEventListener('pagehide', t.flush);
      wire = line(o.url, keys.box, {
        open: (ws) => { const m = new Uint8Array(33); m[0] = 9; m.set(keys.secret, 1); ws.send(m); },
        state: (s) => { t.state = s; if (s !== 'ok') { writer = false; t.readers = 0; } o.changed(); },
        text: (msg) => {
          if (msg.t === 'hello' && !msg.seq) stored = null;
          // What the box already holds is still being unscrambled.
          if (msg.t === 'writer') work = work.then(() => { writer = true; store(); });
          if (msg.t === 'off') writer = false;
          if (msg.t === 'readers') {
            const more = msg.n > t.readers;
            t.readers = msg.n;
            // Someone new got the stored version. Catch them up.
            if (more && shown !== stored) store(); else if (more) t.touch(true);
            o.changed();
          }
        },
        // Another co-writer showed something. No need to repeat it.
        data: (kind, body) => {
          const copy = body.slice();
          work = work.then(async () => {
            const text = await unseal(lock, copy);
            const same = text.slice(text.indexOf(',"look":') + 8, -1);
            shown = same;
            if (kind === 2) stored = same;
          }).catch(() => {});
        }
      });
      o.changed();
    };
    return t;
  }

  // Takes the script out of the box and sends readers away. Resolves to true
  // once the mailbox has said so.
  async function close(o) {
    const keys = await derive(o.id, o.key, o.salt);
    return new Promise((resolve) => {
      let ws;
      const end = (ok) => { clearTimeout(slow); try { ws.close(1000); } catch (_) {} resolve(ok); };
      const slow = setTimeout(() => end(false), 10000);
      try { ws = new WebSocket(o.url.replace(/^http/, 'ws').replace(/\/$/, '') + '/show/' + keys.box); } catch (_) { end(false); return; }
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { const m = new Uint8Array(33); m[0] = 9; m.set(keys.secret, 1); ws.send(m); };
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string' || e.data === 'pong') return;
        const msg = JSON.parse(e.data);
        if (msg.t === 'writer') ws.send(new Uint8Array([7]));
        if (msg.t === 'off') end(true);
      };
      ws.onerror = ws.onclose = () => end(false);
    });
  }

  // ----- Readers -----

  // on: { look(snapshot, at), state(name) }; names as above, plus: empty, off, full, old, wrong
  async function open(url, box, read, on) {
    if (!crypto.subtle) { on.state('old'); return null; }
    const lock = await lockFor(read);
    let work = Promise.resolve();
    let got = false;
    let over = false;
    const wire = line(url, box, {
      open: () => {},
      state: (s) => { if (!over) on.state(s === 'ok' && !got ? 'connecting' : s); },
      text: (msg) => {
        if (msg.t === 'ready') work = work.then(() => { if (!over && !msg.seq) on.state('empty'); else if (!over && got) on.state('ok'); });
        if (msg.t === 'off' || msg.t === 'full') { over = true; wire.stop(); on.state(msg.t); }
      },
      data: (kind, body) => {
        const copy = body.slice();
        work = work.then(async () => {
          const all = JSON.parse(await unseal(lock, copy));
          if (over) return;
          got = true;
          on.look(all.look, Number(all.at) || 0);
          on.state('ok');
        }).catch((err) => { if (!got) on.state(err && err.old ? 'old' : 'wrong'); });
      }
    });
    return wire;
  }

  const api = { LINK: LINK, derive: derive, lockFor: lockFor, seal: seal, unseal: unseal, snapshot: snapshot, elementsOf: elementsOf, publisher: publisher, close: close, open: open };
  root.WTView = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
