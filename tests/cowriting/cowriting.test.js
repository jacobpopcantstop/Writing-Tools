'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const WebSocket = require('ws');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');
const { start } = require('./setup.js');

let world;
before(async () => { world = await start(); });
after(async () => { if (world) await world.stop(); });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
// Waits for the thing itself, however slow the computer is.
async function until(check, ms = 15000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(20);
}

// ----- dadskeleton.com/courius -----

test('home: Courius is the front page, and only /courius is served', async () => {
  const get = (at, o) => fetch(world.site + at, Object.assign({ redirect: 'manual' }, o));
  const bare = await get('/courius?x=1');
  assert.equal(bare.status, 302);
  assert.equal(new URL(bare.headers.get('location'), world.home).pathname, '/courius/');
  const front = await get('/courius/', { headers: { cookie: 'main=site' } });
  assert.equal(front.status, 200);
  assert.match(await front.text(), /<title>Courius/);
  assert.equal(world.seen.at(-1).url, '/Writing-Tools/Courius.html');
  assert.equal(world.seen.at(-1).headers.cookie, undefined);
  assert.match(await (await get('/courius/index.html')).text(), /backup-vault/);
  const script = await get('/courius/courius-app.js');
  assert.match(script.headers.get('content-type'), /javascript/);
  assert.equal(script.headers.get('cache-control'), 'no-cache');
  assert.equal((await get('/courius/nothing.js')).status, 404);
  assert.equal((await get('/courius/', { method: 'POST' })).status, 405);
  assert.equal(await (await get('/coriander')).text(), 'the main site');
  assert.notEqual((await get('/courius/%2e%2e/secret')).status, 200);
});

test('home: a browser that remembers the main site\'s old redirect still gets in', async () => {
  const maya = await world.person('Maya');
  const context = await maya.context.browser().newContext();
  const page = await context.newPage();
  world.main.before = true;
  await page.goto(world.home + '/');
  assert.equal(page.url(), world.home);
  assert.equal(await page.textContent('body'), 'the main site');
  world.main.before = false;
  for (const at of ['/', '', '/']) {
    await page.goto(world.home + at);
    assert.match(await page.title(), /Courius/);
    assert.ok(page.url().startsWith(world.home + '/'), page.url());
  }
  await context.close();
  await maya.context.close();
});

