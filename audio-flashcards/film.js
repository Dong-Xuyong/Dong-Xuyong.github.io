/**
 * Vinh Giang 4-step vertical swipe-up Film-Study Review.
 * Step 1: Sound + Karaoke Lyrics (Vocal & Verbal)
 * Step 2: Muted Video (Body Language only)
 * Step 3: Audio-only + Karaoke Lyrics
 * Step 4: Summary & Cross-Session Trend
 */
(function () {
  "use strict";

  var ICONS = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.3 4.6 12 10.3l5.7-5.7 1.7 1.7L13.7 12l5.7 5.7-1.7 1.7L12 13.7l-5.7 5.7-1.7-1.7L10.3 12 4.6 6.3z"/></svg>',
  };

  var SPEEDS = [0.75, 1, 1.25];
  var STEP_META = [
    { label: "Vocal", aria: "Step 1: Vocal and Verbal" },
    { label: "Visual", aria: "Step 2: Body Language" },
    { label: "Audio", aria: "Step 3: Audio Only" },
    { label: "Summary", aria: "Step 4: Summary and Trend" },
  ];

  var active = 0; // 0..3
  var audio = null;
  var iframe = null;
  var session = null;
  var review = null;
  var curves = null;
  var lines = [];
  var timer = 0;
  var openNow = false;
  var playing = false;
  var speed = 1;
  var fallbackTime = 0;
  var fallbackOrigin = 0;
  var openSheetGroup = null; // null | "vocal" | "visual"
  var lastActiveLine = { 0: -2, 2: -2 };
  var userScrollUntil = { 0: 0, 2: 0 };
  var scrollRaf = 0;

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

  function currentTimeSec() {
    if (audio && audio.src && isFinite(audio.currentTime) && (playing || audio.currentTime > 0)) {
      return audio.currentTime;
    }
    if (!playing) return fallbackTime;
    return fallbackTime + ((performance.now() - fallbackOrigin) / 1000) * (speed || 1);
  }

  function totalDurationSec() {
    var lineEnd = lines.length ? (lines[lines.length - 1].end || 0) : 0;
    var aDur = audio && audio.src && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    return Math.max(lineEnd, aDur);
  }

  function post(func, args) {
    if (!iframe || !iframe.contentWindow) return;
    var msg = JSON.stringify({ event: "command", func: func, args: args || [] });
    try { iframe.contentWindow.postMessage(msg, "*"); } catch (err) { /* cross-origin */ }
  }

  function lyricBlock(id, stepIdx) {
    if (!lines.length) {
      return '<div class="film-lyrics" id="' + id + '" data-film-lyrics="' + stepIdx + '"><p class="film-novideo">No transcript lines for this session.</p></div>';
    }
    return (
      '<div class="film-lyrics" id="' + id + '" data-film-lyrics="' + stepIdx + '">' +
        lines.map(function (line, i) {
          return '<button type="button" class="karaoke-line film-line" data-idx="' + i + '">' + k().lineHtml(line.text) + "</button>";
        }).join("") +
      "</div>"
    );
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
        var y = 40 - 3 - pt.v * 34;
        return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
      }).join(" ");
    }
    var hasData = vol.length > 0 || pitch.length > 0;
    return (
      '<div class="film-curves">' +
        '<div class="film-curves-head">' +
          '<span class="film-kicker">Vocal curves</span>' +
          '<div class="film-legend">' +
            '<span class="film-legend-item"><i class="film-legend-dot film-legend-dot--vol"></i>Volume</span>' +
            '<span class="film-legend-item"><i class="film-legend-dot film-legend-dot--pitch"></i>Pitch</span>' +
          "</div>" +
        "</div>" +
        (hasData
          ? '<svg viewBox="0 0 360 44" preserveAspectRatio="none" role="img" aria-label="' + esc(note || "Volume and pitch") + '">' +
              '<path class="curve-volume" d="' + path(vol) + '"></path>' +
              '<path class="curve-pitch" d="' + path(pitch) + '"></path>' +
              '<line class="curve-playhead" x1="0" y1="0" x2="0" y2="44"></line>' +
            "</svg>"
          : "") +
        (note ? '<p class="film-curve-note">' + esc(note) + "</p>" : "") +
      "</div>"
    );
  }

  function speedRowHtml() {
    return (
      '<div class="film-audio-bar">' +
        '<div class="karaoke-speeds" role="group" aria-label="Playback speed">' +
          SPEEDS.map(function (r) {
            var on = Math.abs(r - speed) < 0.01;
            return '<button type="button" class="karaoke-speed' + (on ? " is-on" : "") + '" data-film-speed="' + r + '" aria-pressed="' + (on ? "true" : "false") + '">' + r + "×</button>";
          }).join("") +
        "</div>" +
        '<span class="karaoke-time" id="film-clock">' + k().formatClock(currentTimeSec()) + " / " + k().formatClock(totalDurationSec()) + "</span>" +
      "</div>"
    );
  }

  function dualTrendSvg(rows) {
    if (!rows.length) {
      return '<p class="film-curve-note">Rate sessions to build your cross-session trend.</p>';
    }
    var w = 320;
    var h = 76;
    var padL = 20;
    var padR = 10;
    var padT = 8;
    var padB = 18;
    var innerW = w - padL - padR;
    var innerH = h - padT - padB;
    var n = Math.max(1, rows.length - 1);

    function xFor(i) {
      return rows.length === 1 ? padL + innerW / 2 : padL + (i / n) * innerW;
    }
    function yFor(v) {
      return padT + innerH - ((Math.max(1, Math.min(5, v)) - 1) / 4) * innerH;
    }

    var grid = [1, 3, 5].map(function (v) {
      var y = yFor(v).toFixed(1);
      return (
        '<line class="film-spark-grid" x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '"></line>' +
        '<text class="film-spark-axis" x="4" y="' + (parseFloat(y) + 3).toFixed(1) + '">' + v + "</text>"
      );
    }).join("");

    function series(key, lineCls, dotCls) {
      var cmds = [];
      var dots = [];
      rows.forEach(function (row, i) {
        var v = row[key];
        if (typeof v !== "number" || !isFinite(v)) return;
        var x = xFor(i).toFixed(1);
        var y = yFor(v).toFixed(1);
        cmds.push((cmds.length ? "L" : "M") + x + " " + y);
        dots.push('<circle class="' + dotCls + '" cx="' + x + '" cy="' + y + '" r="3.5"></circle>');
      });
      var pathEl = cmds.length >= 2 ? '<path class="' + lineCls + '" d="' + cmds.join(" ") + '"></path>' : "";
      return pathEl + dots.join("");
    }

    var xLabels = rows.map(function (row, i) {
      if (rows.length > 4 && i !== 0 && i !== rows.length - 1 && i !== Math.floor(rows.length / 2)) return "";
      var txt = (row.date || row.slug || "").replace(/^\d{4}-/, "").slice(0, 10);
      return '<text class="film-spark-axis" text-anchor="middle" x="' + xFor(i).toFixed(1) + '" y="' + (h - 3) + '">' + esc(txt) + "</text>";
    }).join("");

    return (
      '<svg viewBox="0 0 ' + w + " " + h + '" class="film-spark" role="img" aria-label="Vocal and Visual score trend across sessions">' +
        grid +
        series("vocal", "film-spark-vocal", "film-spark-dot-vocal") +
        series("visual", "film-spark-visual", "film-spark-dot-visual") +
        xLabels +
      "</svg>" +
      '<div class="film-legend" style="margin-top:6px">' +
        '<span class="film-legend-item"><i class="film-legend-dot film-legend-dot--vol"></i>Vocal</span>' +
        '<span class="film-legend-item"><i class="film-legend-dot film-legend-dot--pitch"></i>Visual</span>' +
      "</div>"
    );
  }

  function summaryHtml() {
    var rows = k().trendRows();
    var mine = k().summarizeReview(review);
    var prog = k().reviewProgress(review);
    var rate = k().fillerRatePer100(mine.fillers, review.wordCount || 0);
    var breakdown = Object.keys(mine.breakdown || {})
      .sort(function (a, b) { return mine.breakdown[b] - mine.breakdown[a]; })
      .map(function (key) {
        return "<li><span>" + esc(key) + "</span><b>×" + mine.breakdown[key] + "</b></li>";
      }).join("");

    function num(n) { return n == null ? "—" : Number(n).toFixed(1); }

    return (
      '<div class="film-summary">' +
        '<div class="film-vvv">' +
          '<div class="film-vvv-cell film-vvv-cell--vocal">' +
            "<span>Vocal</span>" +
            "<strong>" + num(mine.vocal) + "</strong>" +
            '<button type="button" class="film-vvv-edit" data-open-sheet="vocal">' + prog.vocalRated + "/" + prog.vocalTotal + " · Rate</button>" +
          "</div>" +
          '<div class="film-vvv-cell film-vvv-cell--visual">' +
            "<span>Visual</span>" +
            "<strong>" + num(mine.visual) + "</strong>" +
            '<button type="button" class="film-vvv-edit" data-open-sheet="visual">' + prog.visualRated + "/" + prog.visualTotal + " · Rate</button>" +
          "</div>" +
          '<div class="film-vvv-cell film-vvv-cell--verbal">' +
            "<span>Verbal</span>" +
            "<strong>" + num(mine.verbal) + "</strong>" +
            '<span style="font-size:0.68rem">' + mine.fillers + " fillers</span>" +
          "</div>" +
        "</div>" +

        '<div class="film-summary-card">' +
          "<h3>Filler words</h3>" +
          '<div class="film-filler-row">' +
            '<p class="film-filler-total">' + mine.fillers + (mine.fillers === 1 ? " filler" : " fillers") + "</p>" +
            '<p class="film-filler-rate">' + (rate != null ? rate + " per 100 words" : (review.wordCount || 0) + " words") + "</p>" +
          "</div>" +
          (breakdown ? '<ul class="film-breakdown">' + breakdown + "</ul>" : '<p class="film-curve-note">No fillers detected in this take.</p>') +
        "</div>" +

        '<div class="film-summary-card">' +
          "<h3>Single concrete fix for next take</h3>" +
          '<label class="film-note" style="margin-top:0"><textarea id="film-next-fix" rows="2" maxlength="240" placeholder="One concrete thing to fix on the next take…">' +
            esc(review.nextFix || "") +
          "</textarea></label>" +
        "</div>" +

        '<div class="film-summary-card">' +
          "<h3>Cross-session trend</h3>" +
          dualTrendSvg(rows) +
          '<ol class="film-trend">' +
            rows.slice().reverse().map(function (row) {
              var cur = row.slug === review.slug ? ' class="is-current"' : "";
              return (
                "<li" + cur + ">" +
                  '<span class="film-trend-name">' + esc((row.date ? row.date + " · " : "") + (row.title || row.slug)) + "</span>" +
                  '<span class="film-trend-scores">' + num(row.vocal) + " / " + num(row.visual) + " / " + num(row.verbal) + "</span>" +
                "</li>"
              );
            }).join("") +
          "</ol>" +
        "</div>" +
      "</div>"
    );
  }

  function sheetHtml(group) {
    var dims = group === "vocal" ? k().VOCAL_DIMS : k().VISUAL_DIMS;
    var scores = review[group] || {};
    var prog = k().reviewProgress(review);
    var avg = group === "vocal" ? prog.vocalAvg : prog.visualAvg;
    var noteId = group === "vocal" ? "film-vocal-note" : "film-visual-note";
    var title = group === "vocal" ? "Rate Vocal & Verbal" : "Rate Body Language";
    var placeholder = group === "vocal"
      ? "One vocal note (e.g. drop pitch at sentence ends, pause before key point)…"
      : "One visual note (e.g. open palms above waist, steady eye contact)…";

    var rows = dims.map(function (dim) {
      var cur = scores[dim.id] || 0;
      var btns = "";
      for (var n = 1; n <= 5; n++) {
        btns += '<button type="button" class="film-star' + (n <= cur ? " is-on" : "") + '" ' +
          'data-film-group="' + group + '" data-film-dim="' + dim.id + '" data-film-val="' + n + '" ' +
          'aria-label="' + esc(dim.label) + " " + n + ' of 5" aria-pressed="' + (n === cur ? "true" : "false") + '">' +
          n + "</button>";
      }
      return (
        '<div class="film-rate">' +
          '<div class="film-rate-top">' +
            '<span class="film-rate-label">' + esc(dim.label) + "</span>" +
            '<span class="film-rate-val">' + (cur ? cur + " / 5" : "—") + "</span>" +
          "</div>" +
          (dim.hint ? '<p class="film-rate-hint">' + esc(dim.hint) + "</p>" : "") +
          '<div class="film-stars">' + btns + "</div>" +
        "</div>"
      );
    }).join("");

    return (
      '<div class="film-sheet-panel">' +
        '<div class="film-sheet-handle" aria-hidden="true"></div>' +
        '<div class="film-sheet-head">' +
          '<div><h3>' + title + "</h3>" +
          '<p class="film-curve-note">' + (avg != null ? "Average " + avg.toFixed(1) + " / 5" : "Tap 1–5 for each dimension") + "</p></div>" +
          '<button type="button" class="film-sheet-close" data-close-sheet>Done</button>' +
        "</div>" +
        '<div class="film-rates">' + rows + "</div>" +
        '<label class="film-note">Note<textarea id="' + noteId + '" rows="2" maxlength="280" placeholder="' + placeholder + '">' +
          esc(scores.note || "") +
        "</textarea></label>" +
      "</div>"
    );
  }

  function shell() {
    var hasVideo = Boolean(session && session.video_id);
    var fillerCount = review && review.fillers ? review.fillers.count : 0;
    var fillerText = fillerCount + (fillerCount === 1 ? " filler" : " fillers");
    var hasAudio = Boolean(audio && audio.src);
    var ytMuteParam = hasAudio ? "1" : "0";

    var dots = STEP_META.map(function (st, i) {
      return (
        '<button type="button" class="film-dot' + (i === 0 ? " is-on" : "") + '" data-film-go="' + i + '" aria-label="' + st.aria + '">' +
          "<span>" + (i + 1) + "</span>" +
          '<span class="film-dot-label">' + st.label + "</span>" +
        "</button>"
      );
    }).join("");

    var videoStage = hasVideo
      ? '<div class="film-video-stage" id="film-video-stage">' +
          '<iframe id="film-video" title="Speaking video" allow="autoplay; encrypted-media" ' +
          'referrerpolicy="strict-origin-when-cross-origin" ' +
          'src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(session.video_id) +
          "?enablejsapi=1&autoplay=0&mute=" + ytMuteParam + '&playsinline=1&rel=0"></iframe>' +
        "</div>"
      : "";

    return (
      '<div class="film-hud">' +
        '<div class="film-hud-inner">' +
          '<button type="button" class="karaoke-btn" id="film-close" aria-label="Close film study">' + ICONS.close + "</button>" +
          '<div class="film-dots" role="tablist" aria-label="Film study steps">' + dots + "</div>" +
          '<div class="film-nav-arrows">' +
            '<button type="button" class="karaoke-btn film-chevron up" data-film-dir="-1" aria-label="Previous step">⌃</button>' +
            '<button type="button" class="karaoke-btn film-chevron down" data-film-dir="1" aria-label="Next step">⌄</button>' +
          "</div>" +
        "</div>" +
      "</div>" +

      videoStage +

      '<div class="film-feed" id="film-feed">' +
        '<section class="film-panel" data-step="1" aria-label="Step 1 vocal and verbal">' +
          '<div class="film-panel-inner">' +
            '<div class="film-step-head">' +
              '<div style="min-width:0">' +
                '<p class="film-kicker">Step 1 of 4 · Vocal &amp; Verbal</p>' +
                '<h2 class="film-title">' + esc(session.title || "Speaking") + "</h2>" +
              "</div>" +
              '<span class="film-status-pill" id="film-sound-pill">Sound on</span>' +
            "</div>" +
            (hasVideo ? '<div class="film-video-slot film-video-slot--dock" data-video-slot="0"></div>' : "") +
            curveSvg() +
            lyricBlock("film-lyrics-a", 0) +
            '<div class="film-dock">' +
              '<button type="button" class="karaoke-btn karaoke-btn--primary" data-film-play aria-label="Play or pause">' + ICONS.play + "</button>" +
              '<button type="button" class="film-dock-cta" data-open-sheet="vocal" id="film-cta-vocal">Rate Vocal · 0/5</button>' +
              '<button type="button" class="film-dock-next" data-film-go="1">Visual ⌄</button>' +
            "</div>" +
          "</div>" +
        "</section>" +

        '<section class="film-panel" data-step="2" aria-label="Step 2 visual only">' +
          '<div class="film-panel-inner">' +
            '<div class="film-step-head">' +
              '<div style="min-width:0">' +
                '<p class="film-kicker">Step 2 of 4 · Body Language</p>' +
                '<h2 class="film-title">Watch muted — gestures, posture, eyes</h2>' +
              "</div>" +
              '<span class="film-status-pill is-muted">Muted</span>' +
            "</div>" +
            (hasVideo
              ? '<div class="film-video-slot film-video-slot--full" data-video-slot="1"></div>'
              : '<div class="film-video-slot film-video-slot--full"><p class="film-novideo">No video on this session. Visual ratings still save.</p></div>') +
            '<div class="film-dock">' +
              '<button type="button" class="karaoke-btn karaoke-btn--primary" data-film-play aria-label="Play or pause">' + ICONS.play + "</button>" +
              '<button type="button" class="film-dock-cta" data-open-sheet="visual" id="film-cta-visual">Rate Visual · 0/4</button>' +
              '<button type="button" class="film-dock-next" data-film-go="2">Audio ⌄</button>' +
            "</div>" +
          "</div>" +
        "</section>" +

        '<section class="film-panel" data-step="3" aria-label="Step 3 audio only">' +
          '<div class="film-panel-inner">' +
            '<div class="film-step-head">' +
              '<div style="min-width:0">' +
                '<p class="film-kicker">Step 3 of 4 · Audio Only</p>' +
                '<h2 class="film-title">No video — listen purely to your voice</h2>' +
              "</div>" +
              '<span class="film-status-pill">' + esc(fillerText) + "</span>" +
            "</div>" +
            speedRowHtml() +
            curveSvg() +
            lyricBlock("film-lyrics-b", 2) +
            '<div class="film-dock">' +
              '<button type="button" class="karaoke-btn karaoke-btn--primary" data-film-play aria-label="Play or pause">' + ICONS.play + "</button>" +
              '<button type="button" class="film-dock-cta" data-film-go="3">Summary &amp; Trend ⌄</button>' +
            "</div>" +
          "</div>" +
        "</section>" +

        '<section class="film-panel" data-step="4" aria-label="Step 4 summary">' +
          '<div class="film-panel-inner">' +
            '<div class="film-step-head">' +
              '<div style="min-width:0">' +
                '<p class="film-kicker">Step 4 of 4 · Summary &amp; Trend</p>' +
                '<h2 class="film-title">' + esc(session.title || "Speaking") + "</h2>" +
              "</div>" +
            "</div>" +
            '<div class="film-summary-scroll" id="film-summary">' + summaryHtml() + "</div>" +
          "</div>" +
        "</section>" +
      "</div>" +

      '<div class="film-sheet" id="film-sheet" role="dialog" aria-modal="true" aria-label="Rate this step" hidden></div>'
    );
  }

  function host() {
    var el = document.getElementById("film-study");
    if (el) return el;
    el = document.createElement("div");
    el.id = "film-study";
    el.className = "film-study";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Film-study review");
    el.hidden = true;
    document.body.appendChild(el);
    el.addEventListener("click", onClick);
    el.addEventListener("input", onInput);
    return el;
  }

  function positionVideoStage() {
    var stage = document.getElementById("film-video-stage");
    if (!stage) return;
    if (active > 1) {
      stage.classList.add("is-hidden");
      return;
    }
    var slot = document.querySelector('[data-video-slot="' + active + '"]');
    if (!slot) {
      stage.classList.add("is-hidden");
      return;
    }
    var rect = slot.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) {
      stage.classList.add("is-hidden");
      return;
    }
    stage.classList.remove("is-hidden");
    stage.style.left = Math.round(rect.left) + "px";
    stage.style.top = Math.round(rect.top) + "px";
    stage.style.width = Math.round(rect.width) + "px";
    stage.style.height = Math.round(rect.height) + "px";
  }

  function paintPlayBtns() {
    var icon = playing ? ICONS.pause : ICONS.play;
    document.querySelectorAll("#film-study [data-film-play]").forEach(function (btn) {
      var want = playing ? "pause" : "play";
      if (btn.getAttribute("data-icon") !== want) {
        btn.innerHTML = icon;
        btn.setAttribute("data-icon", want);
      }
      btn.setAttribute("aria-pressed", playing ? "true" : "false");
      btn.setAttribute("aria-label", playing ? "Pause" : "Play");
    });
  }

  function paintSpeedBtns() {
    document.querySelectorAll("#film-study [data-film-speed]").forEach(function (btn) {
      var on = Math.abs(Number(btn.getAttribute("data-film-speed")) - speed) < 0.01;
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function paintCtas() {
    var prog = k().reviewProgress(review);
    var vocalBtn = document.getElementById("film-cta-vocal");
    if (vocalBtn) {
      vocalBtn.textContent = prog.vocalAvg != null
        ? "Vocal · " + prog.vocalAvg.toFixed(1) + " (" + prog.vocalRated + "/" + prog.vocalTotal + ")"
        : "Rate Vocal · " + prog.vocalRated + "/" + prog.vocalTotal;
    }
    var visualBtn = document.getElementById("film-cta-visual");
    if (visualBtn) {
      visualBtn.textContent = prog.visualAvg != null
        ? "Visual · " + prog.visualAvg.toFixed(1) + " (" + prog.visualRated + "/" + prog.visualTotal + ")"
        : "Rate Visual · " + prog.visualRated + "/" + prog.visualTotal;
    }
  }

  function paintDots(index) {
    document.querySelectorAll("#film-study .film-dot").forEach(function (dot, i) {
      dot.classList.toggle("is-on", i === index);
      dot.setAttribute("aria-current", i === index ? "step" : "false");
    });
    var up = document.querySelector("#film-study .film-chevron.up");
    var down = document.querySelector("#film-study .film-chevron.down");
    if (up) up.disabled = index <= 0;
    if (down) down.disabled = index >= 3;
  }

  function applyMute(step) {
    var hasAudio = Boolean(audio && audio.src);
    var m = k().filmMuteState(step, hasAudio);
    if (audio) audio.muted = m.audioMuted;
    post(m.videoMuted ? "mute" : "unMute");
    var root = document.getElementById("film-study");
    if (root) {
      root.setAttribute("data-step", String(step + 1));
      root.setAttribute("data-muted", m.muted ? "true" : "false");
    }
    var stage = document.getElementById("film-video-stage");
    if (stage) stage.setAttribute("data-muted", m.muted ? "true" : "false");
    return m;
  }

  function syncMedia(step) {
    active = step;
    var panels = document.querySelectorAll("#film-study .film-panel");
    panels.forEach(function (panel, i) { panel.classList.toggle("is-active", i === step); });
    var m = applyMute(step);
    positionVideoStage();

    if (step === 3) {
      fallbackTime = currentTimeSec();
      playing = false;
      if (audio) audio.pause();
      post("pauseVideo");
      refreshSummary();
    } else {
      playing = true;
      fallbackOrigin = performance.now();
      if (m.audioPlay && audio && audio.src) {
        audio.playbackRate = speed;
        audio.play().catch(function () {});
      } else if (audio) {
        fallbackTime = currentTimeSec();
        audio.pause();
      }
      post(m.videoPlay ? "playVideo" : "pauseVideo");
    }
    paintPlayBtns();
  }

  function togglePlay() {
    if (playing) {
      fallbackTime = currentTimeSec();
      playing = false;
      if (audio) audio.pause();
      post("pauseVideo");
    } else {
      playing = true;
      fallbackOrigin = performance.now();
      applyMute(active);
      if (active !== 1 && audio && audio.src) {
        audio.playbackRate = speed;
        audio.play().catch(function () {});
      }
      if (active === 0 || active === 1) post("playVideo");
    }
    paintPlayBtns();
  }

  function setSpeed(next) {
    if (SPEEDS.indexOf(next) === -1) return;
    fallbackTime = currentTimeSec();
    fallbackOrigin = performance.now();
    speed = next;
    if (audio) audio.playbackRate = speed;
    post("setPlaybackRate", [speed]);
    paintSpeedBtns();
  }

  function go(index) {
    var feed = document.getElementById("film-feed");
    var next = Math.max(0, Math.min(3, index));
    if (openSheetGroup) closeSheet();
    if (!feed) return;
    feed.scrollTo({ top: next * feed.clientHeight, behavior: "smooth" });
    paintDots(next);
    if (next !== active) syncMedia(next);
    else positionVideoStage();
  }

  function openSheet(group) {
    if (group !== "vocal" && group !== "visual") return;
    openSheetGroup = group;
    var sh = document.getElementById("film-sheet");
    if (!sh) return;
    sh.innerHTML = sheetHtml(group);
    sh.hidden = false;
  }

  function closeSheet() {
    openSheetGroup = null;
    var sh = document.getElementById("film-sheet");
    if (sh) sh.hidden = true;
  }

  function paintLyrics() {
    if (!openNow) return;
    var time = currentTimeSec();
    var dur = totalDurationSec();
    var clk = document.getElementById("film-clock");
    if (clk) clk.textContent = k().formatClock(time) + " / " + k().formatClock(dur);

    if (dur > 0) {
      var x = (Math.max(0, Math.min(1, time / dur)) * 360).toFixed(1);
      document.querySelectorAll("#film-study .curve-playhead").forEach(function (ln) {
        ln.setAttribute("x1", x);
        ln.setAttribute("x2", x);
      });
    }

    if (active !== 0 && active !== 2) return;
    var state = k().highlightState(lines, time);
    var box = document.getElementById(active === 2 ? "film-lyrics-b" : "film-lyrics-a");
    if (!box) return;
    var nodes = box.querySelectorAll(".film-line");
    nodes.forEach(function (node, i) {
      var on = i === state.line;
      node.classList.toggle("is-active", on);
      node.querySelectorAll(".k-word[data-w]").forEach(function (word) {
        var idx = Number(word.getAttribute("data-w"));
        word.classList.toggle("is-on", on && idx === state.word);
        word.classList.toggle("is-past", on && state.word >= 0 && idx < state.word);
      });
    });

    if (state.line >= 0 && state.line !== lastActiveLine[active] && Date.now() >= (userScrollUntil[active] || 0)) {
      lastActiveLine[active] = state.line;
      var row = nodes[state.line];
      if (!row) return;
      var boxRect = box.getBoundingClientRect();
      var rowRect = row.getBoundingClientRect();
      if (Math.abs((rowRect.top + rowRect.height / 2) - (boxRect.top + boxRect.height / 2)) < 24) return;
      box.scrollTo({
        top: box.scrollTop + (rowRect.top + rowRect.height / 2) - (boxRect.top + boxRect.height / 2),
        behavior: "smooth",
      });
    }
  }

  function persist() {
    review.updated = new Date().toISOString();
    k().saveReview(null, review);
    paintCtas();
  }

  function refreshSummary() {
    var panel = document.getElementById("film-summary");
    if (!panel) return;
    var note = document.getElementById("film-next-fix");
    var keepFocus = note && document.activeElement === note;
    var sel = keepFocus ? note.selectionStart : null;
    if (note && !keepFocus) review.nextFix = note.value;
    panel.innerHTML = summaryHtml();
    if (keepFocus) {
      var fresh = document.getElementById("film-next-fix");
      if (fresh) {
        fresh.focus();
        if (typeof sel === "number") fresh.setSelectionRange(sel, sel);
      }
    }
  }

  function onClick(event) {
    if (event.target.id === "film-sheet") {
      closeSheet();
      return;
    }
    if (event.target.closest("#film-close")) {
      close();
      return;
    }
    if (event.target.closest("[data-close-sheet]")) {
      closeSheet();
      return;
    }
    var sheetTrigger = event.target.closest("[data-open-sheet]");
    if (sheetTrigger) {
      openSheet(sheetTrigger.getAttribute("data-open-sheet"));
      return;
    }
    var goBtn = event.target.closest("[data-film-go]");
    if (goBtn) {
      go(Number(goBtn.getAttribute("data-film-go")));
      return;
    }
    var dir = event.target.closest("[data-film-dir]");
    if (dir) {
      go(active + Number(dir.getAttribute("data-film-dir")));
      return;
    }
    var playBtn = event.target.closest("[data-film-play]");
    if (playBtn) {
      togglePlay();
      return;
    }
    var speedBtn = event.target.closest("[data-film-speed]");
    if (speedBtn) {
      setSpeed(Number(speedBtn.getAttribute("data-film-speed")));
      return;
    }
    var star = event.target.closest(".film-star");
    if (star) {
      var group = star.getAttribute("data-film-group");
      var dim = star.getAttribute("data-film-dim");
      var val = Number(star.getAttribute("data-film-val"));
      if (!review[group]) return;
      review[group][dim] = review[group][dim] === val ? 0 : val;
      persist();
      refreshSummary();
      if (openSheetGroup === group) {
        var sh = document.getElementById("film-sheet");
        if (sh) sh.innerHTML = sheetHtml(group);
      }
      return;
    }
    var line = event.target.closest(".film-line");
    if (line) {
      var idx = Number(line.getAttribute("data-idx"));
      if (!lines[idx]) return;
      userScrollUntil[0] = 0;
      userScrollUntil[2] = 0;
      lastActiveLine[0] = -2;
      lastActiveLine[2] = -2;
      fallbackTime = lines[idx].start;
      fallbackOrigin = performance.now();
      if (audio && audio.src) {
        try { audio.currentTime = lines[idx].start; } catch (err) { /* not seekable yet */ }
        audio.play().catch(function () {});
      }
      post("seekTo", [lines[idx].start, true]);
      playing = true;
      paintPlayBtns();
      paintLyrics();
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
    audio.addEventListener("ended", function () {
      playing = false;
      paintPlayBtns();
    });
    if (demoOn() && String(session.slug || "").indexOf("demo-") === 0) {
      var bytes = k().wavBytes(k().synthDemo(8000, 20), 8000);
      audio.src = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
      curves = k().curvesFromChannel(k().synthDemo(8000, 4), 8000);
      return Promise.resolve();
    }
    curves = k().curvesFromScores(session, lines);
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
      positionVideoStage();
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(function () {
        scrollRaf = 0;
        var idx = Math.round(feed.scrollTop / Math.max(1, feed.clientHeight));
        if (idx < 0) idx = 0;
        if (idx > 3) idx = 3;
        paintDots(idx);
        if (idx !== active) syncMedia(idx);
        else positionVideoStage();
      });
    }, { passive: true });

    document.querySelectorAll("#film-study [data-film-lyrics]").forEach(function (box) {
      var st = Number(box.getAttribute("data-film-lyrics")) || 0;
      var pause = function () { userScrollUntil[st] = Date.now() + 2400; };
      box.addEventListener("wheel", pause, { passive: true });
      box.addEventListener("touchmove", pause, { passive: true });
    });
  }

  function open(next) {
    if (!next || !window.Karaoke) return;
    if (window.KaraokeView) window.KaraokeView.close();
    close();
    session = next;
    lines = k().linesFromSession(session, "mine");
    speed = 1;
    fallbackTime = 0;
    fallbackOrigin = performance.now();
    lastActiveLine = { 0: -2, 2: -2 };
    userScrollUntil = { 0: 0, 2: 0 };
    openSheetGroup = null;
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
      paintCtas();
      paintSpeedBtns();
      paintDots(0);
      syncMedia(0);
      if (timer) clearInterval(timer);
      timer = setInterval(paintLyrics, 90);
      var feed = document.getElementById("film-feed");
      if (feed) feed.scrollTop = 0;
      requestAnimationFrame(positionVideoStage);
    });
  }

  function close() {
    openNow = false;
    playing = false;
    openSheetGroup = null;
    if (timer) clearInterval(timer);
    timer = 0;
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    scrollRaf = 0;
    if (audio) {
      try { audio.pause(); } catch (err) { /* noop */ }
    }
    post("pauseVideo");
    var el = document.getElementById("film-study");
    if (el) el.hidden = true;
    document.body.classList.remove("film-open");
    active = 0;
  }

  window.addEventListener("resize", function () {
    if (openNow) positionVideoStage();
  });

  document.addEventListener("keydown", function (event) {
    if (!openNow) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (openSheetGroup) closeSheet();
      else close();
      return;
    }
    var tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : "";
    if (tag === "textarea" || tag === "input" || openSheetGroup) return;
    if (event.key === "ArrowDown" || event.key === "PageDown") {
      event.preventDefault();
      go(active + 1);
    } else if (event.key === "ArrowUp" || event.key === "PageUp") {
      event.preventDefault();
      go(active - 1);
    } else if (event.key === " " || event.code === "Space") {
      if (tag !== "button") {
        event.preventDefault();
        togglePlay();
      }
    }
  });

  function resolveSession(button) {
    if (!window.SpeakingApp) return null;
    var slug = button.getAttribute("data-film-open");
    if (slug && SpeakingApp.sessionBySlug) {
      var found = SpeakingApp.sessionBySlug(slug);
      if (found) return found;
    }
    return SpeakingApp.currentSession ? SpeakingApp.currentSession() : null;
  }

  document.addEventListener("click", function (event) {
    var button = event.target.closest("#open-film, [data-film-open]");
    if (!button) return;
    var current = resolveSession(button);
    if (!current) return;
    event.preventDefault();
    open(current);
  });

  window.FilmStudy = {
    open: open,
    close: close,
    go: go,
    openSheet: openSheet,
    closeSheet: closeSheet,
    activeStep: function () { return active; },
    isOpen: function () { return openNow; },
  };
})();
