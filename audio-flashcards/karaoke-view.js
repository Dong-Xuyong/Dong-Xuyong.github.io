/**
 * Full-screen karaoke overlay for cards and speaking sessions.
 * Header controls match the music app: equal circles, centred lines, tap to seek.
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

  function $(id) { return document.getElementById(id); }

  function btn(id, label, icon) {
    var el = document.createElement("button");
    el.type = "button";
    el.id = id;
    el.className = "karaoke-btn";
    el.setAttribute("aria-label", label);
    el.innerHTML = icon;
    return el;
  }

  function build() {
    var ov;
    var head;
    var sub;
    var body;
    var foot;
    if (built && $("karaoke")) return;
    ov = document.createElement("div");
    ov.id = "karaoke";
    ov.className = "karaoke";
    ov.hidden = true;
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Karaoke");
    head = document.createElement("div");
    head.className = "karaoke-head";
    head.appendChild(btn("karaoke-prev", "Previous line", ICONS.prev));
    head.appendChild(btn("karaoke-play", "Play or pause", ICONS.play));
    head.appendChild(btn("karaoke-next", "Next line", ICONS.next));
    var title = document.createElement("p");
    title.id = "karaoke-title";
    title.className = "karaoke-title";
    head.appendChild(title);
    head.appendChild(btn("karaoke-close", "Close karaoke", ICONS.close));
    sub = document.createElement("div");
    sub.className = "karaoke-sub";
    sub.innerHTML = SPEEDS.map(function (speed) {
      return '<button type="button" class="karaoke-speed" data-k-speed="' + speed + '">' + speed + "×</button>";
    }).join("") + '<button type="button" class="karaoke-speed" id="karaoke-source" hidden>My transcript</button>';
    body = document.createElement("div");
    body.id = "karaoke-body";
    body.className = "karaoke-body is-synced";
    foot = document.createElement("div");
    foot.id = "karaoke-foot";
    foot.className = "karaoke-foot";
    ov.appendChild(head);
    ov.appendChild(sub);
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
      var source = event.target.closest("#karaoke-source");
      if (speed && live && live.setRate) {
        live.setRate(Number(speed.getAttribute("data-k-speed")));
        paintSpeed();
      }
      if (source && live && live.toggleSource) live.toggleSource();
    });
    body.addEventListener("click", function (event) {
      var line = event.target.closest(".karaoke-line");
      var lines;
      var idx;
      if (!line || !live) return;
      idx = parseInt(line.getAttribute("data-idx"), 10);
      lines = live.lines();
      if (!lines[idx]) return;
      live.seek(lines[idx].start);
      if (!live.playing()) live.play();
      activeLine = -2;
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
  }

  function paintSpeed() {
    var rate = live && live.rate ? live.rate() : 1;
    document.querySelectorAll("[data-k-speed]").forEach(function (node) {
      var on = Number(node.getAttribute("data-k-speed")) === rate;
      node.classList.toggle("is-on", on);
      node.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function paintTitle() {
    var node = $("karaoke-title");
    if (!node || !live) return;
    node.textContent = live.title();
  }

  function renderLines() {
    var body = $("karaoke-body");
    var lines = live ? live.lines() : [];
    if (!body) return;
    body.textContent = "";
    body.className = "karaoke-body is-synced";
    lines.forEach(function (line, i) {
      var p = document.createElement("p");
      p.className = "karaoke-line";
      p.setAttribute("data-idx", String(i));
      p.innerHTML = window.Karaoke.lineHtml(line.text);
      body.appendChild(p);
    });
    activeLine = -2;
  }

  function centre(el) {
    var body = $("karaoke-body");
    var bodyBox;
    var lineBox;
    if (!body || !el) return;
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
    if (!live || !$("karaoke") || $("karaoke").hidden) return;
    lines = live.lines();
    state = window.Karaoke.highlightState(lines, live.getTime());
    nodes = document.querySelectorAll("#karaoke-body .karaoke-line");
    nodes.forEach(function (node, i) {
      node.classList.toggle("is-active", i === state.line);
      words = node.querySelectorAll(".k-word[data-w]");
      words.forEach(function (word) {
        word.classList.toggle("is-on", i === state.line && Number(word.getAttribute("data-w")) === state.word);
      });
    });
    if (state.line !== activeLine) {
      activeLine = state.line;
      row = state.line >= 0 ? nodes[state.line] : null;
      if (row) centre(row);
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
  }

  function open(next) {
    build();
    if (live && live.stop) live.stop();
    live = next;
    $("karaoke").hidden = false;
    document.body.classList.add("karaoke-open");
    paintTitle();
    renderLines();
    paintSpeed();
    var source = $("karaoke-source");
    if (source) {
      source.hidden = !live.hasSource;
      source.textContent = live.sourceLabel ? live.sourceLabel() : "My transcript";
    }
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
      lines: lines,
      title: function () { return session && session.title ? session.title : "Speaking"; },
      sourceLabel: function () { return source === "perfect" ? "Perfect version" : "My transcript"; },
      toggleSource: function () {
        if (!session || !session.perfectVersion) return;
        source = source === "perfect" ? "mine" : "perfect";
        var label = $("karaoke-source");
        if (label) label.textContent = source === "perfect" ? "Perfect version" : "My transcript";
        renderLines();
        engine.seek(0);
        engine.play();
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
        audio.playbackRate = value;
      },
      stop: function () { engine.stop(); },
      footer: function (el) {
        if (!session) return;
        var film = document.createElement("button");
        film.type = "button";
        film.className = "karaoke-go";
        film.textContent = "Film study";
        film.addEventListener("click", function () {
          if (window.FilmStudy) window.FilmStudy.open(session);
        });
        el.appendChild(film);
      },
    };
  }

  document.addEventListener("click", function (event) {
    var button = event.target.closest("#open-karaoke, [data-karaoke-open]");
    if (!button || !window.SpeakingApp || !SpeakingApp.currentSession) return;
    var current = SpeakingApp.currentSession();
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
