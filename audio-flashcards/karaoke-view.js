/**
 * Full-screen karaoke overlay for Audio Cards and Speaking sessions.
 * Equal 44px circular controls, segmented transcript toggle, scrubber,
 * active line/word highlighting, tap-any-line-to-seek, light + dark themes.
 */
(function () {
  "use strict";

  var ICONS = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 5h2.6v14H6zM19 5v14l-9.4-7z"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15.4 5H18v14h-2.6zM5 5v14l9.4-7z"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.3 4.6 12 10.3l5.7-5.7 1.7 1.7L13.7 12l5.7 5.7-1.7 1.7L12 13.7l-5.7 5.7-1.7-1.7L10.3 12 4.6 6.3z"/></svg>',
  };

  var SPEEDS = [0.75, 1, 1.25];
  var live = null;
  var timer = 0;
  var activeLine = -2;
  var built = false;
  var userScrollUntil = 0;
  var scrubbing = false;

  function $(id) { return document.getElementById(id); }

  function formatClock(sec) {
    return window.Karaoke && window.Karaoke.formatClock ? window.Karaoke.formatClock(sec) : "0:00";
  }

  function btn(id, label, icon, extraClass) {
    var el = document.createElement("button");
    el.type = "button";
    el.id = id;
    el.className = "karaoke-btn" + (extraClass ? " " + extraClass : "");
    el.setAttribute("aria-label", label);
    el.innerHTML = icon;
    return el;
  }

  function build() {
    var ov;
    var head;
    var sub;
    var scrub;
    var body;
    var foot;
    if (built && $("karaoke")) return;

    ov = document.createElement("div");
    ov.id = "karaoke";
    ov.className = "karaoke";
    ov.hidden = true;
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Karaoke mode");

    head = document.createElement("div");
    head.className = "karaoke-head";
    head.appendChild(btn("karaoke-prev", "Previous line", ICONS.prev));
    head.appendChild(btn("karaoke-play", "Play or pause", ICONS.play, "karaoke-btn--primary"));
    head.appendChild(btn("karaoke-next", "Next line", ICONS.next));
    var title = document.createElement("p");
    title.id = "karaoke-title";
    title.className = "karaoke-title";
    head.appendChild(title);
    head.appendChild(btn("karaoke-close", "Close karaoke", ICONS.close));

    sub = document.createElement("div");
    sub.className = "karaoke-sub";
    sub.innerHTML =
      '<div class="karaoke-seg" id="karaoke-seg" role="group" aria-label="Transcript version" hidden>' +
        '<button type="button" class="karaoke-seg-btn is-on" data-k-source="mine" aria-pressed="true">My transcript</button>' +
        '<button type="button" class="karaoke-seg-btn" data-k-source="perfect" aria-pressed="false">Perfect version</button>' +
      "</div>" +
      '<div class="karaoke-speeds" role="group" aria-label="Playback speed">' +
        SPEEDS.map(function (speed) {
          return '<button type="button" class="karaoke-speed" data-k-speed="' + speed + '">' + speed + "×</button>";
        }).join("") +
      "</div>" +
      '<span class="karaoke-filler-pill" id="karaoke-filler-pill" hidden></span>';

    scrub = document.createElement("div");
    scrub.id = "karaoke-scrub";
    scrub.className = "karaoke-scrub";
    scrub.hidden = true;
    scrub.innerHTML =
      '<span class="karaoke-time" id="karaoke-cur">0:00</span>' +
      '<input type="range" class="karaoke-range" id="karaoke-range" min="0" max="100" step="0.1" value="0" aria-label="Playback position">' +
      '<span class="karaoke-time" id="karaoke-dur">0:00</span>';

    body = document.createElement("div");
    body.id = "karaoke-body";
    body.className = "karaoke-body is-synced";

    foot = document.createElement("div");
    foot.id = "karaoke-foot";
    foot.className = "karaoke-foot";

    ov.appendChild(head);
    ov.appendChild(sub);
    ov.appendChild(scrub);
    ov.appendChild(body);
    ov.appendChild(foot);
    document.body.appendChild(ov);

    $("karaoke-close").addEventListener("click", function () { close(); });
    $("karaoke-play").addEventListener("click", function () {
      if (!live) return;
      if (live.playing()) live.pause();
      else live.play();
      paintPlay();
    });
    $("karaoke-prev").addEventListener("click", function () { step(-1); });
    $("karaoke-next").addEventListener("click", function () { step(1); });

    sub.addEventListener("click", function (event) {
      var speed = event.target.closest("[data-k-speed]");
      var srcBtn = event.target.closest("[data-k-source]");
      if (speed && live && live.setRate) {
        live.setRate(Number(speed.getAttribute("data-k-speed")));
        paintSpeed();
      }
      if (srcBtn && live && live.setSource) {
        live.setSource(srcBtn.getAttribute("data-k-source"));
        paintSource();
      }
    });

    var range = $("karaoke-range");
    range.addEventListener("pointerdown", function () { scrubbing = true; });
    range.addEventListener("input", function () {
      var val = parseFloat(range.value) || 0;
      $("karaoke-cur").textContent = formatClock(val);
      if (live && live.seek) live.seek(val);
      activeLine = -2;
      tick();
    });
    range.addEventListener("change", function () {
      scrubbing = false;
      userScrollUntil = 0;
      var val = parseFloat(range.value) || 0;
      if (live && live.seek) live.seek(val);
      activeLine = -2;
      tick();
    });

    var pauseAutoScroll = function () { userScrollUntil = Date.now() + 2400; };
    body.addEventListener("wheel", pauseAutoScroll, { passive: true });
    body.addEventListener("touchmove", pauseAutoScroll, { passive: true });

    body.addEventListener("click", function (event) {
      var line = event.target.closest(".karaoke-line");
      var lines;
      var idx;
      if (!line || !live) return;
      idx = parseInt(line.getAttribute("data-idx"), 10);
      lines = live.lines();
      if (!lines[idx]) return;
      userScrollUntil = 0;
      live.seek(lines[idx].start);
      if (!live.playing()) live.play();
      activeLine = -2;
      tick();
    });

    document.addEventListener("keydown", function (event) {
      var ovEl = $("karaoke");
      if (!ovEl || ovEl.hidden || !live) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        step(1);
      } else if (event.key === " " || event.code === "Space") {
        var tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : "";
        if (tag !== "input" && tag !== "textarea" && tag !== "button") {
          event.preventDefault();
          if (live.playing()) live.pause();
          else live.play();
          paintPlay();
        }
      }
    });

    built = true;
  }

  function paintPlay() {
    var button = $("karaoke-play");
    var on = !!(live && live.playing());
    if (!button) return;
    var want = on ? "pause" : "play";
    if (button.getAttribute("data-icon") !== want) {
      button.innerHTML = ICONS[want];
      button.setAttribute("data-icon", want);
    }
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.setAttribute("aria-label", on ? "Pause" : "Play");
  }

  function paintSpeed() {
    var rate = live && live.rate ? live.rate() : 1;
    document.querySelectorAll("[data-k-speed]").forEach(function (node) {
      var on = Number(node.getAttribute("data-k-speed")) === rate;
      node.classList.toggle("is-on", on);
      node.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function paintSource() {
    var seg = $("karaoke-seg");
    if (seg) {
      seg.hidden = !(live && live.hasSource);
      var current = live && live.source ? live.source() : "mine";
      seg.querySelectorAll("[data-k-source]").forEach(function (node) {
        var on = node.getAttribute("data-k-source") === current;
        node.classList.toggle("is-on", on);
        node.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    var pill = $("karaoke-filler-pill");
    if (pill) {
      var count = live && live.fillerCount ? live.fillerCount() : 0;
      var show = live && live.kind === "session" && (!live.source || live.source() === "mine") && count > 0;
      pill.hidden = !show;
      if (show) pill.textContent = count + (count === 1 ? " filler" : " fillers");
    }
  }

  function paintTitle() {
    var node = $("karaoke-title");
    if (!node || !live) return;
    node.textContent = live.title();
  }

  function paintScrubber(lines, time) {
    var scrub = $("karaoke-scrub");
    if (!scrub) return;
    var dur = lines && lines.length ? (lines[lines.length - 1].end || 0) : 0;
    if (live && live.duration) {
      var d = live.duration();
      if (isFinite(d) && d > dur) dur = d;
    }
    if (!live || live.kind !== "session" || !(dur > 0)) {
      scrub.hidden = true;
      return;
    }
    scrub.hidden = false;
    var range = $("karaoke-range");
    if (range && !scrubbing) {
      range.max = String(dur);
      range.value = String(Math.max(0, Math.min(dur, time)));
    }
    $("karaoke-cur").textContent = formatClock(Math.max(0, time));
    $("karaoke-dur").textContent = formatClock(dur);
  }

  function renderLines() {
    var body = $("karaoke-body");
    var lines = live ? live.lines() : [];
    if (!body) return;
    body.textContent = "";
    body.className = "karaoke-body is-synced";
    if (!lines.length) {
      var empty = document.createElement("p");
      empty.className = "karaoke-empty";
      empty.textContent = "No transcript lines available.";
      body.appendChild(empty);
      activeLine = -2;
      return;
    }
    lines.forEach(function (line, i) {
      var btnEl = document.createElement("button");
      btnEl.type = "button";
      btnEl.className = "karaoke-line";
      btnEl.setAttribute("data-idx", String(i));
      btnEl.innerHTML = window.Karaoke.lineHtml(line.text);
      body.appendChild(btnEl);
    });
    activeLine = -2;
  }

  function centre(el, force) {
    var body = $("karaoke-body");
    var bodyBox;
    var lineBox;
    if (!body || !el) return;
    if (!force && Date.now() < userScrollUntil) return;
    bodyBox = body.getBoundingClientRect();
    lineBox = el.getBoundingClientRect();
    body.scrollTo({
      top: body.scrollTop + (lineBox.top + lineBox.height / 2) - (bodyBox.top + bodyBox.height / 2),
      behavior: "smooth",
    });
  }

  function tick() {
    var lines;
    var state;
    var nodes;
    var row;
    var words;
    var now;
    if (!live || !$("karaoke") || $("karaoke").hidden) return;
    lines = live.lines();
    now = live.getTime();
    paintScrubber(lines, now);
    state = window.Karaoke.highlightState(lines, now);
    nodes = document.querySelectorAll("#karaoke-body .karaoke-line");
    nodes.forEach(function (node, i) {
      var isActive = i === state.line;
      node.classList.toggle("is-active", isActive);
      words = node.querySelectorAll(".k-word[data-w]");
      words.forEach(function (word) {
        var idx = Number(word.getAttribute("data-w"));
        word.classList.toggle("is-on", isActive && idx === state.word);
        word.classList.toggle("is-past", isActive && state.word >= 0 && idx < state.word);
      });
    });
    if (state.line !== activeLine) {
      activeLine = state.line;
      row = state.line >= 0 ? nodes[state.line] : null;
      if (row) centre(row, false);
    }
    paintPlay();
    if (live.onTick) live.onTick();
  }

  function step(dir) {
    var lines;
    var idx;
    var time;
    if (!live) return;
    lines = live.lines();
    if (!lines.length) return;
    userScrollUntil = 0;
    time = live.getTime();
    idx = window.Karaoke.activeLineIndex(lines, time);
    if (idx < 0) idx = 0;
    if (dir < 0 && time - lines[idx].start > 0.45) {
      live.seek(lines[idx].start);
    } else {
      idx = Math.max(0, Math.min(lines.length - 1, idx + dir));
      if (live.onStep) live.onStep(dir, idx, lines[idx]);
      else live.seek(lines[idx].start);
    }
    if (!live.playing()) live.play();
    activeLine = -2;
    tick();
  }

  function open(next) {
    build();
    if (live && live.stop) live.stop();
    live = next;
    userScrollUntil = 0;
    scrubbing = false;
    $("karaoke").hidden = false;
    document.body.classList.add("karaoke-open");
    paintTitle();
    renderLines();
    paintSpeed();
    paintSource();
    var foot = $("karaoke-foot");
    foot.textContent = "";
    if (live.footer) live.footer(foot);
    if (timer) clearInterval(timer);
    timer = setInterval(tick, 80);
    tick();
  }

  function close() {
    if (timer) clearInterval(timer);
    timer = 0;
    if (live && live.stop) live.stop();
    live = null;
    var ov = $("karaoke");
    if (ov) ov.hidden = true;
    document.body.classList.remove("karaoke-open");
  }

  function speechSupported() {
    return !!(window.speechSynthesis && typeof window.SpeechSynthesisUtterance === "function");
  }

  function pickVoice() {
    if (!speechSupported() || !window.CardOverlay) return null;
    return window.CardOverlay.pickVoice(window.speechSynthesis.getVoices());
  }

  function createSpeech(getLines, getSpeed) {
    var playing = false;
    var offset = 0;
    var origin = 0;
    var token = 0;
    function time() {
      if (!playing) return offset;
      return offset + ((performance.now() - origin) / 1000) * (getSpeed() || 1);
    }
    function stopUtter() {
      token += 1;
      if (!speechSupported()) return;
      try { window.speechSynthesis.cancel(); } catch (err) { /* already quiet */ }
    }
    function speakFrom(at) {
      var lines = getLines();
      var idx = window.Karaoke.activeLineIndex(lines, at);
      var my = ++token;
      var line;
      var words;
      var startWord = 0;
      var text;
      var utter;
      var voice;
      if (idx < 0) idx = 0;
      line = lines[idx];
      if (!line) {
        playing = false;
        return;
      }
      words = window.Karaoke.wordsForLine(line);
      words.forEach(function (word, i) {
        if (word.end <= at + 0.02) startWord = i + 1;
      });
      text = window.Karaoke.stripForSpeech(line.speak || line.text || "");
      if (startWord > 0) {
        var parts = text.match(/\S+/g) || [];
        text = parts.slice(startWord).join(" ");
      }
      if (!text) {
        if (idx + 1 < lines.length) speakFrom(lines[idx + 1].start);
        else playing = false;
        return;
      }
      offset = at;
      origin = performance.now();
      if (!speechSupported()) return;
      utter = new SpeechSynthesisUtterance(text);
      utter.rate = (window.Karaoke.SPEECH_RATE || 0.95) * (getSpeed() || 1);
      utter.lang = "en-US";
      voice = pickVoice();
      if (voice) {
        utter.voice = voice;
        if (voice.lang) utter.lang = voice.lang;
      }
      utter.onboundary = function (event) {
        if (my !== token) return;
        if (event.name && event.name !== "word") return;
        var spoken = text.slice(0, event.charIndex || 0);
        var n = (spoken.match(/\S+/g) || []).length;
        var word = words[startWord + n];
        if (!word) return;
        offset = word.start;
        origin = performance.now();
      };
      utter.onend = function () {
        if (my !== token || !playing) return;
        if (idx + 1 < lines.length) speakFrom(lines[idx + 1].start);
        else {
          playing = false;
          offset = line.end;
        }
      };
      try { window.speechSynthesis.speak(utter); } catch (err) { /* timer still moves the highlight */ }
    }
    return {
      time: time,
      play: function () {
        playing = true;
        origin = performance.now();
        speakFrom(offset);
      },
      pause: function () {
        offset = time();
        playing = false;
        stopUtter();
      },
      seek: function (at) {
        offset = at;
        origin = performance.now();
        if (playing) speakFrom(at);
      },
      stop: function () {
        playing = false;
        stopUtter();
      },
      playing: function () { return playing; },
    };
  }

  function createAudio(audio, getSpeed) {
    var playing = false;
    var fallback = 0;
    var origin = 0;
    function time() {
      if (audio.src && isFinite(audio.currentTime) && (playing || audio.currentTime > 0)) return audio.currentTime;
      if (!playing) return fallback;
      return fallback + (performance.now() - origin) / 1000 * (getSpeed() || 1);
    }
    audio.addEventListener("ended", function () { playing = false; });
    return {
      time: time,
      duration: function () {
        return audio.src && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      },
      play: function () {
        playing = true;
        audio.playbackRate = getSpeed() || 1;
        if (audio.src) {
          audio.play().catch(function () {
            origin = performance.now();
          });
        } else {
          origin = performance.now();
        }
      },
      pause: function () {
        fallback = time();
        playing = false;
        try { audio.pause(); } catch (err) { /* noop */ }
      },
      seek: function (at) {
        fallback = at;
        origin = performance.now();
        if (audio.src) {
          try { audio.currentTime = at; } catch (err) { /* not ready */ }
        }
        if (playing && audio.src) audio.play().catch(function () {});
      },
      stop: function () {
        playing = false;
        try { audio.pause(); } catch (err) { /* noop */ }
      },
      playing: function () { return playing; },
    };
  }

  function cardApi(opts) {
    var speed = 1;
    var revealed = !!opts.revealed;
    var card = opts.card;
    var row = opts.row || null;
    var engine;
    function lines() {
      return window.Karaoke.cardLines(card, row, { revealed: revealed, rate: window.Karaoke.SPEECH_RATE });
    }
    engine = createSpeech(lines, function () { return speed; });
    function paintFoot(el) {
      el.textContent = "";
      if (!revealed) {
        var reveal = document.createElement("button");
        reveal.type = "button";
        reveal.className = "karaoke-go";
        reveal.textContent = "Reveal answer";
        reveal.addEventListener("click", function () {
          revealed = true;
          if (opts.onReveal) opts.onReveal();
          var next = lines();
          var answer = next.filter(function (line) { return line.label === "Answer"; })[0];
          renderLines();
          paintTitle();
          engine.seek(answer ? answer.start : 0);
          engine.play();
          paintFoot(el);
        });
        el.appendChild(reveal);
        return;
      }
      ["good", "known"].forEach(function (which) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "karaoke-go " + which;
        button.textContent = which === "good" ? "Good" : "Mark as known";
        button.addEventListener("click", function () {
          if (opts.onRate) opts.onRate(which);
        });
        el.appendChild(button);
      });
    }
    return {
      kind: "card",
      hasSource: false,
      lines: lines,
      title: function () {
        var emoji = row && row.emoji ? row.emoji + "  " : "";
        return emoji + (card && card.question ? card.question : "Card");
      },
      getTime: function () { return engine.time(); },
      seek: function (t) { engine.seek(t); },
      play: function () { engine.play(); },
      pause: function () { engine.pause(); },
      playing: function () { return engine.playing(); },
      rate: function () { return speed; },
      setRate: function (value) {
        if (SPEEDS.indexOf(value) === -1) return;
        speed = value;
        engine.pause();
        engine.play();
      },
      stop: function () { engine.stop(); },
      footer: paintFoot,
      showCard: function (nextCard, nextRow, nextRevealed) {
        card = nextCard;
        row = nextRow || null;
        revealed = !!nextRevealed;
        speed = speed || 1;
        renderLines();
        paintTitle();
        engine.seek(0);
        engine.play();
        paintFoot($("karaoke-foot"));
      },
      onStep: function (dir, idx, line) {
        var all = lines();
        if (dir > 0 && idx === all.length - 1 && line && engine.time() >= line.end - 0.05 && !revealed) {
          var revealBtn = document.querySelector("#karaoke-foot .karaoke-go");
          if (revealBtn) revealBtn.click();
          return;
        }
        engine.seek(line.start);
      },
    };
  }

  function demoAudio(session) {
    var demo = /(?:\?|&)demo=1(?:&|$)/.test(location.search) || /demo-standup|demo-retro/.test(location.hash);
    if (!demo || !session || String(session.slug || "").indexOf("demo-") !== 0) return "";
    var bytes = window.Karaoke.wavBytes(window.Karaoke.synthDemo(8000, 20), 8000);
    return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  }

  function sessionApi(session, which) {
    var source = which === "perfect" ? "perfect" : "mine";
    var speed = 1;
    var audio = new Audio();
    audio.preload = "auto";
    var engine = createAudio(audio, function () { return speed; });
    var url = demoAudio(session);
    if (url) audio.src = url;
    var fillers = window.Karaoke.detectFillers(window.Karaoke.transcriptPlain(session));

    function lines() {
      return window.Karaoke.linesFromSession(session, source);
    }

    function loadPrivate() {
      if (audio.src || !window.PrivateData || !PrivateData.hasToken || !PrivateData.hasToken()) return;
      var paths = window.Karaoke.audioCandidates(session);
      var i = 0;
      function next() {
        if (i >= paths.length) return;
        PrivateData.blobUrl(paths[i++]).then(function (blob) {
          audio.src = blob;
        }).catch(next);
      }
      next();
    }
    loadPrivate();

    return {
      kind: "session",
      hasSource: !!(session && typeof session.perfectVersion === "string" && session.perfectVersion.trim()),
      source: function () { return source; },
      fillerCount: function () { return fillers ? fillers.count : 0; },
      lines: lines,
      title: function () { return session && session.title ? session.title : "Speaking"; },
      setSource: function (nextSrc) {
        if (!session || !session.perfectVersion) return;
        var target = nextSrc === "perfect" ? "perfect" : "mine";
        if (target === source) return;
        source = target;
        userScrollUntil = 0;
        renderLines();
        engine.seek(0);
        engine.play();
        tick();
      },
      getTime: function () { return engine.time(); },
      duration: function () { return engine.duration(); },
      seek: function (t) { engine.seek(t); },
      play: function () { engine.play(); },
      pause: function () { engine.pause(); },
      playing: function () { return engine.playing(); },
      rate: function () { return speed; },
      setRate: function (value) {
        if (SPEEDS.indexOf(value) === -1) return;
        speed = value;
        audio.playbackRate = value;
      },
      stop: function () { engine.stop(); },
      footer: function (el) {
        if (!session) return;
        var film = document.createElement("button");
        film.type = "button";
        film.className = "karaoke-go";
        film.textContent = "Open 4-Step Film Study";
        film.addEventListener("click", function () {
          if (window.FilmStudy) window.FilmStudy.open(session);
        });
        el.appendChild(film);
      },
    };
  }

  function resolveSession(button) {
    if (!window.SpeakingApp) return null;
    var slug = button.getAttribute("data-karaoke-open");
    if (slug && SpeakingApp.sessionBySlug) {
      var found = SpeakingApp.sessionBySlug(slug);
      if (found) return found;
    }
    return SpeakingApp.currentSession ? SpeakingApp.currentSession() : null;
  }

  document.addEventListener("click", function (event) {
    var button = event.target.closest("#open-karaoke, [data-karaoke-open]");
    if (!button) return;
    var current = resolveSession(button);
    if (!current) return;
    event.preventDefault();
    if (window.FilmStudy) window.FilmStudy.close();
    window.KaraokeView.openSession(current, "mine");
  });

  window.KaraokeView = {
    open: function (api) {
      open(api);
      if (api.play) api.play();
    },
    close: close,
    isOpen: function () {
      var ov = $("karaoke");
      return !!(ov && !ov.hidden);
    },
    kind: function () { return live ? live.kind : ""; },
    openCard: function (opts) {
      var api = cardApi(opts || {});
      open(api);
      api.play();
    },
    openSession: function (session, which) {
      var api = sessionApi(session, which);
      open(api);
      api.play();
    },
    showCard: function (card, row, revealed) {
      if (!live || live.kind !== "card" || !live.showCard) return;
      live.showCard(card, row, revealed);
    },
  };
})();
