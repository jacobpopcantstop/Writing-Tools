const { test } = require('node:test');
const assert = require('node:assert');
const L = require('../courius-layout.js');

const lines = (text, w) => L.wrap(text, w).map(([s, e]) => text.slice(s, e));
const fill = (n, w) => Array.from({ length: n }, () => 'x'.repeat(w - 1)).join(' ');
const el = (type, text, extra) => Object.assign({ type, text }, extra);

test('wrap breaks at spaces and never starts a line with one', () => {
  assert.deepStrictEqual(lines('one two three four', 9), ['one two', 'three', 'four']);
  assert.deepStrictEqual(lines('exactly10c  next', 10), ['exactly10c', 'next']);
});
test('wrap breaks after hyphens and around em dashes, and splits endless words', () => {
  assert.deepStrictEqual(lines('well-known', 6), ['well-', 'known']);
  assert.deepStrictEqual(lines('wait\u2014no', 5), ['wait\u2014', 'no']);
  assert.deepStrictEqual(lines('aaaaaaaaaaaa', 5), ['aaaaa', 'aaaaa', 'aa']);
});
test('wrap keeps soft line breaks and empty text is one line', () => {
  assert.deepStrictEqual(lines('a\nb', 10), ['a', 'b']);
  assert.strictEqual(L.wrap('', 10).length, 1);
});

test('a page holds 54 lines of action', () => {
  // 27 one-line paragraphs = 27 lines + 26 blanks = 53. The 28th needs 2 more.
  const els = Array.from({ length: 28 }, (_, i) => el('action', 'Line ' + i));
  const out = L.paginate(els);
  assert.strictEqual(out.pages.length, 2);
  assert.strictEqual(out.info[26].page, 0);
  assert.strictEqual(out.info[27].page, 1);
  assert.strictEqual(out.info[27].y, 0);
});
test('A4 pages hold more lines than letter pages', () => {
  const els = Array.from({ length: 28 }, (_, i) => el('action', 'Line ' + i));
  assert.strictEqual(L.paginate(els, { paper: 'a4' }).pages.length, 1);
});
test('a scene heading is never stranded at the bottom of a page', () => {
  const els = [el('action', fill(50, 60)), el('scene-heading', 'INT. ROOM - DAY'), el('action', 'Something happens.')];
  const out = L.paginate(els);
  assert.strictEqual(out.info[1].page, 1);
});
test('a cue stays with its dialogue', () => {
  const els = [el('action', fill(51, 60)), el('character', 'BOB'), el('parenthetical', '(low)'), el('dialogue', 'Hello.')];
  const out = L.paginate(els);
  assert.strictEqual(out.info[1].page, 1);
  assert.strictEqual(out.info[1].y, 0);
});
test('long dialogue splits with (MORE) and NAME (CONT\'D)', () => {
  const els = [el('action', fill(44, 60)), el('character', 'BOB (V.O.)'), el('dialogue', fill(20, 35))];
  const out = L.paginate(els);
  assert.strictEqual(out.pages.length, 2);
  assert.ok(out.pages[0].items.some((i) => i.more));
  assert.strictEqual(out.pages[1].items.find((i) => i.contd).text, "BOB (V.O.) (CONT'D)");
  assert.strictEqual(out.breaks[0].line > 0, true);
  const placed = out.pages.flatMap((p) => p.items).filter((i) => i.block === 2 && !i.more && !i.contd);
  assert.strictEqual(placed.reduce((n, i) => n + i.to - i.from, 0), 20);
});
test('breaking before a second parenthetical still marks the speech as continued', () => {
  const els = [el('action', fill(47, 60)), el('character', 'BOB'), el('dialogue', fill(4, 35)), el('parenthetical', '(beat)'), el('dialogue', fill(3, 35))];
  const out = L.paginate(els);
  assert.strictEqual(out.info[3].page, 1);
  assert.strictEqual(out.info[3].y, 1);
  assert.ok(out.breaks[0].more);
  assert.strictEqual(out.breaks[0].contd, "BOB (CONT'D)");
});
test('a paragraph longer than two pages keeps every line', () => {
  const out = L.paginate([el('action', fill(130, 60))]);
  const total = out.pages.flatMap((p) => p.items).reduce((n, i) => n + i.to - i.from, 0);
  assert.strictEqual(total, 130);
  assert.strictEqual(out.pages.length, 3);
  assert.ok(out.pages.every((p) => p.used <= 54));
});
test('no line is ever lost or doubled, whatever the script', () => {
  const types = ['scene-heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot'];
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let run = 0; run < 60; run += 1) {
    const els = Array.from({ length: 40 + rnd(120) }, () =>
      el(types[rnd(types.length)], Array.from({ length: 1 + rnd(90) }, () => 'w'.repeat(1 + rnd(11))).join(' ')));
    const out = L.paginate(els);
    const seen = new Map();
    out.pages.forEach((p) => {
      assert.ok(p.used <= 54, 'page overflow');
      p.items.filter((i) => !i.more && !i.contd).forEach((i) => {
        for (let k = i.from; k < i.to; k += 1) {
          const key = i.block + ':' + k;
          assert.ok(!seen.has(key));
          seen.set(key, 1);
        }
      });
    });
    assert.strictEqual(seen.size, out.blocks.reduce((n, b) => n + b.lines.length, 0));
  }
});
test('dual dialogue is one block as tall as its longer side', () => {
  const els = [
    el('character', 'A', { dual: 1 }), el('dialogue', 'Hi.', { dual: 1 }),
    el('character', 'B', { dual: 1 }), el('dialogue', fill(3, 28), { dual: 1 })
  ];
  const out = L.paginate(els);
  assert.strictEqual(out.blocks.length, 1);
  assert.strictEqual(out.blocks[0].lines.length, 4);
  assert.strictEqual(out.blocks[0].lines[0].cells[1].x, L.DUAL_RIGHT_X + 9);
});

