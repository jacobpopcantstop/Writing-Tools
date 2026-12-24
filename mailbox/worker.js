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
 */
import { DurableObject } from 'cloudflare:workers';

const MB = 1024 * 1024;
export const LIMITS = {
  entry: 8 * MB,        // one message
  box: 24 * MB,         // one script; a long feature packs to well under 1 MB
  part: 1 * MB,         // one stored row (the database allows 2 MB)
  people: 24,           // connected to one box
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
    if (this.ctx.getWebSockets().length >= LIMITS.people) return new Response('This script has too many people in it.', { status: 429 });
    const url = new URL(request.url);
    const [client, server] = Object.values(new WebSocketPair());
    const who = crypto.getRandomValues(new Uint32Array(1))[0];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ who: who, at: Date.now() });
    const about = this.about();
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
    const who = ws.deserializeAttachment().who;
    if (!this.mayTalk(who)) { ws.close(1008, 'too fast'); return; }
    const m = new Uint8Array(message);
    const view = new DataView(message);
    if (m.length > LIMITS.entry) { ws.send(JSON.stringify({ t: 'error', code: 'big' })); return; }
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
  webSocketClose(ws) { this.left(ws); }
  webSocketError(ws) { this.left(ws); }
  left(ws) {
    const mine = ws.deserializeAttachment();
    if (!mine || mine.gone) return;
    ws.serializeAttachment(Object.assign(mine, { gone: true }));
    this.pace.delete(mine.who);
    this.pass(ws, JSON.stringify({ t: 'gone', who: mine.who }));
    try { ws.close(1000); } catch (_) {}
  }
  pass(from, what) {
    this.clearDead();
    this.ctx.getWebSockets().forEach((s) => { if (s !== from) send(s, what); });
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
    const box = url.pathname.startsWith(base + '/') && url.pathname.slice(base.length).match(/^\/box\/([A-Za-z0-9_-]{43})$/);
    if (!box) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const allowed = String(env.ORIGINS || '').split(/[\s,]+/).filter(Boolean);
    if (!allowed.includes(request.headers.get('Origin'))) return new Response('Not from here', { status: 403 });
    return env.BOX.get(env.BOX.idFromName(box[1])).fetch(request);
  }
};
