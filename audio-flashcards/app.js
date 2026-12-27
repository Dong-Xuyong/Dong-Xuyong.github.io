/**
 * Speaking-first shell for /audio-flashcards/ with 2-way navigation:
 *   Speaking (default: /audio-flashcards/, #speak, #speak/session/<slug>)
 *   Scripts  (#scripts, #scripts/<id>)
 *
 * Syncs practice progress (SRS + daily journey events) to progress-sync/audio-flashcards.json.
 * Reads progress-sync/compass.json strictly read-only (never writes to compass.json).
 */
(function () {
  "use strict";

  var APP = "audio-flashcards";
  var scriptsPack = null;
  var activeCategory = "all";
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

  function setScriptsStatus(text) {
    var el = $("scripts-status");
    if (el) el.textContent = text || "";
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
    renderScriptsList();
  }

  window.SpeakingProgress = {
    logPractice: logPractice,
    isPracticedToday: isPracticedToday,
    practicedCountToday: practicedCountToday,
  };

  /* ---------- Scripts tab & Teleprompter ---------- */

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

  function renderCategoryChips() {
    var box = $("scripts-cats");
    if (!box || !scriptsPack) return;
    var cats = Array.isArray(scriptsPack.categories) ? scriptsPack.categories : [];
    var allCount = Array.isArray(scriptsPack.scripts) ? scriptsPack.scripts.length : 0;
    var items = [{ id: "all", name: "All", emoji: "", count: allCount }].concat(
      cats.map(function (c) {
        return {
          id: c.id,
          name: c.name,
          emoji: c.emoji || "",
          count: window.ScriptsCore.filterScripts(scriptsPack.scripts, c.id).length,
        };
      })
    );

    box.innerHTML = items.map(function (item) {
      var active = item.id === activeCategory;
      var label = (item.emoji ? item.emoji + " " : "") + item.name;
      return '<button type="button" class="ui-chip sp-cat-chip' + (active ? " is-on" : "") +
        '" role="tab" aria-selected="' + (active ? "true" : "false") +
        '" data-script-cat="' + esc(item.id) + '">' +
        '<span>' + esc(label) + '</span><span class="sp-cat-count">' + item.count + "</span></button>";
    }).join("");
  }

  function renderScriptsList() {
    var list = $("scripts-list");
    if (!list || !scriptsPack || !window.ScriptsCore) return;
    var c = window.ScriptsCore;
    var visible = c.filterScripts(scriptsPack.scripts, activeCategory);
    setScriptsStatus(visible.length + (visible.length === 1 ? " script" : " scripts"));

    if (!visible.length) {
      list.innerHTML = '<li class="ui-card dx-card sp-empty">No scripts in this category.</li>';
      return;
    }

    list.innerHTML = visible.map(function (script) {
      var practiced = isPracticedToday(script.id);
      var cat = c.categoryMeta(scriptsPack.categories, script.categoryId);
      var voiceName = c.voiceDisplayName(script.voice);
      return (
        '<li>' +
          '<button type="button" class="ui-card dx-card sp-script-card" data-open-script="' + esc(script.id) + '">' +
            '<div class="sp-script-top">' +
              '<div class="sp-script-badges">' +
                '<span class="sp-badge sp-badge--lang">' + esc(c.langBadge(script.lang)) + "</span>" +
                '<span class="sp-badge sp-badge--dur">' + esc(c.formatDuration(script.durationSec)) + "</span>" +
                (script.dial ? '<span class="sp-badge sp-badge--dial">' + esc(script.dial) + "</span>" : "") +
                (script.framework ? '<span class="sp-badge">' + esc(script.framework) + "</span>" : "") +
              "</div>" +
              (practiced ? '<span class="sp-badge sp-badge--done">Practiced ✓</span>' : "") +
            "</div>" +
            '<h2 class="sp-script-title">' + esc(script.title) + "</h2>" +
            '<p class="sp-script-note">' + esc(script.coachNote || "") + "</p>" +
            '<div class="sp-script-foot">' +
              '<span class="sp-script-cat">' + esc(cat ? ((cat.emoji ? cat.emoji + " " : "") + cat.name) : "") + "</span>" +
              '<span class="sp-script-voice">' + esc(window.PathCore && window.PathCore.isVocalDrill(script) ? (voiceName ? "▶ " + voiceName : "Open teleprompter →") : "Notes → improvise") + "</span>" +
            "</div>" +
          "</button>" +
        "</li>"
      );
    }).join("");
  }

  function openScriptById(scriptId, updateHash) {
    loadScriptsPack().then(function (pack) {
      var script = window.ScriptsCore && window.ScriptsCore.findScript(pack.scripts, scriptId);
      if (!script) return;
      if (updateHash) {
        var targetHash = "#scripts/" + encodeURIComponent(script.id);
        if (location.hash !== targetHash) {
          history.pushState(null, "", location.pathname + location.search + targetHash);
        }
      }
      if (window.KaraokeView) window.KaraokeView.close();
      if (window.FilmStudy) window.FilmStudy.close();
      var vocal = window.PathCore && window.PathCore.isVocalDrill
        ? window.PathCore.isVocalDrill(script)
        : script.categoryId === "vocal-drills";
      if (vocal && window.TeleprompterView) {
        window.TeleprompterView.open(script, {
          onPractice: function () {
            renderScriptsList();
          },
          onClose: function () {
            if (location.hash.indexOf("#scripts/") === 0) {
              history.replaceState(null, "", location.pathname + location.search + "#scripts");
            }
          },
        });
      } else {
        openPreparedTalk(script);
      }
    }).catch(function () {
      setScriptsStatus("Could not load scripts");
    });
  }

  function openPreparedTalk(script) {
    var root = $("scripts-root");
    if (!root || !script) return;
    var notes = (script.lines || []).map(function (line) {
      var clean = window.ScriptsCore ? window.ScriptsCore.stripCuesForSpeech(line) : line;
      return "<li>" + esc(clean) + "</li>";
    }).join("");
    var existing = document.getElementById("prepared-talk");
    if (existing) existing.remove();
    var panel = document.createElement("div");
    panel.id = "prepared-talk";
    panel.className = "prepared-talk ui-card dx-card";
    panel.innerHTML =
      '<button type="button" class="mini-btn mini-btn--ghost" id="prepared-close">← Scripts</button>' +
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
      "</div>";
    root.appendChild(panel);
    var audioEl = $("prepared-audio");
    if (audioEl && script.audioUrl) {
      var resolve = window.ContentSync && window.ContentSync.resolveScriptAudio
        ? window.ContentSync.resolveScriptAudio(script)
        : Promise.resolve(script.audioUrl);
      resolve.then(function (url) { if (url) audioEl.src = url; }).catch(function () {
        audioEl.src = script.audioUrl;
      });
    }
    var list = $("scripts-list");
    var head = root.querySelector(".sp-scripts-head");
    if (list) list.hidden = true;
    if (head) head.hidden = true;
    $("prepared-close").addEventListener("click", function () {
      panel.remove();
      if (list) list.hidden = false;
      if (head) head.hidden = false;
      history.replaceState(null, "", location.pathname + location.search + "#scripts");
    });
    $("prepared-hide").addEventListener("click", function () {
      var notesEl = $("prepared-notes");
      if (notesEl) notesEl.hidden = !notesEl.hidden;
      $("prepared-hide").textContent = notesEl && notesEl.hidden ? "Show notes" : "Hide notes and improvise";
    });
  }

  function showScriptsView(scriptId) {
    loadScriptsPack().then(function () {
      renderCategoryChips();
      renderScriptsList();
      if (scriptId) openScriptById(scriptId, false);
    }).catch(function () {
      setScriptsStatus("Could not load scripts");
    });
  }

  /* ---------- Top-level routing: Speaking (default) | Scripts ---------- */

  function currentRoute() {
    if (window.ScriptsCore && window.ScriptsCore.parseRoute) {
      return window.ScriptsCore.parseRoute(location.hash);
    }
    var m = window.Karaoke ? window.Karaoke.appMode(location.hash) : "speaking";
    return { mode: m, view: m === "scripts" ? "list" : "home", slug: "", scriptId: "" };
  }

  function applyRoute() {
    var route = currentRoute();
    var isScripts = route.mode === "scripts";

    document.body.classList.toggle("is-speaking", !isScripts);
    document.body.classList.toggle("is-scripts", isScripts);

    var speakRoot = $("speaking-root");
    var scriptsRoot = $("scripts-root");
    if (speakRoot) speakRoot.hidden = isScripts;
    if (scriptsRoot) scriptsRoot.hidden = !isScripts;

    document.querySelectorAll("[data-mode]").forEach(function (btn) {
      var on = btn.getAttribute("data-mode") === route.mode;
      if (on) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });

    var titleEl = $("app-title");
    if (titleEl) titleEl.textContent = "Speaking";
    var metaEl = $("header-meta");
    if (isScripts && metaEl) metaEl.textContent = "";

    if (isScripts) {
      if (window.SpeakingVoice && window.SpeakingVoice.stop) window.SpeakingVoice.stop();
      if (window.KaraokeView) window.KaraokeView.close();
      if (window.FilmStudy) window.FilmStudy.close();
      document.title = "Scripts · Speaking";
      showScriptsView(route.scriptId);
      if (!route.scriptId && window.TeleprompterView && window.TeleprompterView.isOpen()) {
        window.TeleprompterView.close(true);
      }
      if (!route.scriptId) {
        var prepared = document.getElementById("prepared-talk");
        if (prepared) prepared.remove();
        var listEl = $("scripts-list");
        var headEl = document.querySelector("#scripts-root .sp-scripts-head");
        if (listEl) listEl.hidden = false;
        if (headEl) headEl.hidden = false;
      }
    } else {
      if (window.TeleprompterView && window.TeleprompterView.isOpen()) {
        window.TeleprompterView.close(true);
      }
      if (window.SpeakingApp) window.SpeakingApp.route();
    }
  }

  function setupNavigation() {
    document.querySelectorAll("[data-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var mode = btn.getAttribute("data-mode");
        if (mode === "scripts") {
          if (location.hash !== "#scripts") {
            location.hash = "#scripts";
          } else {
            applyRoute();
          }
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

    var catsEl = $("scripts-cats");
    if (catsEl) {
      catsEl.addEventListener("click", function (ev) {
        var chip = ev.target.closest("[data-script-cat]");
        if (!chip) return;
        activeCategory = chip.getAttribute("data-script-cat") || "all";
        renderCategoryChips();
        renderScriptsList();
      });
    }

    var listEl = $("scripts-list");
    if (listEl) {
      listEl.addEventListener("click", function (ev) {
        var card = ev.target.closest("[data-open-script]");
        if (!card) return;
        var id = card.getAttribute("data-open-script");
        if (id) openScriptById(id, true);
      });
    }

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

    // Preload scripts in background so switching tabs is instant
    loadScriptsPack().then(function () {
      if (currentRoute().mode === "scripts") {
        renderCategoryChips();
        renderScriptsList();
      }
    }).catch(function () { /* handled when Scripts tab opens */ });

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
          if (currentRoute().mode === "scripts") {
            history.replaceState(null, "", location.pathname + location.search + "#speak");
          }
          document.body.classList.add("is-speaking");
          document.body.classList.remove("is-scripts");
          if ($("speaking-root")) $("speaking-root").hidden = false;
          if ($("scripts-root")) $("scripts-root").hidden = true;
          document.querySelectorAll("[data-mode]").forEach(function (b) {
            var on = b.getAttribute("data-mode") === "speaking";
            if (on) b.setAttribute("aria-current", "page");
            else b.removeAttribute("aria-current");
          });
          window.SpeakingApp.openPromptPractice(target, { fromDeepLink: true });
          return;
        }
      }

      if (currentRoute().mode === "scripts") {
        renderScriptsList();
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
