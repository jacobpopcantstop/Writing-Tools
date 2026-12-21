const { test } = require('node:test');
const assert = require('node:assert');
const WT = require('../courius-format.js');

test('rtfPrefix: scene heading is flush left with space before and after', () => {
  assert.strictEqual(WT.rtfPrefix('scene-heading'), '\\pard\\sa240\\sb240\\li0\\ri0\\ql\\keepn ');
});
test('rtfPrefix: action is left-aligned, flush', () => {
  assert.strictEqual(WT.rtfPrefix('action'), '\\pard\\sa240\\sb0\\li0\\ri0\\ql ');
});
test('rtfPrefix: character is indented 2in with no blank line before its dialogue', () => {
  assert.strictEqual(WT.rtfPrefix('character'), '\\pard\\sa0\\sb0\\li2880\\ri0\\ql\\keepn ');
});
test('rtfPrefix: dialogue li1440 ri2160', () => {
  assert.strictEqual(WT.rtfPrefix('dialogue'), '\\pard\\sa240\\sb0\\li1440\\ri2160\\ql ');
});
test('rtfPrefix: parenthetical li2160 ri2880, not italic', () => {
  assert.strictEqual(WT.rtfPrefix('parenthetical'), '\\pard\\sa0\\sb0\\li2160\\ri2880\\ql\\keepn ');
});
test('rtfPrefix: transition right-aligned, flush', () => {
  assert.strictEqual(WT.rtfPrefix('transition'), '\\pard\\sa240\\sb0\\li0\\ri0\\qr ');
});
test('rtfPrefix: unknown type defaults to action', () => {
  assert.strictEqual(WT.rtfPrefix('weird'), '\\pard\\sa240\\sb0\\li0\\ri0\\ql ');
});

test('escapeRtf escapes backslash, braces, newlines', () => {
  assert.strictEqual(WT.escapeRtf('a\\b{c}\nd'), 'a\\\\b\\{c\\}\\line d');
});
test('escapeRtf writes non-ASCII as unicode escapes', () => {
  assert.strictEqual(WT.escapeRtf('Café it’s — ok'), 'Caf\\u233? it\\u8217?s \\u8212? ok');
  assert.strictEqual(WT.escapeRtf('😀'), '\\u-10179?\\u-8704?');
});
test('buildRtf: sets letter paper with 1.5in left margin', () => {
  const rtf = WT.buildRtf({ elements: [{ type: 'action', text: 'x' }] });
  assert.ok(rtf.includes('\\paperw12240\\paperh15840\\margl2160\\margr1440\\margt1440\\margb1440'));
});
test('buildRtf: title page ends with a page break', () => {
  const rtf = WT.buildRtf({ title: 'T', author: 'A', elements: [{ type: 'action', text: 'x' }] });
  assert.ok(rtf.indexOf('\\page') > rtf.indexOf('A\\par') && rtf.indexOf('\\page') < rtf.indexOf(' x\\par'));
});
test('buildRtf: blank elements are skipped and cues are uppercased', () => {
  const rtf = WT.buildRtf({ elements: [{ type: 'character', text: 'bob' }, { type: 'action', text: '' }] });
  assert.ok(rtf.includes(' BOB\\par'));
  assert.ok(!rtf.includes('\\pard\\par'));
});

