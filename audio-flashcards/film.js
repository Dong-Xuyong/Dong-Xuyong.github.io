/**
 * Vinh Giang film-study: four full-screen snap panels.
 * Step 1 vocal/verbal, step 2 visual muted, step 3 audio-only karaoke, step 4 summary.
 */
(function () {
  "use strict";

  var active = 0;
  var audio = null;
  var iframe = null;
  var session = null;
  var review = null;
  var curves = null;
  var lines = [];
  var timer = 0;
  var openNow = false;

  function k() { return window.Karaoke; }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function demoOn() {
    return /(?:\?|&)demo=1(?:&|$)/.test(location.search) || /demo-standup|demo-retro/.test(location.hash);
  }

  function stars(group, dim, value) {
    var html = "";
    var n;
    for (n = 1; n <= 5; n++) {
      html += '<button type="button" class="film-star' + (n <= value ? " is-on" : "") + '" data-film-group="' +
        group + '" data-film-dim="' + dim + '" data-film-val="' + n + '" aria-label="' + esc(dim) + " " + n + ' of 5">★</button>';
    }
    return html;
  }

  function rateBlock(group, dims, scores, noteId) {
    return '<details class="film-drawer"><summary>Rate this step</summary><div class="film-rates">' +
      dims.map(function (dim) {
        return '<div class="film-rate"><span>' + esc(dim.label) + '</span><span class="film-stars">' +
          stars(group, dim.id, scores[dim.id] || 0) + "</span></div>";
      }).join("") +
      '<label class="film-note">Note<textarea id="' + noteId + '" rows="2" maxlength="280">' +
      esc(scores.note || "") + "</textarea></label></div></details>";
  }

  function lyricBlock(id) {
    return '<div class="film-lyrics" id="' + id + '" data-film-lyrics>' + lines.map(function (line, i) {
      return '<p class="karaoke-line film-line" data-idx="' + i + '">' + k().lineHtml(line.text) + "</p>";
    }).join("") + "</div>";
  }

  function curveSvg() {
    var note = k().curveNote(curves);
    var vol = curves && curves.volume ? curves.volume : [];
    var pitchSrc = curves && curves.pitch ? curves.pitch : [];
    var pitch = pitchSrc;
    var min = Infinity;
    var max = -Infinity;
    if (pitchSrc.length && pitchSrc[0].hz != null) {
      pitchSrc.forEach(function (pt) {
        if (pt.hz < min) min = pt.hz;
        if (pt.hz > max) max = pt.hz;
      });
      pitch = pitchSrc.map(function (pt) {
        return { t: pt.t, v: max > min ? (pt.hz - min) / (max - min) : 0.5 };
      });
    }
    function path(points) {
      var last = points.length ? points[points.length - 1].t : 1;
      if (!(last > 0)) last = 1;
      return points.map(function (pt, i) {
        var x = (pt.t / last) * 360;
        var y = 52 - 4 - pt.v * 44;
        return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
      }).join(" ");
    }
    return '<div class="film-curves"><svg viewBox="0 0 360 56" role="img" aria-label="' + esc(note || "Volume and pitch") + '">' +
      '<path class="curve-volume" d="' + path(vol) + '"></path>' +
      '<path class="curve-pitch" d="' + path(pitch) + '"></path></svg>' +
      (note ? '<p class="film-curve-note">' + esc(note) + "</p>" : "") +
      '<p class="film-fillers">Fillers ' + (review.fillers.count || 0) + "</p></div>";
  }

  function summaryHtml() {
    var rows = k().trendRows();
    var mine = k().summarizeReview(review);
    var breakdown = Object.keys(mine.breakdown || {}).sort().map(function (key) {
      return "<li><span>" + esc(key) + "</span><b>" + mine.breakdown[key] + "</b></li>";
    }).join("");
    function spark(key) {
      var values = rows.map(function (row) { return row[key]; });
      var d = k().sparkPath(values, 280, 42);
      var n = Math.max(1, values.length - 1);
      var marks = values.map(function (v, i) {
        var x;
        var y;
        if (typeof v !== "number" || !isFinite(v)) return "";
        x = (i / n) * 276 + 2;
        y = 40 - ((Math.max(1, Math.min(5, v)) - 1) / 4) * 36;
        return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.5"></circle>';
      }).join("");
      return '<svg viewBox="0 0 280 42" class="film-spark" aria-hidden="true"><path d="' + d + '"></path>' + marks + "</svg>";
    }
    function num(n) { return n == null ? "—" : String(n); }
    return '<div class="film-summary">' +
      '<h2>Film study</h2>' +
      '<div class="film-vvv">' +
      "<p><span>Vocal</span><strong>" + num(mine.vocal) + "</strong></p>" +
      "<p><span>Visual</span><strong>" + num(mine.visual) + "</strong></p>" +
      "<p><span>Verbal</span><strong>" + num(mine.verbal) + "</strong></p>" +
      "</div>" +
      "<p class=\"film-filler-total\">Fillers " + mine.fillers + "</p>" +
      (breakdown ? '<ul class="film-breakdown">' + breakdown + "</ul>" : "<p class=\"film-curve-note\">No fillers marked</p>") +
      '<label class="film-note">Single next fix<textarea id="film-next-fix" rows="2" maxlength="240">' +
      esc(review.nextFix || "") + "</textarea></label>" +
      "<h3>Across sessions</h3>" +
      '<p class="film-curve-note">Vocal</p>' + spark("vocal") +
      '<p class="film-curve-note">Visual</p>' + spark("visual") +
      '<ol class="film-trend">' + rows.map(function (row) {
        return "<li><span>" + esc(row.date || "") + " " + esc(row.title || row.slug) +
          "</span><b>" + num(row.vocal) + " / " + num(row.visual) + " / " + num(row.verbal) + "</b></li>";
      }).join("") + "</ol></div>";
  }

  function shell() {
    var video = session.video_id
      ? '<iframe id="film-video" title="Speaking video" allow="autoplay; encrypted-media" src="https://www.youtube-nocookie.com/embed/' +
        encodeURIComponent(session.video_id) + '?enablejsapi=1&autoplay=1&mute=1&rel=0"></iframe>'
      : '<p class="film-novideo">No video on this session. Visual ratings still save.</p>';
    return '<button type="button" class="karaoke-btn film-close" id="film-close" aria-label="Close film study">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.3 4.6 12 10.3l5.7-5.7 1.7 1.7L13.7 12l5.7 5.7-1.7 1.7L12 13.7l-5.7 5.7-1.7-1.7L10.3 12 4.6 6.3z"/></svg></button>' +
      '<div class="film-dots" role="tablist" aria-label="Film study steps">' +
      ["Vocal", "Visual", "Audio", "Summary"].map(function (label, i) {
        return '<button type="button" class="film-dot" data-film-go="' + i + '" aria-label="' + label + '"></button>';
      }).join("") + "</div>" +
      '<button type="button" class="karaoke-btn film-chevron up" data-film-dir="-1" aria-label="Previous step">⌃</button>' +
      '<button type="button" class="karaoke-btn film-chevron down" data-film-dir="1" aria-label="Next step">⌄</button>' +
      '<div class="film-feed" id="film-feed">' +
      '<section class="film-panel" data-step="1" aria-label="Step 1 vocal and verbal">' +
      '<p class="film-kicker">Step 1 · Vocal and verbal</p><h2 class="film-title">' + esc(session.title || "Speaking") + "</h2>" +
      '<div class="film-video is-dock">' + video + "</div>" + curveSvg() + lyricBlock("film-lyrics-a") +
      rateBlock("vocal", k().VOCAL_DIMS, review.vocal, "film-vocal-note") + "</section>" +
      '<section class="film-panel" data-step="2" aria-label="Step 2 visual only">' +
      '<p class="film-kicker">Step 2 · Visual only · muted</p>' +
      '<div class="film-video is-full"></div>' +
      '<p class="film-curve-note">Sound is off. Judge the body, not the voice.</p>' +
      rateBlock("visual", k().VISUAL_DIMS, review.visual, "film-visual-note") + "</section>" +
      '<section class="film-panel" data-step="3" aria-label="Step 3 audio only">' +
      '<p class="film-kicker">Step 3 · Audio only</p>' +
      '<button type="button" class="film-skip" data-film-go="3">Skip to summary</button>' +
      curveSvg() + lyricBlock("film-lyrics-b") + "</section>" +
      '<section class="film-panel" data-step="4" id="film-summary" aria-label="Summary">' + summaryHtml() + "</section>" +
      "</div>";
  }

  function host() {
    var el = document.getElementById("film-study");
    if (el) return el;
    el = document.createElement("div");
    el.id = "film-study";
    el.className = "film-study";
    el.hidden = true;
    document.body.appendChild(el);
    el.addEventListener("click", onClick);
    el.addEventListener("input", onInput);
    return el;
  }

  function go(index) {
    var feed = document.getElementById("film-feed");
    var next = Math.max(0, Math.min(3, index));
    if (!feed) return;
    feed.scrollTo({ top: next * feed.clientHeight, behavior: "smooth" });
    paintDots(next);
    syncMedia(next);
  }

  function paintDots(index) {
    document.querySelectorAll(".film-dot").forEach(function (dot, i) {
      dot.classList.toggle("is-on", i === index);
      dot.setAttribute("aria-current", i === index ? "true" : "false");
    });
    var up = document.querySelector(".film-chevron.up");
    var down = document.querySelector(".film-chevron.down");
    if (up) up.disabled = index <= 0;
    if (down) down.disabled = index >= 3;
  }

  function post(func) {
    if (!iframe || !iframe.contentWindow) return;
    var msg = JSON.stringify({ event: "command", func: func, args: [] });
    try { iframe.contentWindow.postMessage(msg, "*"); } catch (err) { /* cross-origin */ }
  }

  function syncMedia(step) {
    active = step;
    var panels = document.querySelectorAll(".film-panel");
    panels.forEach(function (panel, i) { panel.classList.toggle("is-active", i === step); });
    if (iframe) iframe.classList.toggle("is-hidden", step === 2 || step === 3);
    if (step === 0) {
      if (audio) audio.muted = false;
      if (audio && audio.src) audio.play().catch(function () {});
      post("mute");
      post("playVideo");
    } else if (step === 1) {
      if (audio) audio.pause();
      post("mute");
      post("playVideo");
    } else if (step === 2) {
      post("pauseVideo");
      if (audio) audio.muted = false;
      if (audio && audio.src) audio.play().catch(function () {});
    } else {
      if (audio) audio.pause();
      post("pauseVideo");
    }
  }

  function paintLyrics() {
    var box;
    var time;
    var state;
    var nodes;
    var row;
    var boxRect;
    var rowRect;
    if (!openNow || !audio) return;
    if (active !== 0 && active !== 2) return;
    time = isFinite(audio.currentTime) ? audio.currentTime : 0;
    state = k().highlightState(lines, time);
    box = document.getElementById(active === 2 ? "film-lyrics-b" : "film-lyrics-a");
    if (!box) return;
    nodes = box.querySelectorAll(".film-line");
    nodes.forEach(function (node, i) {
      var on = i === state.line;
      node.classList.toggle("is-active", on);
      node.querySelectorAll(".k-word[data-w]").forEach(function (word) {
        word.classList.toggle("is-on", on && Number(word.getAttribute("data-w")) === state.word);
      });
    });
    row = state.line >= 0 ? nodes[state.line] : null;
    if (!row) return;
    boxRect = box.getBoundingClientRect();
    rowRect = row.getBoundingClientRect();
    if (Math.abs((rowRect.top + rowRect.height / 2) - (boxRect.top + boxRect.height / 2)) < 28) return;
    box.scrollTo({
      top: box.scrollTop + (rowRect.top + rowRect.height / 2) - (boxRect.top + boxRect.height / 2),
      behavior: "smooth",
    });
  }

  function persist() {
    review.updated = new Date().toISOString();
    k().saveReview(null, review);
  }

  function refreshSummary() {
    var panel = document.getElementById("film-summary");
    if (!panel) return;
    var note = document.getElementById("film-next-fix");
    if (note && document.activeElement !== note) review.nextFix = note.value;
    panel.innerHTML = summaryHtml();
  }

  function onClick(event) {
    var goBtn = event.target.closest("[data-film-go]");
    var dir = event.target.closest("[data-film-dir]");
    var star = event.target.closest(".film-star");
    var line = event.target.closest(".film-line");
    if (event.target.closest("#film-close")) {
      close();
      return;
    }
    if (goBtn) {
      go(Number(goBtn.getAttribute("data-film-go")));
      return;
    }
    if (dir) {
      go(active + Number(dir.getAttribute("data-film-dir")));
      return;
    }
    if (star) {
      var group = star.getAttribute("data-film-group");
      var dim = star.getAttribute("data-film-dim");
      var val = Number(star.getAttribute("data-film-val"));
      if (!review[group]) return;
      review[group][dim] = review[group][dim] === val ? 0 : val;
      star.parentNode.querySelectorAll(".film-star").forEach(function (node) {
        node.classList.toggle("is-on", Number(node.getAttribute("data-film-val")) <= review[group][dim]);
      });
      persist();
      refreshSummary();
      return;
    }
    if (line && audio) {
      var idx = Number(line.getAttribute("data-idx"));
      if (!lines[idx]) return;
      try { audio.currentTime = lines[idx].start; } catch (err) { /* not seekable yet */ }
      audio.play().catch(function () {});
    }
  }

  function onInput(event) {
    var vocal = event.target.closest("#film-vocal-note");
    var visual = event.target.closest("#film-visual-note");
    var fix = event.target.closest("#film-next-fix");
    if (vocal) review.vocal.note = vocal.value;
    if (visual) review.visual.note = visual.value;
    if (fix) review.nextFix = fix.value;
    if (vocal || visual || fix) persist();
  }

  function seedDemoTrend() {
    if (!demoOn()) return;
    var bundle = k().demoBundle();
    var existing = k().loadFilm();
    if (existing.reviews["demo-retro"]) return;
    var retro = k().emptyReview(bundle.sessions["demo-retro"]);
    ["volume", "pitch", "pace", "pauses", "tonality"].forEach(function (id) { retro.vocal[id] = 3; });
    ["gestures", "posture", "eye", "face"].forEach(function (id) { retro.visual[id] = 3; });
    retro.nextFix = "Shorter open.";
    k().saveReview(null, retro);
  }

  function attachAudio() {
    audio = new Audio();
    audio.id = "film-audio";
    audio.preload = "auto";
    if (demoOn() && String(session.slug || "").indexOf("demo-") === 0) {
      var bytes = k().wavBytes(k().synthDemo(8000, 20), 8000);
      audio.src = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
      curves = k().curvesFromChannel(k().synthDemo(8000, 4), 8000);
      return Promise.resolve();
    }
    var scored = k().curvesFromScores(session, lines);
    curves = scored;
    if (!window.PrivateData || !PrivateData.hasToken || !PrivateData.hasToken()) return Promise.resolve();
    var paths = k().audioCandidates(session);
    var i = 0;
    function next() {
      if (i >= paths.length) return Promise.resolve();
      return PrivateData.blobUrl(paths[i++]).then(function (url) {
        audio.src = url;
        return fetch(url).then(function (res) { return res.arrayBuffer(); }).then(function (buf) {
          var Ctx = window.AudioContext || window.webkitAudioContext;
          if (!Ctx) return;
          var ctx = new Ctx();
          return ctx.decodeAudioData(buf.slice(0)).then(function (decoded) {
            curves = k().curvesFromChannel(decoded.getChannelData(0), decoded.sampleRate);
            if (ctx.close) ctx.close();
          });
        });
      }).catch(next);
    }
    return next();
  }

  function bindScroll() {
    var feed = document.getElementById("film-feed");
    if (!feed) return;
    feed.addEventListener("scroll", function () {
      var idx = Math.round(feed.scrollTop / Math.max(1, feed.clientHeight));
      if (idx < 0) idx = 0;
      if (idx > 3) idx = 3;
      paintDots(idx);
      if (idx !== active) syncMedia(idx);
    }, { passive: true });
  }

  function open(next) {
    if (!next || !window.Karaoke) return;
    if (window.KaraokeView) window.KaraokeView.close();
    session = next;
    lines = k().linesFromSession(session, "mine");
    seedDemoTrend();
    review = k().loadFilm().reviews[session.slug] || k().emptyReview(session);
    review.slug = session.slug;
    review.date = session.date || review.date;
    review.title = session.title || review.title;
    review.wordCount = k().wordCount(k().transcriptPlain(session));
    review.fillers = k().detectFillers(k().transcriptPlain(session));
    k().saveReview(null, review);
    attachAudio().then(function () {
      var el = host();
      el.innerHTML = shell();
      el.appendChild(audio);
      el.hidden = false;
      document.body.classList.add("film-open");
      openNow = true;
      iframe = document.getElementById("film-video");
      bindScroll();
      paintDots(0);
      syncMedia(0);
      if (timer) clearInterval(timer);
      timer = setInterval(paintLyrics, 90);
      var feed = document.getElementById("film-feed");
      if (feed) feed.scrollTop = 0;
    });
  }

  function placeVideo(step) {
    if (!iframe) return;
    var dock = document.querySelector('.film-panel[data-step="1"] .film-video');
    var full = document.querySelector('.film-panel[data-step="2"] .film-video');
    var target = step === 1 ? full : dock;
    if (target && iframe.parentNode !== target) target.appendChild(iframe);
  }

  var baseSync = syncMedia;
  syncMedia = function (step) {
    placeVideo(step);
    baseSync(step);
  };

  function close() {
    openNow = false;
    if (timer) clearInterval(timer);
    timer = 0;
    if (audio) {
      try { audio.pause(); } catch (err) { /* noop */ }
    }
    post("pauseVideo");
    var el = document.getElementById("film-study");
    if (el) el.hidden = true;
    document.body.classList.remove("film-open");
    active = 0;
  }

  document.addEventListener("click", function (event) {
    var button = event.target.closest("#open-film, [data-film-open]");
    if (!button || !window.SpeakingApp || !SpeakingApp.currentSession) return;
    event.preventDefault();
    open(SpeakingApp.currentSession());
  });

  window.FilmStudy = { open: open, close: close };
})();
