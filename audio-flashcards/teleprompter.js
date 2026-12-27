/**
 * Full-screen dark-stage Teleprompter / Karaoke reading view for Speaking Scripts.
 * Plays pre-generated natural male neural MP3 audio synced to exact lineTimings,
 * with tap-any-line to seek, 0.75x / 1x / 1.25x speed, S/M/L font size toggle,
 * Reset, Voice on / Silent pace toggle (plus male speechSynthesis fallback if MP3 fails),
 * styled inline cue pills, coachNote, redoPrompt, and Mark practiced logging.
 */
(function () {
  "use strict";

  var ICONS = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 5h2.6v14H6zM19 5v14l-9.4-7z"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15.4 5H18v14h-2.6zM5 5v14l9.4-7z"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
    reset: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5V2L7 6.5 12 11V7.5c3 0 5.5 2.5 5.5 5.5S15 18.5 12 18.5 6.5 16 6.5 13H4.5c0 4.1 3.4 7.5 7.5 7.5s7.5-3.4 7.5-7.5S16.1 5 12 5z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.3 4.6 12 10.3l5.7-5.7 1.7 1.7L13.7 12l5.7 5.7-1.7 1.7L12 13.7l-5.7 5.7-1.7-1.7L10.3 12 4.6 6.3z"/></svg>',
  };

  var SPEEDS = [0.75, 1, 1.25];
  var SIZES = ["sm", "md", "lg"];
  var SIZE_KEY = "speaking-teleprompter-size-v1";

  var built = false;
  var currentScript = null;
  var timings = [];
  var audio = null;
  var audioFailed = false;
  var voiceEnabled = true;
  var playing = false;
  var speed = 1;
  var fontSize = "md";
  var timer = 0;
  var clockOffset = 0;
  var clockOrigin = 0;
  var activeIdx = -2;
  var scrubbing = false;
  var userScrollUntil = 0;
  var onCloseCb = null;
  var onPracticeCb = null;
  var unmountVoicePicker = null;

  function $(id) { return document.getElementById(id); }

  function core() { return window.ScriptsCore; }

  function loadSize() {
    try {
      var v = localStorage.getItem(SIZE_KEY);
      if (SIZES.indexOf(v) !== -1) return v;
    } catch (err) { /* ignore */ }
    return "md";
  }

  function saveSize(sz) {
    try { localStorage.setItem(SIZE_KEY, sz); } catch (err) { /* ignore */ }
  }

  function btn(id, label, icon, extraClass) {
    var el = document.createElement("button");
    el.type = "button";
    el.id = id;
    el.className = "tp-icon-btn" + (extraClass ? " " + extraClass : "");
    el.setAttribute("aria-label", label);
    el.innerHTML = icon;
    return el;
  }

  function totalDuration() {
    var tEnd = timings.length ? timings[timings.length - 1].end : 0;
    var aDur = audio && !audioFailed && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    return Math.max(tEnd, aDur, 1);
  }

  function useAudioElement() {
    return !!(audio && audio.src && !audioFailed && voiceEnabled);
  }

  function getTime() {
    if (useAudioElement() && isFinite(audio.currentTime)) {
      return audio.currentTime;
    }
    if (!playing) return clockOffset;
    var next = clockOffset + ((performance.now() - clockOrigin) / 1000) * speed;
    var dur = totalDuration();
    if (next >= dur) {
      clockOffset = dur;
      playing = false;
      return dur;
    }
    return next;
  }

  function stopTtsFallback() {
    if (window.SpeakingVoice && window.SpeakingVoice.stop) {
      window.SpeakingVoice.stop();
    }
  }

  function speakLineFallback(idx) {
    if (!currentScript || !voiceEnabled || !window.SpeakingVoice) return;
    var line = currentScript.lines[idx];
    if (!line) return;
    var spoken = core().stripCuesForSpeech(line);
    if (!spoken) return;
    window.SpeakingVoice.speak(spoken, {
      lang: currentScript.lang || "en",
      speed: speed,
    });
  }

  function play() {
    if (!currentScript) return;
    var dur = totalDuration();
    if (getTime() >= dur - 0.08) {
      seek(0, false);
    }
    playing = true;
    clockOrigin = performance.now();
    if (useAudioElement()) {
      audio.playbackRate = speed;
      try {
        if (Math.abs((audio.currentTime || 0) - clockOffset) > 0.2) {
          audio.currentTime = Math.max(0, Math.min(dur, clockOffset));
        }
      } catch (err) { /* not seekable yet */ }
      var p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch(function () {
          // If autoplay or audio decode fails, smoothly run timer + fallback TTS
          clockOrigin = performance.now();
        });
      }
    } else if (voiceEnabled && audioFailed) {
      var idx = core().activeLineAt(timings, clockOffset);
      if (idx >= 0) speakLineFallback(idx);
    }
    paintPlay();
  }

  function pause() {
    clockOffset = getTime();
    playing = false;
    if (audio) {
      try { audio.pause(); } catch (err) { /* noop */ }
    }
    stopTtsFallback();
    paintPlay();
  }

  function seek(sec, keepPlayState) {
    var dur = totalDuration();
    var target = Math.max(0, Math.min(dur, Number(sec) || 0));
    clockOffset = target;
    clockOrigin = performance.now();
    if (audio && audio.src && !audioFailed) {
      try { audio.currentTime = target; } catch (err) { /* not ready */ }
    }
    stopTtsFallback();
    if (playing && !useAudioElement() && voiceEnabled && audioFailed) {
      var idx = core().activeLineAt(timings, target);
      if (idx >= 0) speakLineFallback(idx);
    }
    if (keepPlayState === false) {
      activeIdx = -2;
      tick();
    }
  }

  function reset() {
    pause();
    userScrollUntil = 0;
    seek(0, false);
    var body = $("tp-body");
    if (body) body.scrollTo({ top: 0, behavior: "smooth" });
  }

  function stepLine(dir) {
    if (!timings.length) return;
    userScrollUntil = 0;
    var now = getTime();
    var idx = core().activeLineAt(timings, now);
    if (idx < 0) idx = 0;
    if (dir < 0 && now - timings[idx].start > 0.45) {
      seek(timings[idx].start, false);
    } else {
      idx = Math.max(0, Math.min(timings.length - 1, idx + dir));
      seek(timings[idx].start, false);
    }
    if (!playing) play();
  }

  function setSpeed(nextSpeed) {
    if (SPEEDS.indexOf(nextSpeed) === -1) return;
    clockOffset = getTime();
    clockOrigin = performance.now();
    speed = nextSpeed;
    if (audio) audio.playbackRate = speed;
    paintControls();
  }

  function cycleFontSize() {
    var idx = SIZES.indexOf(fontSize);
    fontSize = SIZES[(idx + 1) % SIZES.length];
    saveSize(fontSize);
    paintFontSize();
  }

  function toggleVoice() {
    var wasPlaying = playing;
    clockOffset = getTime();
    clockOrigin = performance.now();
    voiceEnabled = !voiceEnabled;
    if (!voiceEnabled) {
      if (audio) {
        try { audio.pause(); } catch (err) { /* noop */ }
      }
      stopTtsFallback();
    } else if (wasPlaying) {
      play();
    }
    paintControls();
  }

  function paintPlay() {
    var el = $("tp-play");
    if (!el) return;
    var want = playing ? "pause" : "play";
    if (el.getAttribute("data-icon") !== want) {
      el.innerHTML = ICONS[want];
      el.setAttribute("data-icon", want);
    }
    el.setAttribute("aria-pressed", playing ? "true" : "false");
    el.setAttribute("aria-label", playing ? "Pause" : "Play");
  }

  function paintFontSize() {
    var ov = $("teleprompter");
    if (!ov) return;
    ov.setAttribute("data-font-size", fontSize);
    var btnEl = $("tp-font-btn");
    if (btnEl) {
      var labels = { sm: "Text S", md: "Text M", lg: "Text L" };
      btnEl.textContent = labels[fontSize] || "Text M";
    }
  }

  function paintControls() {
    document.querySelectorAll("[data-tp-speed]").forEach(function (node) {
      var on = Number(node.getAttribute("data-tp-speed")) === speed;
      node.classList.toggle("is-on", on);
      node.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var vBtn = $("tp-voice-btn");
    if (vBtn) {
      vBtn.classList.toggle("is-on", voiceEnabled);
      vBtn.setAttribute("aria-pressed", voiceEnabled ? "true" : "false");
      vBtn.textContent = voiceEnabled ? "Voice on" : "Silent pace";
    }
    paintFontSize();
    paintPlay();
  }

  function paintPracticeButton() {
    var btnEl = $("tp-practice-btn");
    if (!btnEl || !currentScript) return;
    var done = window.SpeakingProgress && window.SpeakingProgress.isPracticedToday
      ? window.SpeakingProgress.isPracticedToday(currentScript.id)
      : false;
    btnEl.classList.toggle("is-done", done);
    btnEl.textContent = done ? "Practiced today ✓" : "Mark practiced";
  }

  function paintScrubber(now) {
    var dur = totalDuration();
    var range = $("tp-range");
    if (range && !scrubbing) {
      range.max = String(dur);
      range.value = String(Math.max(0, Math.min(dur, now)));
    }
    var cur = $("tp-cur");
    var end = $("tp-dur");
    if (cur) cur.textContent = core().formatClock(now);
    if (end) end.textContent = core().formatClock(dur);
  }

  function centreLine(el) {
    var body = $("tp-body");
    if (!body || !el) return;
    if (Date.now() < userScrollUntil) return;
    var bodyBox = body.getBoundingClientRect();
    var lineBox = el.getBoundingClientRect();
    body.scrollTo({
      top: body.scrollTop + (lineBox.top + lineBox.height / 2) - (bodyBox.top + bodyBox.height * 0.42),
      behavior: "smooth",
    });
  }

  function tick() {
    if (!currentScript || !$("teleprompter") || $("teleprompter").hidden) return;
    var now = getTime();
    paintScrubber(now);
    var nextIdx = core().activeLineAt(timings, now);
    var nodes = document.querySelectorAll("#tp-lines .tp-line");
    nodes.forEach(function (node, i) {
      node.classList.toggle("is-active", i === nextIdx);
      node.classList.toggle("is-past", nextIdx >= 0 && i < nextIdx);
    });
    if (nextIdx !== activeIdx) {
      var prevIdx = activeIdx;
      activeIdx = nextIdx;
      var row = nextIdx >= 0 ? nodes[nextIdx] : null;
      if (row) centreLine(row);
      if (playing && audioFailed && voiceEnabled && nextIdx >= 0 && prevIdx >= 0 && nextIdx !== prevIdx) {
        speakLineFallback(nextIdx);
      }
    }
    paintPlay();
  }

  function build() {
    if (built && $("teleprompter")) return;
    fontSize = loadSize();

    var ov = document.createElement("div");
    ov.id = "teleprompter";
    ov.className = "teleprompter";
    ov.hidden = true;
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Script teleprompter");
    ov.setAttribute("data-font-size", fontSize);

    var head = document.createElement("div");
    head.className = "tp-head";
    head.appendChild(btn("tp-prev", "Previous line", ICONS.prev));
    head.appendChild(btn("tp-play", "Play or pause", ICONS.play, "tp-icon-btn--primary"));
    head.appendChild(btn("tp-next", "Next line", ICONS.next));

    var titleWrap = document.createElement("div");
    titleWrap.className = "tp-title-wrap";
    titleWrap.innerHTML =
      '<p id="tp-title" class="tp-title"></p>' +
      '<p id="tp-meta" class="tp-meta"></p>';
    head.appendChild(titleWrap);

    head.appendChild(btn("tp-reset", "Reset to start", ICONS.reset));
    head.appendChild(btn("tp-close", "Close teleprompter", ICONS.close));

    var controls = document.createElement("div");
    controls.className = "tp-controls";
    controls.innerHTML =
      '<div class="tp-speeds" role="group" aria-label="Playback speed">' +
        SPEEDS.map(function (sp) {
          return '<button type="button" class="tp-pill" data-tp-speed="' + sp + '">' + sp + "×</button>";
        }).join("") +
      "</div>" +
      '<div class="tp-tools">' +
        '<button type="button" class="tp-pill" id="tp-font-btn" aria-label="Cycle text size">Text M</button>' +
        '<button type="button" class="tp-pill is-on" id="tp-voice-btn" aria-pressed="true">Voice on</button>' +
      "</div>" +
      '<div id="tp-voice-picker" class="tp-voice-picker-slot" hidden></div>';

    var scrub = document.createElement("div");
    scrub.className = "tp-scrub";
    scrub.innerHTML =
      '<span class="tp-time" id="tp-cur">0:00</span>' +
      '<input type="range" class="tp-range" id="tp-range" min="0" max="60" step="0.1" value="0" aria-label="Script position">' +
      '<span class="tp-time" id="tp-dur">0:00</span>';

    var body = document.createElement("div");
    body.id = "tp-body";
    body.className = "tp-body";
    body.innerHTML =
      '<div id="tp-coach" class="tp-coach"></div>' +
      '<div id="tp-lines" class="tp-lines"></div>' +
      '<div id="tp-redo" class="tp-redo"></div>';

    var foot = document.createElement("div");
    foot.className = "tp-foot";
    foot.innerHTML =
      '<button type="button" id="tp-practice-btn" class="tp-practice-btn">Mark practiced</button>';

    ov.appendChild(head);
    ov.appendChild(controls);
    ov.appendChild(scrub);
    ov.appendChild(body);
    ov.appendChild(foot);
    document.body.appendChild(ov);

    $("tp-close").addEventListener("click", function () { close(); });
    $("tp-play").addEventListener("click", function () {
      if (playing) pause();
      else play();
    });
    $("tp-prev").addEventListener("click", function () { stepLine(-1); });
    $("tp-next").addEventListener("click", function () { stepLine(1); });
    $("tp-reset").addEventListener("click", function () { reset(); });
    $("tp-font-btn").addEventListener("click", function () { cycleFontSize(); });
    $("tp-voice-btn").addEventListener("click", function () { toggleVoice(); });

    controls.addEventListener("click", function (ev) {
      var sp = ev.target.closest("[data-tp-speed]");
      if (sp) setSpeed(Number(sp.getAttribute("data-tp-speed")));
    });

    var range = $("tp-range");
    range.addEventListener("pointerdown", function () { scrubbing = true; });
    range.addEventListener("input", function () {
      var val = parseFloat(range.value) || 0;
      $("tp-cur").textContent = core().formatClock(val);
      seek(val, false);
    });
    range.addEventListener("change", function () {
      scrubbing = false;
      userScrollUntil = 0;
      seek(parseFloat(range.value) || 0, false);
    });

    var pauseScroll = function () { userScrollUntil = Date.now() + 2500; };
    body.addEventListener("wheel", pauseScroll, { passive: true });
    body.addEventListener("touchmove", pauseScroll, { passive: true });

    body.addEventListener("click", function (ev) {
      var lineEl = ev.target.closest(".tp-line");
      if (!lineEl || !currentScript) return;
      var idx = parseInt(lineEl.getAttribute("data-tp-idx"), 10);
      if (!timings[idx]) return;
      userScrollUntil = 0;
      seek(timings[idx].start, false);
      if (!playing) play();
    });

    $("tp-practice-btn").addEventListener("click", function () {
      if (!currentScript) return;
      if (window.SpeakingProgress && window.SpeakingProgress.logPractice) {
        window.SpeakingProgress.logPractice(currentScript.id, "speaking-scripts");
      }
      paintPracticeButton();
      if (typeof onPracticeCb === "function") onPracticeCb(currentScript);
    });

    document.addEventListener("keydown", function (ev) {
      var el = $("teleprompter");
      if (!el || el.hidden || !currentScript) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        close();
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
        ev.preventDefault();
        stepLine(-1);
      } else if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
        ev.preventDefault();
        stepLine(1);
      } else if (ev.key === " " || ev.code === "Space") {
        var tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : "";
        if (tag !== "input" && tag !== "textarea" && tag !== "button" && tag !== "select") {
          ev.preventDefault();
          if (playing) pause();
          else play();
        }
      }
    });

    built = true;
  }

  function setupAudio(script) {
    if (audio) {
      try { audio.pause(); } catch (err) { /* noop */ }
      audio.src = "";
      audio = null;
    }
    audioFailed = false;
    if (unmountVoicePicker) {
      unmountVoicePicker();
      unmountVoicePicker = null;
    }
    var pickerSlot = $("tp-voice-picker");
    if (pickerSlot) {
      pickerSlot.hidden = true;
      pickerSlot.textContent = "";
    }

    if (!script || !script.audioUrl) {
      audioFailed = true;
      if (pickerSlot && window.SpeakingVoice && window.SpeakingVoice.mountPicker) {
        unmountVoicePicker = window.SpeakingVoice.mountPicker(pickerSlot, { lang: script ? script.lang : "en" });
      }
      return;
    }

    audio = new Audio();
    audio.preload = "auto";
    audio.playbackRate = speed;
    audio.addEventListener("ended", function () {
      playing = false;
      clockOffset = totalDuration();
      paintPlay();
    });
    audio.addEventListener("error", function () {
      audioFailed = true;
      if (pickerSlot && window.SpeakingVoice && window.SpeakingVoice.mountPicker) {
        unmountVoicePicker = window.SpeakingVoice.mountPicker(pickerSlot, { lang: script.lang || "en" });
      }
    });
    var resolve = window.ContentSync && window.ContentSync.resolveScriptAudio
      ? window.ContentSync.resolveScriptAudio(script)
      : Promise.resolve(script.audioUrl);
    resolve.then(function (url) {
      if (audio && url) audio.src = url;
    }).catch(function () {
      if (audio) audio.src = script.audioUrl;
    });
  }

  function renderScript(script) {
    var c = core();
    $("tp-title").textContent = script.title || "Script";
    var bits = [c.langBadge(script.lang)];
    if (script.dial) bits.push(script.dial);
    if (script.voice) bits.push(c.voiceDisplayName(script.voice));
    $("tp-meta").textContent = bits.join(" · ");

    var coachEl = $("tp-coach");
    var frameworkChip = script.framework ? '<span class="tp-chip">' + c.esc(script.framework) + "</span>" : "";
    var dialChip = script.dial ? '<span class="tp-chip tp-chip--accent">' + c.esc(script.dial) + "</span>" : "";
    coachEl.innerHTML =
      '<div class="tp-coach-head">' +
        '<span class="tp-coach-kicker">Coach note</span>' +
        '<div class="tp-coach-chips">' + dialChip + frameworkChip + "</div>" +
      "</div>" +
      '<p class="tp-coach-text">' + c.esc(script.coachNote || "") + "</p>";

    var linesEl = $("tp-lines");
    linesEl.textContent = "";
    (script.lines || []).forEach(function (line, i) {
      var btnEl = document.createElement("button");
      btnEl.type = "button";
      btnEl.className = "tp-line";
      btnEl.setAttribute("data-tp-idx", String(i));
      btnEl.innerHTML = c.renderLineHtml(line);
      linesEl.appendChild(btnEl);
    });

    var redoEl = $("tp-redo");
    if (script.redoPrompt) {
      redoEl.hidden = false;
      redoEl.innerHTML =
        '<span class="tp-redo-kicker">Round 2 · Redo challenge</span>' +
        '<p class="tp-redo-text">' + c.renderLineHtml(script.redoPrompt) + "</p>";
    } else {
      redoEl.hidden = true;
      redoEl.textContent = "";
    }
  }

  function open(script, opts) {
    if (!script || !core()) return;
    build();
    pause();
    var options = opts || {};
    onCloseCb = typeof options.onClose === "function" ? options.onClose : null;
    onPracticeCb = typeof options.onPractice === "function" ? options.onPractice : null;

    currentScript = script;
    timings = core().computeLineTimings(script);
    clockOffset = 0;
    clockOrigin = performance.now();
    activeIdx = -2;
    userScrollUntil = 0;
    scrubbing = false;
    voiceEnabled = true;

    setupAudio(script);
    renderScript(script);
    paintControls();
    paintPracticeButton();

    var ov = $("teleprompter");
    ov.hidden = false;
    document.body.classList.add("teleprompter-open");
    var body = $("tp-body");
    if (body) body.scrollTop = 0;

    if (timer) clearInterval(timer);
    timer = setInterval(tick, 75);
    tick();
  }

  function close(silent) {
    if (timer) clearInterval(timer);
    timer = 0;
    pause();
    if (audio) {
      try { audio.pause(); } catch (err) { /* noop */ }
      audio.src = "";
      audio = null;
    }
    if (unmountVoicePicker) {
      unmountVoicePicker();
      unmountVoicePicker = null;
    }
    var wasOpen = !!currentScript;
    currentScript = null;
    timings = [];
    var ov = $("teleprompter");
    if (ov) ov.hidden = true;
    document.body.classList.remove("teleprompter-open");
    var cb = onCloseCb;
    onCloseCb = null;
    if (wasOpen && !silent && typeof cb === "function") cb();
  }

  window.TeleprompterView = {
    open: open,
    close: close,
    isOpen: function () {
      var el = $("teleprompter");
      return !!(el && !el.hidden);
    },
    currentScript: function () { return currentScript; },
    audioElement: function () { return audio; },
    play: play,
    pause: pause,
    reset: reset,
    setSpeed: setSpeed,
  };
})();
