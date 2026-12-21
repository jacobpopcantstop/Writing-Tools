/**
 * Courius - reading a screenplay out of a PDF
 *
 * A PDF only stores words at positions. A screenplay's layout is regular
 * enough to work backwards: how far a line sits from the left margin says
 * whether it is action, dialogue or a name.
 *
 * toDocument(pages) is plain JavaScript and takes
 *   [{ width, height, items: [{ text, x, y, w, size, b, i }] }]
 * in points, with y measured down from the top. read(bytes) gets those pages
 * from a file using PDF.js (vendor/pdfjs), which loads only when needed.
 */
(function (root) {
  'use strict';

  var HEADING = /^(?:INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\/E|INT|EXT|EST)[.\s]/i;
  var TRANSITION = /^(?:[A-Z0-9 .'-]+ (?:TO|OUT|IN):|FADE (?:IN|OUT|TO BLACK)[.:]?|CUT TO BLACK\.?|SMASH CUT[.:]?)$/;
  var ACT = /^(?:(?:END OF )?(?:TEASER|COLD OPEN(?:ING)?|TAG|ACT (?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|[IVX]+|\d+))|END OF (?:SHOW|EPISODE)|THE END)\.?$/;
  var SHOT = /^(?:ANGLE ON|CLOSE ON|CLOSE UP|CLOSEUP|C\.?U\.?|WIDE ON|WIDER|POV|INSERT|TRACKING|REVERSE ANGLE|AERIAL|BACK TO SCENE)\b/;
  var CONTD = /\s*\(\s*CONT(?:['\u2019]?D|INUED|\.)\s*\.?\s*\)/i;
  var SCENE_NUMBER = /^\d+[A-Z]{0,3}\.?$/;
  var CREDIT = /^(?:(?:written|screenplay|teleplay|story|created|script)(?: (?:and directed|&|and) ?\w*)? )?by:?$/i;

  function isCaps(text) { return /[A-Z\u00C0-\u00DE]/.test(text) && text === text.toUpperCase(); }

  // Words that share a baseline, left to right, with wide gaps splitting them
  // into chunks (scene numbers and side-by-side dialogue need that).
  function linesOf(page) {
    var items = (page.items || []).filter(function (it) { return it.text && it.text.trim(); })
      .sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var rows = [];
    items.forEach(function (it) {
      var row = rows[rows.length - 1];
      if (row && Math.abs(row.y - it.y) <= 2.5) row.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    });
    return rows.map(function (row) {
      row.items.sort(function (a, b) { return a.x - b.x; });
      var chunks = [];
      // Revision marks sit past the right margin, sometimes barely.
      var revised = false;
      while (row.items.length > 1 && /^\*+$/.test(row.items[row.items.length - 1].text.trim()) && row.items[row.items.length - 1].x > page.width - 88) {
        row.items.pop();
        revised = true;
      }
      var number = SCENE_NUMBER.test(row.items[0].text.trim()) ? row.items[0].text.trim() : '';
      row.items.forEach(function (it) {
        var chunk = chunks[chunks.length - 1];
        var unit = (it.size || 12) * 0.6;
        var gap = chunk ? it.x - chunk.end : 0;
        // Fake bold prints the same word twice, a hair apart.
        if (chunk && gap < -unit * 0.8 && it.x + it.w <= chunk.end + 2) return;
        var word = it.text.trim();
        var numbered = number && gap > unit * 1.2 &&
          ((chunks.length === 1 && chunk.runs.length === 1 && chunk.runs[0].text.trim() === number && (HEADING.test(word) || /^OMITTED/i.test(word))) ||
           (it === row.items[row.items.length - 1] && word === number));
        if (!chunk || numbered || gap > unit * 3.2) {
          chunk = { x: it.x, end: it.x, runs: [] };
          chunks.push(chunk);
          gap = 0;
        }
        var last = chunk.runs[chunk.runs.length - 1];
        var lead = last && gap > unit * 0.35 && !/\s$/.test(last.text) && !/^\s/.test(it.text) ? ' ' : '';
        if (last && !!last.b === !!it.b && !!last.i === !!it.i) last.text += lead + it.text;
        else { if (lead) last.text += ' '; chunk.runs.push({ text: it.text, b: !!it.b, i: !!it.i }); }
        chunk.end = Math.max(chunk.end, it.x + it.w);
      });
      chunks.forEach(function (c) {
        c.text = c.runs.map(function (r) { return r.text; }).join('').replace(/\s+/g, ' ').trim();
      });
      return { y: row.y, revised: revised, chunks: chunks.filter(function (c) { return c.text; }) };
    }).filter(function (row) { return row.chunks.length; });
  }

  function median(list) {
    var s = list.slice().sort(function (a, b) { return a - b; });
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  }

  // Page numbers, running headers and "CONTINUED" marks are not script text.
  function stripFurniture(pages) {
    var seen = {};
    var key = function (row) { return row.chunks.map(function (c) { return c.text; }).join(' ').replace(/\d+/g, '#'); };
    pages.forEach(function (p) {
      p.rows.forEach(function (row) { if (row.y < 62 || row.y > p.height - 62) seen[key(row)] = (seen[key(row)] || 0) + 1; });
    });
    pages.forEach(function (p) {
      p.rows = p.rows.filter(function (row, i) {
        var text = row.chunks.map(function (c) { return c.text; }).join(' ');
        var edge = row.y < 62 || row.y > p.height - 62;
        if (/^\(?CONTINUED\)?:?(?:\s*\(\d+\))?$/i.test(text) || /^\d*[A-Z]?\s*CONTINUED:?\s*(?:\(\d+\))?\s*\d*[A-Z]?$/.test(text)) return false;
        if (/^-?\s*\d+[A-Z]?\s*\.?\s*-?$/.test(text) && (edge || i === 0 || i === p.rows.length - 1)) return false;
        if (row.y < 62 && /(?:^|\s)\d+[A-Z]?\.$/.test(text)) return false;
        return !(edge && pages.length > 2 && seen[key(row)] > Math.max(1, pages.length * 0.4));
      });
      p.rows = p.rows.filter(function (row) { return !/^\*+$/.test(row.chunks[0].text) || row.chunks.length > 1; });
    });
  }

  function readTitlePage(page) {
    var doc = {};
    var mid = page.width / 2;
    var rows = page.rows.map(function (row) {
      var a = row.chunks[0].x;
      var z = row.chunks[row.chunks.length - 1].end;
      return { y: row.y, text: row.chunks.map(function (c) { return c.text; }).join(' '), center: Math.abs((a + z) / 2 - mid) < 50 };
    });
    var credit = -1;
    rows.forEach(function (r, i) { if (credit < 0 && CREDIT.test(r.text)) credit = i; });
    var centered = rows.filter(function (r) { return r.center && r.y < page.height * 0.72; });
    var before = credit > 0 ? rows.slice(0, credit) : centered.slice(0, 1);
    doc.title = before.map(function (r) { return r.text; }).join(' ').replace(/^["\u201C]|["\u201D]$/g, '');
    if (credit >= 0) {
      doc.credit = rows[credit].text;
      var names = [];
      for (var i = credit + 1; i < rows.length && rows[i].center && rows[i].y < page.height * 0.72 && rows[i].y - rows[credit].y < 90; i += 1) names.push(rows[i].text);
      doc.author = names.join(' ');
      doc.contact = rows.slice(credit + 1 + names.length).map(function (r) { return r.text; }).join('\n');
    } else doc.contact = rows.filter(function (r) { return r.y >= page.height * 0.72; }).map(function (r) { return r.text; }).join('\n');
    return doc;
  }

  function looksLikeTitlePage(page) {
    if (!page.rows.length || page.rows.length > 24) return false;
    var texts = page.rows.map(function (r) { return r.chunks[0].text; });
    if (texts.some(function (t) { return HEADING.test(t) || /^FADE IN/.test(t); })) return false;
    if (texts.some(function (t) { return CREDIT.test(t); })) return true;
    var mid = page.width / 2;
    var centered = page.rows.filter(function (r) { return Math.abs((r.chunks[0].x + r.chunks[r.chunks.length - 1].end) / 2 - mid) < 30; }).length;
    return centered >= page.rows.length / 2 && page.rows[0].y > page.height * 0.2;
  }

  function toDocument(input) {
    var pages = (input || []).map(function (p) { return { width: p.width, height: p.height, rows: linesOf(p) }; });
    var doc = { title: '', author: '', contact: '', elements: [] };
    if (!pages.some(function (p) { return p.rows.length; })) return doc;
    stripFurniture(pages);
    if (looksLikeTitlePage(pages[0])) Object.assign(doc, readTitlePage(pages.shift()));

    // The left margin is where scene headings start, after any scene number.
    var starts = [];
    var steps = [];
    pages.forEach(function (p) {
      p.rows.forEach(function (row, i) {
        var c = row.chunks[0];
        if (row.chunks.length > 1 && SCENE_NUMBER.test(c.text)) c = row.chunks[1];
        if (HEADING.test(c.text)) starts.push(c.x);
        if (i) steps.push(row.y - p.rows[i - 1].y);
      });
    });
    // Numbered headings can be indented past the action, so take the leftmost
    // edge that many lines share, near where the headings are.
    var heads = starts.length ? median(starts) : 108;
    var edges = {};
    var total = 0;
    pages.forEach(function (p) {
      p.rows.forEach(function (row) {
        var c = row.chunks.length > 1 && SCENE_NUMBER.test(row.chunks[0].text) ? row.chunks[1] : row.chunks[0];
        var x = Math.round(c.x / 3) * 3;
        edges[x] = (edges[x] || 0) + 1;
        total += 1;
      });
    });
    var left = Object.keys(edges).map(Number).filter(function (x) {
      return x > heads - 60 && x < heads - 6 && edges[x] >= Math.max(3, total * 0.12);
    }).sort(function (a, b) { return a - b; })[0] || heads;
    var single = steps.filter(function (s) { return s > 8 && s < 17; });
    var leading = single.length ? median(single) : 12;

    var out = [];
    var dualCount = 0;
    var dual = null;
    var moreFrom = '';

    function push(type, chunk, extra) {
      var el = Object.assign({ type: type, text: chunk.text, _line: chunk.text, _runs: chunk.runs.slice() }, extra || {});
      out.push(el);
      return el;
    }
    function join(el, chunk) {
      // A wrapped line ending in a hyphen or dash continues without a space.
      // So does a word too long for its line, such as a web address.
      var full = { dialogue: 34, parenthetical: 25 }[el.type] || 60;
      var tight = /[A-Za-z0-9][-\u2010]$/.test(el.text) || /\S[\u2014/]$/.test(el.text) || (el._line.length >= full && !/\s/.test(el._line));
      el._line = chunk.text;
      el.text += (tight ? '' : ' ') + chunk.text;
      el._runs = el._runs.concat(tight ? [] : [{ text: ' ' }], chunk.runs);
    }
    function speaking(el) { return el && (el.type === 'character' || el.type === 'parenthetical' || el.type === 'dialogue'); }

    function speech(chunk, offset, prev, close, extra) {
      if (/^\(MORE\)$/i.test(chunk.text)) { moreFrom = 'pending'; return true; }
      if (/^\(/.test(chunk.text) && speaking(prev) && offset > 1.05) { push('parenthetical', chunk, extra); return true; }
      if (prev && prev.type === 'parenthetical' && close && !/\)$/.test(prev.text)) { join(prev, chunk); return true; }
      if (prev && prev.type === 'dialogue' && close) { join(prev, chunk); return true; }
      if (speaking(prev)) { push('dialogue', chunk, extra); return true; }
      return false;
    }

    pages.forEach(function (p, pageIndex) {
      var lastY = null;
      p.rows.forEach(function (row) {
        var gap = lastY === null ? Infinity : row.y - lastY;
        lastY = row.y;
        var close = gap < leading * 1.45;
        var chunks = row.chunks;
        var num = '';

        // 12   INT. KITCHEN - DAY   12
        if (chunks.length > 1 && SCENE_NUMBER.test(chunks[0].text) && chunks[0].x < left - 10) {
          num = chunks[0].text.replace(/\.$/, '');
          chunks = chunks.slice(1);
          if (chunks.length > 1 && chunks[chunks.length - 1].text.replace(/\.$/, '') === num) chunks = chunks.slice(0, -1);
        }

        // Two names on one line start side-by-side dialogue.
        var offsetOf = function (c) { return (c.x - left) / 72; };
        var twoCues = chunks.length === 2 && !num && offsetOf(chunks[0]) > 0.3 && offsetOf(chunks[1]) > 2.9 &&
          chunks.every(function (c) { return isCaps(c.text.replace(/\([^)]*\)/g, '')) && c.text.length < 40; }) && !HEADING.test(chunks[0].text);
        if (twoCues) {
          dualCount += 1;
          dual = { id: dualCount, sides: [[], []] };
          chunks.forEach(function (c, side) { dual.sides[side].push(Object.assign({ type: 'character', text: c.text, _line: c.text, _runs: c.runs.slice() }, { dual: dualCount, side: side })); });
          out.push(dual);
          return;
        }
        if (dual && (close || gap === Infinity)) {
          chunks.forEach(function (c) {
            var side = offsetOf(c) >= 2.85 ? 1 : 0;
            var list = dual.sides[side];
            var prev = list[list.length - 1];
            if (/^\(/.test(c.text)) list.push({ type: 'parenthetical', text: c.text, _line: c.text, _runs: c.runs.slice(), dual: dual.id, side: side });
            else if (prev && (prev.type === 'dialogue' || (prev.type === 'parenthetical' && !/\)$/.test(prev.text)))) join(prev, c);
            else list.push({ type: 'dialogue', text: c.text, _line: c.text, _runs: c.runs.slice(), dual: dual.id, side: side });
          });
          return;
        }
        dual = null;

        var c = chunks[0];
        for (var k = 1; k < chunks.length; k += 1) {
          c = { x: c.x, end: chunks[k].end, text: c.text + ' ' + chunks[k].text, runs: c.runs.concat([{ text: ' ' }], chunks[k].runs) };
        }
        var text = c.text;
        var offset = offsetOf(c);
        var prev = out[out.length - 1];
        if (prev && prev.sides) prev = null;
        var newPage = gap === Infinity && pageIndex > 0;

        if (HEADING.test(text) && offset < 0.6 && (isCaps(text) || !close)) { push('scene-heading', c, num ? { num: num } : null); return; }
        if (/^OMITTED\.?$/i.test(text) && num) { push('scene-heading', c, { num: num, omit: true }); return; }
        if (prev && prev.type === 'scene-heading' && close && offset < 0.6 && isCaps(text)) { join(prev, c); return; }

        var name = text.replace(/\([^)]*\)/g, '').trim();
        var centerOff = Math.abs((c.x + c.end) / 2 - (left + 216));
        if (ACT.test(name) && offset > 0.8 && centerOff < 60) { push('act', c); return; }
        var cueLike = offset > 1.55 && offset < 3.4 && isCaps(name) && text.length < 48 && !/[.!?:]$/.test(name.replace(/\b(?:MR|MRS|MS|DR|JR|SR|ST|NO)\.$/, ''));
        if (cueLike && !(speaking(prev) && close && prev.type !== 'dialogue')) {
          // The same person after "(MORE)" is one speech split by the page.
          if (moreFrom === 'pending') {
            moreFrom = '';
            var who = '';
            for (var j = out.length - 1; j >= 0 && !who; j -= 1) if (out[j].type === 'character') who = out[j].text;
            if (who.replace(CONTD, '').trim() === text.replace(CONTD, '').trim()) { moreFrom = 'joined'; return; }
          }
          push('character', c);
          return;
        }
        if (moreFrom === 'joined') { moreFrom = ''; if (speech(c, offset, prev, true)) return; }
        if (TRANSITION.test(text) && (offset > 2.8 || /^FADE IN/.test(text))) { push(/^FADE IN/.test(text) && offset < 1 ? 'action' : 'transition', c); return; }
        if (offset > 0.55 && offset < 2.6 && speaking(prev) && (close || (newPage && prev.type !== 'dialogue')) && speech(c, offset, prev, close)) return;

        // Action. Lines join until a blank line, and across a page mid-sentence.
        if (prev && prev.type === 'action' && offset < 0.55) {
// The line above was full and the sentence was not over.
          var filled = prev._line.length + 1 + text.split(' ')[0].length > 58;
          var midSentence = (filled && !/[.!?:]["\u201D')\u2019]*$/.test(prev.text)) || (/^[a-z]/.test(text) && !/[.!?]$/.test(prev.text));
          if (close || (newPage && midSentence)) { join(prev, c); return; }
        }
        push(isCaps(text) && SHOT.test(text) && text.length < 60 ? 'shot' : offset > 3.4 && isCaps(text) ? 'transition' : 'action', c);
      });
    });

    out.forEach(function (el) {
      if (el.sides) el.sides[0].concat(el.sides[1]).forEach(function (x) { doc.elements.push(x); });
      else doc.elements.push(el);
    });
    var boldHeads = doc.elements.filter(function (el) { return el.type === 'scene-heading'; });
    var allBold = boldHeads.length > 0 && boldHeads.every(function (el) { return el._runs.every(function (r) { return r.b || !r.text.trim(); }); });
    doc.boldHeadings = allBold;
    doc.elements.forEach(function (el) {
      el.text = el.text.replace(/\s+/g, ' ').trim();
      if (el.type === 'character') el.text = el.text.replace(CONTD, '').trim();
      var styled = el._runs.some(function (r) { return r.text.trim() && ((r.b && !(allBold && el.type === 'scene-heading')) || r.i); });
      if (styled && el.type !== 'character') {
        var runs = [];
        el._runs.forEach(function (r) {
          var last = runs[runs.length - 1];
          var value = r.text.replace(/\s+/g, ' ');
          if (last && /\s$/.test(last.text)) value = value.replace(/^\s/, '');
          if (!value) return;
          if (last && (!!last.b === !!r.b && !!last.i === !!r.i || !value.trim())) last.text += value;
          else runs.push({ text: value, b: !!r.b, i: !!r.i });
        });
        el.runs = runs;
        el.text = runs.map(function (r) { return r.text; }).join('');
      }
      delete el._runs;
      delete el._line;
    });
    return doc;
  }

  // ----- Files -----

  var library = null;
  function loadLibrary() {
    if (!library) {
      var base = new URL('vendor/pdfjs/', document.baseURI).href;
      library = import(base + 'pdf.min.mjs').then(function (lib) {
        lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
        return lib;
      });
      library.catch(function () { library = null; });
    }
    return library;
  }

  async function read(bytes) {
    var lib = await loadLibrary();
    // Scripts in a PDF never run: text is all that is read here.
    var pdf = await lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
    var pages = [];
    try {
      for (var n = 1; n <= pdf.numPages; n += 1) {
        var page = await pdf.getPage(n);
        var view = page.getViewport({ scale: 1 });
        var content = await page.getTextContent();
        try { await page.getOperatorList(); } catch (_) {}
        var styles = {};
        var styleOf = function (id) {
          if (!styles[id]) {
            var name = '';
            try { name = String((page.commonObjs.has(id) && page.commonObjs.get(id).name) || ''); } catch (_) {}
            styles[id] = { b: /bold|black|heavy/i.test(name), i: /italic|oblique/i.test(name) };
          }
          return styles[id];
        };
        pages.push({
          width: view.width,
          height: view.height,
          items: content.items.filter(function (it) { return it.str && Math.abs(it.transform[1]) < 0.01; }).map(function (it) {
            var at = view.convertToViewportPoint(it.transform[4], it.transform[5]);
            var style = styleOf(it.fontName);
            return { text: it.str, x: at[0], y: at[1], w: it.width, size: Math.hypot(it.transform[2], it.transform[3]) || 12, b: style.b, i: style.i };
          })
        });
        page.cleanup();
      }
    } finally { pdf.destroy(); }
    return pages;
  }

  var api = { toDocument: toDocument, read: read };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WTPdfImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
