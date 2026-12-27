/**
 * Speaking-first shell for /audio-flashcards/ with 2-way navigation:
 *   Speaking (default: /audio-flashcards/, #speak, #speak/session/<slug>)
 *   Stories  (#stories) — Wiki Insights lesson stories, read-only
 *
 * #scripts/<id> still opens a vocal drill or prepared talk. Closing it returns
 * to the lesson that linked it, or to Speaking.
 *
 * Reads progress-sync/compass.json strictly read-only (never writes to compass.json).
 */
(function () {
  "use strict";

  var APP = "audio-flashcards";
  var scriptsPack = null;
  var compassPrompts = [];
  var compassLoaded = false;
  var saveTimer = 0;

  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return window.ScriptsCore
      ? window.ScriptsCore.esc(text)
      : String(text == null ? "" : text)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
  }

  function demoOn() {
    return /(?:\?|&)demo=1(?:&|$)/.test(window.location.search || "");
  }

  var RETURN_KEY = "speaking-script-return";

  function scriptReturnHash() {
    try { return sessionStorage.getItem(RETURN_KEY) || ""; } catch (err) { return ""; }
  }

  function clearScriptReturn() {
    try { sessionStorage.removeItem(RETURN_KEY); } catch (err) {}
  }

  function closeScriptToLesson() {
    var target = window.StoriesCore && window.StoriesCore.scriptCloseHash
      ? window.StoriesCore.scriptCloseHash(scriptReturnHash())
      : "#speak";
    clearScriptReturn();
    var prepared = document.getElementById("prepared-talk");
    if (prepared) prepared.remove();
    document.body.classList.remove("prepared-open");
    if (location.hash !== target) {
      history.replaceState(null, "", location.pathname + location.search + target);
    }
    applyRoute();
  }

  /* ---------- Shared progress sync (audio-flashcards.json only; never compass.json) ---------- */

  function numLast(card) {
    return card && typeof card.last === "number" ? card.last : 0;
  }

  function eventKey(ev) {
    return ev.date + "|" + (typeof ev.deck === "string" ? ev.deck : "");
  }

  function mergeJourney(a, b) {
    var map = {};
    [a, b].forEach(function (journey) {
      var events = journey && journey.events ? journey.events : [];
      events.forEach(function (ev) {
        if (!ev || ev.type !== "study" || !ev.date) return;
        var key = eventKey(ev);
        var count = ev.count > 0 ? ev.count : 1;
        var cards = Array.isArray(ev.cards) ? ev.cards.slice() : [];
        var prev = map[key];
        if (!prev || count > prev.count) {
          map[key] = { date: ev.date, deck: ev.deck || "", count: count, cards: cards };
        } else if (prev) {
          cards.forEach(function (id) {
            if (prev.cards.indexOf(id) === -1) prev.cards.push(id);
          });
        }
      });
    });
    return {
      events: Object.keys(map).sort().map(function (key) {
        var row = map[key];
        var ev = { date: row.date, type: "study", count: row.count };
        if (row.deck) ev.deck = row.deck;
        if (row.cards.length) ev.cards = row.cards;
        return ev;
      }),
    };
  }

  function applyRemoteProgress(data) {
    if (!data || typeof data !== "object") return;
    if (window.SRS) {
      var localSrs = window.SRS.load();
      var remoteSrs = data.srs && typeof data.srs === "object" ? data.srs : {};
      Object.keys(remoteSrs).forEach(function (id) {
        var remote = remoteSrs[id];
        var local = localSrs[id];
        if (!local || numLast(remote) >= numLast(local)) localSrs[id] = remote;
      });
      window.SRS.save(localSrs);
    }
    if (window.Daily) {
      var journey = window.Daily.loadJourney();
      var events = (data.journey && data.journey.events) || [];
      window.Daily.saveJourney(mergeJourney(journey, { events: events }));
    }
  }

  function snapshot() {
    return {
      app: APP,
      version: 1,
      updatedAt: window.Daily ? window.Daily.lisbonStamp(new Date()) : new Date().toISOString(),
      srs: window.SRS ? window.SRS.load() : {},
      journey: window.Daily ? window.Daily.loadJourney() : { events: [] },
      game: window.Daily ? window.Daily.loadGame() : {},
    };
  }

  function scheduleSave() {
    /* Personal speaking state syncs only to speaking-data. Keep practiced-today local. */
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = 0;
  }

  function isPracticedToday(id) {
    if (!id || !window.Daily) return false;
    var journey = window.Daily.loadJourney();
    var day = window.Daily.lisbonDay(new Date());
    var events = journey && journey.events ? journey.events : [];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.type !== "study" || ev.date !== day) continue;
      if (Array.isArray(ev.cards) && ev.cards.indexOf(id) !== -1) return true;
    }
    return false;
  }

  function practicedCountToday() {
    if (!window.Daily) return 0;
    var journey = window.Daily.loadJourney();
    var day = window.Daily.lisbonDay(new Date());
    var seen = {};
    var events = journey && journey.events ? journey.events : [];
    events.forEach(function (ev) {
      if (!ev || ev.type !== "study" || ev.date !== day) return;
      if (Array.isArray(ev.cards)) {
        ev.cards.forEach(function (id) { seen[id] = true; });
      }
    });
    return Object.keys(seen).length;
  }

  function logPractice(id, deckSlug) {
    if (!id) return;
    if (window.SRS && window.SRS.review) {
      try { window.SRS.review(id, "good"); } catch (err) { /* ignore */ }
    }
    if (window.Daily && window.Daily.logAnswer) {
      window.Daily.logAnswer(id, new Date(), deckSlug || "speaking");
    }
    scheduleSave();
  }

  window.SpeakingProgress = {
    logPractice: logPractice,
    isPracticedToday: isPracticedToday,
    practicedCountToday: practicedCountToday,
  };

  /* ---------- Lesson scripts: teleprompter and prepared talks ---------- */

  function loadScriptsPack() {
    if (scriptsPack) return Promise.resolve(scriptsPack);
    if (window.ContentSync && window.ContentSync.loadAll) {
      return window.ContentSync.loadAll().then(function (pack) {
        scriptsPack = pack.scripts;
        return scriptsPack;
      });
    }
    return fetch("data/scripts.json", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        scriptsPack = data;
        return data;
      });
  }

  function openScriptById(scriptId) {
    loadScriptsPack().then(function (pack) {
      var script = window.ScriptsCore && window.ScriptsCore.findScript(pack.scripts, scriptId);
      if (!script) {
        closeScriptToLesson();
        return;
      }
      if (window.WikiStoriesView && window.WikiStoriesView.stop) window.WikiStoriesView.stop();
      if (window.KaraokeView) window.KaraokeView.close();
      if (window.FilmStudy) window.FilmStudy.close();
      var vocal = window.PathCore && window.PathCore.isVocalDrill
        ? window.PathCore.isVocalDrill(script)
        : script.categoryId === "vocal-drills";
      if (vocal && window.TeleprompterView) {
        window.TeleprompterView.open(script, {
          onClose: closeScriptToLesson,
        });
      } else {
        openPreparedTalk(script);
      }
    }).catch(function () {
      closeScriptToLesson();
    });
  }

  function openPreparedTalk(script) {
    var notes = (script.lines || []).map(function (line) {
      var clean = window.ScriptsCore ? window.ScriptsCore.stripCuesForSpeech(line) : line;
      return "<li>" + esc(clean) + "</li>";
    }).join("");
    var existing = document.getElementById("prepared-talk");
    if (existing) existing.remove();
    var panel = document.createElement("div");
    panel.id = "prepared-talk";
    panel.className = "prepared-talk";
    panel.innerHTML =
      '<div class="prepared-talk-card ui-card dx-card">' +
        '<button type="button" class="mini-btn mini-btn--ghost" id="prepared-close">← Lesson</button>' +
        "<h1>" + esc(script.title) + "</h1>" +
        '<p class="sp-script-note">' + esc(script.coachNote || "") + "</p>" +
        '<p class="chart-note">High-energy read from notes first. Then improvise without fixed wording.</p>' +
        '<ol class="prepared-notes" id="prepared-notes">' + notes + "</ol>" +
        (script.audioUrl ? '<audio controls preload="metadata" id="prepared-audio"></audio>' : "") +
        '<div class="speak-launch">' +
          '<button type="button" class="ui-btn af-primary" id="prepared-hide">Hide notes and improvise</button>' +
          '<a class="ui-btn ui-btn-ghost" href="#speak/take?kind=talk&title=' + encodeURIComponent(script.title || "") +
            "&framework=" + encodeURIComponent(script.framework || script.title || "Prepared talk") +
            '">Record a take</a>' +
        "</div>" +
      "</div>";
    document.body.appendChild(panel);
    document.body.classList.add("prepared-open");
    var audioEl = $("prepared-audio");
    if (audioEl && script.audioUrl) {
      var resolve = window.ContentSync && window.ContentSync.resolveScriptAudio
        ? window.ContentSync.resolveScriptAudio(script)
        : Promise.resolve(script.audioUrl);
      resolve.then(function (url) { if (url) audioEl.src = url; }).catch(function () {
        audioEl.src = script.audioUrl;
      });
    }
    $("prepared-close").addEventListener("click", closeScriptToLesson);
    $("prepared-hide").addEventListener("click", function () {
      var notesEl = $("prepared-notes");
      if (notesEl) notesEl.hidden = !notesEl.hidden;
      $("prepared-hide").textContent = notesEl && notesEl.hidden ? "Show notes" : "Hide notes and improvise";
    });
  }

  /* ---------- Top-level routing: Speaking (default) | Stories ---------- */

  function currentRoute() {
    if (window.ScriptsCore && window.ScriptsCore.parseRoute) {
      return window.ScriptsCore.parseRoute(location.hash);
    }
    var m = window.Karaoke ? window.Karaoke.appMode(location.hash) : "speaking";
    return { mode: m, view: m === "stories" ? "list" : "home", slug: "", scriptId: "" };
  }

  function setModeButton(mode) {
    document.querySelectorAll("[data-mode]").forEach(function (btn) {
      var on = btn.getAttribute("data-mode") === mode;
      if (on) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
  }

  function applyRoute() {
    var route = currentRoute();
    var isStories = route.mode === "stories";
    var isScript = route.mode === "script";

    document.body.classList.toggle("is-speaking", !isStories);
    document.body.classList.toggle("is-stories", isStories);

    var speakRoot = $("speaking-root");
    if (speakRoot) speakRoot.hidden = isStories;

    setModeButton(isStories ? "stories" : "speaking");

    var titleEl = $("app-title");
    if (titleEl) titleEl.textContent = "Speaking";
    var metaEl = $("header-meta");
    if (isStories && metaEl) metaEl.textContent = "";

    if (isStories) {
      if (window.SpeakingVoice && window.SpeakingVoice.stop) window.SpeakingVoice.stop();
      if (window.KaraokeView) window.KaraokeView.close();
      if (window.FilmStudy) window.FilmStudy.close();
      if (window.TeleprompterView && window.TeleprompterView.isOpen()) window.TeleprompterView.close(true);
      var prepared = document.getElementById("prepared-talk");
      if (prepared) prepared.remove();
      document.body.classList.remove("prepared-open");
      document.title = "Stories · Speaking";
      if (window.WikiStoriesView) window.WikiStoriesView.show();
      return;
    }

    if (window.WikiStoriesView) window.WikiStoriesView.hide();
    if (isScript) {
      document.title = "Script · Speaking";
      if (speakRoot) speakRoot.hidden = false;
      openScriptById(route.scriptId);
      return;
    }
    if (window.TeleprompterView && window.TeleprompterView.isOpen()) {
      window.TeleprompterView.close(true);
    }
    var leftover = document.getElementById("prepared-talk");
    if (leftover) leftover.remove();
    document.body.classList.remove("prepared-open");
    if (window.SpeakingApp) window.SpeakingApp.route();
  }

  function setupNavigation() {
    document.querySelectorAll("[data-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var mode = btn.getAttribute("data-mode");
        if (mode === "stories") {
          clearScriptReturn();
          if (location.hash !== "#stories") location.hash = "#stories";
          else applyRoute();
          return;
        }
        if (window.SpeakingApp && window.SpeakingApp.closePromptPractice) {
          window.SpeakingApp.closePromptPractice(true);
        }
        if (location.hash && location.hash !== "#speak") {
          history.pushState(null, "", location.pathname + location.search + "#speak");
        }
        applyRoute();
      });
    });

    window.addEventListener("hashchange", applyRoute);
    window.addEventListener("popstate", applyRoute);
  }

  function boot() {
    var cfg = window.GhSync && window.GhSync.readConfig ? window.GhSync.readConfig() : null;
    var progressPromise = cfg && window.GhSync.fetchJson
      ? window.GhSync.fetchJson(cfg, APP).catch(function () { return null; })
      : Promise.resolve(null);

    var compassPromise = window.CompassBridge && window.CompassBridge.fetchCompass
      ? window.CompassBridge.fetchCompass(cfg, {
          demo: demoOn(),
          ghSync: window.GhSync || null,
        })
      : Promise.resolve(null);

    var deepLink = window.CompassBridge && window.CompassBridge.parseDeepLink
      ? window.CompassBridge.parseDeepLink(window.location.search)
      : null;

    Promise.all([progressPromise, compassPromise]).then(function (pair) {
      var progressData = pair[0];
      var compassData = pair[1];
      applyRemoteProgress(progressData);

      compassPrompts = window.CompassBridge && window.CompassBridge.normalizePrompts
        ? window.CompassBridge.normalizePrompts(compassData)
        : [];
      compassLoaded = true;

      if (window.SpeakingApp && window.SpeakingApp.setCompassPrompts) {
        window.SpeakingApp.setCompassPrompts(compassPrompts, compassLoaded);
      }

      if (deepLink && window.CompassBridge && window.CompassBridge.resolveDeepLinkPrompt) {
        var target = window.CompassBridge.resolveDeepLinkPrompt(deepLink, compassData);
        if (target && window.SpeakingApp && window.SpeakingApp.openPromptPractice) {
          if (currentRoute().mode === "stories" || currentRoute().mode === "script") {
            history.replaceState(null, "", location.pathname + location.search + "#speak");
          }
          document.body.classList.add("is-speaking");
          document.body.classList.remove("is-stories");
          if ($("speaking-root")) $("speaking-root").hidden = false;
          if (window.WikiStoriesView) window.WikiStoriesView.hide();
          setModeButton("speaking");
          window.SpeakingApp.openPromptPractice(target, { fromDeepLink: true });
          return;
        }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    setupNavigation();
    window.addEventListener("storage", function (e) {
      if (e && e.key === "dong-ui-theme") {
        if (window.DongUI && typeof window.DongUI.initTheme === "function") {
          window.DongUI.initTheme();
        } else {
          var v = e.newValue;
          var dark = v === "dark" || (v !== "light" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
          document.documentElement.classList.toggle("dark", dark);
        }
      }
    });
    applyRoute();
    boot();
  });
})();
