/**
 * Interview Prep browser UI controller.
 * Ties together Data (28 GenAI/RAG questions + 5 STAR templates),
 * Core (weakest-area picker, timer math, KPIs, 409 union-by-id merge),
 * localStorage persistence, and GhSync (Dong-Xuyong/progress-sync/interview.json).
 */
(function (root) {
  "use strict";

  var Data = root.InterviewData;
  var Core = root.InterviewCore;

  if (!Data || !Core || typeof document === "undefined") return;

  var RING_CIRCUMFERENCE = 2 * Math.PI * 50;

  // --- Application State ---
  var doc = Core.ensureDefaultStories(Core.emptyDocument(), Data.DEFAULT_STORIES);
  var activeTab = "drill";
  var drillMode = "weakest"; // "weakest" | "random"
  var drillTopic = "All";
  var timerDurationSec = 90;
  var timerRemainingMs = 90000;
  var timerRunning = false;
  var timerEndAt = 0;
  var timerTickId = null;

  var currentQuestion = null;
  var currentPickReason = "";
  var rubricOpen = false;
  var lastLoggedDrillId = null;
  var lastLoggedRating = 0;
  var feedbackText = "";

  var bankTopic = "All";
  var bankSearch = "";
  var bankMastery = "all";

  var starTagFilter = "All";
  var deleteArmed = false;

  var syncSaving = false;
  var syncQueued = false;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatStoryText(text) {
    var escaped = esc(text || "");
    return escaped.replace(/(\[fill in[^\]]*\])/gi, '<span class="iv-placeholder">$1</span>');
  }

  function questionById(id) {
    var i;
    for (i = 0; i < Data.QUESTIONS.length; i++) {
      if (Data.QUESTIONS[i].id === id) return Data.QUESTIONS[i];
    }
    return null;
  }

  function storyById(id) {
    var i;
    for (i = 0; i < doc.stories.length; i++) {
      if (doc.stories[i].id === id) return doc.stories[i];
    }
    return null;
  }

  // --- Persistence & Private Sync ---

  function saveCache(payload) {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(Core.CACHE_KEY, JSON.stringify(payload));
      }
    } catch (_) {}
  }

  function loadCache() {
    try {
      if (!root.localStorage) return null;
      var raw = root.localStorage.getItem(Core.CACHE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function setSyncPill(label, state, title) {
    var el = $("sync-status");
    if (!el) return;
    el.textContent = label;
    el.setAttribute("data-state", state || "local");
    if (title) el.setAttribute("title", title);
  }

  function getSyncConfig() {
    return root.GhSync && typeof root.GhSync.readConfig === "function"
      ? root.GhSync.readConfig()
      : null;
  }

  function persistAndSync() {
    saveCache(doc);
    var cfg = getSyncConfig();
    if (!cfg || !root.GhSync || typeof root.GhSync.updateJson !== "function") {
      setSyncPill("Local only", "local", "Saved in this browser. Configure Hub sync token to sync progress-sync/interview.json.");
      return;
    }
    if (syncSaving) {
      syncQueued = true;
      return;
    }
    syncSaving = true;
    syncQueued = false;
    setSyncPill("Saving…", "syncing", "Syncing with progress-sync/interview.json");

    var snapshot = doc;
    var stamp = Core.lisbonNow();
    Core.syncSave(root.GhSync, cfg, snapshot, stamp)
      .then(function (merged) {
        doc = Core.ensureDefaultStories(merged, Data.DEFAULT_STORIES);
        saveCache(doc);
        syncSaving = false;
        setSyncPill("Synced", "synced", "Synced with progress-sync/interview.json");
        renderAll();
        if (syncQueued) {
          syncQueued = false;
          persistAndSync();
        }
      })
      .catch(function () {
        syncSaving = false;
        setSyncPill("Offline", "error", "Saved locally. Tap to retry syncing progress-sync/interview.json.");
      });
  }

  function pullRemote() {
    var cfg = getSyncConfig();
    if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") {
      setSyncPill("Local only", "local", "Saved in this browser. Hub sync token enables private GitHub sync.");
      return;
    }
    setSyncPill("Syncing…", "syncing", "Loading progress-sync/interview.json");
    root.GhSync.fetchJson(cfg, Core.APP_ID)
      .then(function (remote) {
        if (remote) {
          doc = Core.ensureDefaultStories(Core.mergeDocuments(doc, remote), Data.DEFAULT_STORIES);
          saveCache(doc);
          setSyncPill("Synced", "synced", "Up to date with progress-sync/interview.json");
          renderAll();
        } else {
          setSyncPill("Ready to sync", "local", "No interview.json yet — will create on your first drill or story edit.");
        }
      })
      .catch(function () {
        setSyncPill("Offline", "error", "Could not reach GitHub sync. Changes still save locally.");
      });
  }

  // --- Timer Controller ---

  function stopTimerInterval() {
    if (timerTickId !== null) {
      root.clearInterval(timerTickId);
      timerTickId = null;
    }
  }

  function remainingSecNow() {
    if (timerRunning) {
      var left = timerEndAt - Date.now();
      return left > 0 ? Math.ceil(left / 1000) : 0;
    }
    return Math.ceil(timerRemainingMs / 1000);
  }

  function elapsedSecForLog() {
    var rem = remainingSecNow();
    var elapsed = timerDurationSec - rem;
    if (elapsed > 0) return elapsed;
    return timerDurationSec;
  }

  function renderTimer() {
    var remSec = remainingSecNow();
    var progress = Core.timerProgress(remSec, timerDurationSec);
    var urgency = Core.timerUrgency(remSec, timerDurationSec);

    var display = $("timer-display");
    if (display) display.textContent = Core.formatTimer(remSec);

    var stateEl = $("timer-state");
    if (stateEl) {
      if (remSec <= 0) stateEl.textContent = "Time's up";
      else if (timerRunning) stateEl.textContent = "Running";
      else if (remSec < timerDurationSec) stateEl.textContent = "Paused";
      else stateEl.textContent = "Ready";
    }

    var wrap = $("timer-ring-wrap");
    if (wrap) wrap.setAttribute("data-urgency", urgency);

    var ring = $("timer-ring-progress");
    if (ring) {
      ring.style.strokeDasharray = RING_CIRCUMFERENCE.toFixed(3);
      ring.style.strokeDashoffset = (RING_CIRCUMFERENCE * (1 - progress)).toFixed(3);
    }

    var bar = $("timer-progressbar");
    if (bar) {
      bar.setAttribute("aria-valuemax", String(timerDurationSec));
      bar.setAttribute("aria-valuenow", String(remSec));
    }
    var fill = $("timer-bar-fill");
    if (fill) {
      fill.style.width = (progress * 100).toFixed(1) + "%";
      fill.setAttribute("data-urgency", urgency);
    }

    var startBtn = $("btn-timer-start");
    var pauseBtn = $("btn-timer-pause");
    if (startBtn) {
      startBtn.disabled = timerRunning;
      startBtn.textContent = !timerRunning && remSec > 0 && remSec < timerDurationSec ? "Resume" : "Start";
    }
    if (pauseBtn) {
      pauseBtn.disabled = !timerRunning;
    }
  }

  function startTimer() {
    if (timerRunning) return;
    if (timerRemainingMs <= 0) {
      timerRemainingMs = timerDurationSec * 1000;
    }
    timerRunning = true;
    timerEndAt = Date.now() + timerRemainingMs;
    stopTimerInterval();
    timerTickId = root.setInterval(function () {
      var left = timerEndAt - Date.now();
      if (left <= 0) {
        timerRemainingMs = 0;
        timerRunning = false;
        stopTimerInterval();
      } else {
        timerRemainingMs = left;
      }
      renderTimer();
    }, 200);
    renderTimer();
  }

  function pauseTimer() {
    if (!timerRunning) return;
    timerRemainingMs = Math.max(0, timerEndAt - Date.now());
    timerRunning = false;
    stopTimerInterval();
    renderTimer();
  }

  function resetTimer(newDurationSec) {
    stopTimerInterval();
    timerRunning = false;
    if (typeof newDurationSec === "number" && newDurationSec > 0) {
      timerDurationSec = newDurationSec;
    }
    timerRemainingMs = timerDurationSec * 1000;
    renderTimer();
  }

  // --- Drill Question Selection ---

  function loadQuestion(question, reason, opts) {
    opts = opts || {};
    currentQuestion = question || Data.QUESTIONS[0];
    currentPickReason = reason || "";
    rubricOpen = false;
    lastLoggedDrillId = null;
    lastLoggedRating = 0;
    feedbackText = "";

    var noteInput = $("drill-note-input");
    if (noteInput) noteInput.value = "";
    var saveNoteBtn = $("btn-save-note");
    if (saveNoteBtn) saveNoteBtn.hidden = true;

    resetTimer(opts.durationSec || timerDurationSec);
    if (opts.autoStart) startTimer();
    renderDrillHero();
  }

  function pickNextQuestion(excludeCurrent) {
    var picked = Core.selectNextQuestion(Data.QUESTIONS, doc.questionRatings, {
      mode: drillMode,
      topic: drillTopic,
      excludeId: excludeCurrent && currentQuestion ? currentQuestion.id : "",
      topicsOrder: Data.TOPICS,
    });
    if (picked) {
      loadQuestion(picked.question, picked.reason);
    }
  }

  // --- Renderers ---

  function renderKpis() {
    var kpis = Core.computeReadinessKpis(Data.QUESTIONS, doc, new Date(), Data.TOPICS);

    var weekEl = $("kpi-drills-week");
    if (weekEl) weekEl.textContent = String(kpis.drillsThisWeek);

    var drillsSub = $("kpi-drills-sub");
    if (drillsSub) {
      drillsSub.textContent =
        kpis.totalDrills === 1 ? "1 total logged" : kpis.totalDrills + " total logged";
    }

    var masteredEl = $("kpi-mastered");
    if (masteredEl) masteredEl.textContent = kpis.masteredQuestions + "/" + kpis.totalQuestions;

    var masteredSub = $("kpi-mastered-sub");
    if (masteredSub) {
      masteredSub.textContent = "Rated 3 · " + kpis.masteredTopics + "/" + kpis.totalTopics + " areas";
    }

    var starEl = $("kpi-star-ready");
    if (starEl) starEl.textContent = kpis.starStoriesReady + "/" + kpis.starStoriesTotal;

    var starSub = $("kpi-star-sub");
    if (starSub) {
      if (kpis.starStoriesTotal === 0) {
        starSub.textContent = "Add your first STAR story";
      } else if (kpis.starStoriesReady === kpis.starStoriesTotal) {
        starSub.textContent = "All stories personalized";
      } else {
        var remaining = kpis.starStoriesTotal - kpis.starStoriesReady;
        starSub.textContent = remaining + " need exact metrics";
      }
    }

    var weakestEl = $("kpi-weakest-topic");
    if (weakestEl) weakestEl.textContent = kpis.weakestTopic || "All clear";

    var weakestSub = $("kpi-weakest-sub");
    if (weakestSub && kpis.weakestTopicStats) {
      var st = kpis.weakestTopicStats;
      if (st.needsWork > 0) {
        weakestSub.textContent = st.needsWork + " needs work · Drill →";
      } else if (st.unseen > 0) {
        weakestSub.textContent = st.unseen + " unseen · Drill →";
      } else {
        weakestSub.textContent = "Tap to drill →";
      }
    }
  }

  function renderDrillControls() {
    document.querySelectorAll(".iv-dur-btn").forEach(function (btn) {
      var isOn = Number(btn.getAttribute("data-duration")) === timerDurationSec;
      btn.classList.toggle("is-active", isOn);
      btn.setAttribute("aria-pressed", isOn ? "true" : "false");
    });

    document.querySelectorAll(".iv-mode-btn").forEach(function (btn) {
      var isOn = btn.getAttribute("data-drill-mode") === drillMode;
      btn.classList.toggle("is-active", isOn);
      btn.setAttribute("aria-pressed", isOn ? "true" : "false");
    });

    var select = $("drill-topic-select");
    if (select && select.value !== drillTopic) {
      select.value = drillTopic;
    }
  }

  function renderDrillHero() {
    if (!currentQuestion) return;
    var ratingInfo = Core.getQuestionRating(doc.questionRatings, currentQuestion.id);

    var topicEl = $("drill-topic-pill");
    if (topicEl) topicEl.textContent = currentQuestion.topic;

    var diffEl = $("drill-difficulty-pill");
    if (diffEl) diffEl.textContent = currentQuestion.difficulty;

    var masteryEl = $("drill-mastery-pill");
    if (masteryEl) {
      masteryEl.className = "ui-pill iv-badge--" + ratingInfo.statusKey;
      masteryEl.textContent =
        ratingInfo.attempts > 0
          ? ratingInfo.label + " · " + ratingInfo.attempts + "×"
          : ratingInfo.label;
    }

    var promptEl = $("drill-question-text");
    if (promptEl) promptEl.textContent = currentQuestion.prompt;

    var reasonEl = $("drill-pick-reason");
    if (reasonEl) reasonEl.textContent = currentPickReason;

    var rubricBtn = $("btn-toggle-rubric");
    var rubricBody = $("drill-rubric-body");
    if (rubricBtn) {
      rubricBtn.setAttribute("aria-expanded", rubricOpen ? "true" : "false");
      rubricBtn.textContent = rubricOpen ? "Hide rubric" : "Reveal rubric";
    }
    if (rubricBody) rubricBody.hidden = !rubricOpen;

    var kpList = $("drill-key-points");
    if (kpList) {
      kpList.innerHTML = currentQuestion.keyPoints
        .map(function (pt) {
          return "<li>" + esc(pt) + "</li>";
        })
        .join("");
    }

    var fuEl = $("drill-follow-up");
    if (fuEl) fuEl.textContent = currentQuestion.followUp || "";

    document.querySelectorAll(".iv-rate-btn").forEach(function (btn) {
      var val = Number(btn.getAttribute("data-rate"));
      btn.classList.toggle("is-selected", lastLoggedRating === val);
    });

    var feedbackEl = $("drill-feedback");
    if (feedbackEl) feedbackEl.textContent = feedbackText;

    var speakingLink = $("drill-speaking-link");
    if (speakingLink) {
      speakingLink.setAttribute("href", Core.buildSpeakingUrl(currentQuestion.prompt));
    }

    renderTimer();
  }

  function renderRecentDrills() {
    var list = Core.activeDrills(doc);
    var countEl = $("recent-drills-count");
    if (countEl) countEl.textContent = String(list.length);

    var container = $("recent-drills-list");
    if (!container) return;

    if (!list.length) {
      container.innerHTML =
        '<p class="iv-recent-empty">No drills logged yet. Hit Start above, answer out loud for 90s, reveal the rubric, and rate your recall.</p>';
      return;
    }

    var recent = list.slice(0, 5);
    container.innerHTML = recent
      .map(function (drl) {
        var q = questionById(drl.questionId);
        var meta = Core.RATING_META[drl.rating] || Core.RATING_META[1];
        var promptSnippet = q ? q.prompt : drl.questionId || "Custom drill";
        var relTime = Core.formatShortTime(drl.at, new Date());
        return (
          '<div class="iv-recent-item">' +
          '<div class="iv-recent-body">' +
          '<div class="iv-recent-meta">' +
          '<span class="ui-pill iv-badge--' +
          esc(meta.statusKey) +
          '">' +
          esc(meta.label) +
          " (" +
          esc(drl.rating) +
          ")</span>" +
          '<span class="ui-pill">' +
          esc(drl.topic || (q ? q.topic : "General")) +
          "</span>" +
          '<span class="tnum">' +
          esc(Core.formatTimer(drl.durationSec)) +
          "</span>" +
          (relTime ? "<span>· " + esc(relTime) + "</span>" : "") +
          "</div>" +
          '<p class="iv-recent-prompt">' +
          esc(promptSnippet) +
          "</p>" +
          (drl.note ? '<p class="iv-recent-note">' + esc(drl.note) + "</p>" : "") +
          "</div>" +
          '<button type="button" class="iv-recent-del" data-delete-drill="' +
          esc(drl.id) +
          '" aria-label="Remove drill from log">×</button>' +
          "</div>"
        );
      })
      .join("");
  }

  function renderBank() {
    var chipsEl = $("bank-topic-chips");
    if (chipsEl) {
      var counts = { All: Data.QUESTIONS.length };
      Data.QUESTIONS.forEach(function (q) {
        counts[q.topic] = (counts[q.topic] || 0) + 1;
      });
      var topics = ["All"].concat(Data.TOPICS);
      chipsEl.innerHTML = topics
        .map(function (topic) {
          var isOn = bankTopic === topic;
          return (
            '<button type="button" class="ui-chip' +
            (isOn ? " is-active" : "") +
            '" data-bank-topic="' +
            esc(topic) +
            '" aria-pressed="' +
            (isOn ? "true" : "false") +
            '">' +
            esc(topic) +
            ' <span class="iv-chip-count tnum">' +
            (counts[topic] || 0) +
            "</span></button>"
          );
        })
        .join("");
    }

    var query = bankSearch.trim().toLowerCase();
    var filtered = Data.QUESTIONS.filter(function (q) {
      if (bankTopic !== "All" && q.topic !== bankTopic) return false;
      var ratingInfo = Core.getQuestionRating(doc.questionRatings, q.id);
      if (bankMastery !== "all" && ratingInfo.statusKey !== bankMastery) return false;
      if (query) {
        var hay = (
          q.topic +
          " " +
          q.difficulty +
          " " +
          q.prompt +
          " " +
          q.keyPoints.join(" ") +
          " " +
          (q.followUp || "")
        ).toLowerCase();
        if (hay.indexOf(query) === -1) return false;
      }
      return true;
    });

    var countPill = $("bank-count-pill");
    if (countPill) countPill.textContent = String(filtered.length);

    var listEl = $("bank-list");
    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML =
        '<div class="ui-card iv-empty-state">No questions match those filters. Try clearing search or switching topics.</div>';
      return;
    }

    listEl.innerHTML = filtered
      .map(function (q) {
        var ratingInfo = Core.getQuestionRating(doc.questionRatings, q.id);
        var masteryLabel =
          ratingInfo.attempts > 0
            ? ratingInfo.label + " · " + ratingInfo.attempts + "×"
            : ratingInfo.label;
        var speakingHref = Core.buildSpeakingUrl(q.prompt);
        return (
          '<article class="ui-card iv-q-card" data-question-id="' +
          esc(q.id) +
          '">' +
          '<div class="iv-meta-row">' +
          '<span class="ui-pill ui-pill--accent">' +
          esc(q.topic) +
          "</span>" +
          '<span class="ui-pill">' +
          esc(q.difficulty) +
          "</span>" +
          '<span class="ui-pill iv-badge--' +
          esc(ratingInfo.statusKey) +
          '">' +
          esc(masteryLabel) +
          "</span>" +
          "</div>" +
          '<h3 class="iv-q-prompt">' +
          esc(q.prompt) +
          "</h3>" +
          '<details class="iv-rubric-details">' +
          "<summary>Key points to hit (" +
          q.keyPoints.length +
          ") &amp; follow-up</summary>" +
          '<ul class="iv-key-points">' +
          q.keyPoints
            .map(function (pt) {
              return "<li>" + esc(pt) + "</li>";
            })
            .join("") +
          "</ul>" +
          '<div class="iv-followup">' +
          '<span class="iv-eyebrow">Follow-up probe</span>' +
          "<p>" +
          esc(q.followUp) +
          "</p>" +
          "</div>" +
          "</details>" +
          '<div class="iv-card-actions">' +
          '<button type="button" class="ui-btn" data-drill-now="' +
          esc(q.id) +
          '">Drill now (90s)</button>' +
          '<a class="ui-btn ui-btn-ghost iv-speaking-btn" href="' +
          esc(speakingHref) +
          '">Practice in Speaking →</a>' +
          "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  function renderStarBank() {
    var stories = Core.activeStories(doc);

    // Collect unique tags across active stories
    var tagCounts = { All: stories.length };
    var tagOrder = ["All"];
    stories.forEach(function (st) {
      (st.tags || []).forEach(function (tag) {
        if (!tagCounts[tag]) {
          tagCounts[tag] = 0;
          tagOrder.push(tag);
        }
        tagCounts[tag] += 1;
      });
    });

    if (starTagFilter !== "All" && !tagCounts[starTagFilter]) {
      starTagFilter = "All";
    }

    var chipsEl = $("star-tag-chips");
    if (chipsEl) {
      chipsEl.innerHTML = tagOrder
        .map(function (tag) {
          var isOn = starTagFilter === tag;
          return (
            '<button type="button" class="ui-chip' +
            (isOn ? " is-active" : "") +
            '" data-star-tag="' +
            esc(tag) +
            '" aria-pressed="' +
            (isOn ? "true" : "false") +
            '">' +
            esc(tag) +
            ' <span class="iv-chip-count tnum">' +
            (tagCounts[tag] || 0) +
            "</span></button>"
          );
        })
        .join("");
    }

    var visible = stories.filter(function (st) {
      if (starTagFilter === "All") return true;
      return (st.tags || []).indexOf(starTagFilter) !== -1;
    });

    var listEl = $("star-list");
    if (!listEl) return;

    if (!visible.length) {
      listEl.innerHTML =
        '<div class="ui-card iv-empty-state">No STAR stories yet. Click "+ New Story" to add one grounded in your projects.</div>';
      return;
    }

    listEl.innerHTML = visible
      .map(function (st) {
        var ready = Core.isStoryReady(st);
        var statusClass = ready ? "iv-badge--mastered" : "iv-badge--solid";
        var statusText = ready ? "Ready" : "Needs metrics";
        var speakingHref = Core.buildSpeakingUrl(Core.buildStorySpeakingPrompt(st));
        return (
          '<article class="ui-card iv-star-card" data-story-id="' +
          esc(st.id) +
          '">' +
          '<div class="iv-star-card-head">' +
          '<h3 class="iv-star-title">' +
          esc(st.title) +
          "</h3>" +
          '<span class="ui-pill ' +
          statusClass +
          '">' +
          statusText +
          "</span>" +
          "</div>" +
          (st.hook
            ? '<p class="iv-star-hook">' + formatStoryText(st.hook) + "</p>"
            : "") +
          '<ul class="iv-star-rows">' +
          '<li class="iv-star-row"><span class="iv-star-letter" aria-label="Situation">S</span><p class="iv-star-text">' +
          formatStoryText(st.situation) +
          "</p></li>" +
          '<li class="iv-star-row"><span class="iv-star-letter" aria-label="Task">T</span><p class="iv-star-text">' +
          formatStoryText(st.task) +
          "</p></li>" +
          '<li class="iv-star-row"><span class="iv-star-letter" aria-label="Action">A</span><p class="iv-star-text">' +
          formatStoryText(st.action) +
          "</p></li>" +
          '<li class="iv-star-row"><span class="iv-star-letter" aria-label="Result">R</span><p class="iv-star-text">' +
          formatStoryText(st.result) +
          "</p></li>" +
          "</ul>" +
          (st.tags && st.tags.length
            ? '<div class="iv-star-tags">' +
              st.tags
                .map(function (t) {
                  return '<span class="ui-pill">' + esc(t) + "</span>";
                })
                .join("") +
              "</div>"
            : "") +
          '<div class="iv-card-actions">' +
          '<button type="button" class="ui-btn ui-btn-ghost" data-edit-story="' +
          esc(st.id) +
          '">Edit</button>' +
          '<a class="ui-btn ui-btn-ghost iv-speaking-btn" href="' +
          esc(speakingHref) +
          '">Practice in Speaking →</a>' +
          "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  function renderTabs() {
    var tabs = ["drill", "bank", "star"];
    tabs.forEach(function (name) {
      var btn = $("tab-" + name);
      var panel = $("panel-" + name);
      var isOn = activeTab === name;
      if (btn) btn.setAttribute("aria-selected", isOn ? "true" : "false");
      if (panel) panel.hidden = !isOn;
    });
  }

  function renderAll() {
    renderKpis();
    renderTabs();
    renderDrillControls();
    renderDrillHero();
    renderRecentDrills();
    renderBank();
    renderStarBank();
  }

  function switchTab(nextTab) {
    if (nextTab !== "drill" && nextTab !== "bank" && nextTab !== "star") return;
    activeTab = nextTab;
    renderTabs();
  }

  // --- STAR Story Modal ---

  function renderSuggestedTagChips() {
    var wrap = $("story-suggested-tags");
    var input = $("story-tags");
    if (!wrap || !input) return;
    var active = Core.sanitizeTags(input.value).map(function (t) {
      return t.toLowerCase();
    });
    wrap.innerHTML = Data.SUGGESTED_STORY_TAGS.map(function (tag) {
      var on = active.indexOf(tag.toLowerCase()) !== -1;
      return (
        '<button type="button" class="ui-chip' +
        (on ? " is-active" : "") +
        '" data-toggle-story-tag="' +
        esc(tag) +
        '" aria-pressed="' +
        (on ? "true" : "false") +
        '">' +
        esc(tag) +
        "</button>"
      );
    }).join("");
  }

  function openStoryModal(story) {
    var modal = $("story-modal");
    if (!modal) return;
    deleteArmed = false;

    var isEdit = !!story;
    $("story-modal-title").textContent = isEdit ? "Edit STAR story" : "New STAR story";
    $("story-id").value = isEdit ? story.id : "";
    $("story-title").value = isEdit ? story.title : "";
    $("story-hook").value = isEdit ? story.hook : "";
    $("story-situation").value = isEdit ? story.situation : "";
    $("story-task").value = isEdit ? story.task : "";
    $("story-action").value = isEdit ? story.action : "";
    $("story-result").value = isEdit ? story.result : "";
    $("story-tags").value = isEdit && story.tags ? story.tags.join(", ") : "";

    var errEl = $("story-form-error");
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = "";
    }

    var delBtn = $("story-delete-btn");
    if (delBtn) {
      delBtn.hidden = !isEdit;
      delBtn.textContent = "Delete";
    }

    renderSuggestedTagChips();
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    var titleInput = $("story-title");
    if (titleInput && titleInput.focus) titleInput.focus();
  }

  function closeStoryModal() {
    var modal = $("story-modal");
    if (!modal) return;
    deleteArmed = false;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  // --- Event Handlers ---

  function handleRate(rating) {
    if (!currentQuestion) return;
    pauseTimer();
    var noteInput = $("drill-note-input");
    var noteVal = noteInput ? noteInput.value.trim() : "";
    var result = Core.recordDrill(doc, {
      questionId: currentQuestion.id,
      topic: currentQuestion.topic,
      durationSec: elapsedSecForLog(),
      rating: rating,
      note: noteVal,
    });
    doc = result.doc;
    lastLoggedDrillId = result.drill.id;
    lastLoggedRating = rating;

    var meta = Core.RATING_META[rating];
    feedbackText = "Logged: " + meta.label + " (" + rating + ")";
    var saveNoteBtn = $("btn-save-note");
    if (saveNoteBtn) saveNoteBtn.hidden = false;

    renderKpis();
    renderDrillHero();
    renderRecentDrills();
    renderBank();
    persistAndSync();
  }

  function handleSaveTakeawayNote() {
    if (!lastLoggedDrillId) return;
    var noteInput = $("drill-note-input");
    var noteVal = noteInput ? noteInput.value.trim() : "";
    doc = Core.updateDrillNote(doc, lastLoggedDrillId, noteVal);
    feedbackText = noteVal ? "Takeaway saved" : "Takeaway cleared";
    renderDrillHero();
    renderRecentDrills();
    persistAndSync();
  }

  function populateTopicSelect() {
    var select = $("drill-topic-select");
    if (!select) return;
    select.innerHTML =
      '<option value="All">All topics</option>' +
      Data.TOPICS.map(function (t) {
        return '<option value="' + esc(t) + '">' + esc(t) + "</option>";
      }).join("");
  }

  function bindEvents() {
    document.addEventListener("click", function (event) {
      var target = event.target.closest && event.target.closest("button");
      if (!target) return;

      // Sync pill tap
      if (target.id === "sync-status") {
        var cfg = getSyncConfig();
        if (cfg) {
          if (target.getAttribute("data-state") === "error") persistAndSync();
          else pullRemote();
        }
        return;
      }

      // Weakest topic KPI button -> jump to Mock Drill for weakest topic
      if (target.id === "kpi-weakest-btn") {
        var kpis = Core.computeReadinessKpis(Data.QUESTIONS, doc, new Date(), Data.TOPICS);
        drillMode = "weakest";
        drillTopic = kpis.weakestTopic || "All";
        switchTab("drill");
        renderDrillControls();
        pickNextQuestion(false);
        if (root.scrollTo) root.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      // 3-tab segmented control
      if (target.hasAttribute("data-tab")) {
        switchTab(target.getAttribute("data-tab"));
        return;
      }

      // Timer duration buttons (90s / 2m)
      if (target.hasAttribute("data-duration")) {
        var sec = Number(target.getAttribute("data-duration"));
        if (sec === 90 || sec === 120) {
          resetTimer(sec);
          renderDrillControls();
        }
        return;
      }

      // Drill selection mode buttons (Weakest area / Random)
      if (target.hasAttribute("data-drill-mode")) {
        drillMode = target.getAttribute("data-drill-mode") === "random" ? "random" : "weakest";
        renderDrillControls();
        pickNextQuestion(false);
        return;
      }

      // Timer action buttons
      if (target.id === "btn-timer-start") return startTimer();
      if (target.id === "btn-timer-pause") return pauseTimer();
      if (target.id === "btn-timer-reset") return resetTimer();
      if (target.id === "btn-next-question") return pickNextQuestion(true);

      // Rubric toggle
      if (target.id === "btn-toggle-rubric") {
        rubricOpen = !rubricOpen;
        renderDrillHero();
        return;
      }

      // Rating buttons (1 / 2 / 3)
      if (target.hasAttribute("data-rate")) {
        var rating = Number(target.getAttribute("data-rate"));
        if (rating === 1 || rating === 2 || rating === 3) handleRate(rating);
        return;
      }

      // Save takeaway note on just-logged drill
      if (target.id === "btn-save-note") {
        handleSaveTakeawayNote();
        return;
      }

      // Soft-delete recent drill
      if (target.hasAttribute("data-delete-drill")) {
        var drlId = target.getAttribute("data-delete-drill");
        doc = Core.deleteDrill(doc, drlId);
        renderKpis();
        renderRecentDrills();
        persistAndSync();
        return;
      }

      // Bank topic filter chips
      if (target.hasAttribute("data-bank-topic")) {
        bankTopic = target.getAttribute("data-bank-topic") || "All";
        renderBank();
        return;
      }

      // "Drill now (90s)" from GenAI/RAG bank
      if (target.hasAttribute("data-drill-now")) {
        var qId = target.getAttribute("data-drill-now");
        var foundQ = questionById(qId);
        if (foundQ) {
          switchTab("drill");
          timerDurationSec = 90;
          renderDrillControls();
          loadQuestion(foundQ, "Selected from GenAI / RAG bank", {
            durationSec: 90,
            autoStart: true,
          });
          if (root.scrollTo) root.scrollTo({ top: 0, behavior: "smooth" });
        }
        return;
      }

      // STAR tag filter chips
      if (target.hasAttribute("data-star-tag")) {
        starTagFilter = target.getAttribute("data-star-tag") || "All";
        renderStarBank();
        return;
      }

      // New / Edit STAR story modal triggers
      if (target.id === "btn-new-story") {
        openStoryModal(null);
        return;
      }
      if (target.hasAttribute("data-edit-story")) {
        var st = storyById(target.getAttribute("data-edit-story"));
        if (st) openStoryModal(st);
        return;
      }

      // Modal controls
      if (
        target.id === "story-modal-backdrop" ||
        target.id === "story-modal-close" ||
        target.id === "story-cancel-btn"
      ) {
        closeStoryModal();
        return;
      }

      // Quick toggle suggested tag chip in modal
      if (target.hasAttribute("data-toggle-story-tag")) {
        var tagName = target.getAttribute("data-toggle-story-tag");
        var input = $("story-tags");
        var list = Core.sanitizeTags(input.value);
        var idx = -1;
        var i;
        for (i = 0; i < list.length; i++) {
          if (list[i].toLowerCase() === tagName.toLowerCase()) {
            idx = i;
            break;
          }
        }
        if (idx === -1) list.push(tagName);
        else list.splice(idx, 1);
        input.value = list.join(", ");
        renderSuggestedTagChips();
        return;
      }

      // Soft-delete story inside modal (two-tap confirm)
      if (target.id === "story-delete-btn") {
        var idToDelete = $("story-id").value;
        if (!idToDelete) return;
        if (!deleteArmed) {
          deleteArmed = true;
          target.textContent = "Confirm delete";
          return;
        }
        doc = Core.deleteStory(doc, idToDelete);
        closeStoryModal();
        renderKpis();
        renderStarBank();
        persistAndSync();
        return;
      }
    });

    // Topic dropdown on Mock Drill
    var topicSelect = $("drill-topic-select");
    if (topicSelect) {
      topicSelect.addEventListener("change", function () {
        drillTopic = topicSelect.value || "All";
        pickNextQuestion(false);
      });
    }

    // Takeaway note Enter key
    var noteInput = $("drill-note-input");
    if (noteInput) {
      noteInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && lastLoggedDrillId) {
          e.preventDefault();
          handleSaveTakeawayNote();
        }
      });
    }

    // Bank search & mastery filter
    var bankSearchEl = $("bank-search");
    if (bankSearchEl) {
      bankSearchEl.addEventListener("input", function () {
        bankSearch = bankSearchEl.value || "";
        renderBank();
      });
    }

    var bankMasteryEl = $("bank-mastery-filter");
    if (bankMasteryEl) {
      bankMasteryEl.addEventListener("change", function () {
        bankMastery = bankMasteryEl.value || "all";
        renderBank();
      });
    }

    // Modal tags live sync with suggested chips
    var storyTagsInput = $("story-tags");
    if (storyTagsInput) {
      storyTagsInput.addEventListener("input", renderSuggestedTagChips);
    }

    // STAR form submit
    var storyForm = $("story-form");
    if (storyForm) {
      storyForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var id = $("story-id").value.trim();
        var title = $("story-title").value.trim();
        var errEl = $("story-form-error");
        if (!title) {
          if (errEl) {
            errEl.textContent = "Please enter a story title.";
            errEl.hidden = false;
          }
          $("story-title").focus();
          return;
        }
        var payload = {
          title: title,
          hook: $("story-hook").value,
          situation: $("story-situation").value,
          task: $("story-task").value,
          action: $("story-action").value,
          result: $("story-result").value,
          tags: Core.sanitizeTags($("story-tags").value),
        };
        if (id) {
          doc = Core.updateStory(doc, id, payload);
        } else {
          doc = Core.createStory(doc, payload).doc;
        }
        closeStoryModal();
        renderKpis();
        renderStarBank();
        persistAndSync();
      });
    }

    // Escape closes modal
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        var modal = $("story-modal");
        if (modal && !modal.hidden) closeStoryModal();
      }
    });
  }

  function boot() {
    var cached = loadCache();
    if (cached) {
      doc = Core.ensureDefaultStories(Core.normalizeDocument(cached), Data.DEFAULT_STORIES);
    }
    populateTopicSelect();
    bindEvents();
    pickNextQuestion(false);
    renderAll();
    pullRemote();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
