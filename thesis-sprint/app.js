/**
 * Thesis Sprint — DOM controller & GitHub progress-sync wiring.
 */
(function (root) {
  "use strict";

  var Core = root.ThesisSprintCore;
  if (!Core && typeof require === "function") Core = require("./core.js");

  var BANNER_DISMISS_KEY = "thesis-sprint-demo-banner-dismissed";

  var state = {
    doc: null,
    demo: true,
    saving: false,
    pendingSave: false,
    advisorKind: "feedback",
    toastTimer: 0,
    presetMin: 25,
    remainingMs: 25 * 60 * 1000,
    running: false,
    paused: false,
    endAt: 0,
    startedAt: null,
    tickId: null,
    pendingLog: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function storage() {
    try {
      return root.localStorage || null;
    } catch (e) {
      return null;
    }
  }

  function today() {
    return Core.lisbonDay();
  }

  function isForcedDemo() {
    try {
      return new URLSearchParams(root.location ? root.location.search : "").get("demo") === "1";
    } catch (e) {
      return false;
    }
  }

  function readSyncConfig() {
    if (isForcedDemo()) return null;
    return root.GhSync && typeof root.GhSync.readConfig === "function"
      ? root.GhSync.readConfig()
      : null;
  }

  function setStatus(text) {
    var pill = $("sync-status");
    if (pill) pill.textContent = text;
  }

  function cacheDocument(doc, dirty) {
    var store = storage();
    if (!store || state.demo) return;
    try {
      store.setItem(Core.CACHE_KEY, JSON.stringify(doc));
      if (dirty === true) store.setItem(Core.DIRTY_KEY, "1");
      else if (dirty === false) store.removeItem(Core.DIRTY_KEY);
    } catch (e) {}
  }

  function readCachedDocument() {
    var store = storage();
    if (!store) return null;
    try {
      var raw = store.getItem(Core.CACHE_KEY);
      if (!raw) return null;
      return Core.normalizeDocument(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  function isCacheDirty() {
    var store = storage();
    if (!store) return false;
    try {
      return store.getItem(Core.DIRTY_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function updateDemoBanner() {
    var banner = $("demo-banner");
    var store = storage();
    var dismissed = false;
    if (store) {
      try {
        dismissed = store.getItem(BANNER_DISMISS_KEY) === "1";
      } catch (e) {}
    }
    if (banner) banner.hidden = !state.demo || dismissed;
  }

  function showToast(message) {
    var toast = $("toast");
    if (!toast) return;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    state.toastTimer = setTimeout(function () {
      toast.hidden = true;
    }, 3200);
  }

  function saveToSync() {
    if (state.demo) {
      setStatus("Demo preview");
      return Promise.resolve(state.doc);
    }
    cacheDocument(state.doc, true);
    var cfg = readSyncConfig();
    if (!cfg || !root.GhSync || typeof root.GhSync.updateJson !== "function") {
      setStatus("Saved locally");
      return Promise.resolve(state.doc);
    }
    if (state.saving) {
      state.pendingSave = true;
      return Promise.resolve(state.doc);
    }
    state.saving = true;
    setStatus("Saving…");
    var snapshot = state.doc;
    return Core.syncSave(root.GhSync, cfg, snapshot, Core.lisbonNow())
      .then(function (merged) {
        state.doc = Core.normalizeDocument(merged);
        cacheDocument(state.doc, false);
        state.saving = false;
        setStatus("Synced");
        render();
        if (state.pendingSave) {
          state.pendingSave = false;
          return saveToSync();
        }
        return state.doc;
      })
      .catch(function () {
        state.saving = false;
        setStatus("Saved offline");
        return state.doc;
      });
  }

  function commitDoc(nextDoc) {
    state.doc = Core.normalizeDocument(nextDoc);
    render();
    return saveToSync();
  }

  function remainingSecNow() {
    if (state.running) {
      var left = state.endAt - Date.now();
      return left > 0 ? Math.ceil(left / 1000) : 0;
    }
    return Math.ceil(state.remainingMs / 1000);
  }

  function elapsedSecNow() {
    var total = state.presetMin * 60;
    var rem = remainingSecNow();
    var elapsed = total - rem;
    return elapsed > 0 ? elapsed : 0;
  }

  function stopTick() {
    if (state.tickId !== null) {
      root.clearInterval(state.tickId);
      state.tickId = null;
    }
  }

  function startTick() {
    stopTick();
    state.tickId = root.setInterval(function () {
      renderTimer();
      if (state.running && remainingSecNow() <= 0) {
        finishSprint(false);
      }
    }, 250);
  }

  function setPreset(min) {
    if (state.running || state.paused) return;
    var n = Number(min);
    if (Core.TIMER_PRESETS.indexOf(n) === -1) n = 25;
    state.presetMin = n;
    state.remainingMs = n * 60 * 1000;
    renderTimer();
    renderPresets();
  }

  function startTimer(presetMin) {
    if (presetMin) setPreset(presetMin);
    if (state.running) return;
    if (!state.paused) {
      state.remainingMs = state.presetMin * 60 * 1000;
      state.startedAt = Core.lisbonNow();
    }
    state.running = true;
    state.paused = false;
    state.endAt = Date.now() + state.remainingMs;
    startTick();
    renderTimer();
  }

  function pauseTimer() {
    if (!state.running) return;
    state.remainingMs = Math.max(0, state.endAt - Date.now());
    state.running = false;
    state.paused = true;
    stopTick();
    renderTimer();
  }

  function resumeTimer() {
    if (!state.paused) return;
    startTimer();
  }

  function resetTimer() {
    stopTick();
    state.running = false;
    state.paused = false;
    state.startedAt = null;
    state.remainingMs = state.presetMin * 60 * 1000;
    state.pendingLog = null;
    renderTimer();
  }

  function finishSprint(early) {
    var elapsedSec = elapsedSecNow();
    if (early && elapsedSec < 30) {
      showToast("Sprint is too short to log yet.");
      return;
    }
    stopTick();
    state.running = false;
    state.paused = false;
    var elapsedMin = Core.elapsedMinutes(elapsedSec || state.presetMin * 60);
    state.pendingLog = {
      durationMin: state.presetMin,
      elapsedMin: elapsedMin,
      startedAt: state.startedAt || Core.lisbonNow(),
      endedAt: Core.lisbonNow(),
    };
    openLogModal();
    renderTimer();
  }

  function openLogModal() {
    var modal = $("log-modal");
    var meta = $("log-modal-meta");
    var words = $("log-words");
    var win = $("log-win");
    var chapter = $("log-chapter");
    var err = $("log-form-error");
    if (!modal || !state.pendingLog) return;
    if (meta) {
      meta.textContent =
        state.pendingLog.elapsedMin +
        " min logged · " +
        state.pendingLog.durationMin +
        " min preset";
    }
    if (words) words.value = "0";
    if (win) win.value = "";
    if (err) err.hidden = true;
    if (chapter) {
      chapter.textContent = "";
      var blank = el("option", "", "No chapter");
      blank.value = "";
      chapter.appendChild(blank);
      (state.doc.chapters || []).forEach(function (ch) {
        if (!ch || ch.deleted === true) return;
        var opt = el("option", "", ch.title);
        opt.value = ch.id;
        chapter.appendChild(opt);
      });
    }
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("ts-modal-open");
    if (words) words.focus();
  }

  function closeLogModal(reset) {
    var modal = $("log-modal");
    if (modal) {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    }
    document.body.classList.remove("ts-modal-open");
    if (reset) resetTimer();
    else state.pendingLog = null;
  }

  function renderPresets() {
    document.querySelectorAll("[data-preset]").forEach(function (btn) {
      var active = Number(btn.getAttribute("data-preset")) === state.presetMin;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.disabled = state.running || state.paused;
    });
  }

  function renderTimer() {
    var rem = remainingSecNow();
    var total = state.presetMin * 60;
    var display = $("timer-display");
    var face = $("timer-face");
    var fill = $("timer-bar-fill");
    var bar = $("timer-progressbar");
    var stateEl = $("timer-state");
    var startBtn = $("btn-timer-start");
    var pauseBtn = $("btn-timer-pause");
    var logBtn = $("btn-timer-log");
    var heroBtn = $("btn-start-25");
    var progress = Core.timerProgress(rem, total);
    var urgency = Core.timerUrgency(rem, total);

    if (display) display.textContent = Core.formatTimer(rem);
    if (face) face.setAttribute("data-urgency", state.running || state.paused ? urgency : "normal");
    if (fill) fill.style.width = Math.round(progress * 100) + "%";
    if (bar) {
      bar.setAttribute("aria-valuemax", String(total));
      bar.setAttribute("aria-valuenow", String(rem));
    }
    if (stateEl) {
      stateEl.textContent = state.running ? "In sprint" : state.paused ? "Paused" : "Ready";
    }
    if (startBtn) {
      startBtn.textContent = state.paused ? "Resume" : "Start";
      startBtn.disabled = state.running;
    }
    if (pauseBtn) pauseBtn.disabled = !state.running;
    if (logBtn) logBtn.disabled = !(state.running || state.paused);
    if (heroBtn) {
      heroBtn.textContent = state.running ? "Sprint in progress" : "Start 25-min Sprint";
      heroBtn.disabled = state.running;
    }
    renderPresets();
  }

  function renderProgress() {
    var pct = Core.overallCompletion(state.doc);
    var fill = $("completion-fill");
    var bar = $("completion-bar");
    var label = $("completion-pct");
    var sub = $("completion-sub");
    var done = (state.doc.chapters || []).filter(function (ch) {
      return ch && ch.deleted !== true && ch.status === "done";
    }).length;
    var total = (state.doc.chapters || []).filter(function (ch) {
      return ch && ch.deleted !== true;
    }).length;
    if (label) label.textContent = pct + "%";
    if (fill) fill.style.width = pct + "%";
    if (bar) bar.setAttribute("aria-valuenow", String(pct));
    if (sub) sub.textContent = done + " of " + total + " chapters done";
  }

  function renderHero() {
    var input = $("next-block-input");
    if (input && document.activeElement !== input) {
      input.value = state.doc.nextBlock && state.doc.nextBlock.action ? state.doc.nextBlock.action : "";
    }
  }

  function renderMetrics() {
    var stats = Core.computeMomentum(state.doc, today());
    if ($("stat-minutes")) $("stat-minutes").textContent = String(stats.weeklyMinutes);
    if ($("stat-sessions")) $("stat-sessions").textContent = String(stats.totalSessions);
    if ($("stat-sessions-sub")) $("stat-sessions-sub").textContent = stats.weeklySessions + " this week";
    if ($("stat-words")) $("stat-words").textContent = String(stats.weeklyWords);
    if ($("stat-streak")) $("stat-streak").textContent = String(stats.streak);
  }

  function chapterWordLabel(ch) {
    if (!ch.wordTarget) return ch.wordCount + " words · task-based";
    return ch.wordCount + " / " + ch.wordTarget + " words";
  }

  function renderChapters() {
    var list = $("chapter-list");
    var count = $("chapters-count");
    if (!list) return;
    list.textContent = "";
    var chapters = (state.doc.chapters || []).filter(function (ch) {
      return ch && ch.deleted !== true;
    });
    if (count) count.textContent = String(chapters.length);

    chapters.forEach(function (ch) {
      var card = el("article", "ts-chapter");
      var top = el("div", "ts-chapter-top");
      var copy = el("div");
      copy.appendChild(el("h3", "ts-chapter-title", ch.title));
      copy.appendChild(el("p", "ts-chapter-words tnum", chapterWordLabel(ch)));
      top.appendChild(copy);

      var statusRow = el("div", "ts-status-row");
      Core.STATUSES.forEach(function (status) {
        var chip = el("button", "ui-chip ts-status-chip", Core.STATUS_META[status].label);
        chip.type = "button";
        chip.setAttribute("data-status", status);
        chip.setAttribute("data-chapter", ch.id);
        chip.setAttribute("aria-pressed", ch.status === status ? "true" : "false");
        if (ch.status === status) chip.classList.add("is-active");
        statusRow.appendChild(chip);
      });

      var wordRow = el("div", "ts-word-row");
      var wordField = el("label", "ts-word-field");
      wordField.appendChild(el("span", "", "Words"));
      var wordInput = el("input");
      wordInput.type = "number";
      wordInput.min = "0";
      wordInput.max = "200000";
      wordInput.inputMode = "numeric";
      wordInput.value = String(ch.wordCount);
      wordInput.setAttribute("aria-label", ch.title + " word count");
      wordInput.setAttribute("data-word-chapter", ch.id);
      wordField.appendChild(wordInput);
      var targetField = el("label", "ts-word-field");
      targetField.appendChild(el("span", "", "Target"));
      var targetInput = el("input");
      targetInput.type = "number";
      targetInput.min = "0";
      targetInput.max = "200000";
      targetInput.inputMode = "numeric";
      targetInput.value = String(ch.wordTarget);
      targetInput.setAttribute("aria-label", ch.title + " word target");
      targetInput.setAttribute("data-target-chapter", ch.id);
      targetField.appendChild(targetInput);
      wordRow.appendChild(wordField);
      wordRow.appendChild(targetField);

      var tasks = el("ul", "ts-task-list");
      (ch.tasks || []).forEach(function (task) {
        if (!task || task.deleted === true) return;
        var li = el("li", "ts-task" + (task.done ? " is-done" : ""));
        var btn = el("button", "ts-task-btn", task.done ? "✓" : "");
        btn.type = "button";
        btn.setAttribute("aria-pressed", task.done ? "true" : "false");
        btn.setAttribute("aria-label", (task.done ? "Mark incomplete: " : "Mark done: ") + task.text);
        btn.setAttribute("data-toggle-task", task.id);
        btn.setAttribute("data-chapter", ch.id);
        li.appendChild(btn);
        li.appendChild(el("span", "ts-task-text", task.text));
        tasks.appendChild(li);
      });

      var addRow = el("form", "ts-task-add");
      addRow.setAttribute("data-add-task", ch.id);
      var addInput = el("input");
      addInput.type = "text";
      addInput.maxLength = 180;
      addInput.placeholder = "Add a small sub-task";
      addInput.setAttribute("aria-label", "Add a sub-task to " + ch.title);
      var addBtn = el("button", "ui-btn ui-btn-ghost", "Add");
      addBtn.type = "submit";
      addRow.appendChild(addInput);
      addRow.appendChild(addBtn);

      card.appendChild(top);
      card.appendChild(statusRow);
      card.appendChild(wordRow);
      card.appendChild(tasks);
      card.appendChild(addRow);
      list.appendChild(card);
    });
  }

  function renderAdvisor() {
    var list = $("advisor-list");
    var count = $("advisor-count");
    if (!list) return;
    list.textContent = "";
    var items = Core.openAdvisorItems(state.doc);
    var openCount = items.filter(function (item) {
      return !item.done;
    }).length;
    if (count) count.textContent = String(openCount);
    if (!items.length) {
      list.appendChild(el("p", "ts-empty", "No advisor notes yet. Capture feedback while it is fresh."));
      return;
    }
    items.forEach(function (item) {
      var card = el("article", "ts-advisor-item" + (item.done ? " is-done" : ""));
      var top = el("div", "ts-item-top");
      var left = el("div");
      left.appendChild(
        el(
          "span",
          "ui-pill" + (item.kind === "deadline" ? " ui-pill--accent" : ""),
          Core.ADVISOR_KIND_META[item.kind].label
        )
      );
      left.appendChild(el("p", "ts-item-text", item.text));
      var meta = [];
      if (item.due) meta.push("Due " + Core.formatShortDate(item.due, today()));
      if (item.done) meta.push("Closed");
      if (meta.length) left.appendChild(el("p", "ts-item-meta tnum", meta.join(" · ")));
      top.appendChild(left);

      var actions = el("div", "ts-item-actions");
      var toggle = el("button", "ts-icon-btn", item.done ? "↺" : "✓");
      toggle.type = "button";
      toggle.setAttribute("aria-label", item.done ? "Reopen item" : "Mark item done");
      toggle.setAttribute("data-toggle-advisor", item.id);
      var del = el("button", "ts-icon-btn", "×");
      del.type = "button";
      del.setAttribute("aria-label", "Remove item");
      del.setAttribute("data-delete-advisor", item.id);
      actions.appendChild(toggle);
      actions.appendChild(del);
      top.appendChild(actions);
      card.appendChild(top);
      list.appendChild(card);
    });
  }

  function chapterTitle(id) {
    var chapters = state.doc.chapters || [];
    var i;
    for (i = 0; i < chapters.length; i++) {
      if (chapters[i].id === id) return chapters[i].title;
    }
    return "";
  }

  function renderHistory() {
    var list = $("history-list");
    var count = $("history-count");
    if (!list) return;
    list.textContent = "";
    var sprints = Core.activeSprints(state.doc);
    if (count) count.textContent = String(sprints.length);
    if (!sprints.length) {
      list.appendChild(el("p", "ts-empty", "No sprints logged yet. Start a 25-minute block."));
      return;
    }
    sprints.slice(0, 12).forEach(function (sprint) {
      var card = el("article", "ts-history-item");
      card.appendChild(el("p", "ts-item-text", sprint.win || "Logged a focus sprint."));
      var bits = [
        sprint.elapsedMin + " min",
        sprint.words + " words",
      ];
      var title = chapterTitle(sprint.chapterId);
      if (title) bits.push(title);
      var day = sprint.endedAt ? Core.lisbonDay(new Date(sprint.endedAt)) : "";
      if (day) bits.push(Core.formatShortDate(day, today()));
      card.appendChild(el("p", "ts-history-meta tnum", bits.join(" · ")));
      list.appendChild(card);
    });
  }

  function render() {
    if (!state.doc) return;
    updateDemoBanner();
    renderProgress();
    renderHero();
    renderMetrics();
    renderChapters();
    renderAdvisor();
    renderHistory();
    renderTimer();
  }

  function persistNextBlock() {
    var input = $("next-block-input");
    if (!input) return;
    var text = input.value.trim();
    if (!text || (state.doc.nextBlock && state.doc.nextBlock.action === text)) return;
    try {
      commitDoc(Core.setNextBlock(state.doc, text));
    } catch (e) {
      showToast(e.message || "Could not save next block");
    }
  }

  function bindEvents() {
    var dismiss = $("demo-banner-dismiss");
    if (dismiss) {
      dismiss.addEventListener("click", function () {
        var store = storage();
        if (store) {
          try {
            store.setItem(BANNER_DISMISS_KEY, "1");
          } catch (e) {}
        }
        updateDemoBanner();
      });
    }

    var nextInput = $("next-block-input");
    if (nextInput) {
      nextInput.addEventListener("blur", persistNextBlock);
      nextInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          nextInput.blur();
        }
      });
    }

    $("btn-suggest-block").addEventListener("click", function () {
      var suggestion = Core.suggestNextBlock(state.doc);
      commitDoc(Core.setNextBlock(state.doc, suggestion));
    });

    $("btn-start-25").addEventListener("click", function () {
      persistNextBlock();
      startTimer(25);
      var card = $("timer-card");
      if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    document.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setPreset(btn.getAttribute("data-preset"));
      });
    });

    $("btn-timer-start").addEventListener("click", function () {
      if (state.paused) resumeTimer();
      else startTimer();
    });
    $("btn-timer-pause").addEventListener("click", pauseTimer);
    $("btn-timer-reset").addEventListener("click", resetTimer);
    $("btn-timer-log").addEventListener("click", function () {
      finishSprint(true);
    });

    $("chapter-list").addEventListener("click", function (e) {
      var statusBtn = e.target.closest("[data-status][data-chapter]");
      if (statusBtn) {
        commitDoc(
          Core.updateChapter(state.doc, statusBtn.getAttribute("data-chapter"), {
            status: statusBtn.getAttribute("data-status"),
          }).doc
        );
        return;
      }
      var taskBtn = e.target.closest("[data-toggle-task]");
      if (taskBtn) {
        commitDoc(
          Core.toggleTask(
            state.doc,
            taskBtn.getAttribute("data-chapter"),
            taskBtn.getAttribute("data-toggle-task")
          ).doc
        );
      }
    });

    $("chapter-list").addEventListener("change", function (e) {
      var wordId = e.target.getAttribute("data-word-chapter");
      var targetId = e.target.getAttribute("data-target-chapter");
      if (wordId) {
        commitDoc(Core.updateChapter(state.doc, wordId, { wordCount: e.target.value }).doc);
      } else if (targetId) {
        commitDoc(Core.updateChapter(state.doc, targetId, { wordTarget: e.target.value }).doc);
      }
    });

    $("chapter-list").addEventListener("submit", function (e) {
      var form = e.target.closest("[data-add-task]");
      if (!form) return;
      e.preventDefault();
      var input = form.querySelector("input");
      try {
        commitDoc(Core.addTask(state.doc, form.getAttribute("data-add-task"), input.value).doc);
      } catch (err) {
        showToast(err.message || "Could not add task");
      }
    });

    document.querySelectorAll("[data-kind]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.advisorKind = btn.getAttribute("data-kind");
        document.querySelectorAll("[data-kind]").forEach(function (other) {
          var active = other === btn;
          other.classList.toggle("is-active", active);
          other.setAttribute("aria-pressed", active ? "true" : "false");
        });
      });
    });

    $("advisor-form").addEventListener("submit", function (e) {
      e.preventDefault();
      try {
        commitDoc(
          Core.addAdvisorItem(state.doc, {
            kind: state.advisorKind,
            text: $("advisor-text").value,
            due: $("advisor-due").value,
          }).doc
        );
        $("advisor-text").value = "";
        $("advisor-due").value = "";
      } catch (err) {
        showToast(err.message || "Could not add item");
      }
    });

    $("advisor-list").addEventListener("click", function (e) {
      var toggle = e.target.closest("[data-toggle-advisor]");
      if (toggle) {
        commitDoc(Core.toggleAdvisorItem(state.doc, toggle.getAttribute("data-toggle-advisor")).doc);
        return;
      }
      var del = e.target.closest("[data-delete-advisor]");
      if (del) {
        commitDoc(Core.softDeleteAdvisorItem(state.doc, del.getAttribute("data-delete-advisor")));
      }
    });

    $("log-form").addEventListener("submit", function (e) {
      e.preventDefault();
      if (!state.pendingLog) return;
      var win = $("log-win").value.trim();
      var err = $("log-form-error");
      if (!win) {
        if (err) {
          err.hidden = false;
          err.textContent = "Add a 1-line win before saving.";
        }
        return;
      }
      var result = Core.logSprint(state.doc, {
        durationMin: state.pendingLog.durationMin,
        elapsedMin: state.pendingLog.elapsedMin,
        startedAt: state.pendingLog.startedAt,
        endedAt: state.pendingLog.endedAt,
        words: $("log-words").value,
        win: win,
        chapterId: $("log-chapter").value,
      });
      closeLogModal(true);
      commitDoc(result.doc);
      showToast("Sprint logged.");
    });

    document.querySelectorAll("[data-close-modal]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeLogModal(true);
      });
    });
  }

  function loadFromRemote() {
    var cfg = readSyncConfig();
    if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") {
      state.demo = true;
      state.doc = Core.createDemoDocument(today());
      setStatus("Demo preview");
      render();
      return Promise.resolve(state.doc);
    }

    state.demo = false;
    var cached = readCachedDocument();
    var dirty = isCacheDirty();
    if (cached && !state.doc) {
      state.doc = cached;
      render();
    } else if (!state.doc) {
      state.doc = Core.emptyDocument();
      render();
    }

    setStatus("Syncing…");
    return root.GhSync.fetchJson(cfg, Core.APP_ID)
      .then(function (remote) {
        if (!remote) {
          if (dirty && cached) {
            state.doc = cached;
            render();
            return saveToSync();
          }
          state.doc = Core.emptyDocument();
          cacheDocument(state.doc, false);
          setStatus("Ready to sync");
          render();
          return state.doc;
        }
        if (dirty && cached) {
          state.doc = Core.mergeDocuments(cached, remote, Core.lisbonNow());
          render();
          return saveToSync();
        }
        state.doc = Core.normalizeDocument(remote);
        cacheDocument(state.doc, false);
        setStatus("Synced");
        render();
        return state.doc;
      })
      .catch(function () {
        setStatus(cached ? "Offline cache" : "Sync error");
        return state.doc;
      });
  }

  function boot() {
    bindEvents();
    var cfg = readSyncConfig();
    if (!cfg) {
      state.demo = true;
      state.doc = Core.createDemoDocument(today());
      setStatus("Demo preview");
      render();
      return;
    }
    loadFromRemote();
  }

  if (typeof document !== "undefined" && document.getElementById && document.getElementById("chapter-list")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
