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

  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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
    return String(text || "")
      .split(/\n\s*\n/)
      .map(function (p) { return p.trim(); })
      .filter(Boolean)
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
    var takeaway = lesson.takeaway || lesson.lesson;
    return (
      '<li class="st-lesson" data-story-key="' + esc(key) + '">' +
        '<div class="st-lesson-head">' +
          '<button type="button" class="st-lesson-toggle" data-story-toggle aria-expanded="false">' +
            '<span class="st-lesson-num" aria-hidden="true">' + lesson.n + "</span>" +
            '<span class="st-lesson-main">' +
              '<span class="st-lesson-title">' + esc(lesson.title) + "</span>" +
              (lesson.lesson ? '<span class="st-lesson-sub">' + esc(lesson.lesson) + "</span>" : "") +
            "</span>" +
          "</button>" +
          '<button type="button" class="st-play" data-story-play aria-label="Play lesson ' + lesson.n + ": " + esc(lesson.title) + '">' +
            playIcon() + pauseIcon() +
          "</button>" +
        "</div>" +
        '<div class="st-progress" hidden>' +
          '<div class="st-bar" role="slider" tabindex="-1" aria-label="Seek lesson ' + lesson.n + '"><span class="st-bar-fill"></span></div>' +
          '<span class="st-time">0:00</span>' +
        "</div>" +
        '<div class="st-lesson-body" hidden>' +
          (takeaway ? '<p class="st-takeaway"><strong>' + esc(takeaway) + "</strong></p>" : "") +
          '<div class="st-story-text">' + (paragraphs(lesson.story) || paragraphs(lesson.lesson)) + "</div>" +
          (lesson.phraseToSteal
            ? '<figure class="st-phrase"><figcaption>Phrase to steal</figcaption><blockquote>' + esc(lesson.phraseToSteal) + "</blockquote></figure>"
            : "") +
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

  function paintRow(row) {
    if (!row || !state) return;
    var key = row.getAttribute("data-story-key");
    var open = !!state.open[key];
    var current = state.current === key;
    var status = current ? state.status : "idle";
    var playing = status === "playing";
    var loadingNow = status === "loading" || status === "resuming";
    row.classList.toggle("is-open", open);
    row.classList.toggle("is-current", current);
    row.classList.toggle("is-playing", playing);
    row.classList.toggle("is-loading", loadingNow);
    var toggle = row.querySelector("[data-story-toggle]");
    if (toggle) toggle.setAttribute("aria-expanded", String(open));
    var body = row.querySelector(".st-lesson-body");
    if (body) body.hidden = !open;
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
      el.currentTime = 0;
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
          audio.play().catch(function () { dispatch({ type: "paused", key: state.current }); });
        } else {
          state = wiki().reduce(state, { type: "press", key: state.current });
          startAudio(state.current);
        }
      }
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
    ensureStore();
    renderNote("Loading stories…");
    if (!store || (!store.hasToken() && !mockOn())) {
      renderNote("Stories need the sync token.");
      return Promise.resolve();
    }
    return Promise.all([store.loadIndex(), loadCatalog()]).then(function (pair) {
      indexResult = pair[0];
      if (!visible) return;
      if (!indexResult || indexResult.status === "no-token") {
        renderNote("Stories need the sync token.");
        return;
      }
      if (indexResult.status === "error") {
        renderNote("Could not load stories right now.");
        return;
      }
      if (!indexResult.entries.length) {
        renderNote("No stories yet.");
        return;
      }
      groups = core().joinStories(indexResult.entries, catalog);
      renderFilters();
      renderList();
    });
  }

  function hide() {
    visible = false;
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
    rootEl.addEventListener("click", function (ev) {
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
        if (ev.target.closest("[data-story-toggle]")) {
          dispatch({ type: "toggle", key: key });
          return;
        }
        if (ev.target.closest("[data-story-play]")) {
          if (state && !state.open[key]) dispatch({ type: "toggle", key: key });
          dispatch({ type: "press", key: key, duration: (findLesson(key) || {}).lesson && findLesson(key).lesson.durationSec });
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
  };
})(typeof window !== "undefined" ? window : globalThis);
