/**
 * Courius - the mailbox: a third way to carry a shared script
 *
 * boxTransport     a small service (mailbox/worker.js) that keeps scrambled
 *                  changes until every co-writer has them. Nobody has to be
 *                  online together, and networks that block direct
 *                  connections do not matter.
 *
 * Everything is encrypted here with a key made from the invite link. The
 * service never gets that key; even the name of the box says nothing about
 * the script. When two writers also have a direct connection, that carries
 * the typing and the mailbox only stores it.
 *
 * The hub is the one courius-transport.js describes, plus link() and
 * settled(), and receive(update, transport, done) calls done once the update
 * is in the script.
 *
 * position() says how much of the box is in this copy and the other way
 * round: { epoch, seq, vector, clean }. It is saved together with the script.
 *   epoch   which box this was; an emptied box gets a new one
 *   seq     every entry up to this number is in the script
 *   vector  the box had everything in the script when it looked like this
 *   clean   nothing has been written since that the box might not have
 *
 * Turning the mailbox off leaves one entry that says so, in place of the
 * script. Copies that find it stop using the box: hub.boxClosed().
 */
'use strict';

const COURIUS_MAILBOX = 'https://dadskeleton.com/courius/mailbox';

const BoxCipher = (() => {
  const bytes = (text) => new TextEncoder().encode(text);
  const url64 = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return {
    // Two unrelated secrets from one invite key: where the box is, and what
    // opens it. Knowing the first says nothing about the second.
    async open(id, key) {
      const raw = await crypto.subtle.importKey('raw', bytes(key), 'HKDF', false, ['deriveBits', 'deriveKey']);
      const from = (what) => ({ name: 'HKDF', hash: 'SHA-256', salt: bytes('courius-mailbox-1 ' + id), info: bytes(what) });
      const box = url64(new Uint8Array(await crypto.subtle.deriveBits(from('box'), raw, 256)));
      const lock = await crypto.subtle.deriveKey(from('lock'), raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      // `kind` is sealed in, so the service cannot pass one sort off as another.
      const how = (iv, kind) => ({ name: 'AES-GCM', iv: iv, additionalData: bytes(kind) });
      return {
        box: box,
        async seal(kind, data) {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const body = new Uint8Array(await crypto.subtle.encrypt(how(iv, kind), lock, data));
          const out = new Uint8Array(12 + body.length);
          out.set(iv);
          out.set(body, 12);
          return out;
        },
        open: async (kind, data) => new Uint8Array(await crypto.subtle.decrypt(how(data.subarray(0, 12), kind), lock, data.subarray(12)))
      };
    }
  };
})();

// state: connecting | ok | offline | unreached | full
function boxTransport(hub, id, key, url, saved, reopen) {
  const t = { kind: 'box', state: 'connecting', people: new Map(), bad: 0 };
  const pos = Object.assign({ epoch: '', seq: 0, vector: null, clean: false }, saved);
  const FORMAT = 1;
  const CLOSED = 2;
  const selves = new Map();
  const ignore = () => {};
  let cipher = null;
  let ws = null;
  let stopped = false;
  let ready = false;      // everything the box had when we connected is in the script
  let told = false;       // the box said "that was all of it"
  let handed = 0;         // last entry given to the hub
  let owed = false;       // left to a co-writer to store; make sure when they go
  let out = [];           // edits for the box to keep
  let outSince = 0;
  let spare = null;       // `out`, scrambled ahead of time
  let round = 0;
  let fast = [];          // the same edits, for people who are here right now
  let fastAt = 0;
  let count = 0;
  let inbox = Promise.resolve();
  let sealing = Promise.resolve();
  let tries = 0;
  let good = Date.now();  // when the box last answered
  let heard = 0;
  let soonPack = false;   // the box was closed before; clear that away
  const flying = new Map();
  const timers = { keep: 0, fast: 0, again: 0, pack: 0, beat: 0 };

  const setState = (next) => { if (next !== t.state) { t.state = next; hub.changed(); } };
  const isOpen = () => !!ws && ws.readyState === 1;
  // Written here, and not yet known to be in the box.
  t.pending = () => out.length > 0 || flying.size > 0 || (ready && !pos.clean && !owed);
  t.position = () => Object.assign({}, pos, { clean: pos.clean && !out.length && !flying.size && !owed });
  t.others = () => Array.from(t.people.values());

  // People the direct connection already reaches need nothing sped up here.
  const direct = () => { const link = hub.link(); return new Set(link ? Array.from(link.people.values(), (p) => p.id) : []); };
  const anyoneOnlyHere = () => { const near = direct(); return t.others().some((p) => !near.has(p.id)); };

  // ----- Connecting -----

  t.start = async () => {
    if (!crypto.subtle) { setState('unreached'); return; }
    cipher = await BoxCipher.open(id, key);
    if (stopped) return;
    timers.beat = setInterval(beat, 25000);
    window.addEventListener('online', hurry);
    window.addEventListener('offline', beat);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('pagehide', t.flush);
    connect();
  };
  function connect() {
    clearTimeout(timers.again);
    if (stopped || ws) return;
    if (!navigator.onLine) { setState('offline'); return; }
    if (t.state === 'offline') { good = Date.now(); setState('connecting'); }
    const mine = new WebSocket(url.replace(/^http/, 'ws').replace(/\/$/, '') + '/box/' + cipher.box + '?after=' + pos.seq + '&epoch=' + encodeURIComponent(pos.epoch));
    ws = mine;
    mine.binaryType = 'arraybuffer';
    ready = told = false;
    handed = 0;
    heard = Date.now();
    // Unscrambling takes a moment, so messages wait in line to stay in order.
    mine.onmessage = (e) => {
      heard = Date.now();
      if (e.data === 'pong') return;
      inbox = inbox.then(() => (ws === mine ? take(e.data) : null)).catch(ignore);
    };
    mine.onclose = (e) => { if (ws === mine) dropped(e.code === 1008); };
    const slow = setTimeout(() => { if (ws === mine && mine.readyState === 0) mine.close(); }, 15000);
    mine.onopen = () => clearTimeout(slow);
  }
  function dropped(scolded) {
    if (ready) good = Date.now();
    ws = null;
    ready = false;
    // What was on its way may not have arrived. Sending it twice is harmless.
    flying.forEach((f) => out.unshift(f.update));
    flying.clear();
    fast = [];
    selves.clear();
    if (t.people.size) { t.people.clear(); hub.changed('people'); }
    if (stopped) return;
    if (!navigator.onLine) setState('offline');
    else if (Date.now() - good > 12000 || tries > 3) setState('unreached');
    else setState('connecting');
    tries += 1;
    timers.again = setTimeout(connect, scolded ? 60000 : Math.min(60000, 500 * Math.pow(2, tries)) * (0.7 + Math.random() * 0.6));
  }
  function hurry() { tries = 0; good = Date.now(); if (!ws) connect(); else beat(); }
  function beat() {
    if (!navigator.onLine) { if (ws) { const old = ws; dropped(); old.close(); } return; }
    if (!isOpen()) return;
    const mine = ws;
    const at = Date.now();
    try { mine.send('ping'); } catch (_) {}
    setTimeout(() => { if (ws === mine && heard < at) { dropped(); mine.close(); } }, 8000);
  }
  function look() { if (document.hidden) t.flush(); else hurry(); }

  // ----- Receiving -----

  async function take(data) {
    if (typeof data === 'string') { hear(JSON.parse(data)); return; }
    const m = new Uint8Array(data);
    const view = new DataView(data);
    const from = view.getUint32(1);
    if (m[0] === 1) {
      const plain = await cipher.open('live', m.subarray(5)).catch(() => null);
      if (!plain || plain[0] !== FORMAT || !ws) return;
      const n = new DataView(plain.buffer).getUint32(1);
      meet(from, JSON.parse(new TextDecoder().decode(plain.subarray(5, 5 + n))));
      if (plain.length > 5 + n) hub.receive(plain.slice(5 + n), t);
      return;
    }
    if (m[0] !== 2) return;
    const seq = view.getFloat64(5);
    const plain = await cipher.open('keep', m.subarray(13)).catch(() => null);
    if (!ws) return;
    if (plain && plain[0] === CLOSED && !reopen) { hub.boxClosed(); return; }
    if (!plain || (plain[0] !== FORMAT && plain[0] !== CLOSED)) { t.bad += plain ? 1 : 0; gotUpTo(seq, new Uint8Array(0)); return; }
    gotUpTo(seq, plain[0] === CLOSED ? new Uint8Array(0) : plain.slice(1));
  }
  // Entries come in order, and the hub works through them in order.
  function gotUpTo(seq, update) {
    handed = seq;
    const mine = ws;
    hub.receive(update, t, () => {
      if (ws !== mine) return;
      pos.seq = Math.max(pos.seq, seq);
      if (told && !ready && handed === seq) caughtUp();
    });
  }
  function hear(msg) {
    if (msg.t === 'hello') {
      tries = 0;
      good = Date.now();
      t.alone = !msg.here;
      if (msg.epoch !== pos.epoch) Object.assign(pos, { epoch: msg.epoch, seq: 0, vector: null, clean: false });
      t.size = msg;
      return;
    }
    if (msg.t === 'ready') { told = true; if (!handed || pos.seq >= handed) caughtUp(); return; }
    if (msg.t === 'ack') {
      const f = flying.get(msg.n);
      if (!f) return;
      flying.delete(msg.n);
      pos.epoch = msg.epoch;
      t.size = msg;
      if (t.state === 'full') setState('ok');
      if (f.whole) pos.vector = f.vector;
      // Everybody's entries before this one were sent to us before this ack.
      gotUpTo(msg.seq, new Uint8Array(0));
      if (!out.length && !flying.size && !owed) { pos.clean = true; pos.vector = hub.vector(); hub.settled(); }
      if (!t.pending()) hub.changed();
      packSoon();
      return;
    }
    if (msg.t === 'packed') {
      t.size = Object.assign({}, t.size, msg);
      clearTimeout(timers.pack);
      if (t.state === 'full') soon(0);
      return;
    }
    if (msg.t === 'gone') { leave(msg.who); return; }
    if (msg.t === 'error' && msg.code !== 'big') {
      const f = flying.get(msg.n);
      if (f) { flying.delete(msg.n); out.unshift(f.update); }
      // Packing nearly always makes room; the edit is tried again after it.
      if (t.state !== 'full') { setState('full'); pack(); soon(4000); }
    }
  }
  function caughtUp() {
    ready = true;
    if (t.state !== 'full') setState('ok');
    if (!hub.ready()) { greet(); hub.changed(); return; }
    if (!pos.clean || !pos.epoch) whole(); else if (out.length) soon(0);
    greet();
    packSoon();
    hub.changed();
  }
  // The script is here now; anything this copy has goes in.
  t.now = () => { if (ready) caughtUp(); };

  // ----- Sending -----

  t.send = (update, from) => {
    if (stopped || !hub.ready()) return;
    const link = hub.link();
    if (from && from === link) {
      // They put it in the box themselves, if they are there too.
      const here = new Set(t.others().map((p) => p.id));
      if (ready && link.people.size && Array.from(link.people.values()).every((p) => here.has(p.id))) { owed = true; return; }
    }
    if (!out.length) outSince = Date.now();
    out.push(update);
    pos.clean = false;
    prepare();
    soon(1500);
    if (ready && anyoneOnlyHere()) { fast.push(update); fastSoon(); }
  };
  function soon(ms) {
    clearTimeout(timers.keep);
    timers.keep = setTimeout(keep, Math.max(0, Math.min(ms, outSince + 5000 - Date.now())));
  }
  const together = () => (out.length > 1 ? WTYjs.mergeUpdates(out) : out[0]);
  function keep() {
    clearTimeout(timers.keep);
    if (!out.length || !ready || !isOpen()) return;
    const update = together();
    out = [];
    post(update, { update: update });
  }
  // A page that is being closed has no time left to scramble anything, so the
  // latest words always lie ready to go.
  function prepare() {
    const mine = ++round;
    spare = null;
    setTimeout(() => {
      if (mine !== round || !out.length || !cipher) return;
      const update = together();
      const n = (count = (count + 1) >>> 0);
      seal('keep', update, 5, (head) => { head[0] = 2; new DataView(head.buffer).setUint32(1, n); }).then((all) => { if (mine === round) spare = { n: n, all: all, update: update, of: out.length }; }).catch(ignore);
    }, 20);
  }
  function rush() {
    if (!out.length || !ready || !isOpen()) return;
    if (!spare || spare.of !== out.length) { keep(); return; }
    clearTimeout(timers.keep);
    out = [];
    flying.set(spare.n, { update: spare.update });
    ws.send(spare.all);
    spare = null;
  }
  // Sends whatever the box may not have, however long ago it was written.
  function whole() {
    if (!ready || !hub.ready() || !isOpen()) return;
    const vector = hub.vector();
    const update = hub.diff(pos.vector || new Uint8Array([0]));
    out = [];
    owed = false;
    post(update, { update: update, whole: true, vector: vector });
    if (reopen) { reopen = false; soonPack = true; }
  }
  function post(update, f) {
    const n = (count = (count + 1) >>> 0);
    flying.set(n, f);
    ship('keep', update, 5, (head) => { head[0] = 2; new DataView(head.buffer).setUint32(1, n); });
    hub.changed();
  }
  // Takes the script out of the box and says it is closed.
  t.close = () => {
    out = [];
    if (ready && pos.seq && isOpen()) {
      const none = new Uint8Array(0);
      // Once for the people who are here, once in place of what is stored.
      ship('keep', none, 5, (head) => { head[0] = 2; }, CLOSED);
      ship('keep', none, 9, (head) => { head[0] = 3; new DataView(head.buffer).setFloat64(1, pos.seq); }, CLOSED);
    }
    t.stop();
  };
  async function seal(kind, data, headSize, fill, format) {
    const plain = new Uint8Array(1 + data.length);
    plain[0] = format || FORMAT;
    plain.set(data, 1);
    const body = await cipher.seal(kind, plain);
    const all = new Uint8Array(headSize + body.length);
    fill(all);
    all.set(body, headSize);
    return all;
  }
  function ship(kind, data, headSize, fill, format) {
    const mine = ws;
    sealing = sealing.then(async () => {
      const all = await seal(kind, data, headSize, fill, format);
      if (mine && mine.readyState === 1) mine.send(all);
    }).catch(ignore);
    return sealing;
  }
  t.flush = rush;

  // Long lists of small changes are slow to read, so now and then one copy
  // that has all of them writes them up as one.
  function packSoon() {
    const s = t.size || {};
    if (!ready || t.bad || !hub.ready() || (!soonPack && (s.count || 0) < 300 && (s.bytes || 0) < 4e6)) return;
    clearTimeout(timers.pack);
    timers.pack = setTimeout(pack, soonPack ? 0 : 1000 + Math.random() * 6000);
  }
  function pack() {
    if (!ready || t.bad || !hub.ready() || !pos.seq || !isOpen()) return;
    const upto = pos.seq;
    soonPack = false;
    ship('keep', hub.state(), 9, (head) => { head[0] = 3; new DataView(head.buffer).setFloat64(1, upto); });
  }

  // ----- Who is here -----

  function meet(conn, card) {
    const p = cleanCard(card);
    const old = t.people.get(conn);
    const now = Date.now();
    // The same id twice is another computer, unless it is this one's own
    // connection from a moment ago.
    if (p.id === hub.card().id) {
      if (!selves.has(conn)) selves.set(conn, now);
      else if (now - selves.get(conn) > 4000) { selves.delete(conn); hub.clash(); }
      return;
    }
    t.people.set(conn, Object.assign(p, { here: true, at: now, since: old ? old.since : now }));
    if (!old) greet(true);
    hub.changed(old && old.name === p.name ? 'caret' : 'people');
  }
  function leave(conn) {
    if (!t.people.delete(conn)) return;
    if (owed) setTimeout(() => { if (owed) whole(); }, 500);
    hub.changed('people');
  }
  function greet(someone) { if (someone || !t.alone) { fastAt = 0; fastSoon(true); } }
  t.wave = () => { if (ready && t.people.size && anyoneOnlyHere()) fastSoon(); };
  let must = false;
  function fastSoon(always) {
    must = must || !!always;
    if (timers.fast) return;
    timers.fast = setTimeout(() => {
      timers.fast = 0;
      if (!isOpen()) { fast = []; return; }
      if (!must && !fast.length && !anyoneOnlyHere()) return;
      must = false;
      fastAt = Date.now();
      const card = new TextEncoder().encode(JSON.stringify(hub.card()));
      const update = fast.length > 1 ? WTYjs.mergeUpdates(fast) : fast[0] || new Uint8Array(0);
      fast = [];
      const data = new Uint8Array(4 + card.length + update.length);
      new DataView(data.buffer).setUint32(0, card.length);
      data.set(card, 4);
      data.set(update, 4 + card.length);
      ship('live', data, 1, (head) => { head[0] = 1; });
    }, Math.max(30, 250 - (Date.now() - fastAt)));
  }

  t.stop = () => {
    if (stopped) return;
    t.flush();
    stopped = true;
    Object.values(timers).forEach((x) => { clearTimeout(x); clearInterval(x); });
    window.removeEventListener('online', hurry);
    window.removeEventListener('offline', beat);
    window.removeEventListener('pagehide', t.flush);
    document.removeEventListener('visibilitychange', look);
    t.people.clear();
    // The last words typed go out before the line is cut.
    const old = ws;
    sealing.then(() => { if (old) old.close(1000); });
    ws = null;
  };
  return t;
}
