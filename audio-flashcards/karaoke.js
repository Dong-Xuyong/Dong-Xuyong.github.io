/**
 * Karaoke timing, filler detection, vocal curves, and film-study scores.
 * Pure helpers. Deck files and speaking-data JSON stay untouched.
 * Practice ratings live in localStorage key speaking-film-study.
 * speaking-coach-practice and speaking-self-rating:* are never written here.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Karaoke = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SPEECH_RATE = 0.95;
  var FILM_KEY = "speaking-film-study";
  var COACH_KEY = "speaking-coach-practice";

  var VOCAL_DIMS = [
    { id: "volume", label: "Volume", hint: "Healthy 5/10 presence, energy held to the end" },
    { id: "pitch", label: "Pitch / Melody", hint: "Variety, and a lower pitch to land the sentence" },
    { id: "pace", label: "Pace", hint: "Slow down on the words that matter" },
    { id: "pauses", label: "Pauses", hint: "Auditory white space instead of fillers" },
    { id: "tonality", label: "Tonality / Confidence", hint: "Conviction that matches the words" },
  ];

  var VISUAL_DIMS = [
    { id: "gestures", label: "Hand gestures", hint: "A gesture that means something, no fidgeting" },
    { id: "posture", label: "Posture", hint: "Open, grounded stance" },
    { id: "eye", label: "Eye contact", hint: "Steady contact with the lens" },
    { id: "face", label: "Facial expression", hint: "The face matches the words" },
  ];

  var FILLER_PHRASES = ["you know", "kind of", "sort of"];
  var FILLER_WORDS = ["um", "uh", "uhm", "er", "ah", "like", "actually", "basically"];

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function appMode(hash) {
    var h = String(hash || "").trim();
    if (h.charAt(0) === "#") h = h.slice(1);
    if (h === "stories") return "stories";
    if (h === "scripts" || h.indexOf("scripts/") === 0) return "script";
    return "speaking";
  }

  function deckFromLocation(hash, search) {
    var query = "";
    var params;
    var match;
    if (typeof URLSearchParams === "function") {
      params = new URLSearchParams(String(search || "").replace(/^\?/, ""));
      query = params.get("deck") || "";
    } else {
      match = /(?:\?|&)deck=([A-Za-z0-9-]+)/.exec(String(search || ""));
      query = match ? match[1] : "";
    }
    if (query) return query;
    match = String(hash || "").match(/^#\/deck\/([A-Za-z0-9-]+)$/);
    return match ? match[1] : "";
  }

  function wordCount(text) {
    var parts = String(text == null ? "" : text).match(/\S+/g);
    return parts ? parts.length : 0;
  }

  function isEmojiToken(tok) {
    try {
      return /^[\p{Extended_Pictographic}\uFE0F\u200D]+$/u.test(tok);
    } catch (err) {
      return false;
    }
  }

  function stripForSpeech(text) {
    var cues = typeof globalThis !== "undefined" ? globalThis.DeliveryCues : null;
    var source = String(text == null ? "" : text);
    if (cues && typeof cues.strip === "function") source = cues.strip(source);
    else source = source.replace(/\[\[[^\]]*\]\]/g, " ");
    var voice = typeof globalThis !== "undefined" ? globalThis.SpeakingVoice : null;
    if (voice && typeof voice.stripCueTokens === "function") return voice.stripCueTokens(source);
    var s = source;
    s = s.replace(/\[(?:PAUSE|SLOW|EMPHASIZE|DROP PITCH|LOUDER|BREATHE)\]/gi, " ");
    s = s.replace(/\*\*/g, "");
    try { s = s.replace(/\p{Extended_Pictographic}/gu, ""); } catch (err) { /* keep text */ }
    s = s.replace(/[\u200D\uFE0E\uFE0F]/g, "");
    s = s.replace(/\s+([.,;:!?])/g, "$1");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  function estimateDuration(text, rate) {
    var words = wordCount(stripForSpeech(text) || text);
    var r = typeof rate === "number" && rate > 0 ? rate : 1;
    if (!words) return 0;
    return Math.max(0.7, (words / (150 * r)) * 60);
  }

  function splitSentences(text) {
    var raw = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    var parts;
    var out = [];
    if (!raw) return out;
    parts = raw.split(/(?<=[.!?])\s+/);
    parts.forEach(function (part) {
      var s = String(part || "").trim();
      if (s) out.push(s);
    });
    if (!out.length) out.push(raw);
    return out;
  }

  function proportionalSegments(text, duration) {
    var sentences = splitSentences(text);
    var weights = [];
    var total = 0;
    var dur;
    var t = 0;
    if (!sentences.length) return [];
    sentences.forEach(function (s) {
      var w = Math.max(1, wordCount(s));
      weights.push(w);
      total += w;
    });
    dur = typeof duration === "number" && duration > 0 ? duration : sentences.length * 3.2;
    return sentences.map(function (s, i) {
      var slice = dur * (weights[i] / total);
      var seg = { start: t, end: t + slice, text: s, synthetic: true };
      t += slice;
      return seg;
    });
  }

  function transcriptPlain(session) {
    var tr = session && session.transcript;
    if (!tr) return "";
    if (typeof tr === "string") return tr;
    if (typeof tr.text === "string" && tr.text.trim()) return tr.text;
    if (Array.isArray(tr.segments)) {
      return tr.segments.map(function (seg) { return seg && seg.text ? seg.text : ""; }).join(" ").trim();
    }
    return "";
  }

  function transcriptDuration(session) {
    var tr = session && session.transcript;
    var end = 0;
    if (!tr || !Array.isArray(tr.segments)) return 0;
    tr.segments.forEach(function (seg) {
      var n = seg && typeof seg.end === "number" ? seg.end : 0;
      if (n > end) end = n;
    });
    return end;
  }

  function linesFromSession(session, which) {
    var tr;
    var segs;
    var plain;
    var dur;
    if (!session) return [];
    dur = transcriptDuration(session);
    if (which === "perfect") {
      plain = typeof session.perfectVersion === "string" ? session.perfectVersion : "";
      return proportionalSegments(plain, dur);
    }
    tr = session.transcript;
    if (tr && Array.isArray(tr.segments) && tr.segments.length) {
      segs = [];
      tr.segments.forEach(function (seg) {
        var text = seg && seg.text ? String(seg.text).trim() : "";
        var start = seg && typeof seg.start === "number" ? seg.start : 0;
        var end = seg && typeof seg.end === "number" ? seg.end : 0;
        if (!text) return;
        if (!(end > start)) end = start + estimateDuration(text, SPEECH_RATE);
        segs.push({ start: start, end: end, text: text, synthetic: false });
      });
      if (segs.length) return segs;
    }
    if (typeof tr === "string") plain = tr;
    else plain = tr && typeof tr.text === "string" ? tr.text : "";
    if (!String(plain || "").trim() && typeof session.perfectVersion === "string") plain = session.perfectVersion;
    return proportionalSegments(plain, dur);
  }

  function wordsForLine(line) {
    var text = line && line.text ? String(line.text) : "";
    var tokens = text.match(/\S+/g) || [];
    var spoken = [];
    var start = line && typeof line.start === "number" ? line.start : 0;
    var end = line && typeof line.end === "number" ? line.end : start;
    var span;
    var weights = [];
    var total = 0;
    var t;
    tokens.forEach(function (tok) {
      if (isEmojiToken(tok)) return;
      spoken.push(tok);
    });
    if (!spoken.length) return [];
    if (!(end > start)) end = start + estimateDuration(spoken.join(" "), SPEECH_RATE);
    span = end - start;
    spoken.forEach(function (tok) {
      var w = Math.max(1, tok.replace(/[^A-Za-z0-9']/g, "").length || 1);
      weights.push(w);
      total += w;
    });
    t = start;
    return spoken.map(function (tok, i) {
      var d = span * (weights[i] / total);
      var word = { text: tok, start: t, end: t + d };
      t += d;
      return word;
    });
  }

  function activeLineIndex(lines, time) {
    var i;
    var hold = -1;
    var start;
    var end;
    if (!lines || !lines.length || typeof time !== "number" || !isFinite(time)) return -1;
    for (i = 0; i < lines.length; i++) {
      start = +lines[i].start || 0;
      if (time + 1e-6 < start) return hold < 0 ? 0 : hold;
      hold = i;
      end = +lines[i].end;
      if (!(end > start)) end = start;
      if (time < end) return i;
    }
    return hold;
  }

  function activeWordIndex(words, time) {
    var i;
    var hold = -1;
    if (!words || !words.length || typeof time !== "number" || !isFinite(time)) return -1;
    for (i = 0; i < words.length; i++) {
      if (time + 1e-6 < words[i].start) return hold < 0 ? 0 : hold;
      hold = i;
      if (time < words[i].end) return i;
    }
    return hold;
  }

  function highlightState(lines, time) {
    var line = activeLineIndex(lines, time);
    var words = line >= 0 ? wordsForLine(lines[line]) : [];
    return {
      line: line,
      word: line >= 0 ? activeWordIndex(words, time) : -1,
      words: words,
    };
  }

  function detectFillers(text) {
    var raw = String(text == null ? "" : text);
    var found = [];
    function overlaps(start, end) {
      var i;
      for (i = 0; i < found.length; i++) {
        if (start < found[i].end && end > found[i].start) return true;
      }
      return false;
    }
    function add(start, end, key) {
      if (end <= start || overlaps(start, end)) return;
      found.push({ start: start, end: end, key: String(key || "").toLowerCase() });
    }
    FILLER_PHRASES.forEach(function (phrase) {
      var re = new RegExp("\\b" + phrase.replace(/\s+/g, "\\s+") + "\\b", "gi");
      var m;
      while ((m = re.exec(raw))) add(m.index, m.index + m[0].length, phrase);
    });
    (function () {
      var re = /\bright\s*\?/gi;
      var m;
      while ((m = re.exec(raw))) add(m.index, m.index + m[0].length, "right?");
    })();
    (function () {
      var re = /(?:^|[.!?]\s+|\n+)(so)\b/gi;
      var m;
      while ((m = re.exec(raw))) {
        var idx = m.index + m[0].length - m[1].length;
        add(idx, idx + m[1].length, "so");
      }
    })();
    FILLER_WORDS.forEach(function (word) {
      var re = new RegExp("\\b" + word + "\\b", "gi");
      var m;
      while ((m = re.exec(raw))) add(m.index, m.index + m[0].length, word);
    });
    found.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    var breakdown = {};
    found.forEach(function (span) {
      breakdown[span.key] = (breakdown[span.key] || 0) + 1;
    });
    return { count: found.length, spans: found, breakdown: breakdown };
  }

  function lineHtml(text) {
    var raw = String(text == null ? "" : text);
    var fillers = detectFillers(raw);
    var re = /\s+|\S+/g;
    var html = "";
    var m;
    var wordIdx = 0;
    while ((m = re.exec(raw))) {
      var tok = m[0];
      var start;
      var end;
      var filler;
      var emoji;
      var cls;
      if (/^\s+$/.test(tok)) {
        html += esc(tok);
        continue;
      }
      start = m.index;
      end = start + tok.length;
      filler = fillers.spans.some(function (span) {
        return start < span.end && end > span.start;
      });
      emoji = isEmojiToken(tok);
      cls = "k-word" + (filler ? " is-filler" : "") + (emoji ? " is-emoji" : "");
      html += '<span class="' + cls + '"' + (emoji ? "" : ' data-w="' + wordIdx + '"') + ">" + esc(tok) + "</span>";
      if (!emoji) wordIdx += 1;
    }
    return html;
  }

  function cardLines(card, row, opts) {
    var parts = [];
    var rate;
    var t = 0;
    opts = opts || {};
    rate = typeof opts.rate === "number" && opts.rate > 0 ? opts.rate : SPEECH_RATE;
    function push(label, text) {
      var rawDisplay = String(text == null ? "" : text);
      var cues = typeof globalThis !== "undefined" ? globalThis.DeliveryCues : null;
      if (cues && typeof cues.strip === "function") rawDisplay = cues.strip(rawDisplay);
      else rawDisplay = rawDisplay.replace(/\[\[[^\]]*\]\]/g, " ");
      var display = rawDisplay.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
      if (!display) return;
      parts.push({ label: label, text: display, speak: stripForSpeech(display) });
    }
    if (!card) return [];
    push("Question", card.question);
    if (opts.revealed !== false) {
      push("Answer", card.answer);
      if (row && typeof row.story === "string") {
        row.story.replace(/\r\n/g, "\n").split(/\n\s*\n/).forEach(function (para) {
          push("Story", para.replace(/\n+/g, " "));
        });
      }
      if (row && row.takeaway) push("Takeaway", row.takeaway);
    }
    return parts.map(function (part) {
      var dur = Math.max(0.8, estimateDuration(part.speak || part.text, rate));
      var line = {
        label: part.label,
        text: part.text,
        speak: part.speak,
        start: t,
        end: t + dur,
      };
      t += dur;
      return line;
    });
  }

  function audioCandidates(session) {
    var list = [];
    if (!session) return list;
    ["audio", "audio_path", "audioPath"].forEach(function (key) {
      if (typeof session[key] === "string" && session[key].trim()) list.push(session[key].trim());
    });
    if (session.slug) {
      list.push("audio/" + session.slug + ".mp3");
      list.push("audio/" + session.slug + ".m4a");
    }
    if (session.video_id) list.push("audio/" + session.video_id + ".mp3");
    return list;
  }

  function scoreNumber(value) {
    if (typeof value === "number" && isFinite(value)) return value;
    if (value && typeof value === "object" && typeof value.score === "number" && isFinite(value.score)) return value.score;
    return null;
  }

  function sessionScorePair(session) {
    var scores = session && session.scores ? session.scores : {};
    var skills = scores.skills && typeof scores.skills === "object" ? scores.skills : {};
    var volume = scoreNumber(scores.volume);
    var ending = scoreNumber(scores.endingPitch);
    if (volume == null) volume = scoreNumber(skills.volume);
    if (ending == null) ending = scoreNumber(skills.endingPitch);
    return { volume: volume, endingPitch: ending };
  }

  function clamp01(n) {
    if (n < 0) return 0;
    if (n > 1) return 1;
    return n;
  }

  function yinPitch(frame, sampleRate) {
    var n = frame.length;
    var half = n >> 1;
    var yin;
    var tau;
    var i;
    var sum;
    var delta;
    var running;
    var threshold = 0.15;
    var s0;
    var s1;
    var s2;
    var denom;
    var better;
    var hz;
    if (half < 2) return null;
    yin = new Float32Array(half);
    yin[0] = 1;
    for (tau = 1; tau < half; tau++) {
      sum = 0;
      for (i = 0; i < half; i++) {
        delta = frame[i] - frame[i + tau];
        sum += delta * delta;
      }
      yin[tau] = sum;
    }
    running = 0;
    yin[0] = 1;
    for (tau = 1; tau < half; tau++) {
      running += yin[tau];
      yin[tau] = running > 0 ? (yin[tau] * tau) / running : 1;
    }
    tau = 2;
    while (tau < half && yin[tau] > threshold) tau++;
    if (tau >= half - 1) return null;
    while (tau + 1 < half && yin[tau + 1] < yin[tau]) tau++;
    s0 = yin[tau - 1];
    s1 = yin[tau];
    s2 = yin[tau + 1];
    denom = 2 * (2 * s1 - s2 - s0);
    better = denom ? tau + (s2 - s0) / denom : tau;
    if (!(better > 0)) return null;
    hz = sampleRate / better;
    if (hz < 70 || hz > 450) return null;
    return hz;
  }

  function curvesFromChannel(samples, sampleRate) {
    var hop;
    var frame;
    var i;
    var t;
    var sum;
    var j;
    var slice;
    var hz;
    var volume = [];
    var pitch = [];
    var max = 0;
    var guard = 0;
    if (!samples || !samples.length || !(sampleRate > 0)) {
      return { volume: [], pitch: [], source: "audio" };
    }
    hop = Math.max(1, Math.round(sampleRate * 0.05));
    frame = Math.max(hop, Math.round(sampleRate * 0.064));
    if (frame > samples.length) frame = samples.length;
    for (i = 0; i + frame <= samples.length; i += hop) {
      if (guard++ > 500) break;
      sum = 0;
      for (j = 0; j < frame; j++) sum += samples[i + j] * samples[i + j];
      t = (i + frame / 2) / sampleRate;
      volume.push({ t: t, v: Math.sqrt(sum / frame) });
      slice = samples.subarray ? samples.subarray(i, i + frame) : samples.slice(i, i + frame);
      hz = yinPitch(slice, sampleRate);
      if (hz != null) pitch.push({ t: t, hz: hz });
    }
    volume.forEach(function (pt) { if (pt.v > max) max = pt.v; });
    if (max > 0) {
      volume = volume.map(function (pt) { return { t: pt.t, v: pt.v / max }; });
    }
    return { volume: volume, pitch: pitch, source: "audio" };
  }

  function curvesFromScores(session, segments) {
    var pair = sessionScorePair(session);
    var volumeScore = pair.volume;
    var pitchScore = pair.endingPitch;
    var list = Array.isArray(segments) ? segments : [];
    var volume = [];
    var pitch = [];
    var volLevel;
    var pitchLevel;
    if (volumeScore == null && pitchScore == null) return null;
    volLevel = volumeScore == null ? null : clamp01((volumeScore - 1) / 4);
    pitchLevel = pitchScore == null ? null : clamp01((pitchScore - 1) / 4);
    if (!list.length) {
      var dur = transcriptDuration(session);
      if (!(dur > 0)) dur = 30;
      var n;
      for (n = 0; n < 16; n++) {
        var tt = (dur * n) / 15;
        var edge = n / 15;
        if (volLevel != null) {
          var fade = volumeScore < 3 ? 1 - 0.25 * edge : 1;
          volume.push({ t: tt, v: clamp01(0.2 + 0.6 * volLevel * fade) });
        }
        if (pitchLevel != null) {
          var land = edge > 0.8 ? (edge - 0.8) / 0.2 : 0;
          var base = 0.35 + 0.3 * pitchLevel;
          pitch.push({ t: tt, v: clamp01(base - land * (pitchLevel * 0.45)) });
        }
      }
      return { volume: volume, pitch: pitch, source: "scores" };
    }
    list.forEach(function (seg) {
      var text = seg && seg.text ? seg.text : "";
      var words = Math.max(1, wordCount(text));
      var energy = Math.max(0.75, Math.min(1.25, words / 8));
      var start = +seg.start || 0;
      var end = +seg.end > start ? +seg.end : start + 1;
      var mid = (start + end) / 2;
      if (volLevel != null) {
        volume.push({ t: start, v: clamp01((0.2 + 0.6 * volLevel) * energy) });
        volume.push({ t: mid, v: clamp01((0.2 + 0.6 * volLevel) * energy) });
        volume.push({ t: end, v: clamp01((0.2 + 0.6 * volLevel) * (volumeScore < 3 ? 0.8 : 1) * energy) });
      }
      if (pitchLevel != null) {
        var high = 0.4 + 0.35 * (1 - pitchLevel);
        var low = 0.25 + 0.2 * pitchLevel;
        pitch.push({ t: start, v: clamp01(0.45 + 0.15 * pitchLevel) });
        pitch.push({ t: mid, v: clamp01(0.5) });
        pitch.push({ t: end, v: clamp01(pitchLevel >= 0.5 ? low : high) });
      }
    });
    return { volume: volume, pitch: pitch, source: "scores" };
  }

  function curveNote(curves) {
    if (!curves || !curves.source || curves.source === "none") return "Audio file needed for live waveform";
    if ((!curves.volume || !curves.volume.length) && (!curves.pitch || !curves.pitch.length)) {
      return "Audio file needed for live waveform";
    }
    if (curves.source === "scores") return "From session scores";
    if (curves.source === "audio") return "Live volume and pitch";
    return "Audio file needed for live waveform";
  }

  function synthDemo(sampleRate, seconds) {
    var rate = sampleRate > 0 ? sampleRate : 8000;
    var secs = seconds > 0 ? seconds : 4;
    var n = Math.floor(rate * secs);
    var out = new Float32Array(n);
    var i;
    for (i = 0; i < n; i++) {
      var t = i / rate;
      var hz = 150 + 30 * Math.sin((2 * Math.PI * t) / 2);
      var amp = 0.15 + 0.2 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t));
      var gate = (t % 0.6) < 0.42 ? 1 : 0.05;
      out[i] = Math.sin(2 * Math.PI * hz * t) * amp * gate;
    }
    return out;
  }

  function wavBytes(samples, sampleRate) {
    var n = samples.length;
    var buffer = new ArrayBuffer(44 + n * 2);
    var view = new DataView(buffer);
    var o = 44;
    var i;
    function writeStr(at, s) {
      var k;
      for (k = 0; k < s.length; k++) view.setUint8(at + k, s.charCodeAt(k));
    }
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + n * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, n * 2, true);
    for (i = 0; i < n; i++) {
      var s = samples[i];
      if (s < -1) s = -1;
      if (s > 1) s = 1;
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
    return new Uint8Array(buffer);
  }

  function meanScore(values) {
    var nums = [];
    var sum = 0;
    (values || []).forEach(function (n) {
      if (typeof n === "number" && isFinite(n) && n > 0) {
        nums.push(n);
        sum += n;
      }
    });
    if (!nums.length) return null;
    return Math.round((sum / nums.length) * 10) / 10;
  }

  function verbalScore(fillerCount, words) {
    var per100;
    var score;
    if (!(words > 0)) return null;
    per100 = (Math.max(0, fillerCount || 0) / words) * 100;
    score = 5 - Math.min(4, per100 / 3);
    return Math.round(score * 10) / 10;
  }

  function fillerRatePer100(fillerCount, words) {
    if (!(words > 0)) return null;
    return Math.round(((Math.max(0, fillerCount || 0) / words) * 100) * 10) / 10;
  }

  function formatClock(sec) {
    var s = typeof sec === "number" && isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  function filmMuteState(step, hasAudio) {
    var idx = Math.max(0, Math.min(3, Number(step) || 0));
    var audioOn = !!hasAudio;
    if (idx === 0) {
      return {
        muted: false,
        audioMuted: false,
        audioPlay: audioOn,
        videoMuted: audioOn,
        videoPlay: true,
        videoVisible: true,
      };
    }
    if (idx === 1) {
      return {
        muted: true,
        audioMuted: true,
        audioPlay: false,
        videoMuted: true,
        videoPlay: true,
        videoVisible: true,
      };
    }
    if (idx === 2) {
      return {
        muted: false,
        audioMuted: false,
        audioPlay: audioOn,
        videoMuted: audioOn,
        videoPlay: !audioOn,
        videoVisible: false,
      };
    }
    return {
      muted: false,
      audioMuted: false,
      audioPlay: false,
      videoMuted: true,
      videoPlay: false,
      videoVisible: false,
    };
  }

  function reviewProgress(review) {
    var row = normalizeReview(review || {});
    var vocalVals = dimIds(VOCAL_DIMS).map(function (id) { return row.vocal[id]; });
    var visualVals = dimIds(VISUAL_DIMS).map(function (id) { return row.visual[id]; });
    return {
      vocalRated: vocalVals.filter(function (v) { return v > 0; }).length,
      vocalTotal: VOCAL_DIMS.length,
      vocalAvg: meanScore(vocalVals),
      visualRated: visualVals.filter(function (v) { return v > 0; }).length,
      visualTotal: VISUAL_DIMS.length,
      visualAvg: meanScore(visualVals),
    };
  }

  function dimIds(dims) {
    return dims.map(function (d) { return d.id; });
  }

  function clampStar(n) {
    var v = Math.round(Number(n) || 0);
    if (v < 0) return 0;
    if (v > 5) return 5;
    return v;
  }

  function emptyReview(session) {
    var vocal = { note: "" };
    var visual = { note: "" };
    dimIds(VOCAL_DIMS).forEach(function (id) { vocal[id] = 0; });
    dimIds(VISUAL_DIMS).forEach(function (id) { visual[id] = 0; });
    return {
      slug: session && session.slug ? session.slug : "",
      date: session && session.date ? session.date : "",
      title: session && session.title ? session.title : "",
      wordCount: wordCount(transcriptPlain(session)),
      vocal: vocal,
      visual: visual,
      fillers: detectFillers(transcriptPlain(session)),
      nextFix: "",
      updated: "",
    };
  }

  function normalizeReview(input) {
    var base = emptyReview(input || {});
    var vocal = Object.assign({}, base.vocal);
    var visual = Object.assign({}, base.visual);
    var fillers = base.fillers;
    if (input && input.vocal) {
      dimIds(VOCAL_DIMS).forEach(function (id) { vocal[id] = clampStar(input.vocal[id]); });
      if (typeof input.vocal.note === "string") vocal.note = input.vocal.note.slice(0, 280);
    }
    if (input && input.visual) {
      dimIds(VISUAL_DIMS).forEach(function (id) { visual[id] = clampStar(input.visual[id]); });
      if (typeof input.visual.note === "string") visual.note = input.visual.note.slice(0, 280);
    }
    if (input && input.fillers && typeof input.fillers === "object") {
      fillers = {
        count: Math.max(0, Number(input.fillers.count) || 0),
        breakdown: input.fillers.breakdown && typeof input.fillers.breakdown === "object" ? input.fillers.breakdown : {},
        spans: [],
      };
    }
    return {
      slug: input && input.slug ? String(input.slug) : base.slug,
      date: input && input.date ? String(input.date) : "",
      title: input && input.title ? String(input.title) : "",
      wordCount: input && input.wordCount > 0 ? input.wordCount : base.wordCount,
      vocal: vocal,
      visual: visual,
      fillers: fillers,
      nextFix: input && typeof input.nextFix === "string" ? input.nextFix.slice(0, 240) : "",
      updated: input && input.updated ? String(input.updated) : "",
    };
  }

  function storageOf(storage) {
    if (storage) return storage;
    try { return globalThis.localStorage; } catch (err) { return null; }
  }

  function loadFilm(storage) {
    var store = storageOf(storage);
    var raw;
    var data;
    if (!store) return { v: 1, reviews: {} };
    try { raw = store.getItem(FILM_KEY); } catch (err) { return { v: 1, reviews: {} }; }
    if (!raw) return { v: 1, reviews: {} };
    try { data = JSON.parse(raw); } catch (err) { return { v: 1, reviews: {} }; }
    if (!data || typeof data !== "object" || !data.reviews || typeof data.reviews !== "object") {
      return { v: 1, reviews: {} };
    }
    return { v: 1, reviews: data.reviews };
  }

  function saveFilm(storage, data) {
    var store = storageOf(storage);
    if (!store) return;
    store.setItem(FILM_KEY, JSON.stringify({ v: 1, reviews: (data && data.reviews) || {} }));
  }

  function saveReview(storage, review) {
    var data = loadFilm(storage);
    var next = normalizeReview(review);
    if (!next.slug) return data;
    next.updated = next.updated || new Date().toISOString();
    data.reviews[next.slug] = next;
    saveFilm(storage, data);
    return data;
  }

  function summarizeReview(review) {
    var row = normalizeReview(review || {});
    return {
      slug: row.slug,
      date: row.date,
      title: row.title,
      vocal: meanScore(dimIds(VOCAL_DIMS).map(function (id) { return row.vocal[id]; })),
      visual: meanScore(dimIds(VISUAL_DIMS).map(function (id) { return row.visual[id]; })),
      verbal: verbalScore(row.fillers.count, row.wordCount),
      fillers: row.fillers.count || 0,
      breakdown: row.fillers.breakdown || {},
      nextFix: row.nextFix || "",
    };
  }

  function trendRows(storageOrData) {
    var data = storageOrData && storageOrData.reviews ? storageOrData : loadFilm(storageOrData);
    return Object.keys(data.reviews || {}).map(function (slug) {
      var row = summarizeReview(data.reviews[slug]);
      row.slug = row.slug || slug;
      return row;
    }).sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date)) || String(a.slug).localeCompare(String(b.slug));
    });
  }

  function sparkPath(values, width, height) {
    var w = width > 0 ? width : 120;
    var h = height > 0 ? height : 36;
    var nums = values || [];
    var n = Math.max(1, nums.length - 1);
    var cmds = [];
    nums.forEach(function (v, i) {
      var x;
      var y;
      if (typeof v !== "number" || !isFinite(v)) return;
      x = (i / n) * (w - 4) + 2;
      y = h - 2 - ((Math.max(1, Math.min(5, v)) - 1) / 4) * (h - 4);
      cmds.push((cmds.length ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1));
    });
    return cmds.join(" ");
  }

  function demoBundle() {
    var standup = {
      slug: "demo-standup",
      title: "Monday standup",
      date: "2026-12-16",
      status: "full",
      summary: "A short standup that rushes the ending and leans on fillers.",
      context: "Team standup",
      video_id: "jNQXAC9IVRw",
      url: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      scores: {
        layers: { structure: { score: 3 }, delivery: { score: 2 }, authority: { score: 3 } },
        levels: { voice: "rookie", body: "pretty good", words: "rookie" },
        volume: 3,
        endingPitch: 2,
        top_fixes: [{ fix: "Land the last word.", instead: "Drop the pitch and stop." }],
      },
      top_fixes: [{ fix: "Land the last word.", instead: "Drop the pitch and stop.", drill: "Say the sentence, then silence." }],
      focus_next: [{ title: "One next fix", why: "Own a short list." }],
      whatToFix: ["Replace the opening so with a clean first word.", "Leave a pause where the filler sits."],
      perfectVersion: "I wanted to share what I learned this week. The pause is the point. Land the sentence and stop.",
      transcript: {
        source: "demo",
        text: "So um I wanted to share what I learned this week. The point is, you know, we kind of rush the ending. Actually the pause is the point, right? I like the idea of one clear next fix. Basically, uh, land the sentence and stop.",
        segments: [
          { start: 0.2, end: 3.6, text: "So um I wanted to share what I learned this week." },
          { start: 3.6, end: 7.4, text: "The point is, you know, we kind of rush the ending." },
          { start: 7.4, end: 11.2, text: "Actually the pause is the point, right?" },
          { start: 11.2, end: 15.2, text: "I like the idea of one clear next fix." },
          { start: 15.2, end: 19.2, text: "Basically, uh, land the sentence and stop." },
        ],
      },
    };
    var retro = {
      slug: "demo-retro",
      title: "Friday retro",
      date: "2026-12-12",
      status: "full",
      summary: "An earlier take with fewer fillers.",
      context: "Retro",
      video_id: "jNQXAC9IVRw",
      url: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      scores: { volume: 4, endingPitch: 4, layers: { delivery: { score: 4 } }, levels: { voice: "pretty good" } },
      whatToFix: ["Keep the quieter ending."],
      perfectVersion: "This week I finished the migration. Next I will cut the opening in half.",
      transcript: {
        source: "demo",
        text: "This week I finished the migration. Next I will cut the opening in half.",
        segments: [
          { start: 0, end: 2.4, text: "This week I finished the migration." },
          { start: 2.4, end: 5, text: "Next I will cut the opening in half." },
        ],
      },
    };
    return {
      index: {
        generated: "2026-12-17T00:00:00Z",
        sessionCount: 2,
        sessions: [standup, retro].map(function (s) {
          return {
            slug: s.slug,
            title: s.title,
            date: s.date,
            status: s.status,
            summary: s.summary,
            context: s.context,
            video_id: s.video_id,
            focusPreview: s.slug === "demo-standup" ? "Land the ending" : "Fewer fillers",
          };
        }),
      },
      reps: [{
        date: "2026-12-17",
        title: "One-breath open",
        focus: "Land the ending",
        audio: "audio/demo.mp3",
        transcript: "data/reps/demo.txt",
        reflectionQuestion: "Where did you rush a key transition today, and what pause would have made it land?",
        compassQuestion: {
          id: "compass-north-star",
          text: "In 45 seconds, what is the one bottleneck blocking your top Q1 goal right now?",
          category: "Weekly Focus",
        },
        done: false,
      }],
      sessions: { "demo-standup": standup, "demo-retro": retro },
    };
  }

  return {
    SPEECH_RATE: SPEECH_RATE,
    FILM_KEY: FILM_KEY,
    COACH_KEY: COACH_KEY,
    VOCAL_DIMS: VOCAL_DIMS,
    VISUAL_DIMS: VISUAL_DIMS,
    appMode: appMode,
    deckFromLocation: deckFromLocation,
    wordCount: wordCount,
    stripForSpeech: stripForSpeech,
    estimateDuration: estimateDuration,
    splitSentences: splitSentences,
    proportionalSegments: proportionalSegments,
    transcriptPlain: transcriptPlain,
    linesFromSession: linesFromSession,
    wordsForLine: wordsForLine,
    activeLineIndex: activeLineIndex,
    activeWordIndex: activeWordIndex,
    highlightState: highlightState,
    detectFillers: detectFillers,
    lineHtml: lineHtml,
    cardLines: cardLines,
    audioCandidates: audioCandidates,
    sessionScorePair: sessionScorePair,
    curvesFromChannel: curvesFromChannel,
    curvesFromScores: curvesFromScores,
    curveNote: curveNote,
    synthDemo: synthDemo,
    wavBytes: wavBytes,
    meanScore: meanScore,
    verbalScore: verbalScore,
    fillerRatePer100: fillerRatePer100,
    formatClock: formatClock,
    filmMuteState: filmMuteState,
    reviewProgress: reviewProgress,
    emptyReview: emptyReview,
    normalizeReview: normalizeReview,
    loadFilm: loadFilm,
    saveReview: saveReview,
    summarizeReview: summarizeReview,
    trendRows: trendRows,
    sparkPath: sparkPath,
    demoBundle: demoBundle,
  };
});
