'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const View = require('../courius-view.js');
const Layout = require('../courius-layout.js');

const lines = [
  { type: 'scene-heading', text: 'INT. DINER - NIGHT', num: '12A', note: 'SECRET NOTE', noteColor: 'pink', syn: 'SECRET SYNOPSIS', status: 'SECRET STATUS', rev: 2, revFrom: 'SECRET OLD TEXT', node: { big: true } },
  { type: 'action', text: 'Rain on glass.', runs: [{ text: 'Rain ', b: true }, { text: 'on glass.', i: true, u: true }] },
  { type: 'character', text: 'ANA', dual: 1, side: 0 }, { type: 'dialogue', text: 'Now?', dual: 1, side: 0 },
  { type: 'character', text: 'BEN', dual: 1, side: 1 }, { type: 'dialogue', text: 'Now.', dual: 1, side: 1 },
  { type: 'scene-heading', text: 'OMITTED', realText: 'SECRET SCENE', omit: true },
  { type: 'transition', text: 'CUT TO:', pageBreak: true, lock: { label: '3A', offset: 4 } }
];
const about = { name: 'Rain', paper: 'a4', autoContd: true, sceneNumbers: true, boldHeadings: false, title: { on: '1', title: 'RAIN', author: 'A. Writer', secret: 'SECRET FIELD' }, watermark: 'SECRET MARK', beats: ['SECRET BEAT'], template: 'SECRET' };

test('readers get what is printed and nothing else', () => {
  const text = JSON.stringify(View.snapshot(lines, about));
  assert.doesNotMatch(text, /SECRET/);
  assert.match(text, /Rain /);
  assert.match(text, /A\. Writer/);
});

test('a snapshot lays out exactly like the script it came from', () => {
  const back = View.elementsOf(JSON.parse(JSON.stringify(View.snapshot(lines, about))));
  const shape = (els) => { const l = Layout.paginate(els, { paper: 'a4', autoContd: true }); return JSON.stringify([l.pages.map((p) => [p.label, p.items.map((i) => [i.block, i.y, i.from, i.to])]), l.scenes.map((s) => s.number), l.contd]); };
  assert.equal(shape(back), shape(lines));
  assert.deepEqual(back[1].runs, [{ text: 'Rain ', b: true, i: false, u: false }, { text: 'on glass.', b: false, i: true, u: true }]);
});

test('odd data becomes plain lines, not an error', () => {
  assert.deepEqual(View.elementsOf({}), []);
  assert.equal(View.elementsOf({ lines: [[99, '<img onerror=x>'], 'x', null, [1, [['a', 1], 'x']], [1]] }).length, 3);
  assert.equal(View.elementsOf({ lines: [[99, 'a']] })[0].type, 'action');
});

test('keys: the same for every co-writer, new for every link, and the link holds no secret', async () => {
  const a = await View.derive('script', 'invite-key-of-the-script', 'salt-one');
  const b = await View.derive('script', 'invite-key-of-the-script', 'salt-one');
  const c = await View.derive('script', 'invite-key-of-the-script', 'salt-two');
  assert.deepEqual(a, b);
  assert.notEqual(a.box, c.box);
  assert.notEqual(a.read, c.read);
  const print = Buffer.from(await crypto.subtle.digest('SHA-256', a.secret)).toString('base64url');
  assert.equal(print, a.box);
  assert.ok(View.LINK.test('https://x/View.html#' + a.box + '/' + a.read));
  assert.ok(!(a.box + a.read).includes(Buffer.from(a.secret).toString('base64url')));
});

test('sealed text opens with its own key only', async () => {
  const one = await View.derive('s', 'k1', 'n');
  const two = await View.derive('s', 'k2', 'n');
  const sealed = await View.seal(await View.lockFor(one.read), 'Müller läuft. 走る');
  assert.ok(!Buffer.from(sealed).toString('utf8').includes('ller'));
  assert.equal(await View.unseal(await View.lockFor(one.read), sealed), 'Müller läuft. 走る');
  await assert.rejects(View.unseal(await View.lockFor(two.read), sealed));
});