test('continued cues: action in between yes, new scene or other speaker no', () => {
  const flags = L.continuedFlags([
    el('character', 'BOB'), el('dialogue', 'a'), el('action', 'x'), el('character', 'BOB (V.O.)'),
    el('character', 'ANN'), el('character', 'BOB'), el('scene-heading', 'INT. X'), el('character', 'BOB'),
    el('action', 'y'), el('character', "BOB (CONT'D)")
  ]);
  assert.deepStrictEqual(flags, [false, false, false, true, false, false, false, false, false, false]);
});

test('scene numbers: sequential until locked, lettered after', () => {
  assert.deepStrictEqual(L.sceneNumbers(['', '', '']), ['1', '2', '3']);
  assert.deepStrictEqual(L.sceneNumbers(['1', '', '', '2', '']), ['1', '1A', '1B', '2', '3']);
  assert.deepStrictEqual(L.sceneNumbers(['', '1', '2']), ['A1', '1', '2']);
  assert.deepStrictEqual(L.sceneNumbers(['12', '', '12A', '13']), ['12', 'A12A', '12A', '13']);
});

test('locked pages keep their numbers and overflow onto lettered pages', () => {
  const els = [
    el('action', fill(50, 60), { lock: { label: '1' } }),
    el('action', fill(10, 60)),
    el('action', 'Page two starts here.', { lock: { label: '2' } })
  ];
  const out = L.paginate(els);
  assert.deepStrictEqual(out.pages.map((p) => p.label), ['1', '1A', '2']);
  const grown = L.paginate(els.concat([el('action', fill(60, 60))]));
  assert.deepStrictEqual(grown.pages.map((p) => p.label), ['1', '1A', '2', '3']);
});

test('acts start new pages; END OF ACT does not', () => {
  const out = L.paginate([el('act', 'ACT ONE'), el('action', 'a'), el('act', 'END OF ACT ONE'), el('act', 'ACT TWO'), el('action', 'b')]);
  assert.deepStrictEqual(out.info.map((i) => i.page), [0, 0, 0, 1, 1]);
});

