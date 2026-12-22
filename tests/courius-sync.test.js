'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../courius-sync.js');

// The same bundle the page loads.
const Y = new Function(fs.readFileSync(path.join(__dirname, '../vendor/yjs/yjs.min.js'), 'utf8') + ';return WTYjs')();
const OPTS = {
  types: ['scene-heading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'shot', 'act'],
  attrs: ['data-note', 'data-color', 'data-num', 'data-rev'], title: ['title', 'author'], settings: ['paper', 'revision']
};
const line = (type, text, more) => Object.assign({ type, runs: text ? [{ text }] : [], attrs: {}, dual: '' }, more);
const text = (l) => l.runs.map((r) => r.text).join('');
const page = (d) => d.list().map((id) => d.read(id));
const words = (d) => page(d).map(text);
const START = [line('scene-heading', 'INT. BAR - NIGHT'), line('action', 'Rain on the window.'), line('character', 'MAYA'), line('dialogue', 'You came back.'), line('character', 'JO'), line('dialogue', 'I left my coat.')];

function peers(n, start) {
  const first = S.open(Y, OPTS);
  first.push({ lines: start || START }, { seed: true });
  const all = [first];
  while (all.length < n) { const d = S.open(Y, OPTS); d.apply(first.state()); all.push(d); }
  return all;
}
function sync(all) {
  for (let round = 0; round < 2; round += 1) all.forEach((a) => all.forEach((b) => { if (a !== b) b.apply(a.diff(b.vector())); }));
}
// Changes a page the way the editor would: read it, edit it, hand it back.
function edit(d, fn) {
  const now = page(d).map((l) => ({ id: l.id, type: l.type, runs: l.runs.map((r) => ({ ...r })), attrs: { ...l.attrs }, dual: l.dual }));
  const out = fn(now) || now;
  d.push({ lines: out }, { fresh: true });
}

test('text changes are as small as the edit', () => {
  const run = (a, b) => S.textOps(a, b).reduce((s, op) => s.slice(0, op.at) + op.ins + s.slice(op.at + op.del), a);
  assert.deepEqual(S.textOps('Rain on it.', 'Rain falls on it.'), [{ at: 5, del: 0, ins: 'falls ' }]);
  const a = 'The old man looks at the old dog and the old cat.';
  const b = 'The new man looks at the new dog and the new cat.';
  assert.equal(S.textOps(a, b).length, 3);
  assert.equal(run(a, b), b);
  assert.equal(run('a \ud83d\ude00 b', 'a \ud83d\ude01 b'), 'a \ud83d\ude01 b');
  assert.deepEqual(S.textOps('a \ud83d\ude00 b', 'a \ud83d\ude01 b'), [{ at: 2, del: 2, ins: '\ud83d\ude01' }]);
});

test('two writers in different scenes, and in the same line', () => {
  const [a, b] = peers(2);
  edit(a, (p) => { p[1].runs = [{ text: 'Hard rain on the window.' }]; });
  edit(b, (p) => { p[1].runs = [{ text: 'Rain on the window. A siren.' }]; p[5].runs = [{ text: 'I left my good coat.' }]; });
  sync([a, b]);
  assert.deepEqual(words(a), words(b));
  assert.equal(words(a)[1], 'Hard rain on the window. A siren.');
  assert.equal(words(a)[5], 'I left my good coat.');
});

test('a scene one writer moves keeps what the other typed in it', () => {
  const [a, b] = peers(2, START.concat([line('scene-heading', 'EXT. STREET - NIGHT'), line('action', 'A cab waits.')]));
  edit(a, (p) => p.slice(6).concat(p.slice(0, 6)));
  edit(b, (p) => { p[7].runs = [{ text: 'A cab waits, meter running.' }]; });
  sync([a, b]);
  assert.deepEqual(words(a), words(b));
  assert.deepEqual(words(a).slice(0, 3), ['EXT. STREET - NIGHT', 'A cab waits, meter running.', 'INT. BAR - NIGHT']);
});

test('both writers moving the same scene does not copy it', () => {
  const [a, b] = peers(2, START.concat([line('scene-heading', 'EXT. STREET - NIGHT'), line('action', 'A cab waits.')]));
  edit(a, (p) => p.slice(6).concat(p.slice(0, 6)));
  edit(b, (p) => [p[0], p[1], p[6], p[7], p[2], p[3], p[4], p[5]]);
  sync([a, b]);
  assert.deepEqual(words(a), words(b));
  assert.equal(words(a).filter((w) => w === 'A cab waits.').length, 1);
  assert.equal(words(a).length, 8);
  edit(a, (p) => { p.push(line('action', 'End.')); });
  sync([a, b]);
  assert.equal(words(b).length, 9);
  assert.equal(a.doc.getArray('order').length, 9);
});

test('bold in one copy and a typed word in the other both survive', () => {
  const [a, b] = peers(2);
  edit(a, (p) => { p[1].runs = [{ text: 'Rain', b: true }, { text: ' on the window.' }]; });
  edit(b, (p) => { p[1].runs = [{ text: 'Rain on the cracked window.' }]; });
  sync([a, b]);
  assert.deepEqual(page(a)[1].runs, [{ text: 'Rain', b: true, i: false, u: false }, { text: ' on the cracked window.', b: false, i: false, u: false }]);
  edit(b, (p) => { p[1].runs = [{ text: 'Rain on the cracked window.' }]; });
  sync([a, b]);
  assert.equal(page(a)[1].runs.length, 1);
});

test('undo takes back your own change and nobody else\'s', () => {
  const [a, b] = peers(2);
  edit(a, (p) => { p[3].runs = [{ text: 'You came back early.' }]; });
  sync([a, b]);
  edit(b, (p) => { p[3].runs = [{ text: 'Well. You came back early.' }]; p.push(line('action', 'Jo sits.')); });
  sync([a, b]);
  a.undo();
  sync([a, b]);
  assert.equal(words(b)[3], 'Well. You came back.');
  assert.equal(words(b)[6], 'Jo sits.');
  a.redo();
  sync([a, b]);
  assert.equal(words(b)[3], 'Well. You came back early.');
  edit(a, (p) => p.filter((_, i) => i !== 3));
  sync([a, b]);
  assert.equal(words(b).length, 6);
  a.undo();
  sync([a, b]);
  assert.equal(words(b)[3], 'Well. You came back early.');
});

test('a page rebuilt from saved HTML is recognised line by line', () => {
  const [a] = peers(1);
  const ids = a.list().slice();
  const bare = page(a).map((l) => line(l.type, text(l)));
  assert.deepEqual(a.push({ lines: bare }), ids);
  bare[1].runs = [{ text: 'Rain on the big window.' }];
  bare.splice(4, 0, line('action', 'He says nothing.'));
  const next = a.push({ lines: bare });
  assert.deepEqual(next.filter((_, i) => i !== 4), ids);
  assert.ok(!ids.includes(next[4]));
});

test('notes, colors, dual dialogue, title page, settings and beats travel', () => {
  const [a, b] = peers(2);
  const seen = [];
  b.onChange((c) => seen.push(c));
  edit(a, (p) => { p[0].attrs = { 'data-color': 'green', 'data-note': 'Whose bar?' }; [2, 3].forEach((i) => { p[i].dual = 'g1:0'; }); [4, 5].forEach((i) => { p[i].dual = 'g1:1'; }); });
  a.push({ title: { title: 'THE COAT', author: 'M. & J.' }, settings: { paper: 'a4', revision: 2 }, beats: ['They dance', 'He lies'] });
  b.push({ beats: ['She lies'] });
  sync([a, b]);
  assert.deepEqual(page(b)[0].attrs, { 'data-color': 'green', 'data-note': 'Whose bar?' });
  assert.equal(page(b)[4].dual, 'g1:1');
  assert.deepEqual(b.title(), { title: 'THE COAT', author: 'M. & J.' });
  assert.deepEqual(b.settings(), { paper: 'a4', revision: 2 });
  assert.deepEqual(b.beats().slice().sort(), ['He lies', 'She lies', 'They dance']);
  assert.deepEqual(a.beats(), b.beats());
  assert.ok(seen.some((c) => c.title) && seen.some((c) => c.beats) && seen.some((c) => c.lines.size));
});

test('nonsense from another copy cannot get into a line', () => {
  const [a, b] = peers(2);
  const id = a.list()[0];
  const m = b.doc.getMap('lines').get(id);
  b.doc.transact(() => {
    m.set('t', 'evil" onclick="x');
    m.set('onclick', 'alert(1)');
    m.set('data-color', 'red" onmouseover="x');
    m.set('data-num', { a: 1 });
    m.set('d', '"><img>:0');
    b.doc.getArray('order').push([42, 'nobody', id]);
    b.doc.getMap('title').set('title', { a: 1 });
    b.doc.getMap('settings').set('zz', 'x');
  });
  sync([a, b]);
  assert.deepEqual([a.read(id).type, a.read(id).attrs, a.read(id).dual], ['action', {}, '']);
  assert.equal(a.list().length, 6);
  assert.deepEqual([a.title(), a.settings()], [{}, {}]);
});

test('a caret stays with its word while someone types before it', () => {
  const [a, b] = peers(2);
  const id = a.list()[1];
  const at = a.anchor(id, 8);
  edit(b, (p) => { p[1].runs = [{ text: 'Hard rain on the window.' }]; });
  sync([a, b]);
  assert.deepEqual(a.resolve(at), { id, offset: 13 });
  assert.equal(a.resolve({ l: 'gone', p: {} }), null);
});

test('four writers, hundreds of random edits, one script', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let game = 0; game < 12; game += 1) {
    const all = peers(4);
    for (let step = 0; step < 60; step += 1) {
      const d = all[rnd(4)];
      edit(d, (p) => {
        const i = rnd(p.length || 1);
        const pick = rnd(9);
        if (!p.length || pick === 0) { p.splice(i, 0, line(OPTS.types[rnd(5)], 'New ' + step)); return p; }
        if (pick === 1 && p.length > 2) { p.splice(i, 1 + rnd(2)); return p; }
        if (pick === 2) { const cut = p.splice(i, 1 + rnd(3)); p.splice(rnd(p.length + 1), 0, ...cut); return p; }
        if (pick === 3) { p[i].type = OPTS.types[rnd(5)]; return p; }
        if (pick === 4) { const t = text(p[i]); const c = rnd(t.length + 1); p[i].runs = [{ text: t.slice(0, c), b: true }, { text: t.slice(c), i: rnd(2) === 1 }]; return p; }
        if (pick === 5) { p[i].attrs['data-note'] = 'note ' + step; return p; }
        if (pick === 6) return p.map((l) => ({ ...l, id: rnd(3) ? l.id : undefined }));
        const t = text(p[i]);
        const c = rnd(t.length + 1);
        p[i].runs = [{ text: t.slice(0, c) + ' w' + step + t.slice(c + rnd(4)) }];
        return p;
      });
      if (rnd(5) === 0) d.undo();
      if (rnd(3) === 0) { const e = all[rnd(4)]; if (e !== d) e.apply(d.diff(e.vector())); }
    }
    sync(all);
    all.forEach((d) => {
      assert.deepEqual(page(d), page(all[0]));
      const again = S.open(Y, OPTS);
      again.apply(d.state());
      assert.deepEqual(page(again), page(d));
      assert.equal(new Set(d.list()).size, d.list().length);
    });
  }
});

