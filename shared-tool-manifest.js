(function () {
  'use strict';

  var TOOLS = [
    {
      id: 'Synax',
      label: 'Synax',
      path: 'Synax.html',
      category: 'Ideation',
      commandDesc: 'Word & comedy collision generator',
      commandKeys: 'idea concept synax comedy collision',
      snapshotKey: 'writingtools_synax_snapshots_v1'
    },
    {
      id: 'ThisButThat',
      label: 'ThisButThat',
      path: 'ThisButThat.html',
      category: 'Ideation',
      commandDesc: 'Twist trending or custom topics: this, but that',
      commandKeys: 'twist premise thisbutthat wikipedia',
      snapshotKey: 'writingtools_thisbutthat_snapshots_v1'
    },
    {
      id: 'Joterie',
      label: 'Joterie',
      path: 'Joterie.html',
      category: 'Ideation',
      commandDesc: 'Timed brainstorm sprints',
      commandKeys: 'joterie jot cards harvest sprint',
      snapshotKey: 'writingtools_joterie_snapshots_v1'
    },
    {
      id: 'BeatHive',
      label: 'BeatHive',
      path: 'BeatHive.html',
      category: 'Drafting',
      commandDesc: 'Premise inbox + sketch game ladders',
      commandKeys: 'structure sketch game ladder premise inbox beathive',
      snapshotKey: 'writingtools_beathive_snapshots_v1'
    },
    {
      id: 'Courius',
      label: 'Courius',
      path: 'Courius.html',
      category: 'Output',
      commandDesc: 'Screenplay editor: dual dialogue, notes, FDX/RTF/Fountain',
      commandKeys: 'screenplay courius script fdx fountain',
      snapshotKey: 'writingtools_courius_snapshots_v1'
    },
    {
      id: 'TextToFDX',
      label: 'Text to FDX',
      path: 'TextToFDX.html',
      category: 'Output',
      commandDesc: 'Format raw text locally or via LLM into FDX',
      commandKeys: 'fdx screenplay format ai import text parse',
      snapshotKey: null
    },
    {
      id: 'FeedbackForm',
      label: 'Feedback Form',
      path: 'FeedbackForm.html',
      category: 'Output',
      commandDesc: 'Sketch comedy draft rubric & table-read notes',
      commandKeys: 'feedback rubric critique notes class instructor review',
      snapshotKey: null
    }
  ];

  var byId = TOOLS.reduce(function (acc, tool) {
    acc[tool.id] = tool;
    return acc;
  }, {});

  function cloneTool(tool) {
    return tool ? Object.assign({}, tool) : null;
  }

  window.WTToolManifest = {
    listTools: function () {
      return TOOLS.map(cloneTool);
    },
    getTool: function (id) {
      return cloneTool(byId[String(id || '')] || null);
    },
    categoryForTool: function (id) {
      var tool = byId[String(id || '')];
      return tool ? tool.category : 'Other';
    },
    listSnapshotEntries: function () {
      return TOOLS.filter(function (tool) {
        return !!tool.snapshotKey;
      }).map(cloneTool);
    }
  };
})();
