/**
 * Courius - two free ways to carry a shared script between computers
 *
 * linkTransport    straight from browser to browser, encrypted. Public Nostr
 *                  relays only introduce the browsers; the script never
 *                  passes through them. Everyone has to be online together.
 * folderTransport  a folder that Google Drive, Dropbox, iCloud or OneDrive
 *                  already copies between people. Each writer only ever
 *                  writes their own file, so the sync app never sees two
 *                  people change one file, and nobody has to be online at
 *                  the same time.
 *
 * Both take a hub: { vector(), diff(v), state(), about(), card(),
 * receive(update, transport), changed(), clash() } and offer start, stop,
 * send(update), wave() (tell others where I am), state and people.
 * clash() is called when another computer turns out to use this writer's id.
 */
'use strict';

const loadedScripts = new Map();
function loadScript(src) {
  if (!loadedScripts.has(src)) {
    loadedScripts.set(src, new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = src;
      tag.onload = resolve;
      tag.onerror = () => { loadedScripts.delete(src); tag.remove(); reject(new Error('Could not load ' + src)); };
      document.head.appendChild(tag);
    }));
  }
  return loadedScripts.get(src);
}

const asBytes = (d) => (d instanceof Uint8Array ? d : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d));
function cleanCard(card) {
  const c = card && typeof card === 'object' ? card : {};
  return { id: String(c.id || '').slice(0, 24), name: String(c.name || 'Someone').slice(0, 40), caret: c.caret || null, other: c.other || null };
}

// Rooms being left. Joining one again has to wait until that is done.
const leavingRooms = new Map();

// state: connecting | unreached | alone | together | blocked | offline
function linkTransport(hub, room, key, relays) {
  const t = { kind: 'link', state: 'connecting', people: new Map(), trouble: '' };
  let net = null;
  let stopped = false;
  let acts = null;
  let out = [];
  let outTimer = 0;
  let waveTimer = 0;
  let waved = 0;
  let troubleAt = 0;
  const born = Date.now();
  const timers = [];
  const ignore = () => {};

  const setState = () => {
    // Whoever could not get through may have given up since.
    if (t.trouble && Date.now() - troubleAt > 60000) t.trouble = '';
    const sockets = net ? Object.values(WTPeer.getRelaySockets()) : [];
    const next = t.people.size ? 'together' : !navigator.onLine ? 'offline' : t.trouble ? 'blocked' : sockets.some((s) => s && s.readyState === 1) ? 'alone' : Date.now() - born > 15000 ? 'unreached' : 'connecting';
    if (next === t.state) return;
    t.state = next;
    hub.changed();
  };

  t.start = async () => {
    await loadScript('vendor/trystero/trystero.min.js');
    await leavingRooms.get(room);
    if (stopped) return;
    net = WTPeer.joinRoom({
      appId: 'writing-tools-courius-1', password: key, identity: 'none', maxReceiveBytes: 64 * 1024 * 1024,
      relayConfig: relays && relays.length ? { urls: relays, warnOnRelayFailure: false } : { redundancy: 6, warnOnRelayFailure: false }
    }, room);
    acts = { sv: net.makeAction('sv'), up: net.makeAction('up'), me: net.makeAction('me') };
    // "Here is what I have seen" is answered with what is missing.
    acts.sv.onMessage((v, from) => {
      const missing = hub.diff(asBytes(v));
      if (missing.length > 2) acts.up.send(missing, { target: from.peerId }).catch(ignore);
    });
    acts.up.onMessage((u) => hub.receive(asBytes(u), t));
    acts.me.onMessage((card, from) => {
      if (cleanCard(card).id === hub.card().id) hub.clash();
      const before = t.people.get(from.peerId);
      t.people.set(from.peerId, Object.assign(cleanCard(card), { here: true, at: Date.now() }));
      setState();
      hub.changed(before && before.name === t.people.get(from.peerId).name ? 'caret' : 'people');
    });
    net.onPeerJoin((from) => {
      t.trouble = '';
      acts.me.send(hub.card(), { target: from.peerId }).catch(ignore);
      acts.sv.send(hub.vector(), { target: from.peerId }).catch(ignore);
    }, { replay: true });
    net.onPeerLeave((from) => {
      if (!t.people.delete(from.peerId)) return;
      setState();
      hub.changed('people');
    });
    net.onError((err) => {
      if (err.code !== 'peer-connect-failed' && err.code !== 'decrypt-failed') return;
      t.trouble = err.code === 'decrypt-failed' ? 'key' : 'network';
      troubleAt = Date.now();
      setState();
    });
    timers.push(setInterval(setState, 1500));
    // Now and then, compare notes in case anything was dropped on the way.
    timers.push(setInterval(() => { if (t.people.size) { acts.sv.send(hub.vector()).catch(ignore); acts.me.send(hub.card()).catch(ignore); } }, 12000));
  };
  t.stop = () => {
    stopped = true;
    const room0 = net;
    const last = flush();
    timers.forEach(clearInterval);
    clearTimeout(waveTimer);
    net = null;
    t.people.clear();
    if (!room0) return;
    // The last words typed go out before the line is cut.
    const left = Promise.race([last, new Promise((done) => setTimeout(done, 1500))]).then(() => room0.leave()).catch(ignore);
    leavingRooms.set(room, left);
    left.then(() => { if (leavingRooms.get(room) === left) leavingRooms.delete(room); });
  };
  function flush() {
    clearTimeout(outTimer);
    outTimer = 0;
    if (!out.length || !net || !t.people.size) { out = []; return Promise.resolve(); }
    const update = out.length > 1 ? WTYjs.mergeUpdates(out) : out[0];
    out = [];
    return acts.up.send(update).catch(ignore);
  }
  t.send = (update) => {
    if (!net) return;
    out.push(update);
    if (!outTimer) outTimer = setTimeout(flush, 50);
  };
  t.wave = () => {
    if (!acts || !t.people.size || waveTimer) return;
    waveTimer = setTimeout(() => { waveTimer = 0; waved = Date.now(); if (net) acts.me.send(hub.card()).catch(ignore); }, Math.max(0, 90 - (Date.now() - waved)));
  };
  return t;
}