test('home: the other tools, invite links and working offline', async () => {
  const maya = await world.person('Maya');
  assert.match(await maya.share(), /\/courius\/#live\//);
  await maya.page.goto(world.home + '/#ideas/synax');
  await maya.page.waitForFunction(() => { const f = document.querySelector('iframe'); return f && f.contentDocument && /Synax/.test(f.contentDocument.title); });
  await maya.page.evaluate(() => navigator.serviceWorker.ready);
  await maya.page.goto(world.home + '/');
  await maya.page.waitForFunction(() => navigator.serviceWorker.controller);
  await maya.context.setOffline(true);
  await maya.page.reload();
  await maya.page.waitForFunction(() => typeof getFlatBlocks === 'function' && getFlatBlocks().length > 3);
  await maya.context.close();
});

test('home: everything comes along from the old address, and nothing is overwritten', async () => {
  const jo = await world.person('Jo');
  const link = await jo.share();
  await jo.type(1, ' Jo wrote this.');
  await jo.stored();
  await jo.leave();
  const maya = await world.person('Maya', { old: true, direct: false });
  await maya.join(link);
  await maya.has('Jo wrote this.');
  await maya.type(2, ' And Maya this.');
  await maya.page.evaluate(async () => {
    const add = (name, text) => { const id = newDocId(); saveDocs(getDocs().concat({ id: id, name: name, updatedAt: Date.now() })); setDocContent(id, '<div class="action">' + text + '</div>'); return id; };
    add('Second', 'A parked script.');
    await Drafts.save({ docId: getActiveDocId(), name: 'Draft one', html: '<div class="action">Old.</div>' });
    localStorage.setItem('writingtools_test_notes', 'from the old address');
  });
  const state = (p) => p.evaluate(async () => ({ docs: getDocs().map((d) => d.name).sort(), open: getFlatBlocks().map(getPureText).join('|'), drafts: (await Drafts.all()).length, notes: localStorage.getItem('writingtools_test_notes'), writer: localStorage.getItem('writingtools_courius_live_me_v1'), parked: getDocs().filter((d) => d.id !== getActiveDocId()).map((d) => getDocContent(d.id)).join() }));
  const move = async () => {
    const opened = maya.context.waitForEvent('page');
    await maya.page.evaluate(() => { document.getElementById('move-alert').hidden = false; document.querySelector('[data-act="move"]').hidden = false; });
    await maya.page.click('#move-alert [data-act="move"]');
    const p = await opened;
    p.on('pageerror', (e) => world.errors.push('new address: ' + (e.stack || e.message)));
    await p.click('#sheet [type="submit"], dialog [type="submit"]');
    await p.waitForFunction(() => !location.hash && typeof getFlatBlocks === 'function' && getFlatBlocks().length > 0 && localStorage.getItem('writingtools_courius_came_v1'));
    await p.waitForFunction(() => !document.querySelector('dialog[open]') && typeof Live !== 'undefined' && Live.status !== 'loading');
    return p;
  };
  assert.match(await maya.page.textContent('#move-alert'), /has moved to localhost/);
  const old = await state(maya.page);
  const fresh = await move();
  await fresh.waitForFunction(() => Live.session && !Live.waiting);
  const now = await state(fresh);
  assert.ok(fresh.url().startsWith(world.home + '/'));
  assert.deepEqual([now.docs, now.open, now.drafts, now.notes, now.parked], [old.docs, old.open, old.drafts, old.notes, old.parked]);
  assert.match(now.open.toLowerCase(), /and maya this/);
  assert.notEqual(now.writer, old.writer);
  await maya.page.waitForFunction(() => /are now at/.test(document.getElementById('move-alert').textContent));
  // Written at the new address since, then moved a second time: stays.
  await fresh.evaluate(() => { const d = getDocs().find((x) => x.name === 'Second'); setDocContent(d.id, '<div class="action">Newer here.</div>'); localStorage.setItem('writingtools_test_notes', 'newer here'); });
  await fresh.close();
  await maya.page.evaluate(() => { const id = newDocId(); saveDocs(getDocs().concat({ id: id, name: 'Third', updatedAt: Date.now() })); setDocContent(id, '<div class="action">Late.</div>'); });
  const again = await move();
  const after = await state(again);
  assert.deepEqual(after.docs, now.docs.concat('Third').sort());
  assert.match(after.parked, /Newer here/);
  assert.match(after.parked, /Late/);
  assert.equal(after.notes, 'newer here');
  // The shared script goes on at the new address.
  await jo.open();
  await jo.has('And Maya this.');
  await maya.context.close();
  await jo.context.close();
});

test('home: someone new is told where older scripts are, once', async () => {
  const lee = await world.person('Lee');
  const bar = () => lee.page.evaluate(() => (document.getElementById('move-alert').hidden ? '' : document.querySelector('#move-alert span').textContent));
  assert.match(await bar(), /still at its old address/);
  await lee.page.click('[data-act="move-go"]');
  await lee.page.waitForFunction(() => location.hostname === '127.0.0.1' && typeof getFlatBlocks === 'function' && !document.getElementById('move-alert').hidden);
  assert.match(await bar(), /can come along/);
  await lee.open();
  await lee.page.click('[data-act="move-later"]');
  await lee.open();
  assert.equal(await bar(), '');
  await lee.context.close();
  const dee = await world.person('Dee');
  await dee.type(0, 'INT. HERE');
  assert.ok(await dee.page.evaluate(() => document.getElementById('move-alert').hidden));
  await dee.context.close();
});

// ----- The mailbox by itself -----

function visit(o = {}) {
  const to = world.mailbox.replace('http', 'ws') + (o.path || '/box/' + (o.box || crypto.randomBytes(32).toString('base64url'))) + '?after=' + (o.after || 0) + '&epoch=' + (o.epoch || '');
  return new Promise((done) => {
    const ws = new WebSocket(to, { origin: o.origin || world.site });
    const v = { ws, notes: [], data: [], closed: null, last: (t) => v.notes.filter((n) => n.t === t).pop() };
    ws.on('message', (d, binary) => {
      if (binary) { v.data.push(d); return; }
      v.notes.push(JSON.parse(d));
      if (v.last('ready') || v.last('full')) done(v);
    });
    ws.on('close', (code) => { v.closed = code; done(v); });
    ws.on('unexpected-response', (_, r) => { v.closed = r.statusCode; done(v); });
    ws.on('error', () => {});
  });
}
const live = (text) => Buffer.concat([Buffer.from([1]), Buffer.from(text)]);
const keep = (n, text) => { const head = Buffer.alloc(5); head[0] = 2; head.writeUInt32BE(n, 1); return Buffer.concat([head, Buffer.from(text)]); };
const pack = (upto, text) => { const head = Buffer.alloc(9); head[0] = 3; head.writeDoubleBE(upto, 1); return Buffer.concat([head, Buffer.from(text)]); };
const said = (v) => v.data.map((d) => d.subarray(d[0] === 2 ? 13 : 5).toString());

test('mailbox: keeps what is to be kept, passes on the rest, and packs', async () => {
  const box = crypto.randomBytes(32).toString('base64url');
  const a = await visit({ box });
  const b = await visit({ box });
  a.ws.send(live('typing'));
  a.ws.send(keep(1, 'one'));
  a.ws.send(keep(2, 'two'));
  await until(() => said(b).length >= 3 && a.notes.filter((n) => n.t === 'ack').length >= 2);
  assert.deepEqual(said(b), ['typing', 'one', 'two']);
  assert.deepEqual(said(a), []);
  const { epoch } = a.last('ack');
  assert.deepEqual(said(await visit({ box })), ['one', 'two']);
  assert.deepEqual(said(await visit({ box, after: 1, epoch })), ['two']);
  assert.deepEqual(said(await visit({ box, after: 2, epoch: 'another' })), ['one', 'two']);
  b.ws.send(pack(2, 'both'));
  await until(() => b.last('packed'));
  a.ws.send(keep(3, 'three'));
  await until(() => a.notes.filter((n) => n.t === 'ack').length >= 3);
  assert.deepEqual(said(await visit({ box })), ['both', 'three']);
  assert.deepEqual(said(await visit()), []);
});

test('mailbox: refuses other sites, floods and crowds', async () => {
  assert.equal((await visit({ origin: 'https://example.com' })).closed, 403);
  assert.equal((await visit({ box: 'short' })).closed, 404);
  const loud = await visit();
  for (let i = 0; i < 400; i += 1) loud.ws.send(live('x'));
  await until(() => loud.closed !== null);
  assert.equal(loud.closed, 1008);
  const box = crypto.randomBytes(32).toString('base64url');
  const crowd = await Promise.all(Array.from({ length: 30 }, () => visit({ box })));
  assert.equal(crowd.filter((v) => v.closed === null).length, 24);
  crowd.forEach((v) => v.ws.close());
});

// ----- View-only links -----

// Has been told goodbye. The connection itself takes a while to be cleared away.
const ended = (v) => v.ws.readyState > 1;
const shown = (v) => v.data.map((d) => d.subarray(d[0] === 2 ? 13 : 5).toString());
const show = (kind, text) => Buffer.concat([kind === 5 ? Buffer.from([5, 0, 0, 0, 1]) : Buffer.from([kind]), Buffer.from(text || '')]);

test('view-only mailbox: readers only listen, whatever they send', async () => {
  const secret = crypto.randomBytes(32);
  const name = crypto.createHash('sha256').update(secret).digest('base64url');
  const at = { path: '/show/' + name };
  const reader = await visit(at);
  assert.equal(reader.last('ready').seq, 0);
  const writer = await visit(at);
  writer.ws.send(show(5, 'too early'));
  writer.ws.send(Buffer.concat([Buffer.from([9]), secret]));
  await until(() => writer.last('readers'));
  assert.equal(writer.last('readers').n, 1);
  writer.ws.send(show(5, 'page one'));
  writer.ws.send(show(6, 'page one, typing'));
  await until(() => shown(reader).length >= 2);
  assert.deepEqual(shown(reader), ['page one', 'page one, typing']);

  // Someone with the link and their own program.
  const thief = await visit(at);
  assert.deepEqual(shown(thief), ['page one']);
  for (const m of [show(5, 'forged'), show(6, 'forged'), show(7), live('forged'), keep(1, 'forged'), pack(1, 'forged'), Buffer.concat([Buffer.from([9]), crypto.randomBytes(32)]), Buffer.concat([Buffer.from([9]), Buffer.from(name.slice(0, 32))]), Buffer.from([9]), show(5, 'forged'), show(7)]) thief.ws.send(m);
  await wait(400);
  assert.deepEqual(shown(reader), ['page one', 'page one, typing']);
  assert.deepEqual(shown(writer), []);
  assert.deepEqual(shown(await visit(at)), ['page one']);
  // The same name among the ordinary boxes is another box, and an empty one.
  assert.deepEqual(shown(await visit({ box: name })), []);
  assert.equal((await visit({ path: at.path, origin: 'https://example.com' })).closed, 403);

  writer.ws.send(show(7));
  await until(() => ended(reader) && ended(thief));
  assert.ok(ended(reader) && ended(thief));
  assert.ok(reader.last('off'));
  assert.equal((await visit(at)).last('ready').seq, 0);
});

test('view-only mailbox: a crowd of readers cannot lock the co-writers out', async () => {
  const secret = crypto.randomBytes(32);
  const at = { path: '/show/' + crypto.createHash('sha256').update(secret).digest('base64url') };
  const key = Buffer.concat([Buffer.from([9]), secret]);
  const first = await visit(at);
  first.ws.send(key);
  await until(() => first.last('writer'));
  first.ws.send(show(5, 'page one'));
  await until(() => first.last('ack'));
  const crowd = [];
  for (let i = 0; i < 7; i += 1) crowd.push(...await Promise.all(Array.from({ length: 33 }, () => visit(at))));
  const refused = crowd.filter((v) => v.last('full'));
  assert.equal(crowd.filter((v) => v.last('ready')).length, 200);
  assert.equal(refused.length, 31);
  await until(() => refused.filter(ended).length >= 23);
  assert.equal(refused.filter((v) => !ended(v)).length, 8);
  first.ws.send(show(6, 'typing'));
  await until(() => shown(crowd[0]).length >= 2);
  refused.forEach((v) => assert.deepEqual(shown(v), []));
  const second = await visit(at);
  assert.ok(second.last('full'));
  second.ws.send(key);
  await until(() => second.last('writer'));
  assert.deepEqual(shown(second), ['page one']);
  second.ws.send(show(7));
  await until(() => crowd.every(ended));
  assert.ok(crowd.every(ended));
  assert.equal((await visit(at)).last('ready').seq, 0);
  [first, second].forEach((v) => v.ws.close());
});

const readCode = async (page, selector) => {
  const png = PNG.sync.read(await page.locator(selector).screenshot());
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return code && code.data;
};
async function reads(link) {
  const context = await world.browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
  await context.addInitScript((url) => localStorage.setItem('writingtools_courius_prefs_v1', JSON.stringify({ liveMailbox: url })), world.mailbox);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => world.errors.push('reader: ' + e.message));
  await page.goto(link);
  return { context, page, has: (t) => page.waitForFunction((t) => document.getElementById('page').textContent.toLowerCase().includes(t.toLowerCase()), t), text: () => page.textContent('#page'), note: () => page.textContent('#view-note h2'), state: () => page.textContent('#view-state') };
}

