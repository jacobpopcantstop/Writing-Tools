/**
 * Courius mailbox - keeps and forwards changes to shared scripts
 *
 * A Cloudflare Worker with one Durable Object ("box") for each shared script.
 * Everything it holds is scrambled in the writer's browser with a key that is
 * only in the invite link, so this service cannot read a script, a name or a
 * caret. It sees how much is sent, when, and from which address.
 *
 * A box is a numbered list of entries. Whoever connects says how far they
 * have read and gets the rest. Messages from a writer, first byte first:
 *   1 live   passed on to whoever is connected, never stored
 *   2 keep   [u32 n] stored under the next number, passed on, answered with n
 *   3 pack   [f64 upto] one entry that replaces all entries up to that number
 * To a writer: 1 [u32 from] ..., 2 [u32 from] [f64 number] ..., and JSON for
 * the rest: hello, ready, ack, packed, gone, error.
 *
 * "ping" is answered with "pong" without waking the box, so an open script
 * that nobody types in costs nothing.
 *
 * View-only links use a second kind of box, /show/. It holds one entry, the
 * script as it looks now. Its name is a print (SHA-256) of a secret that only
 * co-writers can work out. Whoever sends that secret may write; everybody
 * else only listens, whatever they send. From a co-writer:
 *   9 the secret     answered with {t: writer}, then {t: readers, n} as it changes
 *   5 keep [u32 n]   replaces the entry, passed on, answered with n
 *   6 live           passed on, never stored
 *   7 off            empties the box and sends the readers away
 */
import { DurableObject } from 'cloudflare:workers';

const MB = 1024 * 1024;
export const LIMITS = {
  entry: 8 * MB,        // one message
  box: 24 * MB,         // one script; a long feature packs to well under 1 MB
  part: 1 * MB,         // one stored row (the database allows 2 MB)
  people: 24,           // connected to one box
  readers: 200,         // connected to one view-only box
  late: 8,              // on top of those, for co-writers who have yet to say so
  burst: 120, rate: 20, // messages from one writer: at once, and per second
  days: 90,             // a box nobody opens is emptied after this
  quiet: 150 * 1000     // no ping for this long means the connection is dead; hidden tabs ping once a minute
};
const DAY = 86400000;

