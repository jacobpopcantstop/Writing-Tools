'use strict';

// "Check the connection": tries, one by one, everything co-writing depends on
// and says in plain words what works on this network. The report is meant to
// be sent to someone, so it holds no names, addresses, links or script text.

const WTCheck = (() => {
  const STUN = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'];
  const within = (ms, work) => Promise.race([work, new Promise((done) => setTimeout(() => done(null), ms))]);
  const since = (t) => Math.max(1, Math.round(performance.now() - t));

  async function storage() {
    try {
      const at = Date.now();
      await LiveStore.put('state', { docId: 'check', at: at });
      const back = await LiveStore.get('state', 'check');
      await LiveStore.remove('state', 'check');
      if (!back || back.at !== at) throw new Error('lost');
      return { state: 'ok', text: 'This browser can keep shared scripts.' };
    } catch (_) {
      return { state: 'bad', text: 'This browser does not let Courius store shared scripts. Private windows often do that. Try a normal window.' };
    }
  }

  async function mailbox() {
    if (!boxUrl()) return { state: 'skip', text: 'No mailbox is set up for this copy of Courius.' };
    if (!navigator.onLine) return { state: 'bad', text: 'This computer is offline.' };
    // An empty box with a made-up name; nothing is stored for a visit.
    const name = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const t0 = performance.now();
    let ws = null;
    const got = await within(9000, new Promise((done) => {
      try { ws = new WebSocket(boxUrl().replace(/^http/, 'ws').replace(/\/$/, '') + '/box/' + name); } catch (_) { done(null); return; }
      let opened = 0;
      let asked = 0;
      ws.onmessage = (e) => {
        if (e.data === 'pong') { done({ opened: opened, trip: since(asked) }); return; }
        if (typeof e.data === 'string' && e.data.includes('"ready"')) { opened = since(t0); asked = performance.now(); ws.send('ping'); }
      };
      ws.onerror = ws.onclose = () => done(null);
    }));
    if (ws) ws.close();
    if (!got) return { state: 'bad', text: 'The mailbox does not answer. This network may block it, or it is out of service.' };
    return { state: 'ok', text: 'The mailbox answers in ' + got.trip + ' ms. Changes reach co-writers even when you are not here together.', note: 'opened in ' + got.opened + ' ms, round trip ' + got.trip + ' ms' };
  }

  async function relays() {
    if (!CAN_LINK) return { state: 'skip', text: 'Not needed, because this browser cannot connect directly.' };
    let room = null;
    try {
      await loadScript('vendor/trystero/trystero.min.js');
      if (!transport('link')) {
        const own = prefs.liveRelays;
        room = WTPeer.joinRoom({ appId: 'writing-tools-courius-check', password: WTSync.newId(), relayConfig: own && own.length ? { urls: own, warnOnRelayFailure: false } : { redundancy: 6, warnOnRelayFailure: false } }, WTSync.newId());
      }
    } catch (_) { return { state: 'warn', text: 'The part that connects browsers directly did not load.' }; }
    const count = () => { const all = Object.values(WTPeer.getRelaySockets()); return [all.filter((s) => s && s.readyState === 1).length, all.length]; };
    const end = Date.now() + 7000;
    let [up, all] = count();
    while (Date.now() < end && (!all || up < Math.min(3, all))) { await new Promise((done) => setTimeout(done, 200)); [up, all] = count(); }
    if (room) room.leave().catch(() => {});
    const note = up + ' of ' + all + ' answered';
    if (!up) return { state: 'warn', text: 'None of the public servers that introduce browsers to each other can be reached.', note: note };
    return { state: 'ok', text: up + ' of ' + all + ' public servers that introduce browsers to each other answer. One is enough.', note: note };
  }

  // What the network looks like from outside. Two answers with different
  // ports for one connection mean that others cannot simply call back.
  function readPaths(candidates) {
    const seen = candidates.map((c) => { const f = c.replace(/^candidate:/, '').split(' '); return { ip: f[4], port: f[5], udp: /^udp$/i.test(f[2] || ''), kind: f[7] }; }).filter((c) => c.udp && c.kind === 'srflx');
    if (!seen.length) return 'closed';
    const ports = new Map();
    seen.forEach((c) => ports.set(c.ip, (ports.get(c.ip) || new Set()).add(c.port)));
    return Array.from(ports.values()).some((p) => p.size > 1) ? 'strict' : 'open';
  }
  async function direct() {
    if (!CAN_LINK) return { state: 'warn', text: 'This browser cannot connect directly to others.' };
    const found = [];
    let pc = null;
    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: STUN }] });
      pc.createDataChannel('check');
      const done = new Promise((resolve) => { pc.onicecandidate = (e) => { if (!e.candidate) resolve(); else if (e.candidate.candidate) found.push(e.candidate.candidate); }; });
      await pc.setLocalDescription(await pc.createOffer());
      await within(7000, done);
    } catch (_) {} finally { if (pc) pc.close(); }
    const path = readPaths(found);
    return {
      open: { state: 'ok', text: 'Direct connections should work here, unless your co-writer’s network blocks them.', note: 'open' },
      strict: { state: 'warn', text: 'This network allows direct connections only with some others. Phone networks are often like this.', note: 'strict' },
      closed: { state: 'warn', text: 'This network blocks direct connections. Office and school networks often do.', note: 'blocked' }
    }[path];
  }

  async function folder() {
    if (!CAN_FOLDER) return { state: 'skip', text: 'This browser cannot use a shared folder. Chrome and Edge on a computer can.' };
    const t = transport('folder');
    if (!t) return { state: 'ok', text: 'This browser can also write together through a Google Drive, Dropbox, iCloud or OneDrive folder.', note: 'possible, not in use' };
    return t.state === 'ok' ? { state: 'ok', text: 'The shared folder is connected.', note: 'connected' } : { state: 'warn', text: 'The shared folder needs attention. Open Writing together to reconnect it.', note: t.state };
  }

  const STEPS = [['storage', 'Keeping scripts', storage], ['mailbox', 'Mailbox', mailbox], ['relays', 'Finding each other', relays], ['direct', 'Direct connection', direct], ['folder', 'Shared folder', folder]];

  function verdict(r) {
    if (r.storage.state === 'bad') return ['bad', 'Co-writing cannot work in this window.'];
    if (r.mailbox.state === 'ok') return ['ok', r.relays.state === 'ok' && r.direct.state === 'ok' ? 'Everything works here.' : 'Co-writing works here. Where a direct connection is not possible, the mailbox carries your typing, a moment slower.'];
    if (!navigator.onLine) return ['bad', 'This computer is offline. You can keep writing; changes are sent later.'];
    if (r.relays.state === 'ok' && r.direct.state === 'ok') return ['ok', 'Co-writing works here when you have the script open at the same time.'];
    if (r.relays.state === 'ok' && r.direct.note === 'strict') return ['warn', 'Co-writing may work here, depending on your co-writer’s network. If not, try another network or a shared folder.'];
    return ['bad', 'This network blocks co-writing. Try another network or a phone hotspot' + (CAN_FOLDER ? ', or use a shared folder.' : '.')];
  }

  async function run(each) {
    const out = {};
    await Promise.all(STEPS.map(async ([key, , work]) => { out[key] = await work().catch(() => ({ state: 'warn', text: 'This could not be checked.' })); if (each) each(key, out[key]); }));
    return out;
  }
  const WORD = { ok: 'OK', warn: 'Limited', bad: 'Problem', skip: 'Not used' };
  function report(r) {
    const live = Live.info ? 'shared script open, ' + (Live.waiting ? 'waiting for it' : Live.links.map((t) => t.kind + ' ' + t.state).join(', ') || 'no connection') + ', ' + writers().filter((p) => p.here).length + ' others here' : 'no shared script open';
    return ['Courius connection check', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', navigator.userAgent, '', verdict(r)[1], '']
      .concat(STEPS.map(([key, name]) => name + ': ' + WORD[r[key].state] + (r[key].note ? ' (' + r[key].note + ')' : '')), ['Now: ' + live]).join('\n');
  }

  async function show() {
    const row = (key, name) => '<li data-c="' + key + '" data-state="wait"><span class="mark" aria-hidden="true"></span><div class="row-main"><strong>' + name + '</strong><span>Checking…</span></div></li>';
    openSheet('Connection check', '<p id="check-sum" role="status">Checking what works on this network. This takes a few seconds.</p><ul class="rows" id="check-list">' + STEPS.map(([key, name]) => row(key, name)).join('') + '</ul>', {
      foot: '<button type="button" class="btn" id="check-again" disabled>Check again</button><button type="button" class="btn primary" id="check-copy" disabled>' + icon('copy') + 'Copy report</button>'
    });
    const list = $('check-list');
    const r = await run((key, x) => {
      const li = list.querySelector('[data-c="' + key + '"]');
      li.dataset.state = x.state;
      li.querySelector('.row-main span').textContent = x.text;
      li.querySelector('.mark').innerHTML = x.state === 'skip' ? '' : icon(x.state === 'ok' ? 'check' : x.state === 'warn' ? 'flag' : 'x');
      li.querySelector('strong').insertAdjacentHTML('beforeend', '<span class="sr-only">: ' + WORD[x.state] + '</span>');
    });
    if (!list.isConnected) return;
    const [state, text] = verdict(r);
    $('check-sum').textContent = text;
    $('check-sum').dataset.state = state;
    $('check-again').disabled = $('check-copy').disabled = false;
    $('check-again').addEventListener('click', show);
    $('check-copy').addEventListener('click', () => {
      navigator.clipboard.writeText(report(r)).then(() => say('Report copied. It has no names, addresses or script text.', 'success'), () => {
        $('check-sum').insertAdjacentHTML('afterend', '<textarea class="field" rows="10" readonly aria-label="Report">' + escapeHtml(report(r)) + '</textarea>');
        SHEET.querySelector('textarea').select();
      });
    });
  }
  return { run: run, show: show, report: report, verdict: verdict, readPaths: readPaths };
})();
