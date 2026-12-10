(function (root) {
  'use strict';

  // Letter paper with standard screenplay margins: 1.5in left, 1in elsewhere.
  // Indents are in twips (1440/inch) from the 1.5in left margin and match the
  // Courius editor's CSS (character 2.2in, parenthetical 1.6in/2.5in wide,
  // dialogue 1.1in/3.3in wide on a 6in text column).
  var RTF_PAGE = '\\paperw12240\\paperh15840\\margl2160\\margr1440\\margt1440\\margb1440';
  var UPPERCASE_TYPES = ['scene-heading', 'character', 'transition'];

  // Spacing mirrors the page: a blank line after action, dialogue, headings
  // and transitions; none between a character cue, its parenthetical and
  // its dialogue.
  function rtfPrefix(type) {
    switch (type) {
      case 'scene-heading': return '\\pard\\sa240\\sb240\\li0\\ri0\\ql\\keepn ';
      case 'character':     return '\\pard\\sa0\\sb0\\li3168\\ri0\\ql\\keepn ';
      case 'parenthetical': return '\\pard\\sa0\\sb0\\li2304\\ri2736\\ql\\keepn ';
      case 'dialogue':      return '\\pard\\sa240\\sb0\\li1584\\ri2304\\ql ';
      case 'transition':    return '\\pard\\sa240\\sb0\\li0\\ri0\\qr ';
      case 'action':
      default:              return '\\pard\\sa240\\sb0\\li0\\ri0\\ql ';
    }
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
      var formatted = UPPERCASE_TYPES.indexOf(type) !== -1 ? text.toUpperCase() : text;
      var line = (type === 'character' ? '\\pard\\intbl\\qc\\sa0\\sb0 ' :
        type === 'parenthetical' ? '\\pard\\intbl\\ql\\li360\\sa0\\sb0 ' :
        '\\pard\\intbl\\ql\\sa120\\sb0 ') + escapeRtf(formatted) + '\\par';
      if (charsSeen >= 2) right.push(line);
      else left.push(line);
    });
    if (!left.length || !right.length) {
      return group.map(function (el) {
        var type = (el && el.type) || 'action';
        var text = String((el && el.text) || '').trim();
        if (!text) return '';
        if (UPPERCASE_TYPES.indexOf(type) !== -1) text = text.toUpperCase();
        return rtfPrefix(type) + escapeRtf(text) + rtfSuffix(type);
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
      if (UPPERCASE_TYPES.indexOf(type) !== -1) text = text.toUpperCase();
      sections.push(rtfPrefix(type) + escapeRtf(text) + rtfSuffix(type));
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
      default:              return 'Action';
    }
  }

  function fdxParagraph(el) {
    var type = (el && el.type) || 'action';
    return '<Paragraph Type="' + fdxType(type) + '"><Text>' +
      escapeXml(String((el && el.text) || '').trim()) + '</Text></Paragraph>';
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
      parts.push(titleParagraph('Written by', 'Center'));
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
    if (d.title || d.author || d.contact) xml += buildTitlePage(d);
    xml += '</FinalDraft>';
    return xml;
  }

  var KNOWN_TYPES = ['scene-heading', 'character', 'parenthetical', 'dialogue', 'transition', 'action'];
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
      if (item.dual) el.dual = item.dual;
      acc.push(el);
      return acc;
    }, []);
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

  // Standard Fountain (.fountain) export: interoperable with Highland, Fade In, Beat, Slugline.
  function buildFountain(doc) {
    var d = doc || {};
    var out = [];
    if (d.title || d.author || d.contact) {
      if (d.title) out.push('Title: ' + String(d.title).trim());
      if (d.author) {
        out.push('Credit: by');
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
      var text = String(el.text || '').trim();
      if (!text) continue;
      var prev = i > 0 ? els[i - 1] : null;
      var prevType = prev ? prev.type : '';
      var isSpeechContinuation = (type === 'dialogue' || type === 'parenthetical') &&
        (prevType === 'character' || prevType === 'parenthetical' || prevType === 'dialogue');
      if (out.length && out[out.length - 1] !== '' && !isSpeechContinuation) {
        out.push('');
      }
      if (type === 'scene-heading') {
        var heading = text.toUpperCase();
        out.push(SCENE_HEADING_RE.test(heading) ? heading : '.' + heading);
      } else if (type === 'character') {
        var cue = text.toUpperCase();
        if (el.dual) {
          dualSeen[el.dual] = (dualSeen[el.dual] || 0) + 1;
          if (dualSeen[el.dual] >= 2) cue += ' ^';
        }
        out.push(cue);
      } else if (type === 'parenthetical') {
        out.push(/^\(.*\)$/.test(text) ? text : '(' + text + ')');
      } else if (type === 'transition') {
        var trans = text.toUpperCase();
        out.push(/ TO:$/.test(trans) ? trans : '> ' + trans);
      } else {
        out.push(text);
      }
    }
    return out.join('\n').trim() + '\n';
  }

  // Parses Fountain (.fountain) text into { title, author, contact, elements }.
  function parseFountain(text) {
    var normalized = String(text || '').replace(/\r\n?/g, '\n');
    // Strip Fountain boneyard /* ... */ and inline notes [[ ... ]]
    normalized = normalized.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\[\[[\s\S]*?\]\]/g, '');
    var lines = normalized.split('\n');
    var meta = { title: '', author: '', contact: '' };
    var idx = 0;

    // Optional Fountain Title Page key: value block at top of file
    if (lines.length && /^[A-Za-z][A-Za-z0-9 ]*:\s*/.test(lines[0])) {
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
    }

    var bodyLines = lines.slice(idx);
    var out = [];
    var inDialogue = false;
    var dualCounter = 0;
    for (var i = 0; i < bodyLines.length; i += 1) {
      var raw = bodyLines[i].replace(/\u00a0/g, ' ').trim();
      if (!raw) { inDialogue = false; continue; }
      // Skip Fountain sections (#) and synopses (=)
      if (/^#{1,6}\s/.test(raw) || /^=\s/.test(raw) || /^===$/.test(raw)) {
        inDialogue = false;
        continue;
      }
      var prevBlank = i === 0 || !bodyLines[i - 1].trim();
      var nextLine = i + 1 < bodyLines.length ? bodyLines[i + 1].trim() : '';
      if (inDialogue) {
        out.push({ type: /^\(.*\)$/.test(raw) ? 'parenthetical' : 'dialogue', text: raw });
        continue;
      }
      if (/^\.[^.]/.test(raw)) {
        out.push({ type: 'scene-heading', text: raw.slice(1).trim().toUpperCase() });
      } else if (SCENE_HEADING_RE.test(raw)) {
        out.push({ type: 'scene-heading', text: raw.toUpperCase() });
      } else if (/^>\s*[^<]/.test(raw) && !/<$/.test(raw)) {
        out.push({ type: 'transition', text: raw.slice(1).trim().toUpperCase() });
      } else if (TRANSITION_RE.test(raw)) {
        out.push({ type: 'transition', text: raw.toUpperCase() });
      } else if (/^@/.test(raw) || (prevBlank && nextLine && isAllCaps(raw.replace(/\s*\^$/, '')) && raw.length <= 44 && !/[.!?:]$/.test(raw.replace(/\s*\^$/, '').replace(/\([^)]*\)$/, '').trim()))) {
        var isDualSecond = /\s*\^$/.test(raw);
        var cue = raw.replace(/^@/, '').replace(/\s*\^$/, '').trim().toUpperCase();
        var charEl = { type: 'character', text: cue };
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
        out.push(charEl);
        inDialogue = true;
      } else {
        var cleanAction = raw.replace(/^!/, '');
        var last = out[out.length - 1];
        if (last && last.type === 'action' && !prevBlank) last.text += ' ' + cleanAction;
        else out.push({ type: 'action', text: cleanAction });
      }
      // Propagate dual id onto lines following a dual-second character cue
      if (inDialogue && out.length >= 2) {
        // Handled cleanly below after loop via post-pass
      }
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
    return {
      title: meta.title,
      author: meta.author,
      contact: meta.contact,
      elements: out
    };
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
    buildFdx: buildFdx,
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