export class Box extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.made = false;
    this.alarmAt = 0;
    this.pace = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // A box that was only looked at stays empty and takes no room.
  exists() {
    if (!this.made) this.made = this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'entries'").toArray().length > 0;
    return this.made;
  }
  create() {
    if (this.exists()) return;
    this.sql.exec('CREATE TABLE entries (seq INTEGER, part INTEGER, data BLOB, PRIMARY KEY (seq, part)) WITHOUT ROWID');
    this.sql.exec('CREATE TABLE about (epoch TEXT)');
    this.sql.exec('INSERT INTO about VALUES (?)', crypto.randomUUID());
    this.made = true;
    this.sum = null;
  }
  // epoch tells a writer whether this is still the box they knew.
  about() {
    if (!this.exists()) return { epoch: '', seq: 0, count: 0, bytes: 0 };
    if (!this.sum) {
      const s = this.sql.exec('SELECT MAX(seq) AS seq, COUNT(DISTINCT seq) AS count, SUM(LENGTH(data)) AS bytes FROM entries').one();
      this.sum = { epoch: this.sql.exec('SELECT epoch FROM about').one().epoch, seq: s.seq || 0, count: s.count || 0, bytes: s.bytes || 0 };
    }
    return this.sum;
  }
  store(seq, data) {
    for (let part = 0, at = 0; at < data.length; part += 1, at += LIMITS.part) {
      this.sql.exec('INSERT INTO entries VALUES (?, ?, ?)', seq, part, data.slice(at, at + LIMITS.part));
    }
  }
  async stayAlive() {
    if (!this.exists()) return;
    const want = Date.now() + LIMITS.days * DAY;
    if (!this.alarmAt) this.alarmAt = (await this.ctx.storage.getAlarm()) || 1;
    if (want - this.alarmAt < DAY) return;
    this.alarmAt = want;
    await this.ctx.storage.setAlarm(want);
  }
  async alarm() {
    this.alarmAt = 0;
    if (this.ctx.getWebSockets().length) { await this.stayAlive(); return; }
    await this.ctx.storage.deleteAll();
    this.made = false;
    this.sum = null;
  }

  async fetch(request) {
    this.clearDead();
    const url = new URL(request.url);
    const show = (url.pathname.match(/\/show\/([\w-]{43})$/) || [])[1] || '';
    if (!show && this.ctx.getWebSockets().length >= LIMITS.people) return new Response('This script has too many people in it.', { status: 429 });
    const late = !!show && this.makeRoom();
    const [client, server] = Object.values(new WebSocketPair());
    const who = crypto.getRandomValues(new Uint32Array(1))[0];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(show ? { who: who, at: Date.now(), show: show, late: late } : { who: who, at: Date.now() });
    const about = this.about();
    if (show) {
      if (late) { send(server, JSON.stringify({ t: 'full' })); return new Response(null, { status: 101, webSocket: client }); }
      send(server, JSON.stringify({ t: 'hello', seq: about.seq }));
      this.replay(server, 0);
      send(server, JSON.stringify({ t: 'ready', seq: about.seq }));
      this.countReaders();
      await this.stayAlive();
      return new Response(null, { status: 101, webSocket: client });
    }
    // Nothing else can happen in here until this function lets go, so the
    // writer misses nothing between the last old entry and the first new one.
    const after = url.searchParams.get('epoch') === about.epoch ? Number(url.searchParams.get('after')) || 0 : 0;
    server.send(JSON.stringify({ t: 'hello', you: who, epoch: about.epoch, seq: about.seq, count: about.count, bytes: about.bytes, here: this.ctx.getWebSockets().length - 1 }));
    if (about.seq > after) this.replay(server, after);
    server.send(JSON.stringify({ t: 'ready', seq: about.seq }));
    await this.stayAlive();
    return new Response(null, { status: 101, webSocket: client });
  }
  replay(ws, after) {
    if (!this.exists()) return;
    let seq = 0;
    let parts = [];
    const out = () => { if (parts.length) ws.send(frame(2, 0, seq, parts)); };
    for (const row of this.sql.exec('SELECT seq, data FROM entries WHERE seq > ? ORDER BY seq, part', after)) {
      if (row.seq !== seq) { out(); parts = []; seq = row.seq; }
      parts.push(new Uint8Array(row.data));
    }
    out();
  }

  async webSocketMessage(ws, message) {
    if (typeof message === 'string') return;
    const mine = ws.deserializeAttachment();
    const who = mine.who;
    if (!this.mayTalk(who)) { ws.close(1008, 'too fast'); return; }
    const m = new Uint8Array(message);
    const view = new DataView(message);
    if (m.length > LIMITS.entry) { ws.send(JSON.stringify({ t: 'error', code: 'big' })); return; }
    if (mine.show) { await this.showMessage(ws, mine, m, view); return; }
    if (m[0] === 1 && m.length > 1) { this.pass(ws, frame(1, who, 0, [m.subarray(1)])); return; }
    if (m[0] === 2 && m.length > 5) {
      const n = view.getUint32(1);
      const data = m.subarray(5);
      if (this.about().bytes + data.length > LIMITS.box) { ws.send(JSON.stringify({ t: 'error', code: 'full', n: n })); return; }
      let seq = 0;
      this.ctx.storage.transactionSync(() => {
        this.create();
        seq = this.about().seq + 1;
        this.store(seq, data);
      });
      Object.assign(this.sum, { seq: seq, count: this.sum.count + 1, bytes: this.sum.bytes + data.length });
      ws.send(JSON.stringify({ t: 'ack', n: n, seq: seq, epoch: this.sum.epoch, count: this.sum.count, bytes: this.sum.bytes }));
      this.pass(ws, frame(2, who, seq, [data]));
      await this.stayAlive();
      return;
    }
    if (m[0] === 3 && m.length > 9) {
      const upto = view.getFloat64(1);
      const data = m.subarray(9);
      const known = this.exists() && this.sql.exec('SELECT COUNT(*) AS n FROM entries WHERE seq = ? AND part = 0', upto).one().n;
      if (!known) return;
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DELETE FROM entries WHERE seq <= ?', upto);
        this.store(upto, data);
      });
      this.sum = null;
      const now = this.about();
      this.ctx.getWebSockets().forEach((s) => send(s, JSON.stringify({ t: 'packed', upto: upto, count: now.count, bytes: now.bytes })));
    }
  }
  async showMessage(ws, mine, m, view) {
    if (m[0] === 9 && m.length === 33) {
      const print = new Uint8Array(await crypto.subtle.digest('SHA-256', m.subarray(1)));
      if (url64(print) !== mine.show) return;
      const now = ws.deserializeAttachment();
      if (now.gone) return;
      ws.serializeAttachment(Object.assign(now, { writer: true, late: false }));
      if (mine.late) {
        send(ws, JSON.stringify({ t: 'hello', seq: this.about().seq }));
        this.replay(ws, 0);
        send(ws, JSON.stringify({ t: 'ready', seq: this.about().seq }));
      }
      send(ws, JSON.stringify({ t: 'writer' }));
      this.countReaders();
      return;
    }
    if (!mine.writer) { if (mine.late) this.left(ws); return; }
    if (m[0] === 5 && m.length > 5) {
      const data = m.subarray(5);
      let seq = 0;
      this.ctx.storage.transactionSync(() => {
        this.create();
        seq = this.about().seq + 1;
        this.sql.exec('DELETE FROM entries');
        this.store(seq, data);
      });
      this.sum = null;
      send(ws, JSON.stringify({ t: 'ack', n: view.getUint32(1), seq: seq }));
      this.pass(ws, frame(2, mine.who, seq, [data]));
      await this.stayAlive();
      return;
    }
    if (m[0] === 6 && m.length > 1) { this.pass(ws, frame(1, mine.who, 0, [m.subarray(1)])); return; }
    if (m[0] === 7) {
      await this.ctx.storage.deleteAll();
      this.made = false;
      this.sum = null;
      this.alarmAt = 0;
      this.ctx.getWebSockets().forEach((s) => {
        send(s, JSON.stringify({ t: 'off' }));
        const at = s.deserializeAttachment();
        if (at && !at.writer) this.left(s);
      });
    }
  }
  viewers() { return this.ctx.getWebSockets().map((s) => [s, s.deserializeAttachment()]).filter((x) => x[1] && !x[1].gone); }
  // A crowd of readers must not lock out the co-writers, who could then not
  // even turn the link off. Who is one shows only after connecting, so when it
  // is full a few more may come in. They get nothing until they have shown the
  // secret, and the one who has waited longest makes room for the next.
  makeRoom() {
    const readers = this.viewers().filter((x) => !x[1].writer);
    if (readers.length < LIMITS.readers) return false;
    const late = readers.filter((x) => x[1].late).sort((a, b) => a[1].at - b[1].at);
    late.slice(0, Math.max(0, late.length - LIMITS.late + 1)).forEach((x) => this.left(x[0]));
    return true;
  }
  countReaders() {
    const all = this.viewers().filter((x) => !x[1].late);
    const n = all.filter((x) => !x[1].writer).length;
    all.forEach(([s, at]) => { if (at.writer) send(s, JSON.stringify({ t: 'readers', n: n })); });
  }
  webSocketClose(ws) { this.left(ws); }
  webSocketError(ws) { this.left(ws); }
  left(ws) {
    const mine = ws.deserializeAttachment();
    if (!mine || mine.gone) return;
    ws.serializeAttachment(Object.assign(mine, { gone: true }));
    this.pace.delete(mine.who);
    if (mine.show) this.countReaders(); else this.pass(ws, JSON.stringify({ t: 'gone', who: mine.who }));
    try { ws.close(1000); } catch (_) {}
  }
  pass(from, what) {
    this.clearDead();
    this.ctx.getWebSockets().forEach((s) => { if (s !== from && !s.deserializeAttachment().late) send(s, what); });
  }
  // A laptop that was shut does not say goodbye.
  clearDead() {
    const now = Date.now();
    if (now - (this.looked || 0) < 5000) return;
    this.looked = now;
    this.ctx.getWebSockets().forEach((s) => {
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(s);
      const at = s.deserializeAttachment();
      if (at && !at.gone && now - Math.max(at.at, heard ? heard.getTime() : 0) > LIMITS.quiet) this.left(s);
    });
  }
  mayTalk(who) {
    const now = Date.now();
    const p = this.pace.get(who) || { left: LIMITS.burst, at: now };
    p.left = Math.min(LIMITS.burst, p.left + (now - p.at) / 1000 * LIMITS.rate) - 1;
    p.at = now;
    this.pace.set(who, p);
    return p.left >= 0;
  }
}

