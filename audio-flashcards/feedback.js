/**
 * Take feedback from a real transcript and/or audio timings.
 * Never invents measurements. DOM-free.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.TakeFeedback = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var HEDGE_WORDS = ["probably", "maybe", "perhaps", "guess"];
  var PAUSE_GAP_SEC = 0.45;

  function karaoke() {
    if (typeof globalThis !== "undefined" && globalThis.Karaoke) return globalThis.Karaoke;
    try { return require("./karaoke.js"); } catch (err) { return null; }
  }

  function wordCount(text) {
    var k = karaoke();
    if (k && k.wordCount) return k.wordCount(text);
    var parts = String(text == null ? "" : text).match(/\S+/g);
    return parts ? parts.length : 0;
  }

  function detectFillers(text) {
    var k = karaoke();
    if (k && k.detectFillers) return k.detectFillers(text);
    return { count: 0, spans: [], breakdown: {} };
  }

  function detectHedges(text) {
    var raw = String(text == null ? "" : text);
    var breakdown = {};
    var count = 0;
    HEDGE_WORDS.forEach(function (word) {
      var re = new RegExp("\\b" + word + "\\b", "gi");
      var m;
      var n = 0;
      while ((m = re.exec(raw))) n += 1;
      if (n) {
        breakdown[word] = n;
        count += n;
      }
    });
    var kind = raw.match(/\bkind of\b/gi);
    if (kind && kind.length) {
      breakdown["kind of"] = kind.length;
      count += kind.length;
    }
    return { count: count, breakdown: breakdown };
  }

  function pausesFromSegments(segments) {
    var segs = Array.isArray(segments) ? segments : [];
    var pauses = [];
    for (var i = 1; i < segs.length; i++) {
      var prev = segs[i - 1];
      var cur = segs[i];
      if (!prev || !cur) continue;
      if (typeof prev.end !== "number" || typeof cur.start !== "number") continue;
      var gap = cur.start - prev.end;
      if (gap >= PAUSE_GAP_SEC) {
        pauses.push({ start: prev.end, end: cur.start, duration: Math.round(gap * 100) / 100 });
      }
    }
    return pauses;
  }

  function pausesFromSilence(samples, sampleRate, threshold, minSec) {
    if (!samples || !samples.length || !(sampleRate > 0)) return null;
    var thr = typeof threshold === "number" ? threshold : 0.02;
    var min = typeof minSec === "number" ? minSec : PAUSE_GAP_SEC;
    var pauses = [];
    var silentStart = null;
    for (var i = 0; i < samples.length; i++) {
      var silent = Math.abs(samples[i]) < thr;
      if (silent && silentStart == null) silentStart = i;
      if (!silent && silentStart != null) {
        var dur = (i - silentStart) / sampleRate;
        if (dur >= min) {
          pauses.push({
            start: silentStart / sampleRate,
            end: i / sampleRate,
            duration: Math.round(dur * 100) / 100,
          });
        }
        silentStart = null;
      }
    }
    if (silentStart != null) {
      var tail = (samples.length - silentStart) / sampleRate;
      if (tail >= min) {
        pauses.push({
          start: silentStart / sampleRate,
          end: samples.length / sampleRate,
          duration: Math.round(tail * 100) / 100,
        });
      }
    }
    var duration = samples.length / sampleRate;
    return pauses.filter(function (pause) {
      return pause.start > 0.02 && pause.end < duration - 0.02;
    });
  }

  function segmentFromFinal(text, elapsedSec, previousEnd) {
    var clean = String(text == null ? "" : text).trim();
    if (!clean) return null;
    var words = clean.split(/\s+/).filter(Boolean).length;
    var est = Math.max(0.35, words * 0.32);
    var end = Math.round(Math.max(0, elapsedSec) * 100) / 100;
    var start = Math.max(0, end - est);
    if (typeof previousEnd === "number" && start < previousEnd) start = previousEnd;
    start = Math.round(start * 100) / 100;
    if (start > end) start = end;
    return { start: start, end: end, text: clean };
  }

  function paceWpm(words, durationSec) {
    if (!(words > 0) || !(durationSec > 0)) return null;
    return Math.round((words / durationSec) * 60);
  }

  function restartCount(text) {
    var n = 0;
    String(text || "").split(/[\n.!?]+/).forEach(function (part) {
      var s = String(part || "").replace(/^[\s"'“”‘’(\[]+/, "");
      if (!s) return;
      if (/^([A-Za-z][A-Za-z']*(?:\s+[A-Za-z][A-Za-z']*){0,2})\s+\1\b/i.test(s)) n += 1;
    });
    return n;
  }

  function habitHits(habits, metrics) {
    var ids = Array.isArray(habits) ? habits : [];
    return ids.map(function (habit) {
      var id = typeof habit === "string" ? habit : habit && habit.id;
      var label = typeof habit === "string" ? habit : (habit && (habit.label || habit.id)) || id;
      var hit = null;
      if (id === "fillers-hedges" && metrics.fillers) {
        hit = (metrics.fillers.count || 0) + (metrics.hedges ? metrics.hedges.count : 0);
      } else if (id === "restarts" && metrics.restarts != null) {
        hit = metrics.restarts;
      } else if (id === "filling-silence" && metrics.pauseCount != null) {
        hit = metrics.pauseCount === 0 ? 1 : 0;
      }
      return { id: id, label: label, count: hit };
    });
  }

  function oneFix(metrics, habits, focus) {
    var chosen = Array.isArray(habits) ? habits : [];
    var ids = chosen.map(function (h) { return typeof h === "string" ? h : h && h.id; });
    if (metrics.transcript && ids.indexOf("fillers-hedges") !== -1 && metrics.fillers && metrics.fillers.count > 0) {
      return "Replace the next filler with a short pause.";
    }
    if (metrics.transcript && ids.indexOf("restarts") !== -1 && metrics.restarts > 0) {
      return "Say the sentence once, finish it, then pause.";
    }
    if (metrics.pauseCount === 0 && metrics.durationSec > 8) {
      return "Leave a beat of silence after the first point.";
    }
    var mapped = focusFix(focus);
    if (mapped) return mapped;
    if (chosen[0]) {
      var first = chosen[0];
      return (first.fix || first.label || "Keep the next take to one change.");
    }
    return "Pick one habit and keep the next take to that change.";
  }

  function onePraise(metrics) {
    if (metrics.wpm != null && metrics.wpm >= 110 && metrics.wpm <= 160) {
      return "Pace stayed in a clear speaking range.";
    }
    if (metrics.fillers && metrics.transcript && metrics.fillers.count === 0 && metrics.wordCount >= 12) {
      return "No fillers showed up in this transcript.";
    }
    if (metrics.pauseCount > 0 && metrics.durationSec != null && metrics.durationSec >= 10) {
      return "You left audible pauses in the take.";
    }
    if (metrics.durationSec > 0) {
      return "You finished a take and can play it back.";
    }
    return "You completed the take.";
  }

  function focusFix(focus) {
    var key = String(focus || "").toLowerCase();
    if (!key) return "";
    if (key.indexOf("ending") !== -1 || key.indexOf("pitch") !== -1) return "Land the last word with a downward pitch.";
    if (key.indexOf("filler") !== -1) return "Replace the next filler with a short pause.";
    if (key.indexOf("restart") !== -1) return "Say the sentence once, finish it, then pause.";
    if (key.indexOf("pause") !== -1) return "Leave a beat of silence after the first point.";
    if (key.indexOf("volume") !== -1) return "Send the voice to the far wall and hold it to the last word.";
    if (key.indexOf("pace") !== -1) return "Slow down on the line that has to land.";
    return "Work on " + focus + " in the next take.";
  }

  function annotateTranscript(text, segments) {
    var raw = String(text == null ? "" : text);
    if (!raw.trim()) return "";
    if (Array.isArray(segments) && segments.length) {
      return segments.map(function (seg, i) {
        var html = annotatePlain(seg && seg.text ? seg.text : "");
        var next = segments[i + 1];
        if (next && typeof seg.end === "number" && typeof next.start === "number" && next.start - seg.end >= PAUSE_GAP_SEC) {
          html += ' <span class="fb-pause">pause</span> ';
        }
        return html;
      }).join(" ");
    }
    return annotatePlain(raw);
  }

  function annotatePlain(text) {
    var raw = String(text == null ? "" : text);
    if (!raw.trim()) return "";
    var fillers = detectFillers(raw);
    var re = /\s+|\S+/g;
    var html = "";
    var m;
    function esc(s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    while ((m = re.exec(raw))) {
      var tok = m[0];
      if (/^\s+$/.test(tok)) {
        html += esc(tok);
        continue;
      }
      var start = m.index;
      var end = start + tok.length;
      var filler = fillers.spans.some(function (span) {
        return start < span.end && end > span.start;
      });
      html += filler ? '<mark class="fb-filler">' + esc(tok) + "</mark>" : esc(tok);
    }
    return html;
  }

  function analyzeTake(input) {
    var opts = input || {};
    var transcript = typeof opts.transcript === "string" ? opts.transcript.trim() : "";
    var durationSec = typeof opts.durationSec === "number" && opts.durationSec > 0 ? opts.durationSec : null;
    var segments = Array.isArray(opts.segments) ? opts.segments : [];
    var metrics = {
      hasTranscript: !!transcript,
      transcript: transcript,
      durationSec: durationSec,
      wordCount: transcript ? wordCount(transcript) : null,
      fillers: null,
      hedges: null,
      wpm: null,
      pauses: null,
      pauseCount: null,
      restarts: null,
      sources: [],
    };
    if (transcript) {
      metrics.fillers = detectFillers(transcript);
      metrics.hedges = detectHedges(transcript);
      metrics.restarts = restartCount(transcript);
      metrics.sources.push("transcript");
    }
    if (segments.length) {
      metrics.pauses = pausesFromSegments(segments);
      metrics.pauseCount = metrics.pauses.length;
      metrics.sources.push("segment-timings");
      if (durationSec == null) {
        var last = segments[segments.length - 1];
        if (last && typeof last.end === "number") durationSec = last.end;
        metrics.durationSec = durationSec;
      }
    } else if (opts.silencePauses && Array.isArray(opts.silencePauses)) {
      metrics.pauses = opts.silencePauses;
      metrics.pauseCount = opts.silencePauses.length;
      metrics.sources.push("audio-silence");
    }
    if (metrics.wordCount != null && metrics.durationSec) {
      metrics.wpm = paceWpm(metrics.wordCount, metrics.durationSec);
    }
    var habits = opts.habits || [];
    return {
      metrics: metrics,
      praise: onePraise(metrics),
      fix: oneFix(metrics, habits, opts.focus),
      habits: habitHits(habits, metrics),
      annotatedHtml: transcript ? annotateTranscript(transcript, segments) : "",
      canScore: !!(transcript || metrics.pauseCount != null || metrics.wpm != null),
    };
  }

  return {
    PAUSE_GAP_SEC: PAUSE_GAP_SEC,
    detectHedges: detectHedges,
    pausesFromSegments: pausesFromSegments,
    pausesFromSilence: pausesFromSilence,
    segmentFromFinal: segmentFromFinal,
    paceWpm: paceWpm,
    restartCount: restartCount,
    annotateTranscript: annotateTranscript,
    focusFix: focusFix,
    analyzeTake: analyzeTake,
  };
});
