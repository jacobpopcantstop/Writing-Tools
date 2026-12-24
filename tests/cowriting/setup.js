'use strict';
// Everything the co-writing tests need, on this computer only: the site as
// published, /courius and its mailbox in Cloudflare's own runtime, a relay that
// introduces browsers, and people with a browser each.
const http = require('node:http');
const net = require('node:net');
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
const HOME = SITE + 3;
const site = 'http://localhost:' + SITE;
const home = site + '/courius';
// The same server under another name is another address to a browser.
const oldSite = 'http://127.0.0.1:' + SITE;
const mailbox = home + '/mailbox';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

// One address for all of it, like dadskeleton.com: /courius goes to one service,
// /courius/mailbox to the other, and /Writing-Tools/ stands in for GitHub Pages.
function startSite() {
  const seen = [];
  const main = { before: false }; // true: as it was before /courius had a home
  const service = (url) => (main.before ? 0 : /^\/courius\/mailbox(\/|\?|$)/.test(url) ? MAILBOX : /^\/courius(\/|\?|$)/.test(url) ? HOME : 0);
  const server = http.createServer((req, res) => {
    const port = service(req.url);
    if (port) {
      const on = http.request({ host: '127.0.0.1', port: port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      on.on('error', () => res.writeHead(502).end());
      req.pipe(on);
      return;
    }
    seen.push({ url: req.url, headers: req.headers });
    const at = decodeURIComponent(new URL(req.url, site).pathname);
    if (at === '/courius/') { res.writeHead(308, { location: '/courius' }).end(); return; }
    if (!at.startsWith('/Writing-Tools/')) { res.writeHead(404).end('the main site'); return; }
    const file = path.join(ROOT, path.normalize(at.slice(14)));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  server.on('upgrade', (req, socket, head) => {
    const port = service(req.url);
    if (!port) { socket.destroy(); return; }
    const to = net.connect(port, '127.0.0.1', () => {
      const lines = [];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(req.rawHeaders[i] + ': ' + req.rawHeaders[i + 1]);
      to.write(req.method + ' ' + req.url + ' HTTP/1.1\r\n' + lines.join('\r\n') + '\r\n\r\n');
      to.write(head);
      socket.pipe(to).pipe(socket);
    });
    const end = () => { to.destroy(); socket.destroy(); };
    [to, socket].forEach((s) => { s.on('error', end); s.on('close', end); });
  });
  return new Promise((done) => server.listen(SITE, () => done({ seen: seen, main: main, close: () => { server.close(); server.closeAllConnections(); } })));
}

async function startWorker(folder, port, vars, ready) {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'courius-' + folder + '-'));
  const child = spawn(path.join(__dirname, 'node_modules/.bin/wrangler'), ['dev', '--config', path.join(ROOT, folder, 'wrangler.jsonc'), '--port', String(port), '--inspector-port', String(port + 1000), '--ip', '127.0.0.1', '--local-upstream', 'localhost:' + SITE, '--upstream-protocol', 'http', '--persist-to', state].concat(vars.flatMap((v) => ['--var', v])), { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { CI: '1', WRANGLER_SEND_METRICS: 'false' }) });
  let said = '';
  child.stdout.on('data', (d) => { said += d; });
  child.stderr.on('data', (d) => { said += d; });
  for (let i = 0; i < 120; i += 1) {
    if (await fetch(ready).then((r) => r.ok, () => false)) return { stop: () => { try { process.kill(-child.pid); } catch (_) {} fs.rmSync(state, { recursive: true, force: true }); } };
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error('The ' + folder + ' service did not start:\n' + said);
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
  const [box, front] = await Promise.all([startWorker('mailbox', MAILBOX, ['ORIGINS:' + site + ' ' + oldSite], mailbox), startWorker('home', HOME, ['SOURCE:' + site + '/Writing-Tools/'], home + '/')]);
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const errors = [];

  // direct: false gives someone whose network blocks direct connections.
  // An empty name is someone who was never asked for one. phone: true gives a
  // small touch screen with a share menu, and a keyboard that covers the page
  // the way it does on an iPhone: only the visual viewport knows about it.
  async function person(name, o = {}) {
    const context = await browser.newContext(o.phone ? { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true } : { viewport: { width: 1100, height: 760 } });
    if (o.phone) await context.addInitScript(() => {
      const vv = new EventTarget();
      let keys = 0, up = 0;
      Object.defineProperties(vv, { height: { get: () => window.innerHeight - keys }, offsetTop: { get: () => up }, width: { get: () => window.innerWidth }, offsetLeft: { get: () => 0 }, pageTop: { get: () => up }, pageLeft: { get: () => 0 }, scale: { get: () => 1 } });
      Object.defineProperty(window, 'visualViewport', { value: vv });
      window.keyboard = (height, scrolled) => { keys = height; up = scrolled || 0; vv.dispatchEvent(new Event('resize')); vv.dispatchEvent(new Event('scroll')); };
      window.sent = [];
      navigator.share = async (what) => { window.sent.push(what); };
      // As on an iPhone once the tap is a moment ago.
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('NotAllowedError')) } });
    });
    context.setDefaultTimeout(10000);
    await context.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname) && /^http/.test(url.protocol), (r) => r.abort());
    await context.addInitScript(([who, relayUrl, boxUrl, direct, homeUrl, oldUrl]) => {
      if (location.protocol !== 'http:') return;
      if (!direct) { window.RTCPeerConnection = undefined; window.webkitRTCPeerConnection = undefined; }
      const key = 'writingtools_courius_prefs_v1';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ coName: who, liveRelays: [relayUrl], liveMailbox: boxUrl, home: homeUrl, oldHomes: [oldUrl] }));
      const Socket = window.WebSocket;
      window.boxSockets = [];
      window.WebSocket = class extends Socket { constructor(...a) { super(...a); if (/\/box\//.test(a[0])) window.boxSockets.push(this); } };
    }, [name, 'ws://localhost:' + RELAY, o.mailbox === false ? '' : mailbox, o.direct !== false, home + '/', oldSite + '/Writing-Tools/Courius.html']);
    const me = { name, context, page: null };
    me.open = async () => {
      if (!me.page) {
        me.page = await context.newPage();
        me.page.on('pageerror', (e) => errors.push(name + ': ' + (e.stack || e.message)));
      }
      await me.page.goto(o.old ? oldSite + '/Writing-Tools/Courius.html' : home + '/');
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
  return { browser, person, alike, errors, site, home, mailbox, seen: web.seen, main: web.main, stop: async () => { await browser.close(); relay.stop(); box.stop(); front.stop(); web.close(); } };
}
module.exports = { start };
