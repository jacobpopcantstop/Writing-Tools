/**
 * Courius - your writing, day by day
 *
 * Counts the words you type and the time you spend typing them, per script
 * and per day. It lives in this browser like everything else.
 *
 * What counts: words you type. Words that arrive some other way (pasted,
 * imported, merged, or typed by a co-writer) do not, and moving a scene is
 * neither writing nor cutting. A pause settles a burst, so fixing a typo or
 * rewording on the spot is not counted twice, and undo takes its words back.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WTWriting = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PAUSE = 5 * 60000;      // a longer gap between two edits is not writing time
  const NEW_SESSION = 30 * 60000;
  const two = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  const fromKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);

  // { days: { '2026-12-22': { n: sessions, g: goal, d: { scriptId: [added, cut, seconds] } } }, names: { scriptId: name } }
  function clean(log) {
    const out = { days: {}, names: {} };
    if (!log || typeof log !== 'object') return out;
    Object.entries(log.days || {}).forEach(([key, day]) => {
      if (!/^\d{4}-\d\d-\d\d$/.test(key) || !day || typeof day.d !== 'object' || !day.d) return;
      const d = {};
      Object.entries(day.d).forEach(([id, v]) => { if (Array.isArray(v)) d[id] = [0, 1, 2].map((i) => Math.max(0, Number(v[i]) || 0)); });
      out.days[key] = { n: Math.max(0, Number(day.n) || 0), g: Math.max(0, Number(day.g) || 0), d: d };
    });
    Object.entries(log.names || {}).forEach(([id, name]) => { out.names[id] = String(name); });
    return out;
  }
  // Adds one script's numbers to a day. They may be negative, when undoing.
  function add(log, key, id, change) {
    const day = log.days[key] || (log.days[key] = { n: 0, g: 0, d: {} });
    const was = day.d[id] || [0, 0, 0];
    day.d[id] = was.map((v, i) => Math.max(0, v + (change[i] || 0)));
    day.n += change[3] || 0;
    return day;
  }
  function sum(day, id) {
    const out = { added: 0, cut: 0, seconds: 0, sessions: day ? day.n : 0, goal: day ? day.g : 0 };
    if (!day) return out;
    Object.entries(day.d).forEach(([doc, v]) => { if (!id || id === doc) { out.added += v[0]; out.cut += v[1]; out.seconds += v[2]; } });
    return out;
  }

  // Bars for the chart: the last 30 days, 12 weeks (from Monday) or 12 months.
  function bars(log, range, now, id) {
    const out = [];
    const make = (from, to, label, short) => {
      const bar = { from: dayKey(from), to: dayKey(to), label: label, short: short, added: 0, cut: 0, seconds: 0, sessions: 0, goal: 0, days: 0 };
      for (let d = from; dayKey(d) <= bar.to; d = addDays(d, 1)) {
        const s = sum(log.days[dayKey(d)], id);
        ['added', 'cut', 'seconds', 'sessions', 'goal'].forEach((k) => { bar[k] += s[k]; });
        if (s.added || s.cut) bar.days += 1;
      }
      out.push(bar);
    };
    const say = (d, o) => d.toLocaleDateString(undefined, o);
    if (range === 'months') {
      for (let i = 11; i >= 0; i -= 1) {
        const from = new Date(now.getFullYear(), now.getMonth() - i, 1, 12);
        make(from, new Date(from.getFullYear(), from.getMonth() + 1, 0, 12), say(from, { month: 'long', year: 'numeric' }), say(from, { month: 'short' }));
      }
    } else if (range === 'weeks') {
      const monday = addDays(now, -((now.getDay() + 6) % 7));
      for (let i = 11; i >= 0; i -= 1) {
        const from = addDays(monday, -7 * i);
        make(from, addDays(from, 6), 'Week of ' + say(from, { month: 'long', day: 'numeric' }), say(from, { month: 'short', day: 'numeric' }));
      }
    } else {
      for (let i = 29; i >= 0; i -= 1) {
        const d = addDays(now, -i);
        make(d, d, say(d, { weekday: 'long', month: 'long', day: 'numeric' }), say(d, { month: 'short', day: 'numeric' }));
      }
    }
    return out;
  }
  // Days in a row with writing. Today only counts once something is written,
  // but not having written yet today does not end the run.
  function streak(log, now) {
    const wrote = (key) => sum(log.days[key]).added > 0;
    let current = 0;
    let d = wrote(dayKey(now)) ? now : addDays(now, -1);
    while (wrote(dayKey(d))) { current += 1; d = addDays(d, -1); }
    let best = 0;
    let run = 0;
    let last = '';
    Object.keys(log.days).filter(wrote).sort().forEach((key) => {
      run = last && dayKey(addDays(fromKey(last), 1)) === key ? run + 1 : 1;
      last = key;
      best = Math.max(best, run);
    });
    return { current: current, best: best };
  }
  function niceMax(n) {
    if (n <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(n)));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= n);
  }
  function duration(seconds) {
    const m = Math.round(seconds / 60);
    if (!seconds) return '0 min';
    if (m < 1) return 'under a minute';
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + m % 60 + ' min' : '');
  }

  const countWords = (html) => (html.replace(/<br[^>]*>/g, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;|\u00a0/g, ' ').match(/\S+/g) || []).length;
  // How many words went from one list of lines to the next. Only the part
  // between the first and last changed line is looked at.
  function shift(before, after) {
    let s = 0;
    while (s < before.length && s < after.length && before[s] === after[s]) s += 1;
    let e = 0;
    while (e < before.length - s && e < after.length - s && before[before.length - 1 - e] === after[after.length - 1 - e]) e += 1;
    const n = (list) => list.slice(s, list.length - e).reduce((sum, h) => sum + countWords(h), 0);
    return n(after) - n(before);
  }

  /**
   * Turns single edits into [added, cut, seconds, new sessions].
   * put(change) is called whenever there is something to write down.
   */
  function meter(put, clock) {
    const time = clock || Date.now;
    let burst = 0;
    let last = 0;
    const words = (n) => { if (n) put(n > 0 ? [n, 0, 0, 0] : [0, -n, 0, 0]); };
    return {
      edit: function (kind, delta, moved) {
        const now = time();
        const gap = now - last;
        if (last && gap >= 0 && gap <= PAUSE) put([0, 0, gap / 1000, 0]);
        else if (!last || gap > NEW_SESSION) put([0, 0, 0, 1]);
        last = now;
        if (kind === 'outside') { this.settle(); return; }
        if (kind === 'undo') { this.settle(); if (delta < 0) put([delta, 0, 0, 0]); if (delta > 0) put([0, -delta, 0, 0]); return; }
        if (kind === 'redo') { this.settle(); words(delta); return; }
        // Pasting back what was cut undoes the cut. Anything more came from elsewhere.
        if (kind === 'paste') { this.settle(); if (delta < 0) words(delta); else if (delta > 0) put([0, -Math.min(delta, moved ? moved() : 0), 0, 0]); return; }
        burst += delta;
      },
      settle: function () { const n = burst; burst = 0; words(n); },
      pending: function () { return Math.max(0, burst); }
    };
  }

  return { clean: clean, add: add, sum: sum, bars: bars, streak: streak, shift: shift, countWords: countWords, meter: meter, niceMax: niceMax, duration: duration, dayKey: dayKey, addDays: addDays, PAUSE: PAUSE, NEW_SESSION: NEW_SESSION };
});