test('a view-only link: read along, by the buttons', async () => {
  // Somebody new, with no name yet: showing a script asks for none.
  const maya = await world.person('');
  await maya.page.evaluate(() => { openExample(); setDocSettings({ sceneNumbers: true }); const b = getFlatBlocks()[1]; b.setAttribute('data-note', 'PRIVATE NOTE'); contentChanged('edit'); });
  await maya.page.click('#live-btn');
  await maya.page.click('[data-live="read"]');
  await maya.page.waitForFunction(() => (document.getElementById('view-link') || {}).value);
  const link = await maya.page.inputValue('#view-link');
  const invite = await maya.page.inputValue('#live-link');
  // The link that lets people change the script must not be the one that catches the eye.
  const bright = (p) => p.page.evaluate(() => [Array.from(document.querySelectorAll('#live-panel .btn.primary'), (b) => b.dataset.live).join(), document.getElementById('live-view').nextElementSibling === document.getElementById('live-invite'), document.getElementById('live-warn').hidden]);
  assert.deepEqual(await bright(maya), ['view-copy', true, false]);
  assert.match(link, /\/courius\/View\.html#[\w-]{43}\/[\w-]{22}$/);
  invite.split('#live/')[1].split('/').forEach((part) => assert.ok(!link.includes(part)));

  await maya.page.click('[data-live="view-qr"]');
  await maya.page.waitForSelector('#live-qr svg');
  assert.equal(await readCode(maya.page, '#live-qr svg'), link);
  await maya.page.click('[data-live="qr"]');
  await maya.page.waitForFunction((l) => (document.getElementById('live-qr') || { dataset: {} }).dataset.link === l, invite);
  assert.equal(await readCode(maya.page, '#live-qr svg'), invite);
  await maya.page.click('[data-live="qr"]');
  assert.equal(await maya.page.locator('#live-qr').count(), 0);

  const rita = await reads(link);
  await rita.has('Courius');
  const lines = await maya.page.evaluate(() => getFlatBlocks().map((b) => b.className + ':' + getPureText(b)));
  assert.deepEqual(await rita.page.evaluate(() => Array.from(document.querySelectorAll('#page > div:not(.dual-dialogue, .title-page-container), .dual-col > div'), (n) => n.className + ':' + n.textContent)), lines);
  assert.ok(await rita.page.evaluate(() => document.querySelector('.scene-heading').dataset.sn));
  assert.match(await rita.state(), /Live/);
  assert.equal(await rita.page.evaluate(() => document.querySelectorAll('[contenteditable], input, textarea').length), 0);
  // Not just hidden: it never came.
  assert.ok(!(await rita.page.content()).includes('PRIVATE'));
  await maya.page.waitForFunction(() => /One person is reading/.test(document.getElementById('view-state').textContent));
  await maya.page.click('#sheet [data-close]');

  // Typed here goes out at once; from a co-writer, who shows it too, later.
  const whose = (p) => p.page.evaluate(() => { const touch = Live.view.touch; window.whose = []; Live.view.touch = (mine) => { window.whose.push(mine); touch(mine); }; });
  await whose(maya);
  await maya.type(1, ' Read this.');
  await rita.has('Read this.');
  assert.ok(await maya.page.evaluate(() => window.whose.length && window.whose.every((m) => m === true)));

  // A co-writer keeps the readers up to date when Maya is gone.
  const jo = await world.person('Jo');
  await jo.join(invite);
  await jo.page.waitForFunction(() => Live.view && Live.view.state === 'ok');
  assert.equal(await jo.page.evaluate(() => viewLink()), link);
  await maya.page.click('#live-btn');
  await maya.page.waitForFunction(() => document.querySelector('#live-people').textContent.includes('Jo'));
  assert.deepEqual(await bright(maya), ['copy', false, false]);
  await maya.page.click('#sheet [data-close]');
  await maya.stored();
  await maya.leave();
  await jo.page.waitForFunction(() => !writers().some((w) => w.here));
  await whose(jo);
  await jo.type(2, ' From Jo.');
  await rita.has('From Jo.');

  // Another script on the same screen is none of the reader's business.
  await jo.page.evaluate(() => { addDoc('Other', '<div class="action">TOTALLY DIFFERENT</div>', {}, false); });
  await jo.page.waitForFunction(() => /TOTALLY/.test(EDITOR.textContent));
  await jo.page.keyboard.type('MORE OF IT');
  await wait(3500);
  assert.ok(!/TOTALLY|MORE OF IT/.test(await rita.text()));
  const late = await reads(link);
  await late.has('From Jo.');
  assert.ok(!/TOTALLY|MORE OF IT/.test(await late.text()));

  // Off means off: for those who are reading, and for the link itself.
  await maya.open();
  await maya.page.waitForFunction(() => Live.view && Live.view.state === 'ok');
  await maya.page.click('#live-btn');
  await maya.page.click('[data-live="view-off"]');
  await rita.page.waitForFunction(() => /turned off/.test(document.querySelector('#view-note h2').textContent));
  assert.equal(await rita.text(), '');
  await maya.page.waitForFunction(() => !localStorage.getItem(VIEW_OFF));
  await maya.page.click('#sheet [data-close]');
  await maya.type(1, ' After.');
  await maya.has('After.');
  await wait(400);
  const again = await reads(link);
  await again.page.waitForFunction(() => /Nothing to read/.test(document.querySelector('#view-note h2').textContent));
  await maya.page.evaluate(() => { openLive(); useView(true); fillLive(); });
  await maya.page.waitForFunction((l) => { const v = document.getElementById('view-link'); return v && v.value && v.value !== l; }, link);
  const fresh = await reads(await maya.page.inputValue('#view-link'));
  await fresh.has('After.');
  await Promise.all([rita, late, again, fresh, maya, jo].map((p) => p.context.close()));
});

test('a view-only link ends with the script it belongs to, even offline', async () => {
  const sam = await world.person('Sam');
  await sam.share();
  await sam.stored();
  await sam.page.evaluate(() => useView(true));
  await sam.page.waitForFunction(() => Live.view && Live.view.state === 'ok' && viewLink());
  const link = await sam.page.evaluate(() => viewLink());
  const one = await reads(link);
  await one.has('Courius');
  await sam.context.setOffline(true);
  await sam.page.evaluate(() => { const id = getActiveDocId(); setTimeout(() => deleteScript(id), 0); });
  await sam.page.click('#sheet .sheet-foot [type="submit"]');
  await sam.page.waitForFunction(() => !Live.info && localStorage.getItem(VIEW_OFF));
  await sam.context.setOffline(false);
  await one.page.waitForFunction(() => /turned off/.test(document.querySelector('#view-note h2').textContent), null, { timeout: 20000 });
  await sam.page.waitForFunction(() => !localStorage.getItem(VIEW_OFF));
  await Promise.all([sam, one].map((p) => p.context.close()));
});

test('an empty page takes the cursor wherever it is tapped', async () => {
  const tim = await world.person('Tim', { phone: true });
  const spot = await tim.page.evaluate(() => { const r = document.querySelector('#welcome p').getBoundingClientRect(); return [r.left + 60, r.top + r.height / 2]; });
  await tim.page.touchscreen.tap(...spot);
  await tim.page.waitForFunction(() => document.activeElement === EDITOR);
  await tim.page.keyboard.type('INT. TRAIN');
  await tim.has('INT. TRAIN');
  await tim.context.close();
});

// ----- Writing on a phone -----

// A finger, as the browser itself sees one.
async function drag(page, from, by, o = {}) {
  const cdp = await page.context().newCDPSession(page);
  const at = (k) => [{ x: from[0] + by[0] * k, y: from[1] + by[1] * k }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  if (o.rest) await wait(o.rest);
  for (let i = 1; i <= 8; i += 1) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 8) }); await wait(12); }
  if (o.held) await o.held();
  await cdp.send('Input.dispatchTouchEvent', o.cancel ? { type: 'touchCancel', touchPoints: [] } : { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await wait(60);
}

test('on a phone: swiping a line changes what it is, for everyone', async () => {
  const pia = await world.person('Pia', { phone: true });
  const link = await pia.share();
  const kim = await world.person('Kim');
  await kim.join(link);
  const line = await pia.page.evaluate(() => getFlatBlocks().findIndex((b) => b.className === 'dialogue'));
  const spot = (i) => pia.page.evaluate((i) => { const b = getFlatBlocks()[i]; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.left + 90, r.top + 8]; }, i);
  const type = (p = pia) => p.page.evaluate((i) => getFlatBlocks()[i].className, line);
  const text = await pia.page.evaluate((i) => getPureText(getFlatBlocks()[i]), line);
  let tag = '';
  await drag(pia.page, await spot(line), [70, 4], { held: async () => { tag = await pia.page.evaluate(() => { const t = document.getElementById('swipe-tag'); return t.textContent + (t.hasAttribute('data-ready') ? '!' : ''); }); } });
  assert.equal(tag, 'Character!');
  assert.equal(await type(), 'character');
  assert.equal(await pia.page.locator('#swipe-tag, [data-swipe]').count(), 0);
  await kim.page.waitForFunction((i) => getFlatBlocks()[i].className === 'character', line);
  assert.equal(await pia.page.evaluate((i) => getPureText(getFlatBlocks()[i]), line), text);
  await drag(pia.page, await spot(line), [-70, 0]);
  assert.equal(await type(), 'dialogue');
  // Not far enough, up and down, taken back, or held first to place the caret.
  await drag(pia.page, await spot(line), [30, 0]);
  await drag(pia.page, await spot(line), [60, 90]);
  await drag(pia.page, await spot(line), [90, 0], { cancel: true });
  await drag(pia.page, await spot(line), [90, 0], { rest: 600 });
  assert.equal(await type(), 'dialogue');
  // A long one goes two steps, and undo takes it back in one.
  await drag(pia.page, [330, (await spot(line))[1]], [-60, 0]);
  assert.equal(await type(), 'action');
  await drag(pia.page, await spot(line), [170, 0]);
  assert.equal(await type(), 'character');
  await pia.page.evaluate(() => undo());
  assert.equal(await type(), 'action');
  assert.ok(!(await pia.page.evaluate(() => getEditorHtmlForStorage())).includes('swipe'));
  // After a speech: a new line, still empty, with the finger a little too low.
  await pia.page.evaluate(() => { const all = getFlatBlocks(); goToBlock(all[all.length - 1], getPureText(all[all.length - 1]).length); });
  await pia.page.keyboard.press('Enter');
  await pia.page.evaluate(() => { setBlockType(caretBlock(), 'action'); MAIN.scrollTop = MAIN.scrollHeight; });
  await wait(200);
  const low = await pia.page.evaluate(() => { const r = caretBlock().getBoundingClientRect(); return [r.left + 60, r.bottom + 12]; });
  await drag(pia.page, low, [160, 0]);
  assert.equal(await pia.page.evaluate(() => caretBlock().className), 'character');
  await pia.page.keyboard.type('zoe');
  await pia.has('ZOE');
  await Promise.all([pia, kim].map((p) => p.context.close()));
});

