'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../courius-sync.js');
const H = require('../courius-history.js');

const Y = new Function(fs.readFileSync(path.join(__dirname, '../vendor/yjs/yjs.min.js'), 'utf8') + ';return WTYjs')();
const MAYA = 'mayamayamaya';
const JO = 'jojojojojojo';
const open = (id) => S.open(Y, { types: ['scene-heading', 'action', 'character', 'dialogue'], attrs: ['data-note'], title: [], settings: [], me: () => id });
const line = (type, text) => ({ type, runs: [{ text }], attrs: {} });
const page = (d) => d.list().map((id) => d.read(id));
function edit(d, fn) {
  const now = page(d).map((l) => ({ id: l.id, type: l.type, runs: l.runs.map((r) => ({ ...r })), attrs: { ...l.attrs }, dual: l.dual }));
  d.push({ lines: fn(now) || now }, { fresh: true });
}
function pair() {
  const a = open(MAYA);
  a.push({ lines: [line('scene-heading', 'INT. BAR - NIGHT'), line('action', 'Rain.'), line('character', 'MAYA'), line('dialogue', 'You came back.'), line('scene-heading', 'EXT. STREET - DAY'), line('action', 'Sun.')] }, { seed: true });
  const b = open(JO);
  b.apply(a.state());
  const log = H.track(a, []);
  log.start();
  return { a, b, log, both: () => { a.apply(b.diff(a.vector())); b.apply(a.diff(b.vector())); } };
}
const words = (v) => (v ? H.words(v) : null);
const brief = (e) => [e.who, words(e.before), words(e.after)];

test('says who changed, added and deleted what, wherever it came from', () => {
  const { a, b, log, both } = pair();
  edit(a, (p) => { p[1].runs = [{ text: 'Hard rain.' }]; });
  edit(b, (p) => { p[3].runs = [{ text: 'You came back late.' }]; p.splice(5, 1); p.splice(2, 0, line('action', 'A cab.')); });
  both();
  log.collect({ away: (by) => by.id !== MAYA });
  assert.deepEqual(log.log.map(brief).sort(), [[MAYA, 'Rain.', 'Hard rain.'], [JO, 'You came back.', 'You came back late.'], [JO, 'Sun.', null], [JO, null, 'A cab.']].sort());
  assert.deepEqual(log.log.map((e) => !!e.fresh), log.log.map((e) => e.who === JO));
  assert.deepEqual(log.groups(JO).map((g) => [g.scene, g.list.length]).sort(), [['EXT. STREET - DAY', 1], ['INT. BAR - NIGHT', 2]]);
});

test('a line someone keeps writing in is one entry, and taking it back is none', () => {
  const { a, log } = pair();
  ['Rain f', 'Rain falls', 'Rain falls hard.'].forEach((text) => { edit(a, (p) => { p[1].runs = [{ text }]; }); log.collect(); });
  assert.deepEqual(log.log.map(brief), [[MAYA, 'Rain.', 'Rain falls hard.']]);
  edit(a, (p) => { p[1].runs = [{ text: 'Rain.' }]; });
  log.collect();
  assert.equal(log.log.length, 0);
});

test('two people in one line are two entries', () => {
  const { a, b, log, both } = pair();
  edit(a, (p) => { p[1].runs = [{ text: 'Hard rain.' }]; });
  log.collect();
  both();
  edit(b, (p) => { p[1].runs = [{ text: 'Hard rain. A siren.' }]; });
  both();
  log.collect();
  assert.deepEqual(log.log.map(brief), [[MAYA, 'Rain.', 'Hard rain.'], [JO, 'Hard rain.', 'Hard rain. A siren.']]);
  assert.deepEqual(log.log.map(log.stands), [false, true]);
});

test('moving a scene is one entry, not one for every line', () => {
  const { a, b, log, both } = pair();
  edit(b, (p) => p.slice(4).concat(p.slice(0, 4)));
  both();
  log.collect();
  assert.deepEqual(log.log.map((e) => [e.who, words(e.after), e.moved]), [[JO, 'EXT. STREET - DAY', true]]);
  assert.equal(words(page(a)[0]), 'EXT. STREET - DAY');
});

test('starting to share and opening a script again sign nothing', () => {
  const { a, log } = pair();
  assert.ok(a.list().every((id) => !a.signed(id)));
  a.push({ lines: page(a).map((l) => ({ type: l.type, runs: l.runs, attrs: l.attrs })) }, { seed: true });
  log.collect();
  assert.equal(log.log.length, 0);
});

test('undo takes the signature back too', () => {
  const { a, b, log, both } = pair();
  edit(b, (p) => { p[1].runs = [{ text: 'Hard rain.' }]; });
  both();
  edit(a, (p) => { p[1].runs = [{ text: 'Hard, hard rain.' }]; });
  assert.equal(a.signed(a.list()[1]).id, MAYA);
  a.undo();
  assert.equal(a.signed(a.list()[1]).id, JO);
  log.collect();
  assert.deepEqual(log.log.map(brief), [[JO, 'Rain.', 'Hard rain.']]);
});
