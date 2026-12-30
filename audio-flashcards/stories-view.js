/**
 * Stories tab UI. Lists Wiki Insights lesson stories, newest first, grouped by
 * source video. Category and keyword filters combine. Story bodies load lazily;
 * an MP3 is fetched on first play. Personal story bank stays in PathUI.
 */
(function (root) {
  "use strict";

  var AUTOPLAY_KEY = "speaking-wiki-stories-v1";
  var CATALOG_URL = "/wiki-insights/data/catalog.json";
  var KEYWORD_PICK = 16;

  var store = null;
  var catalog = null;
  var catalogFailed = false;
  var indexResult = null;
  var groups = [];
  var loaded = {};
  var loading = {};
  var state = null;
  var audio = null;
  var audioKey = null;
  var category = "all";
  var keyword = "";
  var keywordQuery = "";
  var bound = false;
  var observer = null;
  var visible = false;
  var expandedKeywords = {};
  var readerOpen = false;
  var readerKey = null;
  var readerBuilt = false;
  var readerScrollY = 0;
  var readerSize = "md";
  var readerScale = 1;
  var readerSpeed = 1;
  var readerScrubbing = false;
  var pendingSeek = null;
  var cuesHidden = false;
  var cuePopOpen = false;
  var cueWasOpen = false;
  var pinch = null;
  var pinchPointers = {};
  var suppressCueClick = false;
  var parsedCues = null;

  var READER_ICONS = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 5h2.6v14H6zM19 5v14l-9.4-7z"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15.4 5H18v14h-2.6zM5 5v14l9.4-7z"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.3 4.6 12 10.3l5.7-5.7 1.7 1.7L13.7 12l5.7 5.7-1.7 1.7L12 13.7l-5.7 5.7-1.7-1.7L10.3 12 4.6 6.3z"/></svg>',
  };

  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function plainStoryText(value) {
    var raw = String(value == null ? "" : value);
    var api = root.DeliveryCues;
    if (api && typeof api.strip === "function") return api.strip(raw);
    return raw.replace(/\[\[[^\]]*\]\]/g, "").replace(/[ \t]{2,}/g, " ").trim();
  }

  function mockOn() {
    return !!(root.MockStories && root.MockStories.enabled && root.MockStories.enabled());
  }

  function core() { return root.StoriesCore; }
  function wiki() { return root.WikiStories; }

  function autoplayOn() {
    try {
      var saved = JSON.parse(localStorage.getItem(AUTOPLAY_KEY) || "{}");
      return saved.autoplay !== false;
    } catch (e) {
      return true;
    }
  }

  function setAutoplay(on) {
    try { localStorage.setItem(AUTOPLAY_KEY, JSON.stringify({ autoplay: !!on })); } catch (e) {}
  }

  function ensureStore() {
    if (store) return store;
    if (!wiki() || !root.WikiStoriesReader) return null;
    store = wiki().createStore({ gh: root.WikiStoriesReader, caches: root.caches || null });
    state = wiki().initialState();
    return store;
  }

  function loadCatalog() {
    if (catalog || catalogFailed) return Promise.resolve(catalog);
    if (mockOn() && root.MockStories.catalog) {
      return root.MockStories.catalog().then(function (data) {
        catalog = data;
        return catalog;
      }).catch(function () {
        catalogFailed = true;
        return null;
      });
    }
    return fetch(CATALOG_URL, { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        catalog = data;
        return catalog;
      })
      .catch(function () {
        catalogFailed = true;
        catalog = null;
        return null;
      });
  }

  function filteredGroups() {
    return core().filterStories(groups, { category: category, keyword: keyword });
  }

  function scopedGroups() {
    return core().filterStories(groups, { category: category, keyword: "" });
  }

  function currentOrder() {
    return core().autoplayOrder(filteredGroups(), loaded);
  }

  function paragraphs(text) {
    var parts = core() && core().splitParagraphs ? core().splitParagraphs(text) : String(text || "")
      .split(/\n\s*\n/)
      .map(function (p) { return p.trim(); })
      .filter(Boolean);
    return parts
      .map(function (p) { return "<p>" + esc(p).replace(/\n/g, "<br />") + "</p>"; })
      .join("");
  }

  function playIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor"/></svg>';
  }

  function pauseIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>';
  }

  function keywordChipHtml(kw, extraClass) {
    var on = keyword && kw.key === core().normalizeKeyword(keyword);
    return '<button type="button" class="ui-chip st-kw-chip' + (extraClass ? " " + extraClass : "") +
      (on ? " is-on" : "") + '" data-story-kw="' + esc(kw.key) + '">' + esc(kw.label) + "</button>";
  }

  function keywordChipsHtml(group) {
    var list = Array.isArray(group.keywords) ? group.keywords : [];
    if (!list.length) return "";
    var compact = core().compactKeywords(list, keyword, !!expandedKeywords[group.slug]);
    var html = compact.shown.map(function (kw) { return keywordChipHtml(kw, "st-kw-chip--card"); }).join("");
    if (compact.hidden) {
      html += '<button type="button" class="st-kw-more" data-story-kw-more="' + esc(group.slug) +
        '" aria-expanded="false">+' + compact.hidden + "</button>";
    } else if (compact.expanded) {
      html += '<button type="button" class="st-kw-more" data-story-kw-more="' + esc(group.slug) +
        '" aria-expanded="true">Less</button>';
    }
    return '<div class="st-kw-row' + (compact.expanded ? " is-open" : "") + '">' + html + "</div>";
  }

  function lessonHtml(story, lesson) {
    var key = wiki().storyKey(story.slug, lesson.n);
    return (
      '<li class="st-lesson" data-story-key="' + esc(key) + '">' +
        '<div class="st-lesson-head">' +
          '<button type="button" class="st-lesson-toggle" data-story-toggle aria-haspopup="dialog">' +
            '<span class="st-lesson-num" aria-hidden="true">' + lesson.n + "</span>" +
            '<span class="st-lesson-main">' +
              '<span class="st-lesson-title">' + esc(plainStoryText(lesson.title)) + "</span>" +
              (lesson.lesson ? '<span class="st-lesson-sub">' + esc(plainStoryText(lesson.lesson)) + "</span>" : "") +
            "</span>" +
          "</button>" +
          '<button type="button" class="st-play" data-story-play aria-label="Play lesson ' + lesson.n + ": " + esc(plainStoryText(lesson.title)) + '">' +
            playIcon() + pauseIcon() +
          "</button>" +
        "</div>" +
        '<div class="st-progress" hidden>' +
          '<div class="st-bar" role="slider" tabindex="-1" aria-label="Seek lesson ' + lesson.n + '"><span class="st-bar-fill"></span></div>' +
          '<span class="st-time">0:00</span>' +
        "</div>" +
      "</li>"
    );
  }

  function placeholderLessons(count) {
    var n = Math.max(0, Math.floor(Number(count) || 0));
    var html = "";
    for (var i = 1; i <= n; i++) {
      html += '<li class="st-lesson is-placeholder"><div class="st-lesson-head">' +
        '<span class="st-lesson-num" aria-hidden="true">' + i + "</span>" +
        '<span class="st-lesson-main"><span class="st-lesson-title">Lesson ' + i + "</span>" +
        '<span class="st-lesson-sub">Tap the group to load this story.</span></span></div></li>';
    }
    return html;
  }

  function groupHtml(group) {
    var story = loaded[group.slug];
    var title = (story && story.videoTitle) || group.title;
    var channel = (story && story.channel) || group.channel;
    var lessons = story && story.lessons
      ? story.lessons.map(function (lesson) { return lessonHtml(story, lesson); }).join("")
      : placeholderLessons(group.lessons);
    return (
      '<section class="ui-card dx-card st-group" data-story-slug="' + esc(group.slug) + '">' +
        '<div class="st-group-head">' +
          '<p class="st-channel">' + esc(channel || "Wiki Insights") + "</p>" +
          "<h2>" + esc(title) + "</h2>" +
          '<p class="st-section"><span class="st-dot" style="--st-color:' + esc(group.sectionColor) + '"></span>' +
            esc(group.sectionTitle) + "</p>" +
        "</div>" +
        keywordChipsHtml(group) +
        '<div class="st-group-tools">' +
          '<p class="st-lesson-count">' + (group.lessons || (story && story.lessons.length) || 0) +
            " lesson" + ((group.lessons || 0) === 1 ? "" : "s") + " · tap to read, play to listen</p>" +
        "</div>" +
        (story === null
          ? '<p class="st-missing">This story is not available right now.</p>'
          : '<ol class="st-lesson-list">' + lessons + "</ol>") +
      "</section>"
    );
  }

  function ensureKeywordChrome() {
    var kwEl = $("stories-keywords");
    if (!kwEl || $("stories-kw-input")) return;
    kwEl.innerHTML =
      '<label class="st-kw-search"><span class="sr-only">Search keywords</span>' +
        '<input id="stories-kw-input" type="search" inputmode="search" placeholder="Search keywords" /></label>' +
      '<div id="stories-kw-pick" class="st-kw-pick"></div>';
  }

  function renderKeywordPicks() {
    ensureKeywordChrome();
    var pick = $("stories-kw-pick");
    if (!pick || !core()) return;
    var scoped = scopedGroups();
    var common = core().keywordCounts(scoped, keywordQuery).filter(function (row) {
      return !keyword || row.key !== core().normalizeKeyword(keyword);
    }).slice(0, KEYWORD_PICK);
    var active = keyword
      ? '<button type="button" class="ui-chip st-kw-chip is-on" data-story-kw-clear="1">' +
        esc(keyword) + " ×</button>"
      : "";
    pick.innerHTML = active + common.map(function (row) {
      return '<button type="button" class="ui-chip st-kw-chip" data-story-kw="' + esc(row.key) + '">' +
        esc(row.label) + ' <span class="sp-cat-count">' + row.count + "</span></button>";
    }).join("");
    if (!keywordQuery) pick.scrollLeft = 0;
  }

  function renderFilters() {
    var catsEl = $("stories-cats");
    if (!catsEl || !core()) return;
    var sections = core().sectionList(catalog);
    var counts = core().categoryCounts(groups, sections);
    var ordered = core().orderedSections(sections, counts);
    var chips = [{ id: "all", title: "All", count: counts.all || 0 }].concat(
      ordered.map(function (section) {
        return { id: section.id, title: section.title, count: counts[section.id] || 0 };
      }).filter(function (item) { return item.id === "all" || item.count > 0 || item.id === category; })
    );
    catsEl.innerHTML = chips.map(function (item) {
      var on = item.id === category;
      return '<button type="button" class="ui-chip sp-cat-chip' + (on ? " is-on" : "") +
        '" data-story-cat="' + esc(item.id) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        "<span>" + esc(item.title) + '</span><span class="sp-cat-count">' + item.count + "</span></button>";
    }).join("");
    renderKeywordPicks();
  }

  function scrollFilteredTop() {
    var head = $("stories-list") || $("stories-root");
    if (head && head.scrollIntoView) head.scrollIntoView({ block: "start" });
    try { window.scrollTo(0, 0); } catch (e) {}
  }

  function renderList() {
    var list = $("stories-list");
    var status = $("stories-status");
    if (!list) return;
    var shown = filteredGroups();
    var lessonTotal = shown.reduce(function (sum, group) { return sum + (group.lessons || 0); }, 0);
    if (status) {
      status.textContent = shown.length + (shown.length === 1 ? " story" : " stories") +
        " · " + lessonTotal + (lessonTotal === 1 ? " lesson" : " lessons");
    }
    if (!shown.length) {
      list.innerHTML = '<div class="ui-card dx-card st-empty">No stories match this filter.</div>';
      return;
    }
    list.innerHTML = shown.map(groupHtml).join("");
    paint();
    watchGroups();
  }

  function renderNote(html) {
    var list = $("stories-list");
    var status = $("stories-status");
    if (status) status.textContent = "";
    if (list) list.innerHTML = '<div class="ui-card dx-card st-empty">' + html + "</div>";
  }

  function storiesHead() {
    return document.querySelector(".st-stories-head");
  }

  function setStoriesChrome(on) {
    var head = storiesHead();
    if (head) head.hidden = !on;
  }

  function rawSyncConfig() {
    try {
      return localStorage.getItem("dong-gh-sync");
    } catch (e) {
      return null;
    }
  }

  function restoreSyncConfig(raw) {
    try {
      if (raw == null) localStorage.removeItem("dong-gh-sync");
      else localStorage.setItem("dong-gh-sync", raw);
    } catch (e) {}
  }

  function writeSyncToken(token) {
    var trimmed = String(token == null ? "" : token).trim();
    if (!trimmed) return null;
    if (root.GhSync && typeof root.GhSync.writeConfig === "function") {
      return root.GhSync.writeConfig(trimmed);
    }
    var repo = "Dong-Xuyong/progress-sync";
    try {
      var existing = JSON.parse(localStorage.getItem("dong-gh-sync") || "null");
      if (existing && typeof existing.repo === "string" && existing.repo.trim()) {
        repo = existing.repo.trim();
      }
    } catch (e) {}
    var cfg = { token: trimmed, repo: repo };
    try {
      localStorage.setItem("dong-gh-sync", JSON.stringify(cfg));
    } catch (e) {
      return null;
    }
    return cfg;
  }

  function authFailed(result) {
    var msg = result && result.error ? String(result.error) : "";
    return /GitHub error 401\b/.test(msg) || /GitHub error 403\b/.test(msg);
  }

  function eyeIcon(open) {
    if (open) {
      return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.3 3.3 20.7 20.7l-1.4 1.4-3.1-3.1A11.6 11.6 0 0 1 12 19C6.5 19 2.2 14.8 1 12c.6-1.4 1.8-3.2 3.5-4.7L1.9 4.7zm7.2 7.2 3 3A2.5 2.5 0 0 1 10.5 10.5zM12 5c5.5 0 9.8 4.2 11 7-.4.9-1.1 2.1-2.1 3.3l-2.2-2.2A4.5 4.5 0 0 0 12.9 7.3L10.6 5.1C11.1 5 11.5 5 12 5z"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5c5.5 0 9.8 4.2 11 7-1.2 2.8-5.5 7-11 7S2.2 14.8 1 12C2.2 9.2 6.5 5 12 5zm0 2.5A4.5 4.5 0 1 0 16.5 12 4.5 4.5 0 0 0 12 7.5zm0 2A2.5 2.5 0 1 1 9.5 12 2.5 2.5 0 0 1 12 9.5z"/></svg>';
  }

  function renderConnect(errorText) {
    var list = $("stories-list");
    var status = $("stories-status");
    setStoriesChrome(false);
    if (status) status.textContent = "";
    if (!list) return;
    list.innerHTML =
      '<form class="ui-card dx-card st-connect" id="st-connect-form" autocomplete="off">' +
        "<h2>Connect sync</h2>" +
        (errorText ? '<p class="st-connect-error" role="alert">' + esc(errorText) + "</p>" : "") +
        '<label class="st-connect-label" for="st-connect-token">GitHub token</label>' +
        '<div class="st-connect-field">' +
          '<input id="st-connect-token" name="gh-sync-token" type="password" autocomplete="off" ' +
            'autocapitalize="off" autocorrect="off" spellcheck="false" />' +
          '<button type="button" class="st-connect-eye" id="st-connect-eye" aria-label="Show token" aria-pressed="false">' +
            eyeIcon(false) +
          "</button>" +
        "</div>" +
        '<button type="submit" class="ui-btn st-connect-save">Save</button>' +
        '<p class="st-connect-note">The token is stored only in this browser and shared by all your apps on this site.</p>' +
      "</form>";
  }

  function reloadSpeakingPrivate() {
    if (root.SpeakingApp && typeof root.SpeakingApp.reloadPrivate === "function") {
      return Promise.resolve(root.SpeakingApp.reloadPrivate()).catch(function () {});
    }
    return Promise.resolve();
  }

  function applyIndex(pair) {
    indexResult = pair[0];
    if (!visible) return;
    if (!indexResult || indexResult.status === "no-token") {
      renderConnect();
      return;
    }
    if (indexResult.status === "error") {
      if (authFailed(indexResult)) {
        renderConnect("That token can't read progress-sync");
        return;
      }
      setStoriesChrome(true);
      renderNote("Could not load stories right now.");
      return;
    }
    if (!indexResult.entries.length) {
      setStoriesChrome(true);
      renderNote("No stories yet.");
      return;
    }
    setStoriesChrome(true);
    groups = core().joinStories(indexResult.entries, pair[1]);
    renderFilters();
    renderList();
  }

  function loadStoriesIndex(refresh) {
    ensureStore();
    if (!store || (!store.hasToken() && !mockOn())) {
      renderConnect();
      return Promise.resolve();
    }
    setStoriesChrome(true);
    renderNote("Loading stories…");
    return Promise.all([
      store.loadIndex(refresh ? { refresh: true } : undefined),
      loadCatalog(),
    ]).then(applyIndex);
  }

  function saveConnectToken() {
    var input = $("st-connect-token");
    var trimmed = input ? String(input.value || "").trim() : "";
    if (input) input.value = "";
    if (!trimmed) {
      renderConnect();
      return Promise.resolve();
    }
    var previous = rawSyncConfig();
    var previousCfg = null;
    try { previousCfg = previous ? JSON.parse(previous) : null; } catch (e) { previousCfg = null; }
    var hadWorking = !!(previousCfg && typeof previousCfg.token === "string" && previousCfg.token.trim());
    writeSyncToken(trimmed);
    trimmed = "";
    setStoriesChrome(true);
    renderNote("Loading stories…");
    ensureStore();
    return Promise.all([
      store.loadIndex({ refresh: true }),
      loadCatalog(),
    ]).then(function (pair) {
      if (pair[0] && authFailed(pair[0])) {
        if (hadWorking) restoreSyncConfig(previous);
        renderConnect("That token can't read progress-sync");
        return reloadSpeakingPrivate();
      }
      applyIndex(pair);
      return reloadSpeakingPrivate();
    }).catch(function () {
      if (hadWorking) restoreSyncConfig(previous);
      renderConnect("That token can't read progress-sync");
    });
  }

  function paintRow(row) {
    if (!row || !state) return;
    var key = row.getAttribute("data-story-key");
    var current = state.current === key;
    var status = current ? state.status : "idle";
    var playing = status === "playing";
    var loadingNow = status === "loading" || status === "resuming";
    row.classList.toggle("is-open", readerOpen && readerKey === key);
    row.classList.toggle("is-current", current);
    row.classList.toggle("is-playing", playing);
    row.classList.toggle("is-loading", loadingNow);
    var progress = row.querySelector(".st-progress");
    if (progress) progress.hidden = !current;
    var play = row.querySelector("[data-story-play]");
    if (play) {
      play.setAttribute("aria-pressed", String(playing || loadingNow));
      play.classList.toggle("is-pause", playing || loadingNow);
    }
    var duration = current && state.duration ? state.duration : 0;
    var time = current ? state.time : 0;
    var fill = row.querySelector(".st-bar-fill");
    if (fill) fill.style.width = (duration ? Math.min(100, (time / duration) * 100) : 0) + "%";
    var label = row.querySelector(".st-time");
    if (label) {
      label.textContent = duration
        ? wiki().formatTime(time) + " / " + wiki().formatTime(duration)
        : wiki().formatTime(time);
    }
  }

  function paint() {
    var rootEl = $("stories-root");
    if (!rootEl) return;
    rootEl.querySelectorAll(".st-lesson[data-story-key]").forEach(paintRow);
    paintReader();
  }

  function findLesson(key) {
    var parts = String(key || "").split("#");
    var story = loaded[parts[0]];
    if (!story) return null;
    var n = Number(parts[1]);
    for (var i = 0; i < story.lessons.length; i++) {
      if (story.lessons[i].n === n) return { story: story, lesson: story.lessons[i] };
    }
    return null;
  }

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = "auto";
    audio.addEventListener("playing", function () {
      dispatch({ type: "playing", key: audioKey, duration: audio.duration });
    });
    audio.addEventListener("pause", function () {
      if (!audio.paused || audio.ended) return;
      dispatch({ type: "paused", key: audioKey });
    });
    audio.addEventListener("timeupdate", function () {
      if (!state || state.current !== audioKey) return;
      state = wiki().reduce(state, {
        type: "progress",
        key: audioKey,
        time: audio.currentTime,
        duration: audio.duration,
      });
      var row = document.querySelector('.st-lesson[data-story-key="' + audioKey + '"]');
      if (row) paintRow(row);
      paintReader();
    });
    audio.addEventListener("ended", function () {
      dispatch({
        type: "ended",
        key: audioKey,
        order: currentOrder(),
        autoplay: autoplayOn(),
      });
    });
    audio.addEventListener("error", function () {
      if (!audioKey || !audio.getAttribute("src")) return;
      dispatch({ type: "fail", key: audioKey, reason: "error" });
    });
    return audio;
  }

  function startAudio(key) {
    var entry = findLesson(key);
    if (!entry || !store) {
      dispatch({ type: "fail", key: key, reason: "missing" });
      return;
    }
    var el = ensureAudio();
    store.audioUrl(entry.lesson).then(function (url) {
      if (!state || state.current !== key) return;
      if (!url) {
        dispatch({ type: "fail", key: key, reason: "missing" });
        var status = $("stories-status");
        if (status) status.textContent = "Audio isn't ready yet";
        return;
      }
      audioKey = key;
      if (el.getAttribute("src") !== url) el.src = url;
      el.playbackRate = readerSpeed;
      var startAt = 0;
      if (pendingSeek != null && pendingSeek.key === key) {
        startAt = pendingSeek.time;
        pendingSeek = null;
      }
      try { el.currentTime = startAt; } catch (e) {}
      if (state.status !== "loading") return;
      el.play().catch(function () { dispatch({ type: "paused", key: key }); });
    }).catch(function () {
      if (!state || state.current !== key) return;
      dispatch({ type: "fail", key: key, reason: "error" });
    });
  }

  function dispatch(action) {
    if (!state || !wiki()) return;
    var prev = state;
    if (action && action.type === "ended") {
      action.order = currentOrder();
      action.autoplay = autoplayOn();
    }
    state = wiki().reduce(prev, action);
    if (state.current !== prev.current) {
      if (audio && !audio.paused) audio.pause();
      if (state.current && state.status === "loading") {
        var slug = String(state.current).split("#")[0];
        ensureStory(slug).then(function () {
          if (state && state.current) {
            if (!state.open[state.current]) state = wiki().reduce(state, { type: "toggle", key: state.current });
            startAudio(state.current);
            paint();
          }
        });
      }
    } else if (state.current) {
      if (state.status === "paused" && prev.status !== "paused" && audio && !audio.paused) audio.pause();
      else if (state.status === "resuming" && prev.status !== "resuming") {
        if (audioKey === state.current && audio && audio.getAttribute("src")) {
          audio.playbackRate = readerSpeed;
          audio.play().catch(function () { dispatch({ type: "paused", key: state.current }); });
        } else {
          state = wiki().reduce(state, { type: "press", key: state.current });
          startAudio(state.current);
        }
      }
    }
    if (readerOpen && action && action.type === "ended" && state.current) {
      readerKey = state.current;
      renderReader();
    }
    paint();
  }

  function stop() {
    if (audio && !audio.paused) audio.pause();
    if (state) state = wiki().reduce(state, { type: "stop" });
    paint();
  }

  function ensureStory(slug) {
    if (loaded[slug]) return Promise.resolve(loaded[slug]);
    if (loading[slug]) return loading[slug];
    if (!store) return Promise.resolve(null);
    loading[slug] = store.loadStory(slug).then(function (story) {
      loaded[slug] = story;
      delete loading[slug];
      if (visible) refreshGroup(slug);
      if (readerOpen && readerKey && String(readerKey).split("#")[0] === slug) {
        renderReader();
        paintReader();
      }
      return story;
    }).catch(function () {
      loaded[slug] = null;
      delete loading[slug];
      if (visible) refreshGroup(slug);
      return null;
    });
    return loading[slug];
  }

  function refreshGroup(slug) {
    var section = document.querySelector('.st-group[data-story-slug="' + slug + '"]');
    var group = groups.filter(function (row) { return row.slug === slug; })[0];
    if (!section || !group) return;
    var wrap = document.createElement("div");
    wrap.innerHTML = groupHtml(group);
    section.replaceWith(wrap.firstChild);
    paint();
  }

  function watchGroups() {
    if (observer) observer.disconnect();
    var nodes = document.querySelectorAll(".st-group[data-story-slug]");
    if (!nodes.length) return;
    if (typeof IntersectionObserver !== "function") {
      Array.prototype.forEach.call(nodes, function (node) {
        ensureStory(node.getAttribute("data-story-slug"));
      });
      return;
    }
    observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        ensureStory(entry.target.getAttribute("data-story-slug"));
      });
    }, { rootMargin: "240px 0px" });
    Array.prototype.forEach.call(nodes, function (node) { observer.observe(node); });
  }

  function show() {
    visible = true;
    var rootEl = $("stories-root");
    if (rootEl) rootEl.hidden = false;
    return loadStoriesIndex(false);
  }

  function hide() {
    visible = false;
    closeReader(true);
    stop();
    if (observer) observer.disconnect();
    var rootEl = $("stories-root");
    if (rootEl) rootEl.hidden = true;
  }

  function applyKeyword(value) {
    keyword = core().normalizeKeyword(value);
    keywordQuery = "";
    var input = $("stories-kw-input");
    if (input) input.value = "";
    stop();
    renderFilters();
    renderList();
    scrollFilteredTop();
  }

  function bind() {
    if (bound) return;
    bound = true;
    var rootEl = $("stories-root");
    if (!rootEl) return;
    rootEl.addEventListener("submit", function (ev) {
      if (ev.target && ev.target.id === "st-connect-form") {
        ev.preventDefault();
        saveConnectToken();
      }
    });
    rootEl.addEventListener("click", function (ev) {
      var eye = ev.target.closest("#st-connect-eye");
      if (eye) {
        var tokenInput = $("st-connect-token");
        if (!tokenInput) return;
        var show = tokenInput.type === "password";
        tokenInput.type = show ? "text" : "password";
        eye.setAttribute("aria-pressed", show ? "true" : "false");
        eye.setAttribute("aria-label", show ? "Hide token" : "Show token");
        eye.innerHTML = eyeIcon(show);
        return;
      }
      var cat = ev.target.closest("[data-story-cat]");
      if (cat) {
        category = cat.getAttribute("data-story-cat") || "all";
        if (keyword) {
          var still = core().keywordCounts(scopedGroups(), "").some(function (row) {
            return row.key === core().normalizeKeyword(keyword);
          });
          if (!still) keyword = "";
        }
        stop();
        renderFilters();
        renderList();
        return;
      }
      if (ev.target.closest("[data-story-kw-clear]")) {
        keyword = "";
        stop();
        renderFilters();
        renderList();
        scrollFilteredTop();
        return;
      }
      var more = ev.target.closest("[data-story-kw-more]");
      if (more) {
        var slugMore = more.getAttribute("data-story-kw-more");
        expandedKeywords[slugMore] = !expandedKeywords[slugMore];
        refreshGroup(slugMore);
        return;
      }
      var kw = ev.target.closest("[data-story-kw]");
      if (kw) {
        applyKeyword(kw.getAttribute("data-story-kw"));
        return;
      }
      var group = ev.target.closest(".st-group[data-story-slug]");
      if (group && !ev.target.closest("[data-story-play]") && !ev.target.closest("[data-story-toggle]")) {
        ensureStory(group.getAttribute("data-story-slug"));
      }
      var row = ev.target.closest(".st-lesson[data-story-key]");
      if (!row) return;
      var key = row.getAttribute("data-story-key");
      var slug = String(key).split("#")[0];
      ensureStory(slug).then(function () {
        if (ev.target.closest("[data-story-play]")) {
          var duration = (findLesson(key) || {}).lesson && findLesson(key).lesson.durationSec;
          var alreadyPlaying = state && state.current === key && (state.status === "playing" || state.status === "loading" || state.status === "resuming");
          dispatch({ type: "press", key: key, duration: duration });
          if (!alreadyPlaying) openReader(key, { keepScroll: true });
          return;
        }
        if (ev.target.closest("[data-story-toggle]") || ev.target.closest(".st-lesson-head")) {
          openReader(key, { keepScroll: true });
        }
      });
    });
    rootEl.addEventListener("input", function (ev) {
      if (ev.target && ev.target.id === "stories-kw-input") {
        keywordQuery = ev.target.value || "";
        renderKeywordPicks();
      }
    });
    rootEl.addEventListener("keydown", function (ev) {
      if (ev.target && ev.target.id === "stories-kw-input" && ev.key === "Enter") {
        var first = core().keywordCounts(scopedGroups(), keywordQuery)[0];
        if (first) applyKeyword(first.key);
      }
    });
    rootEl.addEventListener("change", function (ev) {
      if (ev.target && ev.target.matches("[data-story-autoplay]")) setAutoplay(ev.target.checked);
    });
  }

  function mountChrome() {
    var tools = $("stories-tools");
    if (!tools || tools.dataset.ready) return;
    tools.dataset.ready = "1";
    tools.innerHTML =
      '<label class="st-autoplay"><input type="checkbox" data-story-autoplay' +
      (autoplayOn() ? " checked" : "") + ' /><span class="st-switch" aria-hidden="true"></span>' +
      "<span>Autoplay next</span></label>";
  }

  function loadReaderSize() {
    try {
      return core().normalizeReaderSize(localStorage.getItem(core().READER_SIZE_KEY));
    } catch (e) {
      return "md";
    }
  }

  function saveReaderSize(size) {
    try { localStorage.setItem(core().READER_SIZE_KEY, size); } catch (e) {}
  }

  function loadReaderScale() {
    try { return core().loadReaderScale(localStorage); } catch (e) { return 1; }
  }

  function saveReaderScale(scale) {
    try { core().persistReaderScale(localStorage, scale); } catch (e) {}
  }

  function loadCuesHidden() {
    try { return localStorage.getItem(core().CUES_HIDDEN_KEY) === "1"; } catch (e) { return false; }
  }

  function saveCuesHidden(on) {
    try { localStorage.setItem(core().CUES_HIDDEN_KEY, on ? "1" : "0"); } catch (e) {}
  }

  function cuesApi() { return root.DeliveryCues; }

  function applyReaderScale(scale, persist) {
    readerScale = core().clampReaderScale(scale);
    var snap = core().snapSizeForScale(readerScale);
    readerSize = snap || core().nearestReaderSize(readerScale);
    var ov = $("story-reader");
    if (ov) ov.style.setProperty("--st-reader-scale", String(readerScale));
    if (persist) {
      saveReaderScale(readerScale);
      saveReaderSize(readerSize);
    }
    paintReaderChrome();
  }

  function pointerDistance() {
    var ids = Object.keys(pinchPointers);
    if (ids.length < 2) return 0;
    var a = pinchPointers[ids[0]];
    var b = pinchPointers[ids[1]];
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function touchDistance(touches) {
    if (!touches || touches.length < 2) return 0;
    var dx = touches[0].clientX - touches[1].clientX;
    var dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function closeCuePop() {
    var pop = $("st-cue-pop");
    cuePopOpen = false;
    if (pop) {
      pop.hidden = true;
      pop.removeAttribute("data-cue");
    }
    document.querySelectorAll("#st-reader-body .st-cue[aria-expanded='true']").forEach(function (node) {
      node.setAttribute("aria-expanded", "false");
      node.removeAttribute("aria-describedby");
    });
  }

  function placeCuePop(anchor) {
    var pop = $("st-cue-pop");
    if (!pop || !anchor) return;
    var rect = anchor.getBoundingClientRect();
    var pad = 10;
    pop.hidden = false;
    var width = pop.offsetWidth || 240;
    var height = pop.offsetHeight || 80;
    var left = Math.min(window.innerWidth - width - pad, Math.max(pad, rect.left));
    var top = rect.bottom + 8;
    if (top + height > window.innerHeight - pad) top = Math.max(pad, rect.top - height - 8);
    pop.style.left = left + "px";
    pop.style.top = top + "px";
  }

  function openCuePop(btn) {
    var api = cuesApi();
    var pop = $("st-cue-pop");
    if (!api || !pop || !btn) return;
    var copy = api.popoverCopy(btn.getAttribute("data-cue"), btn.getAttribute("data-cue-note") || "");
    if (!copy) return;
    closeCuePop();
    $("st-cue-pop-name").textContent = copy.label;
    var explainEl = $("st-cue-pop-explain");
    var noteEl = $("st-cue-pop-note");
    if (copy.action || copy.reason) {
      explainEl.textContent = copy.action || copy.explain;
      if (copy.reason) {
        noteEl.hidden = false;
        noteEl.textContent = copy.reason;
      } else {
        noteEl.hidden = true;
        noteEl.textContent = "";
      }
    } else {
      explainEl.textContent = copy.explain;
      noteEl.hidden = true;
      noteEl.textContent = "";
    }
    pop.hidden = false;
    pop.setAttribute("data-cue", copy.id);
    btn.setAttribute("aria-expanded", "true");
    btn.setAttribute("aria-describedby", "st-cue-pop");
    cuePopOpen = true;
    placeCuePop(btn);
  }

  function legendHtml(parsed) {
    var api = cuesApi();
    if (!api || !parsed || !parsed.hasCues) return "";
    var items = api.legendItems(parsed.used);
    return (
      '<details class="st-cue-legend" id="st-cue-legend">' +
        "<summary>Delivery cues</summary>" +
        '<ul class="st-cue-legend-list">' +
          items.map(function (item) {
            return '<li class="st-cue-legend-item st-cue-legend-item--' + esc(item.id) + '">' +
              '<span class="st-cue-legend-glyph" aria-hidden="true">' + esc(item.glyph) + "</span>" +
              "<span><strong>" + esc(item.label) + "</strong> " + esc(item.explain) + "</span></li>";
          }).join("") +
        "</ul>" +
        '<button type="button" class="st-reader-pill st-cue-toggle" id="st-cue-toggle" aria-pressed="' +
          (cuesHidden ? "true" : "false") + '">' +
          (cuesHidden ? "Show cues" : "Hide cues") +
        "</button>" +
      "</details>"
    );
  }

  function storyHtml(fields, lesson) {
    var api = cuesApi();
    var story = fields.story || "";
    if (!story && fields.paragraphs && fields.paragraphs.length) story = fields.paragraphs.join("\n\n");
    if (!story) story = (lesson && lesson.lesson) || "";
    if (!api) {
      parsedCues = null;
      return (fields.paragraphs.map(function (p) {
        return "<p>" + esc(p).replace(/\n/g, "<br />") + "</p>";
      }).join("") || paragraphs(lesson && lesson.lesson));
    }
    parsedCues = api.parse(story, fields.cues);
    return api.renderParagraphsHtml(parsedCues);
  }

  function readerBtn(id, label, icon, extraClass) {
    var el = document.createElement("button");
    el.type = "button";
    el.id = id;
    el.className = "st-reader-icon" + (extraClass ? " " + extraClass : "");
    el.setAttribute("aria-label", label);
    el.innerHTML = icon;
    return el;
  }

  function readerIsCurrent() {
    return !!(state && readerKey && state.current === readerKey);
  }

  function readerPlaying() {
    if (!readerIsCurrent()) return false;
    return state.status === "playing" || state.status === "loading" || state.status === "resuming";
  }

  function readerTime() {
    if (readerIsCurrent()) return { time: state.time || 0, duration: state.duration || 0 };
    var entry = findLesson(readerKey);
    var duration = entry && entry.lesson ? entry.lesson.durationSec || 0 : 0;
    return { time: 0, duration: duration };
  }

  function buildReader() {
    if (readerBuilt && $("story-reader")) return;
    readerScale = loadReaderScale();
    readerSize = core().snapSizeForScale(readerScale) || core().nearestReaderSize(readerScale);
    cuesHidden = loadCuesHidden();
    var ov = document.createElement("div");
    ov.id = "story-reader";
    ov.className = "st-reader";
    ov.hidden = true;
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Story script");
    ov.setAttribute("data-font-size", readerSize);
    ov.style.setProperty("--st-reader-scale", String(readerScale));
    if (cuesHidden) ov.classList.add("cues-hidden");

    var head = document.createElement("div");
    head.className = "st-reader-head";
    head.appendChild(readerBtn("st-reader-close", "Close story reader", READER_ICONS.close));
    var titleWrap = document.createElement("div");
    titleWrap.className = "st-reader-title-wrap";
    titleWrap.innerHTML =
      '<p id="st-reader-title" class="st-reader-title"></p>' +
      '<p id="st-reader-meta" class="st-reader-meta"></p>';
    head.appendChild(titleWrap);
    var sizeBtn = document.createElement("button");
    sizeBtn.type = "button";
    sizeBtn.id = "st-reader-size";
    sizeBtn.className = "st-reader-pill";
    sizeBtn.setAttribute("aria-label", "Cycle text size");
    sizeBtn.textContent = "M";
    head.appendChild(sizeBtn);

    var body = document.createElement("div");
    body.id = "st-reader-body";
    body.className = "st-reader-body";

    var pop = document.createElement("div");
    pop.id = "st-cue-pop";
    pop.className = "st-cue-pop";
    pop.hidden = true;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Delivery cue");
    pop.innerHTML =
      '<p id="st-cue-pop-name" class="st-cue-pop-name"></p>' +
      '<p id="st-cue-pop-explain" class="st-cue-pop-explain"></p>' +
      '<p id="st-cue-pop-note" class="st-cue-pop-note" hidden></p>';

    var dock = document.createElement("div");
    dock.className = "st-reader-dock";
    dock.innerHTML =
      '<div class="st-reader-transport">' +
        '<button type="button" class="st-reader-icon" id="st-reader-prev" aria-label="Previous lesson">' + READER_ICONS.prev + "</button>" +
        '<button type="button" class="st-reader-icon st-reader-icon--primary" id="st-reader-play" aria-label="Play">' + READER_ICONS.play + "</button>" +
        '<button type="button" class="st-reader-icon" id="st-reader-next" aria-label="Next lesson">' + READER_ICONS.next + "</button>" +
      "</div>" +
      '<div class="st-reader-scrub">' +
        '<span class="st-reader-time" id="st-reader-cur">0:00</span>' +
        '<input type="range" class="st-reader-range" id="st-reader-range" min="0" max="60" step="0.1" value="0" aria-label="Lesson position">' +
        '<span class="st-reader-time" id="st-reader-dur">0:00</span>' +
      "</div>" +
      '<div class="st-reader-speeds" role="group" aria-label="Playback speed">' +
        core().READER_SPEEDS.map(function (sp) {
          return '<button type="button" class="st-reader-pill" data-story-speed="' + sp + '">' + sp + "×</button>";
        }).join("") +
      "</div>";

    ov.appendChild(head);
    ov.appendChild(body);
    ov.appendChild(pop);
    ov.appendChild(dock);
    document.body.appendChild(ov);

    $("st-reader-close").addEventListener("click", function () { closeReader(); });
    $("st-reader-size").addEventListener("click", function () {
      var next = core().cycleReaderSizeFromScale(readerScale);
      applyReaderScale(core().sizeToScale(next), true);
    });

    ov.addEventListener("click", function (ev) {
      if (suppressCueClick) {
        suppressCueClick = false;
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      var toggle = ev.target.closest("#st-cue-toggle");
      if (toggle) {
        cuesHidden = !cuesHidden;
        saveCuesHidden(cuesHidden);
        ov.classList.toggle("cues-hidden", cuesHidden);
        toggle.setAttribute("aria-pressed", cuesHidden ? "true" : "false");
        toggle.textContent = cuesHidden ? "Show cues" : "Hide cues";
        closeCuePop();
        return;
      }
      var cue = ev.target.closest("#st-reader-body .st-cue");
      if (cue) {
        ev.preventDefault();
        openCuePop(cue);
        return;
      }
      if (cuePopOpen && !ev.target.closest("#st-cue-pop")) closeCuePop();
    });

    ov.addEventListener("mouseover", function (ev) {
      var cue = ev.target.closest("#st-reader-body .st-cue");
      if (cue) openCuePop(cue);
    });
    ov.addEventListener("focusin", function (ev) {
      var cue = ev.target.closest("#st-reader-body .st-cue");
      if (cue) openCuePop(cue);
    });

    body.addEventListener("pointerdown", function (ev) {
      var cueBtn = ev.target.closest && ev.target.closest(".st-cue");
      cueWasOpen = !!(cueBtn && cueBtn.getAttribute("aria-expanded") === "true");
      pinchPointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      if (Object.keys(pinchPointers).length === 2) {
        pinch = { mode: "pointer", startDist: pointerDistance(), startScale: readerScale };
        suppressCueClick = true;
        closeCuePop();
      }
    });
    body.addEventListener("pointermove", function (ev) {
      if (!pinchPointers[ev.pointerId]) return;
      pinchPointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      if (pinch && pinch.mode === "pointer" && Object.keys(pinchPointers).length >= 2) {
        ev.preventDefault();
        applyReaderScale(core().scaleFromPinch(pinch.startScale, pinch.startDist, pointerDistance()), false);
      }
    }, { passive: false });
    function endPinchPointer(ev) {
      if (!pinchPointers[ev.pointerId]) return;
      delete pinchPointers[ev.pointerId];
      if (pinch && pinch.mode === "pointer" && Object.keys(pinchPointers).length < 2) {
        pinch = null;
        applyReaderScale(readerScale, true);
      }
    }
    body.addEventListener("pointerup", endPinchPointer);
    body.addEventListener("pointercancel", endPinchPointer);

    body.addEventListener("touchstart", function (ev) {
      if (ev.touches.length === 2 && !(pinch && pinch.mode === "pointer")) {
        pinch = { mode: "touch", startDist: touchDistance(ev.touches), startScale: readerScale };
        suppressCueClick = true;
        closeCuePop();
      }
    }, { passive: true });
    body.addEventListener("touchmove", function (ev) {
      if (pinch && pinch.mode === "touch" && ev.touches.length === 2) {
        ev.preventDefault();
        applyReaderScale(core().scaleFromPinch(pinch.startScale, pinch.startDist, touchDistance(ev.touches)), false);
      }
    }, { passive: false });
    body.addEventListener("touchend", function (ev) {
      if (pinch && pinch.mode === "touch" && ev.touches.length < 2) {
        pinch = null;
        applyReaderScale(readerScale, true);
      }
    });
    $("st-reader-play").addEventListener("click", function () { toggleReaderPlay(); });
    $("st-reader-prev").addEventListener("click", function () { stepReader(-1); });
    $("st-reader-next").addEventListener("click", function () { stepReader(1); });
    dock.addEventListener("click", function (ev) {
      var sp = ev.target.closest("[data-story-speed]");
      if (sp) setReaderSpeed(Number(sp.getAttribute("data-story-speed")));
    });

    var range = $("st-reader-range");
    range.addEventListener("pointerdown", function () { readerScrubbing = true; });
    range.addEventListener("input", function () {
      var val = parseFloat(range.value) || 0;
      $("st-reader-cur").textContent = wiki().formatTime(val);
      seekReader(val);
    });
    range.addEventListener("change", function () {
      readerScrubbing = false;
      seekReader(parseFloat(range.value) || 0);
    });

    document.addEventListener("keydown", function (ev) {
      if (!readerOpen) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        if (cuePopOpen) closeCuePop();
        else closeReader();
      } else if (ev.key === " " || ev.code === "Space") {
        var tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : "";
        if (tag !== "input" && tag !== "textarea" && tag !== "button" && tag !== "select") {
          ev.preventDefault();
          toggleReaderPlay();
        }
      }
    });

    readerBuilt = true;
    paintReaderChrome();
  }

  function paintReaderChrome() {
    var ov = $("story-reader");
    if (!ov) return;
    ov.setAttribute("data-font-size", readerSize);
    ov.style.setProperty("--st-reader-scale", String(readerScale));
    ov.classList.toggle("cues-hidden", cuesHidden);
    var sizeBtn = $("st-reader-size");
    if (sizeBtn) {
      var labels = { sm: "S", md: "M", lg: "L" };
      var snap = core().snapSizeForScale(readerScale);
      sizeBtn.textContent = snap ? (labels[snap] || "M") : (Math.round(readerScale * 100) / 100) + "×";
      sizeBtn.setAttribute("aria-label", snap ? "Cycle text size" : "Text size " + readerScale + "×, cycle snap sizes");
    }
    document.querySelectorAll("[data-story-speed]").forEach(function (node) {
      var on = Number(node.getAttribute("data-story-speed")) === readerSpeed;
      node.classList.toggle("is-on", on);
      node.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderReader() {
    var entry = findLesson(readerKey);
    var titleEl = $("st-reader-title");
    var metaEl = $("st-reader-meta");
    var body = $("st-reader-body");
    if (!titleEl || !body) return;
    if (!entry) {
      titleEl.textContent = "Loading story…";
      if (metaEl) metaEl.textContent = "";
      body.innerHTML = '<p class="st-reader-empty">Loading this lesson…</p>';
      return;
    }
    var meta = core().readerMeta(entry.story, entry.lesson);
    var fields = core().readerFields(entry.lesson);
    titleEl.textContent = meta.title;
    if (metaEl) metaEl.textContent = meta.meta;
    var html = "";
    if (fields.keyLine) {
      html += '<p class="st-reader-takeaway">' + esc(plainStoryText(fields.keyLine)) + "</p>";
    }
    if (fields.lesson) {
      html += '<p class="st-reader-lesson"><span>Lesson</span>' + esc(plainStoryText(fields.lesson)) + "</p>";
    }
    html += '<div class="st-reader-story">' + storyHtml(fields, entry.lesson) + "</div>";
    html += legendHtml(parsedCues);
    if (fields.phraseToSteal) {
      html += '<figure class="st-reader-phrase"><figcaption>Phrase to steal</figcaption><blockquote>' +
        esc(plainStoryText(fields.phraseToSteal)) + "</blockquote></figure>";
    }
    closeCuePop();
    body.innerHTML = html;
    body.scrollTop = 0;
  }

  function paintReader() {
    if (!readerOpen) return;
    var play = $("st-reader-play");
    var playing = readerPlaying();
    if (play) {
      play.innerHTML = playing ? READER_ICONS.pause : READER_ICONS.play;
      play.setAttribute("aria-pressed", playing ? "true" : "false");
      play.setAttribute("aria-label", playing ? "Pause" : "Play");
    }
    var clock = readerTime();
    var range = $("st-reader-range");
    var dur = clock.duration || 0;
    if (range && !readerScrubbing) {
      range.max = String(Math.max(dur, 1));
      range.value = String(Math.max(0, Math.min(dur || 0, clock.time)));
    }
    var cur = $("st-reader-cur");
    var end = $("st-reader-dur");
    if (cur && !readerScrubbing) cur.textContent = wiki().formatTime(clock.time);
    if (end) end.textContent = wiki().formatTime(dur);
    var order = currentOrder();
    var failed = state && state.failed ? state.failed : {};
    var prev = $("st-reader-prev");
    var next = $("st-reader-next");
    if (prev) prev.disabled = !core().neighborKey(order, readerKey, -1, failed);
    if (next) next.disabled = !core().neighborKey(order, readerKey, 1, failed);
  }

  function setReaderSpeed(nextSpeed) {
    readerSpeed = core().normalizeReaderSpeed(nextSpeed);
    if (audio) audio.playbackRate = readerSpeed;
    paintReaderChrome();
  }

  function seekReader(sec) {
    var target = Math.max(0, Number(sec) || 0);
    if (readerIsCurrent() && audio && audio.getAttribute("src")) {
      try { audio.currentTime = target; } catch (e) {}
      if (state) {
        state = wiki().reduce(state, {
          type: "progress",
          key: readerKey,
          time: target,
          duration: state.duration || (audio.duration || 0),
        });
      }
      paint();
      return;
    }
    pendingSeek = { key: readerKey, time: target };
    if (!readerPlaying()) toggleReaderPlay();
  }

  function toggleReaderPlay() {
    if (!readerKey) return;
    var entry = findLesson(readerKey);
    var duration = entry && entry.lesson ? entry.lesson.durationSec : 0;
    dispatch({ type: "press", key: readerKey, duration: duration });
  }

  function stepReader(dir) {
    var next = core().neighborKey(currentOrder(), readerKey, dir, state && state.failed);
    if (!next) return;
    var wasPlaying = readerPlaying();
    var slug = String(next).split("#")[0];
    ensureStory(slug).then(function () {
      readerKey = next;
      renderReader();
      paintReader();
      paint();
      if (wasPlaying) {
        var entry = findLesson(next);
        dispatch({
          type: "press",
          key: next,
          duration: entry && entry.lesson ? entry.lesson.durationSec : 0,
        });
      }
    });
  }

  function openReader(key, opts) {
    if (!key) return;
    buildReader();
    var options = opts || {};
    if (!readerOpen) {
      try { readerScrollY = window.scrollY || window.pageYOffset || 0; } catch (e) { readerScrollY = 0; }
    }
    readerKey = key;
    readerOpen = true;
    var slug = String(key).split("#")[0];
    ensureStory(slug).then(function () {
      if (!readerOpen || readerKey !== key) return;
      renderReader();
      paintReader();
    });
    var ov = $("story-reader");
    if (ov) ov.hidden = false;
    document.body.classList.add("story-reader-open");
    paintReaderChrome();
    paint();
    if (options.autoplay) toggleReaderPlay();
  }

  function closeReader(silent) {
    if (!readerOpen && !$("story-reader")) return;
    readerOpen = false;
    readerKey = null;
    readerScrubbing = false;
    pendingSeek = null;
    pinch = null;
    pinchPointers = {};
    closeCuePop();
    var ov = $("story-reader");
    if (ov) ov.hidden = true;
    document.body.classList.remove("story-reader-open");
    if (!silent) {
      try { window.scrollTo(0, readerScrollY); } catch (e) {}
      paint();
    }
  }

  root.WikiStoriesView = {
    show: function () {
      bind();
      mountChrome();
      ensureKeywordChrome();
      return show();
    },
    hide: hide,
    stop: stop,
    isVisible: function () { return visible; },
    isReaderOpen: function () { return readerOpen; },
    openReader: openReader,
    closeReader: closeReader,
  };
})(typeof window !== "undefined" ? window : globalThis);
