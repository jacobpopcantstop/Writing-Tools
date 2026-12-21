const { test } = require('node:test');
const assert = require('node:assert');
const I = require('../courius-pdf-import.js');

// Lines on a 12pt Courier page: [inches from the left edge, line number, text].
const page = (lines) => ({
  width: 612,
  height: 792,
  items: lines.map(([x, line, text, style]) => Object.assign({ text, x: x * 72, y: 84 + line * 12, w: text.length * 7.2, size: 12 }, style))
});
const brief = (doc) => doc.elements.map((e) => [e.type, e.text]);

test('margins decide the line types', () => {
  const doc = I.toDocument([page([
    [1.5, 0, 'INT. KITCHEN - DAY'], [1.5, 2, 'A kettle screams. ALMA ignores it, busy with a well-'], [1.5, 3, 'worn pencil.'],
    [3.5, 5, 'ALMA'], [3.0, 6, '(not looking up)'], [2.5, 7, 'Seven letters. Refuses to'], [2.5, 8, 'leave.'], [6.0, 10, 'CUT TO:']
  ])]);
  assert.deepEqual(brief(doc), [
    ['scene-heading', 'INT. KITCHEN - DAY'], ['action', 'A kettle screams. ALMA ignores it, busy with a well-worn pencil.'],
    ['character', 'ALMA'], ['parenthetical', '(not looking up)'], ['dialogue', 'Seven letters. Refuses to leave.'], ['transition', 'CUT TO:']
  ]);
});

test('scene numbers, revision marks and omitted scenes are read, not kept as text', () => {
  const doc = I.toDocument([page([
    [1.0, 0, '2A'], [1.5, 0, 'EXT. FIELD - DAY'], [7.4, 0, '2A'], [1.5, 2, 'A goat.'], [7.9, 2, '*'], [1.0, 4, '3'], [1.5, 4, 'OMITTED'], [7.4, 4, '3']
  ])]);
  assert.deepEqual(brief(doc), [['scene-heading', 'EXT. FIELD - DAY'], ['action', 'A goat.'], ['scene-heading', 'OMITTED']]);
  assert.deepEqual(doc.elements.map((e) => e.num), ['2A', undefined, '3']);
  assert.equal(doc.elements[2].omit, true);
});

test('a speech split by a page turn becomes one speech again', () => {
  const doc = I.toDocument([
    page([[1.5, 0, 'INT. BARN - NIGHT'], [3.5, 2, 'GIL'], [2.5, 3, 'I have closed that gate and'], [3.5, 4, '(MORE)']]),
    page([[7.25, -3, '2.'], [3.5, 0, "GIL (CONT'D)"], [2.5, 1, 'tonight I did not.'], [1.5, 3, 'He sits.']])
  ]);
  assert.deepEqual(brief(doc), [['scene-heading', 'INT. BARN - NIGHT'], ['character', 'GIL'], ['dialogue', 'I have closed that gate and tonight I did not.'], ['action', 'He sits.']]);
});

test('side-by-side dialogue is split into its two speakers', () => {
  const doc = I.toDocument([page([
    [1.5, 0, 'EXT. FIELD - DAY'], [2.3, 2, 'ALMA'], [5.4, 2, 'GIL'], [1.75, 3, 'You left'], [4.75, 3, 'You left'], [1.75, 4, 'it open.'], [4.75, 4, 'it open!'], [1.5, 6, 'Silence.']
  ])]);
  assert.deepEqual(doc.elements.map((e) => [e.type, e.text, e.side]), [
    ['scene-heading', 'EXT. FIELD - DAY', undefined], ['character', 'ALMA', 0], ['dialogue', 'You left it open.', 0],
    ['character', 'GIL', 1], ['dialogue', 'You left it open!', 1], ['action', 'Silence.', undefined]
  ]);
});

test('the title page is read, and bold headings become a setting', () => {
  const bold = { b: true };
  const doc = I.toDocument([
    page([[3.2, 20, 'THE LONG WEEKEND'], [3.85, 24, 'Written by'], [3.8, 26, 'Robin Vale'], [1.5, 50, 'robin@example.com']]),
    page([[1.5, 0, 'INT. BARN - NIGHT', bold], [1.5, 2, 'It'], [1.78, 2, 'fits.', { i: true }]])
  ]);
  assert.deepEqual([doc.title, doc.author, doc.contact], ['THE LONG WEEKEND', 'Robin Vale', 'robin@example.com']);
  assert.equal(doc.boldHeadings, true);
  assert.equal(doc.elements[0].runs, undefined);
  assert.deepEqual(doc.elements[1].runs, [{ text: 'It ', b: false, i: false }, { text: 'fits.', b: false, i: true }]);
});

test('a PDF with no words gives an empty script', () => {
  assert.deepEqual(I.toDocument([page([])]).elements, []);
});
