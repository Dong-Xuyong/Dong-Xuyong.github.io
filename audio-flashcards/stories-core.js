/**
 * Pure helpers for the Speaking Stories tab: catalog join, category fallback,
 * keyword dedupe, combined filters, and autoplay order. DOM-free for Node tests.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StoriesCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var OTHER = { id: "other", title: "Other", color: "#9a948a" };
  var CARD_KEYWORD_SHOW = 3;
  var HIDDEN_KEYWORDS = { "always ingest": true };

  var TAG_SECTION = {
    agents: "agents",
    "ai-engineering": "agents",
    genai: "agents",
    evals: "agents",
    rag: "agents",
    "claude-code": "agents",
    "coding-agents": "agents",
    "vibe-coding": "agents",
    automation: "agents",
    benchmarks: "agents",
    "harness-engineering": "agents",
    skills: "agents",
    verification: "agents",
    openai: "agents",
    anthropic: "agents",
    communication: "relationships",
    "public-speaking": "relationships",
    speaking: "relationships",
    conversation: "relationships",
    "social-skills": "relationships",
    storytelling: "relationships",
    delivery: "relationships",
    voice: "relationships",
    dating: "relationships",
    relationships: "relationships",
    health: "performance",
    fitness: "performance",
    training: "performance",
    nutrition: "performance",
    sleep: "performance",
    longevity: "performance",
    medicine: "performance",
    strength: "performance",
    metabolism: "performance",
    entrepreneurship: "build",
    business: "build",
    investing: "build",
    money: "build",
    startups: "build",
    finance: "build",
    marketing: "build",
    economics: "build",
    security: "systems",
    geopolitics: "systems",
    cybersecurity: "systems",
    "ai-safety": "systems",
    privacy: "systems",
    china: "systems",
    psychology: "mind",
    "mental-health": "mind",
    habits: "mind",
    mindset: "mind",
    productivity: "mind",
    stress: "mind",
    education: "human",
    learning: "human",
    career: "human",
    hiring: "human",
    "knowledge-management": "architecture",
    "second-brain": "architecture",
    retrieval: "architecture",
    obsidian: "architecture",
  };

  function text(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function normalizeKeyword(value) {
    return text(value)
      .toLowerCase()
      .replace(/[_/]+/g, " ")
      .replace(/-/g, " ")
      .replace(/[^a-z0-9+& ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function keywordLabel(value) {
    var raw = text(value);
    if (!raw) return "";
    if (raw.indexOf("-") !== -1 && raw.indexOf(" ") === -1) return raw.replace(/-/g, " ");
    return raw;
  }

  function isHiddenKeyword(value) {
    return !!HIDDEN_KEYWORDS[normalizeKeyword(value)];
  }

  function addKeyword(map, value) {
    var key = normalizeKeyword(value);
    if (!key || HIDDEN_KEYWORDS[key]) return;
    var prev = map.get(key);
    var label = keywordLabel(value) || key;
    if (!prev) {
      map.set(key, { key: key, label: label });
      return;
    }
    if (prev.label.indexOf(" ") === -1 && label.indexOf(" ") !== -1) prev.label = label;
  }

  function videoKeywords(video) {
    var map = new Map();
    if (!video || typeof video !== "object") return [];
    (Array.isArray(video.tags) ? video.tags : []).forEach(function (item) {
      addKeyword(map, item);
    });
    (Array.isArray(video.keywords) ? video.keywords : []).forEach(function (item) {
      addKeyword(map, item);
    });
    (Array.isArray(video.concepts) ? video.concepts : []).forEach(function (item) {
      if (!item) return;
      if (typeof item === "string") addKeyword(map, item);
      else {
        addKeyword(map, item.title || item.slug);
      }
    });
    return Array.from(map.values());
  }

  function catalogIndex(catalog) {
    var bySlug = new Map();
    var byVideoId = new Map();
    var videos = catalog && Array.isArray(catalog.videos) ? catalog.videos : [];
    videos.forEach(function (video) {
      if (!video || typeof video !== "object") return;
      var slug = text(video.slug);
      var videoId = text(video.video_id || video.videoId);
      if (slug && !bySlug.has(slug)) bySlug.set(slug, video);
      if (videoId && !byVideoId.has(videoId)) byVideoId.set(videoId, video);
    });
    return { bySlug: bySlug, byVideoId: byVideoId };
  }

  function findVideo(index, entry) {
    if (!index || !entry) return null;
    if (entry.slug && index.bySlug.has(entry.slug)) return index.bySlug.get(entry.slug);
    if (entry.videoId && index.byVideoId.has(entry.videoId)) return index.byVideoId.get(entry.videoId);
    return null;
  }

  function sectionList(catalog) {
    var sections = catalog && Array.isArray(catalog.sections) ? catalog.sections : [];
    var out = [];
    var seen = {};
    sections.forEach(function (section) {
      if (!section || !text(section.id) || seen[section.id]) return;
      seen[section.id] = true;
      out.push({
        id: text(section.id),
        title: text(section.title) || text(section.id),
        color: text(section.color) || OTHER.color,
      });
    });
    if (!seen.other) out.push(OTHER);
    return out;
  }

  function orderedSections(sections, counts) {
    var list = Array.isArray(sections) ? sections.slice() : [];
    var tally = counts || {};
    var relationships = [];
    var other = [];
    var rest = [];
    list.forEach(function (section) {
      if (!section || !section.id) return;
      if (section.id === "relationships") relationships.push(section);
      else if (section.id === "other") other.push(section);
      else rest.push(section);
    });
    rest.sort(function (a, b) {
      var ca = tally[a.id] || 0;
      var cb = tally[b.id] || 0;
      if (cb !== ca) return cb - ca;
      var at = text(a.title) || a.id;
      var bt = text(b.title) || b.id;
      return at < bt ? -1 : at > bt ? 1 : 0;
    });
    return relationships.concat(rest).concat(other);
  }

  function compactKeywords(keywords, activeKey, expanded) {
    var list = Array.isArray(keywords) ? keywords.slice() : [];
    if (expanded || list.length <= CARD_KEYWORD_SHOW) {
      return { shown: list, hidden: 0, expanded: !!expanded && list.length > CARD_KEYWORD_SHOW };
    }
    var active = activeKey ? normalizeKeyword(activeKey) : "";
    var shown = list.slice(0, CARD_KEYWORD_SHOW);
    var hasActive = false;
    shown.forEach(function (kw) {
      if (kw && kw.key === active) hasActive = true;
    });
    if (active && !hasActive) {
      var activeKw = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].key === active) {
          activeKw = list[i];
          break;
        }
      }
      if (activeKw) shown[CARD_KEYWORD_SHOW - 1] = activeKw;
    }
    return { shown: shown, hidden: list.length - CARD_KEYWORD_SHOW, expanded: false };
  }

  function knownSection(sections, id) {
    var want = text(id);
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].id === want) return sections[i];
    }
    return null;
  }

  function fallbackSection(video, sections) {
    var scores = {};
    var tags = video && Array.isArray(video.tags) ? video.tags : [];
    tags.forEach(function (tag) {
      var mapped = TAG_SECTION[normalizeKeyword(tag).replace(/ /g, "-")] || TAG_SECTION[text(tag).toLowerCase()];
      if (!mapped || mapped === "other") return;
      if (!knownSection(sections, mapped)) return;
      scores[mapped] = (scores[mapped] || 0) + 1;
    });
    var ranked = Object.keys(scores).sort(function (a, b) {
      if (scores[b] !== scores[a]) return scores[b] - scores[a];
      return a < b ? -1 : a > b ? 1 : 0;
    });
    if (!ranked.length) return "other";
    if (ranked.length > 1 && scores[ranked[0]] === scores[ranked[1]]) return "other";
    return ranked[0];
  }

  function resolveSection(video, sections) {
    var raw = video ? text(video.section) : "";
    if (raw && raw !== "other" && knownSection(sections, raw)) return raw;
    if (!video) return "other";
    return fallbackSection(video, sections);
  }

  function joinStories(entries, catalog) {
    var list = Array.isArray(entries) ? entries : [];
    var sections = sectionList(catalog);
    var index = catalog ? catalogIndex(catalog) : null;
    return list.map(function (entry) {
      var video = index ? findVideo(index, entry) : null;
      var sectionId = catalog ? resolveSection(video, sections) : "other";
      var section = knownSection(sections, sectionId) || OTHER;
      return {
        slug: entry.slug,
        videoId: entry.videoId || (video && text(video.video_id || video.videoId)) || "",
        generatedAt: entry.generatedAt || "",
        lessons: entry.lessons || 0,
        audioBytes: entry.audioBytes || 0,
        title: (video && text(video.title)) || entry.slug,
        channel: (video && text(video.creator)) || "",
        section: section.id,
        sectionTitle: section.title,
        sectionColor: section.color,
        keywords: videoKeywords(video),
        catalogHit: !!video,
      };
    });
  }

  function filterStories(groups, opts) {
    var list = Array.isArray(groups) ? groups : [];
    var category = opts && opts.category ? String(opts.category) : "all";
    var keyword = opts && opts.keyword ? normalizeKeyword(opts.keyword) : "";
    return list.filter(function (group) {
      if (!group) return false;
      if (category && category !== "all" && group.section !== category) return false;
      if (!keyword) return true;
      var keys = Array.isArray(group.keywords) ? group.keywords : [];
      for (var i = 0; i < keys.length; i++) {
        if (keys[i] && keys[i].key === keyword) return true;
      }
      return false;
    });
  }

  function categoryCounts(groups, sections) {
    var list = Array.isArray(groups) ? groups : [];
    var cats = Array.isArray(sections) && sections.length ? sections : [OTHER];
    var counts = { all: list.length };
    cats.forEach(function (section) {
      counts[section.id] = 0;
    });
    list.forEach(function (group) {
      var id = group && group.section ? group.section : "other";
      counts[id] = (counts[id] || 0) + 1;
    });
    return counts;
  }

  function keywordCounts(groups, query) {
    var list = Array.isArray(groups) ? groups : [];
    var needle = normalizeKeyword(query);
    var map = new Map();
    list.forEach(function (group) {
      (group && group.keywords ? group.keywords : []).forEach(function (kw) {
        if (!kw || !kw.key || HIDDEN_KEYWORDS[kw.key]) return;
        if (needle && kw.key.indexOf(needle) === -1 && normalizeKeyword(kw.label).indexOf(needle) === -1) return;
        var row = map.get(kw.key);
        if (!row) map.set(kw.key, { key: kw.key, label: kw.label || kw.key, count: 1 });
        else {
          row.count += 1;
          if (row.label.indexOf(" ") === -1 && kw.label && kw.label.indexOf(" ") !== -1) row.label = kw.label;
        }
      });
    });
    return Array.from(map.values()).sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
    });
  }

  function lessonKeys(slug, lessonCount, loadedLessons) {
    var keys = [];
    if (Array.isArray(loadedLessons) && loadedLessons.length) {
      loadedLessons.forEach(function (lesson) {
        if (lesson && lesson.n) keys.push(slug + "#" + lesson.n);
      });
      return keys;
    }
    var n = Math.max(0, Math.floor(Number(lessonCount) || 0));
    for (var i = 1; i <= n; i++) keys.push(slug + "#" + i);
    return keys;
  }

  function autoplayOrder(groups, loadedBySlug) {
    var list = Array.isArray(groups) ? groups : [];
    var loaded = loadedBySlug || {};
    var order = [];
    list.forEach(function (group) {
      if (!group || !group.slug) return;
      var story = loaded[group.slug];
      var lessons = story && Array.isArray(story.lessons) ? story.lessons : null;
      lessonKeys(group.slug, group.lessons, lessons).forEach(function (key) {
        order.push(key);
      });
    });
    return order;
  }

  function nextAutoplayKey(order, key, failed) {
    var list = Array.isArray(order) ? order : [];
    var skip = failed || {};
    for (var i = list.indexOf(key) + 1; i > 0 && i < list.length; i++) {
      if (!skip[list[i]]) return list[i];
    }
    return null;
  }

  var READER_SIZES = ["sm", "md", "lg"];
  var READER_SPEEDS = [0.75, 1, 1.25];
  var READER_SIZE_KEY = "speaking-stories-reader-size-v1";
  var READER_SCALE_KEY = "speaking-stories-reader-scale-v1";
  var READER_SCALE_MIN = 0.8;
  var READER_SCALE_MAX = 2.2;
  var READER_SCALE_SNAPS = { sm: 0.86, md: 1, lg: 1.16 };
  var READER_SCALE_SNAP_EPS = 0.03;
  var CUES_HIDDEN_KEY = "speaking-stories-cues-hidden-v1";

  function splitParagraphs(value) {
    return String(value || "")
      .split(/\n\s*\n/)
      .map(function (part) { return part.trim(); })
      .filter(Boolean);
  }

  function normalizeReaderSize(value) {
    return READER_SIZES.indexOf(value) !== -1 ? value : "md";
  }

  function cycleReaderSize(value) {
    var current = normalizeReaderSize(value);
    return READER_SIZES[(READER_SIZES.indexOf(current) + 1) % READER_SIZES.length];
  }

  function clampReaderScale(value) {
    var n = Number(value);
    if (!Number.isFinite(n)) return READER_SCALE_SNAPS.md;
    if (n < READER_SCALE_MIN) return READER_SCALE_MIN;
    if (n > READER_SCALE_MAX) return READER_SCALE_MAX;
    return Math.round(n * 1000) / 1000;
  }

  function sizeToScale(size) {
    var key = normalizeReaderSize(size);
    return READER_SCALE_SNAPS[key] || READER_SCALE_SNAPS.md;
  }

  function snapSizeForScale(scale) {
    var value = clampReaderScale(scale);
    var best = null;
    var bestDist = Infinity;
    READER_SIZES.forEach(function (size) {
      var dist = Math.abs(value - READER_SCALE_SNAPS[size]);
      if (dist < bestDist) {
        bestDist = dist;
        best = size;
      }
    });
    if (bestDist <= READER_SCALE_SNAP_EPS) return best;
    return null;
  }

  function nearestReaderSize(scale) {
    return snapSizeForScale(scale) || (function () {
      var value = clampReaderScale(scale);
      var best = "md";
      var bestDist = Infinity;
      READER_SIZES.forEach(function (size) {
        var dist = Math.abs(value - READER_SCALE_SNAPS[size]);
        if (dist < bestDist) {
          bestDist = dist;
          best = size;
        }
      });
      return best;
    })();
  }

  function cycleReaderSizeFromScale(scale) {
    return cycleReaderSize(nearestReaderSize(scale));
  }

  function scaleFromPinch(startScale, startDist, currentDist) {
    var start = clampReaderScale(startScale);
    var from = Number(startDist);
    var to = Number(currentDist);
    if (!(from > 0) || !Number.isFinite(to) || to < 0) return start;
    return clampReaderScale(start * (to / from));
  }

  function parseStoredReaderScale(rawScale, rawSize) {
    if (rawScale != null && String(rawScale).trim() !== "") {
      var n = Number(rawScale);
      if (Number.isFinite(n)) return clampReaderScale(n);
    }
    if (rawSize) return sizeToScale(rawSize);
    return READER_SCALE_SNAPS.md;
  }

  function persistReaderScale(storage, scale) {
    var value = clampReaderScale(scale);
    var size = snapSizeForScale(value) || nearestReaderSize(value);
    if (!storage) return { scale: value, size: size };
    try {
      storage.setItem(READER_SCALE_KEY, String(value));
      storage.setItem(READER_SIZE_KEY, size);
    } catch (e) {}
    return { scale: value, size: size };
  }

  function loadReaderScale(storage) {
    if (!storage) return READER_SCALE_SNAPS.md;
    try {
      return parseStoredReaderScale(storage.getItem(READER_SCALE_KEY), storage.getItem(READER_SIZE_KEY));
    } catch (e) {
      return READER_SCALE_SNAPS.md;
    }
  }

  function normalizeReaderSpeed(value) {
    var speed = Number(value);
    return READER_SPEEDS.indexOf(speed) !== -1 ? speed : 1;
  }

  function neighborKey(order, key, dir, failed) {
    var list = Array.isArray(order) ? order : [];
    var skip = failed || {};
    var index = list.indexOf(key);
    if (index < 0) return null;
    var step = dir < 0 ? -1 : 1;
    for (var i = index + step; i >= 0 && i < list.length; i += step) {
      if (!skip[list[i]]) return list[i];
    }
    return null;
  }

  function readerFields(lesson) {
    var takeaway = text(lesson && lesson.takeaway);
    var lessonLine = text(lesson && lesson.lesson);
    var story = text(lesson && lesson.story);
    var keyLine = takeaway || lessonLine;
    var extraLesson = takeaway && lessonLine && lessonLine !== takeaway ? lessonLine : "";
    var paragraphs = splitParagraphs(story);
    if (!paragraphs.length && story) paragraphs = [story];
    if (!paragraphs.length && !keyLine && lessonLine) paragraphs = splitParagraphs(lessonLine);
    return {
      keyLine: keyLine,
      lesson: extraLesson,
      paragraphs: paragraphs,
      phraseToSteal: text(lesson && lesson.phraseToSteal),
      story: story,
      cues: lesson && Array.isArray(lesson.cues) ? lesson.cues : [],
    };
  }

  function readerMeta(story, lesson) {
    var n = lesson && lesson.n ? lesson.n : "";
    var title = text(lesson && lesson.title) || (n ? "Lesson " + n : "Lesson");
    var videoTitle = text(story && story.videoTitle);
    var bits = [];
    if (n) bits.push("Lesson " + n);
    if (videoTitle) bits.push(videoTitle);
    return {
      title: title,
      meta: bits.join(" · "),
      n: n,
      videoTitle: videoTitle,
    };
  }

  function linkedScriptIds(pathPack) {
    var ids = [];
    var seen = {};
    var stages = pathPack && Array.isArray(pathPack.stages) ? pathPack.stages : [];
    stages.forEach(function (stage) {
      (stage.lessons || []).forEach(function (lesson) {
        (lesson.scriptIds || []).forEach(function (id) {
          if (id && !seen[id]) {
            seen[id] = true;
            ids.push(id);
          }
        });
        (lesson.rungs || []).forEach(function (rung) {
          if (rung && rung.scriptId && !seen[rung.scriptId]) {
            seen[rung.scriptId] = true;
            ids.push(rung.scriptId);
          }
        });
      });
    });
    return ids;
  }

  function scriptCloseHash(returnHash) {
    var hash = text(returnHash);
    if (hash.charAt(0) !== "#") hash = hash ? "#" + hash : "";
    if (hash.indexOf("#speak/lesson/") === 0) return hash;
    return "#speak";
  }

  function lessonHashForScript(pathPack, scriptId) {
    var want = text(scriptId);
    if (!want) return "";
    var stages = pathPack && Array.isArray(pathPack.stages) ? pathPack.stages : [];
    for (var s = 0; s < stages.length; s++) {
      var lessons = stages[s].lessons || [];
      for (var i = 0; i < lessons.length; i++) {
        var lesson = lessons[i];
        if ((lesson.scriptIds || []).indexOf(want) !== -1) {
          return "#speak/lesson/" + encodeURIComponent(lesson.id);
        }
        var rungs = lesson.rungs || [];
        for (var r = 0; r < rungs.length; r++) {
          if (rungs[r] && rungs[r].scriptId === want) {
            return "#speak/lesson/" + encodeURIComponent(lesson.id);
          }
        }
      }
    }
    return "";
  }

  return {
    OTHER: OTHER,
    TAG_SECTION: TAG_SECTION,
    CARD_KEYWORD_SHOW: CARD_KEYWORD_SHOW,
    normalizeKeyword: normalizeKeyword,
    isHiddenKeyword: isHiddenKeyword,
    videoKeywords: videoKeywords,
    catalogIndex: catalogIndex,
    findVideo: findVideo,
    sectionList: sectionList,
    orderedSections: orderedSections,
    compactKeywords: compactKeywords,
    resolveSection: resolveSection,
    joinStories: joinStories,
    filterStories: filterStories,
    categoryCounts: categoryCounts,
    keywordCounts: keywordCounts,
    autoplayOrder: autoplayOrder,
    nextAutoplayKey: nextAutoplayKey,
    READER_SIZES: READER_SIZES,
    READER_SPEEDS: READER_SPEEDS,
    READER_SIZE_KEY: READER_SIZE_KEY,
    READER_SCALE_KEY: READER_SCALE_KEY,
    READER_SCALE_MIN: READER_SCALE_MIN,
    READER_SCALE_MAX: READER_SCALE_MAX,
    READER_SCALE_SNAPS: READER_SCALE_SNAPS,
    CUES_HIDDEN_KEY: CUES_HIDDEN_KEY,
    splitParagraphs: splitParagraphs,
    normalizeReaderSize: normalizeReaderSize,
    cycleReaderSize: cycleReaderSize,
    clampReaderScale: clampReaderScale,
    sizeToScale: sizeToScale,
    snapSizeForScale: snapSizeForScale,
    nearestReaderSize: nearestReaderSize,
    cycleReaderSizeFromScale: cycleReaderSizeFromScale,
    scaleFromPinch: scaleFromPinch,
    parseStoredReaderScale: parseStoredReaderScale,
    persistReaderScale: persistReaderScale,
    loadReaderScale: loadReaderScale,
    normalizeReaderSpeed: normalizeReaderSpeed,
    neighborKey: neighborKey,
    readerFields: readerFields,
    readerMeta: readerMeta,
    linkedScriptIds: linkedScriptIds,
    scriptCloseHash: scriptCloseHash,
    lessonHashForScript: lessonHashForScript,
  };
});