// ===== In Courius =====

if (typeof wordListeners !== 'undefined') {
  /* eslint-disable no-var */
  var WRITING_KEY = 'writingtools_courius_writing_v1';
  var Writing = { log: null, doc: '', timer: 0, range: 'days', measure: 'words', script: '' };

  var readWriting = function () { return WTWriting.clean(readJson(WRITING_KEY, null)); };
  // Every note is a small change to the stored log, so two tabs can both write.
  var putWriting = function (change) {
    if (change.every((n) => !n)) return;
    const log = readWriting();
    const id = Writing.doc || getActiveDocId();
    const day = WTWriting.add(log, WTWriting.dayKey(new Date()), id, change);
    day.g = prefs.goal || 0;
    const doc = getDocs().find((d) => d.id === id);
    if (doc) log.names[id] = doc.name || 'Untitled Script';
    safeSet(WRITING_KEY, JSON.stringify(log));
    Writing.log = log;
  };
  // Time is written down with the words, not on every key.
  var heldSeconds = 0;
  var putTime = function () { if (heldSeconds) { const s = Math.round(heldSeconds); heldSeconds = 0; putWriting([0, 0, s, 0]); } };
  var Meter = WTWriting.meter((change) => {
    if (change[2] && !change[0] && !change[1] && !change[3]) { heldSeconds += change[2]; return; }
    const s = Math.round(heldSeconds);
    heldSeconds = 0;
    putWriting([change[0], change[1], s, change[3]]);
  });
  var settleWriting = function () { clearTimeout(Writing.timer); Writing.timer = 0; Meter.settle(); putTime(); };

  // Labels of edits whose words you did not write just now.
  var OUTSIDE = /^(going back to a draft|merging|scenes from BeatHive|insert|clear|title page)/;
  wordListeners.push((kind, label, delta) => {
    // What was still being counted belongs to the script it was typed in.
    if (Writing.doc !== getActiveDocId()) { settleWriting(); Writing.doc = getActiveDocId(); }
    const back = kind === 'undo' || kind === 'redo';
    const foreign = OUTSIDE.test(label || '') || (back && label === 'paste');
    Meter.edit(foreign ? 'outside' : back ? kind : label === 'paste' ? 'paste' : 'typed', delta, () => WTWriting.sum(Writing.log.days[WTWriting.dayKey(new Date())], Writing.doc).cut);
    clearTimeout(Writing.timer);
    Writing.timer = setTimeout(settleWriting, 3000);
  });
  window.addEventListener('pagehide', settleWriting);
  document.addEventListener('visibilitychange', () => { if (document.hidden) settleWriting(); });
  window.addEventListener('storage', (e) => { if (e.key === WRITING_KEY) { Writing.log = readWriting(); renderStatus(); } });

  // Until now the goal kept only a start and an end count for the current day.
  (function () {
    Writing.log = readWriting();
    const old = readJson('writingtools_courius_day_v1', null);
    if (!old || !old.from || !old.now) return;
    const [y, m, d] = String(old.date).split('-').map(Number);
    if (y && m && d) {
      const key = WTWriting.dayKey(new Date(y, m - 1, d));
      if (!Writing.log.days[key]) Object.keys(old.from).forEach((id) => { const n = (old.now[id] || 0) - old.from[id]; if (n > 0) WTWriting.add(Writing.log, key, id, [n, 0, 0, 0]); });
      safeSet(WRITING_KEY, JSON.stringify(Writing.log));
    }
    try { localStorage.removeItem('writingtools_courius_day_v1'); } catch (_) {}
  })();

  var wordsToday = function () { return WTWriting.sum(Writing.log.days[WTWriting.dayKey(new Date())]).added + Meter.pending(); };

  // ----- The panel -----

  var signed = function (n) { return (n < 0 ? '−' : '') + Math.abs(n).toLocaleString(); };
  var plural = function (n, one) { return n.toLocaleString() + ' ' + one + (n === 1 ? '' : 's'); };

  var writingChart = function (list, measure, goal) {
    const hours = measure === 'time' && list.some((b) => b.seconds > 5400);
    const value = (b) => measure === 'time' ? b.seconds / (hours ? 3600 : 60) : b.added;
    const top = WTWriting.niceMax(Math.max(goal, ...list.map(value)));
    const unit = (measure === 'time' ? hours ? ' hour' : ' minute' : ' word') + (top === 1 ? '' : 's');
    const every = list.length > 12 ? 7 : isPhone() ? 3 : 1;
    const cols = list.map((b, i) => {
      const v = value(b);
      const tip = b.label + '\n' + plural(b.added, 'word') + (b.cut ? ', ' + plural(b.cut, 'word') + ' cut' : '') + '\n' + WTWriting.duration(b.seconds) + (b.from !== b.to ? '\n' + plural(b.days, 'day') + ' with writing' : '');
      return '<button type="button" tabindex="' + (i === list.length - 1 ? 0 : -1) + '" data-bar style="--h:' + (v ? Math.max(1.5, v / top * 100) : 0) + '%" data-tip="' + escapeHtml(tip) + '" aria-label="' + escapeHtml(tip.replace(/\n/g, ', ')) + '"><i></i>' +
        ((list.length - 1 - i) % every === 0 ? '<span>' + escapeHtml(b.short) + '</span>' : '') + '</button>';
    }).join('');
    return '<div class="days' + (list.length > 12 ? '' : ' few') + '" role="group" aria-label="' + (measure === 'time' ? 'Minutes' : 'Words') + ' written. Arrow keys move between bars.">' +
      '<div class="level" style="--at:100%"><span>' + top.toLocaleString() + unit + '</span></div>' +
      (goal ? '<div class="level goal' + (goal / top > .88 ? ' under' : '') + '" style="--at:' + goal / top * 100 + '%"><span>Goal ' + goal.toLocaleString() + '</span></div>' : '') + cols + '</div>';
  };

  var drawWriting = function () {
    const now = new Date();
    const log = Writing.log = readWriting();
    const box = SHEET.querySelector('#writing');
    if (!box) return;
    const today = WTWriting.sum(log.days[WTWriting.dayKey(now)]);
    const week = WTWriting.bars(log, 'weeks', now).pop();
    const run = WTWriting.streak(log, now);
    const tile = (label, v, note) => '<div class="tile"><span>' + label + '</span><strong>' + v + '</strong><small>' + note + '</small></div>';
    box.querySelector('.tiles').innerHTML =
      tile('Today', today.added.toLocaleString(), prefs.goal ? (today.added >= prefs.goal ? 'goal met, ' : 'of ' + prefs.goal.toLocaleString() + ', ') + WTWriting.duration(today.seconds) : 'words, ' + WTWriting.duration(today.seconds)) +
      tile('This week', week.added.toLocaleString(), 'words, ' + WTWriting.duration(week.seconds)) +
      tile('Days in a row', run.current, run.best > run.current ? 'best ' + run.best : run.current > 1 ? 'your best yet' : 'counts any day you write');

    const list = WTWriting.bars(log, Writing.range, now, Writing.script);
    const any = list.some((b) => b.added || b.cut || b.seconds);
    const goal = Writing.range === 'days' && Writing.measure === 'words' && !Writing.script ? prefs.goal || 0 : 0;
    box.querySelector('.chart').innerHTML = any ? writingChart(list, Writing.measure, goal) : '<p class="empty">Nothing here yet. It fills in as you type.</p>';
    const rows = list.filter((b) => b.added || b.cut || b.seconds).reverse();
    box.querySelector('.numbers').hidden = !rows.length;
    box.querySelector('.numbers div').innerHTML = '<table><thead><tr><th>' + { days: 'Day', weeks: 'Week', months: 'Month' }[Writing.range] + '</th><th class="n">Words</th><th class="n">Cut</th><th class="n">Net</th><th class="n">Time</th>' + (Writing.script ? '' : '<th class="n">Sessions</th>') + '</tr></thead><tbody>' +
      rows.map((b) => '<tr><td>' + escapeHtml(b.label) + '</td><td class="n">' + b.added.toLocaleString() + '</td><td class="n">' + b.cut.toLocaleString() + '</td><td class="n">' + signed(b.added - b.cut) + '</td><td class="n">' + WTWriting.duration(b.seconds) + '</td>' + (Writing.script ? '' : '<td class="n">' + b.sessions + '</td>') + '</tr>').join('') + '</tbody></table>';
  };

  var writingCsv = function () {
    const log = readWriting();
    const cell = (v) => { const s = String(v == null ? '' : v); return '"' + (/^[=+\-@]/.test(s) && !/^-?\d+$/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'; };
    const rows = [['Date', 'Script', 'Words', 'Cut', 'Net', 'Minutes', 'Goal that day']];
    Object.keys(log.days).sort().forEach((key) => Object.entries(log.days[key].d).forEach(([id, v]) => rows.push([key, log.names[id] || 'Deleted script', v[0], v[1], v[0] - v[1], Math.round(v[2] / 60), log.days[key].g || ''])));
    download('\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8', 'courius-writing.csv');
  };

  var openWriting = function () {
    settleWriting();
    const log = Writing.log = readWriting();
    const ids = new Set();
    Object.values(log.days).forEach((day) => Object.keys(day.d).forEach((id) => ids.add(id)));
    const names = new Map(getDocs().map((d) => [d.id, d.name || 'Untitled Script']));
    if (Writing.script && !ids.has(Writing.script)) Writing.script = '';
    const seg = (key, list) => '<div class="seg" data-set="' + key + '">' + list.map(([v, l]) => '<button type="button" value="' + v + '" aria-pressed="' + (Writing[key] === v) + '">' + l + '</button>').join('') + '</div>';
    openSheet('Your writing', '<div id="writing"><div class="tiles"></div>' +
      '<div class="filters">' + seg('range', [['days', '30 days'], ['weeks', '12 weeks'], ['months', '12 months']]) + seg('measure', [['words', 'Words'], ['time', 'Time']]) +
      (ids.size > 1 ? '<select class="field" id="w-script" aria-label="Script"><option value="">All scripts</option>' + Array.from(ids, (id) => '<option value="' + escapeHtml(id) + '"' + (id === Writing.script ? ' selected' : '') + '>' + escapeHtml(names.get(id) || (log.names[id] || 'Deleted script') + ' (deleted)') + '</option>').join('') + '</select>' : '') + '</div>' +
      '<div class="chart"></div><details class="numbers"><summary>The numbers</summary><div class="table-wrap"></div></details>' +
      '<label class="goal-row">Daily goal <input class="field" type="number" min="0" step="50" id="w-goal" value="' + (prefs.goal || '') + '" placeholder="Off"> words</label>' +
      '<p class="muted">Counts what you type, in every script. Pasted and imported text and a co-writer’s lines are left out, and so are pauses over five minutes. It stays in this browser.</p></div>', {
      wide: true, foot: '<button type="button" class="btn" id="w-csv">' + icon('download') + 'CSV</button><button type="button" class="btn primary" data-close>Done</button>'
    });
    const box = SHEET.querySelector('#writing');
    box.querySelectorAll('[data-set]').forEach((s) => s.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      Writing[s.dataset.set] = b.value;
      s.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      drawWriting();
    }));
    if ($('w-script')) $('w-script').addEventListener('change', () => { Writing.script = $('w-script').value; drawWriting(); });
    $('w-goal').addEventListener('input', () => { setPref('goal', Math.max(0, parseInt($('w-goal').value, 10) || 0)); drawWriting(); renderStatus(); });
    $('w-csv').addEventListener('click', writingCsv);
    box.addEventListener('keydown', (e) => {
      const at = e.target.closest('[data-bar]');
      const step = { ArrowLeft: -1, ArrowRight: 1, Home: -1e3, End: 1e3 }[e.key];
      if (!at || !step) return;
      e.preventDefault();
      const all = Array.from(box.querySelectorAll('[data-bar]'));
      const next = all[Math.max(0, Math.min(all.length - 1, all.indexOf(at) + step))];
      at.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    });
    drawWriting();
  };
}