// state: connecting | ok | ask (needs permission again) | missing
function folderTransport(hub, dir, fileName) {
  const t = { kind: 'folder', state: 'connecting', people: new Map(), name: dir.name, dir: dir, at: 0 };
  const known = new Map();
  let stopped = false;
  let dirty = true;
  let changedAt = 0;
  let wroteAt = 0;
  let writing = Promise.resolve();
  let timer = 0;
  let busy = null;

  const setState = (next) => { if (next !== t.state) { t.state = next; hub.changed(); } };

  async function readAll() {
    let news = false;
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind !== 'file' || !/\.courius$/i.test(name)) continue;
      const file = await handle.getFile();
      const mark = file.lastModified + ':' + file.size;
      if (known.get(name) === mark) continue;
      const got = readFolderFile(await file.text());
      // Half-copied files turn up while a sync app works; look again later.
      if (!got || got.id !== hub.about().id) continue;
      known.set(name, mark);
      if (name === fileName && wroteAt) {
        if (got.at === wroteAt) continue;
        // Not what was written here. Either a sync app brought back an old
        // copy, or another computer goes by the same name and id.
        dirty = got.at < wroteAt;
        if (!dirty) hub.clash();
      }
      if (got.writer.id !== hub.card().id) {
        const old = t.people.get(got.writer.id);
        t.people.set(got.writer.id, Object.assign(cleanCard(got.writer), { here: false, at: Math.min(got.at, Date.now()), caret: null }));
        news = news || !old || old.name !== got.writer.name;
      }
      hub.receive(got.state, t);
    }
    if (news) hub.changed('people');
  }
  // What to write is settled at once; the writing itself waits its turn.
  function write() {
    const about = hub.about();
    const card = hub.card();
    const at = Date.now();
    const text = JSON.stringify({ courius: 1, id: about.id, key: about.key, name: about.name, writer: { id: card.id, name: card.name }, at: at, state: WTSync.toBase64(hub.state()) });
    dirty = false;
    writing = writing.catch(() => {}).then(async () => {
      const handle = await dir.getFileHandle(fileName, { create: true });
      const out = await handle.createWritable();
      await out.write(text);
      await out.close();
      wroteAt = at;
      t.at = at;
    });
    return writing;
  }
  function tick() {
    if (busy) return busy;
    busy = (async () => {
      try {
        if (dir.queryPermission && (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') { setState('ask'); return; }
        await readAll();
        // Let a burst of typing finish, but never hold it back for long.
        if (dirty && !stopped && hub.ready() && (Date.now() - changedAt > 1500 || Date.now() - wroteAt > 8000)) await write();
        setState('ok');
      } catch (err) {
        if (err && err.name === 'NotAllowedError') setState('ask');
        else if (err && err.name === 'NotFoundError') { dirty = true; known.clear(); setState('missing'); } else { dirty = true; }
      }
    })().finally(() => { busy = null; });
    return busy;
  }
  t.start = async () => { await tick(); if (!stopped) timer = setInterval(tick, 2000); };
  t.stop = () => { if (dirty && t.state === 'ok' && hub.ready()) write().catch(() => {}); stopped = true; clearInterval(timer); };
  t.send = () => { dirty = true; changedAt = Date.now(); };
  t.now = async () => { changedAt = 0; if (busy) await busy; await tick(); };
  t.wave = () => {};
  t.ask = async () => { if ((await dir.requestPermission({ mode: 'readwrite' })) === 'granted') { await t.now(); return true; } return false; };
  return t;
}

function readFolderFile(text) {
  try {
    const d = JSON.parse(text);
    if (!d || d.courius !== 1 || !/^[\w-]{6,40}$/.test(d.id) || typeof d.state !== 'string' || !d.writer) return null;
    return { id: d.id, key: /^[\w-]{16,64}$/.test(d.key) ? d.key : '', name: String(d.name || 'Shared script').slice(0, 80), writer: cleanCard(d.writer), at: Number(d.at) || 0, state: WTSync.fromBase64(d.state) };
  } catch (_) { return null; }
}

// Every shared script in a folder, or in the folders directly inside it.
async function findShared(dir) {
  const found = new Map();
  const look = async (d) => {
    for await (const [name, handle] of d.entries()) {
      if (handle.kind !== 'file' || !/\.courius$/i.test(name)) continue;
      const got = readFolderFile(await (await handle.getFile()).text().catch(() => ''));
      if (!got) continue;
      const have = found.get(got.id);
      if (!have) found.set(got.id, { id: got.id, key: got.key, name: got.name, at: got.at, people: [got.writer.name], dir: d });
      else {
        have.people.push(got.writer.name);
        have.key = have.key || got.key;
        if (got.at > have.at) { have.at = got.at; have.name = got.name; }
      }
    }
  };
  await look(dir);
  for await (const [, handle] of dir.entries()) if (handle.kind === 'directory') await look(handle);
  return Array.from(found.values()).sort((a, b) => b.at - a.at);
}
