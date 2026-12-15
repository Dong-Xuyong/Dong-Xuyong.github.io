/**
 * Story overlays, keyword highlights, and speech text for Cards.
 * Deck files stay unchanged. An overlay is optional:
 * progress-sync path audio-flashcards/stories/<deckSlug>.json,
 * then data/stories/<deckSlug>.json. A missing file is a quiet miss.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CardOverlay = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SPEECH_RATE = 0.95;
  var AUTO_READ_KEY = "af-auto-read";
  var ANSWER_BUTTONS = ["Good", "Mark as known"];

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function keywordList(keywords) {
    var keys = [];
    (keywords || []).forEach(function (kw) {
      var s = String(kw == null ? "" : kw);
      if (s) keys.push(s);
    });
    keys.sort(function (a, b) { return b.length - a.length; });
    return keys;
  }

  /**
   * Case-insensitive keyword marks, same idea as the Study app's mark.hl.
   * The original casing is kept. HTML in the card text is escaped.
   */
  function highlight(text, keywords) {
    var raw = String(text == null ? "" : text);
    var keys = keywordList(keywords);
    if (!keys.length) return esc(raw);
    var lower = raw.toLowerCase();
    var ranges = [];
    function overlaps(start, end) {
      var i;
      for (i = 0; i < ranges.length; i++) {
        if (start < ranges[i].end && end > ranges[i].start) return true;
      }
      return false;
    }
    keys.forEach(function (kw) {
      var needle = kw.toLowerCase();
      var from = 0;
      while (from <= lower.length - needle.length) {
        var at = lower.indexOf(needle, from);
        if (at < 0) break;
        var end = at + needle.length;
        if (!overlaps(at, end)) ranges.push({ start: at, end: end });
        from = at + 1;
      }
    });
    ranges.sort(function (a, b) { return a.start - b.start; });
    var out = "";
    var cursor = 0;
    ranges.forEach(function (range) {
      if (range.start < cursor) return;
      out += esc(raw.slice(cursor, range.start));
      out += '<mark class="hl">' + esc(raw.slice(range.start, range.end)) + "</mark>";
      cursor = range.end;
    });
    out += esc(raw.slice(cursor));
    return out;
  }

  /** Escape everything, then turn **bold** into <strong>. */
  function inlineBold(text) {
    return esc(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  function renderStory(text) {
    var raw = String(text == null ? "" : text).replace(/\r\n/g, "\n").trim();
    if (!raw) return "";
    return raw.split(/\n\s*\n/).map(function (para) {
      var body = para.replace(/\n+/g, " ").trim();
      if (!body) return "";
      return "<p>" + inlineBold(body) + "</p>";
    }).filter(Boolean).join("");
  }

  function hasStory(entry) {
    return !!(entry && typeof entry.story === "string" && entry.story.trim());
  }

  /**
   * Collapsed story block. No story key means no section, even when a
   * takeaway is present. The takeaway is a bold line at the end.
   */
  function storySection(entry, opts) {
    if (!hasStory(entry)) return "";
    opts = opts || {};
    var speak = opts.speak !== false;
    var speakBtn = speak
      ? '<button type="button" class="speak-btn" data-speak="story" aria-label="Read story">🔊</button>'
      : "";
    var take = "";
    if (typeof entry.takeaway === "string" && entry.takeaway.trim()) {
      take = '<p class="story-takeaway"><strong>' + esc(entry.takeaway.trim()) + "</strong></p>";
    }
    return '<section class="card-story">' +
      '<div class="story-head">' +
      '<button type="button" class="story-toggle" aria-expanded="false">📖 Story</button>' +
      speakBtn +
      "</div>" +
      '<div class="story-body" hidden>' + renderStory(entry.story) + take + "</div>" +
      "</section>";
  }

  function stripSpeech(text) {
    var s = String(text == null ? "" : text);
  s = s.replace(/\*\*/g, "");
  s = s.replace(/\p{Extended_Pictographic}/gu, "");
  s = s.replace(/[\u200D\uFE0E\uFE0F]/g, "");
  s = s.replace(/\s+([.,;:!?])/g, "$1");
  s = s.replace(/\s+/g, " ").trim();
  return s;
  }

  /** Story read-aloud: the story, then the takeaway, with markup and emoji removed. */
  function storySpeech(entry) {
    if (!hasStory(entry)) return "";
    var parts = [stripSpeech(entry.story)];
    if (typeof entry.takeaway === "string" && entry.takeaway.trim()) {
      parts.push(stripSpeech(entry.takeaway));
    }
    return parts.filter(Boolean).join(" ");
  }

  function voiceScore(voice) {
    var name = ((voice && voice.name) || "") + " " + ((voice && voice.voiceURI) || "");
    var lang = (voice && voice.lang) || "";
    if (!/^en/i.test(lang) && !/english/i.test(name)) return -1;
    var score = 1;
    if (/google/i.test(name)) score += 60;
    if (/microsoft/i.test(name) && /neural|natural/i.test(name)) score += 40;
    if (/samantha/i.test(name)) score += 30;
    if (/natural|neural/i.test(name)) score += 10;
    return score;
  }

  function pickVoice(voices) {
    var best = null;
    var bestScore = 0;
    (voices || []).forEach(function (voice) {
      var score = voiceScore(voice);
      if (score > bestScore) {
        bestScore = score;
        best = voice;
      }
    });
    return best;
  }

  function usableOverlay(data, slug) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (!data.cards || typeof data.cards !== "object" || Array.isArray(data.cards)) return null;
    if (slug && data.deckSlug && data.deckSlug !== slug) return null;
    return data;
  }

  function storyPath(slug) {
    return "audio-flashcards/stories/" + slug + ".json";
  }

  function fetchOverlay(slug, deps) {
    deps = deps || {};
    if (!slug || !/^[A-Za-z0-9-]+$/.test(slug)) return Promise.resolve(null);
    var remote = deps.cfg && typeof deps.ghGet === "function"
      ? Promise.resolve().then(function () {
          return deps.ghGet(deps.cfg, "contents/" + storyPath(slug));
        }).catch(function () { return null; })
      : Promise.resolve(null);
    return remote.then(function (data) {
      var picked = usableOverlay(data, slug);
      if (picked) return picked;
      if (typeof deps.fetchJson !== "function") return null;
      return Promise.resolve().then(function () {
        return deps.fetchJson("data/stories/" + slug + ".json");
      }).then(function (local) {
        return usableOverlay(local, slug);
      }).catch(function () { return null; });
    });
  }

  return {
    SPEECH_RATE: SPEECH_RATE,
    AUTO_READ_KEY: AUTO_READ_KEY,
    ANSWER_BUTTONS: ANSWER_BUTTONS,
    esc: esc,
    highlight: highlight,
    renderStory: renderStory,
    storySection: storySection,
    stripSpeech: stripSpeech,
    storySpeech: storySpeech,
    pickVoice: pickVoice,
    usableOverlay: usableOverlay,
    storyPath: storyPath,
    fetchOverlay: fetchOverlay,
  };
});
