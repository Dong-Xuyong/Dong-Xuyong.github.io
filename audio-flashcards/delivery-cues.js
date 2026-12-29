/**
 * Table-driven Vinh Giang delivery-cue parser and renderer for Stories.
 * Change cue names, glyphs, or explanations here; markup syntax lives in
 * SPAN_RE / POINT_RE. DOM-free so Node tests can load it.
 *
 * Markup:
 *   Span:  [[cue:text]]  or  [[cue|note:text]]
 *          cue = slow, fast, loud, soft, up, down, stress, gesture, face
 *   Point: [[pause]]  [[pause-long]]  [[breath]]
 *   Structured (optional on a lesson): cues: [{ type, start, end, note }]
 *          start/end are char offsets into the lesson story after markup is
 *          stripped (plain text). Point cues use start === end.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.DeliveryCues = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var CUES = {
    pause: {
      id: "pause",
      kind: "point",
      family: "voice",
      label: "Pause",
      glyph: "‖",
      color: "#64748B",
      explain: "Short silence; gives listeners time to understand.",
    },
    "pause-long": {
      id: "pause-long",
      kind: "point",
      family: "voice",
      label: "Long pause",
      glyph: "‖ ‖",
      color: "#475569",
      explain: "About three seconds; builds anticipation or gives time before an answer.",
    },
    breath: {
      id: "breath",
      kind: "point",
      family: "voice",
      label: "Breath",
      glyph: "~",
      color: "#0F766E",
      explain: "Take a quiet breath and reset before continuing.",
    },
    slow: {
      id: "slow",
      kind: "span",
      family: "voice",
      label: "Slow down",
      glyph: "−",
      color: "#2563EB",
      explain: "Slow down to highlight an important point.",
    },
    fast: {
      id: "fast",
      kind: "span",
      family: "voice",
      label: "Speed up",
      glyph: "+",
      color: "#EA580C",
      explain: "Speak faster for excitement or a rush of action, staying clear.",
    },
    loud: {
      id: "loud",
      kind: "span",
      family: "voice",
      label: "Louder",
      glyph: "▲",
      color: "#DC2626",
      explain: "Project with confidence; never shout.",
    },
    soft: {
      id: "soft",
      kind: "span",
      family: "voice",
      label: "Softer",
      glyph: "▼",
      color: "#4F46E5",
      explain: "Lower the volume for intimacy, secrecy, or calm, while keeping the words clear.",
    },
    up: {
      id: "up",
      kind: "span",
      family: "voice",
      label: "Raise pitch",
      glyph: "↑",
      color: "#B45309",
      explain: "Raise pitch for curiosity, surprise, or enthusiasm.",
    },
    down: {
      id: "down",
      kind: "span",
      family: "voice",
      label: "Drop pitch",
      glyph: "↓",
      color: "#7C3AED",
      explain: "Lower pitch for seriousness or a confident ending.",
    },
    stress: {
      id: "stress",
      kind: "span",
      family: "words",
      label: "Stress a word",
      glyph: "W",
      color: "#BE185D",
      explain: "Emphasize the word that carries the meaning; usually one word.",
    },
    gesture: {
      id: "gesture",
      kind: "span",
      family: "body",
      label: "Gesture",
      glyph: "↗",
      color: "#15803D",
      explain: "Use a purposeful hand or body movement.",
    },
    face: {
      id: "face",
      kind: "span",
      family: "body",
      label: "Facial expression",
      glyph: "◉",
      color: "#0E7490",
      explain: "Match the face to the emotion of the words.",
    },
  };

  var CUE_ORDER = [
    "pause", "pause-long", "breath",
    "slow", "fast", "loud", "soft", "up", "down",
    "stress", "gesture", "face",
  ];

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function cueMeta(id) {
    var key = String(id || "").toLowerCase();
    return Object.prototype.hasOwnProperty.call(CUES, key) ? CUES[key] : null;
  }

  function findMatchingClose(source, openIdx) {
    var depth = 1;
    var i = openIdx + 2;
    while (i < source.length - 1) {
      if (source.charAt(i) === "[" && source.charAt(i + 1) === "[") {
        depth += 1;
        i += 2;
        continue;
      }
      if (source.charAt(i) === "]" && source.charAt(i + 1) === "]") {
        depth -= 1;
        if (depth === 0) return i;
        i += 2;
        continue;
      }
      i += 1;
    }
    return -1;
  }

  function parseHeader(inner) {
    var raw = String(inner || "");
    var colon = raw.indexOf(":");
    if (colon === -1) {
      var pointName = raw.trim().toLowerCase();
      return { name: pointName, note: "", text: "", point: true, raw: raw };
    }
    var head = raw.slice(0, colon);
    var text = raw.slice(colon + 1);
    var pipe = head.indexOf("|");
    var name = (pipe === -1 ? head : head.slice(0, pipe)).trim().toLowerCase();
    var note = pipe === -1 ? "" : head.slice(pipe + 1).trim();
    return { name: name, note: note, text: text, point: false, raw: raw };
  }

  function pushText(segments, text) {
    if (!text) return;
    var last = segments[segments.length - 1];
    if (last && last.type === "text") {
      last.text += text;
      return;
    }
    segments.push({ type: "text", text: text });
  }

  function parseMarkup(source) {
    var s = String(source == null ? "" : source);
    var segments = [];
    var i = 0;
    var sawCue = false;
    while (i < s.length) {
      var open = s.indexOf("[[", i);
      if (open === -1) {
        pushText(segments, s.slice(i));
        break;
      }
      if (open > i) pushText(segments, s.slice(i, open));
      var close = findMatchingClose(s, open);
      if (close === -1) {
        pushText(segments, s.slice(open));
        break;
      }
      var inner = s.slice(open + 2, close);
      var header = parseHeader(inner);
      var meta = cueMeta(header.name);
      if (header.point) {
        if (meta && meta.kind === "point") {
          segments.push({ type: "point", cue: meta.id, note: "" });
          sawCue = true;
        } else if (meta && meta.kind === "span") {
          pushText(segments, "");
        } else {
          // Unknown point-like token: drop brackets, keep inner text.
          pushText(segments, inner);
        }
      } else if (meta && meta.kind === "span") {
        var nested = parseMarkup(header.text);
        segments.push({
          type: "span",
          cue: meta.id,
          note: header.note,
          children: nested.segments,
        });
        sawCue = true;
        if (nested.hasMarkup) sawCue = true;
      } else if (meta && meta.kind === "point") {
        // Point cue written with a colon: treat as unknown span, keep inner text.
        var pointInner = parseMarkup(header.text);
        pointInner.segments.forEach(function (seg) { segments.push(seg); });
      } else {
        var unknown = parseMarkup(header.text);
        unknown.segments.forEach(function (seg) { segments.push(seg); });
        if (unknown.hasMarkup) sawCue = true;
      }
      i = close + 2;
    }
    return { segments: segments, hasMarkup: sawCue };
  }

  function flattenPlain(segments) {
    var out = "";
    (segments || []).forEach(function (seg) {
      if (!seg) return;
      if (seg.type === "text") out += seg.text;
      else if (seg.type === "span") out += flattenPlain(seg.children);
    });
    return out;
  }

  function usedFromSegments(segments, bag) {
    var used = bag || {};
    (segments || []).forEach(function (seg) {
      if (!seg) return;
      if (seg.cue) used[seg.cue] = true;
      if (seg.children) usedFromSegments(seg.children, used);
    });
    return used;
  }

  function normalizeStructured(cues) {
    if (!Array.isArray(cues)) return [];
    var out = [];
    cues.forEach(function (raw) {
      if (!raw || typeof raw !== "object") return;
      var meta = cueMeta(raw.type);
      if (!meta) return;
      var start = Math.floor(Number(raw.start));
      var end = Math.floor(Number(raw.end));
      if (!Number.isFinite(start) || start < 0) return;
      if (meta.kind === "point") {
        if (!Number.isFinite(end)) end = start;
        out.push({
          type: meta.id,
          kind: "point",
          start: start,
          end: start,
          note: typeof raw.note === "string" ? raw.note.trim() : "",
        });
        return;
      }
      if (!Number.isFinite(end) || end <= start) return;
      out.push({
        type: meta.id,
        kind: "span",
        start: start,
        end: end,
        note: typeof raw.note === "string" ? raw.note.trim() : "",
      });
    });
    out.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return b.end - a.end;
    });
    return out;
  }

  function sliceSegments(segments, from, to) {
    var plain = flattenPlain(segments);
    var start = Math.max(0, from);
    var end = Math.min(plain.length, to);
    if (end <= start) return [];
    return cutSegments(segments, start, end).slice;
  }

  function cutSegments(segments, start, end) {
    var cursor = 0;
    var before = [];
    var slice = [];
    var after = [];
    function place(seg, bucket) {
      if (bucket === "before") before.push(seg);
      else if (bucket === "slice") slice.push(seg);
      else after.push(seg);
    }
    (segments || []).forEach(function (seg) {
      if (!seg) return;
      if (seg.type === "point") {
        var at = cursor;
        if (at < start) place(seg, "before");
        else if (at >= end) place(seg, "after");
        else place(seg, "slice");
        return;
      }
      var text = seg.type === "text" ? seg.text : flattenPlain(seg.children);
      var len = text.length;
      var segStart = cursor;
      var segEnd = cursor + len;
      cursor = segEnd;
      if (segEnd <= start) {
        place(seg, "before");
        return;
      }
      if (segStart >= end) {
        place(seg, "after");
        return;
      }
      if (seg.type === "text") {
        var left = Math.max(0, start - segStart);
        var right = Math.min(len, end - segStart);
        if (left > 0) place({ type: "text", text: seg.text.slice(0, left) }, "before");
        if (right > left) place({ type: "text", text: seg.text.slice(left, right) }, "slice");
        if (right < len) place({ type: "text", text: seg.text.slice(right) }, "after");
        return;
      }
      if (segStart >= start && segEnd <= end) {
        place(seg, "slice");
        return;
      }
      var inner = cutSegments(seg.children, Math.max(0, start - segStart), Math.min(len, end - segStart));
      if (inner.before.length) {
        place({ type: "span", cue: seg.cue, note: seg.note, children: inner.before }, "before");
      }
      if (inner.slice.length) {
        place({ type: "span", cue: seg.cue, note: seg.note, children: inner.slice }, "slice");
      }
      if (inner.after.length) {
        place({ type: "span", cue: seg.cue, note: seg.note, children: inner.after }, "after");
      }
    });
    return { before: before, slice: slice, after: after };
  }

  function insertPoint(segments, at, cue, note) {
    var cut = cutSegments(segments, at, at);
    var next = cut.before.concat([{ type: "point", cue: cue, note: note || "" }]).concat(cut.slice).concat(cut.after);
    return next;
  }

  function wrapSpan(segments, start, end, cue, note) {
    var cut = cutSegments(segments, start, end);
    if (!cut.slice.length) return segments;
    return cut.before.concat([{
      type: "span",
      cue: cue,
      note: note || "",
      children: cut.slice,
    }]).concat(cut.after);
  }

  function applyStructured(segments, cues) {
    var list = normalizeStructured(cues);
    var next = segments;
    var plainLen = flattenPlain(next).length;
    list.forEach(function (cue) {
      if (cue.kind === "point") {
        var at = Math.min(plainLen, Math.max(0, cue.start));
        next = insertPoint(next, at, cue.type, cue.note);
        return;
      }
      var start = Math.min(plainLen, Math.max(0, cue.start));
      var end = Math.min(plainLen, Math.max(0, cue.end));
      if (end > start) next = wrapSpan(next, start, end, cue.type, cue.note);
    });
    return next;
  }

  function parse(text, structured) {
    var source = String(text == null ? "" : text);
    var marked = parseMarkup(source);
    var segments = marked.segments;
    var structuredList = normalizeStructured(structured);
    if (structuredList.length) segments = applyStructured(segments, structuredList);
    var usedMap = usedFromSegments(segments);
    var used = CUE_ORDER.filter(function (id) { return usedMap[id]; });
    return {
      source: source,
      plain: flattenPlain(segments),
      segments: segments,
      used: used,
      hasCues: used.length > 0,
      hasMarkup: marked.hasMarkup,
    };
  }

  function renderTextHtml(text) {
    return esc(text).replace(/\n/g, "<br />");
  }

  function cueButtonAttrs(seg, index) {
    var meta = cueMeta(seg.cue);
    var note = seg.note ? ' data-cue-note="' + esc(seg.note) + '"' : "";
    return (
      ' type="button" class="st-cue st-cue--' + meta.family + " st-cue--" + meta.id +
      '" data-cue="' + esc(meta.id) + '" data-cue-idx="' + index + '"' + note +
      ' aria-expanded="false"'
    );
  }

  function renderSegmentsHtml(segments, state) {
    var html = "";
    (segments || []).forEach(function (seg) {
      if (!seg) return;
      if (seg.type === "text") {
        html += renderTextHtml(seg.text);
        return;
      }
      var meta = cueMeta(seg.cue);
      if (!meta) {
        if (seg.type === "span") html += renderSegmentsHtml(seg.children, state);
        return;
      }
      var idx = state.next;
      state.next += 1;
      if (seg.type === "point") {
        html +=
          "<button" + cueButtonAttrs(seg, idx) + ' aria-label="' + esc(meta.label) + '">' +
            '<span class="st-cue-glyph" aria-hidden="true">' + esc(meta.glyph) + "</span>" +
            '<span class="st-cue-name">' + esc(meta.label) + "</span>" +
          "</button>";
        return;
      }
      html +=
        "<button" + cueButtonAttrs(seg, idx) + ">" +
          '<span class="st-cue-mark" aria-hidden="true">' +
            '<span class="st-cue-glyph">' + esc(meta.glyph) + "</span>" +
            '<span class="st-cue-name">' + esc(meta.label) + "</span>" +
          "</span>" +
          '<span class="st-cue-text">' + renderSegmentsHtml(seg.children, state) + "</span>" +
        "</button>";
    });
    return html;
  }

  function renderHtml(parsed) {
    var tree = parsed && parsed.segments ? parsed : parse(parsed);
    if (!tree.hasCues) return renderTextHtml(tree.plain);
    return renderSegmentsHtml(tree.segments, { next: 0 });
  }

  function splitPlainParagraphs(plain) {
    return String(plain || "")
      .split(/\n\s*\n/)
      .map(function (part) { return part.trim(); })
      .filter(Boolean);
  }

  function paragraphRanges(plain) {
    var source = String(plain || "");
    var ranges = [];
    var re = /\n\s*\n/g;
    var last = 0;
    var match;
    while ((match = re.exec(source))) {
      ranges.push({ start: last, end: match.index });
      last = match.index + match[0].length;
    }
    ranges.push({ start: last, end: source.length });
    return ranges.map(function (range) {
      var slice = source.slice(range.start, range.end);
      var lead = slice.match(/^\s*/)[0].length;
      var trail = slice.match(/\s*$/)[0].length;
      return { start: range.start + lead, end: range.end - trail };
    }).filter(function (range) { return range.end > range.start; });
  }

  function renderParagraphsHtml(parsed) {
    var tree = parsed && parsed.segments ? parsed : parse(parsed);
    if (!tree.hasCues) {
      var paras = splitPlainParagraphs(tree.plain);
      if (!paras.length && tree.plain) paras = [tree.plain];
      return paras.map(function (p) { return "<p>" + renderTextHtml(p) + "</p>"; }).join("");
    }
    var ranges = paragraphRanges(tree.plain);
    if (!ranges.length) return "<p>" + renderHtml(tree) + "</p>";
    var state = { next: 0 };
    return ranges.map(function (range) {
      var slice = sliceSegments(tree.segments, range.start, range.end);
      return "<p>" + renderSegmentsHtml(slice, state) + "</p>";
    }).join("");
  }

  function legendItems(used) {
    return (used || []).map(function (id) {
      var meta = cueMeta(id);
      if (!meta) return null;
      return {
        id: meta.id,
        label: meta.label,
        glyph: meta.glyph,
        family: meta.family,
        color: meta.color,
        explain: meta.explain,
      };
    }).filter(Boolean);
  }

  function splitBodyNote(note) {
    var raw = String(note || "").trim();
    if (!raw) return { action: "", reason: "" };
    var semi = raw.indexOf(";");
    if (semi === -1) return { action: raw, reason: "" };
    return {
      action: raw.slice(0, semi).trim(),
      reason: raw.slice(semi + 1).trim(),
    };
  }

  function popoverCopy(cueId, note) {
    var meta = cueMeta(cueId);
    if (!meta) return null;
    var rawNote = note ? String(note).trim() : "";
    var body = (meta.id === "gesture" || meta.id === "face") ? splitBodyNote(rawNote) : { action: "", reason: "" };
    var explain = meta.explain;
    if (meta.kind === "span" && rawNote && meta.id !== "gesture" && meta.id !== "face") {
      explain = rawNote;
    } else if ((meta.id === "gesture" || meta.id === "face") && body.reason) {
      explain = body.reason;
    } else if ((meta.id === "gesture" || meta.id === "face") && body.action && !body.reason) {
      explain = body.action;
    }
    return {
      id: meta.id,
      label: meta.label,
      explain: explain,
      note: rawNote,
      action: body.action,
      reason: body.reason,
      headline: meta.label,
    };
  }

  function tidySpoken(text) {
    return String(text == null ? "" : text)
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n");
  }

  function strip(text) {
    return tidySpoken(parse(text).plain).trim();
  }

  return {
    CUES: CUES,
    CUE_ORDER: CUE_ORDER,
    esc: esc,
    cueMeta: cueMeta,
    parse: parse,
    parseMarkup: parseMarkup,
    renderHtml: renderHtml,
    renderParagraphsHtml: renderParagraphsHtml,
    legendItems: legendItems,
    popoverCopy: popoverCopy,
    splitBodyNote: splitBodyNote,
    strip: strip,
    tidySpoken: tidySpoken,
    flattenPlain: flattenPlain,
    normalizeStructured: normalizeStructured,
  };
});
