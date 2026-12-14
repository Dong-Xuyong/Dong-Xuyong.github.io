/**
 * Audio Flashcards. Practice flow matches Mandarin: goal 20, SM-2,
 * Study more (10) after the goal, deck picker, tap to reveal.
 * Progress uses GhSync (dong-gh-sync) when a token is already stored.
 * Decks ship in data/ and are refreshed from progress-sync when connected.
 */
(function () {
  "use strict";

  var APP = "audio-flashcards";
  var API = "https://api.github.com/repos/";
  var session = {
    active: false,
    mode: "goal",
    reviewsAtStart: 0,
    deckSlug: "",
    queue: [],
    index: 0,
    again: {},
    blocked: {},
    revealed: false,
  };
  var library = { index: null, decks: {}, cards: [] };

  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function clock(sec) {
    var s = sec < 0 ? 0 : sec;
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  function setStatus(text) {
    var el = $("sync-status");
    if (el) el.textContent = text || "";
  }

  function fromBase64(b64) {
    return decodeURIComponent(escape(atob(String(b64).replace(/\s/g, ""))));
  }

  function ghGet(cfg, path) {
    return fetch(API + cfg.repo + "/" + path, {
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + cfg.token,
        Accept: "application/vnd.github+json",
      },
    }).then(function (res) {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("GitHub " + res.status);
      return res.json();
    }).then(function (file) {
      if (!file) return null;
      if (file.content && file.encoding !== "none") return JSON.parse(fromBase64(file.content));
      if (!file.sha) return null;
      return fetch(API + cfg.repo + "/git/blobs/" + file.sha, {
        headers: {
          Authorization: "Bearer " + cfg.token,
          Accept: "application/vnd.github+json",
        },
      }).then(function (res) { return res.json(); }).then(function (blob) {
        if (!blob || !blob.content) throw new Error("Empty blob");
        return JSON.parse(fromBase64(blob.content));
      });
    });
  }

  function fetchJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function bundledIndex() {
    return fetchJson("data/index.json");
  }

  function loadIndexAndDecks(cfg) {
    var indexPromise = cfg
      ? ghGet(cfg, "contents/audio-flashcards/index.json").then(function (remote) {
          return remote && remote.decks ? remote : bundledIndex();
        })
      : bundledIndex();
    return indexPromise.then(function (index) {
      var rows = index && Array.isArray(index.decks) ? index.decks : [];
      return Promise.all(rows.map(function (row) {
        var path = row.path || ("audio-flashcards/decks/" + row.slug + ".json");
        var local = "data/decks/" + row.slug + ".json";
        var read = cfg ? ghGet(cfg, "contents/" + path).catch(function () { return null; }) : Promise.resolve(null);
        return read.then(function (remote) {
          if (remote && Array.isArray(remote.cards)) return remote;
          return fetchJson(local);
        });
      })).then(function (decks) {
        library.index = index;
        library.decks = {};
        library.cards = [];
        decks.forEach(function (deck) {
          if (!deck || !deck.slug) return;
          library.decks[deck.slug] = deck;
          (deck.cards || []).forEach(function (card) {
            card.deckSlug = deck.slug;
            card.deckTitle = deck.title;
            library.cards.push(card);
          });
        });
        return library;
      });
    });
  }

  function pool() {
    if (!session.deckSlug) return library.cards.slice();
    return library.cards.filter(function (card) { return card.deckSlug === session.deckSlug; });
  }

  function duePool(cards) {
    var now = Date.now();
    var ahead = {};
    var i;
    for (i = session.index; i < session.queue.length; i++) {
      if (session.queue[i]) ahead[session.queue[i].id] = true;
    }
    var fresh = [];
    var replay = [];
    cards.forEach(function (card) {
      if (!card || ahead[card.id]) return;
      if (session.again[card.id]) {
        replay.push(card);
        return;
      }
      if (session.blocked[card.id]) return;
      var row = window.SRS.getCardState(card.id);
      if (!row || typeof row.due !== "number" || row.due <= now) fresh.push(card);
    });
    return fresh.length ? fresh : replay;
  }

  function topUp() {
    var need = window.AudioSession.reviewsNeeded({
      mode: session.mode,
      reviewedToday: window.Daily.reviewedToday(),
      reviewsAtStart: session.reviewsAtStart,
      extraTarget: window.AudioSession.EXTRA,
    });
    var have = session.queue.length - session.index;
    if (have < 0) have = 0;
    var missing = need - have;
    if (missing <= 0) return 0;
    var more = duePool(pool());
    var added = 0;
    for (var i = 0; i < more.length && added < missing; i++) {
      session.queue.push(more[i]);
      added += 1;
    }
    return added;
  }

  function otherDecksAvailable() {
    if (!session.deckSlug) return false;
    var saved = session.deckSlug;
    session.deckSlug = "";
    var any = duePool(pool()).length > 0;
    session.deckSlug = saved;
    return any;
  }

  function stepNow() {
    return window.AudioSession.continueAfterAdvance({
      mode: session.mode,
      reviewedToday: window.Daily.reviewedToday(),
      reviewsAtStart: session.reviewsAtStart,
      extraTarget: window.AudioSession.EXTRA,
      index: session.index,
      queueLength: session.queue.length,
      available: duePool(pool()).length,
      canWiden: !!session.deckSlug && otherDecksAvailable(),
    });
  }

  function show(id, on) {
    var el = $(id);
    if (el) el.hidden = !on;
  }

  function paintHome() {
    var reviewed = window.Daily.reviewedToday();
    var ring = window.Daily.ringDisplay(reviewed);
    var value = $("goal-ring-value");
    if (value) {
      value.style.strokeDasharray = String(ring.circ);
      value.style.strokeDashoffset = String(ring.offset);
    }
    var count = $("goal-count");
    if (count) count.textContent = ring.label;
    var goalRing = $("goal-ring");
    if (goalRing) {
      goalRing.classList.toggle("is-complete", ring.complete);
      goalRing.setAttribute("aria-label", ring.shown + " of " + ring.goal + " cards reviewed today");
    }
    var extra = $("goal-extra");
    if (extra) {
      extra.hidden = ring.extra <= 0;
      extra.textContent = ring.extra > 0 ? "+" + ring.extra + " extra" : "";
    }
    var streak = $("practice-streak");
    var n = window.Daily.streak();
    if (streak) streak.textContent = n ? "🔥 " + n + " day streak" : "🔥 Streak starts when you finish 20";
    var lead = $("study-lead");
    var left = Math.max(0, 20 - reviewed);
    if (lead) {
      if (reviewed >= 20) lead.textContent = "Today's 20 are done.";
      else if (left === 1) lead.textContent = "1 card left in today's 20.";
      else lead.textContent = left + " cards left in today's 20.";
    }
    var meta = $("study-start-meta");
    if (meta) meta.textContent = Math.min(reviewed, 20) + "/20 today";
    var done = reviewed >= 20;
    show("study-start", !done);
    show("practice-done", done);
    show("study-more", done);
    show("study-more-card", done);
  }

  function paintProgress() {
    var reviewed = window.Daily.reviewedToday();
    var label;
    var shown;
    var max;
    if (session.mode === "extra") {
      var done = reviewed - session.reviewsAtStart;
      if (done < 0) done = 0;
      max = window.AudioSession.EXTRA;
      if (done > max) done = max;
      shown = done;
      label = "Extra " + done + "/" + max;
    } else {
      max = 20;
      shown = reviewed > 20 ? 20 : reviewed;
      label = shown + "/20";
    }
    var text = $("study-progress");
    if (text) text.textContent = label;
    var fill = $("study-progress-fill");
    if (fill) fill.style.width = (max ? Math.round((shown / max) * 100) : 0) + "%";
    var bar = document.querySelector("#study-session .progress-track");
    if (bar) {
      bar.setAttribute("aria-valuemax", String(max));
      bar.setAttribute("aria-valuenow", String(shown));
      bar.setAttribute("aria-valuetext", label);
    }
  }

  function currentCard() {
    if (session.index < 0 || session.index >= session.queue.length) return null;
    return session.queue[session.index];
  }

  function renderCard() {
    var card = currentCard();
    var face = $("flashcard");
    if (!face || !card) return;
    session.revealed = false;
    var source = card.source || {};
    face.innerHTML =
      '<p class="flashcard-q">' + esc(card.question) + "</p>" +
      '<div id="flashcard-back" hidden>' +
      '<p class="flashcard-a">' + esc(card.answer) + "</p>" +
      '<p class="flashcard-source">' + esc(source.videoTitle || card.deckTitle || "") +
      "<br>" +
      (source.atUrl
        ? '<a href="' + esc(source.atUrl) + '" target="_blank" rel="noopener">Open at ' + esc(clock(card.startSec)) + "</a>"
        : "") +
      "</p></div>";
    show("btn-reveal", true);
    show("study-actions", false);
    show("study-widen", false);
    paintProgress();
  }

  function reveal() {
    var back = $("flashcard-back");
    if (back) back.hidden = false;
    session.revealed = true;
    show("btn-reveal", false);
    show("study-actions", true);
  }

  function enterSession() {
    show("study-idle", false);
    show("view-decks", false);
    show("study-session", true);
    renderCard();
  }

  function leaveSession() {
    session.active = false;
    show("study-session", false);
    show("study-widen", false);
    show("study-idle", true);
    paintHome();
    fillDeckSelect();
  }

  function finishGoal() {
    leaveSession();
  }

  function finishShort() {
    leaveSession();
    var lead = $("study-lead");
    var left = Math.max(0, 20 - window.Daily.reviewedToday());
    if (lead && left > 0) {
      lead.textContent = "No more cards are due. " + left + " still to go for today's 20.";
    }
  }

  function showWiden() {
    session.active = true;
    var text = $("study-widen-text");
    var deck = library.decks[session.deckSlug];
    var name = deck ? deck.title : "this deck";
    var left = duePool(pool()).length;
    var still = Math.max(0, 20 - window.Daily.reviewedToday());
    if (text) {
      text.textContent = left > 0
        ? "Only " + left + " cards left in " + name + ". Continue with all decks?"
        : name + " is finished. " + still + " still to go for today's 20. Continue with all decks?";
    }
    show("flashcard", false);
    show("btn-reveal", false);
    show("study-actions", false);
    show("study-widen", true);
    show("study-idle", false);
    show("study-session", true);
    paintProgress();
  }

  function advance() {
    var step = stepNow();
    if (step === "goal") return finishGoal();
    if (step === "card") return renderCard();
    if (step === "topup") {
      if (topUp() > 0 && session.index < session.queue.length) return renderCard();
      return finishShort();
    }
    if (step === "widen") return showWiden();
    return finishShort();
  }

  function begin(mode) {
    session.mode = mode === "extra" ? "extra" : "goal";
    session.reviewsAtStart = window.Daily.reviewedToday();
    session.queue = [];
    session.index = 0;
    session.again = {};
    session.blocked = {};
    session.active = true;
    if (session.mode === "goal" && window.Daily.reviewedToday() >= 20) {
      session.active = false;
      paintHome();
      return;
    }
    topUp();
    if (!session.queue.length) {
      session.active = false;
      if (session.deckSlug && otherDecksAvailable()) return showWiden();
      finishShort();
      return;
    }
    enterSession();
  }

  function rate(rating) {
    if (!session.active || !session.revealed) return;
    var card = currentCard();
    if (!card) return;
    try {
      window.SRS.review(card.id, rating);
    } catch (err) {
      return;
    }
    if (rating === "again") {
      session.again[card.id] = true;
      delete session.blocked[card.id];
    } else {
      session.blocked[card.id] = true;
      delete session.again[card.id];
    }
    window.Daily.logStudy(1);
    session.index += 1;
    scheduleSave();
    advance();
  }

  function acceptWiden() {
    session.deckSlug = "";
    var select = $("deck-select");
    if (select) select.value = "";
    show("study-widen", false);
    show("flashcard", true);
    if (topUp() > 0 && session.index < session.queue.length) return renderCard();
    finishShort();
  }

  function fillDeckSelect() {
    var select = $("deck-select");
    if (!select || !library.index) return;
    var current = select.value;
    select.innerHTML = '<option value="">All decks</option>';
    library.index.decks.forEach(function (row) {
      var opt = document.createElement("option");
      opt.value = row.slug;
      opt.textContent = row.title + " · " + row.cardCount;
      select.appendChild(opt);
    });
    select.value = current;
  }

  function renderDeckList() {
    var list = $("deck-list");
    if (!list || !library.index) return;
    list.innerHTML = "";
    library.index.decks.forEach(function (row) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = "<strong>" + esc(row.title) + "</strong><span>" + esc(String(row.cardCount)) + " cards</span>";
      btn.addEventListener("click", function () {
        session.deckSlug = row.slug;
        var select = $("deck-select");
        if (select) select.value = row.slug;
        showTab("practice");
      });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function showTab(name) {
    var practice = name !== "decks";
    show("view-practice", practice);
    show("view-decks", !practice);
    document.querySelectorAll("[data-tab]").forEach(function (btn) {
      var on = btn.getAttribute("data-tab") === (practice ? "practice" : "decks");
      if (on) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
  }

  function applyRemoteProgress(data) {
    if (!data || typeof data !== "object") return;
    var localSrs = window.SRS.load();
    var remoteSrs = data.srs && typeof data.srs === "object" ? data.srs : {};
    Object.keys(remoteSrs).forEach(function (id) {
      var remote = remoteSrs[id];
      var local = localSrs[id];
      if (!local || numLast(remote) >= numLast(local)) localSrs[id] = remote;
    });
    window.SRS.save(localSrs);
    var journey = window.Daily.loadJourney();
    var events = (data.journey && data.journey.events) || [];
    events.forEach(function (ev) {
      if (!ev || ev.type !== "study" || !ev.date) return;
      var kept = false;
      journey.events.forEach(function (row) {
        if (row && row.type === "study" && row.date === ev.date) {
          if ((ev.count || 0) > (row.count || 0)) row.count = ev.count;
          kept = true;
        }
      });
      if (!kept) journey.events.push({ date: ev.date, type: "study", count: ev.count || 1 });
    });
    window.Daily.saveJourney(journey);
  }

  function numLast(card) {
    return card && typeof card.last === "number" ? card.last : 0;
  }

  function mergeJourney(a, b) {
    var map = {};
    [a, b].forEach(function (journey) {
      var events = journey && journey.events ? journey.events : [];
      events.forEach(function (ev) {
        if (!ev || ev.type !== "study" || !ev.date) return;
        var count = ev.count > 0 ? ev.count : 1;
        if (!map[ev.date] || count > map[ev.date]) map[ev.date] = count;
      });
    });
    return {
      events: Object.keys(map).sort().map(function (date) {
        return { date: date, type: "study", count: map[date] };
      }),
    };
  }

  function snapshot() {
    return {
      app: APP,
      version: 1,
      updatedAt: window.Daily.lisbonStamp(new Date()),
      srs: window.SRS.load(),
      journey: window.Daily.loadJourney(),
      game: window.Daily.loadGame(),
    };
  }

  var saveTimer = 0;
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = 0;
      var cfg = window.GhSync && window.GhSync.readConfig ? window.GhSync.readConfig() : null;
      if (!cfg || !window.GhSync.updateJson) return;
      setStatus("Saving…");
      window.GhSync.updateJson(cfg, APP, function (latest) {
        var next = snapshot();
        if (latest && typeof latest === "object") {
          var merged = {
            app: APP,
            version: 1,
            updatedAt: next.updatedAt,
            srs: Object.assign({}, latest.srs || {}, next.srs || {}),
            journey: mergeJourney(latest.journey, next.journey),
            game: next.game || latest.game || {},
          };
          Object.keys(latest.srs || {}).forEach(function (id) {
            if (numLast(latest.srs[id]) > numLast(merged.srs[id])) merged.srs[id] = latest.srs[id];
          });
          return merged;
        }
        return next;
      }).then(function () {
        setStatus("Saved");
      }).catch(function () {
        setStatus("Saved on this phone");
      });
    }, 1200);
  }

  function boot() {
    var cfg = window.GhSync && window.GhSync.readConfig ? window.GhSync.readConfig() : null;
    setStatus(cfg ? "Loading decks…" : "Loading decks on this phone…");
    var progress = cfg && window.GhSync.fetchJson
      ? window.GhSync.fetchJson(cfg, APP).catch(function () { return null; })
      : Promise.resolve(null);
    progress.then(function (data) {
      applyRemoteProgress(data);
      return loadIndexAndDecks(cfg);
    }).then(function () {
      fillDeckSelect();
      renderDeckList();
      paintHome();
      setStatus(library.cards.length + " cards");
    }).catch(function (err) {
      setStatus(err && err.message ? err.message : "Could not load decks");
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("deck-select").addEventListener("change", function (e) {
      session.deckSlug = e.target.value || "";
    });
    $("study-start").addEventListener("click", function () { begin("goal"); });
    document.querySelectorAll("[data-study-more]").forEach(function (btn) {
      btn.addEventListener("click", function () { begin("extra"); });
    });
    $("btn-reveal").addEventListener("click", reveal);
    $("flashcard").addEventListener("click", function (e) {
      if (e.target.closest("a")) return;
      if (!session.revealed) reveal();
    });
    $("flashcard").addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!session.revealed) reveal();
      }
    });
    document.querySelectorAll("[data-rate]").forEach(function (btn) {
      btn.addEventListener("click", function () { rate(btn.getAttribute("data-rate")); });
    });
    $("study-widen-yes").addEventListener("click", acceptWiden);
    $("study-widen-no").addEventListener("click", function () { finishShort(); });
    $("session-exit").addEventListener("click", leaveSession);
    document.querySelectorAll("[data-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () { showTab(btn.getAttribute("data-tab")); });
    });
    boot();
  });
})();
