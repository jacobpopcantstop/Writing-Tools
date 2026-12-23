'use strict';
// Everything the co-writing tests need, on this computer only: the site, the
// mailbox in Cloudflare's own runtime, a relay that introduces browsers, and
// people with a browser each.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { WebSocketServer } = require('ws');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '../..');
const SITE = Number(process.env.SITE_PORT || 8127);
const MAILBOX = SITE + 1;
const RELAY = SITE + 2;
const site = 'http://localhost:' + SITE;
const mailbox = 'http://localhost:' + MAILBOX;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

function startSite() {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, path.normalize(decodeURIComponent(new URL(req.url, site).pathname)));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((done) => server.listen(SITE, () => done(server)));
}

async function startMailbox() {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'courius-mailbox-'));
  const child = spawn(path.join(__dirname, 'node_modules/.bin/wrangler'), ['dev', '--config', path.join(ROOT, 'mailbox/wrangler.jsonc'), '--port', String(MAILBOX), '--inspector-port', String(MAILBOX + 1000), '--ip', '127.0.0.1', '--persist-to', state, '--var', 'ORIGINS:' + site], { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { CI: '1', WRANGLER_SEND_METRICS: 'false' }) });
  let said = '';
  child.stdout.on('data', (d) => { said += d; });
  child.stderr.on('data', (d) => { said += d; });
  for (let i = 0; i < 120; i += 1) {
    if (await fetch(mailbox).then((r) => r.ok, () => false)) return { stop: () => { try { process.kill(-child.pid); } catch (_) {} fs.rmSync(state, { recursive: true, force: true }); } };
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error('The mailbox did not start:\n' + said);
}

// A tiny Nostr relay: stores nothing, passes on what others asked for.
function startRelay() {
  const wss = new WebSocketServer({ port: RELAY });
  const subs = new Map();
  const fits = (f, ev) => (!f.kinds || f.kinds.includes(ev.kind)) && (!f.authors || f.authors.includes(ev.pubkey)) && Object.keys(f).filter((k) => k[0] === '#').every((k) => ev.tags.some((t) => t[0] === k.slice(1) && f[k].includes(t[1])));
  wss.on('connection', (ws) => {
    subs.set(ws, new Map());
    ws.on('close', () => subs.delete(ws));
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m[0] === 'REQ') { subs.get(ws).set(m[1], m.slice(2)); ws.send(JSON.stringify(['EOSE', m[1]])); }
      if (m[0] === 'CLOSE') subs.get(ws).delete(m[1]);
      if (m[0] !== 'EVENT') return;
      ws.send(JSON.stringify(['OK', m[1].id, true, '']));
      subs.forEach((list, to) => list.forEach((filters, id) => { if (to.readyState === 1 && filters.some((f) => fits(f, m[1]))) to.send(JSON.stringify(['EVENT', id, m[1]])); }));
    });
  });
  return { stop: () => { wss.clients.forEach((c) => c.terminate()); wss.close(); } };
}

async function start() {
  const web = await startSite();
  const relay = startRelay();
  const box = await startMailbox();
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const errors = [];

  // direct: false gives someone whose network blocks direct connections.
  async function person(name, o = {}) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 760 } });
    context.setDefaultTimeout(10000);
    await context.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname) && /^http/.test(url.protocol), (r) => r.abort());
    await context.addInitScript(([who, relayUrl, boxUrl, direct]) => {
      if (location.protocol !== 'http:') return;
      if (!direct) { window.RTCPeerConnection = undefined; window.webkitRTCPeerConnection = undefined; }
      const key = 'writingtools_courius_prefs_v1';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ coName: who, liveRelays: [relayUrl], liveMailbox: boxUrl }));
      const Socket = window.WebSocket;
      window.boxSockets = [];
      window.WebSocket = class extends Socket { constructor(...a) { super(...a); if (/\/box\//.test(a[0])) window.boxSockets.push(this); } };
    }, [name, 'ws://localhost:' + RELAY, o.mailbox === false ? '' : mailbox, o.direct !== false]);
    const me = { name, context, page: null };
    me.open = async () => {
      if (!me.page) {
        me.page = await context.newPage();
        me.page.on('pageerror', (e) => errors.push(name + ': ' + (e.stack || e.message)));
      }
      await me.page.goto(site + '/Courius.html');
      await me.page.waitForFunction(() => typeof Live !== 'undefined' && getFlatBlocks().length && Live.status !== 'loading');
    };
    me.leave = async () => { await me.page.close(); me.page = null; };
    me.has = (text) => me.page.waitForFunction((t) => EDITOR.textContent.toLowerCase().includes(t), text.toLowerCase(), { timeout: 15000 });
    me.type = async (line, text, delay = 8) => {
      await me.page.evaluate((i) => { const all = getFlatBlocks(); const b = all[i % all.length]; goToBlock(b, getPureText(b).length); }, line);
      await me.page.keyboard.type(text, { delay });
    };
    me.lines = () => me.page.evaluate(() => getFlatBlocks().map((b) => b.className + ':' + getPureText(b)).join('\n'));
    // Everything written here is in the mailbox.
    me.stored = () => me.page.waitForFunction(() => { const b = transport('box'); return b && b.state === 'ok' && !b.pending(); }, null, { timeout: 20000 });
    me.meets = (n = 1) => me.page.waitForFunction((k) => writers().filter((w) => w.here).length >= k, n, { timeout: 20000 });
    me.share = async () => { await me.page.evaluate(async () => { openExample(); await shareScript({ link: true }); }); return me.page.evaluate(() => inviteLink(Live.info)); };
    me.join = async (link) => {
      const m = link.match(/#live\/([^/]+)\/(.+)$/);
      await me.page.evaluate(([id, key]) => joinShared({ id, key }), [m[1], m[2]]);
      await me.page.waitForFunction(() => Live.session && !Live.waiting, null, { timeout: 20000 });
    };
    await me.open();
    return me;
  }
  async function alike(...people) {
    const end = Date.now() + 20000;
    for (;;) {
      const all = await Promise.all(people.map((p) => p.lines()));
      if (all.every((t) => t === all[0])) return all[0];
      if (Date.now() > end) throw new Error('Copies differ:\n' + all.map((t, i) => people[i].name + '\n' + t).join('\n---\n'));
      await new Promise((done) => setTimeout(done, 150));
    }
  }
  return { person, alike, errors, site, mailbox, stop: async () => { await browser.close(); relay.stop(); box.stop(); web.close(); } };
}
module.exports = { start };
