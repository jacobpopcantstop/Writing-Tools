/**
 * dadskeleton.com/courius
 *
 * Shows the published Writing Tools (GitHub Pages) under /courius, with
 * Courius itself as the front page. The rest of the domain is not touched:
 * the routes in wrangler.jsonc cover /courius and nothing else. Whatever is
 * merged into main appears here too, so there is nothing to deploy again.
 *
 *   /courius            -> /courius/
 *   /courius/           Courius
 *   /courius/<file>     the same file of the suite
 *   /courius/index.html all the tools
 */
const PASS_ON = ['accept', 'if-none-match', 'if-modified-since', 'range'];
const KEEP_BACK = ['access-control-allow-origin', 'set-cookie', 'via', 'x-fastly-request-id', 'x-github-request-id', 'x-origin-cache', 'x-proxy-cache', 'x-served-by', 'x-timer', 'x-cache', 'x-cache-hits'];

// /courius -> /courius/. Before Courius moved in, the main site sent visitors
// the other way for good, and browsers remember that. Someone who is back
// within seconds is going round in circles: make the browser forget it.
function enter(request, base, search) {
  const again = /(?:^|;\s*)courius_in=1/.test(request.headers.get('cookie') || '');
  const headers = new Headers({ location: base + '/' + (again ? '?in' : search), 'cache-control': 'no-store' });
  headers.append('set-cookie', 'courius_in=1; Max-Age=10; Path=' + base + '; HttpOnly; SameSite=Lax');
  if (again) headers.set('clear-site-data', '"cache"');
  return new Response(null, { status: 302, headers: headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const base = env.BASE;              // /courius
    if (url.pathname === base) return enter(request, base, url.search);
    if (!url.pathname.startsWith(base + '/')) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });

    const file = url.pathname.slice(base.length + 1) || 'Courius.html';
    const source = new URL(env.SOURCE);  // ends in a slash
    const target = new URL(source);
    target.pathname = source.pathname + file;
    // "." and ".." are resolved by now; stay inside the suite.
    if (!target.pathname.startsWith(source.pathname)) return new Response('Not found', { status: 404 });

    // Cookies of the main site are nobody else's business.
    const headers = new Headers();
    PASS_ON.forEach((name) => { const v = request.headers.get(name); if (v) headers.set(name, v); });
    let answer = null;
    for (let i = 0; i < 2 && (!answer || answer.status >= 500); i += 1) {
      try { answer = await fetch(target, { method: request.method, headers: headers, redirect: 'manual', cache: 'no-store' }); } catch (_) { answer = null; }
    }
    if (!answer || answer.status >= 500) return new Response('Courius cannot be reached right now. Please try again in a few minutes. Your scripts are safe in your browser.', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

    const out = new Headers(answer.headers);
    KEEP_BACK.forEach((name) => out.delete(name));
    out.set('x-content-type-options', 'nosniff');
    out.set('referrer-policy', 'strict-origin-when-cross-origin');
    out.set('x-frame-options', 'SAMEORIGIN');
    // A new page must never meet an old script: ask again each time, and get a
    // short "not changed" back.
    if (/\.(html|js|mjs|css|webmanifest)$/.test(file)) out.set('cache-control', 'no-cache');
    const to = out.get('location');
    if (to) {
      const next = new URL(to, target);
      if (next.host === source.host && next.pathname.startsWith(source.pathname)) out.set('location', url.origin + base + '/' + next.pathname.slice(source.pathname.length) + next.search);
    }
    return new Response(answer.body, { status: answer.status, headers: out });
  }
};