test('a suggested name does not swallow the first letter', async () => {
  const pat = await world.person('Pat', { phone: true });
  const cdp = await pat.context.newCDPSession(pat.page);
  const line = () => pat.page.evaluate(() => getPureText(caretBlock()));
  const suggest = async () => {
    await pat.page.evaluate(() => { openExample(); const all = getFlatBlocks(); goToBlock(all[all.length - 1], getPureText(all[all.length - 1]).length); });
    await pat.page.keyboard.press('Enter');
    await pat.page.tap('#element-bar [data-type="character"]');
    assert.ok(await pat.page.evaluate(() => ghostOf(caretBlock()).textContent.length > 1 && !getPureText(caretBlock())));
  };
  await suggest();
  await pat.page.keyboard.type('paige');
  assert.equal(await line(), 'PAIGE');
  await suggest();
  await pat.page.keyboard.type('Paige');
  assert.equal(await line(), 'PAIGE');
  // Keyboards that build up a word before handing it over.
  await suggest();
  await cdp.send('Input.imeSetComposition', { text: 'P', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.imeSetComposition', { text: 'PAI', selectionStart: 3, selectionEnd: 3 });
  await cdp.send('Input.insertText', { text: 'PAIGE' });
  assert.equal(await line(), 'PAIGE');
  // Taking the suggestion still works.
  await suggest();
  const name = await pat.page.evaluate(() => ghostOf(caretBlock()).textContent);
  await pat.page.keyboard.press('Enter');
  assert.equal(await pat.page.evaluate(() => { const all = getFlatBlocks(); return getPureText(all[all.length - 2]); }), name);
  await pat.context.close();
});

test('sentences start with a capital, unless the writer says no', async () => {
  const cal = await world.person('Cal');
  const typed = (type, text, before = []) => cal.page.evaluate(([type, before]) => { EDITOR.replaceChildren(...before.concat([[type, '']]).map(([t, x]) => buildBlock({ type: t, text: x }))); contentChanged('edit'); const all = getFlatBlocks(); goToBlock(all[all.length - 1], 0); }, [type, before]).then(() => cal.page.keyboard.type(text)).then(() => cal.page.evaluate(() => { const all = getFlatBlocks(); return getPureText(all[all.length - 1]); }));
  for (const [line, want] of [
    ['the door opens. rain. who is it? nobody!  then it shuts.', 'The door opens. Rain. Who is it? Nobody!  Then it shuts.'],
    ['"get out." she leaves.', '"Get out." She leaves.'],
    ['"stop!" he yells.', '"Stop!" he yells.'],
    ['i waited... and waited. mr. smith, dr. jones, 9 a.m. sharp', 'I waited... and waited. Mr. smith, dr. jones, 9 a.m. sharp'],
    ['...or not. 3.5 miles. élan', '...or not. 3.5 miles. Élan'],
    ['ALL CAPS. OK. iPhone', 'ALL CAPS. OK. IPhone']
  ]) assert.equal(await typed('action', line), want);
  assert.equal(await typed('dialogue', 'we should go. now.', [['character', 'ANA']]), 'We should go. Now.');
  // Speech that only paused goes on; a finished sentence does not.
  assert.equal(await typed('dialogue', 'that we should go.', [['character', 'ANA'], ['dialogue', 'I thought'], ['parenthetical', '(beat)']]), 'that we should go.');
  assert.equal(await typed('dialogue', 'that is all.', [['character', 'ANA'], ['dialogue', 'I left.'], ['parenthetical', '(beat)']]), 'That is all.');
  // Taking the capital back right away wins; starting over does not.
  await typed('action', 'e');
  await cal.page.keyboard.press('Backspace');
  await cal.page.keyboard.type('e.e. cummings');
  assert.equal(await cal.page.evaluate(() => getPureText(getFlatBlocks()[0])), 'e.e. cummings');
  await typed('action', 'the');
  for (let i = 0; i < 3; i += 1) await cal.page.keyboard.press('Backspace');
  await cal.page.keyboard.type('they run.');
  assert.equal(await cal.page.evaluate(() => getPureText(getFlatBlocks()[0])), 'They run.');
  // The switch, by the button.
  await cal.page.evaluate(() => openSettings());
  await cal.page.click('label:has(#s-cap)');
  await cal.page.click('#s-save');
  assert.equal(await typed('action', 'quiet. so quiet.'), 'quiet. so quiet.');
  await cal.page.reload();
  await cal.page.waitForFunction(() => typeof prefs !== 'undefined');
  assert.deepEqual(await cal.page.evaluate(() => [prefs.capitals, EDITOR.getAttribute('autocapitalize')]), [false, 'none']);
  await cal.context.close();
});

// Every frame, where a co-writer's cursor is drawn.
const follow = (p) => p.page.evaluate(() => {
  window.path = [];
  const look = () => {
    const b = LIVE_LAYER.querySelector('b');
    const m = b && new DOMMatrix(getComputedStyle(b).transform);
    window.path.push(m ? [Math.round(m.e), Math.round(m.f), b.hasAttribute('data-new')] : null);
    requestAnimationFrame(look);
  };
  look();
});

test('a co-writer’s cursor follows what they type, and never flies around', async () => {
  await Promise.all([{ direct: true, mailbox: false }, { direct: false }].map(async (o) => {
    const how = o.direct ? 'direct: ' : 'mailbox: ';
    const ann = await world.person('Ann', Object.assign({ phone: true }, o));
    const link = await ann.share();
    const ben = await world.person('Ben', Object.assign({ phone: true }, o));
    await ben.join(link);
    await ann.meets();
    await ben.type(1, ' Go');
    await ann.has(' Go');
    await wait(500);
    await follow(ann);
    await ben.page.keyboard.type(' on and on with a line that wraps on this small screen.', { delay: 60 });
    // It keeps up while they type, not only once they stop.
    const during = await ann.page.evaluate(() => new Set(window.path.map(String)).size);
    await ann.has('small screen.');
    await wait(400);
    const path = await ann.page.evaluate(() => window.path);
    assert.ok(during > 12, how + 'only ' + during + ' places');
    assert.ok(path.every(Boolean), how + 'vanished');
    const back = path.filter((p, i) => i && p[1] === path[i - 1][1] && p[0] < path[i - 1][0] - 2);
    assert.equal(back.length, 0, how + 'went back');
    const rows = path.map((p) => p[1]).filter((y, i, all) => i && y !== all[i - 1]);
    assert.ok(rows.length <= 3 && rows.every((y, i) => !i || y > rows[i - 1]), how + 'rows ' + rows);
    // At the end of what they typed, exactly.
    assert.ok(await ann.page.evaluate(() => { const p = writers().find((w) => w.here); const at = Live.session.resolve(p.caret); return at.offset === getPureText(lineNodes.get(at.id)).length; }), how + 'not at the end');
    // The name fades, and typing here does not bring it back.
    await ann.page.waitForFunction(() => !LIVE_LAYER.querySelector('b[data-new]'));
    await ann.page.evaluate(() => { window.path = []; });
    await ann.type(0, ' - LATER');
    await ann.page.keyboard.press('Enter');
    await ann.page.keyboard.type('A new line above.');
    await wait(300);
    assert.ok((await ann.page.evaluate(() => window.path)).every((p) => p && !p[2]), how + 'name came back');
    await Promise.all([ann, ben].map((p) => p.context.close()));
  }));
});

// ----- People -----

// Everything by the buttons, as someone who has never used it: that is how a
// box that answered itself got past the tests that start in the middle.
test('a first invite, by the buttons: name, link, joining, renaming, stopping', async () => {
  const ann = await world.person('');
  const title = (p) => p.page.waitForFunction(() => SHEET.open && document.getElementById('sheet-title').textContent).then((h) => h.jsonValue());
  await ann.page.click('#live-btn');
  await ann.page.click('[data-live="link"]');
  assert.equal(await title(ann), 'What should others call you?');
  await ann.page.waitForTimeout(300);
  await ann.page.fill('#ask-value', 'Ann');
  await ann.page.click('#sheet .sheet-foot .primary');
  await ann.page.waitForSelector('#live-link');
  const link = await ann.page.inputValue('#live-link');
  assert.match(link, /\/courius\/#live\/[\w-]+\/[\w-]+$/);

  const bob = await world.person('');
  await bob.page.click('#live-btn');
  await bob.page.fill('#live-paste', link);
  await bob.page.click('#live-join [type="submit"]');
  await bob.page.waitForSelector('#ask-value');
  await bob.page.waitForTimeout(300);
  await bob.page.fill('#ask-value', 'Bob');
  await bob.page.keyboard.press('Enter');
  await bob.page.waitForFunction(() => Live.session && !Live.waiting, null, { timeout: 20000 });
  await ann.meets();
  assert.equal(await ann.page.evaluate(() => writers()[0].name), 'Bob');

  await ann.page.click('[data-live="rename"]');
  await ann.page.waitForSelector('#ask-value');
  await ann.page.waitForTimeout(300);
  await ann.page.fill('#ask-value', 'Anna');
  await ann.page.click('#sheet .sheet-foot .primary');
  await bob.page.waitForFunction(() => writers().some((w) => w.name === 'Anna'));
  assert.equal(await title(ann), 'Writing together');

  await ann.page.click('[data-live="stop"]');
  await ann.page.waitForTimeout(300);
  assert.equal(await title(ann), 'Stop writing together?');
  await ann.page.click('#sheet .sheet-foot [type="submit"]');
  await ann.page.waitForFunction(() => !Live.info && !SHEET.open);
  await ann.context.close();
  await bob.context.close();
});

test('on a phone: the boxes stay above the keyboard, and the link can be sent', async () => {
  const kim = await world.person('', { phone: true });
  const box = () => kim.page.evaluate(async () => { await Promise.all(SHEET.getAnimations().map((a) => a.finished)); const r = SHEET.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
  await kim.page.tap('#live-btn');
  await kim.page.tap('[data-live="link"]');
  await kim.page.waitForSelector('#ask-value');
  await kim.page.waitForTimeout(300);
  await kim.page.evaluate(() => keyboard(330));
  let at = await box();
  assert.ok(at.top >= 0 && at.bottom <= 760 - 330 + 1, JSON.stringify(at));
  // iPhones push the page up to show the field. The box follows.
  await kim.page.evaluate(() => keyboard(330, 120));
  at = await box();
  assert.ok(at.top >= 120 && at.bottom <= 120 + 760 - 330 + 1, JSON.stringify(at));
  await kim.page.fill('#ask-value', 'Kim');
  await kim.page.tap('#sheet .sheet-foot .primary');
  await kim.page.evaluate(() => keyboard(0));
  await kim.page.waitForSelector('#live-link');
  assert.equal(await kim.page.evaluate(() => Math.round(document.getElementById('app').getBoundingClientRect().height)), 760);
  at = await box();
  assert.equal(at.bottom, 760);
  await kim.page.tap('[data-live="send"]');
  const sent = await kim.page.evaluate(() => window.sent);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, await kim.page.inputValue('#live-link'));
  await kim.context.close();
});

test('two people who are never there at the same time', async () => {
  const maya = await world.person('Maya', { direct: false });
  const link = await maya.share();
  await maya.type(1, ' Written alone.');
  await maya.stored();
  await maya.leave();
  const jo = await world.person('Jo', { direct: false });
  await jo.join(link);
  await jo.has('Written alone.');
  await jo.type(2, ' Jo was here.');
  await jo.leave();
  await maya.open();
  await maya.has('Jo was here.');
  await maya.page.evaluate(() => { WTChanges.collect(); WTChanges.show(); });
  assert.match(await maya.page.textContent('#changes'), /Jo was here/);
  await maya.context.close();
  await jo.context.close();
});

test('direct, through the mailbox, and both at once', async () => {
  const maya = await world.person('Maya');
  const link = await maya.share();
  const jo = await world.person('Jo');
  const lee = await world.person('Lee', { direct: false });
  await jo.join(link);
  await lee.join(link);
  await Promise.all([maya, jo, lee].map((p) => p.meets(2)));
  await Promise.all([maya.type(1, ' From Maya.', 25), jo.type(3, ' From Jo.', 25), lee.type(5, ' From Lee.', 25)]);
  const text = (await world.alike(maya, jo, lee)).toLowerCase();
  ['from maya.', 'from jo.', 'from lee.'].forEach((t) => assert.ok(text.includes(t), t));
  await Promise.all([maya, jo, lee].map((p) => p.context.close()));
});

test('works without any mailbox, as long as people meet', async () => {
  const maya = await world.person('Maya', { mailbox: false });
  const link = await maya.share();
  const jo = await world.person('Jo', { mailbox: false });
  await jo.join(link);
  await maya.type(1, ' Straight to Jo.');
  await jo.has('Straight to Jo.');
  await world.alike(maya, jo);
  await maya.context.close();
  await jo.context.close();
});

test('nobody loses a letter when connections and pages come and go', async () => {
  const people = [await world.person('Maya'), await world.person('Jo'), await world.person('Lee', { direct: false })];
  const link = await people[0].share();
  await people[0].stored();
  await people[1].join(link);
  await people[2].join(link);
  const letters = (t) => (t.match(/z/gi) || []).length;
  const digits = (t) => t.replace(/\D/g, '').length;
  const base = await people[0].lines();
  const words = [];
  const end = Date.now() + 20000;
  const pick = (n) => Math.floor(Math.random() * n);
  await Promise.all(people.map(async (p) => {
    while (Date.now() < end) {
      const what = pick(20);
      if (what < 15) { const word = 'w' + words.length + 'z'; words.push(word); await p.type(pick(1000), ' ' + word); } else if (what < 16) { await p.context.setOffline(true); await wait(pick(2000)); await p.context.setOffline(false); } else if (what < 17) await p.page.evaluate(() => window.boxSockets.forEach((s) => s.close()));
      else if (what < 18) { await p.leave(); await wait(pick(1200)); await p.open(); } else await wait(pick(800));
    }
  }));
  const text = await world.alike(...people);
  assert.equal(letters(text) - letters(base), words.length);
  assert.equal(digits(text) - digits(base), words.reduce((n, w) => n + w.length - 2, 0));
  await Promise.all(people.map((p) => p.stored()));
  await Promise.all(people.map((p) => p.context.close()));
  // And someone new, alone, finds all of it in the mailbox.
  const dee = await world.person('Dee', { direct: false });
  await dee.join(link);
  const end2 = Date.now() + 15000;
  while (await dee.lines() !== text && Date.now() < end2) await wait(100);
  assert.equal(await dee.lines(), text);
  await dee.context.close();
});

test('no page reported an error', () => { assert.deepEqual(world.errors, []); });
