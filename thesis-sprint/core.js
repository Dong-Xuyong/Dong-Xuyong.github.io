/**
 * Thesis Sprint — core pure logic & data contract.
 * Syncs with Dong-Xuyong/progress-sync (`thesis-sprint.json`, schemaVersion: 1).
 * Zero DOM dependencies; runnable in both browser and Node (`node --test`).
 */
(function (root) {
  "use strict";

  var SCHEMA_VERSION = 1;
  var APP_ID = "thesis-sprint";
  var CACHE_KEY = "thesis-sprint-v1-cache";
  var DIRTY_KEY = "thesis-sprint-v1-dirty";
  var ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

  var STATUSES = ["not_started", "drafting", "review", "done"];
  var STATUS_META = {
    not_started: { id: "not_started", label: "Not started", weight: 0 },
    drafting: { id: "drafting", label: "Drafting", weight: 0.4 },
    review: { id: "review", label: "Review", weight: 0.75 },
    done: { id: "done", label: "Done", weight: 1 },
  };

  var ADVISOR_KINDS = ["feedback", "question", "deadline"];
  var ADVISOR_KIND_META = {
    feedback: { id: "feedback", label: "Feedback" },
    question: { id: "question", label: "Question" },
    deadline: { id: "deadline", label: "Deadline" },
  };

  var TIMER_PRESETS = [15, 25, 45];
  var DEFAULT_NEXT_BLOCK =
    "Open the Methodology draft and write the first paragraph of the evaluation setup.";

  var DEFAULT_CHAPTERS = [
    {
      id: "ch_intro",
      title: "1. Introduction",
      wordTarget: 2000,
      tasks: [
        { id: "tsk_intro1", text: "State the research question in one sentence" },
        { id: "tsk_intro2", text: "List 3 concrete contributions" },
        { id: "tsk_intro3", text: "Draft the thesis outline paragraph" },
      ],
    },
    {
      id: "ch_lit",
      title: "2. Literature Review",
      wordTarget: 4000,
      tasks: [
        { id: "tsk_lit1", text: "Cluster papers into 4 themes" },
        { id: "tsk_lit2", text: "Write the gap paragraph" },
        { id: "tsk_lit3", text: "Add a comparison table of related systems" },
      ],
    },
    {
      id: "ch_method",
      title: "3. Methodology",
      wordTarget: 3000,
      tasks: [
        { id: "tsk_met1", text: "Describe the dataset and splits" },
        { id: "tsk_met2", text: "Write the evaluation protocol" },
        { id: "tsk_met3", text: "Note threats to validity" },
      ],
    },
    {
      id: "ch_impl",
      title: "4. Implementation & Experiments",
      wordTarget: 4000,
      tasks: [
        { id: "tsk_imp1", text: "Document the pipeline architecture" },
        { id: "tsk_imp2", text: "Record experiment hyperparameters" },
        { id: "tsk_imp3", text: "Capture one reproducibility checklist" },
      ],
    },
    {
      id: "ch_results",
      title: "5. Results & Discussion",
      wordTarget: 3500,
      tasks: [
        { id: "tsk_res1", text: "Export the main results table" },
        { id: "tsk_res2", text: "Write one finding per experiment" },
        { id: "tsk_res3", text: "Discuss limitations honestly" },
      ],
    },
    {
      id: "ch_concl",
      title: "6. Conclusion",
      wordTarget: 1500,
      tasks: [
        { id: "tsk_con1", text: "Restate the answer to the research question" },
        { id: "tsk_con2", text: "List future work in 3 bullets" },
      ],
    },
    {
      id: "ch_format",
      title: "Formatting & Defense",
      wordTarget: 0,
      tasks: [
        { id: "tsk_fmt1", text: "Apply the MEGSI thesis template" },
        { id: "tsk_fmt2", text: "Check figures, captions, and references" },
        { id: "tsk_fmt3", text: "Prepare a 12-minute defense outline" },
      ],
    },
  ];

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function copyRecord(value) {
    var out = {};
    if (!isRecord(value)) return out;
    Object.keys(value).forEach(function (key) {
      out[key] = value[key];
    });
    return out;
  }

  function cleanText(value, maxLen) {
    var text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
    if (maxLen && text.length > maxLen) return text.slice(0, maxLen).trim();
    return text;
  }

  function pad2(n) {
    var v = Number(n);
    return (v < 10 ? "0" : "") + v;
  }

  function lisbonParts(date) {
    var fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "shortOffset",
    });
    var out = {};
    fmt.formatToParts(date || new Date()).forEach(function (part) {
      out[part.type] = part.value;
    });
    if (out.hour === "24") out.hour = "00";
    return out;
  }

  function lisbonDay(date) {
    var parts = lisbonParts(date || new Date());
    return parts.year + "-" + parts.month + "-" + parts.day;
  }

  function lisbonNow(date) {
    var parts = lisbonParts(date || new Date());
    var match = /^GMT(?:(\+|-)(\d{1,2})(?::(\d{2}))?)?$/.exec(parts.timeZoneName || "GMT");
    var sign = match && match[1] ? match[1] : "+";
    var hour = match && match[2] ? +match[2] : 0;
    var minute = match && match[3] ? +match[3] : 0;
    return (
      parts.year +
      "-" +
      parts.month +
      "-" +
      parts.day +
      "T" +
      parts.hour +
      ":" +
      parts.minute +
      ":" +
      parts.second +
      sign +
      pad2(hour) +
      ":" +
      pad2(minute)
    );
  }

  function parseDay(value) {
    var match;
    var year;
    var month;
    var day;
    var d;
    if (typeof value !== "string") return null;
    match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (!match) return null;
    year = +match[1];
    month = +match[2];
    day = +match[3];
    d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
      return null;
    }
    return d;
  }

  function isValidDay(value) {
    return parseDay(value) !== null;
  }

  function dayIso(date) {
    return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" + pad2(date.getUTCDate());
  }

  function addDays(dayStr, delta) {
    var d = parseDay(dayStr);
    if (!d) return null;
    d.setUTCDate(d.getUTCDate() + Math.trunc(Number(delta) || 0));
    return dayIso(d);
  }

  function daysBetween(fromDay, toDay) {
    var a = parseDay(fromDay);
    var b = parseDay(toDay);
    if (!a || !b) return null;
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function validTimestamp(value) {
    return (
      typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      !isNaN(Date.parse(value))
    );
  }

  function timestampMs(value) {
    if (typeof value !== "string" || !value) return 0;
    var parsed = Date.parse(value);
    return isNaN(parsed) ? 0 : parsed;
  }

  function lisbonWeekBounds(now) {
    var today = typeof now === "string" && isValidDay(now) ? now : lisbonDay(now || new Date());
    var parts = today.split("-");
    var d = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
    var dow = d.getUTCDay();
    var offsetToMon = dow === 0 ? -6 : 1 - dow;
    var mon = new Date(d.getTime());
    mon.setUTCDate(mon.getUTCDate() + offsetToMon);
    var sun = new Date(mon.getTime());
    sun.setUTCDate(sun.getUTCDate() + 6);
    return {
      today: today,
      monday: dayIso(mon),
      sunday: dayIso(sun),
    };
  }

  function formatTimer(seconds) {
    var n = Number(seconds);
    if (!isFinite(n) || n < 0) n = 0;
    var total = Math.floor(n);
    var mins = Math.floor(total / 60);
    var secs = total % 60;
    return pad2(mins) + ":" + pad2(secs);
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
    if (rem <= 60) return "urgent";
    if (rem <= 180 || (isFinite(totalSec) && totalSec > 0 && rem / totalSec <= 0.2)) return "warn";
    return "normal";
  }

  function elapsedMinutes(elapsedSec) {
    var n = Number(elapsedSec);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.max(1, Math.round(n / 60));
  }

  function generateId(prefix, existingMap) {
    var used = existingMap || {};
    var attempt;
    var out;
    var i;
    for (attempt = 0; attempt < 100; attempt++) {
      out = prefix + "_";
      for (i = 0; i < 6; i++) {
        out += ID_ALPHABET.charAt(Math.floor(Math.random() * ID_ALPHABET.length));
      }
      if (!used[out]) return out;
    }
    return prefix + "_" + Date.now().toString(36).slice(-6);
  }

  function existingIdsOf(list) {
    var map = Object.create(null);
    (list || []).forEach(function (item) {
      if (item && item.id) map[item.id] = true;
    });
    return map;
  }

  function normalizeStatus(value) {
    var key = typeof value === "string" ? value.trim().toLowerCase().replace(/\s+/g, "_") : "";
    if (key === "notstarted") key = "not_started";
    return STATUSES.indexOf(key) !== -1 ? key : "not_started";
  }

  function normalizeKind(value) {
    var key = typeof value === "string" ? value.trim().toLowerCase() : "";
    return ADVISOR_KINDS.indexOf(key) !== -1 ? key : "feedback";
  }

  function clampInt(value, min, max, fallback) {
    var num = Math.round(Number(value));
    if (!isFinite(num)) return fallback;
    if (num < min) return min;
    if (max != null && num > max) return max;
    return num;
  }

  function normalizeTask(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    var out = copyRecord(raw);
    out.id = id;
    out.text = cleanText(raw.text, 180) || "Untitled task";
    out.done = !!raw.done;
    out.updatedAt = stamp;
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function defaultChapterById(id) {
    var i;
    for (i = 0; i < DEFAULT_CHAPTERS.length; i++) {
      if (DEFAULT_CHAPTERS[i].id === id) return DEFAULT_CHAPTERS[i];
    }
    return null;
  }

  function seedTasks(defaults, stamp) {
    return (defaults || []).map(function (task) {
      return {
        id: task.id,
        text: task.text,
        done: false,
        updatedAt: stamp,
      };
    });
  }

  function normalizeChapter(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    var defaults = defaultChapterById(id);
    var seen = Object.create(null);
    var tasks = [];
    var out = copyRecord(raw);

    if (Array.isArray(raw.tasks)) {
      raw.tasks.forEach(function (item) {
        var norm = normalizeTask(item, stamp);
        if (!norm || seen[norm.id]) return;
        seen[norm.id] = true;
        tasks.push(norm);
      });
    }

    out.id = id;
    out.title = cleanText(raw.title, 80) || (defaults ? defaults.title : "Chapter");
    out.status = normalizeStatus(raw.status);
    out.wordCount = clampInt(raw.wordCount, 0, 200000, 0);
    out.wordTarget = clampInt(
      raw.wordTarget,
      0,
      200000,
      defaults ? defaults.wordTarget : 0
    );
    out.tasks = tasks;
    out.updatedAt = stamp;
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function makeDefaultChapter(def, stamp) {
    return {
      id: def.id,
      title: def.title,
      status: "not_started",
      wordCount: 0,
      wordTarget: def.wordTarget,
      tasks: seedTasks(def.tasks, stamp),
      updatedAt: stamp,
    };
  }

  function ensureDefaultChapters(chapters, stamp) {
    var byId = Object.create(null);
    var extras = [];
    (chapters || []).forEach(function (ch) {
      if (!ch || !ch.id) return;
      byId[ch.id] = ch;
    });
    var ordered = DEFAULT_CHAPTERS.map(function (def) {
      if (byId[def.id]) {
        var existing = copyRecord(byId[def.id]);
        if (!existing.title) existing.title = def.title;
        if (!Array.isArray(existing.tasks) || !existing.tasks.length) {
          existing.tasks = seedTasks(def.tasks, stamp);
        }
        return existing;
      }
      return makeDefaultChapter(def, stamp);
    });
    (chapters || []).forEach(function (ch) {
      if (ch && ch.id && !defaultChapterById(ch.id)) extras.push(ch);
    });
    return ordered.concat(extras);
  }

  function normalizeSprint(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    var endedAt = validTimestamp(raw.endedAt) ? raw.endedAt : stamp;
    var startedAt = validTimestamp(raw.startedAt) ? raw.startedAt : endedAt;
    var durationMin = clampInt(raw.durationMin, 1, 180, 25);
    var elapsedMin = clampInt(raw.elapsedMin, 1, 180, durationMin);
    var out = copyRecord(raw);
    out.id = id;
    out.startedAt = startedAt;
    out.endedAt = endedAt;
    out.durationMin = durationMin;
    out.elapsedMin = elapsedMin;
    out.words = clampInt(raw.words, 0, 20000, 0);
    out.win = cleanText(raw.win, 180);
    out.chapterId = typeof raw.chapterId === "string" ? raw.chapterId.trim() : "";
    out.updatedAt = stamp;
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function normalizeAdvisorItem(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    var out = copyRecord(raw);
    out.id = id;
    out.kind = normalizeKind(raw.kind);
    out.text = cleanText(raw.text, 280) || "Untitled item";
    out.due = isValidDay(raw.due) ? raw.due.trim() : null;
    out.done = !!raw.done;
    out.updatedAt = stamp;
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function normalizeNextBlock(raw, fallbackStamp) {
    var source = isRecord(raw) ? raw : {};
    var stamp = validTimestamp(source.updatedAt)
      ? source.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    var out = copyRecord(source);
    out.action = cleanText(source.action, 220) || DEFAULT_NEXT_BLOCK;
    out.updatedAt = stamp;
    return out;
  }

  function normalizeDocument(raw, stamp) {
    var source = isRecord(raw) ? raw : {};
    var out = copyRecord(source);
    var docStamp = validTimestamp(source.updatedAt)
      ? source.updatedAt
      : validTimestamp(stamp)
        ? stamp
        : lisbonNow();
    var seenChapters = Object.create(null);
    var seenSprints = Object.create(null);
    var seenAdvisor = Object.create(null);
    var chapters = [];
    var sprints = [];
    var advisorItems = [];

    if (Array.isArray(source.chapters)) {
      source.chapters.forEach(function (item) {
        var norm = normalizeChapter(item, docStamp);
        if (!norm || seenChapters[norm.id]) return;
        seenChapters[norm.id] = true;
        chapters.push(norm);
      });
    }

    if (Array.isArray(source.sprints)) {
      source.sprints.forEach(function (item) {
        var norm = normalizeSprint(item, docStamp);
        if (!norm || seenSprints[norm.id]) return;
        seenSprints[norm.id] = true;
        sprints.push(norm);
      });
    }

    if (Array.isArray(source.advisorItems)) {
      source.advisorItems.forEach(function (item) {
        var norm = normalizeAdvisorItem(item, docStamp);
        if (!norm || seenAdvisor[norm.id]) return;
        seenAdvisor[norm.id] = true;
        advisorItems.push(norm);
      });
    }

    out.schemaVersion = SCHEMA_VERSION;
    out.updatedAt = docStamp;
    out.nextBlock = normalizeNextBlock(source.nextBlock, docStamp);
    out.chapters = ensureDefaultChapters(chapters, docStamp);
    out.sprints = sprints;
    out.advisorItems = advisorItems;
    return out;
  }

  function emptyDocument(stamp) {
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    return normalizeDocument(
      {
        schemaVersion: SCHEMA_VERSION,
        updatedAt: now,
        nextBlock: { action: DEFAULT_NEXT_BLOCK, updatedAt: now },
        chapters: DEFAULT_CHAPTERS.map(function (def) {
          return makeDefaultChapter(def, now);
        }),
        sprints: [],
        advisorItems: [],
      },
      now
    );
  }

  function mergeRecordPair(localRec, remoteRec, normalizeFn, fallbackStamp) {
    var localMs = timestampMs(localRec.updatedAt);
    var remoteMs = timestampMs(remoteRec.updatedAt);
    var winner = localMs >= remoteMs ? localRec : remoteRec;
    var loser = localMs >= remoteMs ? remoteRec : localRec;
    var combined = copyRecord(loser);
    Object.keys(winner).forEach(function (key) {
      combined[key] = winner[key];
    });
    if (winner.deleted !== true) delete combined.deleted;
    return normalizeFn(combined, fallbackStamp);
  }

  function mergeRecordLists(localList, remoteList, normalizeFn, fallbackStamp) {
    var byId = Object.create(null);
    var order = [];

    (remoteList || []).forEach(function (item) {
      var norm = normalizeFn(item, fallbackStamp);
      if (!norm) return;
      if (!byId[norm.id]) order.push(norm.id);
      byId[norm.id] = byId[norm.id]
        ? mergeRecordPair(norm, byId[norm.id], normalizeFn, fallbackStamp)
        : norm;
    });

    (localList || []).forEach(function (item) {
      var norm = normalizeFn(item, fallbackStamp);
      if (!norm) return;
      if (!byId[norm.id]) {
        order.push(norm.id);
        byId[norm.id] = norm;
      } else {
        byId[norm.id] = mergeRecordPair(norm, byId[norm.id], normalizeFn, fallbackStamp);
      }
    });

    return order.map(function (id) {
      return byId[id];
    });
  }

  function mergeChapterPair(localCh, remoteCh, fallbackStamp) {
    var merged = mergeRecordPair(localCh, remoteCh, normalizeChapter, fallbackStamp);
    if (!merged) return null;
    merged.tasks = mergeRecordLists(localCh.tasks, remoteCh.tasks, normalizeTask, fallbackStamp);
    return merged;
  }

  function mergeChapters(localList, remoteList, fallbackStamp) {
    var byId = Object.create(null);
    (remoteList || []).forEach(function (item) {
      var norm = normalizeChapter(item, fallbackStamp);
      if (!norm) return;
      byId[norm.id] = byId[norm.id] ? mergeChapterPair(norm, byId[norm.id], fallbackStamp) : norm;
    });
    (localList || []).forEach(function (item) {
      var norm = normalizeChapter(item, fallbackStamp);
      if (!norm) return;
      byId[norm.id] = byId[norm.id] ? mergeChapterPair(norm, byId[norm.id], fallbackStamp) : norm;
    });
    return ensureDefaultChapters(
      Object.keys(byId).map(function (id) {
        return byId[id];
      }),
      fallbackStamp
    );
  }

  function mergeNextBlock(localBlock, remoteBlock, fallbackStamp) {
    var local = normalizeNextBlock(localBlock, fallbackStamp);
    var remote = normalizeNextBlock(remoteBlock, fallbackStamp);
    return timestampMs(local.updatedAt) >= timestampMs(remote.updatedAt) ? local : remote;
  }

  function mergeDocuments(localRaw, remoteRaw, stamp) {
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    if (!isRecord(remoteRaw)) {
      var single = normalizeDocument(localRaw, now);
      single.updatedAt = now;
      return single;
    }
    var local = isRecord(localRaw) ? localRaw : {};
    var remote = remoteRaw;
    var merged = copyRecord(remote);
    Object.keys(local).forEach(function (key) {
      if (
        key === "chapters" ||
        key === "sprints" ||
        key === "advisorItems" ||
        key === "nextBlock" ||
        key === "schemaVersion" ||
        key === "updatedAt"
      ) {
        return;
      }
      merged[key] = local[key];
    });

    var bestStamp = now;
    if (timestampMs(remote.updatedAt) > timestampMs(bestStamp)) bestStamp = remote.updatedAt;
    if (timestampMs(local.updatedAt) > timestampMs(bestStamp)) bestStamp = local.updatedAt;

    merged.schemaVersion = SCHEMA_VERSION;
    merged.updatedAt = bestStamp;
    merged.nextBlock = mergeNextBlock(local.nextBlock, remote.nextBlock, now);
    merged.chapters = mergeChapters(local.chapters, remote.chapters, now);
    merged.sprints = mergeRecordLists(local.sprints, remote.sprints, normalizeSprint, now);
    merged.advisorItems = mergeRecordLists(
      local.advisorItems,
      remote.advisorItems,
      normalizeAdvisorItem,
      now
    );
    return normalizeDocument(merged, bestStamp);
  }

  function syncSave(ghSync, cfg, localDoc, stamp) {
    if (!ghSync || typeof ghSync.updateJson !== "function") {
      return Promise.reject(new Error("GhSync.updateJson unavailable"));
    }
    var saveStamp = validTimestamp(stamp) ? stamp : lisbonNow();
    return ghSync.updateJson(cfg, APP_ID, function (latest) {
      var merged = mergeDocuments(localDoc, latest, saveStamp);
      merged.updatedAt = saveStamp;
      return merged;
    });
  }

  function cloneDoc(doc) {
    var base = normalizeDocument(doc);
    var out = copyRecord(base);
    out.nextBlock = copyRecord(base.nextBlock);
    out.chapters = (base.chapters || []).map(function (ch) {
      var copy = copyRecord(ch);
      copy.tasks = (ch.tasks || []).map(copyRecord);
      return copy;
    });
    out.sprints = (base.sprints || []).map(copyRecord);
    out.advisorItems = (base.advisorItems || []).map(copyRecord);
    return out;
  }

  function findChapter(doc, chapterId) {
    var list = (doc && doc.chapters) || [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === chapterId && list[i].deleted !== true) return list[i];
    }
    return null;
  }

  function setNextBlock(doc, action, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var text = cleanText(action, 220);
    if (!text) throw new Error("Next block is required");
    next.nextBlock = { action: text, updatedAt: now };
    next.updatedAt = now;
    return next;
  }

  function suggestNextBlock(doc) {
    var chapters = ((doc && doc.chapters) || []).filter(function (ch) {
      return ch && ch.deleted !== true && ch.status !== "done";
    });
    var i;
    var j;
    for (i = 0; i < chapters.length; i++) {
      var tasks = (chapters[i].tasks || []).filter(function (t) {
        return t && t.deleted !== true && !t.done;
      });
      if (tasks.length) {
        return chapters[i].title + ": " + tasks[0].text;
      }
    }
    for (j = 0; j < chapters.length; j++) {
      return "Write 150 words on " + chapters[j].title;
    }
    return "Review the formatted thesis PDF once, then stop.";
  }

  function updateChapter(doc, chapterId, patch, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var found = null;
    next.chapters = next.chapters.map(function (ch) {
      if (ch.id !== chapterId) return ch;
      var updated = copyRecord(ch);
      updated.tasks = (ch.tasks || []).map(copyRecord);
      if (own(patch, "status")) updated.status = normalizeStatus(patch.status);
      if (own(patch, "wordCount")) updated.wordCount = clampInt(patch.wordCount, 0, 200000, updated.wordCount);
      if (own(patch, "wordTarget")) updated.wordTarget = clampInt(patch.wordTarget, 0, 200000, updated.wordTarget);
      if (own(patch, "title")) {
        var title = cleanText(patch.title, 80);
        if (title) updated.title = title;
      }
      updated.updatedAt = now;
      found = updated;
      return updated;
    });
    if (!found) return { doc: normalizeDocument(doc, now), chapter: null };
    next.updatedAt = now;
    return { doc: next, chapter: found };
  }

  function toggleTask(doc, chapterId, taskId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var found = null;
    next.chapters = next.chapters.map(function (ch) {
      if (ch.id !== chapterId) return ch;
      var updated = copyRecord(ch);
      updated.tasks = (ch.tasks || []).map(function (task) {
        if (task.id !== taskId) return task;
        var copy = copyRecord(task);
        copy.done = !copy.done;
        copy.updatedAt = now;
        found = copy;
        return copy;
      });
      if (found) updated.updatedAt = now;
      return updated;
    });
    if (!found) return { doc: normalizeDocument(doc, now), task: null };
    next.updatedAt = now;
    return { doc: next, task: found };
  }

  function addTask(doc, chapterId, text, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var label = cleanText(text, 180);
    if (!label) throw new Error("Task text is required");
    var chapter = findChapter(next, chapterId);
    if (!chapter) throw new Error("Chapter not found");
    var ids = existingIdsOf(chapter.tasks);
    var task = {
      id: opts.taskId || generateId("tsk", ids),
      text: label,
      done: false,
      updatedAt: now,
    };
    next.chapters = next.chapters.map(function (ch) {
      if (ch.id !== chapterId) return ch;
      var updated = copyRecord(ch);
      updated.tasks = (ch.tasks || []).map(copyRecord).concat([task]);
      updated.updatedAt = now;
      return updated;
    });
    next.updatedAt = now;
    return { doc: next, task: task };
  }

  function logSprint(doc, input, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var durationMin = clampInt(input && input.durationMin, 1, 180, 25);
    var elapsedMin = clampInt(input && input.elapsedMin, 1, 180, durationMin);
    var words = clampInt(input && input.words, 0, 20000, 0);
    var win = cleanText(input && input.win, 180);
    var chapterId = input && typeof input.chapterId === "string" ? input.chapterId.trim() : "";
    if (chapterId && !findChapter(next, chapterId)) chapterId = "";
    var sprint = {
      id: opts.sprintId || generateId("spr", existingIdsOf(next.sprints)),
      startedAt: validTimestamp(input && input.startedAt) ? input.startedAt : now,
      endedAt: validTimestamp(input && input.endedAt) ? input.endedAt : now,
      durationMin: durationMin,
      elapsedMin: elapsedMin,
      words: words,
      win: win,
      chapterId: chapterId,
      updatedAt: now,
    };
    next.sprints = [sprint].concat(next.sprints);
    if (chapterId && words > 0) {
      next.chapters = next.chapters.map(function (ch) {
        if (ch.id !== chapterId) return ch;
        var updated = copyRecord(ch);
        updated.tasks = (ch.tasks || []).map(copyRecord);
        updated.wordCount = clampInt(ch.wordCount + words, 0, 200000, ch.wordCount);
        if (updated.status === "not_started") updated.status = "drafting";
        updated.updatedAt = now;
        return updated;
      });
    }
    next.updatedAt = now;
    return { doc: next, sprint: sprint };
  }

  function addAdvisorItem(doc, input, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var text = cleanText(input && input.text, 280);
    if (!text) throw new Error("Item text is required");
    var item = {
      id: opts.itemId || generateId("adv", existingIdsOf(next.advisorItems)),
      kind: normalizeKind(input && input.kind),
      text: text,
      due: isValidDay(input && input.due) ? input.due.trim() : null,
      done: false,
      updatedAt: now,
    };
    next.advisorItems = [item].concat(next.advisorItems);
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function toggleAdvisorItem(doc, itemId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var found = null;
    next.advisorItems = next.advisorItems.map(function (item) {
      if (item.id !== itemId) return item;
      var copy = copyRecord(item);
      copy.done = !copy.done;
      copy.updatedAt = now;
      found = copy;
      return copy;
    });
    if (!found) return { doc: normalizeDocument(doc, now), item: null };
    next.updatedAt = now;
    return { doc: next, item: found };
  }

  function softDeleteAdvisorItem(doc, itemId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var touched = false;
    next.advisorItems = next.advisorItems.map(function (item) {
      if (item.id !== itemId) return item;
      var copy = copyRecord(item);
      copy.deleted = true;
      copy.updatedAt = now;
      touched = true;
      return copy;
    });
    if (!touched) return normalizeDocument(doc, now);
    next.updatedAt = now;
    return next;
  }

  function activeTasks(chapter) {
    return ((chapter && chapter.tasks) || []).filter(function (task) {
      return task && task.deleted !== true;
    });
  }

  function chapterProgress(chapter) {
    if (!chapter || chapter.deleted === true) return 0;
    if (chapter.status === "done") return 1;
    var statusWeight = STATUS_META[normalizeStatus(chapter.status)].weight;
    var wordRatio =
      chapter.wordTarget > 0
        ? Math.min(1, (Number(chapter.wordCount) || 0) / chapter.wordTarget)
        : statusWeight;
    var tasks = activeTasks(chapter);
    var doneCount = tasks.filter(function (t) {
      return t.done;
    }).length;
    var taskRatio = tasks.length ? doneCount / tasks.length : statusWeight;
    return 0.45 * statusWeight + 0.35 * wordRatio + 0.2 * taskRatio;
  }

  function overallCompletion(doc) {
    var chapters = ((doc && doc.chapters) || []).filter(function (ch) {
      return ch && ch.deleted !== true;
    });
    if (!chapters.length) return 0;
    var sum = 0;
    chapters.forEach(function (ch) {
      sum += chapterProgress(ch);
    });
    return Math.round((sum / chapters.length) * 100);
  }

  function activeSprints(doc) {
    return ((doc && doc.sprints) || [])
      .filter(function (s) {
        return s && s.deleted !== true;
      })
      .slice()
      .sort(function (a, b) {
        return timestampMs(b.endedAt || b.updatedAt) - timestampMs(a.endedAt || a.updatedAt);
      });
  }

  function sprintDay(sprint) {
    if (!sprint) return null;
    if (validTimestamp(sprint.endedAt)) return lisbonDay(new Date(sprint.endedAt));
    if (validTimestamp(sprint.updatedAt)) return lisbonDay(new Date(sprint.updatedAt));
    return null;
  }

  function currentStreak(doc, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var days = Object.create(null);
    activeSprints(doc).forEach(function (sprint) {
      var day = sprintDay(sprint);
      if (day) days[day] = true;
    });
    var cursor = days[today] ? today : addDays(today, -1);
    var streak = 0;
    while (cursor && days[cursor]) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }

  function computeMomentum(doc, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var bounds = lisbonWeekBounds(today);
    var sprints = activeSprints(doc);
    var weeklyMinutes = 0;
    var weeklyWords = 0;
    var weeklySessions = 0;
    sprints.forEach(function (sprint) {
      var day = sprintDay(sprint);
      if (!day || day < bounds.monday || day > bounds.sunday) return;
      weeklyMinutes += sprint.elapsedMin || 0;
      weeklyWords += sprint.words || 0;
      weeklySessions += 1;
    });
    return {
      today: today,
      monday: bounds.monday,
      sunday: bounds.sunday,
      weeklyMinutes: weeklyMinutes,
      weeklyWords: weeklyWords,
      weeklySessions: weeklySessions,
      totalSessions: sprints.length,
      streak: currentStreak(doc, today),
      completion: overallCompletion(doc),
    };
  }

  function openAdvisorItems(doc) {
    return ((doc && doc.advisorItems) || [])
      .filter(function (item) {
        return item && item.deleted !== true;
      })
      .slice()
      .sort(function (a, b) {
        if (!!a.done !== !!b.done) return a.done ? 1 : -1;
        if (a.kind === "deadline" && b.kind !== "deadline") return -1;
        if (b.kind === "deadline" && a.kind !== "deadline") return 1;
        if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
        if (a.due && !b.due) return -1;
        if (!a.due && b.due) return 1;
        return timestampMs(b.updatedAt) - timestampMs(a.updatedAt);
      });
  }

  function formatShortDate(dayStr, todayDay) {
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var d = parseDay(dayStr);
    var today = parseDay(todayDay || lisbonDay());
    if (!d) return "";
    if (today) {
      var diff = Math.round((d.getTime() - today.getTime()) / 86400000);
      if (diff === 0) return "Today";
      if (diff === 1) return "Tomorrow";
      if (diff === -1) return "Yesterday";
    }
    return d.getUTCDate() + " " + months[d.getUTCMonth()];
  }

  function createDemoDocument(todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var stamp = today + "T09:00:00+00:00";
    var yday = addDays(today, -1);
    var d2 = addDays(today, -2);
    var d3 = addDays(today, -3);
    var d5 = addDays(today, -5);

    function chapter(id, status, words, doneIds) {
      var def = defaultChapterById(id);
      var done = Object.create(null);
      (doneIds || []).forEach(function (taskId) {
        done[taskId] = true;
      });
      return {
        id: def.id,
        title: def.title,
        status: status,
        wordCount: words,
        wordTarget: def.wordTarget,
        tasks: def.tasks.map(function (task) {
          return {
            id: task.id,
            text: task.text,
            done: !!done[task.id],
            updatedAt: stamp,
          };
        }),
        updatedAt: stamp,
      };
    }

    var raw = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: stamp,
      nextBlock: {
        action: "Write the evaluation-protocol paragraph in Methodology — 25 focused minutes.",
        updatedAt: stamp,
      },
      chapters: [
        chapter("ch_intro", "done", 2140, ["tsk_intro1", "tsk_intro2", "tsk_intro3"]),
        chapter("ch_lit", "review", 3680, ["tsk_lit1", "tsk_lit2"]),
        chapter("ch_method", "drafting", 1420, ["tsk_met1"]),
        chapter("ch_impl", "drafting", 860, []),
        chapter("ch_results", "not_started", 0, []),
        chapter("ch_concl", "not_started", 0, []),
        chapter("ch_format", "not_started", 0, []),
      ],
      sprints: [
        {
          id: "spr_demo01",
          startedAt: today + "T08:10:00+00:00",
          endedAt: today + "T08:35:00+00:00",
          durationMin: 25,
          elapsedMin: 25,
          words: 186,
          win: "Drafted the dataset split paragraph.",
          chapterId: "ch_method",
          updatedAt: today + "T08:35:00+00:00",
        },
        {
          id: "spr_demo02",
          startedAt: yday + "T19:05:00+00:00",
          endedAt: yday + "T19:30:00+00:00",
          durationMin: 25,
          elapsedMin: 25,
          words: 240,
          win: "Tightened the literature gap paragraph.",
          chapterId: "ch_lit",
          updatedAt: yday + "T19:30:00+00:00",
        },
        {
          id: "spr_demo03",
          startedAt: d2 + "T10:00:00+00:00",
          endedAt: d2 + "T10:45:00+00:00",
          durationMin: 45,
          elapsedMin: 45,
          words: 410,
          win: "Finished the related-systems comparison table.",
          chapterId: "ch_lit",
          updatedAt: d2 + "T10:45:00+00:00",
        },
        {
          id: "spr_demo04",
          startedAt: d3 + "T16:20:00+00:00",
          endedAt: d3 + "T16:35:00+00:00",
          durationMin: 15,
          elapsedMin: 15,
          words: 90,
          win: "Listed three threats to validity.",
          chapterId: "ch_method",
          updatedAt: d3 + "T16:35:00+00:00",
        },
        {
          id: "spr_demo05",
          startedAt: d5 + "T09:00:00+00:00",
          endedAt: d5 + "T09:25:00+00:00",
          durationMin: 25,
          elapsedMin: 25,
          words: 160,
          win: "Outlined the implementation chapter headings.",
          chapterId: "ch_impl",
          updatedAt: d5 + "T09:25:00+00:00",
        },
      ],
      advisorItems: [
        {
          id: "adv_demo01",
          kind: "deadline",
          text: "Send the revised Methodology chapter before the next supervision.",
          due: addDays(today, 6),
          done: false,
          updatedAt: stamp,
        },
        {
          id: "adv_demo02",
          kind: "feedback",
          text: "Clarify why the baseline is strong enough for the MEGSI evaluation.",
          due: null,
          done: false,
          updatedAt: stamp,
        },
        {
          id: "adv_demo03",
          kind: "question",
          text: "Should the ablation study live in Results or in an appendix?",
          due: null,
          done: false,
          updatedAt: stamp,
        },
        {
          id: "adv_demo04",
          kind: "feedback",
          text: "Introduction contributions now read clearly — keep that voice.",
          due: null,
          done: true,
          updatedAt: stamp,
        },
      ],
    };

    return normalizeDocument(raw, stamp);
  }

  var api = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    APP_ID: APP_ID,
    CACHE_KEY: CACHE_KEY,
    DIRTY_KEY: DIRTY_KEY,
    STATUSES: STATUSES,
    STATUS_META: STATUS_META,
    ADVISOR_KINDS: ADVISOR_KINDS,
    ADVISOR_KIND_META: ADVISOR_KIND_META,
    TIMER_PRESETS: TIMER_PRESETS,
    DEFAULT_CHAPTERS: DEFAULT_CHAPTERS,
    DEFAULT_NEXT_BLOCK: DEFAULT_NEXT_BLOCK,
    lisbonDay: lisbonDay,
    lisbonNow: lisbonNow,
    parseDay: parseDay,
    isValidDay: isValidDay,
    addDays: addDays,
    daysBetween: daysBetween,
    lisbonWeekBounds: lisbonWeekBounds,
    formatTimer: formatTimer,
    timerProgress: timerProgress,
    timerUrgency: timerUrgency,
    elapsedMinutes: elapsedMinutes,
    generateId: generateId,
    normalizeStatus: normalizeStatus,
    normalizeChapter: normalizeChapter,
    normalizeSprint: normalizeSprint,
    normalizeAdvisorItem: normalizeAdvisorItem,
    normalizeDocument: normalizeDocument,
    emptyDocument: emptyDocument,
    mergeDocuments: mergeDocuments,
    syncSave: syncSave,
    setNextBlock: setNextBlock,
    suggestNextBlock: suggestNextBlock,
    updateChapter: updateChapter,
    toggleTask: toggleTask,
    addTask: addTask,
    logSprint: logSprint,
    addAdvisorItem: addAdvisorItem,
    toggleAdvisorItem: toggleAdvisorItem,
    softDeleteAdvisorItem: softDeleteAdvisorItem,
    chapterProgress: chapterProgress,
    overallCompletion: overallCompletion,
    activeSprints: activeSprints,
    currentStreak: currentStreak,
    computeMomentum: computeMomentum,
    openAdvisorItems: openAdvisorItems,
    formatShortDate: formatShortDate,
    createDemoDocument: createDemoDocument,
  };

  root.ThesisSprintCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
