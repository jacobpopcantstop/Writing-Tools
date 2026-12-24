'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const WebSocket = require('ws');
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
  const to = world.mailbox.replace('http', 'ws') + '/box/' + (o.box || crypto.randomBytes(32).toString('base64url')) + '?after=' + (o.after || 0) + '&epoch=' + (o.epoch || '');
  return new Promise((done) => {
    const ws = new WebSocket(to, { origin: o.origin || world.site });
    const v = { ws, notes: [], data: [], closed: null, last: (t) => v.notes.filter((n) => n.t === t).pop() };
    ws.on('message', (d, binary) => {
      if (binary) { v.data.push(d); return; }
      v.notes.push(JSON.parse(d));
      if (v.last('ready')) done(v);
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