test('changedRanges marks only the words that changed', () => {
  const next = 'He opens the red door slowly.';
  const r = L.changedRanges('He opens the blue door slowly.', next);
  assert.deepStrictEqual(r.map(([s, e]) => next.slice(s, e)), ['red']);
  assert.deepStrictEqual(L.changedRanges('same', 'same'), []);
  assert.strictEqual(L.changedRanges('one two three', 'one three').length, 1);
});

test('eighths format the way scripts are broken down', () => {
  assert.strictEqual(L.formatEighths(3), '3/8');
  assert.strictEqual(L.formatEighths(8), '1');
  assert.strictEqual(L.formatEighths(11), '1 3/8');
});

test('parseHeading reads setting, location and time', () => {
  assert.deepStrictEqual(L.parseHeading('int. joe\u2019s bar - back room - night.'), { setting: 'INT', location: 'JOE\u2019S BAR - BACK ROOM', time: 'NIGHT' });
  assert.deepStrictEqual(L.parseHeading('INT./EXT. CAR - DAY').setting, 'INT/EXT');
  assert.deepStrictEqual(L.parseHeading('KITCHEN'), { setting: '', location: 'KITCHEN', time: '' });
});

test('analyze totals words by speaker and scene', () => {
  const a = L.analyze(L.paginate([
    el('scene-heading', 'INT. BAR - DAY'), el('character', 'BOB'), el('dialogue', 'one two three'),
    el('character', "ANN (O.S.)"), el('dialogue', 'four'),
    el('scene-heading', 'EXT. BAR - NIGHT'), el('action', 'It rains.'), el('character', 'BOB'), el('dialogue', 'five six')
  ]));
  assert.deepStrictEqual(a.cast.map((c) => [c.name, c.words, c.scenes.length]), [['BOB', 5, 2], ['ANN', 1, 1]]);
  assert.deepStrictEqual(a.scenes.map((s) => s.cast), [['BOB', 'ANN'], ['BOB']]);
  assert.strictEqual(a.locations[0].scenes.length, 2);
});

test('lint finds orphans, missing times and near-duplicate names', () => {
  const codes = L.lint(L.paginate([
    el('scene-heading', 'INT. BAR'), el('dialogue', 'Who said this?'),
    el('character', 'MARGOT'), el('dialogue', 'Hi.'), el('character', 'MARGOT'), el('dialogue', 'Hi.'),
    el('character', 'MARGO'), el('dialogue', 'Hi.'), el('character', 'DALE'), el('action', 'He leaves.')
  ])).map((i) => i.code);
  assert.deepStrictEqual(codes, ['no-time', 'no-cue', 'similar-name', 'no-speech']);
});

test('compare reports edits, additions and removals', () => {
  const ops = L.compare(
    [el('action', 'a'), el('action', 'b'), el('dialogue', 'gone')],
    [el('action', 'a'), el('action', 'B!'), el('action', 'new')]
  ).map((o) => o.op);
  assert.deepStrictEqual(ops, ['same', 'edit', 'del', 'add']);
});

test('line breaks follow the browser around dashes, hyphens and web addresses', () => {
  const at = (s, k) => L.canBreak(s, k);
  assert.equal(at('a -dash-', 3), true);
  assert.equal(at('a \u2013dash', 3), false);
  assert.equal(at('9-to-5', 5), true);
  assert.equal(at('-5', 1), false);
  assert.equal(at('path?query', 5), true);
  assert.equal(at('what?!', 5), false);
  assert.equal(at('and/or', 4), false);
});

test('blank space on a locked short page is not counted as scene length', () => {
  const els = [{ type: 'scene-heading', text: 'INT. A - DAY' }, { type: 'action', text: 'One.' },
    { type: 'scene-heading', text: 'INT. B - DAY', lock: { label: '2', offset: 0 } }, { type: 'action', text: 'Two.' }];
  const lay = L.paginate(els, {});
  assert.equal(lay.pages.length, 2);
  assert.equal(lay.scenes[0].eighths, 1);
});
