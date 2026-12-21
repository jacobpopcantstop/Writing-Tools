const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const L = require('../courius-layout.js');
const PDF = require('../courius-pdf.js');

const fonts = {};
[['regular', 'Regular'], ['bold', 'Bold'], ['italic', 'Italic'], ['bolditalic', 'BoldItalic']].forEach(([k, f]) => {
  fonts[k] = new Uint8Array(fs.readFileSync(path.join(__dirname, '../fonts/CourierPrime-' + f + '.ttf')));
});
const els = [
  { type: 'scene-heading', text: 'INT. CAFÉ - DAY' },
  { type: 'action', text: 'Zoë “really” waits — alone.', runs: [{ text: 'Zoë “' }, { text: 'really', b: true }, { text: '” waits — alone.' }] },
  { type: 'character', text: 'ZOË' },
  { type: 'dialogue', text: 'Hello there.' }
];
const raw = (r) => Buffer.from(r.bytes).toString('latin1');

test('fonts are fixed pitch at 600/1000 em', () => {
  Object.values(fonts).forEach((b) => assert.strictEqual(PDF.parseFont(b).width, 600));
});
test('cross-reference table points at every object', () => {
  const s = raw(PDF.build(L.paginate(els), { title: 'T', author: 'A' }, { sceneNumbers: true }, fonts));
  const start = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.strictEqual(s.slice(start, start + 4), 'xref');
  [...s.slice(start).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => {
    assert.strictEqual(s.slice(Number(m[1]), Number(m[1]) + String(i + 1).length + 6), i + 1 + ' 0 obj');
  });
});
test('unknown glyphs are reported once instead of vanishing', () => {
  const r = PDF.build(L.paginate([{ type: 'action', text: 'Hi 🙂 🙂' }]), {}, {}, fonts);
  assert.deepStrictEqual(r.missing, ['🙂']);
});
const hasPdftotext = spawnSync('pdftotext', ['-v']).error === undefined;
test('text can be extracted in reading order', { skip: !hasPdftotext }, () => {
  const file = path.join(os.tmpdir(), 'courius-test-' + process.pid + '.pdf');
  fs.writeFileSync(file, PDF.build(L.paginate(els), { title: 'Trailer', author: 'Jo Doe' }, { sceneNumbers: true, watermark: 'DRAFT' }, fonts).bytes);
  try {
    const run = spawnSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
    assert.strictEqual(run.stderr, '');
    assert.match(run.stdout, /TRAILER/);
    assert.match(run.stdout, /1\s+INT\. CAFÉ - DAY\s+1/);
    assert.match(run.stdout, /Zoë “really” waits — alone\./);
  } finally { fs.unlinkSync(file); }
});
