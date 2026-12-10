(function () {
  'use strict';

  function noop() {}

  function build(handlers) {
    var h = handlers && typeof handlers === 'object' ? handlers : {};
    var openTool = typeof h.openTool === 'function' ? h.openTool : noop;
    var toggleTheme = typeof h.toggleTheme === 'function' ? h.toggleTheme : noop;
    var manifest = window.WTToolManifest;
    var toolCommands = manifest && typeof manifest.listTools === 'function'
      ? manifest.listTools().map(function (tool) {
          return {
            id: 'open-' + String(tool.id || '').toLowerCase(),
            title: 'Open ' + String(tool.label || tool.id || 'Tool'),
            desc: String(tool.commandDesc || 'Open tool'),
            keys: String(tool.commandKeys || ''),
            run: function () { openTool(tool.path); }
          };
        })
      : [
          { id: 'open-synax', title: 'Open Synax', desc: 'Word & comedy collision generator', keys: 'idea concept synax', run: function () { openTool('Synax.html'); } },
          { id: 'open-thisbutthat', title: 'Open ThisButThat', desc: 'Twist trending or custom topics', keys: 'twist premise thisbutthat', run: function () { openTool('ThisButThat.html'); } },
          { id: 'open-joterie', title: 'Open Joterie', desc: 'Timed brainstorm sprints', keys: 'joterie jot cards harvest', run: function () { openTool('Joterie.html'); } },
          { id: 'open-beathive', title: 'Open BeatHive', desc: 'Premise inbox + sketch game ladders', keys: 'structure sketch game ladder premise inbox beathive', run: function () { openTool('BeatHive.html'); } },
          { id: 'open-courius', title: 'Open Courius', desc: 'Screenplay editor: dual dialogue, notes, FDX/RTF/Fountain', keys: 'screenplay courius', run: function () { openTool('Courius.html'); } },
          { id: 'open-texttofdx', title: 'Open Text to FDX', desc: 'Format raw text locally or via LLM into FDX', keys: 'fdx screenplay format text', run: function () { openTool('TextToFDX.html'); } },
          { id: 'open-feedbackform', title: 'Open Feedback Form', desc: 'Sketch comedy draft rubric & notes', keys: 'feedback rubric critique class', run: function () { openTool('FeedbackForm.html'); } }
        ];

    return [
      { id: 'open-home', title: 'Open Suite Home', desc: 'Return to the Writing Tools hub', keys: 'home hub index suite', run: function () { openTool('index.html'); } },
      { id: 'open-recent-hub', title: 'Open Recent Sessions', desc: 'Jump to the index recent-session browser', keys: 'recent sessions hub resume', run: function () { openTool('index.html#recent-sessions'); } },
      { id: 'open-backup-vault', title: 'Open Backup Vault', desc: 'Export or restore all Writing Tools data as JSON', keys: 'backup restore vault export json sync', run: function () { openTool('index.html#backup-vault'); } },
      { id: 'open-recovery-hub', title: 'Open Recovery Snapshots', desc: 'Jump to the index snapshot recovery panel', keys: 'recovery snapshots backups restore hub', run: function () { openTool('index.html#recovery-grid'); } },
      { id: 'open-export-reliability', title: 'Open Export Reliability', desc: 'Jump to the index export telemetry panel', keys: 'export reliability gmail email telemetry hub', run: function () { openTool('index.html#export-health-list'); } }
    ].concat(toolCommands).concat([
      { id: 'toggle-theme', title: 'Toggle Theme', desc: 'Switch between light and dark', keys: 'theme color mode dark light sepia', run: toggleTheme }
    ]);
  }

  window.WTCommands = {
    build: build
  };
})();
