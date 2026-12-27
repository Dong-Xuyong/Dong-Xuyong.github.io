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
  var lastTake = null;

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

  function loadState() {
    var local = global.StateSync.loadLocal(storage());
    STATE = STATE ? global.StateSync.mergeState(STATE, local) : local;
    return STATE;
  }

  function saveState(next) {
    STATE = global.StateSync.touch(next || loadState(), nowIso());
    global.StateSync.saveLocal(storage(), STATE);
    schedulePush();
    return STATE;
  }

  var pushTimer = 0;
  function schedulePush() {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      pushTimer = 0;
      pushState();
    }, 800);
  }

  function pushState() {
    if (!global.PrivateData || !global.PrivateData.hasToken() || !global.PrivateData.updateJson) {
      return Promise.resolve(null);
    }
    return global.PrivateData.updateJson("data/user-state.json", function (remote) {
      return global.StateSync.mergeState(loadState(), remote);
    }, "Update speaking user state").then(function (merged) {
      STATE = merged;
      global.StateSync.saveLocal(storage(), STATE);
      return merged;
    }).catch(function () { return null; });
  }

  function pullState() {
    loadState();
    if (!global.PrivateData || !global.PrivateData.hasToken()) return Promise.resolve(STATE);
    return global.PrivateData.tryJson("data/user-state.json").then(function (remote) {
      if (remote) {
        STATE = global.StateSync.mergeState(loadState(), remote);
        global.StateSync.saveLocal(storage(), STATE);
      }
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

  function renderHome(ctx) {
    var content = CONTENT;
    var state = loadState();
    var path = content.path;
    var next = global.PathCore.nextLesson(path, state.path);
    var due = global.PathCore.baselineDue(takeList(), todayIso(), path.baselineEveryDays || 21);
    var habits = chosenHabits();
    var stages = (path.stages || []).map(function (stage) {
      var lessons = (stage.lessons || []).map(function (lesson) {
        var done = state.path && state.path.lessons && state.path.lessons[lesson.id] && state.path.lessons[lesson.id].done;
        return '<li><a class="path-lesson-link" href="#speak/lesson/' + encodeURIComponent(lesson.id) + '">' +
          '<span>' + esc(lesson.title) + "</span>" +
          (done ? '<span class="path-done">Done</span>' : "") +
          "</a></li>";
      }).join("");
      return '<section class="ui-card home-card dx-card path-stage">' +
        '<p class="mini-head">Stage ' + esc(stage.order) + " · " + esc(stage.channel || "") + "</p>" +
        "<h2>" + esc(stage.title) + "</h2>" +
        '<ol class="path-lesson-list">' + lessons + "</ol></section>";
    }).join("");

    var habitLine = habits.length
      ? habits.map(function (h) { return esc(h.label); }).join(" · ")
      : "Pick 2–5 habits after the baseline take.";

    return (
      '<section class="ui-card home-card dx-card path-hero">' +
        '<p class="mini-head">Public speaking path</p>' +
        "<h1>Rookie to natural</h1>" +
        "<p class=\"path-lead\">" + esc(path.levels && path.levels.lead || "") + "</p>" +
        '<div class="path-tiers">' +
          ((path.levels && path.levels.tiers) || []).map(function (tier) {
            return '<div class="path-tier"><strong>' + esc(tier.label) + "</strong><span>" + esc(tier.note) + "</span></div>";
          }).join("") +
        "</div>" +
        (next ? '<a class="mini-btn mini-btn--primary" href="#speak/lesson/' + encodeURIComponent(next.id) + '">Continue · ' + esc(next.title) + "</a>" : "") +
      "</section>" +
      '<section class="ui-card home-card dx-card">' +
        '<p class="mini-head">Your habits</p>' +
        "<p>" + habitLine + "</p>" +
        '<a class="mini-btn mini-btn--ghost" href="#speak/habits">Edit habits</a>' +
      "</section>" +
      (due ? '<section class="ui-card home-card dx-card"><p class="mini-head">Baseline</p><p>Repeat the same two-minute prompt and compare takes.</p><a class="mini-btn mini-btn--primary" href="#speak/baseline">Record baseline</a></section>' : '<section class="ui-card home-card dx-card"><p class="mini-head">Baseline</p><p>Next comparison is due every few weeks.</p><a class="mini-btn mini-btn--ghost" href="#speak/baseline">Open baseline</a></section>') +
      '<section class="ui-card home-card dx-card" id="voice-of-day"><h2 class="mini-head">Voice of the day</h2><p class="chart-note">Loading…</p></section>' +
      (ctx && ctx.compassHtml ? ctx.compassHtml : "") +
      stages +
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
      return '<a class="mini-btn mini-btn--ghost" href="#scripts/' + encodeURIComponent(sid) + '">Open ' + esc(sid) + "</a>";
    }).join("");
    var rungs = (lesson.rungs || []).map(function (rung) {
      var done = loadState().path.rungs && loadState().path.rungs[rung.id] && loadState().path.rungs[rung.id].done;
      return '<li class="path-rung"><div><strong>' + esc(rung.label) + "</strong><p>" + esc(rung.detail) + "</p></div>" +
        (rung.scriptId ? '<a class="mini-btn mini-btn--ghost" href="#scripts/' + encodeURIComponent(rung.scriptId) + '">Open script</a>' : "") +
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
    var practiceBtn = "";
    if (lesson.practiceKind === "baseline") practiceBtn = '<a class="mini-btn mini-btn--primary" href="#speak/baseline">Record 2-minute baseline</a>';
    else if (lesson.practiceKind === "story-bank") practiceBtn = '<a class="mini-btn mini-btn--primary" href="#speak/stories">Open story bank</a>';
    else if (lesson.practiceKind === "body-review") practiceBtn = '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=body">Record a video take</a>';
    else practiceBtn = '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=lesson&lesson=' + encodeURIComponent(lesson.id) + '">Practice take</a>';

    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<article class="ui-card home-card dx-card lesson-card">' +
        '<p class="mini-head">' + esc(lesson.stageTitle || "") + "</p>" +
        "<h1>" + esc(lesson.title) + "</h1>" +
        "<p>" + esc(lesson.what) + "</p>" +
        '<p class="path-practice"><strong>Practice.</strong> ' + esc(lesson.practice) + "</p>" +
        (lesson.framework ? '<p class="path-framework">' + esc(lesson.framework) + "</p>" : "") +
        ((lesson.modes || []).length ? '<div class="story-prompts">' + lesson.modes.map(function (mode) {
          return '<a class="ui-chip" href="#speak/take?kind=lesson&lesson=' + encodeURIComponent(lesson.id) + "&mode=" + encodeURIComponent(mode) + '">' + esc(mode) + "</a>";
        }).join("") + "</div>" : "") +
        fade +
        (drills ? '<ul class="path-drills">' + drills + "</ul>" : "") +
        (rungs ? '<ul class="path-rungs">' + rungs + "</ul>" : "") +
        '<div class="speak-launch">' + practiceBtn + scripts + "</div>" +
        '<button type="button" class="mini-btn" data-lesson-done="' + esc(lesson.id) + '">Mark lesson done</button>' +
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
      return '<li>' + esc(row.label) + ' <button type="button" class="mini-btn mini-btn--ghost" data-habit-del="' + i + '">Remove</button></li>';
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
      return '<button type="button" class="ui-chip" data-story-prompt="' + esc(p.id) + '">' + esc(p.label) + "</button>";
    }).join("");
    var list = Object.keys(stories).map(function (id) {
      var row = stories[id];
      return '<li class="story-item"><strong>' + esc(row.label || row.promptId || "Story") + "</strong><p>" +
        esc(row.seed || "") + '</p><button type="button" class="mini-btn mini-btn--ghost" data-story-del="' + esc(id) + '">Delete</button></li>';
    }).join("");
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card">' +
        "<h1>Story bank</h1>" +
        "<p>The bank starts empty. Capture a seed after a notable day.</p>" +
        '<div class="story-prompts">' + promptHtml + "</div>" +
        '<form id="story-form" class="story-form">' +
          '<input type="hidden" name="promptId" id="story-prompt-id">' +
          '<label>Seed<textarea name="seed" rows="3" placeholder="One moment, one feeling, one lesson." required></textarea></label>' +
          '<button type="submit" class="mini-btn mini-btn--primary">Save seed</button>' +
        "</form>" +
        (list ? '<ul class="story-list">' + list + "</ul>" : '<p class="chart-note">No stories yet.</p>') +
      "</section>"
    );
  }

  function dailyFromReps(reps) {
    var sorted = global.PathCore.sortRepsNewest(reps);
    return global.PathCore.dailyPrompt(sorted[0] || null);
  }

  function renderDailyCard(daily, disconnected) {
    if (disconnected) {
      return '<h2 class="mini-head">Voice of the day</h2><p class="chart-note">Private. Add your sync token to load daily voice reps. You can still record a local take.</p>' +
        '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=daily">Record a take</a>';
    }
    if (!daily || !daily.prompt) {
      return '<h2 class="mini-head">Voice of the day</h2><p class="chart-note">No rep yet</p>';
    }
    return '<div class="rep-head-row"><h2 class="mini-head">Voice of the day</h2></div>' +
      '<p class="path-framework">' + esc(daily.framework) + "</p>" +
      '<p class="latest-title">' + esc(daily.prompt) + "</p>" +
      (daily.focus ? '<p class="rep-meta">Focus: ' + esc(daily.focus) + "</p>" : "") +
      (daily.audio ? '<audio controls preload="metadata" data-private-src="' + esc(daily.audio) + '"></audio>' : "") +
      '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=daily">Start unscripted take</a>';
  }

  function renderTake(opts) {
    var kind = (opts && opts.kind) || "daily";
    var framework = (opts && opts.framework) || "Voice note";
    var prompt = (opts && opts.prompt) || "";
    var showPrompt = kind !== "daily";
    var speech = global.TakeRecorder && global.TakeRecorder.speechSupported();
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card take-card" id="take-card">' +
        '<p class="path-framework" id="take-framework">' + esc(framework) + "</p>" +
        (showPrompt && prompt ? '<p class="latest-title">' + esc(prompt) + "</p>" : "") +
        (kind === "daily" ? '<p class="chart-note">One take, like a voice note. Only the framework stays on screen.</p>' : "") +
        (kind === "baseline" ? '<p class="latest-title">' + esc(prompt) + '</p><p class="chart-note">Speak for about two minutes.</p>' : "") +
        '<p class="pp-clock" id="take-clock">0:00</p>' +
        '<p class="chart-note" id="take-live"></p>' +
        '<div class="speak-launch">' +
          '<button type="button" class="mini-btn mini-btn--primary" id="take-toggle">Start take</button>' +
        "</div>" +
        (!speech ? '<p class="chart-note">This browser cannot transcribe. Playback and self-rating still work. No scores will be invented.</p>' : "") +
      "</section>"
    );
  }

  function renderFeedback(take) {
    var analysis = take.analysis || {};
    var metrics = analysis.metrics || {};
    var metricBits = [];
    if (metrics.fillers) metricBits.push("Fillers " + metrics.fillers.count);
    if (metrics.wpm != null) metricBits.push("Pace " + metrics.wpm + " wpm");
    if (metrics.pauseCount != null) metricBits.push("Pauses " + metrics.pauseCount);
    var habitRows = (analysis.habits || []).map(function (h) {
      var val = h.count == null ? "not measured" : String(h.count);
      return "<li>" + esc(h.label) + ": " + esc(val) + "</li>";
    }).join("");
    var transcript = analysis.annotatedHtml
      ? '<div class="fb-transcript">' + analysis.annotatedHtml + "</div>"
      : '<p class="chart-note">No transcript on this take. Play it back and rate it yourself.</p>';
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card feedback-card">' +
        '<p class="mini-head">After the take</p>' +
        "<h1>One change</h1>" +
        '<p class="fb-praise"><strong>Praise.</strong> ' + esc(analysis.praise || "You completed the take.") + "</p>" +
        '<p class="fb-fix"><strong>Fix.</strong> ' + esc(analysis.fix || "Keep the next take to one change.") + "</p>" +
        '<div class="speak-launch">' +
          '<button type="button" class="mini-btn mini-btn--primary" data-redo-take>Redo</button>' +
        "</div>" +
        '<label class="fb-feel">How did that feel?<textarea id="take-feel" rows="2" placeholder="Optional">' + esc(take.feel || "") + "</textarea></label>" +
        '<div class="fb-rate" role="group" aria-label="Self rating">' +
          [1, 2, 3, 4, 5].map(function (n) {
            return '<button type="button" class="star' + (take.selfRating === n ? " on" : "") + '" data-take-rate="' + n + '">' + n + "</button>";
          }).join("") +
        "</div>" +
        (metricBits.length ? '<p class="chart-note">' + esc(metricBits.join(" · ")) + "</p>" : '<p class="chart-note">No computed metrics on this take.</p>') +
        transcript +
        (habitRows ? '<ul class="fb-habits">' + habitRows + "</ul>" : "") +
        '<audio id="take-playback" controls></audio>' +
      "</section>"
    );
  }

  function renderBaseline() {
    var prompt = (CONTENT.path && CONTENT.path.baselinePrompt) || "In two minutes, talk about a skill you are working on.";
    var takes = takeList().filter(function (t) { return t.kind === "baseline"; });
    var compare = takes.slice(0, 3).map(function (t) {
      var m = t.analysis && t.analysis.metrics;
      var bits = [];
      if (m && m.fillers) bits.push("fillers " + m.fillers.count);
      if (m && m.wpm != null) bits.push(m.wpm + " wpm");
      return "<li><strong>" + esc((t.date || "").slice(0, 10)) + "</strong> " + esc(bits.join(" · ") || "playback only") + "</li>";
    }).join("");
    return (
      '<a class="back-link dx-on-bg" href="#speak">← Path</a>' +
      '<section class="ui-card home-card dx-card">' +
        "<h1>Baseline</h1>" +
        "<p>" + esc(prompt) + "</p>" +
        '<a class="mini-btn mini-btn--primary" href="#speak/take?kind=baseline">Record 2-minute answer</a>' +
        (compare ? "<h2 class=\"mini-head\">Compare takes</h2><ul>" + compare + "</ul>" : "<p class=\"chart-note\">No baseline takes yet.</p>") +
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

  function bindTake(root, opts) {
    var btn = root.querySelector("#take-toggle");
    var clock = root.querySelector("#take-clock");
    var live = root.querySelector("#take-live");
    if (!btn) return;
    btn.addEventListener("click", async function () {
      if (!takeSession) {
        takeSession = global.TakeRecorder.createSession();
        try {
          var started = await takeSession.start({
            video: opts.kind === "body",
            onTranscript: function (text) { if (live) live.textContent = text; },
          });
          takeStarted = Date.now();
          btn.textContent = "Stop take";
          takeTimer = setInterval(function () {
            if (clock) clock.textContent = formatTimer((Date.now() - takeStarted) / 1000);
          }, 200);
          if (live && !started.speech) live.textContent = "Recording. Transcription is not available here.";
        } catch (err) {
          takeSession = null;
          if (live) live.textContent = err && err.message ? err.message : "Could not start recording.";
        }
        return;
      }
      clearInterval(takeTimer);
      var result = await takeSession.stop();
      takeSession = null;
      btn.textContent = "Start take";
      var pauses = result.blob ? await global.TakeRecorder.decodePauses(result.blob) : null;
      var analysis = global.TakeFeedback.analyzeTake({
        transcript: result.transcript,
        durationSec: result.durationSec,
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
        prompt: opts.kind === "daily" ? "" : (opts.prompt || ""),
        analysis: analysis,
        feel: "",
        selfRating: 0,
        updatedAt: nowIso(),
      };
      if (result.blob) {
        try { await global.TakeRecorder.saveAudio(id, result.blob); } catch (err) { /* local only */ }
      }
      var state = loadState();
      state.takes = global.StateSync.putItem(state.takes, id, take, nowIso());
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
    root.innerHTML = renderFeedback(take);
    var audio = root.querySelector("#take-playback");
    if (audio && global.TakeRecorder) {
      var blob = await global.TakeRecorder.loadAudio(take.id);
      if (blob) audio.src = URL.createObjectURL(blob);
      else audio.hidden = true;
    }
  }

  function bindCommon(root) {
    root.addEventListener("click", function (ev) {
      var lessonDone = ev.target.closest("[data-lesson-done]");
      if (lessonDone) {
        var id = lessonDone.getAttribute("data-lesson-done");
        var state = loadState();
        state.path.lessons = global.StateSync.putItem(state.path.lessons, id, { done: true }, nowIso());
        saveState(state);
        lessonDone.textContent = "Done ✓";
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
        if (input) input.value = promptBtn.getAttribute("data-story-prompt");
        return;
      }
      var delStory = ev.target.closest("[data-story-del]");
      if (delStory) {
        saveState(global.StateSync.deleteItem(loadState(), "story", delStory.getAttribute("data-story-del"), nowIso()));
        location.hash = "#speak/stories";
        return;
      }
      var redo = ev.target.closest("[data-redo-take]");
      if (redo) {
        var kind = (lastTake && lastTake.kind) || "daily";
        location.hash = "#speak/take?kind=" + encodeURIComponent(kind);
        return;
      }
      var rate = ev.target.closest("[data-take-rate]");
      if (rate && lastTake) {
        lastTake.selfRating = Number(rate.getAttribute("data-take-rate"));
        lastTake.updatedAt = nowIso();
        var stR = loadState();
        stR.takes = global.StateSync.putItem(stR.takes, lastTake.id, lastTake, nowIso());
        saveState(stR);
        rate.parentNode.querySelectorAll("[data-take-rate]").forEach(function (b) {
          b.classList.toggle("on", b === rate);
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
        location.hash = "#speak/habits";
      }
      if (ev.target && ev.target.id === "story-form") {
        ev.preventDefault();
        var seed = (ev.target.seed && ev.target.seed.value || "").trim();
        if (!seed) return;
        var promptId = ev.target.promptId ? ev.target.promptId.value : "";
        var id = "story-" + Date.now();
        var stateS = loadState();
        stateS.stories = global.StateSync.putItem(stateS.stories, id, {
          id: id, promptId: promptId, label: promptId || "Story", seed: seed,
        }, nowIso());
        saveState(stateS);
        location.hash = "#speak/stories";
      }
    });

    root.addEventListener("input", function (ev) {
      if (ev.target && ev.target.id === "take-feel" && lastTake) {
        lastTake.feel = ev.target.value;
        lastTake.updatedAt = nowIso();
        var st = loadState();
        st.takes = global.StateSync.putItem(st.takes, lastTake.id, lastTake, nowIso());
        saveState(st);
      }
    });
  }

  var bound = false;
  function ensureBound(root) {
    if (bound) return;
    bindCommon(root);
    bound = true;
  }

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
    bindTake: bindTake,
    showFeedback: showFeedback,
    ensureBound: ensureBound,
    dailyFromReps: dailyFromReps,
    chosenHabits: chosenHabits,
    content: function () { return CONTENT; },
  };
})(window);