const url64 = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function send(ws, what) { try { ws.send(what); } catch (_) {} }
function frame(kind, who, seq, parts) {
  const head = kind === 2 ? 13 : 5;
  const out = new Uint8Array(head + parts.reduce((n, p) => n + p.length, 0));
  const view = new DataView(out.buffer);
  out[0] = kind;
  view.setUint32(1, who);
  if (kind === 2) view.setFloat64(5, seq);
  let at = head;
  parts.forEach((p) => { out.set(p, at); at += p.length; });
  return out;
}

const ABOUT = 'Courius mailbox\n\nHolds scrambled changes to shared scripts until every co-writer has them.\nThe key is only in the invite link, so nothing here can be read.\n';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // It may live under a path, such as dadskeleton.com/courius/mailbox.
    const base = String(env.BASE || '');
    if (url.pathname === base || url.pathname === base + '/') return new Response(ABOUT, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const box = url.pathname.startsWith(base + '/') && url.pathname.slice(base.length).match(/^\/(box|show)\/([A-Za-z0-9_-]{43})$/);
    if (!box) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const allowed = String(env.ORIGINS || '').split(/[\s,]+/).filter(Boolean);
    if (!allowed.includes(request.headers.get('Origin'))) return new Response('Not from here', { status: 403 });
    return env.BOX.get(env.BOX.idFromName(box[1] === 'show' ? 'show ' + box[2] : box[2])).fetch(request);
  }
};
