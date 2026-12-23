/**
 * Audio Flashcards. Practice flow matches Mandarin: goal 20, SM-2,
 * Study more (10) after the goal, deck picker, tap to reveal.
 * Progress uses GhSync (dong-gh-sync) when a token is already stored.
 * Decks ship in data/ and are refreshed from progress-sync when connected.
 * Optional story overlays use that same refresh path, then data/stories/.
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
    pinned: false,
    queue: [],
    index: 0,
    again: {},
    blocked: {},
    revealed: false,
  };
  var library = { index: null, decks: {}, cards: [], stories: {} };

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

  function scopeDeck() {
    return session.pinned ? session.deckSlug : "";
  }

  function reviewedNow() {
    return window.Daily.reviewedToday(new Date(), scopeDeck());
  }

  function countedToday(id) {
    var journey = window.Daily.loadJourney();
    var day = window.Daily.lisbonDay(new Date());
    var want = scopeDeck();
    var events = journey && journey.events ? journey.events : [];
    var i;
    var j;
    for (i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.type !== "study" || ev.date !== day) continue;
      if ((ev.deck || "") !== want) continue;
      if (!Array.isArray(ev.cards)) continue;
      for (j = 0; j < ev.cards.length; j++) if (ev.cards[j] === id) return true;
    }
    return false;
  }

  function applyTitles() {
    if (document.body.classList.contains("is-speaking")) {
      var speakingTitle = $("app-title");
      if (speakingTitle) speakingTitle.textContent = "Speaking";
      var speakingStudy = $("study-title");
      if (speakingStudy) speakingStudy.textContent = "Speaking";
      document.title = "Speaking";
      return;
    }
    var title = session.pinned ? "AWS" : "Cards";
    var node = $("app-title");
    if (node) node.textContent = title;
    var study = $("study-title");
    if (study) study.textContent = title;
    document.title = title;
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
    function mergeIndex(remote, bundled) {
      if (!remote || !Array.isArray(remote.decks)) return bundled;
      if (!bundled || !Array.isArray(bundled.decks)) return remote;
      var seen = {};
      var decks = remote.decks.slice();
      decks.forEach(function (row) { if (row && row.slug) seen[row.slug] = true; });
      bundled.decks.forEach(function (row) {
        if (row && row.slug && !seen[row.slug]) decks.push(row);
      });
      var copy = Object.assign({}, remote);
      copy.decks = decks;
      return copy;
    }
    var indexPromise = cfg
      ? ghGet(cfg, "contents/audio-flashcards/index.json").then(function (remote) {
          return bundledIndex().then(function (bundled) {
            return mergeIndex(remote, bundled);
          });
        }).catch(function () { return bundledIndex(); })
      : bundledIndex();
    var compassPromise = window.CompassBridge && window.CompassBridge.fetchCompass
      ? window.CompassBridge.fetchCompass(cfg, {
          demo: /(?:\?|&)demo=1(?:&|$)/.test(window.location.search || ""),
          ghSync: window.GhSync || null,
        })
      : Promise.resolve(null);
    return Promise.all([indexPromise, compassPromise]).then(function (pair) {
      var index = pair[0];
      var compassData = pair[1];
      var rows = index && Array.isArray(index.decks) ? index.decks.slice() : [];
      return Promise.all(rows.map(function (row) {
        var path = row.path || ("audio-flashcards/decks/" + row.slug + ".json");
        var local = "data/decks/" + row.slug + ".json";
        var read = cfg ? ghGet(cfg, "contents/" + path).catch(function () { return null; }) : Promise.resolve(null);
        return read.then(function (remote) {
          if (remote && Array.isArray(remote.cards)) return remote;
          return fetchJson(local);
        });
      })).then(function (decks) {
        var nextIndex = Object.assign({}, index || {}, { decks: rows.slice() });
        library.index = nextIndex;
        library.decks = {};
        library.cards = [];
        var compassDeck = window.CompassBridge && window.CompassBridge.buildDeck
          ? window.CompassBridge.buildDeck(compassData)
          : null;
        if (compassDeck && compassDeck.cards.length) {
          library.index.decks.unshift({
            slug: compassDeck.slug,
            title: compassDeck.title,
            cardCount: compassDeck.cards.length,
            compass: true,
            pinned: !!compassDeck.pinnedPromptId,
          });
          library.decks[compassDeck.slug] = compassDeck;
          compassDeck.cards.forEach(function (card) {
            card.deckSlug = compassDeck.slug;
            card.deckTitle = compassDeck.title;
            library.cards.push(card);
          });
        }
        decks.forEach(function (deck) {
          if (!deck || !deck.slug) return;
          library.decks[deck.slug] = deck;
          (deck.cards || []).forEach(function (card) {
            card.deckSlug = deck.slug;
            card.deckTitle = deck.title;
            library.cards.push(card);
          });
        });
        library.stories = {};
        var slugs = Object.keys(library.decks).filter(function (s) {
          return !(window.CompassBridge && s === window.CompassBridge.DECK_SLUG);
        });
        if (!window.CardOverlay) return library;
        return Promise.all(slugs.map(function (slug) {
          return window.CardOverlay.fetchOverlay(slug, {
            cfg: cfg,
            ghGet: ghGet,
            fetchJson: fetchJson,
          }).then(function (overlay) {
            if (overlay) library.stories[slug] = overlay;
          });
        })).then(function () { return library; });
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
      var row = window.SRS.getCardState(card.id);
      if (row && row.known === true) return;
      if (countedToday(card.id)) return;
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
      reviewedToday: reviewedNow(),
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
      reviewedToday: reviewedNow(),
      reviewsAtStart: session.reviewsAtStart,
      extraTarget: window.AudioSession.EXTRA,
      index: session.index,
      queueLength: session.queue.length,
      available: duePool(pool()).length,
      canWiden: !!session.deckSlug && !session.pinned && otherDecksAvailable(),
    });
  }

  function show(id, on) {
    var el = $(id);
    if (el) el.hidden = !on;
  }

  function paintHome() {
    var reviewed = reviewedNow();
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
    var n = window.Daily.streak(new Date(), scopeDeck());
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
    var reviewed = reviewedNow();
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

  function overlayRow(card) {
    if (!card || !library.stories) return null;
    var deck = library.stories[card.deckSlug];
    if (!deck || !deck.cards) return null;
    var row = deck.cards[card.id];
    return row && typeof row === "object" ? row : null;
  }

  function speechOk() {
    return !!(window.speechSynthesis && typeof window.speechSynthesis.speak === "function");
  }

  var speakTimer = 0;
  function stopSpeech() {
    if (speakTimer) {
      clearTimeout(speakTimer);
      speakTimer = 0;
    }
    if (!speechOk()) return;
    try { window.speechSynthesis.cancel(); } catch (err) { /* already quiet */ }
  }

  function speak(text) {
    if (!speechOk() || !window.CardOverlay) return;
    var spoken = window.CardOverlay.stripSpeech(text);
    if (!spoken) return;
    stopSpeech();
    var utter = new SpeechSynthesisUtterance(spoken);
    utter.rate = window.CardOverlay.SPEECH_RATE;
    utter.lang = "en-US";
    var voice = window.CardOverlay.pickVoice(window.speechSynthesis.getVoices());
    if (voice) {
      utter.voice = voice;
      if (voice.lang) utter.lang = voice.lang;
    }
    speakTimer = setTimeout(function () {
      speakTimer = 0;
      try { window.speechSynthesis.speak(utter); } catch (err) { /* no voice available */ }
    }, 40);
  }

  function autoReadOn() {
    try { return localStorage.getItem(window.CardOverlay.AUTO_READ_KEY) === "1"; }
    catch (err) { return false; }
  }

  function setAutoRead(on) {
    try { localStorage.setItem(window.CardOverlay.AUTO_READ_KEY, on ? "1" : "0"); }
    catch (err) { /* private mode */ }
  }

  function readPart(which) {
    var card = currentCard();
    if (!card) return;
    if (which === "question") speak(card.question);
    else if (which === "answer") speak(card.answer);
    else if (which === "story" && window.CardOverlay) speak(window.CardOverlay.storySpeech(overlayRow(card)));
  }

  function highlighted(text, row) {
    var keys = row && Array.isArray(row.keywords) ? row.keywords : [];
    if (!window.CardOverlay) return esc(text);
    return window.CardOverlay.highlight(text, keys);
  }

  function speakButton(which, label) {
    if (!speechOk()) return "";
    return '<button type="button" class="speak-btn" data-speak="' + which + '" aria-label="' + label + '">🔊</button>';
  }

  function setStudying(on) {
    document.body.classList.toggle("is-studying", !!on);
  }

  function choiceHtml(card) {
    if (!Array.isArray(card.choices)) return "";
    return '<div class="choice-list">' + card.choices.map(function (text, i) {
      var letter = "abcd".charAt(i);
      return '<button type="button" class="choice" data-choice="' + letter + '">' +
        letter + ") " + esc(text) + "</button>";
    }).join("") + "</div>";
  }

  function sourceLink(card) {
    var source = card.source || {};
    var href = source.atUrl || source.videoUrl;
    if (!href) return "";
    var label = typeof card.startSec === "number" ? "Open at " + clock(card.startSec) : "Open video";
    return '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(label) + "</a>";
  }

  function renderCard() {
    stopSpeech();
    var card = currentCard();
    var face = $("flashcard");
    if (!face || !card) return;
    session.revealed = false;
    session.picked = "";
    var row = overlayRow(card);
    var pinChip = card.pinned ? '<span class="domain-chip domain-chip--pinned">Pinned</span>' : "";
    var chip = pinChip + (card.domain ? '<span class="domain-chip">' + esc(card.domain) + "</span>" : "");
    var emoji = row && row.emoji
      ? '<span class="card-emoji" aria-hidden="true">' + esc(row.emoji) + "</span>"
      : "";
    var story = window.CardOverlay
      ? window.CardOverlay.storySection(row, { speak: speechOk() })
      : "";
    face.innerHTML =
      '<div class="ux-swipe-label" aria-hidden="true"></div>' +
      '<div class="q-line">' + emoji +
      '<p class="flashcard-q">' + chip + highlighted(card.question, row) + "</p>" +
      speakButton("question", "Read question") +
      "</div>" +
      choiceHtml(card) +
      '<div id="flashcard-back" hidden>' +
      '<p id="answer-verdict" class="answer-verdict" hidden></p>' +
      '<div class="a-line"><p class="flashcard-a">' + highlighted(card.answer, row) + "</p>" +
      speakButton("answer", "Read answer") + "</div>" +
      story +
      '<p class="flashcard-source">' + esc((card.source && card.source.videoTitle) || card.deckTitle || "") +
      "<br>" + sourceLink(card) + "</p></div>";
    show("btn-reveal", true);
    show("study-actions", false);
    show("study-widen", false);
    paintProgress();
    if (autoReadOn()) speak(card.question);
    if (window.KaraokeView && KaraokeView.isOpen() && KaraokeView.kind() === "card") {
      KaraokeView.showCard(card, row, false);
    }
  }

  function reveal(picked) {
    var back = $("flashcard-back");
    if (back) back.hidden = false;
    session.revealed = true;
    if (picked) session.picked = picked;
    var card = currentCard();
    var verdict = $("answer-verdict");
    if (verdict && card && session.picked && card.correctChoice) {
      var right = session.picked === card.correctChoice;
      verdict.hidden = false;
      verdict.textContent = right ? "Right" : "Wrong";
      verdict.className = "answer-verdict " + (right ? "is-right" : "is-wrong");
    }
    document.querySelectorAll("#flashcard .choice").forEach(function (btn) {
      var letter = btn.getAttribute("data-choice");
      btn.disabled = true;
      if (card && letter === card.correctChoice) btn.classList.add("is-right");
      else if (letter && letter === session.picked) btn.classList.add("is-wrong");
    });
    show("btn-reveal", false);
    show("study-actions", true);
    if (autoReadOn() && card && !(window.KaraokeView && KaraokeView.isOpen())) speak(card.answer);
  }

  function enterSession() {
    setStudying(true);
    show("study-idle", false);
    show("view-decks", false);
    show("study-session", true);
    renderCard();
  }

  function leaveSession() {
    stopSpeech();
    if (window.KaraokeView) KaraokeView.close();
    session.active = false;
    setStudying(false);
    if (fullscreenOn) exitFullscreen();
    show("study-session", false);
    show("study-widen", false);
    show("study-idle", true);
    paintHome();
    fillDeckSelect();
    renderDeckList();
  }

  function finishGoal() {
    leaveSession();
  }

  function finishShort() {
    leaveSession();
    var lead = $("study-lead");
    var left = Math.max(0, 20 - reviewedNow());
    if (lead && left > 0) {
      lead.textContent = "No more cards are due. " + left + " still to go for today's 20.";
    }
  }

  function showWiden() {
    stopSpeech();
    setStudying(true);
    session.active = true;
    var text = $("study-widen-text");
    var deck = library.decks[session.deckSlug];
    var name = deck ? deck.title : "this deck";
    var left = duePool(pool()).length;
    var still = Math.max(0, 20 - reviewedNow());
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
    session.reviewsAtStart = reviewedNow();
    session.queue = [];
    session.index = 0;
    session.again = {};
    session.blocked = {};
    session.active = true;
    if (session.mode === "goal" && reviewedNow() >= 20) {
      session.active = false;
      paintHome();
      return;
    }
    topUp();
    if (!session.queue.length) {
      session.active = false;
      if (session.deckSlug && !session.pinned && otherDecksAvailable()) return showWiden();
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
    session.blocked[card.id] = true;
    delete session.again[card.id];
    window.Daily.logAnswer(card.id, new Date(), scopeDeck());
    session.index += 1;
    scheduleSave();
    advance();
  }

  function markKnown() {
    if (!session.active || !session.revealed) return;
    var card = currentCard();
    if (!card) return;
    window.SRS.markKnown(card.id);
    session.blocked[card.id] = true;
    delete session.again[card.id];
    window.Daily.logAnswer(card.id, new Date(), scopeDeck());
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
      var deck = library.decks[row.slug];
      var ids = deck && Array.isArray(deck.cards) ? deck.cards.map(function (c) { return c.id; }) : [];
      var due = ids.length && window.SRS && window.SRS.dueCards ? window.SRS.dueCards(ids).length : row.cardCount;
      var pillClass = due === 0 ? "deck-due-pill is-done" : "deck-due-pill";
      var pillText = due === 0 ? "Done ✓" : due + " due";
      var badge = row.compass
        ? '<span class="deck-badge--compass">' + (row.pinned ? "Pinned" : "Compass") + "</span>"
        : "";
      btn.type = "button";
      btn.setAttribute("data-deck-slug", row.slug);
      btn.innerHTML =
        '<div class="deck-item-copy"><strong>' + esc(row.title) + badge + "</strong><span>" +
        esc(String(row.cardCount)) + ' cards</span></div><span class="' + pillClass + '">' +
        esc(pillText) + "</span>";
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
    window.Daily.saveJourney(mergeJourney(journey, { events: events }));
  }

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

  function deckFromLocation() {
    var params = new URLSearchParams(window.location.search);
    var query = params.get("deck");
    if (query) return query;
    var match = (window.location.hash || "").match(/^#\/deck\/([A-Za-z0-9-]+)$/);
    return match ? match[1] : "";
  }

  var fullscreenOn = false;
  var fullscreenCssOnly = false;

  function paintFullscreen() {
    var btn = $("fullscreen-btn");
    document.documentElement.classList.toggle("study-fullscreen", fullscreenOn);
    if (!btn) return;
    btn.textContent = fullscreenOn ? "Exit" : "Full";
    btn.setAttribute("aria-pressed", fullscreenOn ? "true" : "false");
    btn.setAttribute("aria-label", fullscreenOn ? "Exit full screen" : "Full screen");
  }

  function enterFullscreen() {
    fullscreenOn = true;
    paintFullscreen();
    var el = document.documentElement;
    var request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (typeof request !== "function") {
      fullscreenCssOnly = true;
      return;
    }
    var pending;
    try {
      pending = request.call(el);
    } catch (err) {
      fullscreenCssOnly = true;
      return;
    }
    if (pending && typeof pending.then === "function") {
      pending.then(function () {
        fullscreenCssOnly = false;
      }).catch(function () {
        fullscreenCssOnly = true;
      });
    }
  }

  function exitFullscreen() {
    fullscreenOn = false;
    fullscreenCssOnly = false;
    paintFullscreen();
    var active = document.fullscreenElement || document.webkitFullscreenElement;
    var exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (active && typeof exit === "function") {
      try { exit.call(document); } catch (err) { /* already left */ }
    }
  }

  function toggleFullscreen() {
    if (fullscreenOn) exitFullscreen();
    else enterFullscreen();
  }

  var pointer = null;

  function swipeLabel(text, kind) {
    var label = document.querySelector("#flashcard .ux-swipe-label");
    if (!label) return;
    label.textContent = text;
    label.className = "ux-swipe-label is-on" + (kind ? " " + kind : "");
  }

  function clearDrag() {
    var card = $("flashcard");
    if (!card) return;
    card.classList.remove("is-dragging");
    card.style.transform = "";
    var label = card.querySelector(".ux-swipe-label");
    if (label) {
      label.className = "ux-swipe-label";
      label.textContent = "";
    }
  }

  function finishSwipe(dx, dy) {
    if (Math.abs(dx) < 48 && Math.abs(dy) < 48) return;
    if (Math.abs(dy) > Math.abs(dx) && dy < -48) {
      if (!session.revealed) reveal();
      return;
    }
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 48 && session.revealed) {
      rate(dx < 0 ? "again" : "good");
    }
  }

  function applyDemoStory() {
    var card;
    if (!/(?:\?|&)demo=1(?:&|$)/.test(location.search)) return;
    card = library.cards[0];
    if (!card) return;
    if (!library.stories[card.deckSlug]) library.stories[card.deckSlug] = { deckSlug: card.deckSlug, cards: {} };
    if (!library.stories[card.deckSlug].cards) library.stories[card.deckSlug].cards = {};
    library.stories[card.deckSlug].cards[card.id] = {
      emoji: "🎤",
      keywords: [],
      story: "Keep the line short. 🎤 Then leave a pause.",
      takeaway: "One idea, then silence.",
    };
  }

  function currentMode() {
    if (window.Karaoke && window.Karaoke.appMode(location.hash) === "speaking") return "speaking";
    return "cards";
  }

  function applyMode(mode) {
    var speaking = mode === "speaking";
    document.body.classList.toggle("is-speaking", speaking);
    var root = $("speaking-root");
    var main = $("cards-main");
    if (root) root.hidden = !speaking;
    if (main) main.hidden = speaking;
    document.querySelectorAll("[data-mode]").forEach(function (btn) {
      var on = btn.getAttribute("data-mode") === mode;
      if (on) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    if (!speaking && window.KaraokeView && KaraokeView.isOpen() && KaraokeView.kind() === "session") {
      KaraokeView.close();
    }
    applyTitles();
    if (speaking && window.SpeakingApp) window.SpeakingApp.route();
  }

  function setupMode() {
    document.querySelectorAll("[data-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var mode = btn.getAttribute("data-mode");
        if (mode === "speaking") {
          if (currentMode() !== "speaking") location.hash = "#speak";
          else applyMode("speaking");
          return;
        }
        if (currentMode() === "speaking") {
          history.pushState(null, "", location.pathname + location.search);
        }
        applyMode("cards");
      });
    });
    window.addEventListener("hashchange", function () {
      applyMode(currentMode());
    });
    applyMode(currentMode());
  }

  function startCompassPrompt(card) {
    if (!card || !window.CompassBridge) return;
    var slug = window.CompassBridge.DECK_SLUG;
    var deck = library.decks[slug];
    if (!deck) {
      deck = {
        slug: slug,
        title: window.CompassBridge.DECK_TITLE,
        cards: [card],
        compass: true,
      };
      library.decks[slug] = deck;
      if (library.index && Array.isArray(library.index.decks)) {
        library.index.decks.unshift({
          slug: slug,
          title: deck.title,
          cardCount: 1,
          compass: true,
          pinned: !!card.pinned,
        });
      }
      library.cards.unshift(card);
    } else if (!deck.cards.some(function (c) { return c.id === card.id; })) {
      deck.cards.unshift(card);
      library.cards.unshift(card);
      if (library.index && Array.isArray(library.index.decks)) {
        library.index.decks.forEach(function (row) {
          if (row.slug === slug) row.cardCount = deck.cards.length;
        });
      }
    }
    session.deckSlug = slug;
    var select = $("deck-select");
    if (select) select.value = slug;
    fillDeckSelect();
    if (select) select.value = slug;
    renderDeckList();
    applyMode("cards");
    showTab("practice");
    session.mode = reviewedNow() >= 20 ? "extra" : "goal";
    session.reviewsAtStart = reviewedNow();
    session.again = {};
    session.blocked = {};
    session.active = true;
    var rest = duePool(pool()).filter(function (c) { return c.id !== card.id; });
    session.queue = [card].concat(rest);
    session.index = 0;
    enterSession();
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
      var slug = deckFromLocation();
      if (slug) {
        if (library.decks[slug]) {
          session.deckSlug = slug;
          session.pinned = true;
          var field = $("deck-field");
          if (field) field.hidden = true;
        } else {
          setStatus("Deck not found");
        }
      }
      fillDeckSelect();
      renderDeckList();
      applyDemoStory();
      applyTitles();
      paintHome();
      if (!slug || library.decks[slug]) {
        var n = library.cards.filter(function (card) {
          return !session.pinned || card.deckSlug === session.deckSlug;
        }).length;
        setStatus(n + " cards");
      }
      var deepLink = window.CompassBridge && window.CompassBridge.parseDeepLink
        ? window.CompassBridge.parseDeepLink(window.location.search)
        : null;
      if (deepLink) {
        var compassDeck = library.decks[window.CompassBridge.DECK_SLUG] || null;
        var target = window.CompassBridge.resolveDeepLinkCard(deepLink, compassDeck);
        if (target) startCompassPrompt(target);
      }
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
    $("btn-reveal").addEventListener("click", function () { reveal(); });
    $("btn-known").addEventListener("click", markKnown);
    $("fullscreen-btn").addEventListener("click", function (e) {
      e.stopPropagation();
      toggleFullscreen();
    });
    var karaokeBtn = $("karaoke-btn");
    if (karaokeBtn) {
      karaokeBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        var card = currentCard();
        if (!card || !window.KaraokeView) return;
        stopSpeech();
        KaraokeView.openCard({
          card: card,
          row: overlayRow(card),
          revealed: session.revealed,
          onReveal: function () { reveal(); },
          onRate: function (which) {
            if (which === "known") markKnown();
            else rate("good");
          },
        });
      });
    }
    setupMode();
    var autoLabel = $("auto-read-label");
    var autoBox = $("auto-read");
    if (speechOk() && autoLabel && autoBox && window.CardOverlay) {
      autoLabel.hidden = false;
      autoBox.checked = autoReadOn();
      autoBox.addEventListener("change", function () {
        setAutoRead(autoBox.checked);
        if (!session.active) return;
        if (!autoBox.checked) {
          stopSpeech();
          return;
        }
        var card = currentCard();
        if (!card) return;
        speak(session.revealed ? card.answer : card.question);
      });
      if (window.speechSynthesis.addEventListener) {
        window.speechSynthesis.addEventListener("voiceschanged", function () {});
      }
    }
    $("flashcard").addEventListener("click", function (e) {
      var speakBtn = e.target.closest("[data-speak]");
      if (speakBtn) {
        e.stopPropagation();
        readPart(speakBtn.getAttribute("data-speak"));
        return;
      }
      var storyBtn = e.target.closest(".story-toggle");
      if (storyBtn) {
        e.stopPropagation();
        var section = storyBtn.closest(".card-story");
        var body = section ? section.querySelector(".story-body") : null;
        var opening = !!(body && body.hidden);
        if (body) body.hidden = !opening;
        storyBtn.setAttribute("aria-expanded", opening ? "true" : "false");
        return;
      }
      var choice = e.target.closest("[data-choice]");
      if (choice && !session.revealed) {
        e.stopPropagation();
        reveal(choice.getAttribute("data-choice"));
        return;
      }
      if (e.target.closest("a, button")) return;
      if (!session.revealed) reveal();
    });
    $("flashcard").addEventListener("pointerdown", function (e) {
      if (e.target.closest("a, button")) return;
      if (pointer) return;
      pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    });
    $("flashcard").addEventListener("pointermove", function (e) {
      if (!pointer || e.pointerId !== pointer.id) return;
      pointer.dx = e.clientX - pointer.x;
      pointer.dy = e.clientY - pointer.y;
      if (Math.abs(pointer.dx) + Math.abs(pointer.dy) < 8) return;
      var card = $("flashcard");
      card.classList.add("is-dragging");
      var x = Math.max(-72, Math.min(72, pointer.dx));
      var y = Math.max(-64, Math.min(24, pointer.dy));
      card.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      if (Math.abs(pointer.dy) > Math.abs(pointer.dx) && pointer.dy < 0) swipeLabel("Reveal", "is-reveal");
      else if (session.revealed && pointer.dx < 0) swipeLabel("Again", "is-again");
      else if (session.revealed) swipeLabel("Good", "is-good");
    });
    function endPointer(e, act) {
      if (!pointer || e.pointerId !== pointer.id) return;
      var dx = pointer.dx;
      var dy = pointer.dy;
      pointer = null;
      clearDrag();
      if (act) finishSwipe(dx, dy);
    }
    $("flashcard").addEventListener("pointerup", function (e) { endPointer(e, true); });
    $("flashcard").addEventListener("pointercancel", function (e) { endPointer(e, false); });
    document.addEventListener("fullscreenchange", function () {
      if (!fullscreenOn || fullscreenCssOnly) return;
      if (!document.fullscreenElement && !document.webkitFullscreenElement) exitFullscreen();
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
    boot();
  });
})();
