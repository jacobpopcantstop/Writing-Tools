(function () {
  'use strict';

  var THEME_KEY = 'writingtools_theme';

  function getTheme() {
    try {
      var saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (_) {}
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light';
      }
    } catch (_) {}
    return 'dark';
  }

  function setColorSchemeMeta(scheme) {
    try {
      document.documentElement.style.colorScheme = scheme === 'light' ? 'light' : 'dark';
      var meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.setAttribute('content', scheme === 'light' ? 'light' : 'dark');
    } catch (_) {}
  }

  function applyStandard(theme) {
    var mode = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-wt-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
    document.documentElement.classList.toggle('dark', mode === 'dark');
    setColorSchemeMeta(mode);
    return mode;
  }

  function saveTheme(theme) {
    var mode = theme === 'light' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, mode); } catch (_) {}
    return mode;
  }

  function toggleStandard(onChange) {
    var current = document.documentElement.getAttribute('data-wt-theme') || getTheme();
    var next = current === 'light' ? 'dark' : 'light';
    applyStandard(next);
    saveTheme(next);
    if (typeof onChange === 'function') onChange(next);
    return next;
  }

  function syncOnStorage(onChange) {
    window.addEventListener('storage', function (e) {
      if (!e || e.key !== THEME_KEY || !e.newValue) return;
      var mode = e.newValue === 'light' ? 'light' : 'dark';
      if (typeof onChange === 'function') onChange(mode);
      else applyStandard(mode);
    });
  }

  window.WTTheme = {
    key: THEME_KEY,
    get: getTheme,
    save: saveTheme,
    apply: applyStandard,
    toggle: toggleStandard,
    setColorSchemeMeta: setColorSchemeMeta,
    syncOnStorage: syncOnStorage
  };
})();