test('parsePlainScript: splits a pasted scene into elements', () => {
  const els = WT.parsePlainScript('int. garage - day\n\nSally walks in,\nsoaking wet.\n\nSALLY\n(quietly)\nHi.\nAnyone home?\n\nCUT TO:\n');
  assert.deepStrictEqual(els, [
    { type: 'scene-heading', text: 'INT. GARAGE - DAY' },
    { type: 'action', text: 'Sally walks in, soaking wet.' },
    { type: 'character', text: 'SALLY' },
    { type: 'parenthetical', text: '(quietly)' },
    { type: 'dialogue', text: 'Hi.' },
    { type: 'dialogue', text: 'Anyone home?' },
    { type: 'transition', text: 'CUT TO:' }
  ]);
});
test('parsePlainScript: an all-caps shout in action is not a character cue', () => {
  const els = WT.parsePlainScript('BOOM!\n\nThe door flies open.');
  assert.deepStrictEqual(els.map((e) => e.type), ['action', 'action']);
});
test('parsePlainScript: character extensions stay cues', () => {
  const els = WT.parsePlainScript('MOM (V.O.)\nDinner!');
  assert.deepStrictEqual(els.map((e) => e.type), ['character', 'dialogue']);
});
test('buildRtf: 12pt Courier, types formatted', () => {
  const rtf = WT.buildRtf({
    title: 'MY FILM', author: 'Jane Doe', contact: 'jane@x.com',
    elements: [
      { type: 'scene-heading', text: 'INT. ROOM - DAY' },
      { type: 'action', text: 'A pause.' },
      { type: 'character', text: 'JANE' },
      { type: 'dialogue', text: 'Hello.' }
    ]
  });
  assert.ok(rtf.startsWith('{\\rtf1\\ansi\\ansicpg1252\\deff0'));
  assert.ok(rtf.includes('{\\fonttbl{\\f0\\fmodern Courier New;}}'));
  assert.ok(rtf.includes('\\fs24'));
  assert.ok(!rtf.includes('\\fs32'));
  assert.ok(!rtf.includes('\\fs20'));
  assert.ok(rtf.includes('\\li2880'));
  assert.ok(rtf.includes('INT. ROOM - DAY'));
  assert.ok(rtf.trim().endsWith('}'));
});
test('buildRtf: title page is all 12pt centered', () => {
  const rtf = WT.buildRtf({ title: 'T', author: 'A', contact: 'C', elements: [] });
  assert.ok(rtf.includes('\\pard\\qc\\sa240\\sb0\\fs24'));
});

