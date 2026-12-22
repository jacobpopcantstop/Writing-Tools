const test = require('node:test');
const assert = require('node:assert');
const W = require('../courius-writing.js');

const at = (y, m, d) => new Date(y, m - 1, d, 15);
const log = (days) => W.clean({ days: Object.fromEntries(Object.entries(days).map(([k, v]) => [k, { n: 1, g: 0, d: { a: [v, 0, 60] } }])), names: {} });
// Runs edits through the meter and adds up what it writes down.
function run(steps) {
  let now = 1e12;
  const total = [0, 0, 0, 0];
  const m = W.meter((c) => { c.forEach((v, i) => { total[i] += v; }); }, () => now);
  steps.forEach(([kind, delta, wait]) => { now += (wait || 0) * 1000; if (kind === 'settle') m.settle(); else m.edit(kind, delta, () => total[1]); });
  m.settle();
  return { added: total[0], cut: total[1], seconds: total[2], sessions: total[3] };
}

test('counts words in lines without counting tags or attributes', () => {
  assert.strictEqual(W.countWords('<div class="action" data-note="three more words">She <b>st</b>ops.<br>Turns&nbsp;back.</div>'), 4);
  assert.strictEqual(W.countWords('<div class="dialogue"><br></div>'), 0);
});
test('only the changed lines matter, and moving a scene changes nothing', () => {
  assert.strictEqual(W.shift(['a b', 'c', 'd e f'], ['a b', 'c and more', 'd e f']), 2);
  assert.strictEqual(W.shift(['a b', 'c', 'd e f'], ['d e f', 'a b', 'c']), 0);
  assert.strictEqual(W.shift(['a b', 'c'], ['a b']), -1);
  assert.strictEqual(W.shift(['x', 'x'], ['x']), -1);
});
test('fixing a word on the spot is not written twice', () => {
  assert.deepStrictEqual(run([['typed', 1], ['typed', 1, 1], ['typed', -1, 1], ['typed', 1, 1]]), { added: 2, cut: 0, seconds: 3, sessions: 1 });
});
test('words cut later count as cut', () => {
  const r = run([['typed', 10], ['settle'], ['typed', -4, 60]]);
  assert.deepStrictEqual([r.added, r.cut], [10, 4]);
});
test('undo takes words back and redo gives them again', () => {
  assert.deepStrictEqual(run([['typed', 5], ['undo', -5, 1]]).added, 0);
  assert.deepStrictEqual(run([['typed', 5], ['undo', -5, 1], ['redo', 5, 1]]).added, 5);
  const r = run([['typed', 5], ['settle'], ['typed', -3, 9], ['undo', 3, 1]]);
  assert.deepStrictEqual([r.added, r.cut], [5, 0]);
});
test('pasted text is not writing, but cut and paste is not cutting either', () => {
  assert.deepStrictEqual(run([['paste', 400]]).added, 0);
  const r = run([['typed', 20], ['settle'], ['typed', -12, 5], ['paste', 12, 1]]);
  assert.deepStrictEqual([r.added, r.cut], [20, 0]);
  assert.deepStrictEqual(run([['typed', 3], ['outside', 5000, 1]]).added, 3);
});
test('long pauses are left out of the time and start new sessions', () => {
  const r = run([['typed', 1], ['typed', 1, 120], ['typed', 1, 600], ['typed', 1, 60], ['typed', 1, 3600]]);
  assert.strictEqual(r.seconds, 180);
  assert.strictEqual(r.sessions, 2);
});
test('numbers never go below nothing', () => {
  const l = W.clean(null);
  W.add(l, '2026-01-01', 'a', [5, 0, 0, 1]);
  W.add(l, '2026-01-01', 'a', [-9, 0, 10, 0]);
  W.add(l, '2026-01-01', 'b', [7, 2, 0, 0]);
  assert.deepStrictEqual(W.sum(l.days['2026-01-01']), { added: 7, cut: 2, seconds: 10, sessions: 1, goal: 0 });
  assert.strictEqual(W.sum(l.days['2026-01-01'], 'b').added, 7);
});
test('streaks run over month ends and survive a day not started yet', () => {
  const l = log({ '2026-02-26': 10, '2026-02-27': 10, '2026-02-28': 10, '2026-03-01': 10, '2026-03-05': 1 });
  assert.deepStrictEqual(W.streak(l, at(2026, 3, 1)), { current: 4, best: 4 });
  assert.deepStrictEqual(W.streak(l, at(2026, 3, 2)), { current: 4, best: 4 });
  assert.deepStrictEqual(W.streak(l, at(2026, 3, 3)), { current: 0, best: 4 });
  assert.deepStrictEqual(W.streak(W.clean(null), at(2026, 3, 3)), { current: 0, best: 0 });
});
test('streaks and bars are right across a clock change', () => {
  const days = {};
  for (let i = 0; i < 40; i += 1) days[W.dayKey(W.addDays(at(2026, 3, 1), i))] = 1;
  const l = log(days);
  assert.strictEqual(W.streak(l, at(2026, 4, 9)).current, 40);
  const bars = W.bars(l, 'days', at(2026, 4, 9));
  assert.strictEqual(new Set(bars.map((b) => b.from)).size, 30);
});
test('bars cover their whole range', () => {
  const l = log({ '2026-12-22': 100, '2026-12-21': 50, '2026-12-20': 7, '2026-01-31': 9, '2025-12-31': 4 });
  const now = at(2026, 12, 22); // a Tuesday
  const days = W.bars(l, 'days', now);
  assert.deepStrictEqual([days.length, days[29].added, days[28].added, days[27].added], [30, 100, 50, 7]);
  const weeks = W.bars(l, 'weeks', now);
  assert.deepStrictEqual([weeks.length, weeks[11].from, weeks[11].added, weeks[10].added, weeks[11].days], [12, '2026-12-21', 150, 7, 2]);
  const months = W.bars(l, 'months', now);
  assert.deepStrictEqual([months.length, months[11].added, months[0].from, months[0].added], [12, 157, '2026-01-01', 9]);
});
test('a damaged log is cleaned, not fatal', () => {
  const l = W.clean({ days: { x: {}, '2026-01-01': { n: 'q', d: { a: [1, 'z', -4], b: 5 } }, '2026-01-02': null }, names: { a: 3 } });
  assert.deepStrictEqual(l, { days: { '2026-01-01': { n: 0, g: 0, d: { a: [1, 0, 0] } } }, names: { a: '3' } });
});
test('axis tops are round numbers', () => {
  assert.deepStrictEqual([0, 3, 12, 230, 500, 1801].map(W.niceMax), [1, 5, 20, 250, 500, 2000]);
  assert.deepStrictEqual([0, 20, 90, 3600, 4000].map(W.duration), ['0 min', 'under a minute', '2 min', '1 hr', '1 hr 7 min']);
});
