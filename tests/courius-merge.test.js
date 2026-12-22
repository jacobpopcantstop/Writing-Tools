const { test } = require('node:test');
const assert = require('node:assert');
const M = require('../courius-merge.js');

const script = (s) => s.trim().split('\n').map((l) => {
  const [t, ...rest] = l.trim().split(':');
  return { type: { s: 'scene-heading', a: 'action', c: 'character', d: 'dialogue' }[t], text: rest.join(':').trim() };
});
const words = (p) => M.result(p).map((r) => (r.use === 'mine' || r.use === 'note' ? r.a : r.b).text);
const BASE = script(`
  s: INT. BAR - NIGHT
  a: Rain.
  c: MAYA
  d: One more.
  a: She drinks.
  s: EXT. STREET - LATER
  a: Empty.`);
const edit = (list, i, text) => list.map((u, n) => (n === i ? { ...u, text } : u));

test('with a common copy, each change is credited to the right writer', () => {
  const mine = edit(BASE, 1, 'Rain, hard.');
  const theirs = edit(BASE, 3, 'Two more.');
  const p = M.plan(mine, theirs, BASE);
  assert.deepEqual(p.changes.map((c) => [c.kind, c.who, c.pick]), [['edit', 'mine', 'mine'], ['edit', 'theirs', 'theirs']]);
  // Left alone, the merge keeps both writers' work.
  assert.deepEqual(words(p), ['INT. BAR - NIGHT', 'Rain, hard.', 'MAYA', 'Two more.', 'She drinks.', 'EXT. STREET - LATER', 'Empty.']);
});

test('both writers changing one line is flagged and keeps mine until decided', () => {
  const p = M.plan(edit(BASE, 1, 'Rain, hard.'), edit(BASE, 1, 'Snow.'), BASE);
  assert.deepEqual(p.changes.map((c) => [c.who, c.pick]), [['both', 'mine']]);
  p.changes[0].pick = 'theirs';
  assert.equal(words(p)[1], 'Snow.');
});

test('additions and cuts on either side survive the merge', () => {
  const mine = BASE.filter((u) => u.text !== 'She drinks.');
  const theirs = BASE.concat(script(`
    s: INT. CAB - NIGHT
    c: DRIVER
    d: Where to?`));
  const p = M.plan(mine, theirs, BASE);
  assert.deepEqual(p.changes.map((c) => [c.kind, c.who]), [['add', 'mine'], ['add', 'theirs']]);
  assert.equal(p.changes[1].rows.length, 3);
  assert.ok(!words(p).includes('She drinks.'));
  assert.deepEqual(words(p).slice(-3), ['INT. CAB - NIGHT', 'DRIVER', 'Where to?']);
});

test('two new scenes are two decisions', () => {
  const p = M.plan(BASE, BASE.concat(script('s: INT. CAB - NIGHT\na: Fog.\ns: INT. HOME - NIGHT\na: Lights off.')), BASE);
  assert.deepEqual(p.changes.map((c) => c.rows.length), [2, 2]);
});

test('without a common copy nothing is taken unless chosen', () => {
  const p = M.plan(BASE, edit(BASE, 1, 'Snow.'), null);
  assert.deepEqual([p.known, p.changes[0].who, p.changes[0].pick], [false, 'unknown', 'mine']);
  assert.equal(words(p)[1], 'Rain.');
});

test('quotes, dashes, capitals and (CONT\'D) are not changes', () => {
  const a = [{ type: 'character', text: "maya (cont'd)" }, { type: 'dialogue', text: 'Don\u2019t \u2014 \u201Cplease\u201D\u2026' }];
  const b = [{ type: 'character', text: 'MAYA' }, { type: 'dialogue', text: 'Don\'t -- "please"...' }];
  assert.equal(M.plan(a, b, null).changes.length, 0);
});

test('a note left on an unchanged line comes across', () => {
  const theirs = BASE.map((u, i) => (i === 4 ? { ...u, note: 'Does she finish it?' } : u));
  const p = M.plan(BASE, theirs, BASE);
  assert.deepEqual(p.changes.map((c) => [c.kind, c.pick]), [['note', 'theirs']]);
  assert.equal(M.result(p)[4].use, 'note');
});

test('the closest saved copy is used as the common one', () => {
  const old = { id: 'old', units: BASE };
  const other = { id: 'other', units: script('s: INT. MOON - DAY\na: Dust.') };
  assert.equal(M.bestBase(edit(BASE, 1, 'Snow.'), [other, old]).id, 'old');
  assert.equal(M.bestBase(script('a: Nothing alike.'), [other, old]), null);
});
