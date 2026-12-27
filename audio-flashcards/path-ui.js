/**
 * Learning-path UI: home, lesson, daily take, baseline, stories, feedback.
 * Uses PathCore, StateSync, TakeFeedback, TakeRecorder, ContentSync.
 */
(function (global) {
  "use strict";

  var STATE = null;
  var CONTENT = null;
  var takeSession = null;
  var takeTimer = 0;
  var takeStarted = 0;
  var takeGen = 0;
  var lastTake = null;
  var pushChain = Promise.resolve();
  var pushQueued = false;
  var selectedMode = "";
  var mockReady = false;

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function nowIso() { return new Date().toISOString(); }

  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function storage() {
    try { return global.localStorage; } catch (err) { return null; }
  }

  function mockOn() {
    return !!(global.SpeakingMock && global.SpeakingMock.enabled && global.SpeakingMock.enabled());
  }

  function isolateMock() {
    if (mockReady) return;
    mockReady = true;
    var on = mockOn();
    if (global.StateSync && global.StateSync.setMockMode) global.StateSync.setMockMode(on);
    if (global.TakeRecorder && global.TakeRecorder.setMockMode) global.TakeRecorder.setMockMode(on);
  }

  function loadState() {
    isolateMock();
    var local = global.StateSync.loadLocal(storage());
    STATE = STATE ? global.StateSync.mergeState(STATE, local) : local;
    return STATE;
  }

  function saveState(next) {
    isolateMock();
    STATE = global.StateSync.sanitizeState(global.StateSync.touch(next || loadState(), nowIso()));
    global.StateSync.saveLocal(storage(), STATE);
    global.StateSync.markDirty(storage(), true);
    schedulePush();
    return STATE;
  }

  function schedulePush() {
    if (pushQueued) return;
    pushQueued = true;
    pushChain = pushChain.then(function () {
      pushQueued = false;
      return pushState();
    }).catch(function () {
      pushQueued = false;
    });
  }

  function canSync() {
    return !!(global.PrivateData && global.PrivateData.hasToken() && global.PrivateData.updateJson);
  }

  function pushState() {
    if (!canSync()) return Promise.resolve(null);
    isolateMock();
    return global.PrivateData.updateJson("data/user-state.json", function (remote) {
      return global.StateSync.sanitizeState(global.StateSync.mergeState(loadState(), remote));
    }, "Update speaking user state").then(function (merged) {
      var latest = loadState();
      STATE = global.StateSync.sanitizeState(global.StateSync.mergeState(latest, merged));
      global.StateSync.saveLocal(storage(), STATE);
      if (global.StateSync.localAhead(STATE, merged)) {
        global.StateSync.markDirty(storage(), true);
        return pushState();
      }
      global.StateSync.markDirty(storage(), false);
      return STATE;
    }).catch(function () {
      global.StateSync.markDirty(storage(), true);
      return null;
    });
  }

  function pullState() {
    isolateMock();
    loadState();
    if (!global.PrivateData || !global.PrivateData.hasToken()) return Promise.resolve(STATE);
    return global.PrivateData.tryJson("data/user-state.json").then(function (remote) {
      STATE = remote ? global.StateSync.mergeState(loadState(), remote) : loadState();
      STATE = global.StateSync.sanitizeState(STATE);
      global.StateSync.saveLocal(storage(), STATE);
      var needPush = global.StateSync.isDirty(storage()) || !remote || global.StateSync.localAhead(STATE, remote);
      if (needPush) return pushState().then(function () { return STATE; });
      return STATE;
    }).catch(function () { return STATE; });
  }

  function loadContent() {
    if (CONTENT) return Promise.resolve(CONTENT);
    return global.ContentSync.loadAll().then(function (pack) {
      CONTENT = pack;
      return pack;
    });
  }

  function chosenHabits() {
    var state = loadState();
    var ids = (state.habits && state.habits.ids) || [];
    var custom = (state.habits && state.habits.custom) || [];
    var catalog = (CONTENT && CONTENT.habits) || [];
    var out = [];
    ids.forEach(function (id) {
      var found = catalog.find(function (h) { return h.id === id; });
      if (found) out.push(found);
    });
    custom.forEach(function (row) {
      if (row && row.label) out.push(row);
    });
    return out;
  }

  function formatTimer(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  function takeList() {
    var takes = loadState().takes || {};
    return Object.keys(takes).map(function (id) { return takes[id]; }).filter(Boolean)
      .sort(function (a, b) { return String(b.createdAt || "").localeCompare(String(a.createdAt || "")); });
  }

  function scriptTitle(id) {
    var scripts = CONTENT && CONTENT.scripts && CONTENT.scripts.scripts ? CONTENT.scripts.scripts : [];
    var found = scripts.find(function (s) { return s.id === id; });
    return found && found.title ? found.title : id;
  }

  function lessonDone(id) {
    var row = loadState().path && loadState().path.lessons && loadState().path.lessons[id];
    return !!(row && row.done);
  }

  function storyLabel(row) {
    if (row && row.label && row.label !== row.promptId) return row.label;
    var lesson = global.PathCore.findLesson(CONTENT.path, "story-bank") || {};
    var prompts = lesson.prompts || [];
    var found = prompts.find(function (p) { return p.id === (row && row.promptId); });
    return (found && found.label) || (row && row.label) || "Story";
  }

  function baselineTakes() {
    return takeList().filter(function (t) { return t.kind === "baseline"; });
  }

  function formatDay(iso) {
    var raw = String(iso || "").slice(0, 10);
    var parts = raw.split("-");
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    if (parts.length !== 3) return raw;
    var month = months[Number(parts[1]) - 1];
    var day = Number(parts[2]);
    if (!month || !day) return raw;
    return day + " " + month;
  }

  function baselinePrompt() {
    var saved = loadState().baseline && loadState().baseline.prompt;
    if (saved) return saved;
    return (CONTENT.path && CONTENT.path.baselinePrompt) || "In two minutes, talk about a skill you are working on.";
  }

  function analysisFor(take) {
    return global.TakeFeedback.analyzeTake({
      transcript: take.transcript || "",
      durationSec: take.durationSec,
      segments: take.segments || [],
      silencePauses: take.silencePauses || null,
      habits: chosenHabits(),
      focus: take.focus || "",
    });
  }

  function go(hash) {
    if (location.hash === hash && global.SpeakingApp && global.SpeakingApp.route) {
      global.SpeakingApp.route();
      return;
    }
    location.hash = hash;
  }

  function redoHash(take) {
    var kind = (take && take.kind) || "daily";
    var q = ["kind=" + encodeURIComponent(kind)];
    if (take && take.lessonId) q.push("lesson=" + encodeURIComponent(take.lessonId));
    if (take && take.mode) q.push("mode=" + encodeURIComponent(take.mode));
    if (take && take.title) q.push("title=" + encodeURIComponent(take.title));
    if (take && take.framework) q.push("framework=" + encodeURIComponent(take.framework));
    if (take && take.storyId) q.push("story=" + encodeURIComponent(take.storyId));
    return "#speak/take?" + q.join("&");
  }

  function renderHome(ctx) {
    var content = CONTENT;
    var state = loadState();
    var path = content.path;
    var next = global.PathCore.nextLesson(path, state.path);
    var due = global.PathCore.baselineDue(takeList(), todayIso(), path.baselineEveryDays || 21);
    var habits = chosenHabits();
    var hasBaseline = baselineTakes().length > 0;
    var currentStageId = next && next.stageId;
    var stages = (path.stages || []).map(function (stage) {
      var lessons = stage.lessons || [];
      var doneCount = lessons.filter(function (lesson) { return lessonDone(lesson.id); }).length;
      var open = stage.id === currentStageId;
      var lessonHtml = lessons.map(function (lesson) {
        return '<li><a class="path-lesson-link" href="#speak/lesson/' + encodeURIComponent(lesson.id) + '">' +
          "<span>" + esc(lesson.title) + "</span>" +
          (lessonDone(lesson.id) ? '<span class="path-done">Done</span>' : "") +
          "</a></li>";
      }).join("");
      return '<details class="path-stage-row"' + (open ? " open" : "") + ">" +
        "<summary><span>" + esc(stage.order) + ". " + esc(stage.title) + "</span>" +
        '<span class="path-progress">' + doneCount + "/" + lessons.length + "</span></summary>" +
        (open ? '<ol class="path-lesson-list">' + lessonHtml + "</ol>" : '<ol class="path-lesson-list">' + lessonHtml + "</ol>") +
        "</details>";
    }).join("");

    var habitLine = habits.length
      ? habits.map(function (h) { return esc(h.label); }).join(" · ")
      : "Pick 2–5 habits after the baseline take.";

    var tiers = ((path.levels && path.levels.tiers) || []).map(function (tier) {
      return '<span class="path-tier-chip">' + esc(tier.label) + "</span>";
    }).join("");

    return (
      '<section class="ui-card home-card dx-card" id="voice-of-day"><h2 class="mini-head">Today\'s daily take</h2><p class="chart-note">Loading…</p></section>' +
      (next ? '<section class="ui-card home-card dx-card path-next"><p class="mini-head">Next lesson</p><h2>' +
        esc(next.title) + '</h2><a class="mini-btn mini-btn--primary" href="#speak/lesson/' +
        encodeURIComponent(next.id) + '">Continue</a></section>' : "") +
      '<section class="path-levels-strip" aria-label="Speaking levels">' +
        '<p class="mini-head">Rookie → pretty good → natural</p>' +
        '<div class="path-tier-row">' + tiers + "</div>" +
      "</section>" +
      '<section class="ui-card home-card dx-card path-map">' +
        '<p class="mini-head">Path</p>' + stages +
      "</section>" +
      '<section class="ui-card home-card dx-card path-compact">' +
        '<p class="mini-head">Habits</p><p>' + habitLine + "</p>" +
        '<a class="mini-btn mini-btn--ghost" href="#speak/habits">Edit habits</a>' +
      "</section>" +
      '<section class="ui-card home-card dx-card path-compact">' +
        '<p class="mini-head">Baseline</p>' +
        "<p>" + (hasBaseline
          ? (due ? "Time to repeat the same two-minute prompt and compare." : "Next comparison is due every few weeks.")
          : "Record a two-minute answer, then pick habits.") + "</p>" +
        '<a class="mini-btn ' + (due || !hasBaseline ? "mini-btn--primary" : "mini-btn--ghost") +
          '" href="#speak/baseline">' + (hasBaseline ? (due ? "Repeat baseline" : "Open baseline") : "Record baseline") + "</a>" +
      "</section>" +
      (ctx && ctx.compassHtml ? ctx.compassHtml : "") +
      (ctx && ctx.recordingsHtml ? ctx.recordingsHtml : "")
    );
  }

  function renderLesson(id) {
    var lesson = global.PathCore.findLesson(CONTENT.path, id);
    if (!lesson) return '<div class="state-panel error ui-card dx-card">Lesson not found.</div>';
    var drills = (lesson.drills || []).map(function (d) {
      return '<li class="path-drill"><strong>' + esc(d.title) + "</strong><p>" + esc(d.cue) + "</p></li>";
    }).join("");
    var scripts = (lesson.scriptIds || []).map(function (sid) {
      return '<a class="mini-btn mini-btn--ghost" href="#scripts/' + encodeURIComponent(sid) + '">' + esc(scriptTitle(sid)) + "</a>";
    }).join("");
    var rungs = (lesson.rungs || []).map(function (rung) {
      var done = loadState().path.rungs && loadState().path.rungs[rung.id] && loadState().path.rungs[rung.id].done;
      return '<li class="path-rung"><div><strong>' + esc(rung.label) + "</strong><p>" + esc(rung.detail) + "</p></div>" +
        (rung.scriptId ? '<a class="mini-btn mini-btn--ghost" href="#scripts/' + encodeURIComponent(rung.scriptId) + '">' + esc(scriptTitle(rung.scriptId)) + "</a>" : "") +
        '<button type="button" class="mini-btn" data-rung-done="' + esc(rung.id) + '">' + (done ? "Done ✓" : "Mark done") + "</button></li>";
    }).join("");
    var fade = "";
    if (lesson.fade) {
      fade = '<div class="path-fade" data-fade-step="0">' +
        '<p class="mini-head">Fading practice</p>' +
        '<p class="path-fade-model">' + esc(lesson.fade.model) + "</p>" +
        '<p class="path-fade-skel" hidden>' + esc((lesson.fade.skeleton || []).join(" → ")) + "</p>" +
        '<p class="path-fade-free" hidden>Speak freely. Keep the same structure in your head.</p>' +
        '<button type="button" class="mini-btn" data-fade-next>Next fade step</button></div>';
    }
    var modes = "";
    if ((lesson.modes || []).length) {
      selectedMode = selectedMode || lesson.modes[0];
      modes = '<div class="story-prompts" data-mode-pick="' + esc(lesson.id) + '">' + lesson.modes.map(function (mode) {
        return '<button type="button" class="ui-chip' + (selectedMode === mode ? " on" : "") +
          '" data-mode-select="' + esc(mode) + '">' + esc(mode) + "</button>";
      }).join("") + "</div>";
    }
    var practiceHref = "#speak/take?kind=lesson&lesson=" + encodeURIComponent(lesson.id);
    if (selectedMode && (lesson.modes || []).indexOf(selectedMode) !== -1) {
      practiceHref += "&mode=" + encodeURIComponent(selectedMode);
    }
    var practiceBtn = "";
    if (lesson.practiceKind === "baseline") practiceBtn = '<a class="mini-btn mini-btn--primary" href="#speak/baseline">Record 2-minute baseline</a>';
    else if (lesson.practiceKind === "story-bank") practiceBtn = '<a class="mini-btn mini-btn--primary" href="#speak/stories">Open story bank</a>';
    else if (lesson.practiceKind === "body-review") {
      practiceBtn = '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=body&lesson=' + encodeURIComponent(lesson.id) + '">Record a video take</a>' +
        '<a class="mini-btn mini-btn--ghost" href="#speak">Recordings and film study</a>';
    } else practiceBtn = '<a class="mini-btn mini-btn--primary" id="practice-take" href="' + practiceHref + '">Practice take</a>';

    var done = lessonDone(lesson.id);
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<article class="ui-card home-card dx-card lesson-card">' +
        '<p class="mini-head">' + esc(lesson.stageTitle || "") + "</p>" +
        "<h1>" + esc(lesson.title) + "</h1>" +
        "<p>" + esc(lesson.what) + "</p>" +
        '<p class="path-practice"><strong>Practice.</strong> ' + esc(lesson.practice) + "</p>" +
        (lesson.question ? '<p class="latest-title">' + esc(lesson.question) + "</p>" : "") +
        (lesson.framework && !(lesson.modes || []).length ? '<p class="path-framework">' + esc(lesson.framework) + "</p>" : "") +
        modes +
        fade +
        (drills ? '<ul class="path-drills">' + drills + "</ul>" : "") +
        (rungs ? '<ul class="path-rungs">' + rungs + "</ul>" : "") +
        '<div class="speak-launch">' + practiceBtn + scripts + "</div>" +
        '<button type="button" class="mini-btn" data-lesson-done="' + esc(lesson.id) + '">' +
          (done ? "Done ✓" : "Mark lesson done") + "</button>" +
      "</article>"
    );
  }

  function renderHabits() {
    var catalog = CONTENT.habits || [];
    var state = loadState();
    var selected = {};
    ((state.habits && state.habits.ids) || []).forEach(function (id) { selected[id] = true; });
    var items = catalog.map(function (habit) {
      return '<label class="habit-row"><input type="checkbox" data-habit-id="' + esc(habit.id) + '"' +
        (selected[habit.id] ? " checked" : "") + "> <span><strong>" + esc(habit.label) +
        "</strong><em>" + esc(habit.fix) + "</em></span></label>";
    }).join("");
    var custom = ((state.habits && state.habits.custom) || []).map(function (row, i) {
      return "<li>" + esc(row.label) + ' <button type="button" class="mini-btn mini-btn--ghost" data-habit-del="' + i + '">Remove</button></li>';
    }).join("");
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card">' +
        "<h1>Your 2–5 habits</h1>" +
        "<p>General advice gives general results. Keep a short personal list.</p>" +
        '<div class="habit-list">' + items + "</div>" +
        '<form id="habit-custom" class="habit-custom"><input name="label" maxlength="80" placeholder="Add your own habit" required>' +
        '<button type="submit" class="mini-btn">Add</button></form>' +
        (custom ? "<ul>" + custom + "</ul>" : "") +
        '<p class="chart-note" id="habit-count"></p>' +
      "</section>"
    );
  }

  function renderStories() {
    var lesson = global.PathCore.findLesson(CONTENT.path, "story-bank") || {};
    var prompts = lesson.prompts || [];
    var stories = loadState().stories || {};
    var promptHtml = prompts.map(function (p) {
      return '<button type="button" class="ui-chip" data-story-prompt="' + esc(p.id) + '" data-story-label="' + esc(p.label) + '">' + esc(p.label) + "</button>";
    }).join("");
    var list = Object.keys(stories).map(function (id) {
      var row = stories[id];
      return '<li class="story-item"><strong>' + esc(storyLabel(row)) + "</strong><p>" +
        esc(row.seed || "") + "</p>" +
        '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=story&story=' + encodeURIComponent(id) + '">Practise telling</a> ' +
        '<button type="button" class="mini-btn mini-btn--ghost" data-story-del="' + esc(id) + '">Delete</button></li>';
    }).join("");
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card">' +
        "<h1>Story bank</h1>" +
        "<p>The bank starts empty. Capture a seed after a notable day.</p>" +
        '<div class="story-prompts">' + promptHtml + "</div>" +
        '<form id="story-form" class="story-form">' +
          '<input type="hidden" name="promptId" id="story-prompt-id">' +
          '<input type="hidden" name="promptLabel" id="story-prompt-label">' +
          '<label>Seed<textarea name="seed" rows="3" placeholder="One moment, one feeling, one lesson." required></textarea></label>' +
          '<button type="submit" class="mini-btn mini-btn--primary">Save seed</button>' +
        "</form>" +
        (list ? '<ul class="story-list">' + list + "</ul>" : '<p class="chart-note">No stories yet.</p>') +
      "</section>"
    );
  }

  function dailyFromReps(reps) {
    var sorted = global.PathCore.sortRepsNewest(reps);
    var daily = global.PathCore.dailyPrompt(sorted[0] || null);
    if (sorted[0] && global.CompassBridge && global.CompassBridge.normalizeRepQuestions) {
      var q = global.CompassBridge.normalizeRepQuestions(sorted[0]);
      daily.reflectionQuestion = q.reflectionQuestion;
      daily.compassQuestion = q.compassQuestion;
    }
    daily.framework = global.PathCore.resolveDailyFramework(daily, CONTENT && CONTENT.path, loadState().path);
    return daily;
  }

  function questionText(q) {
    if (!q) return "";
    if (typeof q === "string") return q;
    return q.text || "";
  }

  function renderDailyCard(daily, disconnected) {
    if (disconnected) {
      return '<h2 class="mini-head">Today\'s daily take</h2><p class="chart-note">Private. Add your sync token to load daily voice reps. You can still record a local take.</p>' +
        '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=daily">Record a take</a>';
    }
    if (!daily || !daily.prompt) {
      return '<h2 class="mini-head">Today\'s daily take</h2><p class="chart-note">No rep yet</p>';
    }
    var compass = daily.compassQuestion;
    var compassHtml = "";
    if (compass && compass.text) {
      var href = global.CompassBridge && global.CompassBridge.buildDeepLinkHref
        ? global.CompassBridge.buildDeepLinkHref(compass)
        : "?source=compass&prompt=" + encodeURIComponent(compass.text);
      compassHtml = '<div class="rep-prompt rep-prompt--compass"><p class="rep-prompt-label">Compass</p><p>' +
        esc(compass.text) + '</p><a class="rep-prompt-action" href="' + esc(href) + '">Practice prompt →</a></div>';
    }
    return '<div class="rep-head-row"><h2 class="mini-head">Today\'s daily take</h2></div>' +
      '<p class="path-framework">' + esc(daily.framework) + "</p>" +
      '<p class="latest-title">' + esc(daily.prompt) + "</p>" +
      (daily.focus ? '<p class="rep-meta">Focus: ' + esc(daily.focus) + "</p>" : "") +
      compassHtml +
      (daily.audio ? '<audio controls preload="metadata" data-private-src="' + esc(daily.audio) + '"></audio>' : "") +
      '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=daily">Start unscripted take</a>';
  }

  function renderTake(opts) {
    var kind = (opts && opts.kind) || "daily";
    var framework = (opts && opts.framework) || "";
    var prompt = (opts && opts.prompt) || "";
    var speech = global.TakeRecorder && global.TakeRecorder.speechSupported();
    var video = kind === "body";
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card take-card" id="take-card">' +
        (opts && opts.title ? "<h1>" + esc(opts.title) + "</h1>" : "") +
        '<p class="path-framework" id="take-framework">' + esc(framework) + "</p>" +
        (prompt ? '<p class="latest-title" id="take-prompt">' + esc(prompt) + "</p>" : "") +
        (kind === "baseline" ? '<p class="chart-note">Speak for about two minutes.</p>' : "") +
        (video ? '<video id="take-preview" class="take-preview" autoplay muted playsinline></video>' : "") +
        '<p class="pp-clock" id="take-clock">0:00</p>' +
        '<p class="chart-note" id="take-status"></p>' +
        '<div class="speak-launch">' +
          '<button type="button" class="mini-btn mini-btn--primary" id="take-toggle">Start take</button>' +
        "</div>" +
        (!speech ? '<p class="chart-note">This browser cannot transcribe. Playback and self-rating still work. No scores will be invented.</p>' : "") +
      "</section>"
    );
  }

  function habitRow(h, take) {
    if (h.count != null) return "<li>" + esc(h.label) + ": " + esc(String(h.count)) + "</li>";
    var checks = take.habitChecks || {};
    var val = checks[h.id];
    return '<li class="fb-habit-check"><span>' + esc(h.label) + "</span>" +
      '<button type="button" class="mini-btn' + (val === true ? " on" : "") + '" data-habit-check="' + esc(h.id) + '" data-habit-yes="1">Yes</button>' +
      '<button type="button" class="mini-btn' + (val === false ? " on" : "") + '" data-habit-check="' + esc(h.id) + '" data-habit-yes="0">No</button></li>';
  }

  function renderFeedback(take) {
    var analysis = analysisFor(take);
    var metrics = analysis.metrics || {};
    var metricBits = [];
    if (metrics.fillers) metricBits.push("Fillers " + metrics.fillers.count);
    if (metrics.wpm != null) metricBits.push("Pace " + metrics.wpm + " wpm");
    if (metrics.pauseCount != null) metricBits.push("Pauses " + metrics.pauseCount);
    var habitRows = (analysis.habits || []).map(function (h) { return habitRow(h, take); }).join("");
    var transcript = analysis.annotatedHtml
      ? '<div class="fb-transcript">' + analysis.annotatedHtml + "</div>"
      : '<p class="chart-note">No transcript on this take. Play it back and rate it yourself.</p>';
    var isVideo = take.kind === "body" || (take.mimeType && String(take.mimeType).indexOf("video/") === 0);
    var playback = isVideo
      ? '<video id="take-playback" class="take-playback" controls playsinline muted></video>' +
        '<button type="button" class="mini-btn" id="video-sound">Watch with sound</button>' +
        '<p class="chart-note">Watch muted first for face, hands, and eye line. Then turn sound on for fillers and endings.</p>' +
        '<a class="mini-btn mini-btn--ghost" href="#speak">Recordings and film study</a>'
      : '<audio id="take-playback" controls></audio>';
    var reflection = take.kind === "daily" && take.reflectionQuestion
      ? '<div class="rep-prompt rep-prompt--reflection"><p class="rep-prompt-label">Reflection</p><p>' +
        esc(questionText(take.reflectionQuestion)) + "</p></div>"
      : "";
    var afterBaseline = take.kind === "baseline" && chosenHabits().length < 2
      ? '<a class="mini-btn mini-btn--primary" href="#speak/habits">Pick 2–5 habits</a>'
      : "";
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card feedback-card">' +
        '<p class="mini-head">After the take</p>' +
        "<h1>One change</h1>" +
        playback +
        transcript +
        '<p class="fb-praise"><strong>Praise.</strong> ' + esc(analysis.praise || "You completed the take.") + "</p>" +
        '<p class="fb-fix"><strong>Fix.</strong> ' + esc(analysis.fix || "Keep the next take to one change.") + "</p>" +
        '<div class="speak-launch">' +
          '<button type="button" class="mini-btn mini-btn--primary" data-redo-take>Redo</button>' +
          afterBaseline +
        "</div>" +
        '<label class="fb-feel">How did that feel?<textarea id="take-feel" rows="2" placeholder="Optional">' + esc(take.feel || "") + "</textarea></label>" +
        '<p class="fb-rate-label" id="take-rate-label">Self rating, 1 to 5</p>' +
        '<div class="fb-rate" role="group" aria-labelledby="take-rate-label">' +
          [1, 2, 3, 4, 5].map(function (n) {
            return '<button type="button" class="star mini-btn' + (take.selfRating === n ? " on" : "") +
              '" data-take-rate="' + n + '" aria-label="Rate ' + n + '">' + n + "</button>";
          }).join("") +
        "</div>" +
        (metricBits.length ? '<p class="chart-note">' + esc(metricBits.join(" · ")) + "</p>" : '<p class="chart-note">No computed metrics on this take.</p>') +
        (habitRows ? '<ul class="fb-habits">' + habitRows + "</ul>" : "") +
        reflection +
      "</section>"
    );
  }

  function renderBaseline() {
    var prompt = baselinePrompt();
    var takes = baselineTakes();
    var hasBaseline = takes.length > 0;
    var compare = takes.slice(0, 3).map(function (t) {
      var m = analysisFor(t).metrics || {};
      var bits = [];
      if (m.fillers) bits.push("fillers " + m.fillers.count);
      if (m.wpm != null) bits.push(m.wpm + " wpm");
      if (t.selfRating) bits.push("rating " + t.selfRating);
      return '<li class="baseline-compare"><strong>' + esc(formatDay(t.date || t.createdAt)) + "</strong> " +
        esc(bits.join(" · ") || "playback") +
        '<audio controls data-take-audio="' + esc(t.id) + '"></audio></li>';
    }).join("");
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card">' +
        "<h1>Baseline</h1>" +
        "<p>" + esc(prompt) + "</p>" +
        '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=baseline">' +
          (hasBaseline ? "Repeat 2-minute answer" : "Record 2-minute answer") + "</a>" +
        (hasBaseline && chosenHabits().length < 2
          ? '<a class="mini-btn" href="#speak/habits">Pick 2–5 habits</a>'
          : "") +
        (compare ? '<h2 class="mini-head">Compare takes</h2><ul class="baseline-list">' + compare + "</ul>" : '<p class="chart-note">No baseline takes yet.</p>') +
      "</section>"
    );
  }

  async function hydrateDaily(root) {
    var box = root.querySelector("#voice-of-day");
    if (!box) return;
    try {
      var reps = await global.PrivateData.json("data/reps.json");
      var daily = dailyFromReps(reps);
      box.innerHTML = renderDailyCard(daily, false);
      if (global.PrivateData.hydrateAudio) global.PrivateData.hydrateAudio(box);
      box.setAttribute("data-daily-framework", daily.framework);
      box.setAttribute("data-daily-prompt", daily.prompt);
      box.setAttribute("data-daily-focus", daily.focus || "");
    } catch (err) {
      box.innerHTML = renderDailyCard(null, true);
    }
  }

  async function hydrateBaselineAudio(root) {
    var nodes = root.querySelectorAll("[data-take-audio]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var blob = await global.TakeRecorder.loadAudio(el.getAttribute("data-take-audio"));
      if (blob) el.src = URL.createObjectURL(blob);
      else el.hidden = true;
    }
  }

  function abortTake() {
    takeGen += 1;
    if (takeTimer) {
      clearInterval(takeTimer);
      takeTimer = 0;
    }
    if (takeSession && takeSession.abort) takeSession.abort();
    takeSession = null;
  }

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function bindTake(root, opts) {
    var btn = root.querySelector("#take-toggle");
    var clock = root.querySelector("#take-clock");
    var status = root.querySelector("#take-status");
    var promptEl = root.querySelector("#take-prompt");
    var preview = root.querySelector("#take-preview");
    if (!btn) return;
    btn.addEventListener("click", async function () {
      if (!takeSession) {
        var gen = takeGen;
        if (opts.countdown) {
          btn.disabled = true;
          for (var n = 3; n >= 1; n--) {
            if (clock) clock.textContent = String(n);
            await wait(1000);
            if (gen !== takeGen) return;
          }
          if (clock) clock.textContent = "0:00";
          btn.disabled = false;
          if (gen !== takeGen) return;
        }
        if (global.WikiStoriesView && global.WikiStoriesView.stop) global.WikiStoriesView.stop();
        takeSession = global.TakeRecorder.createSession();
        try {
          var started = await takeSession.start({ video: opts.kind === "body" });
          takeStarted = Date.now();
          btn.textContent = "Stop take";
          if (promptEl) promptEl.hidden = true;
          if (preview && started.stream) preview.srcObject = started.stream;
          takeTimer = setInterval(function () {
            if (clock) clock.textContent = formatTimer((Date.now() - takeStarted) / 1000);
          }, 200);
          if (status) status.textContent = started.speech ? "" : "Recording. Transcription is not available here.";
        } catch (err) {
          takeSession = null;
          if (status) status.textContent = err && err.message ? err.message : "Could not start recording.";
        }
        return;
      }
      clearInterval(takeTimer);
      var result = await takeSession.stop();
      takeSession = null;
      btn.textContent = "Start take";
      if (preview) preview.srcObject = null;
      var pauses = result.blob ? await global.TakeRecorder.decodePauses(result.blob) : null;
      var segments = Array.isArray(result.segments) ? result.segments : [];
      var analysis = global.TakeFeedback.analyzeTake({
        transcript: result.transcript,
        durationSec: result.durationSec,
        segments: segments,
        silencePauses: pauses,
        habits: chosenHabits(),
        focus: opts.focus || "",
      });
      var id = "take-" + Date.now();
      var take = {
        id: id,
        kind: opts.kind || "daily",
        date: todayIso(),
        createdAt: nowIso(),
        durationSec: result.durationSec,
        transcript: result.transcript || "",
        framework: opts.framework || "",
        prompt: opts.prompt || "",
        lessonId: opts.lessonId || "",
        mode: opts.mode || "",
        title: opts.title || "",
        storyId: opts.storyId || "",
        focus: opts.focus || "",
        reflectionQuestion: opts.reflectionQuestion || null,
        mimeType: result.mimeType || "",
        segments: segments,
        silencePauses: pauses,
        analysis: global.StateSync.sanitizeTake({ analysis: analysis }).analysis,
        feel: "",
        selfRating: 0,
        habitChecks: {},
        updatedAt: nowIso(),
      };
      if (result.blob) {
        try { await global.TakeRecorder.saveAudio(id, result.blob); } catch (err) { /* local only */ }
      }
      var state = loadState();
      state.takes = global.StateSync.putItem(state.takes, id, take, nowIso());
      if (opts.kind === "baseline") {
        var chosen = (state.baseline && state.baseline.prompt) || opts.prompt || baselinePrompt();
        state.baseline = { prompt: chosen, updatedAt: nowIso() };
      }
      saveState(state);
      lastTake = take;
      location.hash = "#speak/feedback/" + encodeURIComponent(id);
    });
  }

  async function showFeedback(root, id) {
    var take = (loadState().takes || {})[id] || lastTake;
    if (!take) {
      root.innerHTML = '<div class="state-panel error ui-card dx-card">Take not found.</div>';
      return;
    }
    lastTake = take;
    root.innerHTML = renderFeedback(take);
    var player = root.querySelector("#take-playback");
    if (player && global.TakeRecorder) {
      var blob = await global.TakeRecorder.loadAudio(take.id);
      if (blob) player.src = URL.createObjectURL(blob);
      else player.hidden = true;
    }
    var soundBtn = root.querySelector("#video-sound");
    if (soundBtn && player) {
      soundBtn.addEventListener("click", function () {
        player.muted = false;
        player.play().catch(function () {});
        soundBtn.textContent = "Sound on";
      });
    }
  }

  function currentTake(root) {
    var hash = (location.hash || "").replace(/^#/, "");
    var m = /speak\/feedback\/([^?]+)/.exec(hash);
    if (!m) return lastTake;
    var id = decodeURIComponent(m[1]);
    return (loadState().takes || {})[id] || lastTake;
  }

  function persistTake(take) {
    if (!take || !take.id) return;
    take.updatedAt = nowIso();
    var st = loadState();
    st.takes = global.StateSync.putItem(st.takes, take.id, take, nowIso());
    saveState(st);
    lastTake = take;
  }

  function bindCommon(root) {
    root.addEventListener("click", function (ev) {
      var scriptLink = ev.target.closest('a[href^="#scripts/"]');
      if (scriptLink) {
        try { sessionStorage.setItem("speaking-script-return", location.hash || "#speak"); } catch (err) {}
      }
      var lessonDoneBtn = ev.target.closest("[data-lesson-done]");
      if (lessonDoneBtn) {
        var id = lessonDoneBtn.getAttribute("data-lesson-done");
        var state = loadState();
        state.path.lessons = global.StateSync.putItem(state.path.lessons, id, { done: true }, nowIso());
        saveState(state);
        lessonDoneBtn.textContent = "Done ✓";
        return;
      }
      var rung = ev.target.closest("[data-rung-done]");
      if (rung) {
        var rid = rung.getAttribute("data-rung-done");
        var st = loadState();
        st.path.rungs = global.StateSync.putItem(st.path.rungs, rid, { done: true }, nowIso());
        saveState(st);
        rung.textContent = "Done ✓";
        return;
      }
      var fadeBtn = ev.target.closest("[data-fade-next]");
      if (fadeBtn) {
        var box = fadeBtn.closest("[data-fade-step]");
        var step = Number(box.getAttribute("data-fade-step") || "0") + 1;
        box.setAttribute("data-fade-step", String(step));
        var model = box.querySelector(".path-fade-model");
        var skel = box.querySelector(".path-fade-skel");
        var free = box.querySelector(".path-fade-free");
        if (step === 1) { if (model) model.hidden = true; if (skel) skel.hidden = false; }
        if (step >= 2) { if (skel) skel.hidden = true; if (free) free.hidden = false; fadeBtn.hidden = true; }
        return;
      }
      var modeBtn = ev.target.closest("[data-mode-select]");
      if (modeBtn) {
        selectedMode = modeBtn.getAttribute("data-mode-select");
        var pick = modeBtn.closest("[data-mode-pick]");
        if (pick) {
          pick.querySelectorAll("[data-mode-select]").forEach(function (b) {
            b.classList.toggle("on", b === modeBtn);
          });
        }
        var practice = root.querySelector("#practice-take");
        var lessonId = pick && pick.getAttribute("data-mode-pick");
        if (practice && lessonId) {
          practice.href = "#speak/take?kind=lesson&lesson=" + encodeURIComponent(lessonId) +
            "&mode=" + encodeURIComponent(selectedMode);
        }
        return;
      }
      var habitBox = ev.target.closest("[data-habit-id]");
      if (habitBox) {
        var hid = habitBox.getAttribute("data-habit-id");
        var stateH = loadState();
        var ids = (stateH.habits.ids || []).slice();
        if (habitBox.checked) {
          if (ids.indexOf(hid) === -1) ids.push(hid);
        } else {
          ids = ids.filter(function (x) { return x !== hid; });
        }
        if (ids.length > 5) {
          habitBox.checked = false;
          ids = ids.filter(function (x) { return x !== hid; });
        }
        stateH.habits = { ids: ids, custom: stateH.habits.custom || [], updatedAt: nowIso() };
        saveState(stateH);
        return;
      }
      var promptBtn = ev.target.closest("[data-story-prompt]");
      if (promptBtn) {
        var input = root.querySelector("#story-prompt-id");
        var label = root.querySelector("#story-prompt-label");
        if (input) input.value = promptBtn.getAttribute("data-story-prompt");
        if (label) label.value = promptBtn.getAttribute("data-story-label") || "";
        return;
      }
      var delStory = ev.target.closest("[data-story-del]");
      if (delStory) {
        saveState(global.StateSync.deleteItem(loadState(), "story", delStory.getAttribute("data-story-del"), nowIso()));
        go("#speak/stories");
        return;
      }
      var redo = ev.target.closest("[data-redo-take]");
      if (redo) {
        var takeR = currentTake(root);
        location.hash = redoHash(takeR);
        return;
      }
      var rate = ev.target.closest("[data-take-rate]");
      if (rate) {
        var takeRate = currentTake(root);
        if (!takeRate) return;
        takeRate.selfRating = Number(rate.getAttribute("data-take-rate"));
        persistTake(takeRate);
        rate.parentNode.querySelectorAll("[data-take-rate]").forEach(function (b) {
          b.classList.toggle("on", b === rate);
        });
        return;
      }
      var habitCheck = ev.target.closest("[data-habit-check]");
      if (habitCheck) {
        var takeH = currentTake(root);
        if (!takeH) return;
        takeH.habitChecks = takeH.habitChecks || {};
        takeH.habitChecks[habitCheck.getAttribute("data-habit-check")] = habitCheck.getAttribute("data-habit-yes") === "1";
        persistTake(takeH);
        var row = habitCheck.parentNode;
        row.querySelectorAll("[data-habit-check]").forEach(function (b) {
          b.classList.toggle("on", b === habitCheck);
        });
      }
    });

    root.addEventListener("submit", function (ev) {
      if (ev.target && ev.target.id === "habit-custom") {
        ev.preventDefault();
        var label = (ev.target.label && ev.target.label.value || "").trim();
        if (!label) return;
        var state = loadState();
        var custom = (state.habits.custom || []).slice();
        custom.push({ id: "custom-" + Date.now(), label: label, fix: "Watch this on the next take." });
        state.habits = { ids: state.habits.ids || [], custom: custom, updatedAt: nowIso() };
        saveState(state);
        go("#speak/habits");
      }
      if (ev.target && ev.target.id === "story-form") {
        ev.preventDefault();
        var seed = (ev.target.seed && ev.target.seed.value || "").trim();
        if (!seed) return;
        var promptId = ev.target.promptId ? ev.target.promptId.value : "";
        var promptLabel = ev.target.promptLabel ? ev.target.promptLabel.value : "";
        var id = "story-" + Date.now();
        var stateS = loadState();
        stateS.stories = global.StateSync.putItem(stateS.stories, id, {
          id: id, promptId: promptId, label: promptLabel || promptId || "Story", seed: seed,
        }, nowIso());
        saveState(stateS);
        go("#speak/stories");
      }
    });

    root.addEventListener("input", function (ev) {
      if (ev.target && ev.target.id === "take-feel") {
        var takeF = currentTake(root);
        if (!takeF) return;
        takeF.feel = ev.target.value;
        persistTake(takeF);
      }
    });
  }

  var bound = false;
  function ensureBound(root) {
    if (bound) return;
    bindCommon(root);
    bound = true;
  }

  global.addEventListener("pagehide", abortTake);
  global.addEventListener("beforeunload", abortTake);

  global.PathUI = {
    loadContent: loadContent,
    pullState: pullState,
    loadState: loadState,
    saveState: saveState,
    renderHome: renderHome,
    renderLesson: renderLesson,
    renderHabits: renderHabits,
    renderStories: renderStories,
    renderTake: renderTake,
    renderBaseline: renderBaseline,
    renderDailyCard: renderDailyCard,
    hydrateDaily: hydrateDaily,
    hydrateBaselineAudio: hydrateBaselineAudio,
    bindTake: bindTake,
    showFeedback: showFeedback,
    ensureBound: ensureBound,
    abortTake: abortTake,
    dailyFromReps: dailyFromReps,
    chosenHabits: chosenHabits,
    baselinePrompt: baselinePrompt,
    content: function () { return CONTENT; },
  };
})(window);
