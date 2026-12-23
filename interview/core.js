/**
 * Pure domain logic for Dong's Interview Prep app:
 * - Lisbon ISO timestamps & week boundaries
 * - Timer formatting, progress & urgency
 * - Mastery scoring & weakest-area selection
 * - Readiness KPI aggregation
 * - Speaking deep-link generation
 * - Drill & STAR story CRUD (soft-delete only, unknown-key preserving)
 * - Schema v1 serialization & 409 union-by-id conflict merge
 */
(function (root) {
  "use strict";

  var SCHEMA_VERSION = 1;
  var APP_ID = "interview";
  var CACHE_KEY = "interview-prep-v1-cache";
  var ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

  var KNOWN_TOP_KEYS = {
    schemaVersion: true,
    updatedAt: true,
    drills: true,
    stories: true,
    questionRatings: true,
  };

  var KNOWN_DRILL_KEYS = {
    id: true,
    questionId: true,
    topic: true,
    durationSec: true,
    rating: true,
    note: true,
    at: true,
    updatedAt: true,
    deleted: true,
  };

  var KNOWN_STORY_KEYS = {
    id: true,
    title: true,
    hook: true,
    situation: true,
    task: true,
    action: true,
    result: true,
    tags: true,
    updatedAt: true,
    deleted: true,
  };

  var KNOWN_RATING_KEYS = {
    rating: true,
    attempts: true,
    lastAt: true,
  };

  var RATING_META = {
    0: { rating: 0, label: "Unseen", statusKey: "unseen" },
    1: { rating: 1, label: "Needs work", statusKey: "needs-work" },
    2: { rating: 2, label: "Solid", statusKey: "solid" },
    3: { rating: 3, label: "Nailed it", statusKey: "mastered" },
  };

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function cloneShallow(obj) {
    var out = {};
    if (!isRecord(obj)) return out;
    Object.keys(obj).forEach(function (k) {
      out[k] = Array.isArray(obj[k]) ? obj[k].slice() : obj[k];
    });
    return out;
  }

  function copyUnknownKeys(target, source, knownMap) {
    if (!isRecord(source)) return target;
    Object.keys(source).forEach(function (key) {
      if (!knownMap[key] && !own(target, key)) {
        target[key] = Array.isArray(source[key]) ? source[key].slice() : source[key];
      }
    });
    return target;
  }

  // --- Lisbon Time Helpers ---

  function lisbonParts(date) {
    var d = date instanceof Date ? date : date ? new Date(date) : new Date();
    var parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "shortOffset",
    }).formatToParts(d);
    var out = {};
    parts.forEach(function (p) {
      out[p.type] = p.value;
    });
    return out;
  }

  function lisbonDay(date) {
    var p = lisbonParts(date);
    return p.year + "-" + p.month + "-" + p.day;
  }

  function lisbonNow(date) {
    var p = lisbonParts(date);
    var match = /^GMT(?:(\+|-)(\d{1,2})(?::(\d{2}))?)?$/.exec(p.timeZoneName || "GMT");
    var sign = match && match[1] ? match[1] : "+";
    var hour = match && match[2] ? +match[2] : 0;
    var minute = match && match[3] ? +match[3] : 0;
    return (
      p.year +
      "-" +
      p.month +
      "-" +
      p.day +
      "T" +
      p.hour +
      ":" +
      p.minute +
      ":" +
      p.second +
      sign +
      (hour < 10 ? "0" : "") +
      hour +
      ":" +
      (minute < 10 ? "0" : "") +
      minute
    );
  }

  function validTimestamp(value) {
    return (
      typeof value === "string" &&
      !/Z$/i.test(value) &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?[+-]\d{2}:\d{2}$/.test(value) &&
      !isNaN(Date.parse(value))
    );
  }

  function parseStampMs(value) {
    if (typeof value !== "string" || !value) return 0;
    var ms = Date.parse(value);
    return isNaN(ms) ? 0 : ms;
  }

  function resolveStamp(nowStamp) {
    return validTimestamp(nowStamp) ? nowStamp : lisbonNow();
  }

  function dayIsoUTC(d) {
    var m = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    return (
      d.getUTCFullYear() +
      "-" +
      (m < 10 ? "0" : "") +
      m +
      "-" +
      (day < 10 ? "0" : "") +
      day
    );
  }

  function lisbonWeekBounds(now) {
    var today = lisbonDay(now || new Date());
    var parts = today.split("-");
    var d = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
    var dow = d.getUTCDay(); // 0=Sun..6=Sat
    var offsetToMon = dow === 0 ? -6 : 1 - dow;
    var mon = new Date(d.getTime());
    mon.setUTCDate(mon.getUTCDate() + offsetToMon);
    var sun = new Date(mon.getTime());
    sun.setUTCDate(sun.getUTCDate() + 6);
    return {
      today: today,
      monday: dayIsoUTC(mon),
      sunday: dayIsoUTC(sun),
    };
  }

  function formatShortTime(isoString, now) {
    var ms = parseStampMs(isoString);
    if (!ms) return "";
    var ref = now instanceof Date ? now : new Date();
    var diffMin = Math.floor((ref.getTime() - ms) / 60000);
    if (diffMin < 1) return "just now";
    if (diffMin < 60) return diffMin + "m ago";
    var diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return diffHr + "h ago";
    var diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return diffDay + "d ago";
    var p = lisbonParts(new Date(ms));
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return +p.day + " " + months[+p.month - 1];
  }

  // --- ID & Timer Helpers ---

  function generateId(prefix, existingIds, rng) {
    var rand = typeof rng === "function" ? rng : Math.random;
    var seen = {};
    if (Array.isArray(existingIds)) {
      existingIds.forEach(function (id) {
        if (id) seen[id] = true;
      });
    } else if (isRecord(existingIds)) {
      seen = existingIds;
    }
    var attempt;
    for (attempt = 0; attempt < 100; attempt++) {
      var suffix = "";
      var i;
      for (i = 0; i < 6; i++) {
        var idx = Math.floor(rand() * ID_ALPHABET.length);
        if (idx < 0) idx = 0;
        if (idx >= ID_ALPHABET.length) idx = ID_ALPHABET.length - 1;
        suffix += ID_ALPHABET.charAt(idx);
      }
      var candidate = prefix + "_" + suffix;
      if (!seen[candidate]) return candidate;
    }
    return prefix + "_" + String(Date.now()).slice(-6);
  }

  function formatTimer(seconds) {
    var n = Number(seconds);
    if (!isFinite(n) || n < 0) n = 0;
    var total = Math.floor(n);
    var mins = Math.floor(total / 60);
    var secs = total % 60;
    return (mins < 10 ? "0" : "") + mins + ":" + (secs < 10 ? "0" : "") + secs;
  }

  function timerProgress(remainingSec, totalSec) {
    var total = Number(totalSec);
    var rem = Number(remainingSec);
    if (!isFinite(total) || total <= 0) return 0;
    if (!isFinite(rem) || rem <= 0) return 0;
    if (rem >= total) return 1;
    return rem / total;
  }

  function timerUrgency(remainingSec, totalSec) {
    var rem = Number(remainingSec);
    if (!isFinite(rem) || rem <= 0) return "done";
    if (rem <= 15) return "urgent";
    if (rem <= 30 || (isFinite(totalSec) && totalSec > 0 && rem / totalSec <= 0.25)) return "warn";
    return "normal";
  }

  // --- Speaking Deep Link ---

  function cleanText(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function buildSpeakingUrl(prompt) {
    var clean = cleanText(prompt);
    return "/audio-flashcards/?source=interview&prompt=" + encodeURIComponent(clean);
  }

  function buildStorySpeakingPrompt(story) {
    if (!isRecord(story)) return "";
    var title = cleanText(story.title);
    var hook = cleanText(story.hook);
    if (title && hook) return "STAR Story — " + title + ": " + hook;
    return title || hook || "Tell me about a challenging engineering project you owned end to end.";
  }

  // --- Sanitization & Normalization ---

  function normalizeRatingValue(val) {
    var n = Number(val);
    if (n === 1 || n === 2 || n === 3) return n;
    return 0;
  }

  function sanitizeTags(tags) {
    var list = Array.isArray(tags)
      ? tags
      : typeof tags === "string"
        ? tags.split(",")
        : [];
    var seen = {};
    var out = [];
    list.forEach(function (item) {
      var t = cleanText(item).slice(0, 48);
      if (!t) return;
      var key = t.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      out.push(t);
    });
    return out;
  }

  function normalizeDrill(raw) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id.trim()) return null;
    var out = {};
    copyUnknownKeys(out, raw, KNOWN_DRILL_KEYS);
    out.id = raw.id.trim();
    out.questionId = typeof raw.questionId === "string" ? raw.questionId.trim() : "";
    out.topic = typeof raw.topic === "string" ? raw.topic.trim() : "";
    var dur = Number(raw.durationSec);
    out.durationSec = isFinite(dur) && dur >= 0 ? Math.round(dur) : 90;
    var r = normalizeRatingValue(raw.rating);
    out.rating = r || 1;
    out.note = typeof raw.note === "string" ? raw.note.trim().slice(0, 500) : "";
    out.at = typeof raw.at === "string" && parseStampMs(raw.at) ? raw.at : resolveStamp(raw.updatedAt);
    out.updatedAt =
      typeof raw.updatedAt === "string" && parseStampMs(raw.updatedAt)
        ? raw.updatedAt
        : out.at;
    if (raw.deleted === true) out.deleted = true;
    return out;
  }

  function normalizeStory(raw) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id.trim()) return null;
    var out = {};
    copyUnknownKeys(out, raw, KNOWN_STORY_KEYS);
    out.id = raw.id.trim();
    out.title = typeof raw.title === "string" ? raw.title.trim().slice(0, 200) : "";
    out.hook = typeof raw.hook === "string" ? raw.hook.trim().slice(0, 500) : "";
    out.situation = typeof raw.situation === "string" ? raw.situation.trim().slice(0, 2000) : "";
    out.task = typeof raw.task === "string" ? raw.task.trim().slice(0, 2000) : "";
    out.action = typeof raw.action === "string" ? raw.action.trim().slice(0, 3000) : "";
    out.result = typeof raw.result === "string" ? raw.result.trim().slice(0, 2000) : "";
    out.tags = sanitizeTags(raw.tags);
    out.updatedAt =
      typeof raw.updatedAt === "string" && parseStampMs(raw.updatedAt)
        ? raw.updatedAt
        : lisbonNow();
    if (raw.deleted === true) out.deleted = true;
    return out;
  }

  function normalizeQuestionRating(raw) {
    if (!isRecord(raw)) return null;
    var r = normalizeRatingValue(raw.rating);
    if (!r) return null;
    var out = {};
    copyUnknownKeys(out, raw, KNOWN_RATING_KEYS);
    out.rating = r;
    var att = Number(raw.attempts);
    out.attempts = isFinite(att) && att >= 1 ? Math.floor(att) : 1;
    out.lastAt =
      typeof raw.lastAt === "string" && parseStampMs(raw.lastAt)
        ? raw.lastAt
        : lisbonNow();
    return out;
  }

  function emptyDocument(nowStamp) {
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: resolveStamp(nowStamp),
      drills: [],
      stories: [],
      questionRatings: {},
    };
  }

  function normalizeDocument(raw, nowStamp) {
    if (!isRecord(raw)) return emptyDocument(nowStamp);
    var out = {};
    copyUnknownKeys(out, raw, KNOWN_TOP_KEYS);
    out.schemaVersion = SCHEMA_VERSION;
    out.updatedAt =
      typeof raw.updatedAt === "string" && parseStampMs(raw.updatedAt)
        ? raw.updatedAt
        : resolveStamp(nowStamp);

    var drillMap = {};
    var drills = [];
    if (Array.isArray(raw.drills)) {
      raw.drills.forEach(function (item) {
        var norm = normalizeDrill(item);
        if (!norm) return;
        if (!drillMap[norm.id]) {
          drillMap[norm.id] = norm;
          drills.push(norm);
        } else {
          drillMap[norm.id] = mergeItem(drillMap[norm.id], norm, KNOWN_DRILL_KEYS, "updatedAt", "at");
        }
      });
    }
    out.drills = drills.map(function (d) {
      return drillMap[d.id];
    });

    var storyMap = {};
    var stories = [];
    if (Array.isArray(raw.stories)) {
      raw.stories.forEach(function (item) {
        var norm = normalizeStory(item);
        if (!norm) return;
        if (!storyMap[norm.id]) {
          storyMap[norm.id] = norm;
          stories.push(norm);
        } else {
          storyMap[norm.id] = mergeItem(storyMap[norm.id], norm, KNOWN_STORY_KEYS, "updatedAt");
        }
      });
    }
    out.stories = stories.map(function (s) {
      return storyMap[s.id];
    });

    var ratings = {};
    if (isRecord(raw.questionRatings)) {
      Object.keys(raw.questionRatings).forEach(function (qId) {
        var norm = normalizeQuestionRating(raw.questionRatings[qId]);
        if (norm) ratings[qId] = norm;
      });
    }
    out.questionRatings = ratings;
    return out;
  }

  function ensureDefaultStories(doc, defaultStories) {
    var base = normalizeDocument(doc);
    if (!Array.isArray(defaultStories) || !defaultStories.length) return base;
    var existing = {};
    base.stories.forEach(function (s) {
      existing[s.id] = true;
    });
    var nextStories = base.stories.slice();
    defaultStories.forEach(function (tmpl) {
      var norm = normalizeStory(tmpl);
      if (norm && !existing[norm.id]) {
        nextStories.push(norm);
        existing[norm.id] = true;
      }
    });
    base.stories = nextStories;
    return base;
  }

  // --- Union-by-ID 409 Conflict Merge ---

  function mergeItem(a, b, knownMap, primaryTimeKey, fallbackTimeKey) {
    var aTime = parseStampMs(a[primaryTimeKey]) || (fallbackTimeKey ? parseStampMs(a[fallbackTimeKey]) : 0);
    var bTime = parseStampMs(b[primaryTimeKey]) || (fallbackTimeKey ? parseStampMs(b[fallbackTimeKey]) : 0);
    var winner = bTime > aTime ? b : a;
    var loser = winner === b ? a : b;
    var merged = {};
    copyUnknownKeys(merged, loser, knownMap);
    Object.keys(winner).forEach(function (key) {
      merged[key] = Array.isArray(winner[key]) ? winner[key].slice() : winner[key];
    });
    return merged;
  }

  function unionById(localList, remoteList, knownMap, primaryTimeKey, fallbackTimeKey) {
    var map = {};
    var order = [];

    function ingest(item) {
      if (!item || !item.id) return;
      if (!own(map, item.id)) {
        map[item.id] = cloneShallow(item);
        order.push(item.id);
      } else {
        // Note: order of args (existing, incoming) — on tie, existing (local) wins if local ingested first
        map[item.id] = mergeItem(map[item.id], item, knownMap, primaryTimeKey, fallbackTimeKey);
      }
    }

    (localList || []).forEach(ingest);
    (remoteList || []).forEach(ingest);

    return order.map(function (id) {
      return map[id];
    });
  }

  function mergeQuestionRatings(localRatings, remoteRatings) {
    var out = {};
    var keys = {};
    if (isRecord(localRatings)) {
      Object.keys(localRatings).forEach(function (k) {
        keys[k] = true;
      });
    }
    if (isRecord(remoteRatings)) {
      Object.keys(remoteRatings).forEach(function (k) {
        keys[k] = true;
      });
    }
    Object.keys(keys).forEach(function (qId) {
      var loc = isRecord(localRatings) ? localRatings[qId] : null;
      var rem = isRecord(remoteRatings) ? remoteRatings[qId] : null;
      if (loc && !rem) {
        out[qId] = cloneShallow(loc);
      } else if (!loc && rem) {
        out[qId] = cloneShallow(rem);
      } else if (loc && rem) {
        out[qId] = mergeItem(loc, rem, KNOWN_RATING_KEYS, "lastAt");
      }
    });
    return out;
  }

  function mergeDocuments(localRaw, remoteRaw, nowStamp) {
    if (!isRecord(remoteRaw)) {
      var onlyLocal = normalizeDocument(localRaw, nowStamp);
      if (validTimestamp(nowStamp)) onlyLocal.updatedAt = nowStamp;
      return onlyLocal;
    }
    if (!isRecord(localRaw)) {
      var onlyRemote = normalizeDocument(remoteRaw, nowStamp);
      if (validTimestamp(nowStamp)) onlyRemote.updatedAt = nowStamp;
      return onlyRemote;
    }

    var local = normalizeDocument(localRaw, nowStamp);
    var remote = normalizeDocument(remoteRaw, nowStamp);
    var merged = {};

    // Preserve unknown top-level keys from both sides (newer top-level doc wins conflicts)
    var localTopMs = parseStampMs(local.updatedAt);
    var remoteTopMs = parseStampMs(remote.updatedAt);
    if (remoteTopMs > localTopMs) {
      copyUnknownKeys(merged, remoteRaw, KNOWN_TOP_KEYS);
      copyUnknownKeys(merged, localRaw, KNOWN_TOP_KEYS);
    } else {
      copyUnknownKeys(merged, localRaw, KNOWN_TOP_KEYS);
      copyUnknownKeys(merged, remoteRaw, KNOWN_TOP_KEYS);
    }

    merged.schemaVersion = SCHEMA_VERSION;

    var latestStamp = local.updatedAt;
    if (remoteTopMs > localTopMs) latestStamp = remote.updatedAt;
    if (validTimestamp(nowStamp) && parseStampMs(nowStamp) >= parseStampMs(latestStamp)) {
      latestStamp = nowStamp;
    }
    merged.updatedAt = latestStamp;

    merged.drills = unionById(local.drills, remote.drills, KNOWN_DRILL_KEYS, "updatedAt", "at");
    merged.stories = unionById(local.stories, remote.stories, KNOWN_STORY_KEYS, "updatedAt");
    merged.questionRatings = mergeQuestionRatings(local.questionRatings, remote.questionRatings);

    return merged;
  }

  function syncSave(ghSync, cfg, localDoc, nowStamp) {
    if (!ghSync || typeof ghSync.updateJson !== "function" || !cfg || !cfg.token) {
      return Promise.reject(new Error("Sync unavailable"));
    }
    var stamp = resolveStamp(nowStamp);
    return ghSync.updateJson(cfg, APP_ID, function (remote) {
      return mergeDocuments(localDoc, remote, stamp);
    });
  }

  // --- Mastery, Topic Stats & Weakest-Area Selection ---

  function getQuestionRating(ratings, questionId) {
    var entry = isRecord(ratings) && questionId ? ratings[questionId] : null;
    var r = entry ? normalizeRatingValue(entry.rating) : 0;
    var meta = RATING_META[r] || RATING_META[0];
    return {
      rating: meta.rating,
      label: meta.label,
      statusKey: meta.statusKey,
      attempts: entry && typeof entry.attempts === "number" ? entry.attempts : 0,
      lastAt: entry && typeof entry.lastAt === "string" ? entry.lastAt : null,
    };
  }

  // Known weakness (rating 1 = 0.5) ranks even weaker than unseen (1.0),
  // followed by solid (2.0) and nailed it (3.0).
  function questionReadinessScore(rating) {
    if (rating === 1) return 0.5;
    if (rating === 2) return 2.0;
    if (rating === 3) return 3.0;
    return 1.0;
  }

  function computeTopicStats(questions, ratings, topicsOrder) {
    var topicList = Array.isArray(topicsOrder) && topicsOrder.length ? topicsOrder.slice() : [];
    var seenTopic = {};
    topicList.forEach(function (t) {
      seenTopic[t] = true;
    });
    (questions || []).forEach(function (q) {
      if (q && q.topic && !seenTopic[q.topic]) {
        seenTopic[q.topic] = true;
        topicList.push(q.topic);
      }
    });

    return topicList.map(function (topic) {
      var inTopic = (questions || []).filter(function (q) {
        return q && q.topic === topic;
      });
      var unseen = 0;
      var needsWork = 0;
      var solid = 0;
      var mastered = 0;
      var attempts = 0;
      var readinessSum = 0;

      inTopic.forEach(function (q) {
        var info = getQuestionRating(ratings, q.id);
        if (info.rating === 0) unseen += 1;
        else if (info.rating === 1) needsWork += 1;
        else if (info.rating === 2) solid += 1;
        else if (info.rating === 3) mastered += 1;
        attempts += info.attempts;
        readinessSum += questionReadinessScore(info.rating);
      });

      var total = inTopic.length;
      return {
        topic: topic,
        total: total,
        unseen: unseen,
        needsWork: needsWork,
        solid: solid,
        mastered: mastered,
        attempts: attempts,
        avgReadiness: total > 0 ? readinessSum / total : 3.0,
        isMastered: total > 0 && mastered === total,
      };
    });
  }

  function findWeakestTopic(questions, ratings, topicsOrder) {
    var stats = computeTopicStats(questions, ratings, topicsOrder).filter(function (s) {
      return s.total > 0;
    });
    if (!stats.length) return null;

    var sorted = stats.slice().sort(function (a, b) {
      if (Math.abs(a.avgReadiness - b.avgReadiness) > 1e-9) {
        return a.avgReadiness - b.avgReadiness;
      }
      if (a.needsWork !== b.needsWork) return b.needsWork - a.needsWork;
      if (a.unseen !== b.unseen) return b.unseen - a.unseen;
      return 0;
    });
    return sorted[0];
  }

  function selectNextQuestion(questions, ratings, options) {
    var opts = options || {};
    var mode = opts.mode === "random" ? "random" : "weakest";
    var topicFilter = opts.topic && opts.topic !== "All" ? opts.topic : "";
    var excludeId = opts.excludeId || "";
    var rand = typeof opts.rng === "function" ? opts.rng : Math.random;

    var pool = (questions || []).filter(function (q) {
      return !topicFilter || q.topic === topicFilter;
    });
    if (!pool.length) return null;

    var candidates =
      pool.length > 1 && excludeId
        ? pool.filter(function (q) {
            return q.id !== excludeId;
          })
        : pool.slice();
    if (!candidates.length) candidates = pool.slice();

    if (mode === "random") {
      var pickIdx = Math.floor(rand() * candidates.length);
      if (pickIdx < 0) pickIdx = 0;
      if (pickIdx >= candidates.length) pickIdx = candidates.length - 1;
      var randomQ = candidates[pickIdx];
      return {
        question: randomQ,
        reason: topicFilter ? "Random · " + topicFilter : "Random pick",
      };
    }

    // Weakest-area mode
    var topicStats = computeTopicStats(questions, ratings, opts.topicsOrder);
    var topicScoreMap = {};
    var topicRankMap = {};
    topicStats.forEach(function (st, idx) {
      topicScoreMap[st.topic] = st.avgReadiness;
      topicRankMap[st.topic] = idx;
    });

    var scored = candidates.map(function (q) {
      var info = getQuestionRating(ratings, q.id);
      return {
        question: q,
        info: info,
        qScore: questionReadinessScore(info.rating),
        tScore: own(topicScoreMap, q.topic) ? topicScoreMap[q.topic] : 1.0,
        tRank: own(topicRankMap, q.topic) ? topicRankMap[q.topic] : 999,
        lastMs: parseStampMs(info.lastAt),
      };
    });

    scored.sort(function (a, b) {
      // 1. Weakest question readiness first (Needs work < Unseen < Solid < Nailed it)
      if (Math.abs(a.qScore - b.qScore) > 1e-9) return a.qScore - b.qScore;
      // 2. Weakest topic average readiness first
      if (Math.abs(a.tScore - b.tScore) > 1e-9) return a.tScore - b.tScore;
      // 3. Canonical weakest topic order (matches KPI Weakest topic tile on tie)
      if (a.tRank !== b.tRank) return a.tRank - b.tRank;
      // 4. Least recently practiced first
      if (a.lastMs !== b.lastMs) return a.lastMs - b.lastMs;
      return 0;
    });

    var best = scored[0];
    var tied = scored.filter(function (entry) {
      return (
        Math.abs(entry.qScore - best.qScore) <= 1e-9 &&
        Math.abs(entry.tScore - best.tScore) <= 1e-9 &&
        entry.tRank === best.tRank &&
        entry.lastMs === best.lastMs
      );
    });

    var chosenIdx = Math.floor(rand() * tied.length);
    if (chosenIdx < 0) chosenIdx = 0;
    if (chosenIdx >= tied.length) chosenIdx = tied.length - 1;
    var chosen = tied[chosenIdx];

    var reasonPrefix = topicFilter ? topicFilter : "Weakest area";
    return {
      question: chosen.question,
      reason: reasonPrefix + " · " + chosen.info.label,
    };
  }

  // --- Story Readiness & KPI Aggregation ---

  function hasFillInPlaceholder(text) {
    return /\[fill in\b/i.test(String(text || ""));
  }

  function isStoryReady(story) {
    if (!isRecord(story) || story.deleted === true) return false;
    var fields = [story.title, story.situation, story.task, story.action, story.result];
    var i;
    for (i = 0; i < fields.length; i++) {
      var val = cleanText(fields[i]);
      if (!val) return false;
      if (hasFillInPlaceholder(val)) return false;
    }
    if (hasFillInPlaceholder(story.hook)) return false;
    return true;
  }

  function activeDrills(doc) {
    var list = doc && Array.isArray(doc.drills) ? doc.drills : [];
    return list
      .filter(function (d) {
        return d && d.deleted !== true;
      })
      .slice()
      .sort(function (a, b) {
        return parseStampMs(b.at || b.updatedAt) - parseStampMs(a.at || a.updatedAt);
      });
  }

  function activeStories(doc) {
    var list = doc && Array.isArray(doc.stories) ? doc.stories : [];
    return list.filter(function (s) {
      return s && s.deleted !== true;
    });
  }

  function drillsThisWeekCount(drills, now) {
    var bounds = lisbonWeekBounds(now || new Date());
    var count = 0;
    (drills || []).forEach(function (d) {
      if (!d || d.deleted === true) return;
      var ms = parseStampMs(d.at || d.updatedAt);
      if (!ms) return;
      var day = lisbonDay(new Date(ms));
      if (day >= bounds.monday && day <= bounds.sunday) count += 1;
    });
    return count;
  }

  function computeReadinessKpis(questions, doc, now, topicsOrder) {
    var ratings = doc && isRecord(doc.questionRatings) ? doc.questionRatings : {};
    var drills = doc && Array.isArray(doc.drills) ? doc.drills : [];
    var stories = activeStories(doc);
    var topicStats = computeTopicStats(questions, ratings, topicsOrder);
    var weakest = findWeakestTopic(questions, ratings, topicsOrder);

    var masteredQuestions = 0;
    (questions || []).forEach(function (q) {
      if (getQuestionRating(ratings, q.id).rating === 3) masteredQuestions += 1;
    });

    var masteredTopics = topicStats.filter(function (t) {
      return t.isMastered;
    }).length;

    var readyStories = stories.filter(isStoryReady).length;

    return {
      drillsThisWeek: drillsThisWeekCount(drills, now),
      totalDrills: activeDrills(doc).length,
      masteredQuestions: masteredQuestions,
      totalQuestions: (questions || []).length,
      masteredTopics: masteredTopics,
      totalTopics: topicStats.length,
      starStoriesReady: readyStories,
      starStoriesTotal: stories.length,
      weakestTopic: weakest ? weakest.topic : "",
      weakestTopicStats: weakest,
      topicStats: topicStats,
    };
  }

  // --- Immutable CRUD Operations ---

  function recordDrill(doc, input, nowStamp, rng) {
    var next = normalizeDocument(doc, nowStamp);
    var stamp = resolveStamp(nowStamp);
    var existingIds = next.drills.map(function (d) {
      return d.id;
    });
    var rating = normalizeRatingValue(input && input.rating);
    if (!rating) throw new Error("Rating must be 1, 2, or 3");

    var durationSec = Number(input && input.durationSec);
    if (!isFinite(durationSec) || durationSec < 0) durationSec = 90;

    var drill = {
      id: generateId("drl", existingIds, rng),
      questionId: cleanText(input && input.questionId),
      topic: cleanText(input && input.topic),
      durationSec: Math.round(durationSec),
      rating: rating,
      note: typeof (input && input.note) === "string" ? input.note.trim().slice(0, 500) : "",
      at: stamp,
      updatedAt: stamp,
    };

    next.drills = [drill].concat(next.drills);

    if (drill.questionId) {
      var prev = isRecord(next.questionRatings[drill.questionId])
        ? cloneShallow(next.questionRatings[drill.questionId])
        : {};
      var prevAttempts = typeof prev.attempts === "number" && prev.attempts > 0 ? prev.attempts : 0;
      prev.rating = rating;
      prev.attempts = prevAttempts + 1;
      prev.lastAt = stamp;
      next.questionRatings = cloneShallow(next.questionRatings);
      next.questionRatings[drill.questionId] = prev;
    }

    next.updatedAt = stamp;
    return { doc: next, drill: drill };
  }

  function updateDrillNote(doc, drillId, note, nowStamp) {
    var next = normalizeDocument(doc, nowStamp);
    var stamp = resolveStamp(nowStamp);
    var found = false;
    next.drills = next.drills.map(function (d) {
      if (d.id !== drillId) return d;
      found = true;
      var copy = cloneShallow(d);
      copy.note = typeof note === "string" ? note.trim().slice(0, 500) : "";
      copy.updatedAt = stamp;
      return copy;
    });
    if (found) next.updatedAt = stamp;
    return next;
  }

  function deleteDrill(doc, drillId, nowStamp) {
    var next = normalizeDocument(doc, nowStamp);
    var stamp = resolveStamp(nowStamp);
    var found = false;
    next.drills = next.drills.map(function (d) {
      if (d.id !== drillId) return d;
      found = true;
      var copy = cloneShallow(d);
      copy.deleted = true;
      copy.updatedAt = stamp;
      return copy;
    });
    if (found) next.updatedAt = stamp;
    return next;
  }

  function createStory(doc, input, nowStamp, rng) {
    var next = normalizeDocument(doc, nowStamp);
    var stamp = resolveStamp(nowStamp);
    var existingIds = next.stories.map(function (s) {
      return s.id;
    });
    var title = cleanText(input && input.title).slice(0, 200);
    if (!title) throw new Error("Story title is required");

    var story = {
      id: generateId("str", existingIds, rng),
      title: title,
      hook: typeof (input && input.hook) === "string" ? input.hook.trim().slice(0, 500) : "",
      situation:
        typeof (input && input.situation) === "string" ? input.situation.trim().slice(0, 2000) : "",
      task: typeof (input && input.task) === "string" ? input.task.trim().slice(0, 2000) : "",
      action: typeof (input && input.action) === "string" ? input.action.trim().slice(0, 3000) : "",
      result: typeof (input && input.result) === "string" ? input.result.trim().slice(0, 2000) : "",
      tags: sanitizeTags(input && input.tags),
      updatedAt: stamp,
    };

    next.stories = [story].concat(next.stories);
    next.updatedAt = stamp;
    return { doc: next, story: story };
  }

  function updateStory(doc, storyId, patch, nowStamp) {
    var next = normalizeDocument(doc, nowStamp);
    var stamp = resolveStamp(nowStamp);
    var found = false;
    next.stories = next.stories.map(function (s) {
      if (s.id !== storyId) return s;
      found = true;
      var copy = cloneShallow(s);
      if (isRecord(patch)) {
        if (own(patch, "title")) {
          var t = cleanText(patch.title).slice(0, 200);
          if (t) copy.title = t;
        }
        if (own(patch, "hook")) copy.hook = String(patch.hook || "").trim().slice(0, 500);
        if (own(patch, "situation")) copy.situation = String(patch.situation || "").trim().slice(0, 2000);
        if (own(patch, "task")) copy.task = String(patch.task || "").trim().slice(0, 2000);
        if (own(patch, "action")) copy.action = String(patch.action || "").trim().slice(0, 3000);
        if (own(patch, "result")) copy.result = String(patch.result || "").trim().slice(0, 2000);
        if (own(patch, "tags")) copy.tags = sanitizeTags(patch.tags);
      }
      delete copy.deleted;
      copy.updatedAt = stamp;
      return copy;
    });
    if (found) next.updatedAt = stamp;
    return next;
  }

  function deleteStory(doc, storyId, nowStamp) {
    var next = normalizeDocument(doc, nowStamp);
    var stamp = resolveStamp(nowStamp);
    var found = false;
    next.stories = next.stories.map(function (s) {
      if (s.id !== storyId) return s;
      found = true;
      var copy = cloneShallow(s);
      copy.deleted = true;
      copy.updatedAt = stamp;
      return copy;
    });
    if (found) next.updatedAt = stamp;
    return next;
  }

  var api = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    APP_ID: APP_ID,
    CACHE_KEY: CACHE_KEY,
    RATING_META: RATING_META,
    lisbonParts: lisbonParts,
    lisbonDay: lisbonDay,
    lisbonNow: lisbonNow,
    validTimestamp: validTimestamp,
    lisbonWeekBounds: lisbonWeekBounds,
    formatShortTime: formatShortTime,
    generateId: generateId,
    formatTimer: formatTimer,
    timerProgress: timerProgress,
    timerUrgency: timerUrgency,
    buildSpeakingUrl: buildSpeakingUrl,
    buildStorySpeakingPrompt: buildStorySpeakingPrompt,
    sanitizeTags: sanitizeTags,
    emptyDocument: emptyDocument,
    normalizeDocument: normalizeDocument,
    ensureDefaultStories: ensureDefaultStories,
    mergeDocuments: mergeDocuments,
    syncSave: syncSave,
    getQuestionRating: getQuestionRating,
    questionReadinessScore: questionReadinessScore,
    computeTopicStats: computeTopicStats,
    findWeakestTopic: findWeakestTopic,
    selectNextQuestion: selectNextQuestion,
    hasFillInPlaceholder: hasFillInPlaceholder,
    isStoryReady: isStoryReady,
    activeDrills: activeDrills,
    activeStories: activeStories,
    drillsThisWeekCount: drillsThisWeekCount,
    computeReadinessKpis: computeReadinessKpis,
    recordDrill: recordDrill,
    updateDrillNote: updateDrillNote,
    deleteDrill: deleteDrill,
    createStory: createStory,
    updateStory: updateStory,
    deleteStory: deleteStory,
  };

  root.InterviewCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