test('buildFdx maps element types and escapes XML', () => {
  const fdx = WT.buildFdx({
    title: 'My <Film>', author: 'A & B',
    elements: [
      { type: 'scene-heading', text: 'INT. ROOM - DAY' },
      { type: 'character', text: 'JANE' },
      { type: 'dialogue', text: 'Hi & bye' },
      { type: 'parenthetical', text: '(softly)' },
      { type: 'transition', text: 'CUT TO:' },
      { type: 'action', text: 'A pause.' }
    ]
  });
  assert.ok(fdx.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="no" ?>'));
  assert.ok(fdx.includes('<TitlePage><Content>'));
  assert.ok(fdx.includes('<Paragraph Alignment="Center"><Text>MY &lt;FILM&gt;</Text></Paragraph>'));
  assert.ok(fdx.includes('<Paragraph Alignment="Center"><Text>A &amp; B</Text></Paragraph>'));
  assert.ok(fdx.includes('<Paragraph Type="Scene Heading">'));
  assert.ok(fdx.includes('<Paragraph Type="Character">'));
  assert.ok(fdx.includes('<Paragraph Type="Dialogue"><Text>Hi &amp; bye</Text>'));
  assert.ok(fdx.includes('<Paragraph Type="Parenthetical">'));
  assert.ok(fdx.includes('<Paragraph Type="Transition">'));
  assert.ok(fdx.includes('<Paragraph Type="Action">'));
  assert.ok(fdx.endsWith('</TitlePage></FinalDraft>'));
  assert.ok(fdx.indexOf('<Content>') < fdx.indexOf('<TitlePage>'));
});

test('extractElements drops import markers, snapshots, and title-page container', () => {
  const raw = [
    { className: 'title-page-container', text: 'MY FILM' },
    { className: 'action courius-import-marker', text: 'WRIBBON imported 1/2/2026' },
    { className: 'scene-heading', text: 'INT. ROOM - DAY' },
    { className: 'action', text: 'A pause.' },
    { className: 'action snapshot-marker', text: 'SNAPSHOT restored' }
  ];
  const out = WT.extractElements(raw);
  assert.deepStrictEqual(out, [
    { type: 'scene-heading', text: 'INT. ROOM - DAY' },
    { type: 'action', text: 'A pause.' }
  ]);
});
test('extractElements normalizes class to first known token', () => {
  const out = WT.extractElements([{ className: 'character extra-class', text: 'JANE' }]);
  assert.deepStrictEqual(out, [{ type: 'character', text: 'JANE' }]);
});

test('buildFdx wraps a dual-dialogue group in a DualDialogue paragraph', () => {
  const fdx = WT.buildFdx({ elements: [
    { type: 'action', text: 'They both talk.' },
    { type: 'character', text: 'BOB', dual: 1 },
    { type: 'dialogue', text: 'Mine.', dual: 1 },
    { type: 'character', text: 'SUE', dual: 1 },
    { type: 'parenthetical', text: '(firmly)', dual: 1 },
    { type: 'dialogue', text: 'Mine!', dual: 1 },
    { type: 'action', text: 'Silence.' }
  ] });
  assert.ok(fdx.includes('<Paragraph Type="Action"><Text>They both talk.</Text></Paragraph><Paragraph><DualDialogue><Paragraph Type="Character"><Text>BOB</Text></Paragraph>'));
  assert.ok(fdx.includes('<Paragraph Type="Dialogue"><Text>Mine!</Text></Paragraph></DualDialogue></Paragraph><Paragraph Type="Action"><Text>Silence.</Text>'));
  assert.strictEqual((fdx.match(/<DualDialogue>/g) || []).length, 1);
  assert.ok(!fdx.includes('<TitlePage>'));
});

test('extractElements keeps the dual group id', () => {
  const els = WT.extractElements([{ className: 'character', text: 'BOB', dual: 2 }, { className: 'action', text: 'x' }]);
  assert.deepStrictEqual(els, [{ type: 'character', text: 'BOB', dual: 2 }, { type: 'action', text: 'x' }]);
});

test('buildFdx writes TitlePage contact info when provided', () => {
  const fdx = WT.buildFdx({
    title: 'Sketch', author: 'Jacob', contact: 'jacob@dadskeleton.com\n555-0100',
    elements: [{ type: 'action', text: 'Fade in.' }]
  });
  assert.ok(fdx.includes('<Paragraph Alignment="Left"><Text>jacob@dadskeleton.com</Text></Paragraph>'));
  assert.ok(fdx.includes('<Paragraph Alignment="Left"><Text>555-0100</Text></Paragraph>'));
});

test('buildRtf writes dual dialogue as a two-column RTF table', () => {
  const rtf = WT.buildRtf({
    elements: [
      { type: 'character', text: 'BOB', dual: 1 },
      { type: 'dialogue', text: 'Left!', dual: 1 },
      { type: 'character', text: 'SUE', dual: 1 },
      { type: 'dialogue', text: 'Right!', dual: 1 }
    ]
  });
  assert.ok(rtf.includes('\\trowd\\trgaph180\\trleft0\\cellx4320\\cellx8640'));
  assert.ok(rtf.includes('BOB\\par'));
  assert.ok(rtf.includes('SUE\\par'));
  assert.ok(rtf.includes('\\cell\\row'));
});

test('buildFountain and parseFountain round-trip title page, dialogue, and dual dialogue', () => {
  const doc = {
    title: 'Trailer Dentist',
    author: 'Jacob',
    contact: 'jacob@dadskeleton.com',
    elements: [
      { type: 'scene-heading', text: 'INT. DENTIST OFFICE - DAY' },
      { type: 'action', text: 'Dr. Vance snaps on latex gloves.' },
      { type: 'character', text: 'DR. VANCE', dual: 1 },
      { type: 'dialogue', text: 'Open wide.', dual: 1 },
      { type: 'character', text: 'PATIENT', dual: 1 },
      { type: 'parenthetical', text: '(muffled)', dual: 1 },
      { type: 'dialogue', text: 'Wait!', dual: 1 },
      { type: 'transition', text: 'CUT TO:' }
    ]
  };
  const fountain = WT.buildFountain(doc);
  assert.ok(fountain.includes('Title: Trailer Dentist'));
  assert.ok(fountain.includes('PATIENT ^'));
  const parsed = WT.parseFountain(fountain);
  assert.strictEqual(parsed.title, 'Trailer Dentist');
  assert.strictEqual(parsed.author, 'Jacob');
  assert.strictEqual(parsed.contact, 'jacob@dadskeleton.com');
  assert.strictEqual(parsed.elements.length, 8);
  assert.strictEqual(parsed.elements[2].dual, parsed.elements[4].dual);
  assert.strictEqual(parsed.elements[6].dual, parsed.elements[4].dual);
});

test('analyzeScript computes cast counts, scenes, words, and runtime', () => {
  const stats = WT.analyzeScript([
    { type: 'scene-heading', text: 'INT. BAR - NIGHT' },
    { type: 'action', text: 'Two friends argue.' },
    { type: 'character', text: 'MIKE' },
    { type: 'dialogue', text: 'This is a normal bar.' },
    { type: 'character', text: 'MIKE (CONT\'D)' },
    { type: 'dialogue', text: 'Nothing weird here.' },
    { type: 'character', text: 'SUE' },
    { type: 'dialogue', text: 'You brought a horse.' }
  ]);
  assert.strictEqual(stats.scenes, 1);
  assert.strictEqual(stats.cast.length, 2);
  assert.strictEqual(stats.cast[0].name, 'MIKE');
  assert.strictEqual(stats.cast[0].lines, 2);
  assert.strictEqual(stats.cast[1].name, 'SUE');
  assert.ok(stats.estSeconds > 0);
});

test('buildCritiquePrompt includes rubric and Fountain script', () => {
  const prompt = WT.buildCritiquePrompt({
    title: 'Horse Boss',
    elements: [{ type: 'scene-heading', text: 'INT. OFFICE - DAY' }]
  });
  assert.ok(prompt.includes('The Game'));
  assert.ok(prompt.includes('INT. OFFICE - DAY'));
});

test('styled runs reach FDX, RTF and Fountain', () => {
  const doc = { elements: [{ type: 'action', text: 'He really means it.', runs: [{ text: 'He ' }, { text: 'really', b: true, i: true }, { text: ' means it.' }] }] };
  assert.ok(WT.buildFdx(doc).includes('<Text>He </Text><Text Style="Bold+Italic">really</Text><Text> means it.</Text>'));
  assert.ok(WT.buildRtf(doc).includes('He {\\b\\i really} means it.'));
  const f = WT.buildFountain(doc);
  assert.ok(f.includes('He ***really*** means it.'));
  assert.deepStrictEqual(WT.parseFountain(f).elements[0].runs.map((r) => [r.text, r.b, r.i]), [['He ', false, false], ['really', true, true], [' means it.', false, false]]);
});
test('literal asterisks and underscores survive Fountain', () => {
  const text = 'File_name is 5 * 3 * 2.';
  const back = WT.parseFountain(WT.buildFountain({ elements: [{ type: 'action', text }] }));
  assert.strictEqual(back.elements[0].text, text);
  assert.ok(!back.elements[0].runs);
});
test('Fountain keeps scene numbers, synopses, notes, shots and acts', () => {
  const els = [
    { type: 'act', text: 'ACT ONE' },
    { type: 'scene-heading', text: 'INT. BAR - DAY', num: '12A', syn: 'Bob loses the bet.' },
    { type: 'shot', text: 'CLOSE ON THE CHIP' },
    { type: 'action', text: 'Bob sits.', note: 'Funnier if standing?', noteColor: 'yellow' },
    { type: 'character', text: 'MR. O\u2019NEIL' }, { type: 'dialogue', text: 'No.' }
  ];
  const back = WT.parseFountain(WT.buildFountain({ elements: els })).elements;
  assert.deepStrictEqual(back, els);
});
test('buildFdx writes scene numbers, synopses, notes and revision ids', () => {
  const fdx = WT.buildFdx({ elements: [
    { type: 'scene-heading', text: 'INT. BAR - DAY', num: '4', syn: 'A & B', color: 'blue', length: '2/8', page: '1' },
    { type: 'action', text: 'The red door.', note: 'Why red?', noteColor: 'pink', rev: 1, revRanges: [[4, 7]] }
  ] });
  assert.ok(fdx.includes('<Paragraph Number="4" Type="Scene Heading"><SceneProperties Color="#6060A5A5FAFA" Length="2/8" Page="1" Title=""><Summary>'));
  assert.ok(fdx.includes('<Text>The </Text><Text RevisionID="1">red</Text><Text> door.</Text>'));
  assert.ok(fdx.includes('<ScriptNote Color="#FBFBCFCFE8E8"'));
  assert.ok(fdx.includes('<Revisions ActiveSet="1"'));
});
test('extractElements knows shots and acts and carries extras', () => {
  assert.deepStrictEqual(WT.extractElements([{ className: 'shot', text: 'CU', num: '' }, { className: 'act', text: 'ACT ONE' }, { className: 'scene-heading', text: 'INT. X', num: '3' }]),
    [{ type: 'shot', text: 'CU' }, { type: 'act', text: 'ACT ONE' }, { type: 'scene-heading', text: 'INT. X', num: '3' }]);
});

test('a forced page break survives Fountain and reaches FDX and RTF', () => {
  const doc = { elements: [
    { type: 'scene-heading', text: 'INT. A - DAY' }, { type: 'action', text: 'One.' },
    { type: 'scene-heading', text: 'INT. B - DAY', pageBreak: true }, { type: 'action', text: 'Two.' }
  ] };
  const back = WT.parseFountain(WT.buildFountain(doc));
  assert.deepEqual(back.elements.map((e) => !!e.pageBreak), [false, false, true, false]);
  assert.match(WT.buildFdx(doc), /StartsNewPage="Yes"/);
  assert.match(WT.buildRtf(doc), /\\pagebb /);
});
