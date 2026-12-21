(function (root) {
  'use strict';

  // Letter paper with standard screenplay margins: 1.5in left, 1in elsewhere.
  // Indents are in twips (1440/inch) from the 1.5in left margin and match
  // courius-layout.js (character 2in, parenthetical 1.5in/2.5in wide,
  // dialogue 1in/3.5in wide on a 6in text column).
  var RTF_PAGE = '\\paperw12240\\paperh15840\\margl2160\\margr1440\\margt1440\\margb1440';
  var UPPERCASE_TYPES = ['scene-heading', 'character', 'transition', 'shot', 'act'];

  // Spacing mirrors the page: a blank line after action, dialogue, headings
  // and transitions; none between a character cue, its parenthetical and
  // its dialogue.
  function rtfPrefix(type) {
    switch (type) {
      case 'scene-heading': return '\\pard\\sa240\\sb240\\li0\\ri0\\ql\\keepn ';
      case 'shot':          return '\\pard\\sa240\\sb0\\li0\\ri0\\ql\\keepn ';
      case 'act':           return '\\pard\\sa240\\sb240\\li0\\ri0\\qc\\keepn ';
      case 'character':     return '\\pard\\sa0\\sb0\\li2880\\ri0\\ql\\keepn ';
      case 'parenthetical': return '\\pard\\sa0\\sb0\\li2160\\ri2880\\ql\\keepn ';
      case 'dialogue':      return '\\pard\\sa240\\sb0\\li1440\\ri2160\\ql ';
      case 'transition':    return '\\pard\\sa240\\sb0\\li0\\ri0\\qr ';
      case 'action':
      default:              return '\\pard\\sa240\\sb0\\li0\\ri0\\ql ';
    }
  }

  // --- Styled runs -----------------------------------------------------------
  // An element may carry `runs`: [{ text, b, i, u }]. Elements without them
  // are one plain run, so every exporter can treat all elements the same way.
  function runsOf(el, upper) {
    var type = (el && el.type) || 'action';
    var runs = el && Array.isArray(el.runs) && el.runs.length ? el.runs : [{ text: String((el && el.text) || '') }];
    runs = runs.map(function (r) {
      return { text: String(r.text || ''), b: !!r.b, i: !!r.i, u: !!r.u };
    }).filter(function (r) { return r.text; });
    if (runs.length) {
      runs[0].text = runs[0].text.replace(/^\s+/, '');
      runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '');
    }
    if (upper !== false && UPPERCASE_TYPES.indexOf(type) !== -1) {
      runs.forEach(function (r) { r.text = r.text.toUpperCase(); });
    }
    return runs.filter(function (r) { return r.text; });
  }

  function rtfRuns(el) {
    return runsOf(el).map(function (r) {
      var on = (r.b ? '\\b' : '') + (r.i ? '\\i' : '') + (r.u ? '\\ul' : '');
      return on ? '{' + on + ' ' + escapeRtf(r.text) + '}' : escapeRtf(r.text);
    }).join('');
  }

  function rtfSuffix() {
    return '\\par';
  }

  // RTF is 7-bit: anything outside ASCII must be written as \uN? (signed
  // 16-bit UTF-16 code units, so astral characters become surrogate pairs)
  // or Word renders curly quotes and em dashes as mojibake.
  function escapeRtf(text) {
    var escaped = String(text || '')
      .replace(/\\/g, '\\\\')
      .replace(/\{/g, '\\{')
      .replace(/\}/g, '\\}')
      .replace(/\r\n|\r|\n/g, '\\line ');
    var out = '';
    for (var i = 0; i < escaped.length; i += 1) {
      var code = escaped.charCodeAt(i);
      if (code < 128) {
        out += escaped.charAt(i);
      } else {
        out += '\\u' + (code > 32767 ? code - 65536 : code) + '?';
      }
    }
    return out;
  }

  function buildDualRtfRow(group) {
    var left = [];
    var right = [];
    var charsSeen = 0;
    group.forEach(function (el) {
      var type = (el && el.type) || 'dialogue';
      var text = String((el && el.text) || '').trim();
      if (!text) return;
      if (type === 'character') charsSeen += 1;
      var line = (type === 'character' ? '\\pard\\intbl\\qc\\sa0\\sb0 ' :
        type === 'parenthetical' ? '\\pard\\intbl\\ql\\li360\\sa0\\sb0 ' :
        '\\pard\\intbl\\ql\\sa120\\sb0 ') + rtfRuns(el) + '\\par';
      if (charsSeen >= 2) right.push(line);
      else left.push(line);
    });
    if (!left.length || !right.length) {
      return group.map(function (el) {
        var type = (el && el.type) || 'action';
        var text = String((el && el.text) || '').trim();
        if (!text) return '';
        return rtfPrefix(type) + rtfRuns(el) + rtfSuffix(type);
      }).join('');
    }
    return '\\trowd\\trgaph180\\trleft0\\cellx4320\\cellx8640' +
      left.join('') + '\\cell' +
      right.join('') + '\\cell\\row\\pard\\sa120\\par';
  }

  function buildRtf(doc) {
    var d = doc || {};
    var sections = [];
    if (d.title || d.author || d.contact) {
      // Title roughly a third of the way down, contact block near the bottom.
      for (var i = 0; i < 18; i += 1) sections.push('\\pard\\par');
      if (d.title) sections.push('\\pard\\qc\\sa240\\sb0\\fs24\\ul ' + escapeRtf(String(d.title).toUpperCase()) + '\\ul0\\par');
      if (d.author) {
        sections.push('\\pard\\qc\\sa240\\sb0\\fs24 by\\par');
        sections.push('\\pard\\qc\\sa240\\sb0\\fs24 ' + escapeRtf(d.author) + '\\par');
      }
      if (d.contact) {
        for (var j = 0; j < 16; j += 1) sections.push('\\pard\\par');
        sections.push('\\pard\\ql\\sa0\\sb0\\fs24 ' + escapeRtf(d.contact) + '\\par');
      }
      sections.push('\\page');
    }
    var els = d.elements || [];
    for (var k = 0; k < els.length; k += 1) {
      var el = els[k];
      if (el && el.dual) {
        var group = [];
        var dualId = el.dual;
        while (k < els.length && els[k] && els[k].dual === dualId) {
          group.push(els[k]);
          k += 1;
        }
        k -= 1;
        var row = buildDualRtfRow(group);
        if (row) sections.push(row);
        continue;
      }
      var type = (el && el.type) || 'action';
      var text = String((el && el.text) || '').trim();
      if (!text) continue;
      sections.push(rtfPrefix(type) + (el.pageBreak ? '\\pagebb ' : '') + (el.num ? '\\fi-720\\tx0 ' + escapeRtf(el.num) + '\\tab ' : '') + rtfRuns(el) + rtfSuffix(type));
    }
    return '{\\rtf1\\ansi\\ansicpg1252\\deff0' +
      '{\\fonttbl{\\f0\\fmodern Courier New;}}' +
      RTF_PAGE +
      '\\viewkind4\\uc1\\pard\\f0\\fs24 ' +
      sections.join('') +
      '}';
  }

  function escapeXml(unsafe) {
    return String(unsafe || '').replace(/[<>&'"]/g, function (c) {
      switch (c) {
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '&': return '&amp;';
        case '\'': return '&apos;';
        case '"': return '&quot;';
      }
    });
  }

  function fdxType(type) {
    switch (type) {
      case 'scene-heading': return 'Scene Heading';
      case 'character':     return 'Character';
      case 'dialogue':      return 'Dialogue';
      case 'parenthetical': return 'Parenthetical';
      case 'transition':    return 'Transition';
      case 'shot':          return 'Shot';
      case 'act':           return 'New Act';
      default:              return 'Action';
    }
  }

  function typeFromFdx(name) {
    switch (String(name || '').trim()) {
      case 'Scene Heading': return 'scene-heading';
      case 'Character':     return 'character';
      case 'Dialogue':      return 'dialogue';
      case 'Parenthetical': return 'parenthetical';
      case 'Transition':    return 'transition';
      case 'Shot':          return 'shot';
      case 'New Act':
      case 'End of Act':    return 'act';
      default:              return 'action';
    }
  }

  // Card colors, written the way Final Draft writes them (16 bits a channel).
  var CARD_COLORS = {
    red: '#F87171', orange: '#FB923C', yellow: '#FACC15', green: '#4ADE80',
    teal: '#2DD4BF', blue: '#60A5FA', purple: '#A78BFA', pink: '#F472B6'
  };
  var NOTE_HEX = { yellow: '#FDE68A', pink: '#FBCFE8', blue: '#BFDBFE', green: '#BBF7D0' };
  function wideHex(hex) {
    return '#' + String(hex).slice(1).match(/../g).map(function (p) { return p + p; }).join('').toUpperCase();
  }
  function nearestColor(hex, table) {
    var raw = String(hex || '').replace('#', '');
    if (raw.length !== 6 && raw.length !== 12) return '';
    var step = raw.length / 3;
    var rgb = [0, 1, 2].map(function (i) { return parseInt(raw.substr(i * step, 2), 16); });
    if (rgb.every(function (v) { return v > 245; }) || rgb.every(function (v) { return v < 10; })) return '';
    var best = '';
    var score = Infinity;
    Object.keys(table).forEach(function (name) {
      var t = table[name];
      var d = [1, 3, 5].reduce(function (sum, at, i) {
        return sum + Math.pow(parseInt(t.substr(at, 2), 16) - rgb[i], 2);
      }, 0);
      if (d < score) { score = d; best = name; }
    });
    return best;
  }

  // Standard production order of revision colors.
  var REVISION_COLORS = [
    { name: 'White', hex: '#FFFFFF' }, { name: 'Blue', hex: '#3B82F6' }, { name: 'Pink', hex: '#EC4899' },
    { name: 'Yellow', hex: '#CA8A04' }, { name: 'Green', hex: '#16A34A' }, { name: 'Goldenrod', hex: '#B45309' },
    { name: 'Buff', hex: '#A8845C' }, { name: 'Salmon', hex: '#F47C6B' }, { name: 'Cherry', hex: '#BE123C' }
  ];

  // Splits runs at revision-range edges so only changed words carry the id.
  function markRuns(runs, ranges) {
    if (!ranges || !ranges.length) return runs;
    var out = [];
    var at = 0;
    runs.forEach(function (r) {
      var pos = 0;
      while (pos < r.text.length) {
        var abs = at + pos;
        var inside = ranges.filter(function (g) { return abs >= g[0] && abs < g[1]; })[0];
        var stop = r.text.length;
        if (inside) stop = Math.min(stop, inside[1] - at);
        else ranges.forEach(function (g) { if (g[0] > abs) stop = Math.min(stop, g[0] - at); });
        out.push({ text: r.text.slice(pos, stop), b: r.b, i: r.i, u: r.u, rev: !!inside });
        pos = stop;
      }
      at += r.text.length;
    });
    return out;
  }

  function fdxParagraph(el) {
    var type = (el && el.type) || 'action';
    var name = fdxType(type);
    if (type === 'act' && /^\s*END\b/i.test(el.text || '')) name = 'End of Act';
    var attrs = (el && el.num ? ' Number="' + escapeXml(el.num) + '"' : '') + (el && el.pageBreak ? ' StartsNewPage="Yes"' : '');
    var inner = '';
    if (type === 'scene-heading' && (el.syn || el.color || el.length)) {
      inner += '<SceneProperties' +
        (CARD_COLORS[el.color] ? ' Color="' + wideHex(CARD_COLORS[el.color]) + '"' : '') +
        (el.length ? ' Length="' + escapeXml(el.length) + '"' : '') +
        (el.page ? ' Page="' + escapeXml(el.page) + '"' : '') + ' Title="">' +
        (el.syn ? '<Summary><Paragraph Alignment="Left"><Text>' + escapeXml(el.syn) + '</Text></Paragraph></Summary>' : '') +
        '</SceneProperties>';
    }
    if (el && el.note) {
      inner += '<ScriptNote Color="' + wideHex(NOTE_HEX[el.noteColor] || NOTE_HEX.yellow) + '" Name="" Type="General">' +
        String(el.note).split(/\r?\n/).map(function (line) {
          return '<Paragraph Alignment="Left"><Text>' + escapeXml(line) + '</Text></Paragraph>';
        }).join('') + '</ScriptNote>';
    }
    var runs = runsOf(el, false);
    if (el && el.rev && el.revRanges) runs = markRuns(runs, el.revRanges);
    if (!runs.length) runs = [{ text: '' }];
    inner += runs.map(function (r) {
      var style = [r.b ? 'Bold' : '', r.i ? 'Italic' : '', r.u ? 'Underline' : ''].filter(Boolean).join('+');
      return '<Text' + (r.rev ? ' RevisionID="' + Number(el.rev) + '"' : '') + (style ? ' Style="' + style + '"' : '') + '>' +
        escapeXml(r.text) + '</Text>';
    }).join('');
    return '<Paragraph' + attrs + ' Type="' + name + '">' + inner + '</Paragraph>';
  }

  function titleParagraph(text, alignment) {
    return '<Paragraph Alignment="' + alignment + '"><Text>' + escapeXml(text || '') + '</Text></Paragraph>';
  }

  // Final Draft keeps the title page as aligned, untyped paragraphs inside
  // <TitlePage><Content>. Blank paragraphs push the title down the page and
  // the contact block toward the bottom.
  function buildTitlePage(d) {
    var parts = [];
    var blanks = function (n) { for (var i = 0; i < n; i += 1) parts.push(titleParagraph('', 'Center')); };
    blanks(16);
    if (d.title) parts.push(titleParagraph(String(d.title).toUpperCase(), 'Center'));
    if (d.author) {
      blanks(1);
      parts.push(titleParagraph(d.credit || 'Written by', 'Center'));
      blanks(1);
      parts.push(titleParagraph(d.author, 'Center'));
    }
    if (d.contact) {
      blanks(18);
      String(d.contact).split(/\r?\n/).forEach(function (line) { parts.push(titleParagraph(line, 'Left')); });
    }
    return '<TitlePage><Content>' + parts.join('') + '</Content></TitlePage>';
  }

  // Elements sharing a `dual` group id become one Final Draft dual-dialogue
  // paragraph: <Paragraph><DualDialogue>left speech, right speech</DualDialogue></Paragraph>.
  function buildFdx(doc) {
    var d = doc || {};
    var xml = '<?xml version="1.0" encoding="UTF-8" standalone="no" ?><FinalDraft DocumentType="Script" Template="No" Version="1">';
    xml += '<Content>';
    var els = d.elements || [];
    for (var i = 0; i < els.length; i += 1) {
      var el = els[i];
      if (el && el.dual) {
        var group = [];
        while (i < els.length && els[i] && els[i].dual === el.dual) { group.push(els[i]); i += 1; }
        i -= 1;
        xml += '<Paragraph><DualDialogue>' + group.map(fdxParagraph).join('') + '</DualDialogue></Paragraph>';
      } else {
        xml += fdxParagraph(el);
      }
    }
    xml += '</Content>';
    var top = els.reduce(function (n, el) { return Math.max(n, Number(el && el.rev) || 0); }, 0);
    if (top) {
      xml += '<Revisions ActiveSet="' + top + '" Location="7.75" RevisionMode="No" RevisionsShown="Active" ShowAllMarks="No" ShowAllSets="No" ShowPageColor="No">';
      for (var lv = 1; lv <= top; lv += 1) {
        var rc = REVISION_COLORS[lv % REVISION_COLORS.length];
        xml += '<Revision Color="' + wideHex(rc.hex) + '" FullRevision="No" ID="' + lv + '" Mark="*" Name="' + rc.name + ' Rev." Style=""/>';
      }
      xml += '</Revisions>';
    }
    if (d.title || d.author || d.contact) xml += buildTitlePage(d);
    xml += '</FinalDraft>';
    return xml;
  }

  var KNOWN_TYPES = ['scene-heading', 'character', 'parenthetical', 'dialogue', 'transition', 'shot', 'act', 'action'];
  // Optional facts an element can carry besides its type and text.
  var EXTRA_FIELDS = ['dual', 'side', 'runs', 'num', 'omit', 'syn', 'color', 'status', 'note', 'noteColor', 'rev', 'revFrom', 'lock', 'pageBreak'];
  var SKIP_CLASSES = ['title-page-container', 'courius-import-marker', 'snapshot-marker'];

  function classifyType(className) {
    var tokens = String(className || '').split(/\s+/);
    for (var i = 0; i < tokens.length; i += 1) {
      if (KNOWN_TYPES.indexOf(tokens[i]) !== -1) return tokens[i];
    }
    return 'action';
  }

  function shouldSkip(className) {
    var tokens = String(className || '').split(/\s+/);
    return tokens.some(function (t) { return SKIP_CLASSES.indexOf(t) !== -1; });
  }

  function extractElements(rawList) {
    return (rawList || []).reduce(function (acc, item) {
      if (!item || shouldSkip(item.className)) return acc;
      var el = { type: classifyType(item.className), text: String(item.text || '') };
      EXTRA_FIELDS.forEach(function (key) { if (item[key]) el[key] = item[key]; });
      if (item.dual && item.side != null) el.side = item.side;
      acc.push(el);
      return acc;
    }, []);
  }

  // --- FDX import --------------------------------------------------------------
  // Reads a parsed FDX document into { title, credit, author, contact, elements }.
  // Only direct children count as script: Final Draft nests script notes,
  // summaries and dual dialogue inside paragraphs, and treating those as
  // body text would pour the notes into the script.
  function kids(node, name) {
    return Array.prototype.filter.call(node ? node.childNodes : [], function (n) { return n.nodeName === name; });
  }
  function joinText(node) {
    return kids(node, 'Text').map(function (t) { return t.textContent || ''; }).join('');
  }
  function parseFdxDocument(xml) {
    var rootEl = xml && xml.documentElement;
    if (!rootEl || rootEl.nodeName !== 'FinalDraft') return null;
    var doc = { title: '', credit: '', author: '', contact: '', elements: [] };
    var content = kids(rootEl, 'Content')[0];
    var TITLE_TYPES = { Title: 'title', Author: 'author', Contact: 'contact', Credit: 'credit' };
    var dualId = 0;

    function readParagraph(pg) {
      var el = { type: typeFromFdx(pg.getAttribute('Type')), text: '' };
      var runs = [];
      var rev = 0;
      kids(pg, 'Text').forEach(function (t) {
        var style = String(t.getAttribute('Style') || '');
        var id = parseInt(t.getAttribute('RevisionID') || '0', 10) || 0;
        rev = Math.max(rev, id);
        var text = String(t.textContent || '').replace(/\r\n?/g, '\n');
        if (!text) return;
        var run = { text: text, b: /Bold/.test(style), i: /Italic/.test(style), u: /Underline/.test(style) };
        var last = runs[runs.length - 1];
        if (last && last.b === run.b && last.i === run.i && last.u === run.u) last.text += run.text;
        else runs.push(run);
      });
      el.text = runs.map(function (r) { return r.text; }).join('');
      if (runs.some(function (r) { return r.b || r.i || r.u; })) el.runs = runs;
      if (rev) { el.rev = rev; el.revKeep = true; }
      if (/^yes$/i.test(pg.getAttribute('StartsNewPage') || '')) el.pageBreak = true;
      if (el.type === 'scene-heading') {
        var num = pg.getAttribute('Number');
        if (num) el.num = num;
        var props = kids(pg, 'SceneProperties')[0];
        if (props) {
          var color = nearestColor(props.getAttribute('Color'), CARD_COLORS);
          if (color) el.color = color;
          var summary = kids(props, 'Summary')[0];
          var syn = kids(summary, 'Paragraph').map(joinText).join(' ').trim();
          if (syn) el.syn = syn;
        }
      }
      var notes = kids(pg, 'ScriptNote');
      if (notes.length) {
        var body = notes.map(function (n) { return kids(n, 'Paragraph').map(joinText).join('\n').trim(); }).filter(Boolean).join('\n\n');
        if (body) {
          el.note = body;
          el.noteColor = nearestColor(notes[0].getAttribute('Color'), NOTE_HEX) || 'yellow';
        }
      }
      return el;
    }

    kids(content, 'Paragraph').forEach(function (pg) {
      var dual = kids(pg, 'DualDialogue')[0];
      if (dual) {
        dualId += 1;
        var cues = 0;
        var inner = kids(dual, 'Paragraph').map(readParagraph);
        inner.forEach(function (el) {
          if (el.type === 'character') cues += 1;
          el.dual = dualId;
          el.side = cues >= 2 ? 1 : 0;
          doc.elements.push(el);
        });
        if (cues < 2) inner.forEach(function (el) { delete el.dual; delete el.side; });
        return;
      }
      var titleField = TITLE_TYPES[String(pg.getAttribute('Type') || '').trim()];
      if (titleField) {
        // Some exporters store title-page fields as ordinary paragraphs.
        if (!doc[titleField]) doc[titleField] = joinText(pg).trim();
        return;
      }
      doc.elements.push(readParagraph(pg));
    });

    var tp = kids(rootEl, 'TitlePage')[0];
    if (tp) {
      Object.keys(TITLE_TYPES).forEach(function (tag) {
        var node = kids(tp, tag)[0];
        if (node && !doc[TITLE_TYPES[tag]]) doc[TITLE_TYPES[tag]] = String(node.textContent || '').trim();
      });
      var lines = [];
      kids(tp, 'Content').concat([tp]).forEach(function (holder) {
        kids(holder, 'Paragraph').forEach(function (pg) {
          var text = joinText(pg).trim();
          if (!text) return;
          var field = TITLE_TYPES[String(pg.getAttribute('Type') || '').trim()];
          if (field) { if (!doc[field]) doc[field] = text; return; }
          lines.push({ align: String(pg.getAttribute('Alignment') || 'Left'), text: text });
        });
      });
      if (lines.length && !doc.title) {
        var centered = lines.filter(function (l) { return l.align === 'Center'; });
        var creditAt = -1;
        centered.forEach(function (l, i) {
          if (creditAt < 0 && /^((written|screenplay|teleplay|story|created)\s+)?by$/i.test(l.text)) creditAt = i;
        });
        doc.title = centered[0] ? centered[0].text : '';
        if (creditAt > 0) {
          doc.credit = doc.credit || centered[creditAt].text;
          doc.author = doc.author || (centered[creditAt + 1] ? centered[creditAt + 1].text : '');
        } else if (centered[1]) doc.author = doc.author || centered[1].text;
        var contact = lines.filter(function (l) { return l.align !== 'Center'; }).map(function (l) { return l.text; });
        if (contact.length) doc.contact = doc.contact || contact.join('\n');
      }
    }
    return doc;
  }

  var SCENE_HEADING_RE = /^(?:INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)[.\s]/i;
  var TRANSITION_RE = /^(?:[A-Z0-9 .'-]+ TO:|FADE (?:IN|OUT)[.:]?|FADE TO BLACK\.?|CUT TO BLACK\.?)$/;

  function isAllCaps(line) {
    return /[A-Z]/.test(line) && line === line.toUpperCase();
  }

  // Turns pasted plain text (a script from a PDF, email, or another app)
  // into screenplay elements with Fountain-style rules: blank lines separate
  // paragraphs, INT./EXT. lines are scene headings, an all-caps line directly
  // above text is a character cue, and the lines under it are dialogue.
  function parsePlainScript(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split('\n');
    var out = [];
    var inDialogue = false;
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i].replace(/\u00a0/g, ' ').trim();
      if (!line) { inDialogue = false; continue; }
      var prevBlank = i === 0 || !lines[i - 1].trim();
      var nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
      if (inDialogue) {
        out.push({ type: /^\(.*\)$/.test(line) ? 'parenthetical' : 'dialogue', text: line });
        continue;
      }
      if (SCENE_HEADING_RE.test(line)) {
        out.push({ type: 'scene-heading', text: line.toUpperCase() });
      } else if (TRANSITION_RE.test(line)) {
        out.push({ type: 'transition', text: line });
      } else if (prevBlank && nextLine && isAllCaps(line) && line.length <= 40 && !/[.!?:]$/.test(line.replace(/\([^)]*\)$/, '').trim())) {
        out.push({ type: 'character', text: line });
        inDialogue = true;
      } else {
        // Wrapped lines of one paragraph (no blank line between) join up.
        var last = out[out.length - 1];
        if (last && last.type === 'action' && !prevBlank) last.text += ' ' + line;
        else out.push({ type: 'action', text: line });
      }
    }
    return out;
  }

  // --- Fountain -----------------------------------------------------------------
  // Plain-text interchange with Highland, Fade In, Beat and Slugline. Styles,
  // scene numbers, synopses and notes all have Fountain syntax, so they
  // survive the trip.
  function fountainRuns(el) {
    return runsOf(el).map(function (r) {
      var text = r.text.replace(/([*_\\])/g, '\\$1');
      if (!r.b && !r.i && !r.u) return text;
      // Markers must hug the words, so spaces stay outside them.
      var m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!m[2]) return text;
      var mark = (r.b ? '**' : '') + (r.i ? '*' : '');
      return m[1] + (r.u ? '_' : '') + mark + m[2] + mark.split('').reverse().join('') + (r.u ? '_' : '') + m[3];
    }).join('');
  }

  function parseEmphasis(raw) {
    var runs = [];
    var state = { b: false, i: false, u: false };
    var buf = '';
    var flush = function () {
      if (buf) runs.push({ text: buf, b: state.b, i: state.i, u: state.u });
      buf = '';
    };
    // A marker only opens when a matching one closes it later on the line.
    for (var k = 0; k < raw.length; k += 1) {
      var c = raw.charAt(k);
      if (c === '\\' && /[*_\\]/.test(raw.charAt(k + 1))) { buf += raw.charAt(k + 1); k += 1; continue; }
      if (c === '*' || c === '_') {
        var mark = c === '_' ? '_' : raw.substr(k, 2) === '**' ? '**' : '*';
        var key = mark === '_' ? 'u' : mark === '**' ? 'b' : 'i';
        var opens = !state[key] && /\S/.test(raw.charAt(k + mark.length) || ' ') && raw.indexOf(mark, k + mark.length) > 0;
        if (state[key] || opens) {
          flush();
          state[key] = !state[key];
          k += mark.length - 1;
          continue;
        }
      }
      buf += c;
    }
    flush();
    return runs;
  }

  function withEmphasis(el) {
    if (!/[*_\\]/.test(el.text)) return el;
    var runs = parseEmphasis(el.text);
    el.text = runs.map(function (r) { return r.text; }).join('');
    if (runs.some(function (r) { return r.b || r.i || r.u; })) el.runs = runs;
    return el;
  }

  function buildFountain(doc) {
    var d = doc || {};
    var out = [];
    if (d.title || d.author || d.contact) {
      if (d.title) out.push('Title: ' + String(d.title).trim());
      if (d.author) {
        out.push('Credit: ' + (d.credit || 'by'));
        out.push('Author: ' + String(d.author).trim());
      }
      if (d.contact) {
        var contactLines = String(d.contact).split(/\r?\n/);
        out.push('Contact:');
        contactLines.forEach(function (l) { out.push('    ' + l); });
      }
      out.push('');
    }
    var els = d.elements || [];
    var dualSeen = {};
    for (var i = 0; i < els.length; i += 1) {
      var el = els[i];
      if (!el) continue;
      var type = el.type || 'action';
      var text = fountainRuns(el);
      if (!text) continue;
      var prev = i > 0 ? els[i - 1] : null;
      var prevType = prev ? prev.type : '';
      var isSpeechContinuation = (type === 'dialogue' || type === 'parenthetical') &&
        (prevType === 'character' || prevType === 'parenthetical' || prevType === 'dialogue');
      if (out.length && out[out.length - 1] !== '' && !isSpeechContinuation) {
        out.push('');
      }
      if (el.pageBreak && !isSpeechContinuation) out.push('===', '');
      var note = el.note ? ' [[' + String(el.note).replace(/\]\]/g, '] ]').replace(/\s*\n\s*/g, ' ') + ']]' : '';
      if (type === 'scene-heading') {
        out.push((SCENE_HEADING_RE.test(text) ? text : '.' + text) + (el.num ? ' #' + el.num + '#' : '') + note);
        if (el.syn) out.push('', '= ' + String(el.syn).replace(/\s*\n\s*/g, ' '));
      } else if (type === 'character') {
        var cue = text;
        if (el.dual) {
          dualSeen[el.dual] = (dualSeen[el.dual] || 0) + 1;
          if (dualSeen[el.dual] >= 2) cue += ' ^';
        }
        // Cues Fountain would not recognize on sight are forced with "@".
        if (!/[A-Z]/.test(cue) || !isAllCaps(cue.replace(/\([^)]*\)/g, '')) || SCENE_HEADING_RE.test(cue)) cue = '@' + cue;
        out.push(cue + note);
      } else if (type === 'parenthetical') {
        out.push((/^\(.*\)$/.test(text) ? text : '(' + text + ')') + note);
      } else if (type === 'transition') {
        out.push((/ TO:$/.test(text) ? text : '> ' + text) + note);
      } else if (type === 'act') {
        out.push('> _' + String(el.text || '').trim().toUpperCase() + '_ <' + note);
      } else if (type === 'shot') {
        out.push('!!' + text + note);
      } else if (type === 'dialogue') {
        out.push(text.replace(/\n[ \t]*(?=\n)/g, '\n  ') + note);
      } else {
        var forced = /^[.>@#=~!]/.test(text) || SCENE_HEADING_RE.test(text) || TRANSITION_RE.test(text);
        out.push((forced ? '!' : '') + text + note);
      }
    }
    return out.join('\n').trim() + '\n';
  }

  // Parses Fountain (.fountain) text into { title, author, contact, elements }.
  function parseFountain(text) {
    var normalized = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    // Strip the Fountain boneyard /* ... */; lift [[ notes ]] out so they can
    // be attached to the line they were written on.
    var notes = [];
    normalized = normalized.replace(/\/\*[\s\S]*?\*\//g, '').replace(/[ \t]*\[\[([\s\S]*?)\]\]/g, function (_, body) {
      notes.push(body.trim());
      return '\u0001' + (notes.length - 1) + '\u0002';
    });
    var lines = normalized.split('\n');
    var meta = { title: '', author: '', contact: '', credit: '' };
    var idx = 0;

    // Optional Fountain Title Page key: value block at top of file
    if (lines.length && /^[A-Za-z][A-Za-z0-9 ]*:\s*/.test(lines[0]) && !TRANSITION_RE.test(lines[0].trim())) {
      var currentKey = '';
      while (idx < lines.length && lines[idx].trim() !== '') {
        var line = lines[idx];
        var match = line.match(/^([A-Za-z][A-Za-z0-9 ]*):\s*(.*)$/);
        if (match) {
          currentKey = match[1].trim().toLowerCase();
          var val = match[2].trim();
          if (val) {
            if (currentKey === 'title') meta.title = val;
            else if (currentKey === 'author' || currentKey === 'authors') meta.author = val;
            else if (currentKey === 'contact') meta.contact = val;
            else if (currentKey === 'credit') meta.credit = val;
          }
        } else if (/^(?: {2,}|\t)/.test(line) && currentKey) {
          var cont = line.trim();
          if (currentKey === 'title') meta.title = meta.title ? meta.title + ' ' + cont : cont;
          else if (currentKey === 'author' || currentKey === 'authors') meta.author = meta.author ? meta.author + ', ' + cont : cont;
          else if (currentKey === 'contact') meta.contact = meta.contact ? meta.contact + '\n' + cont : cont;
        }
        idx += 1;
      }
      while (idx < lines.length && lines[idx].trim() === '') idx += 1;
      meta.title = meta.title.replace(/[*_]/g, '').trim();
    }

    var bodyLines = lines.slice(idx);
    var out = [];
    var inDialogue = false;
    var dualCounter = 0;
    var newPage = false;
    var add = function (type, value) {
      var el = withEmphasis({ type: type, text: value });
      if (newPage) { el.pageBreak = true; newPage = false; }
      out.push(el);
      return el;
    };
    var attach = function (ids) {
      if (!ids.length || !out.length) return;
      var target = out[out.length - 1];
      var body = ids.map(function (n) { return notes[n]; }).filter(Boolean).join('\n\n');
      if (!body) return;
      target.note = target.note ? target.note + '\n\n' + body : body;
      target.noteColor = 'yellow';
    };
    for (var i = 0; i < bodyLines.length; i += 1) {
      var ids = [];
      var raw = bodyLines[i].replace(/\u0001(\d+)\u0002/g, function (_, n) { ids.push(Number(n)); return ''; })
        .replace(/\u00a0/g, ' ').trim();
      if (!raw) {
        if (ids.length) attach(ids);
        else inDialogue = false;
        continue;
      }
      var strip = function (l) { return String(l || '').replace(/\u0001\d+\u0002/g, '').trim(); };
      var prevBlank = i === 0 || !strip(bodyLines[i - 1]);
      var nextLine = i + 1 < bodyLines.length ? strip(bodyLines[i + 1]) : '';
      var synopsis = raw.match(/^=\s+(.*)$/);
      if (synopsis) {
        for (var h = out.length - 1; h >= 0; h -= 1) {
          if (out[h].type === 'scene-heading') {
            out[h].syn = out[h].syn ? out[h].syn + ' ' + synopsis[1] : synopsis[1];
            break;
          }
        }
        inDialogue = false;
        continue;
      }
      // Sections (#) are outline-only; === forces a page break.
      if (/^={3,}$/.test(raw)) { inDialogue = false; newPage = out.length > 0; continue; }
      if (/^#{1,6}\s/.test(raw)) { inDialogue = false; continue; }
      if (inDialogue) {
        add(/^\(.*\)$/.test(raw) ? 'parenthetical' : 'dialogue', raw.replace(/^~\s*/, ''));
        attach(ids);
        continue;
      }
      var bare = raw.replace(/\s*\^$/, '');
      if (/^\.[^.]/.test(raw) || SCENE_HEADING_RE.test(raw)) {
        var head = raw.replace(/^\./, '').trim();
        var num = head.match(/\s*#([^#\s][^#]*)#$/);
        if (num) head = head.slice(0, head.length - num[0].length);
        var headEl = add('scene-heading', head.trim().toUpperCase());
        if (num) headEl.num = num[1].trim();
      } else if (/^!!/.test(raw)) {
        add('shot', raw.slice(2).trim().toUpperCase());
      } else if (/^>.*<$/.test(raw)) {
        var centered = raw.slice(1, -1).trim();
        if (/^[_*]*(ACT|END OF|COLD OPEN|TEASER|TAG)\b/i.test(centered)) add('act', centered.replace(/[_*]/g, '').toUpperCase());
        else add('action', centered);
      } else if (/^>/.test(raw)) {
        add('transition', raw.slice(1).trim().toUpperCase());
      } else if (TRANSITION_RE.test(raw)) {
        add('transition', raw.toUpperCase());
      } else if (/^@/.test(raw) || (prevBlank && nextLine && isAllCaps(bare.replace(/\([^)]*\)/g, '')) && raw.length <= 44 && !/^!/.test(raw) && !/[.!?:]$/.test(bare.replace(/\([^)]*\)$/, '').trim()))) {
        var isDualSecond = /\s*\^$/.test(raw);
        var charEl = { type: 'character', text: bare.replace(/^@/, '').trim().toUpperCase() };
        if (isDualSecond) {
          dualCounter += 1;
          // Tag the immediately preceding speech block with the same dual id
          var j = out.length - 1;
          while (j >= 0 && (out[j].type === 'dialogue' || out[j].type === 'parenthetical')) j -= 1;
          if (j >= 0 && out[j].type === 'character') {
            for (var m = j; m < out.length; m += 1) out[m].dual = dualCounter;
            charEl.dual = dualCounter;
          }
        }
        if (newPage) { charEl.pageBreak = true; newPage = false; }
        out.push(charEl);
        inDialogue = true;
      } else {
        var cleanAction = raw.replace(/^!/, '');
        var last = out[out.length - 1];
        if (last && last.type === 'action' && !prevBlank && !last.runs) last.text += ' ' + cleanAction;
        else add('action', cleanAction);
      }
      attach(ids);
    }
    // Propagate dual group id to the second speaker's dialogue/parentheticals
    for (var p = 0; p < out.length; p += 1) {
      if (out[p].type === 'character' && out[p].dual) {
        var gid = out[p].dual;
        var q = p + 1;
        while (q < out.length && (out[q].type === 'dialogue' || out[q].type === 'parenthetical')) {
          out[q].dual = gid;
          q += 1;
        }
      }
    }
    var result = {
      title: meta.title,
      author: meta.author,
      contact: meta.contact,
      elements: out
    };
    if (meta.credit) result.credit = meta.credit;
    return result;
  }

  function baseCharacterName(name) {
    return String(name || '')
      .replace(/\s*\([^)]*\)\s*$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  // Sketch-comedy script telemetry: cast breakdown, line counts, page/runtime estimate.
  function analyzeScript(elements) {
    var els = Array.isArray(elements) ? elements : [];
    var words = 0;
    var scenes = 0;
    var dialogueLines = 0;
    var actionLines = 0;
    var approxLines = 0;
    var castMap = {};
    var currentSpeaker = '';

    els.forEach(function (el) {
      if (!el) return;
      var text = String(el.text || '').trim();
      if (!text) return;
      var w = (text.match(/\S+/g) || []).length;
      words += w;
      var type = el.type || 'action';
      if (type === 'scene-heading') {
        scenes += 1;
        currentSpeaker = '';
        approxLines += 2 + Math.ceil(text.length / 58);
      } else if (type === 'character') {
        currentSpeaker = baseCharacterName(text);
        if (currentSpeaker) {
          if (!castMap[currentSpeaker]) castMap[currentSpeaker] = { name: currentSpeaker, lines: 0, words: 0 };
          castMap[currentSpeaker].lines += 1;
        }
        approxLines += 2;
      } else if (type === 'dialogue') {
        dialogueLines += 1;
        if (currentSpeaker && castMap[currentSpeaker]) castMap[currentSpeaker].words += w;
        approxLines += Math.max(1, Math.ceil(text.length / 34)) + 1;
      } else if (type === 'parenthetical') {
        approxLines += Math.max(1, Math.ceil(text.length / 24));
      } else if (type === 'transition') {
        currentSpeaker = '';
        approxLines += 2;
      } else {
        actionLines += 1;
        currentSpeaker = '';
        approxLines += Math.max(1, Math.ceil(text.length / 58)) + 1;
      }
    });

    var cast = Object.keys(castMap).map(function (k) { return castMap[k]; })
      .sort(function (a, b) { return (b.lines - a.lines) || (b.words - a.words); });
    // Standard screenplay page ≈ 54 lines ≈ 1 minute of screen/stage time
    var estPages = approxLines > 0 ? Math.max(0.25, Math.round((approxLines / 54) * 4) / 4) : 0;
    var estSeconds = Math.round(estPages * 60);
    return {
      words: words,
      scenes: scenes,
      dialogueLines: dialogueLines,
      actionLines: actionLines,
      cast: cast,
      estPages: estPages,
      estSeconds: estSeconds
    };
  }

  function buildCritiquePrompt(doc) {
    var d = doc || {};
    var fountain = buildFountain(d).trim();
    return [
      'Give me sharp, honest sketch-comedy diagnostic feedback on the draft below.',
      'Do NOT rewrite my jokes or generate new dialogue unless I ask. Diagnose what is working and what is dragging so I can rewrite it myself.',
      '',
      'Evaluate using these criteria:',
      '1. The Premise & Base Reality: Is the normal world established quickly and clearly in the first half-page?',
      '2. The Game: What is the central unusual thing? Is there one focused comedic pattern or are two games fighting each other?',
      '3. Beats & Heightening: Does each beat escalate and top the previous one, or does it stall/repeat?',
      '4. Characters & POV: Are the straight man / unusual voice dynamics distinct and clear?',
      '5. Dialogue Efficiency: Where are extra lines or explanations getting in the way of laughs?',
      '6. The Button: Does the ending land on a decisive laugh or conceptual out?',
      '7. Action Items: Give me the top 3 concrete fixes for the next draft.',
      '',
      '--- SCRIPT ---',
      fountain
    ].join('\n');
  }

  var WTScreenplay = {
    rtfPrefix: rtfPrefix,
    rtfSuffix: rtfSuffix,
    escapeRtf: escapeRtf,
    buildRtf: buildRtf,
    escapeXml: escapeXml,
    fdxType: fdxType,
    typeFromFdx: typeFromFdx,
    buildFdx: buildFdx,
    parseFdxDocument: parseFdxDocument,
    runsOf: runsOf,
    parseEmphasis: parseEmphasis,
    CARD_COLORS: CARD_COLORS,
    REVISION_COLORS: REVISION_COLORS,
    KNOWN_TYPES: KNOWN_TYPES,
    buildFountain: buildFountain,
    parseFountain: parseFountain,
    analyzeScript: analyzeScript,
    buildCritiquePrompt: buildCritiquePrompt,
    extractElements: extractElements,
    classifyType: classifyType,
    parsePlainScript: parsePlainScript
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = WTScreenplay;
  if (root) root.WTScreenplay = WTScreenplay;
})(typeof window !== 'undefined' ? window : null);