test('what the page hands over is exactly what comes back', () => {
  const [a] = peers(1);
  const want = [line('action', '', { attrs: { 'data-note': 'x' } }), line('dialogue', 'one\ntwo  three'), line('action', 'a')];
  want[1].runs = [{ text: 'one\n', i: true }, { text: 'two' }, { text: '  three', b: true, u: true }];
  a.push({ lines: want });
  assert.deepEqual(page(a).map((l) => [l.type, text(l), l.attrs]), [['action', '', { 'data-note': 'x' }], ['dialogue', 'one\ntwo  three', {}], ['action', 'a', {}]]);
  assert.deepEqual(page(a)[1].runs.map((r) => [r.b, r.i, r.u]), [[false, true, false], [false, false, false], [true, false, true]]);
});

test('a feature fits and typing in it is quick', () => {
  const big = [];
  for (let i = 0; i < 4000; i += 1) big.push(line(OPTS.types[i % 5], 'Line ' + i + ' says something about the weather and then stops.'));
  const [a] = peers(1, big);
  const size = a.state().length;
  assert.ok(size < 1500000, 'size ' + size);
  const now = page(a);
  const t0 = process.hrtime.bigint();
  for (let k = 0; k < 20; k += 1) {
    now[2000] = { ...now[2000], runs: [{ text: 'Line 2000 ' + 'x'.repeat(k) }] };
    a.push({ lines: now });
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 20;
  assert.ok(ms < 60, 'ms ' + ms);
  console.log('# state ' + Math.round(size / 1024) + ' KB, ' + ms.toFixed(1) + ' ms per keystroke');
});

test('text form round trip', () => {
  const [a] = peers(1);
  assert.deepEqual(Array.from(S.fromBase64(S.toBase64(a.state()))), Array.from(a.state()));
});

// ----- Nobody's words vanish unseen -----

test('a line someone is writing in survives another writer deleting it', () => {
  const [a, b] = peers(2);
  edit(a, (l) => l.filter((x) => !/Rain/.test(text(x))));
  edit(b, (l) => { l[1].runs = [{ text: 'Rain on the window. Hard.' }]; });
  sync([a, b]);
  assert.ok(words(a).includes('Rain on the window. Hard.'));
  assert.deepEqual(words(a), words(b));
  // Typing it back to what it was does not make it disappear again.
  edit(b, (l) => { l[1].runs = [{ text: 'Rain on the window.' }]; });
  sync([a, b]);
  assert.ok(words(a).includes('Rain on the window.'));
  // Deleted by someone who has seen it all, it goes.
  edit(a, (l) => l.filter((x) => !/Rain/.test(text(x))));
  sync([a, b]);
  assert.equal(words(b).length, 5);
  a.undo();
  sync([a, b]);
  assert.equal(words(b)[1], 'Rain on the window.');
});

test('joining two lines while someone writes in the second doubles nothing', () => {
  const [a, b] = peers(2);
  edit(a, (l) => { l[3].runs = [{ text: 'You came back.JO' }]; l.splice(4, 1); });
  edit(b, (l) => { l[4].runs = [{ text: 'JO (O.S.)' }]; });
  sync([a, b]);
  assert.deepEqual(words(a), words(b));
  assert.equal(words(a).filter((w) => /JO/.test(w)).length, 1);
  assert.ok(words(a).some((w) => /\(O\.S\.\)/.test(w)));
});

test('undoing a line you added leaves what others wrote in it, seen or not', () => {
  [true, false].forEach((seen) => {
    const [a, b] = peers(2);
    edit(a, (l) => { l.splice(2, 0, line('action', 'The phone rings.')); });
    sync([a, b]);
    edit(b, (l) => { l[2].runs = [{ text: 'The phone rings. Twice.' }]; });
    if (seen) sync([a, b]);
    a.undo();
    sync([a, b]);
    assert.deepEqual(words(a), words(b));
    assert.ok(words(a).some((w) => /Twice\./.test(w)), 'seen: ' + seen);
    assert.ok(!words(a).some((w) => /phone/.test(w)));
    a.redo();
    sync([a, b]);
    assert.equal(words(b)[2], 'The phone rings. Twice.');
  });
});

test('the caret settles which of two equal letters is new', () => {
  assert.deepEqual(S.textOps('JO', 'JJO', 1), [{ at: 0, del: 0, ins: 'J' }]);
  assert.deepEqual(S.textOps('JO', 'JJO', 2), [{ at: 1, del: 0, ins: 'J' }]);
  assert.deepEqual(S.textOps('the then', 'the the then'), [{ at: 4, del: 0, ins: 'the ' }]);
  const [a, b] = peers(2, [line('character', 'JO')]);
  const type = (d, word) => { for (let i = 1; i <= word.length; i += 1) { const l = page(d)[0]; d.push({ lines: [Object.assign({}, l, { runs: [{ text: word.slice(0, i) + 'JO' }], caret: i })] }); } };
  type(a, 'JJ ');
  type(b, 'JOJ ');
  sync([a, b]);
  assert.ok(['JJ JOJ JO', 'JOJ JJ JO'].includes(words(a)[0]), words(a)[0]);
});

test('reopening a script with dual dialogue changes nothing', () => {
  const start = [line('action', 'They talk.'), line('character', 'A', { dual: 'one:0' }), line('dialogue', 'Hi.', { dual: 'one:0' }), line('character', 'B', { dual: 'one:1' }), line('dialogue', 'Ho.', { dual: 'one:1' })];
  const [a] = peers(1, start);
  let sent = 0;
  a.onUpdate(() => { sent += 1; });
  a.push({ lines: start.map((l) => Object.assign({}, l, { dual: l.dual.replace('one', 'two') })) }, { seed: true });
  assert.equal(sent, 0);
  assert.equal(a.read(a.list()[1]).dual, 'one:0');
});

test('deleted lines are let go after a while, live ones never', () => {
  const [a, b] = peers(2);
  edit(a, (l) => { l.splice(1, 2); });
  sync([a, b]);
  assert.equal(b.forget(), 0);
  const real = Date.now;
  try { Date.now = () => real() + 60 * 86400000; assert.equal(b.forget(), 2); } finally { Date.now = real; }
  sync([a, b]);
  assert.equal(a.doc.getMap('lines').size, 4);
  assert.deepEqual(words(a), ['INT. BAR - NIGHT', 'You came back.', 'JO', 'I left my coat.']);
});

// Random edits, late and repeated deliveries, undo and redo. A word may only
// be gone at the end if someone who could see it took it out.
test('a ledger of every word: copies match and none is lost', () => {
  const find = (s) => s.match(/w\d+/g) || [];
  for (let seed = 1; seed <= 60; seed += 1) {
    let x = seed * 7919 + 1;
    const rnd = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
    const n = 2 + (seed % 3);
    let made = 0;
    const word = () => 'w' + (made += 1);
    const all = peers(n, Array.from({ length: 10 }, (_, i) => line(i % 4 ? 'action' : 'scene-heading', word() + ' ' + word())));
    const by = new Map();
    const out = new Map();
    const box = all.map(() => []);
    all.forEach((d, i) => { d.doc.clientID = 1000 + i; d.onUpdate((u, from) => { if (from !== 'net') box.forEach((b, j) => { if (i !== j) { b.push(u); if (!rnd(20)) b.push(u); } }); }); });
    for (let step = 0; step < 100; step += 1) {
      const who = rnd(n);
      const d = all[who];
      const count = () => words(d).flatMap(find).reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map());
      const saw = count();
      const op = rnd(100);
      let own = false;
      if (op >= 90) { own = true; d[op < 96 ? 'undo' : 'redo'](); } else edit(d, (l) => {
        const i = l.length ? rnd(l.length) : 0;
        const say = (k, t) => { l[k].runs = [{ text: t }]; };
        const parts = l.length ? text(l[i]).split(' ') : [];
        if (!l.length || op < 12) { const w = word(); by.set(w, who); l.splice(i, 0, line('action', w)); } else if (op < 50) { const w = word(); by.set(w, who); parts.splice(rnd(parts.length + 1), 0, w); say(i, parts.join(' ')); } else if (op < 58) { parts.splice(rnd(parts.length), 1); say(i, parts.join(' ')); } else if (op < 67) l.splice(i, 1 + rnd(3)); else if (op < 74) { if (parts.length > 1) { say(i, parts[0]); l.splice(i + 1, 0, line(l[i].type, parts.slice(1).join(' '))); } } else if (op < 80) { if (i) { say(i - 1, text(l[i - 1]) + ' ' + text(l[i])); l.splice(i, 1); } } else l.splice(rnd(l.length + 1), 0, ...l.splice(i, 1 + rnd(4)));
      });
      const now = count();
      const note = (w) => out.get(w) || out.set(w, new Set()).get(w);
      saw.forEach((k, w) => { if ((now.get(w) || 0) < k && (!own || by.get(w) === who || note(w).has('was ' + who))) note(w).add(who).add('was ' + who); });
      now.forEach((k, w) => { if (!saw.has(w)) note(w).delete(who); });
      const to = rnd(n);
      if (!rnd(3)) { const some = box[to].splice(0, 1 + rnd(8)); if (!rnd(4)) some.reverse(); some.forEach((u) => all[to].apply(u, 'net')); }
    }
    box.forEach((b, i) => b.splice(0).forEach((u) => all[i].apply(u, 'net')));
    sync(all);
    sync(all);
    all.forEach((d) => assert.deepEqual(page(d), page(all[0]), 'seed ' + seed));
    const left = new Set(words(all[0]).flatMap(find));
    const lost = Array.from({ length: made }, (_, i) => 'w' + (i + 1)).filter((w) => !left.has(w) && !Array.from(out.get(w) || []).some((k) => typeof k === 'number'));
    assert.deepEqual(lost, [], 'seed ' + seed);
  }
});
