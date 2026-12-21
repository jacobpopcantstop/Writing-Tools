/**
 * Writing Tools Suite - running inside Courius
 *
 * Courius opens the other tools in frames with "?embed=1". This file, loaded
 * in every tool before the command palette, hides the chrome Courius already
 * provides and passes a few things up to it:
 *   {wt:'open', path}    a tool wants to open another suite page
 *   {wt:'copied', text}  the user copied something worth adding to the script
 *   {wt:'palette'}       Ctrl/Cmd+K was pressed inside the frame
 * Opened on its own, a tool behaves exactly as before.
 */
(function () {
  'use strict';

  var embedded = false;
  try {
    embedded = /[?&]embed=1\b/.test(location.search) && window.parent !== window &&
      window.parent.location.origin === location.origin;
  } catch (_) { embedded = false; }
  window.WTEmbed = { active: embedded };
  if (!embedded) return;

  document.documentElement.setAttribute('data-embed', '');
  function sepia() {
    var on = false;
    try { on = localStorage.getItem('courius_theme_v2') === 'sepia'; } catch (_) {}
    document.documentElement.toggleAttribute('data-sepia', on);
  }
  sepia();
  window.addEventListener('storage', function (e) { if (e.key === 'courius_theme_v2') sepia(); });
  function tell(message) { window.parent.postMessage(message, location.origin); }
  function suitePath(href) {
    var url;
    try { url = new URL(href, location.href); } catch (_) { return ''; }
    if (url.origin !== location.origin || !/\.html$/i.test(url.pathname)) return '';
    return url.pathname.split('/').pop() + url.search + url.hash;
  }

  // Handoffs keep calling window.open(); inside Courius they switch workspace.
  var openWindow = window.open;
  window.open = function (href) {
    var path = suitePath(href);
    if (!path) return openWindow.apply(window, arguments);
    tell({ wt: 'open', path: path });
    return null;
  };
  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('a[href]');
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey) return;
    var path = suitePath(link.getAttribute('href'));
    if (!path) return;
    e.preventDefault();
    tell({ wt: 'open', path: path });
  });

  // Offer copied lines to the script. Long texts and AI prompts are for elsewhere.
  try {
    var clip = navigator.clipboard;
    var write = clip.writeText.bind(clip);
    clip.writeText = function (text) {
      var value = String(text || '');
      return write(value).then(function () {
        if (value.trim() && value.length < 4000 && !/^\s*(you are|act as)\b/i.test(value)) tell({ wt: 'copied', text: value });
      });
    };
  } catch (_) {}
  document.addEventListener('copy', function () {
    var value = String(window.getSelection ? window.getSelection() : '').trim();
    if (value && value.length < 4000) tell({ wt: 'copied', text: value });
  });

  window.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'k') {
      e.preventDefault();
      e.stopImmediatePropagation();
      tell({ wt: 'palette' });
    }
  }, true);
})();
