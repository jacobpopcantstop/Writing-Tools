(function (root) {
  'use strict';

  // Courius page layout.
  //
  // A screenplay page is a grid: 12pt Courier is exactly 10 characters per
  // inch and 6 lines per inch. That makes pagination a pure text problem, so
  // it lives here with no DOM. The on-screen page view, page counts, scene
  // lengths, reports and the PDF writer all read this one result, which is why
  // they always agree.
  //
  // x and w are in characters from the 1.5in left margin; `before` is blank
  // lines above. The columns are Final Draft's own defaults.
  var SPEC = {
    'scene-heading': { x: 0, w: 60, before: 2, upper: true },
    'action': { x: 0, w: 60, before: 1 },
    'character': { x: 20, w: 37, before: 1, upper: true },
    'parenthetical': { x: 15, w: 25, before: 0, hang: 1 },
    'dialogue': { x: 10, w: 35, before: 0 },
    'transition': { x: 0, w: 60, before: 1, upper: true, align: 'right' },
    'shot': { x: 0, w: 60, before: 1, upper: true },
    'act': { x: 0, w: 60, before: 2, upper: true, align: 'center', underline: true }
  };
  var DUAL_SPEC = {
    'character': { x: 9, w: 19, before: 0, upper: true },
    'parenthetical': { x: 4.5, w: 24, before: 0, hang: 1 },
    'dialogue': { x: 0, w: 28, before: 0 }
  };
  var DUAL_RIGHT_X = 31.5;
  var PAPER = {
    letter: { width: 8.5, height: 11, lines: 54 },
    a4: { width: 8.27, height: 11.69, lines: 58 }
  };
  var CONTD = "(CONT'D)";

  function specFor(type, dual) {
    if (dual) return DUAL_SPEC[type] || DUAL_SPEC.dialogue;
    return SPEC[type] || SPEC.action;
  }

  // Uppercase without ever changing the string length ("ß" would become
  // "SS" and shift every offset after it).
  function upper(text) {
    var up = String(text || '').toUpperCase();
    if (up.length === String(text || '').length) return up;
    return Array.from(String(text)).map(function (c) {
      var u = c.toUpperCase();
      return u.length === c.length ? u : c;
    }).join('');
  }

  // --- Line wrapping ---------------------------------------------------------
  function isWordChar(c) { return !!c && /[\p{L}\p{N}]/u.test(c); }
  function isLetter(c) { return !!c && /\p{L}/u.test(c); }

  // Can a line break between text[k-1] and text[k]? Mirrors what browsers do
  // with script-like text, so the on-screen wrap and this one match.
  var OPENERS = '([{<';
  var AFTER_DASH = '#$%&(*+<=>@[\\^_`{~';
  function canBreak(text, k) {
    var prev = text.charAt(k - 1);
    var cur = text.charAt(k);
    var before = text.charAt(k - 2);
    var has = function (set, c) { return set.indexOf(c) >= 0; };
    if (prev === ' ') return cur !== ' ';
    if (cur === ' ') return false;
    if (prev === '-') {
      if (/[0-9]/.test(cur)) return isWordChar(before);
      return isLetter(cur) || has('"#%&\'(*+-<=>@[\\^_`{|~\u2014\u2011', cur);
    }
    if (prev === '?' && cur !== '\u2014') return isWordChar(cur) || has(AFTER_DASH + '-|', cur);
    if (prev === '\u2014') return isWordChar(cur) || has(AFTER_DASH, cur);
    if (prev === '\u2013') {
      if (!before || before === ' ') return has('$%(+[\\{\u2014\u2011', cur);
      return isWordChar(cur) || has(AFTER_DASH + '\u2014\u2011', cur);
    }
    if (prev === '\u2026') return isWordChar(cur) || has(AFTER_DASH + '\u2014', cur);
    if (cur === '\u2014') return isWordChar(prev) || has('.,!?;:)#$%&*+/<=>@\\]^_`|}~', prev);
    if (has(OPENERS, cur)) return has('!"#%&)*+,.:;=>\\]|}~', prev);
    if (has('!/|}', prev)) return cur > '\u00bf' && isLetter(cur);
    return false;
  }

  // Returns [[start, end], ...] offsets into `text`. Trailing spaces hang off
  // the end of a line and never start the next one.
  function wrap(text, width, laterWidth) {
    var src = String(text || '');
    var lines = [];
    var segStart = 0;
    while (true) {
      var nl = src.indexOf('\n', segStart);
      var segEnd = nl === -1 ? src.length : nl;
      var ls = segStart;
      if (ls === segEnd) lines.push([ls, ls]);
      while (ls < segEnd) {
        var w = lines.length ? (laterWidth || width) : width;
        var limit = ls + w;
        if (limit >= segEnd) { lines.push([ls, segEnd]); break; }
        var p = -1;
        if (src.charAt(limit) === ' ') p = limit;
        else {
          for (var k = limit; k > ls; k -= 1) {
            if (canBreak(src, k)) { p = k; break; }
          }
        }
        if (p === -1) p = limit;
        var end = p;
        while (end > ls && src.charAt(end - 1) === ' ') end -= 1;
        var next = p;
        while (next < segEnd && src.charAt(next) === ' ') next += 1;
        lines.push([ls, end]);
        ls = next;
      }
      if (nl === -1) break;
      segStart = nl + 1;
    }
    return lines;
  }

  var wrapCache = new Map();
  function wrapElement(text, spec) {
    var key = spec.w + '/' + (spec.hang || 0) + '|' + text;
    var hit = wrapCache.get(key);
    if (hit) return hit;
    var lines = wrap(text, spec.w, spec.hang ? spec.w - spec.hang : 0);
    if (wrapCache.size > 20000) wrapCache.clear();
    wrapCache.set(key, lines);
    return lines;
  }

  // --- Character cues ----------------------------------------------------------
  function cueName(text) {
    return String(text || '')
      .toUpperCase()
      .replace(/\u2019/g, "'")
      .replace(/(\s*\([^)]*\)?)+\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function hasContd(text) {
    return /\(\s*CONT(?:['\u2019]?D|INUED|\.)?\s*\.?\s*\)/i.test(String(text || ''));
  }

  // Final Draft's "character continued": the same character speaking again in
  // the same scene with only action in between. Returns a flag per element and
  // never touches the text.
  function continuedFlags(elements) {
    var last = '';
    return (elements || []).map(function (el) {
      var type = el && el.type;
      if (type === 'scene-heading' || type === 'act' || type === 'transition') { last = ''; return false; }
      if (type !== 'character') return false;
      var name = cueName(el.text);
      if (!name) return false;
      var again = name === last && !el.dual;
      last = el.dual ? '' : name;
      return again && !hasContd(el.text);
    });
  }

  // --- Revision marks ----------------------------------------------------------
  function tokens(text) {
    var out = [];
    var re = /\S+/g;
    var m;
    while ((m = re.exec(text))) out.push({ t: m[0], s: m.index, e: m.index + m[0].length });
    return out;
  }

  // Character ranges of `next` that differ from `prev`, word by word. A pure
  // deletion marks the word that now sits where the text was removed.
  function changedRanges(prev, next) {
    if (prev == null) return [[0, String(next || '').length || 1]];
    if (prev === next) return [];
    var a = tokens(String(prev));
    var b = tokens(String(next));
    var s = 0;
    while (s < a.length && s < b.length && a[s].t === b[s].t) s += 1;
    var ea = a.length;
    var eb = b.length;
    while (ea > s && eb > s && a[ea - 1].t === b[eb - 1].t) { ea -= 1; eb -= 1; }
    var A = a.slice(s, ea);
    var B = b.slice(s, eb);
    if (!B.length) {
      var at = b[s] || b[b.length - 1];
      return at ? [[at.s, at.e]] : [[0, 1]];
    }
    if (!A.length || A.length * B.length > 160000) return [[B[0].s, B[B.length - 1].e]];
    var n = A.length;
    var m = B.length;
    var dp = [];
    for (var i = 0; i <= n; i += 1) dp.push(new Uint16Array(m + 1));
    for (i = n - 1; i >= 0; i -= 1) {
      for (var j = m - 1; j >= 0; j -= 1) {
        dp[i][j] = A[i].t === B[j].t ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var ranges = [];
    var push = function (r) {
      var lastR = ranges[ranges.length - 1];
      if (lastR && r[0] <= lastR[1] + 1) lastR[1] = Math.max(lastR[1], r[1]);
      else ranges.push([r[0], r[1]]);
    };
    var x = 0;
    var y = 0;
    while (x < n || y < m) {
      if (x < n && y < m && A[x].t === B[y].t) { x += 1; y += 1; }
      else if (y < m && (x >= n || dp[x][y + 1] >= dp[x + 1][y])) { push([B[y].s, B[y].e]); y += 1; }
      else { if (y < m) push([B[y].s, B[y].e]); x += 1; }
    }
    return ranges;
  }

  // --- Scene numbers ------------------------------------------------------------
  // `locked` is the list of frozen numbers ('' where a scene was added after
  // numbering was locked). Added scenes take lettered numbers so nothing the
  // crew already holds is renumbered: 12, 12A, 13.
  function sceneNumbers(locked) {
    var nums = (locked || []).map(function (n) { return String(n || '').trim(); });
    if (!nums.some(Boolean)) return nums.map(function (_, i) { return String(i + 1); });
    var used = {};
    nums.forEach(function (n) { if (n) used[n] = true; });
    var out = nums.slice();
    for (var i = 0; i < out.length; i += 1) {
      if (out[i]) continue;
      var next = '';
      for (var j = i + 1; j < nums.length; j += 1) if (nums[j]) { next = nums[j]; break; }
      var prev = i > 0 ? out[i - 1] : '';
      var label = '';
      if (!prev) {
        label = letterBefore(next, used);
      } else if (!next) {
        var base = parseInt(prev.replace(/^[A-Z]+/, ''), 10) || 0;
        do { base += 1; label = String(base); } while (used[label]);
      } else {
        var m = prev.match(/^([A-Z]*\d+)([A-Z]*)$/) || [null, prev, ''];
        var nextInFamily = next.indexOf(m[1]) === 0 && next !== m[1];
        if (nextInFamily) label = letterBefore(next, used);
        else {
          var letters = m[2] ? bump(m[2]) : 'A';
          label = m[1] + letters;
          while (used[label]) { letters = bump(letters); label = m[1] + letters; }
        }
      }
      used[label] = true;
      out[i] = label;
    }
    return out;
  }
  function letterBefore(next, used) {
    var letter = 'A';
    while (used[letter + next]) letter = bump(letter);
    return letter + next;
  }
  function bump(letters) {
    var chars = letters.split('');
    for (var i = chars.length - 1; i >= 0; i -= 1) {
      if (chars[i] !== 'Z') { chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1); return chars.join(''); }
      chars[i] = 'A';
    }
    return 'A' + chars.join('');
  }

  // --- Blocks -------------------------------------------------------------------
  // Turns elements into layout blocks. Dual dialogue becomes a single block
  // whose rows carry a left and a right cell.
  function lineObjects(el, index, spec, contd, dx) {
    var raw = String(el.text || '');
    var text = spec.upper ? upper(raw) : raw;
    if (contd) text += ' ' + CONTD;
    return wrapElement(text, spec).map(function (r, li) {
      return {
        el: index,
        type: el.type,
        text: text.slice(r[0], r[1]),
        start: r[0],
        end: r[1],
        x: (dx || 0) + spec.x + (spec.hang && li > 0 ? spec.hang : 0),
        w: spec.w,
        align: spec.align || 'left'
      };
    });
  }

  function buildBlocks(elements, contd, opts) {
    var blocks = [];
    for (var i = 0; i < elements.length; i += 1) {
      var el = elements[i];
      if (el.dual) {
        var id = el.dual;
        var first = i;
        var cues = 0;
        var cols = [[], []];
        while (i < elements.length && elements[i].dual === id) {
          if (elements[i].type === 'character') cues += 1;
          var side = elements[i].side != null ? elements[i].side : (cues >= 2 ? 1 : 0);
          var made = lineObjects(elements[i], i, specFor(elements[i].type, true), false, side ? DUAL_RIGHT_X : 0);
          cols[side] = cols[side].concat(made);
          i += 1;
        }
        i -= 1;
        var rows = [];
        for (var r = 0; r < Math.max(cols[0].length, cols[1].length); r += 1) {
          rows.push({ cells: [cols[0][r] || null, cols[1][r] || null] });
        }
        blocks.push({ kind: 'dual', first: first, last: i, before: 1, lines: rows, el: elements[first] });
      } else {
        var spec = specFor(el.type);
        var before = spec.before;
        if (el.type === 'scene-heading' && opts.headingSpace) before = opts.headingSpace;
        blocks.push({ kind: el.type, first: i, last: i, before: before, lines: lineObjects(el, i, spec, contd[i], 0), el: el });
      }
    }
    return blocks;
  }

  var SPEECH = { character: 1, parenthetical: 1, dialogue: 1 };

  // --- Pagination -----------------------------------------------------------------
  function paginate(elements, options) {
    var opts = options || {};
    var els = (elements || []).map(function (el) { return el || { type: 'action', text: '' }; });
    var L = opts.linesPerPage || (PAPER[opts.paper] || PAPER.letter).lines;
    var contd = opts.autoContd === false ? els.map(function () { return false; }) : continuedFlags(els);
    var blocks = buildBlocks(els, contd, opts);
    var pages = [];
    var page = null;
    var y = 0;
    var locked = blocks.some(function (b) { return b.el.lock; });

    function labelFor(lockLabel) {
      if (lockLabel) return String(lockLabel);
      if (!pages.length) return '1';
      var prev = pages[pages.length - 1].label;
      if (!locked) return String(pages.length + 1);
      // Past the last locked page nothing can collide, so count on normally.
      if (!laterLock) return String((parseInt(prev, 10) || pages.length) + 1);
      var m = prev.match(/^(\d+)([A-Z]*)$/) || [null, prev, ''];
      return m[1] + (m[2] ? bump(m[2]) : 'A');
    }
    var laterLock = false;

    function newPage(lockLabel) {
      var label = labelFor(lockLabel);
      page = { index: pages.length, label: label, items: [], used: 0 };
      pages.push(page);
      y = 0;
    }

    function speakerOf(i) {
      for (var j = i; j >= 0; j -= 1) {
        if (blocks[j].kind === 'character') return { name: String(blocks[j].el.text || ''), block: j };
        if (!SPEECH[blocks[j].kind]) return null;
      }
      return null;
    }

    // Lines that have to fit for block i to be allowed to start here.
    function minStart(i, atTop, depth) {
      var b = blocks[i];
      if (!b) return 0;
      var before = atTop ? 0 : b.before;
      var n = b.lines.length;
      var d = depth || 0;
      switch (b.kind) {
        case 'scene-heading':
        case 'shot':
          return before + n + (d < 3 && blocks[i + 1] && !startsPage(i + 1) ? minStart(i + 1, false, d + 1) : 0);
        case 'character': {
          var need = before + n;
          var j = i + 1;
          while (blocks[j] && blocks[j].kind === 'parenthetical') { need += blocks[j].lines.length; j += 1; }
          if (blocks[j] && blocks[j].kind === 'dialogue') need += splitHead(blocks[j].lines.length);
          return need;
        }
        case 'parenthetical': {
          var after = blocks[i + 1];
          return n + (after && after.kind === 'dialogue' ? splitHead(after.lines.length) : 0);
        }
        case 'dialogue':
        case 'action':
          return before + splitHead(n);
        case 'dual':
          return before + (n > L / 2 ? 4 : n);
        default:
          return before + n;
      }
    }
    // Fewest lines a paragraph may leave behind: two on each side of a break,
    // so anything of three lines or less stays whole.
    function splitHead(n) { return n <= 3 ? n : 2; }

    function startsPage(i) {
      var b = blocks[i];
      if (!b) return false;
      if (b.el.pageBreak || (b.el.lock && !b.el.lock.offset)) return true;
      if (b.kind === 'act' && i > 0 && !/^\s*(END\b|TAG\s+OUT)/i.test(b.el.text || '')) return true;
      return i > 0 && blocks[i - 1].kind === 'act' && /^\s*END\b/i.test(blocks[i - 1].el.text || '');
    }

    var lastLock = -1;
    blocks.forEach(function (b, i) { if (b.el.lock) lastLock = i; });

    for (var i = 0; i < blocks.length; i += 1) {
      var b = blocks[i];
      laterLock = i <= lastLock;
      var forced = startsPage(i);
      if (!page) newPage(b.el.lock && !b.el.lock.offset ? b.el.lock.label : '');
      else if (forced) newPage(b.el.lock && !b.el.lock.offset ? b.el.lock.label : '');
      else if (y > 0 && y + minStart(i, false, 0) > L) startContinuation(i);

      var from = 0;
      var n = b.lines.length;
      while (from < n) {
        var before = from === 0 && y > 0 ? b.before : 0;
        var room = L - y - before;
        var left = n - from;
        var cut = 0;
        // A page locked mid-paragraph keeps its break near the same words.
        if (b.el.lock && b.el.lock.offset && from === 0) {
          for (var li = 1; li < n; li += 1) {
            if (lineStart(b.lines[li]) >= b.el.lock.offset) { cut = li; break; }
          }
          if (cut > room) cut = 0;
        }
        var lockedCut = cut > 0;
        var take;
        if (lockedCut) take = cut;
        else if (left <= room) take = left;
        else {
          take = Math.min(room, left - 2);
          if (take < 1) take = Math.max(1, room);
        }
        page.items.push({ block: i, from: from, to: from + take, y: y + before });
        y += before + take;
        page.used = y;
        from += take;
        if (from < n) {
          if (b.kind === 'dialogue') page.items.push({ more: true, y: y, block: i });
          newPage(lockedCut ? b.el.lock.label : '');
          if (b.kind === 'dialogue') contdLine(i);
        }
      }
    }
    if (!pages.length) newPage('');

    function lineStart(line) { return line.cells ? 0 : line.start; }

    // Breaking inside a speech (before a second parenthetical, say) needs the
    // same (MORE) / (CONT'D) pair as breaking inside a paragraph.
    function startContinuation(i) {
      var kind = blocks[i].kind;
      var mid = (kind === 'parenthetical' || kind === 'dialogue') && i > 0 &&
        SPEECH[blocks[i - 1].kind] && blocks[i - 1].kind !== 'character' && speakerOf(i);
      if (mid) page.items.push({ more: true, y: y, block: i });
      newPage('');
      if (mid) contdLine(i);
    }
    function contdLine(i) {
      var who = speakerOf(i);
      if (!who) return;
      var name = who.name.replace(/\s*\(\s*CONT(?:['\u2019]?D|INUED|\.)?\s*\.?\s*\)/ig, '').trim();
      page.items.push({ contd: true, y: 0, block: i, text: upper(name) + ' ' + CONTD });
      y = 1;
      page.used = 1;
    }

    return summarize(els, blocks, pages, L, contd, opts);
  }

  // Per-element and per-scene facts derived from the finished pages.
  function summarize(els, blocks, pages, L, contd, opts) {
    var info = els.map(function () { return null; });
    pages.forEach(function (p) {
      p.items.forEach(function (it) {
        if (it.more || it.contd) return;
        var b = blocks[it.block];
        for (var e = b.first; e <= b.last; e += 1) {
          if (!info[e]) info[e] = { page: p.index, y: it.y, lines: b.kind === 'dual' ? b.lines.length : b.lines.length, breaks: [], block: it.block };
        }
      });
    });
    // Where each page after the first begins, for the on-screen page view.
    var breaks = [];
    pages.forEach(function (p) {
      if (p.index === 0) return;
      var it = p.items.filter(function (x) { return !x.more && !x.contd; })[0];
      if (!it) return;
      var b = blocks[it.block];
      var prev = pages[p.index - 1];
      breaks.push({
        page: p.index,
        label: p.label,
        el: b.first,
        line: it.from,
        contd: (p.items.filter(function (x) { return x.contd; })[0] || {}).text || '',
        more: prev.items.some(function (x) { return x.more; }),
        blank: Math.max(0, L - prev.used)
      });
    });

    var heads = [];
    els.forEach(function (el, i) { if (el.type === 'scene-heading') heads.push(i); });
    var numbers = sceneNumbers(heads.map(function (i) { return els[i].num; }));
    var lastPage = pages[pages.length - 1];
    // With locked pages, the blank rest of a short page is not scene length.
    var locked = els.some(function (el) { return el.lock; });
    var pageStart = [];
    pages.reduce(function (sum, p, i) { pageStart[i] = sum; return sum + (locked ? p.used : L); }, 0);
    var end = pageStart[lastPage.index] + lastPage.used;
    var scenes = heads.map(function (i, s) {
      var at = info[i] || { page: 0, y: 0 };
      var start = pageStart[at.page] + at.y;
      var nextInfo = heads[s + 1] != null ? info[heads[s + 1]] : null;
      var stop = nextInfo ? pageStart[nextInfo.page] + nextInfo.y : end;
      var lines = Math.max(1, stop - start);
      return {
        el: i,
        last: (heads[s + 1] != null ? heads[s + 1] : els.length) - 1,
        number: numbers[s],
        page: at.page,
        pageLabel: pages[at.page].label,
        startLine: start,
        lines: lines,
        eighths: Math.max(1, Math.round(lines / L * 8)),
        heading: String(els[i].text || ''),
        omitted: !!els[i].omit
      };
    });
    return {
      linesPerPage: L,
      paper: PAPER[opts.paper] || PAPER.letter,
      elements: els,
      blocks: blocks,
      pages: pages,
      info: info,
      breaks: breaks,
      scenes: scenes,
      contd: contd,
      totalLines: end,
      eighths: els.length ? Math.max(1, Math.round(end / L * 8)) : 0
    };
  }

  function formatEighths(n) {
    var whole = Math.floor(n / 8);
    var rest = n % 8;
    if (!rest) return String(whole);
    return (whole ? whole + ' ' : '') + rest + '/8';
  }

  // --- Scene headings and reports ---------------------------------------------------
  function parseHeading(text) {
    var value = upper(String(text || '')).trim();
    var m = value.match(/^(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E|INT|EXT|EST)(?:\.|\s)\s*(.*)$/);
    var prefix = m ? m[1].replace(/\s+/g, '') : '';
    var rest = m ? m[2] : value;
    var parts = rest.split(/\s+[-\u2013\u2014]+\s+/);
    var time = parts.length > 1 ? parts[parts.length - 1].replace(/\.+$/, '').trim() : '';
    var location = (parts.length > 1 ? parts.slice(0, -1).join(' - ') : rest).replace(/\s*[-\u2013\u2014]\s*$/, '').trim();
    return {
      setting: !prefix ? '' : /\//.test(prefix) ? 'INT/EXT' : prefix.replace('.', ''),
      location: location,
      time: time
    };
  }

  function words(text) { return (String(text || '').match(/\S+/g) || []).length; }

  // One pass over the script for every report. Runtime uses the page-a-minute
  // rule; speech time uses 150 spoken words a minute.
  function analyze(layout) {
    var els = layout.elements;
    var cast = {};
    var scenes = layout.scenes.map(function (s) {
      var h = parseHeading(s.heading);
      return Object.assign({}, s, h, { cast: [], words: 0, dialogueWords: 0, actionWords: 0 });
    });
    var sceneOf = [];
    var si = -1;
    els.forEach(function (el, i) {
      if (si + 1 < scenes.length && scenes[si + 1].el === i) si += 1;
      sceneOf.push(si);
    });
    var speaker = '';
    var totals = { words: 0, dialogueWords: 0, actionWords: 0, speeches: 0 };
    els.forEach(function (el, i) {
      var type = el.type;
      var n = words(el.text);
      var sc = scenes[sceneOf[i]];
      totals.words += n;
      if (sc) sc.words += n;
      if (type === 'character') {
        speaker = cueName(el.text);
        if (!speaker) return;
        var c = cast[speaker] || (cast[speaker] = { name: speaker, speeches: 0, words: 0, scenes: [], first: i, longest: 0, run: 0 });
        c.speeches += 1;
        c.run = 0;
        totals.speeches += 1;
        if (sc && c.scenes.indexOf(sceneOf[i]) === -1) { c.scenes.push(sceneOf[i]); sc.cast.push(speaker); }
      } else if (type === 'dialogue') {
        totals.dialogueWords += n;
        if (sc) sc.dialogueWords += n;
        if (speaker && cast[speaker]) {
          cast[speaker].words += n;
          cast[speaker].run += n;
          cast[speaker].longest = Math.max(cast[speaker].longest, cast[speaker].run);
        }
      } else if (type !== 'parenthetical') {
        speaker = '';
        if (type === 'action') {
          totals.actionWords += n;
          if (sc) sc.actionWords += n;
        }
      }
    });
    var list = Object.keys(cast).map(function (k) { return cast[k]; })
      .sort(function (a, b) { return b.words - a.words || b.speeches - a.speeches; });
    var locations = {};
    scenes.forEach(function (s, idx) {
      if (!s.location) return;
      var key = s.location;
      var l = locations[key] || (locations[key] = { name: key, scenes: [], eighths: 0, settings: {}, times: {} });
      l.scenes.push(idx);
      l.eighths += s.eighths;
      if (s.setting) l.settings[s.setting] = true;
      if (s.time) l.times[s.time] = true;
    });
    var used = layout.totalLines / layout.linesPerPage;
    return {
      pages: layout.pages.length,
      eighths: layout.eighths,
      seconds: Math.round(used * 60),
      words: totals.words,
      dialogueWords: totals.dialogueWords,
      actionWords: totals.actionWords,
      speeches: totals.speeches,
      scenes: scenes,
      sceneOf: sceneOf,
      cast: list,
      locations: Object.keys(locations).map(function (k) {
        var l = locations[k];
        return { name: l.name, scenes: l.scenes, eighths: l.eighths, settings: Object.keys(l.settings), times: Object.keys(l.times) };
      }).sort(function (a, b) { return b.eighths - a.eighths || a.name.localeCompare(b.name); })
    };
  }

  // --- Format check --------------------------------------------------------------------
  function editDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    var prev = [];
    for (var j = 0; j <= b.length; j += 1) prev.push(j);
    for (var i = 1; i <= a.length; i += 1) {
      var row = [i];
      for (j = 1; j <= b.length; j += 1) {
        row.push(Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
      }
      prev = row;
    }
    return prev[b.length];
  }

  // Things a script coordinator would circle. Each issue points at an element
  // so the app can jump to it.
  function lint(layout) {
    var els = layout.elements;
    var out = [];
    var add = function (el, code, message, fix) { out.push({ el: el, code: code, message: message, fix: fix || null }); };
    var names = {};
    els.forEach(function (el, i) {
      var text = String(el.text || '').trim();
      var prev = els[i - 1];
      var next = els[i + 1];
      if (!text || text === '()') {
        if (i < els.length - 1 && el.type !== 'action') add(i, 'empty', 'Empty ' + el.type.replace('-', ' ') + ' line.', { action: 'remove' });
        else if (i < els.length - 1) add(i, 'empty', 'Extra blank line. The page already adds the space.', { action: 'remove' });
        return;
      }
      if (el.type === 'scene-heading' && !el.omit) {
        var h = parseHeading(text);
        if (!h.setting) add(i, 'no-setting', 'Scene heading has no INT. or EXT.');
        else if (!h.location) add(i, 'no-location', 'Scene heading has no location.');
        else if (!h.time) add(i, 'no-time', 'Scene heading has no time of day.', { action: 'append', text: ' - DAY' });
      }
      if (el.type === 'character') {
        var name = cueName(text);
        if (name) (names[name] || (names[name] = [])).push(i);
        if (!next || ['dialogue', 'parenthetical'].indexOf(next.type) === -1) add(i, 'no-speech', name + ' has a cue but no line.');
      }
      if ((el.type === 'dialogue' || el.type === 'parenthetical') && (!prev || !SPEECH[prev.type])) {
        add(i, 'no-cue', 'This ' + el.type + ' has no character above it.');
      }
      if (el.type === 'parenthetical' && next && next.type !== 'dialogue') {
        add(i, 'dangling-paren', 'Parenthetical is not followed by dialogue.');
      }
      if (el.type === 'action') {
        var lines = wrapElement(text, SPEC.action).length;
        if (lines > 5) add(i, 'long-action', 'Action runs ' + lines + ' lines. Four or fewer reads faster.');
        if (/ {2,}\S/.test(text.replace(/[.!?:]["\u201d\u2019')]* {2}/g, '. '))) add(i, 'double-space', 'Double space inside the line.', { action: 'collapse' });
      }
    });
    var list = Object.keys(names);
    for (var a = 0; a < list.length; a += 1) {
      for (var b = a + 1; b < list.length; b += 1) {
        var x = list[a];
        var z = list[b];
        if (x.length < 4 || z.length < 4) continue;
        if (/\d/.test(x + z)) continue;
        if (editDistance(x, z) !== 1) continue;
        var rare = names[x].length <= names[z].length ? x : z;
        var common = rare === x ? z : x;
        add(names[rare][0], 'similar-name', rare + ' and ' + common + ' look like the same character.', { action: 'rename', from: rare, to: common });
      }
    }
    return out.sort(function (p, q) { return p.el - q.el; });
  }

  // --- Compare two drafts -----------------------------------------------------------------
  // Paragraph-level diff: [{ op: 'same'|'add'|'del'|'edit', a, b }].
  function compare(before, after) {
    var key = function (el) { return el.type + '|' + String(el.text || '').trim(); };
    var A = (before || []).filter(function (e) { return String(e.text || '').trim(); });
    var B = (after || []).filter(function (e) { return String(e.text || '').trim(); });
    var ka = A.map(key);
    var kb = B.map(key);
    var s = 0;
    while (s < ka.length && s < kb.length && ka[s] === kb[s]) s += 1;
    var ea = ka.length;
    var eb = kb.length;
    while (ea > s && eb > s && ka[ea - 1] === kb[eb - 1]) { ea -= 1; eb -= 1; }
    var n = ea - s;
    var m = eb - s;
    var ops = [];
    var i;
    for (i = 0; i < s; i += 1) ops.push({ op: 'same', a: A[i], b: B[i] });
    if (n * m > 25000000) {
      for (i = s; i < ea; i += 1) ops.push({ op: 'del', a: A[i] });
      for (i = s; i < eb; i += 1) ops.push({ op: 'add', b: B[i] });
    } else {
      var dp = [];
      for (i = 0; i <= n; i += 1) dp.push(new Uint16Array(m + 1));
      for (i = n - 1; i >= 0; i -= 1) {
        for (var j = m - 1; j >= 0; j -= 1) {
          dp[i][j] = ka[s + i] === kb[s + j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      var x = 0;
      var y = 0;
      while (x < n || y < m) {
        if (x < n && y < m && ka[s + x] === kb[s + y]) { ops.push({ op: 'same', a: A[s + x], b: B[s + y] }); x += 1; y += 1; }
        else if (x < n && (y >= m || dp[x + 1][y] >= dp[x][y + 1])) { ops.push({ op: 'del', a: A[s + x] }); x += 1; }
        else { ops.push({ op: 'add', b: B[s + y] }); y += 1; }
      }
    }
    for (i = ea; i < ka.length; i += 1) ops.push({ op: 'same', a: A[i], b: B[eb + (i - ea)] });
    // A removed paragraph directly followed by an added one of the same type
    // is an edit of that paragraph.
    var out = [];
    for (i = 0; i < ops.length; i += 1) {
      if (ops[i].op !== 'del') { out.push(ops[i]); continue; }
      var dels = [];
      while (i < ops.length && ops[i].op === 'del') { dels.push(ops[i]); i += 1; }
      var adds = [];
      while (i < ops.length && ops[i].op === 'add') { adds.push(ops[i]); i += 1; }
      i -= 1;
      while (dels.length && adds.length && dels[0].a.type === adds[0].b.type) {
        out.push({ op: 'edit', a: dels.shift().a, b: adds.shift().b });
      }
      out = out.concat(dels, adds);
    }
    return out;
  }

  var api = {
    SPEC: SPEC,
    canBreak: canBreak,
    DUAL_SPEC: DUAL_SPEC,
    DUAL_RIGHT_X: DUAL_RIGHT_X,
    PAPER: PAPER,
    CONTD: CONTD,
    upper: upper,
    wrap: wrap,
    cueName: cueName,
    hasContd: hasContd,
    continuedFlags: continuedFlags,
    changedRanges: changedRanges,
    sceneNumbers: sceneNumbers,
    paginate: paginate,
    formatEighths: formatEighths,
    parseHeading: parseHeading,
    analyze: analyze,
    lint: lint,
    compare: compare
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WTLayout = api;
})(typeof window !== 'undefined' ? window : null);
