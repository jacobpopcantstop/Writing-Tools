/**
 * Synax - Twists
 *
 * "This, but that": take a topic people are talking about and bend it. This
 * used to be its own page, ThisButThat.html, and still reads and writes the
 * same saved work, so nothing made there is lost.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SynaxTwists = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CACHE_KEY = 'thisButThat_cachedTwists_v2';
  var HISTORY_KEY = 'thisButThatHistory';
  var REV_KEY = 'writingtools_thisbutthat_revision_v1';
  var SNAPSHOTS_KEY = 'writingtools_thisbutthat_snapshots_v1';
  // Used when Wikipedia cannot be reached: [topic, one line about it].
  var BUILT_IN = [
    ['Escape rooms', 'Strangers pay to be locked in and solve puzzles against a clock.'],
    ['Neighborhood watch', 'Volunteers keep an eye on their own street.'],
    ['Airport security', 'Shoes off, laptops out, no jokes.'],
    ['Wedding toasts', 'A nervous speech in front of everyone the couple knows.'],
    ['Open houses', 'Wandering through a stranger\'s home with a flyer.'],
    ['Jury duty', 'Twelve people who would rather be elsewhere decide something important.'],
    ['Book clubs', 'A monthly talk about a book half the room has read.'],
    ['Tech support', 'One person describes a screen another person cannot see.'],
    ['Museum tours', 'A guide, a group, and one person with too many questions.'],
    ['Haunted houses', 'Teenagers in makeup try to scare paying customers.'],
    ['Parent-teacher conferences', 'Ten minutes to hear how your child is really doing.'],
    ['Group therapy', 'A circle of chairs and one box of tissues.'],
    ['Renaissance fairs', 'Turkey legs, corsets and committed accents.'],
    ['Gym memberships', 'Easy to start, very hard to cancel.'],
    ['School plays', 'Low budgets and enormous feelings.'],
    ['Weather forecasts', 'Confident guesses about tomorrow.'],
    ['Dog shows', 'Animals judged by strict standards they have never read.'],
    ['Office birthday parties', 'A sheet cake in a conference room.'],
    ['Pirate ships', 'A strict workplace with a loose dress code.'],
    ['Lost and found', 'A box of things nobody came back for.'],
    ['Cooking competitions', 'Dinner, but there is a countdown.'],
    ['Mall Santas', 'A seasonal job with very specific requests.'],
    ['Self-checkout', 'The machine believes you are stealing.'],
    ['Homeowners associations', 'Neighbors with the power to measure your grass.'],
    ['Magic shows', 'A volunteer from the audience, please.'],
    ['Driving tests', 'A stranger with a clipboard in the passenger seat.'],
    ['Silent retreats', 'A week without talking, with other people.'],
    ['Garage sales', 'Haggling over a stranger\'s lamp at seven in the morning.'],
    ['Time travel', 'Going back to fix one thing.'],
    ['Job interviews', 'Where do you see yourself in five years?']
  ];
  var BLOCKED = /(?:^|[\s_./-])(xxx|porn|hentai|xvideos|xnxx|onlyfans|murder|massacre|shooting|homicide|suicide|serial_killer|deaths_in|ruby_franke|epstein)(?:$|[\s_./-])/i;

  // ----- Everything ever written, in one list -----

  var words = function (list) { return (Array.isArray(list) ? list : []).map(function (t) { return String(t || '').trim(); }).filter(Boolean); };
  function cleanHistory(list) { return (Array.isArray(list) ? list : []).filter(function (e) { return e && e.prompt && e.prompt.text && Array.isArray(e.twists); }); }
  function cleanCache(list) { return (Array.isArray(list) ? list : []).filter(function (e) { return e && e.topic && typeof e.topic.text === 'string' && words(e.twists).length; }); }
  function stamp(e) { return new Date(e.timestamp || (Number(e.id) > 1e11 ? Number(e.id) : e.date) || 0).getTime() || 0; }

  // One entry per topic with every twist made for it, newest topic first. The
  // cache holds several half-finished copies of a topic, so repeats are folded.
  function collect(history, cache) {
    var topics = new Map();
    var add = function (topic, twists, at) {
      var key = topic.text.trim().toLowerCase();
      var have = topics.get(key);
      if (!have) { have = { text: topic.text.trim(), description: '', related: topic.related || [], twists: [], at: 0 }; topics.set(key, have); }
      if (!have.description && topic.description) have.description = String(topic.description);
      words(twists).forEach(function (t) { if (!have.twists.some(function (x) { return x.toLowerCase() === t.toLowerCase(); })) have.twists.push(t); });
      have.at = Math.max(have.at, at);
    };
    cleanCache(cache).forEach(function (e) { add(e.topic, e.twists, stamp(e)); });
    cleanHistory(history).slice().reverse().forEach(function (e) { add(e.prompt, e.twists, stamp(e)); });
    return Array.from(topics.values()).filter(function (t) { return t.twists.length; }).sort(function (a, b) { return b.at - a.at; });
  }
  // Takes one twist (or, with to, renames it) out of every saved copy of a topic.
  function without(list, topicText, twist, to) {
    var same = function (a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); };
    return list.map(function (e) {
      if (!same((e.topic || e.prompt).text, topicText) || !e.twists.some(function (t) { return same(t, twist); })) return e;
      var twists = to ? e.twists.map(function (t) { return same(t, twist) ? to : t; }) : e.twists.filter(function (t) { return !same(t, twist); });
      return Object.assign({}, e, { twists: twists }, e.signature ? { signature: e.topic.text + '::' + twists.join('||') } : null);
    }).filter(function (e) { return e.twists.length; });
  }
  function firstLine(text) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    var m = s.match(/^.{20,240}?[.!?](?=\s|$)/);
    return m ? m[0] : s.slice(0, 200);
  }
  function exportText(list) {
    return list.map(function (t) {
      return t.text.toUpperCase() + (t.at ? ' (' + new Date(t.at).toLocaleDateString() + ')' : '') + '\n' + (t.description ? firstLine(t.description) + '\n' : '') +
        t.twists.map(function (w, i) { return (i + 1) + '. ' + t.text + ', but ' + w; }).join('\n');
    }).join('\n\n') + (list.length ? '\n' : '');
  }
  function award(count) { return count >= 5 ? 'gold' : count === 4 ? 'silver' : count === 3 ? 'bronze' : ''; }
  function pickFresh(list, count, used) {
    var all = Array.from(new Set(words(list)));
    var fresh = all.filter(function (t) { return !used.has(t.toLowerCase()); });
    var pool = (fresh.length >= count ? fresh : all).slice();
    var out = [];
    while (out.length < count && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    return out;
  }
  function isBlocked(title) { return BLOCKED.test(String(title).replace(/ /g, '_')); }
  function trendingTitles(list) {
    return list.filter(function (a) { return !/^(Main_Page$|Search$|List_of_|Lists_of_|(Special|User|Wikipedia|Portal|File|Help|Category|Talk|Template|Draft)(_talk)?:)/.test(a) && !isBlocked(a); })
      .slice(0, 60).map(function (a) { return a.replace(/_/g, ' '); });
  }
  function builtIn(name) { return { text: name, description: BUILT_IN.filter(function (t) { return t[0] === name; })[0][1], related: [] }; }

  // ----- The panel -----

  /**
   * o.notify(message, level), o.offline(), o.pinned(word), o.pin(word),
   * o.changed(text): something to say about where the topics came from
   */
  function mount(el, o) {
    var state = { topics: [], at: 0, twists: [], byTopic: {}, history: [], open: false, loading: false, batch: 0 };
    var known = 0;
    var ready = false;
    var turn = 0;
    var $ = function (name) { return el.querySelector('[data-t="' + name + '"]'); };
    var read = function (key) { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch (_) { return []; } };
    var getCache = function () { return cleanCache(read(CACHE_KEY)); };
    var getSnaps = function () { var s = read(SNAPSHOTS_KEY); return Array.isArray(s) ? s : []; };
    var topic = function () { return state.topics[state.at]; };

    function saveSnapshot(payload, reason) {
      try {
        localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify([{ id: 'snap_' + Date.now() + '_' + Math.floor(Math.random() * 1e5), at: new Date().toISOString(), reason: reason, sourceTab: 'synax', meta: {}, payload: payload }].concat(getSnaps()).slice(0, 20)));
      } catch (_) {}
    }
    // Another tab may have saved since; both lists are only ever added to.
    function save(history, cache) {
      var rev = parseInt(localStorage.getItem(REV_KEY) || '0', 10) || 0;
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache.slice(-250)));
        known = Math.max(rev, known) + 1;
        localStorage.setItem(REV_KEY, String(known));
        return true;
      } catch (_) { o.notify('This browser’s storage is full, so the twist was not saved', 'error'); return false; }
    }
    // The twists on screen are kept as they are written, not only on Save.
    function keep(was, now) {
      var t = topic();
      if (!t) return;
      state.byTopic[t.text] = state.twists.slice();
      var cache = getCache().filter(function (e) { return e.id !== state.batch; });
      if (state.twists.length) cache.push({ id: state.batch, timestamp: new Date().toISOString(), signature: t.text + '::' + state.twists.join('||'), topic: t, twists: state.twists.slice() });
      state.history = cleanHistory(read(HISTORY_KEY));
      // A twist changed or removed here must not come back from an older copy.
      if (was) { cache = without(cache, t.text, was, now); state.history = without(state.history, t.text, was, now); }
      save(state.history, cache);
    }
    function choose(index) {
      state.at = index;
      state.batch = Date.now();
      state.open = false;
      var t = topic();
      state.twists = t && state.byTopic[t.text] ? state.byTopic[t.text].slice() : [];
      // Coming back to a topic goes on with its batch instead of a second one.
      var mine = t && getCache().filter(function (e) { return e.topic.text === t.text && e.signature === t.text + '::' + state.twists.join('||'); }).pop();
      if (mine && state.twists.length) state.batch = mine.id;
      draw();
    }

    async function json(url) {
      var res = await fetch(url);
      if (!res.ok) throw new Error('Wikipedia ' + res.status);
      return res.json();
    }
    // Yesterday's count is published some hours into today, so the day before
    // stands in until then.
    async function trending() {
      for (var back = 1; back <= 2; back += 1) {
        try {
          var day = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10).replace(/-/g, '/');
          var data = await json('https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/' + day);
          return trendingTitles(data.items[0].articles.map(function (a) { return a.article; }));
        } catch (_) {}
      }
      var rand = await json('https://en.wikipedia.org/w/api.php?origin=*&action=query&format=json&list=random&rnnamespace=0&rnlimit=12');
      return rand.query.random.map(function (p) { return p.title; }).filter(function (t) { return !isBlocked(t); });
    }
    async function describe(title) {
      var data = await json('https://en.wikipedia.org/w/api.php?origin=*&action=query&format=json&prop=extracts|links&redirects=1&titles=' + encodeURIComponent(title) + '&exintro&explaintext&plnamespace=0&pllimit=50');
      var page = Object.values(data.query.pages)[0];
      var links = (page.links || []).map(function (l) { return l.title; }).filter(function (t) { return !/^Lists? of/.test(t) && !isBlocked(t); });
      return { text: page.title, description: page.extract || '', related: pickFresh(links, 4, new Set()) };
    }
    async function load(title) {
      var now = ++turn;
      var used = new Set(state.topics.map(function (t) { return t.text.toLowerCase(); }).concat(collect(state.history, getCache()).slice(0, 12).map(function (t) { return t.text.toLowerCase(); })));
      state.loading = true;
      o.changed('');
      draw();
      var topics;
      try {
        if (o.offline()) throw new Error('offline');
        topics = await Promise.all((title ? [title] : pickFresh(await trending(), 3, used)).map(describe));
      } catch (_) {
        topics = title ? [{ text: title, description: '', related: [] }] : pickFresh(BUILT_IN.map(function (t) { return t[0]; }), 3, used).map(builtIn);
        if (now === turn && !title) o.changed(o.offline() ? 'Working offline, so these topics are built in.' : 'Wikipedia could not be reached, so these topics are built in.');
      }
      if (now !== turn) return;
      state.loading = false;
      state.topics = topics;
      choose(0);
    }

    // ----- Drawing -----

    var button = function (label, run, cls, title) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = cls || 'btn';
      b.textContent = label;
      if (title) { b.title = title; b.setAttribute('aria-label', title); }
      b.onclick = run;
      return b;
    };
    var node = function (tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

    function draw() {
      var t = topic();
      var grid = $('topics');
      grid.replaceChildren();
      grid.setAttribute('aria-busy', String(state.loading));
      if (state.loading) for (var i = 0; i < 3; i += 1) grid.appendChild(node('div', 'topic blank'));
      else state.topics.forEach(function (x, k) {
        var b = node('button', 'topic');
        b.type = 'button';
        b.setAttribute('aria-pressed', String(k === state.at));
        b.append(node('strong', '', x.text), node('span', '', firstLine(x.description)));
        b.onclick = function () { if (k === state.at) return; choose(k); $('topics').children[k].focus(); };
        grid.appendChild(b);
      });
      // The card already shows the first line, so this is only for the rest.
      $('about').hidden = state.loading || !t || t.description.length <= firstLine(t.description).length + 1;
      if (t) {
        $('about-text').textContent = state.open ? t.description + ' ' : '';
        $('more').textContent = state.open ? 'Show less' : 'Read more about ' + t.text;
        $('more').setAttribute('aria-expanded', String(state.open));
      }
      var links = $('related');
      links.replaceChildren();
      if (!state.loading && t && t.related && t.related.length) {
        links.appendChild(node('span', 'pack-label', 'Or go to'));
        t.related.slice(0, 4).forEach(function (r) { links.appendChild(button(r, function () { load(r); }, 'chip')); });
      }
      $('input').placeholder = t ? 'but…' : '';
      $('lead').textContent = t ? t.text + ',' : '';
      $('form').hidden = state.loading;
      drawTwists();
      drawPast();
    }
    function drawTwists() {
      var list = $('list');
      list.replaceChildren();
      state.twists.forEach(function (w, i) {
        var li = document.createElement('li');
        var field = document.createElement('input');
        field.type = 'text';
        field.value = w;
        field.setAttribute('aria-label', 'Twist ' + (i + 1));
        var full = function () { return topic().text + ', but ' + state.twists[i]; };
        var remove = function () { var was = state.twists.splice(i, 1)[0]; keep(was); drawTwists(); drawPast(); $('input').focus(); };
        var pin = button('', function () { o.pin(full()); star(); }, 'icon-btn');
        var star = function () {
          var on = o.pinned(full());
          pin.textContent = on ? '★' : '☆';
          pin.classList.toggle('pinned', on);
          pin.title = (on ? 'Unpin twist ' : 'Pin to canvas, twist ') + (i + 1);
          pin.setAttribute('aria-label', pin.title);
        };
        // Only this line changes, so a click on a button beside it still lands.
        field.onchange = function () {
          var v = field.value.trim();
          if (!v) { remove(); return; }
          var was = state.twists[i];
          state.twists[i] = v;
          keep(was, v);
          star();
          drawPast();
        };
        field.onkeydown = function (e) { if (e.key === 'Enter') $('input').focus(); };
        star();
        li.append(node('b', '', 'but'), field, pin,
          button('→', function () { send([state.twists[i]]); }, 'icon-btn', 'Send to BeatHive, twist ' + (i + 1)),
          button('×', remove, 'icon-btn', 'Remove twist ' + (i + 1)));
        list.appendChild(li);
      });
      var n = state.twists.length;
      var medal = award(n);
      $('goal').hidden = !n;
      $('goal').textContent = medal === 'gold' ? 'Gold. ' + n + ' twists, and you can keep going.' : (medal ? medal[0].toUpperCase() + medal.slice(1) + '. ' : '') + n + ' of 5' + (n < 3 ? '. Three earns bronze.' : '.');
      $('goal').dataset.medal = medal;
      $('save').disabled = !n;
      $('hive').disabled = !topic();
    }
    function drawPast() {
      var all = collect(state.history, getCache());
      var total = all.reduce(function (n, t) { return n + t.twists.length; }, 0);
      ['copy', 'download', 'email'].forEach(function (k) { $(k).disabled = !total; });
      $('past').hidden = !all.length && !getSnaps().length;
      $('past-title').textContent = 'All your twists (' + total + ')';
      if (!$('past').open) return;
      var box = $('past-list');
      box.replaceChildren();
      all.forEach(function (t) {
        var item = node('article', 'past-item');
        var head = node('div', 'past-head');
        var medal = award(t.twists.length);
        head.append(node('strong', '', t.text), node('span', 'pack-label', (t.at ? new Date(t.at).toLocaleDateString() : '') + (medal ? ' · ' + medal : '')));
        head.appendChild(button('Open', function () {
          state.byTopic[t.text] = t.twists.slice();
          state.topics = [{ text: t.text, description: t.description, related: t.related }].concat(state.topics.filter(function (x) { return x.text !== t.text; }).slice(0, 2));
          choose(0);
          el.scrollIntoView({ block: 'start' });
          $('input').focus();
        }, 'btn small', 'Open ' + t.text + ' again'));
        var ul = document.createElement('ul');
        t.twists.forEach(function (w) { ul.appendChild(node('li', '', 'but ' + w)); });
        item.append(head, ul);
        box.appendChild(item);
      });
      var snaps = getSnaps();
      if (snaps.length) {
        var rec = node('details', 'past-item');
        rec.appendChild(node('summary', '', 'Recovery copies'));
        snaps.slice(0, 8).forEach(function (s) { rec.appendChild(button(String(s.reason || 'copy').replace(/-/g, ' ') + ' · ' + (s.at ? new Date(s.at).toLocaleString() : ''), function () { restore(s.id); }, 'snap-btn')); });
        box.appendChild(rec);
      }
    }

    // ----- Doing -----

    function restore(id) {
      var found = getSnaps().filter(function (s) { return String(s.id) === String(id); })[0];
      if (!found || !found.payload || !confirm('Go back to this copy? What you have now is kept as another copy.')) return;
      saveSnapshot({ history: state.history, cache: getCache() }, 'before-restore');
      state.history = cleanHistory(found.payload.history);
      save(state.history, cleanCache(found.payload.cache));
      draw();
      o.notify('Copy restored', 'success');
    }
    function text() { return exportText(collect(state.history, getCache())); }
    function copy() { navigator.clipboard.writeText(text()).then(function () { o.notify('All twists copied', 'success'); }, function () { o.notify('Your browser blocked the copy. Download instead.', 'error'); }); }
    function download() {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text()], { type: 'text/plain;charset=utf-8' }));
      a.download = 'twists.txt';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
    // A mail link holds only so much, so a long list is also put on the clipboard.
    function email() { window.WTExport.openGmailCompose({ tool: 'Twists', subject: 'Twists', body: text(), maxUrlBodyLength: 1600, copyFullBodyOnTrim: true }); }
    function send(list) {
      var t = topic();
      if (!t || !window.WTBeatHive) return;
      window.WTBeatHive.queueHandoff({ topic: t.text, jots: words(list).map(function (w) { return t.text + ', but ' + w; }), source: 'Twists', createdAt: new Date().toISOString() });
      o.notify('Sent to the BeatHive inbox', 'success');
    }
    function saveAndNext() {
      if (!state.twists.length) return;
      keep();
      state.history = [{ id: Date.now(), date: new Date().toLocaleDateString(), prompt: topic(), twists: state.twists.slice(), medal: award(state.twists.length) || null }].concat(state.history);
      save(state.history, getCache());
      delete state.byTopic[topic().text];
      load();
      o.notify('Saved', 'success');
    }

    el.innerHTML = '<div class="twist-top"><h2 class="pack-label">Bend one of these</h2><form data-t="own"><input type="text" data-t="own-input" placeholder="Or type your own topic" aria-label="Your own topic" autocomplete="off"><button type="submit" class="btn">Use</button></form><button type="button" class="btn" data-t="new">New topics</button></div>' +
      '<div class="topics" data-t="topics"></div>' +
      '<p class="about" data-t="about"><span data-t="about-text"></span><button type="button" class="link" data-t="more"></button></p><div class="pinned-chips" data-t="related"></div>' +
      '<form class="twist-form" data-t="form"><label><span data-t="lead"></span><input type="text" data-t="input" autocomplete="off"></label><button type="submit" class="btn primary">Add</button></form>' +
      '<ol class="twists" data-t="list"></ol><p class="goal" data-t="goal" role="status"></p>' +
      '<div class="action-row"><button type="button" class="btn primary" data-t="save">Save and next</button><button type="button" class="btn" data-t="hive">Send to BeatHive</button><span class="grow"></span>' +
      '<span class="everything"><span class="pack-label">Everything:</span><button type="button" class="btn" data-t="copy">Copy</button><button type="button" class="btn" data-t="download">Download</button><button type="button" class="btn" data-t="email">Email</button></span></div>' +
      '<details class="past" data-t="past"><summary data-t="past-title"></summary><div data-t="past-list"></div></details>';
    $('new').onclick = function () { load(); };
    $('own').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = $('own-input').value.trim();
      if (!v) return;
      $('own-input').value = '';
      turn += 1;
      state.loading = false;
      state.topics = [{ text: v, description: '', related: [] }].concat(state.topics.filter(function (t) { return t.text !== v; }).slice(0, 2));
      choose(0);
      $('input').focus();
    });
    $('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = $('input').value.trim().replace(/^but\s+/i, '');
      if (!v || !topic()) return;
      if (state.twists.some(function (w) { return w.toLowerCase() === v.toLowerCase(); })) { o.notify('That one is already on the list', 'info'); return; }
      state.twists.push(v);
      $('input').value = '';
      keep();
      drawTwists();
      drawPast();
    });
    $('more').onclick = function () { state.open = !state.open; draw(); $('more').focus(); };
    $('save').onclick = saveAndNext;
    $('hive').onclick = function () { api.send(); };
    $('copy').onclick = copy;
    $('download').onclick = download;
    $('email').onclick = email;
    $('past').addEventListener('toggle', drawPast);
    window.addEventListener('storage', function (e) {
      if (e.key !== REV_KEY) return;
      known = parseInt(e.newValue || '0', 10) || 0;
      state.history = cleanHistory(read(HISTORY_KEY));
      if (ready) drawPast();
    });

    var api = {
      show: function () {
        if (ready) { draw(); return; }
        ready = true;
        known = parseInt(localStorage.getItem(REV_KEY) || '0', 10) || 0;
        state.history = cleanHistory(read(HISTORY_KEY));
        load();
      },
      state: state, load: load, text: text, email: email, restore: restore, snapshot: saveSnapshot, send: function () { send(state.twists); window.open('BeatHive.html', '_blank', 'noopener'); }, download: download
    };
    return api;
  }

  return { mount: mount, collect: collect, exportText: exportText, award: award, topics: BUILT_IN, trendingTitles: trendingTitles, without: without };
});
