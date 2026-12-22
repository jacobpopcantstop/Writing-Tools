const test = require('node:test');
const assert = require('node:assert');
const P = require('../shared-pack.js');

// A localStorage with a limit, counted as browsers do: names and values.
function storage(limit, start) {
  const m = new Map(Object.entries(start || {}));
  const size = () => Array.from(m).reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    get length() { return m.size; }, key: (i) => Array.from(m.keys())[i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => { m.delete(k); },
    setItem(k, v) { const was = m.get(k); m.set(k, String(v)); if (size() > limit) { if (was == null) m.delete(k); else m.set(k, was); throw new Error('QuotaExceededError'); } },
    dump: () => Object.fromEntries(m)
  };
}
const WORDS = 'the of door knife Maya looks window kitchen under never quiet radio seven brother says left stairs coat rain almost'.split(' ');
let seed = 5;
const word = () => WORDS[(seed = (seed * 16807) % 2147483647) % WORDS.length] + (seed % 7 ? '' : seed % 97);
const script = (lines, tag) => Array.from({ length: lines }, (_, i) => '<div class="' + (i % 3 ? 'dialogue' : 'action') + '">' + tag + ' ' + Array.from({ length: 12 }, word).join(' ') + '. “Élan” ✨</div>').join('');
const D = 'writingtools_courius_doc_', DOCS = 'writingtools_courius_docs_v1', ACTIVE = 'writingtools_courius_active_doc_v1', OPEN = 'writingtools_courius_storage', SNAPS = 'writingtools_courius_snapshots_v1';

test('text comes back exactly, and short or plain text is left alone', () => {
  const s = script(800, 'x') + '\ud83c\udfac \ud800 \u0000\r\n\t';
  assert.ok(P.isPacked(P.pack(s)) && P.pack(s).length < s.length / 2);
  assert.strictEqual(P.unpack(P.pack(s)), s);
  assert.strictEqual(P.pack('short'), 'short');
  assert.strictEqual(P.unpack('<div>old</div>'), '<div>old</div>');
  assert.strictEqual(P.pack(P.pack(s)), P.pack(s));
  assert.strictEqual(JSON.parse(JSON.stringify(P.pack(s))), P.pack(s));
  assert.strictEqual(P.unpack('\u0001lz:broken'), P.unpack('\u0001lz:broken') || '');
});
test('nothing is compressed while there is room', () => {
  const s = script(800, 'a');
  assert.strictEqual(P.parked(storage(5e6), s), s);
});
test('several times more scripts fit, and every one opens again', () => {
  const plain = storage(5.2e6), packed = storage(5.2e6), all = [];
  const size = script(2400, 's').length;
  let raw = 0, n = 0;
  try { for (;; raw += 1) plain.setItem(D + raw, script(2400, 's' + raw)); } catch (_) {}
  try { for (; n < raw * 3; n += 1) { const s = script(2400, 's' + n); packed.setItem(D + n, P.parked(packed, s)); all.push(s); } } catch (_) {}
  assert.ok(size > 200000 && n === raw * 3, 'only ' + n + ' against ' + raw);
  all.forEach((s, i) => assert.strictEqual(P.unpack(packed.getItem(D + i)), s));
});
test('a backup is plain text and restores into an empty browser', () => {
  const a = script(900, 'a'), b = script(900, 'b');
  const from = storage(5e6, { [DOCS]: JSON.stringify([{ id: 'a' }, { id: 'b' }]), [ACTIVE]: 'a', [OPEN]: a, [D + 'b']: P.pack(b), [SNAPS]: JSON.stringify([{ id: 's', payload: P.pack(a) }]), other_app: 'x', thisButThatHistory: '[]' });
  const data = P.collect(from);
  assert.strictEqual(data[D + 'b'], b);
  assert.strictEqual(JSON.parse(data[SNAPS])[0].payload, a);
  assert.ok(!('other_app' in data) && 'thisButThatHistory' in data);
  const to = storage(5e6, { other_app: 'mine' });
  assert.ok(P.restore(to, data));
  assert.strictEqual(to.getItem(OPEN), a);
  assert.strictEqual(P.unpack(to.getItem(D + 'b')), b);
  assert.strictEqual(to.getItem('other_app'), 'mine');
});
test('restoring keeps scripts that are only in this browser, the open one too', () => {
  const to = storage(5e6, { [DOCS]: JSON.stringify([{ id: 'new' }, { id: 'b' }, { id: 'c' }]), [ACTIVE]: 'new', [OPEN]: 'fresh page', [D + 'b']: 'b now', [D + 'c']: 'c now', writingtools_courius_revision_v1: '40' });
  assert.ok(P.restore(to, { [DOCS]: JSON.stringify([{ id: 'a' }, { id: 'b' }]), [ACTIVE]: 'b', [OPEN]: 'b then', [D + 'a']: 'a then', writingtools_courius_revision_v1: '7', evil: 'no' }));
  const d = to.dump();
  assert.deepStrictEqual(JSON.parse(d[DOCS]).map((x) => x.id), ['a', 'b', 'new', 'c']);
  assert.deepStrictEqual([d[ACTIVE], d[OPEN], d[D + 'a'], d[D + 'new'], d[D + 'c'], d[D + 'b']], ['b', 'b then', 'a then', 'fresh page', 'c now', undefined]);
  assert.strictEqual(d.writingtools_courius_revision_v1, '41');
  assert.ok(!('evil' in d));
});
test('a big backup is compressed to fit', () => {
  const entries = { [DOCS]: JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ id: 'd' + i }))), [ACTIVE]: 'd0', [OPEN]: 'open' };
  for (let i = 1; i < 12; i += 1) entries[D + 'd' + i] = script(2400, 'big' + i);
  const to = storage(2.5e6);
  assert.ok(P.restore(to, entries));
  for (let i = 1; i < 12; i += 1) assert.strictEqual(P.unpack(to.getItem(D + 'd' + i)), entries[D + 'd' + i]);
});
test('a backup that cannot fit changes nothing', () => {
  const start = { [DOCS]: '[{"id":"a"}]', [ACTIVE]: 'a', [OPEN]: 'mine', writingtools_x: 'y'.repeat(500) };
  const to = storage(20000, start);
  assert.strictEqual(P.restore(to, { [DOCS]: '[{"id":"z"}]', [ACTIVE]: 'z', [OPEN]: script(3000, 'z') }), false);
  assert.deepStrictEqual(to.dump(), start);
});

test('who this browser is while writing together stays out of backups', () => {
  const store = (data) => ({ get length() { return Object.keys(data).length; }, key: (i) => Object.keys(data)[i], getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } });
  const here = { writingtools_courius_live_me_v1: 'me-one', writingtools_courius_live_tail_a: '{}', writingtools_theme: 'dark' };
  assert.deepEqual(Object.keys(P.collect(store(here))), ['writingtools_theme']);
  const there = { writingtools_courius_live_me_v1: 'me-two' };
  P.restore(store(there), here);
  assert.equal(there.writingtools_courius_live_me_v1, 'me-two');
  assert.equal(there.writingtools_theme, 'dark');
});
