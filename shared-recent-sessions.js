(function () {
  'use strict';

  function wordCount(text) {
    return (String(text || '').trim().match(/\S+/g) || []).length;
  }

  function trimTitle(text, maxLen) {
    var s = String(text || '').trim();
    return s.length > maxLen ? s.slice(0, maxLen) + '...' : s;
  }

  function relativeTime(timestamp) {
    if (!timestamp) return '';
    var delta = Date.now() - timestamp;
    var minutes = Math.round(delta / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return minutes + 'm ago';
    var hours = Math.round(minutes / 60);
    if (hours < 24) return hours + 'h ago';
    var days = Math.round(hours / 24);
    if (days < 7) return days + 'd ago';
    return new Date(timestamp).toLocaleDateString();
  }

  function readMillis(key) {
    try {
      var raw = localStorage.getItem(key);
      var value = parseInt(raw || '0', 10);
      return Number.isFinite(value) ? value : 0;
    } catch (_) {
      return 0;
    }
  }

  function categoryForTool(tool) {
    if (tool === 'Synax' || tool === 'ThisButThat' || tool === 'Joterie') return 'Ideation';
    if (tool === 'BeatHive') return 'Drafting';
    if (tool === 'Courius' || tool === 'TextToFDX' || tool === 'FeedbackForm') return 'Output';
    return 'Other';
  }

  function list() {
    var out = [];

    try {
      var couriusHtml = localStorage.getItem('writingtools_courius_storage') || '';
      var couriusWords = wordCount(couriusHtml.replace(/<[^>]+>/g, ' '));
      var docsRaw = localStorage.getItem('writingtools_courius_docs_v1');
      var docs = docsRaw ? JSON.parse(docsRaw) : [];
      var activeId = localStorage.getItem('writingtools_courius_active_doc_v1') || '';
      var activeDoc = Array.isArray(docs) ? (docs.find(function (d) { return d && d.id === activeId; }) || docs[0]) : null;
      if (couriusWords > 0 || (Array.isArray(docs) && docs.length > 0 && activeDoc)) {
        var couriusUpdatedAt = readMillis('writingtools_courius_updated_at') || (activeDoc && Number(activeDoc.updatedAt)) || 0;
        var scriptCount = Array.isArray(docs) && docs.length > 1 ? (' · ' + docs.length + ' scripts') : '';
        out.push({
          id: 'recent-courius',
          tool: 'Courius',
          category: categoryForTool('Courius'),
          title: trimTitle((activeDoc && activeDoc.name) || 'Courius Script', 32),
          meta: couriusWords + ' word' + (couriusWords === 1 ? '' : 's') + scriptCount,
          path: 'Courius.html',
          updatedAt: couriusUpdatedAt,
          updatedLabel: ''
        });
      }
    } catch (_) {}

    try {
      var beatState = JSON.parse(localStorage.getItem('writingtools_beathive_v2') || 'null');
      var ladders = beatState && Array.isArray(beatState.ladders) ? beatState.ladders : [];
      var inboxCount = beatState && Array.isArray(beatState.inbox) ? beatState.inbox.length : 0;
      if (ladders.length || inboxCount) {
        var recentLadder = ladders.slice().sort(function (a, b) {
          return (Number(b && b.updatedAt) || 0) - (Number(a && a.updatedAt) || 0);
        })[0] || null;
        var rungCount = recentLadder && Array.isArray(recentLadder.rungs)
          ? recentLadder.rungs.filter(function (r) { return r && String(r.text || '').trim(); }).length
          : 0;
        out.push({
          signature: recentLadder && recentLadder.id ? String(recentLadder.id) : 'beathive-inbox',
          id: 'recent-beathive',
          tool: 'BeatHive',
          category: categoryForTool('BeatHive'),
          title: trimTitle((recentLadder && recentLadder.name) || 'Premise Inbox', 28),
          meta: recentLadder
            ? rungCount + ' rung' + (rungCount === 1 ? '' : 's') + ' · ' + inboxCount + ' in inbox'
            : inboxCount + ' premise' + (inboxCount === 1 ? '' : 's') + ' waiting',
          path: 'BeatHive.html',
          updatedAt: (recentLadder && Number(recentLadder.updatedAt)) || (inboxCount && Number(beatState.inbox[0].createdAt)) || 0,
          updatedLabel: ''
        });
      }
    } catch (_) {}

    try {
      var synaxText = localStorage.getItem('writingtools_synax_editor') || '';
      var synaxPinnedRaw = localStorage.getItem('writingtools_synax_pinned');
      var synaxPinned = synaxPinnedRaw ? JSON.parse(synaxPinnedRaw) : [];
      var synaxWords = wordCount(synaxText);
      var pinCount = Array.isArray(synaxPinned) ? synaxPinned.length : 0;
      if (synaxWords > 0 || pinCount > 0) {
        var synaxUpdatedAt = readMillis('writingtools_synax_updated_at');
        out.push({
          id: 'recent-synax',
          tool: 'Synax',
          category: categoryForTool('Synax'),
          title: 'Synax Idea Canvas',
          meta: synaxWords + ' word' + (synaxWords === 1 ? '' : 's') + (pinCount ? (' · ' + pinCount + ' pinned') : ''),
          path: 'Synax.html',
          updatedAt: synaxUpdatedAt,
          updatedLabel: ''
        });
      }
    } catch (_) {}

    try {
      var joterieRaw = localStorage.getItem('writingtools_joterie_archives');
      var archives = joterieRaw ? JSON.parse(joterieRaw) : [];
      if (Array.isArray(archives) && archives.length) {
        var recentArchive = archives[0] || {};
        var keepCount = Array.isArray(recentArchive.cards) ? recentArchive.cards.length : 0;
        var joterieUpdatedAt = new Date(recentArchive.createdAt || recentArchive.updatedAt || recentArchive.date || 0).getTime() || 0;
        out.push({
          id: 'recent-joterie',
          tool: 'Joterie',
          category: categoryForTool('Joterie'),
          title: trimTitle(recentArchive.prompt || 'Joterie Harvest', 28),
          meta: keepCount + ' kept card' + (keepCount === 1 ? '' : 's'),
          path: 'Joterie.html',
          updatedAt: joterieUpdatedAt,
          updatedLabel: ''
        });
      }
    } catch (_) {}

    try {
      // Read both active ThisButThat storage keys (cache v2 + history) and legacy key.
      var twistRaw = localStorage.getItem('thisButThat_cachedTwists_v2') ||
        localStorage.getItem('writingtools_thisbutthat_cache_v1');
      var batches = twistRaw ? JSON.parse(twistRaw) : [];
      var historyRaw = localStorage.getItem('thisButThatHistory');
      var historyList = historyRaw ? JSON.parse(historyRaw) : [];
      var latestBatch = Array.isArray(batches) && batches.length ? batches[batches.length - 1] : null;
      var latestHist = Array.isArray(historyList) && historyList.length ? historyList[0] : null;
      var batchTs = latestBatch ? (new Date(latestBatch.timestamp || latestBatch.id || 0).getTime() || 0) : 0;
      var histTs = latestHist ? (new Date(latestHist.createdAt || latestHist.id || latestHist.date || 0).getTime() || 0) : 0;
      if (latestBatch || latestHist) {
        var useHist = latestHist && (!latestBatch || histTs >= batchTs);
        var topicText = useHist
          ? (latestHist.prompt && latestHist.prompt.text) || 'This But That Session'
          : (latestBatch.topic && latestBatch.topic.text) || 'This But That Session';
        var twistCount = useHist
          ? (Array.isArray(latestHist.twists) ? latestHist.twists.length : 0)
          : (Array.isArray(latestBatch.twists) ? latestBatch.twists.length : 0);
        out.push({
          id: 'recent-thisbutthat',
          tool: 'ThisButThat',
          category: categoryForTool('ThisButThat'),
          title: trimTitle(topicText, 28),
          meta: twistCount + ' twist' + (twistCount === 1 ? '' : 's') + (Array.isArray(historyList) && historyList.length ? (' · ' + historyList.length + ' saved') : ''),
          path: 'ThisButThat.html',
          updatedAt: useHist ? histTs : batchTs,
          updatedLabel: ''
        });
      }
    } catch (_) {}

    try {
      var fbRaw = localStorage.getItem('writingtools_feedback_draft_v1');
      var fb = fbRaw ? JSON.parse(fbRaw) : null;
      if (fb && typeof fb === 'object' && (fb.sketchTitle || fb.studentName || fb.thePremise || fb.theGame)) {
        out.push({
          id: 'recent-feedbackform',
          tool: 'FeedbackForm',
          category: categoryForTool('FeedbackForm'),
          title: trimTitle(fb.sketchTitle || fb.studentName || 'Draft Feedback', 28),
          meta: (fb.studentName ? fb.studentName + ' · ' : '') + (fb.draftNumber || 'Feedback notes'),
          path: 'FeedbackForm.html',
          updatedAt: Number(fb.updatedAt) || 0,
          updatedLabel: ''
        });
      }
    } catch (_) {}

    return out
      .sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); })
      .map(function (item) {
        item.updatedLabel = relativeTime(item.updatedAt || 0);
        return item;
      });
  }

  window.WTRecentSessions = {
    list: list
  };
})();
