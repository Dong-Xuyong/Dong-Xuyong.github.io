/**
 * Pure helpers for Speaking Scripts, inline vocal cue pills, timings, and top-level hash routing.
 * Kept DOM-free so unit tests run directly in Node without a browser.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ScriptsCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var CUE_MAP = {
    "[PAUSE]": { id: "pause", label: "PAUSE", hint: "Hold one full beat of silence" },
    "[SLOW]": { id: "slow", label: "SLOW", hint: "Slow down on the next words" },
    "[EMPHASIZE]": { id: "emphasize", label: "EMPHASIZE", hint: "Lean into this key word" },
    "[DROP PITCH]": { id: "drop-pitch", label: "DROP PITCH", hint: "Land the sentence downward" },
    "[LOUDER]": { id: "louder", label: "LOUDER", hint: "Project to the back of the room" },
    "[BREATHE]": { id: "breathe", label: "BREATHE", hint: "Take a full calm belly breath" },
  };

  var CUE_RE = /(\[(?:PAUSE|SLOW|EMPHASIZE|DROP PITCH|LOUDER|BREATHE)\])/g;

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parseLineTokens(line) {
    var raw = String(line == null ? "" : line);
    if (!raw) return [];
    var parts = raw.split(CUE_RE);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      if (Object.prototype.hasOwnProperty.call(CUE_MAP, part)) {
        var meta = CUE_MAP[part];
        out.push({
          type: "cue",
          token: part,
          id: meta.id,
          label: meta.label,
          hint: meta.hint,
        });
      } else {
        out.push({ type: "text", text: part });
      }
    }
    return out;
  }

  function renderLineHtml(line) {
    var tokens = parseLineTokens(line);
    if (!tokens.length) return "";
    return tokens.map(function (tok) {
      if (tok.type === "cue") {
        return '<span class="tp-cue tp-cue--' + tok.id + '" title="' + esc(tok.hint) + '">' + esc(tok.label) + "</span>";
      }
      return '<span class="tp-text">' + esc(tok.text) + "</span>";
    }).join("");
  }

  function stripCuesForSpeech(line) {
    var s = String(line == null ? "" : line);
    s = s.replace(CUE_RE, " ");
    s = s.replace(/\s+([.,;:!?])/g, "$1");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  function filterScripts(scripts, categoryId) {
    var list = Array.isArray(scripts) ? scripts : [];
    var cat = typeof categoryId === "string" ? categoryId.trim() : "";
    if (!cat || cat === "all") return list.slice();
    return list.filter(function (s) { return s && s.categoryId === cat; });
  }

  function findScript(scripts, id) {
    if (!id || !Array.isArray(scripts)) return null;
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i] && scripts[i].id === id) return scripts[i];
    }
    return null;
  }

  function categoryMeta(categories, categoryId) {
    if (!Array.isArray(categories) || !categoryId) return null;
    for (var i = 0; i < categories.length; i++) {
      if (categories[i] && categories[i].id === categoryId) return categories[i];
    }
    return null;
  }

  function formatDuration(sec) {
    var n = Math.round(Number(sec) || 0);
    if (n <= 0) return "0s";
    if (n < 60) return n + "s";
    var m = Math.floor(n / 60);
    var r = n % 60;
    return r === 0 ? m + "m" : m + ":" + (r < 10 ? "0" : "") + r;
  }

  function formatClock(sec) {
    var s = typeof sec === "number" && isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  function langBadge(lang) {
    var raw = String(lang || "en").trim();
    if (!raw) return "EN";
    return raw.toUpperCase();
  }

  function voiceDisplayName(voice) {
    var raw = String(voice || "").trim();
    if (!raw) return "";
    if (raw.indexOf("Andrew") !== -1) return "Andrew · Neural";
    if (raw.indexOf("Duarte") !== -1) return "Duarte · Neural";
    if (raw.indexOf("Brian") !== -1) return "Brian · Neural";
    if (raw.indexOf("Ryan") !== -1) return "Ryan · Neural";
    return raw.replace(/Neural$/i, "").replace(/^[a-z]{2}-[A-Z]{2}-/, "");
  }

  function computeLineTimings(script) {
    if (!script || !Array.isArray(script.lines) || !script.lines.length) return [];
    var lines = script.lines;
    if (
      Array.isArray(script.lineTimings) &&
      script.lineTimings.length === lines.length &&
      script.lineTimings.every(function (t) {
        return t && typeof t.start === "number" && typeof t.end === "number" && t.end > t.start;
      })
    ) {
      return script.lineTimings.map(function (t) {
        return { start: t.start, end: t.end };
      });
    }

    var total = Number(script.audioDurationSec) || Number(script.durationSec) || lines.length * 4;
    var weights = lines.map(function (line) {
      var spoken = stripCuesForSpeech(line);
      var words = spoken ? (spoken.match(/\S+/g) || []).length : 0;
      var pauses = (String(line).match(/\[PAUSE\]/g) || []).length;
      var breaths = (String(line).match(/\[BREATHE\]/g) || []).length;
      return Math.max(1.4, words * 0.42 + pauses * 0.9 + breaths * 0.5);
    });
    var sum = weights.reduce(function (acc, w) { return acc + w; }, 0) || 1;
    var t = 0;
    return weights.map(function (w) {
      var dur = total * (w / sum);
      var slot = { start: Math.round(t * 1000) / 1000, end: Math.round((t + dur) * 1000) / 1000 };
      t += dur;
      return slot;
    });
  }

  function activeLineAt(timings, timeSec) {
    if (!Array.isArray(timings) || !timings.length) return -1;
    var t = typeof timeSec === "number" && isFinite(timeSec) ? timeSec : 0;
    if (t < 0) return 0;
    var hold = 0;
    for (var i = 0; i < timings.length; i++) {
      var slot = timings[i];
      if (!slot) continue;
      if (t + 1e-6 < slot.start) return hold;
      hold = i;
      if (t < slot.end) return i;
    }
    return hold;
  }

  function parseRoute(hash) {
    var h = String(hash || "").replace(/^#/, "").trim();
    if (!h || h === "speak") {
      return { mode: "speaking", view: "home", slug: "", scriptId: "" };
    }
    if (h.indexOf("speak/session/") === 0) {
      var slug = decodeURIComponent(h.slice("speak/session/".length).split("/")[0] || "");
      return slug
        ? { mode: "speaking", view: "session", slug: slug, scriptId: "" }
        : { mode: "speaking", view: "home", slug: "", scriptId: "" };
    }
    if (h.indexOf("speak/lesson/") === 0) {
      var lessonId = decodeURIComponent(h.slice("speak/lesson/".length).split("/")[0] || "");
      return lessonId
        ? { mode: "speaking", view: "lesson", slug: lessonId, scriptId: "" }
        : { mode: "speaking", view: "home", slug: "", scriptId: "" };
    }
    if (h.indexOf("speak/feedback/") === 0) {
      var takeId = decodeURIComponent(h.slice("speak/feedback/".length).split("/")[0] || "");
      return takeId
        ? { mode: "speaking", view: "feedback", slug: takeId, scriptId: "" }
        : { mode: "speaking", view: "home", slug: "", scriptId: "" };
    }
    if (h === "speak/take" || h.indexOf("speak/take?") === 0 || h.indexOf("speak/take/") === 0) {
      return { mode: "speaking", view: "take", slug: "", scriptId: "" };
    }
    if (h === "speak/baseline") return { mode: "speaking", view: "baseline", slug: "", scriptId: "" };
    if (h === "speak/habits") return { mode: "speaking", view: "habits", slug: "", scriptId: "" };
    if (h === "speak/stories") return { mode: "speaking", view: "stories", slug: "", scriptId: "" };
    if (h.indexOf("speak/") === 0) {
      return { mode: "speaking", view: "home", slug: "", scriptId: "" };
    }
    if (h === "stories") {
      return { mode: "stories", view: "list", slug: "", scriptId: "" };
    }
    if (h === "scripts") {
      return { mode: "speaking", view: "home", slug: "", scriptId: "" };
    }
    if (h.indexOf("scripts/") === 0) {
      var scriptId = decodeURIComponent(h.slice("scripts/".length).split("/")[0] || "");
      return scriptId
        ? { mode: "script", view: "reader", slug: "", scriptId: scriptId }
        : { mode: "speaking", view: "home", slug: "", scriptId: "" };
    }
    return { mode: "speaking", view: "home", slug: "", scriptId: "" };
  }

  return {
    CUE_MAP: CUE_MAP,
    esc: esc,
    parseLineTokens: parseLineTokens,
    renderLineHtml: renderLineHtml,
    stripCuesForSpeech: stripCuesForSpeech,
    filterScripts: filterScripts,
    findScript: findScript,
    categoryMeta: categoryMeta,
    formatDuration: formatDuration,
    formatClock: formatClock,
    langBadge: langBadge,
    voiceDisplayName: voiceDisplayName,
    computeLineTimings: computeLineTimings,
    activeLineAt: activeLineAt,
    parseRoute: parseRoute,
  };
});
