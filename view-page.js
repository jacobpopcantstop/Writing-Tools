'use strict';

// The page behind a view-only link: draws what courius-view.js receives. It
// keeps nothing in this browser and has no way to send anything.

(() => {
  const $ = (id) => document.getElementById(id);
  const PAGE = $('page');
  const MAIN = $('editor-container');
  let at = 0;          // when the script last changed
  let state = 'connecting';
  let known = [];      // what each line on screen was drawn from

  // ----- Looks -----

  const darkNow = window.matchMedia('(prefers-color-scheme: dark)');
  let chosen = '';
  function paint() {
    const theme = chosen || (darkNow.matches ? 'dark' : 'light');
    document.body.dataset.theme = theme;
    if (window.WTTheme) WTTheme.setColorSchemeMeta(theme);
  }
  darkNow.addEventListener('change', paint);
  $('view-theme').addEventListener('click', () => { chosen = document.body.dataset.theme === 'dark' ? 'light' : 'dark'; paint(); });
  paint();

  // ----- What is going on -----

  const NOTES = {
    bad: ['This link is not complete', 'Ask for the link again, and open all of it.'],
    empty: ['Nothing to read here', 'The link was turned off, or nobody has opened the script for a long time. Ask the writer for a new one. If it was only just made, leave this page open.'],
    off: ['This link was turned off', 'The writer no longer shows the script here.'],
    full: ['Too many people are reading', 'Try again in a few minutes.'],
    wrong: ['This link does not open the script', 'Part of it may be missing. Ask for the link again.'],
    old: ['This browser cannot show the script', 'Update the browser, or try another one.']
  };
  function ago() {
    const min = Math.floor((Date.now() - at) / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    if (min < 1440) return Math.floor(min / 60) + ' h ago';
    return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function tell() {
    const note = NOTES[state];
    $('view-note').hidden = !note;
    if (note) {
      $('view-note').firstElementChild.textContent = note[0];
      $('view-note').lastElementChild.textContent = note[1];
      PAGE.hidden = true;
      PAGE.textContent = '';
      known = [];
    }
    const text = note ? '' : state === 'ok' ? 'Live · changed ' + ago()
      : known.length ? (state === 'offline' ? 'You are offline. This is how the script was ' : 'Reconnecting. This is how the script was ') + ago()
      : state === 'offline' ? 'You are offline.' : state === 'unreached' ? 'The script cannot be reached right now. Trying again…' : 'Connecting…';
    if ($('view-state').textContent !== text) $('view-state').textContent = text;
  }
  // "3 min ago" goes on counting, but is not read out each time.
  setInterval(() => { if (state === 'ok') { $('view-state').setAttribute('aria-live', 'off'); tell(); setTimeout(() => $('view-state').removeAttribute('aria-live'), 100); } }, 30000);

  // ----- Drawing -----

  function fill(node, el) {
    const runs = el.runs || (el.text ? [{ text: el.text }] : []);
    runs.forEach((r) => {
      let host = node;
      ['b', 'i', 'u'].forEach((tag) => { if (r[tag]) host = host.appendChild(document.createElement(tag)); });
      r.text.split('\n').forEach((part, i) => {
        if (i) host.appendChild(document.createElement('br'));
        if (part) host.appendChild(document.createTextNode(part));
      });
    });
    if (!node.textContent) node.appendChild(document.createElement('br'));
  }
  function drawLine(d) {
    const node = document.createElement('div');
    node.className = d.el.type;
    fill(node, d.el.omit ? { text: '' } : d.el);
    if (d.el.omit) node.setAttribute('data-omit', '1');
    if (d.sn) node.setAttribute('data-sn', d.sn);
    if (d.pb) node.setAttribute('data-pb', d.pb);
    if (d.contd) node.setAttribute('data-contd', '');
    return node;
  }
  function drawBlock(b) {
    if (b.title) {
      const tp = document.createElement('div');
      tp.className = 'title-page-container';
      [['title', 'tp-title'], ['credit', 'tp-by'], ['author', 'tp-author'], ['contact', 'tp-contact'], ['draft', 'tp-draft']].forEach(([key, cls]) => {
        if (!b.title[key]) return;
        const field = document.createElement('div');
        field.className = cls;
        fill(field, { text: String(b.title[key]) });
        tp.appendChild(field);
      });
      return tp;
    }
    if (!b.sides) return drawLine(b.line);
    const wrap = document.createElement('div');
    wrap.className = 'dual-dialogue';
    if (b.pb) wrap.setAttribute('data-pb', b.pb);
    b.sides.forEach((side) => {
      const col = wrap.appendChild(document.createElement('div'));
      col.className = 'dual-col';
      side.forEach((d) => col.appendChild(drawLine(d)));
    });
    return wrap;
  }
  function blocksOf(shot) {
    const els = WTView.elementsOf(shot);
    const layout = WTLayout.paginate(els, { paper: shot.paper, autoContd: shot.contd });
    const numbers = new Map();
    if (shot.nums) layout.scenes.forEach((s) => numbers.set(s.el, s.number));
    const breaks = new Map();
    layout.pages.forEach((p) => {
      const it = p.items.find((x) => !x.more && !x.contd);
      if (p.index && it && it.from === 0) breaks.set(it.block, p.label);
    });
    const out = shot.title ? [{ title: shot.title }] : [];
    layout.blocks.forEach((b, i) => {
      const line = (k) => ({ el: els[k], sn: numbers.get(k), contd: !!layout.contd[k] });
      if (b.kind !== 'dual') { out.push({ line: Object.assign(line(b.first), { pb: breaks.get(i) }) }); return; }
      const sides = [[], []];
      for (let k = b.first; k <= b.last; k += 1) sides[els[k].side].push(line(k));
      out.push({ sides: sides, pb: breaks.get(i) });
    });
    return { list: out, pages: layout.pages.length };
  }
  // Only what changed is drawn again, and the line you are reading stays put.
  function draw(shot, when) {
    at = when;
    const made = blocksOf(shot);
    const next = made.list.map((b) => JSON.stringify(b));
    let a = 0;
    while (a < next.length && a < known.length && next[a] === known[a]) a += 1;
    let z = 0;
    while (z < next.length - a && z < known.length - a && next[next.length - 1 - z] === known[known.length - 1 - z]) z += 1;
    const top = MAIN.getBoundingClientRect().top;
    const nodes = Array.from(PAGE.children);
    const reading = MAIN.scrollTop > 4 ? nodes.find((n, i) => (i < a || i >= known.length - z) && n.getBoundingClientRect().bottom > top) : null;
    const was = reading ? reading.getBoundingClientRect().top : 0;
    const stop = nodes[known.length - z] || null;
    nodes.slice(a, known.length - z).forEach((n) => n.remove());
    const fresh = document.createDocumentFragment();
    made.list.slice(a, made.list.length - z).forEach((b) => fresh.appendChild(drawBlock(b)));
    PAGE.insertBefore(fresh, stop);
    known = next;
    PAGE.hidden = false;
    PAGE.classList.toggle('bold-headings', !!shot.bold);
    if (reading) MAIN.scrollTop += reading.getBoundingClientRect().top - was;
    const name = String(shot.name || 'Untitled Script');
    $('view-name').textContent = name;
    document.title = name + ' · View only';
  }

  // ----- Start -----

  // The same setting Courius has, for other mailboxes and for tests.
  function mailbox() {
    try {
      const own = JSON.parse(localStorage.getItem('writingtools_courius_prefs_v1') || '{}').liveMailbox;
      if (typeof own === 'string' && own) return own;
    } catch (_) { /* no storage here */ }
    return COURIUS_MAILBOX;
  }
  let wire = null;
  async function start() {
    if (wire) { wire.stop(); wire = null; }
    const m = location.hash.match(WTView.LINK);
    state = m ? 'connecting' : 'bad';
    tell();
    if (!m) return;
    wire = await WTView.open(mailbox(), m[1], m[2], { look: draw, state: (s) => { state = s; tell(); } });
  }
  window.addEventListener('hashchange', start);
  start();
})();
