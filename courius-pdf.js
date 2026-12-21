(function (root) {
  'use strict';

  // Writes a screenplay PDF straight from a courius-layout.js result: no print
  // dialog, no browser headers, and the same page breaks as the screen.
  // Courier Prime is embedded, so the file looks the same everywhere and its
  // text can be searched and copied.
  //
  // build(layout, meta, options, fonts) -> { bytes: Uint8Array, missing: [chars] }
  // `fonts` maps regular/bold/italic/bolditalic to TrueType file bytes.

  var PT = 12;
  var CW = 7.2;   // one character, 10 per inch
  var LEFT = 108; // 1.5in
  var TOP = 72;   // 1in

  function parseFont(bytes) {
    var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var tables = {};
    var count = dv.getUint16(4);
    for (var i = 0; i < count; i += 1) {
      var at = 12 + i * 16;
      var tag = String.fromCharCode(u8[at], u8[at + 1], u8[at + 2], u8[at + 3]);
      tables[tag] = { offset: dv.getUint32(at + 8), length: dv.getUint32(at + 12) };
    }
    var head = tables.head.offset;
    var hhea = tables.hhea.offset;
    var upm = dv.getUint16(head + 18);
    var cmap = {};
    var base = tables.cmap.offset;
    var subs = dv.getUint16(base + 2);
    for (i = 0; i < subs; i += 1) {
      var sub = base + dv.getUint32(base + 4 + i * 8 + 4);
      if (dv.getUint16(sub) !== 4) continue;
      var segX2 = dv.getUint16(sub + 6);
      for (var s = 0; s < segX2; s += 2) {
        var end = dv.getUint16(sub + 14 + s);
        var start = dv.getUint16(sub + 16 + segX2 + s);
        var delta = dv.getInt16(sub + 16 + segX2 * 2 + s);
        var roAt = sub + 16 + segX2 * 3 + s;
        var ro = dv.getUint16(roAt);
        for (var c = start; c <= end && c !== 0xffff; c += 1) {
          var gid = ro ? dv.getUint16(roAt + ro + (c - start) * 2) : c;
          if (ro && !gid) continue;
          gid = (gid + delta) & 0xffff;
          if (gid) cmap[c] = gid;
        }
      }
    }
    var k = 1000 / upm;
    var post = tables.post ? dv.getInt32(tables.post.offset + 4) / 65536 : 0;
    return {
      bytes: u8,
      cmap: cmap,
      ascent: Math.round(dv.getInt16(hhea + 4) * k),
      descent: Math.round(dv.getInt16(hhea + 6) * k),
      width: Math.round(dv.getUint16(tables.hmtx.offset + 4 * (cmap[65] || 0)) * k),
      italicAngle: post,
      bbox: [36, 38, 40, 42].map(function (o) { return Math.round(dv.getInt16(head + o) * k); })
    };
  }

  function hex4(n) { return ('000' + n.toString(16)).slice(-4); }
  function num(n) { return String(Math.round(n * 100) / 100); }
  function utf16(text) {
    var out = 'FEFF';
    for (var i = 0; i < text.length; i += 1) out += hex4(text.charCodeAt(i)).toUpperCase();
    return '<' + out + '>';
  }

  // Courier Prime has no glyph for a few characters people really type.
  var FALLBACK = { '\u00a0': ' ', '\u2010': '-', '\u2011': '-', '\u2012': '\u2013', '\u2015': '\u2014', '\u202f': ' ', '\u2009': ' ', '\t': ' ', '\u2212': '-' };

  function Writer() { this.parts = []; this.size = 0; this.offsets = []; }
  Writer.prototype.raw = function (data) {
    var bytes = data;
    if (typeof data === 'string') {
      bytes = new Uint8Array(data.length);
      for (var i = 0; i < data.length; i += 1) bytes[i] = data.charCodeAt(i) & 255;
    }
    this.parts.push(bytes);
    this.size += bytes.length;
  };
  Writer.prototype.obj = function (id, body) {
    this.offsets[id] = this.size;
    this.raw(id + ' 0 obj\n' + body + '\nendobj\n');
  };
  Writer.prototype.stream = function (id, dict, data) {
    this.offsets[id] = this.size;
    this.raw(id + ' 0 obj\n<<' + dict + '/Length ' + data.length + '>>\nstream\n');
    this.raw(data);
    this.raw('\nendstream\nendobj\n');
  };

  function rgb(hex) {
    var h = String(hex || '#000000').replace('#', '');
    return [0, 2, 4].map(function (i) { return num(parseInt(h.substr(i, 2), 16) / 255); }).join(' ');
  }

  function build(layout, meta, options, fontFiles) {
    var o = options || {};
    var m = meta || {};
    var W = Math.round(layout.paper.width * 72 * 100) / 100;
    var H = Math.round(layout.paper.height * 72 * 100) / 100;
    var faces = {};
    ['regular', 'bold', 'italic', 'bolditalic'].forEach(function (name) {
      if (fontFiles[name]) faces[name] = { font: parseFont(fontFiles[name]), used: {} };
    });
    var missing = {};

    function face(b, i) {
      return (b && i && faces.bolditalic) ? 'bolditalic' : (b && faces.bold) ? 'bold' : (i && faces.italic) ? 'italic' : 'regular';
    }
    function encode(name, text) {
      var f = faces[name];
      var out = '';
      for (var i = 0; i < text.length; i += 1) {
        var ch = text.charAt(i);
        var code = text.charCodeAt(i);
        var gid = f.font.cmap[code];
        if (!gid && FALLBACK[ch]) { code = FALLBACK[ch].charCodeAt(0); gid = f.font.cmap[code]; }
        if (!gid) {
          // Count an emoji once, not once per surrogate half.
          if (code < 0xdc00 || code > 0xdfff) missing[code >= 0xd800 && code < 0xdc00 ? text.substr(i, 2) : ch] = true;
          gid = f.font.cmap[63];
          code = 63;
        }
        f.used[gid] = code;
        out += hex4(gid);
      }
      return '<' + out + '>';
    }

    // One drawing surface per page. y counts lines from the top margin.
    function Surface() { this.ops = []; }
    function baseline(line) { return H - TOP - line * PT - 9; }
    Surface.prototype.text = function (x, yPt, text, st) {
      var s = st || {};
      if (!text) return;
      var name = face(s.b, s.i);
      var size = s.size || PT;
      this.ops.push('BT ' + rgb(s.color) + ' rg /' + FONT_KEYS[name] + ' ' + num(size) + ' Tf ' + num(x) + ' ' + num(yPt) + ' Td ' + encode(name, text) + ' Tj ET');
      if (s.u) this.ops.push(rgb(s.color) + ' rg ' + num(x) + ' ' + num(yPt - 2) + ' ' + num(text.replace(/\s+$/, '').length * size * 0.6) + ' 0.7 re f');
    };

    var FONT_KEYS = { regular: 'F1', bold: 'F2', italic: 'F3', bolditalic: 'F4' };
    var pages = [];
    var outline = [];

    // --- Title page
    if (o.titlePage !== false && (m.title || m.author || m.contact)) {
      var t = new Surface();
      var center = function (text, line, st) {
        t.text((W - text.length * CW) / 2, baseline(line), text, st);
      };
      var row = 18;
      wrapText(String(m.title || 'Untitled').toUpperCase(), 45).forEach(function (l) { center(l, row, { u: true, b: !!o.boldTitle }); row += 1; });
      row += 2;
      if (m.author) {
        center(m.credit || 'Written by', row); row += 2;
        String(m.author).split(/\n/).forEach(function (a) { wrapText(a, 45).forEach(function (l) { center(l, row); row += 1; }); });
      }
      var contact = String(m.contact || '').split(/\r?\n/).filter(Boolean);
      contact.forEach(function (l, i) { t.text(LEFT, baseline(layout.linesPerPage - contact.length + i), l); });
      if (m.draft) {
        var draft = String(m.draft).split(/\r?\n/).filter(Boolean);
        draft.forEach(function (l, i) { t.text(W - 72 - l.length * CW, baseline(layout.linesPerPage - draft.length + i), l); });
      }
      if (o.watermark) watermark(t, o.watermark);
      pages.push(t);
    }
    var bodyStart = pages.length;

    function wrapText(text, width) {
      return root.WTLayoutRef.wrap(text, width).map(function (r) { return text.slice(r[0], r[1]); });
    }

    function watermark(s, text) {
      var size = Math.min(72, 560 / (text.length * 0.6));
      var half = text.length * size * 0.3;
      var a = 0.8192;
      var b = 0.5736;
      s.ops.unshift('q 0.9 0.9 0.9 rg BT /' + FONT_KEYS[faces.bold ? 'bold' : 'regular'] + ' ' + num(size) + ' Tf ' + a + ' ' + b + ' ' + -b + ' ' + a + ' ' +
        num(W / 2 - a * half + b * size * 0.3) + ' ' + num(H / 2 - b * half - a * size * 0.3) + ' Tm ' + encode(faces.bold ? 'bold' : 'regular', text) + ' Tj ET Q');
    }

    var sceneByEl = {};
    layout.scenes.forEach(function (s) { sceneByEl[s.el] = s; });
    var highlight = String(o.highlight || '');
    var speakingFor = null;
    if (highlight) {
      var who = '';
      speakingFor = layout.elements.map(function (el) {
        if (el.type === 'character') who = root.WTLayoutRef.cueName(el.text);
        else if (el.type !== 'dialogue' && el.type !== 'parenthetical') who = '';
        return who === highlight;
      });
    }
    var only = o.onlyPages ? {} : null;
    if (only) o.onlyPages.forEach(function (p) { only[p] = true; });

    // Draws a laid-out line, splitting it where the style changes.
    function drawLine(s, cell, y) {
      var el = layout.elements[cell.el];
      var x = LEFT + cell.x * CW;
      if (cell.align === 'right') x = W - 72 - cell.text.length * CW;
      if (cell.align === 'center') x = LEFT + (cell.w * CW - cell.text.length * CW) / 2;
      if (speakingFor && speakingFor[cell.el] && cell.text) {
        s.ops.push(rgb(o.highlightColor || '#FFF3A3') + ' rg ' + num(x - 2) + ' ' + num(y - 3) + ' ' + num(cell.text.length * CW + 4) + ' ' + PT + ' re f');
      }
      var headBold = el.type === 'scene-heading' && o.boldHeadings;
      var under = el.type === 'act';
      var color = o.revisionColor && el.rev ? o.revisionColor(el) : '';
      var runs = el.runs && el.runs.length ? el.runs : [{ text: String(el.text || '') }];
      var pos = 0;
      runs.concat([{ text: '\u0000'.repeat(40) }]).forEach(function (r) {
        var from = Math.max(cell.start, pos);
        var to = Math.min(cell.end, pos + r.text.length);
        pos += r.text.length;
        if (to <= from) return;
        s.text(x + (from - cell.start) * CW, y, cell.text.slice(from - cell.start, to - cell.start),
          { b: r.b || headBold, i: r.i, u: r.u || under, color: color });
      });
    }

    layout.pages.forEach(function (p) {
      if (only && !only[p.index]) return;
      var s = new Surface();
      if (o.pageNumbers !== false && !(p.index === 0 && !o.firstPageNumber)) {
        var label = p.label + '.';
        s.text(W - 72 - label.length * CW, H - 45, label);
      }
      if (o.header && p.index) s.text(LEFT, H - 45, String(o.header).slice(0, 52));
      p.items.forEach(function (it) {
        if (it.more) { s.text(LEFT + 20 * CW, baseline(it.y), '(MORE)'); return; }
        if (it.contd) { s.text(LEFT + 20 * CW, baseline(it.y), it.text); return; }
        var block = layout.blocks[it.block];
        for (var li = it.from; li < it.to; li += 1) {
          var line = block.lines[li];
          var y = baseline(it.y + li - it.from);
          (line.cells ? line.cells : [line]).forEach(function (cell) {
            if (!cell) return;
            drawLine(s, cell, y);
            var el = layout.elements[cell.el];
            if (o.revisionMarks && el.rev && lineChanged(el, cell)) s.text(W - 72 + CW * 1.5, y, '*');
          });
          if (li === 0 && block.kind === 'scene-heading') {
            var sc = sceneByEl[block.first];
            if (sc) {
              outline.push({ title: (o.sceneNumbers ? sc.number + '  ' : '') + root.WTLayoutRef.upper(sc.heading), page: pages.length, y: y + 14 });
              if (o.sceneNumbers) {
                s.text(LEFT - CW * 2 - sc.number.length * CW, y, sc.number, { b: o.boldHeadings });
                s.text(W - 72 - sc.number.length * CW, y, sc.number, { b: o.boldHeadings });
              }
            }
          }
        }
      });
      if (o.watermark) watermark(s, o.watermark);
      pages.push(s);
    });

    function lineChanged(el, cell) {
      if (!el.revRanges) return true;
      return el.revRanges.some(function (r) { return r[0] < Math.max(cell.end, cell.start + 1) && r[1] > cell.start; });
    }

    // --- Assemble the file
    var w = new Writer();
    var next = 1;
    var id = function () { var n = next; next += 1; return n; };
    var catalog = id();
    var tree = id();
    var info = id();
    var usedFaces = Object.keys(faces).filter(function (n) { return Object.keys(faces[n].used).length; });
    if (usedFaces.indexOf('regular') === -1) usedFaces.unshift('regular');
    var fontIds = {};
    usedFaces.forEach(function (n) { fontIds[n] = { type0: id(), cid: id(), desc: id(), file: id(), uni: id() }; });
    var pageIds = pages.map(function () { return { page: id(), content: id() }; });
    var outRoot = outline.length ? id() : 0;
    var outIds = outline.map(function () { return id(); });

    w.raw('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n');
    w.obj(catalog, '<</Type/Catalog/Pages ' + tree + ' 0 R' + (outRoot ? '/Outlines ' + outRoot + ' 0 R' : '') + '/Lang(en-US)/ViewerPreferences<</DisplayDocTitle true>>>>');
    w.obj(tree, '<</Type/Pages/Count ' + pages.length + '/Kids[' + pageIds.map(function (p) { return p.page + ' 0 R'; }).join(' ') + ']>>');
    w.obj(info, '<</Title ' + utf16(m.title || 'Untitled') + (m.author ? '/Author ' + utf16(m.author.replace(/\n/g, ', ')) : '') + '/Creator(Courius)/Producer(Courius)>>');
    usedFaces.forEach(function (n) {
      var f = faces[n].font;
      var ids = fontIds[n];
      var psName = 'CourierPrime' + ({ regular: '', bold: '-Bold', italic: '-Italic', bolditalic: '-BoldItalic' })[n];
      w.obj(ids.type0, '<</Type/Font/Subtype/Type0/BaseFont/' + psName + '/Encoding/Identity-H/DescendantFonts[' + ids.cid + ' 0 R]/ToUnicode ' + ids.uni + ' 0 R>>');
      w.obj(ids.cid, '<</Type/Font/Subtype/CIDFontType2/BaseFont/' + psName + '/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ' + ids.desc + ' 0 R/DW ' + f.width + '/CIDToGIDMap/Identity>>');
      w.obj(ids.desc, '<</Type/FontDescriptor/FontName/' + psName + '/Flags ' + (33 + (/italic/.test(n) ? 64 : 0)) + '/FontBBox[' + f.bbox.join(' ') + ']/ItalicAngle ' + num(f.italicAngle) + '/Ascent ' + f.ascent + '/Descent ' + f.descent + '/CapHeight 580/StemV ' + (/bold/.test(n) ? 120 : 80) + '/FontFile2 ' + ids.file + ' 0 R>>');
      w.stream(ids.file, '/Length1 ' + f.bytes.length, f.bytes);
      var gids = Object.keys(faces[n].used);
      var cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo <</Registry(Adobe)/Ordering(UCS)/Supplement 0>> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000><ffff>\nendcodespacerange\n';
      for (var g = 0; g < gids.length; g += 100) {
        var part = gids.slice(g, g + 100);
        cmap += part.length + ' beginbfchar\n' + part.map(function (gid) { return '<' + hex4(Number(gid)) + '><' + hex4(faces[n].used[gid]) + '>'; }).join('\n') + '\nendbfchar\n';
      }
      w.stream(ids.uni, '', cmap + 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend');
    });
    var res = '/Resources<</Font<<' + usedFaces.map(function (n) { return '/' + FONT_KEYS[n] + ' ' + fontIds[n].type0 + ' 0 R'; }).join('') + '>>>>';
    pages.forEach(function (p, i) {
      w.obj(pageIds[i].page, '<</Type/Page/Parent ' + tree + ' 0 R/MediaBox[0 0 ' + num(W) + ' ' + num(H) + ']' + res + '/Contents ' + pageIds[i].content + ' 0 R>>');
      w.stream(pageIds[i].content, '', p.ops.join('\n'));
    });
    if (outRoot) {
      w.obj(outRoot, '<</Type/Outlines/First ' + outIds[0] + ' 0 R/Last ' + outIds[outIds.length - 1] + ' 0 R/Count ' + outIds.length + '>>');
      outline.forEach(function (it, i) {
        w.obj(outIds[i], '<</Title ' + utf16(it.title) + '/Parent ' + outRoot + ' 0 R' +
          (i ? '/Prev ' + outIds[i - 1] + ' 0 R' : '') + (i < outline.length - 1 ? '/Next ' + outIds[i + 1] + ' 0 R' : '') +
          '/Dest[' + pageIds[it.page].page + ' 0 R/XYZ 0 ' + num(it.y) + ' null]>>');
      });
    }
    var xref = w.size;
    var table = 'xref\n0 ' + next + '\n0000000000 65535 f \n';
    for (var n = 1; n < next; n += 1) table += ('000000000' + w.offsets[n]).slice(-10) + ' 00000 n \n';
    w.raw(table + 'trailer\n<</Size ' + next + '/Root ' + catalog + ' 0 R/Info ' + info + ' 0 R>>\nstartxref\n' + xref + '\n%%EOF\n');

    var bytes = new Uint8Array(w.size);
    var at = 0;
    w.parts.forEach(function (p) { bytes.set(p, at); at += p.length; });
    return { bytes: bytes, pages: pages.length, titlePages: bodyStart, missing: Object.keys(missing) };
  }

  var api = { build: build, parseFont: parseFont };
  if (typeof module !== 'undefined' && module.exports) {
    root = { WTLayoutRef: require('./courius-layout.js') };
    module.exports = api;
  } else {
    root.WTLayoutRef = root.WTLayout;
    root.WTPdf = api;
  }
})(typeof window !== 'undefined' ? window : {});
