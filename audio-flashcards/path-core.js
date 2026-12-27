/**
 * Learning-path helpers: content merge by id, daily-rep prompt parsing,
 * framework labels, and habit catalogs. DOM-free for Node tests.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.PathCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var TITLE_PREFIX = /^\s*\d{1,2}\s+[A-Za-z]{3,9}\s+drive-rep prompt\s*[—–-]\s*/i;

  function isPlain(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function clean(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function mergeById(bundled, synced) {
    var map = {};
    var order = [];
    function ingest(list, overlay) {
      (Array.isArray(list) ? list : []).forEach(function (item) {
        if (!item || typeof item !== "object") return;
        var id = clean(item.id);
        if (!id) return;
        if (!map[id]) order.push(id);
        if (!map[id] || overlay) {
          map[id] = overlay && map[id] ? Object.assign({}, map[id], clone(item)) : clone(item);
        } else if (!overlay) {
          map[id] = clone(item);
        }
      });
    }
    ingest(bundled, false);
    ingest(synced, true);
    return order.map(function (id) { return map[id]; });
  }

  function flattenLessons(pathPack) {
    var stages = pathPack && Array.isArray(pathPack.stages) ? pathPack.stages : [];
    var lessons = [];
    stages.forEach(function (stage) {
      (stage.lessons || []).forEach(function (lesson) {
        if (!lesson || !lesson.id) return;
        lessons.push(Object.assign({}, lesson, {
          stageId: stage.id,
          stageTitle: stage.title,
          stageOrder: stage.order,
          channel: stage.channel,
        }));
      });
    });
    return lessons;
  }

  function mergePath(bundled, synced) {
    var base = isPlain(bundled) ? clone(bundled) : { version: 1, stages: [] };
    if (!isPlain(synced)) return base;
    var out = Object.assign({}, base, clone(synced));
    var bundledLessons = flattenLessons(base);
    var syncedLessons = flattenLessons(synced);
    var mergedLessons = mergeById(bundledLessons, syncedLessons);
    var stageMap = {};
    var stageOrder = [];
    (base.stages || []).forEach(function (stage) {
      if (!stage || !stage.id) return;
      stageMap[stage.id] = Object.assign({}, clone(stage), { lessons: [] });
      stageOrder.push(stage.id);
    });
    (synced.stages || []).forEach(function (stage) {
      if (!stage || !stage.id) return;
      if (!stageMap[stage.id]) {
        stageMap[stage.id] = Object.assign({}, clone(stage), { lessons: [] });
        stageOrder.push(stage.id);
      } else {
        var keepLessons = stageMap[stage.id].lessons;
        stageMap[stage.id] = Object.assign({}, stageMap[stage.id], clone(stage), { lessons: keepLessons });
      }
    });
    mergedLessons.forEach(function (lesson) {
      var sid = lesson.stageId || "baseline";
      if (!stageMap[sid]) {
        stageMap[sid] = { id: sid, title: lesson.stageTitle || sid, order: lesson.stageOrder || 99, lessons: [] };
        stageOrder.push(sid);
      }
      var copy = clone(lesson);
      delete copy.stageId;
      delete copy.stageTitle;
      delete copy.stageOrder;
      delete copy.channel;
      stageMap[sid].lessons.push(copy);
    });
    out.stages = stageOrder
      .map(function (id) { return stageMap[id]; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    if (Array.isArray(synced.habitPriority)) out.habitPriority = synced.habitPriority.slice();
    return out;
  }

  function mergeScriptsPack(bundled, synced) {
    var base = isPlain(bundled) ? clone(bundled) : { version: 1, categories: [], scripts: [] };
    if (!isPlain(synced)) return base;
    var out = Object.assign({}, base);
    Object.keys(synced).forEach(function (key) {
      if (key === "scripts" || key === "categories" || key === "cues") return;
      out[key] = clone(synced[key]);
    });
    out.categories = mergeById(base.categories, synced.categories);
    out.scripts = mergeById(base.scripts, synced.scripts);
    if (Array.isArray(synced.cues) && synced.cues.length) out.cues = synced.cues.slice();
    else out.cues = Array.isArray(base.cues) ? base.cues.slice() : [];
    return out;
  }

  function mergeHabits(bundled, synced, pathPack) {
    var baseList = bundled && Array.isArray(bundled.habits) ? bundled.habits : [];
    var syncList = synced && Array.isArray(synced.habits) ? synced.habits : [];
    var merged = mergeById(baseList, syncList);
    var priority = [];
    if (pathPack && Array.isArray(pathPack.habitPriority)) priority = pathPack.habitPriority;
    else if (synced && Array.isArray(synced.priority)) priority = synced.priority;
    if (priority.length) {
      var rank = {};
      priority.forEach(function (id, i) { rank[id] = i; });
      merged.sort(function (a, b) {
        var ra = rank[a.id];
        var rb = rank[b.id];
        if (ra == null && rb == null) return (a.priority || 999) - (b.priority || 999);
        if (ra == null) return 1;
        if (rb == null) return -1;
        return ra - rb;
      });
    } else {
      merged.sort(function (a, b) { return (a.priority || 999) - (b.priority || 999); });
    }
    return merged;
  }

  function stripDriveRepPrefix(title) {
    var raw = clean(title);
    if (!raw) return "";
    return raw.replace(TITLE_PREFIX, "").trim() || raw;
  }

  function dailyPrompt(rep) {
    if (!rep || typeof rep !== "object") {
      return { prompt: "", framework: "", focus: "", date: "", title: "" };
    }
    var prompt = clean(rep.prompt) || stripDriveRepPrefix(rep.title);
    var framework = clean(rep.framework);
    return {
      prompt: prompt,
      framework: framework,
      focus: clean(rep.focus),
      date: clean(rep.date),
      title: clean(rep.title),
      audio: clean(rep.audio),
      transcript: clean(rep.transcript),
      note: clean(rep.note),
      reflectionQuestion: rep.reflectionQuestion || null,
      compassQuestion: rep.compassQuestion || null,
    };
  }

  function isAnswerFramework(framework) {
    var label = clean(framework);
    return label === "PREP" || label.indexOf("3-2-1") === 0;
  }

  function currentStructureFramework(pathPack, progress) {
    var lessons = flattenLessons(pathPack).filter(function (lesson) {
      return lesson.stageId === "structure" && isAnswerFramework(lesson.framework);
    });
    var done = progress && progress.lessons ? progress.lessons : {};
    for (var i = 0; i < lessons.length; i++) {
      if (!done[lessons[i].id] || !done[lessons[i].id].done) return clean(lessons[i].framework);
    }
    return lessons.length ? clean(lessons[lessons.length - 1].framework) : "3-2-1 · the one thing";
  }

  function resolveDailyFramework(daily, pathPack, progress) {
    if (daily && clean(daily.framework)) return clean(daily.framework);
    return currentStructureFramework(pathPack, progress);
  }

  function sortRepsNewest(reps) {
    return (Array.isArray(reps) ? reps.slice() : []).sort(function (a, b) {
      return String(b && b.date || "").localeCompare(String(a && a.date || ""));
    });
  }

  function frameworkLabel(lesson, chosenMode) {
    if (chosenMode) return clean(chosenMode);
    if (lesson && clean(lesson.framework)) return clean(lesson.framework);
    return "";
  }

  function isVocalDrill(script) {
    return !!(script && script.categoryId === "vocal-drills");
  }

  function findLesson(pathPack, id) {
    var lessons = flattenLessons(pathPack);
    for (var i = 0; i < lessons.length; i++) {
      if (lessons[i].id === id) return lessons[i];
    }
    return null;
  }

  function nextLesson(pathPack, progress) {
    var lessons = flattenLessons(pathPack);
    var done = progress && progress.lessons ? progress.lessons : {};
    for (var i = 0; i < lessons.length; i++) {
      var row = done[lessons[i].id];
      if (!row || !row.done) return lessons[i];
    }
    return lessons[lessons.length - 1] || null;
  }

  function daysBetween(isoA, isoB) {
    var a = Date.parse(String(isoA || "").slice(0, 10) + "T00:00:00Z");
    var b = Date.parse(String(isoB || "").slice(0, 10) + "T00:00:00Z");
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  function baselineDue(takes, today, everyDays) {
    var gap = everyDays > 0 ? everyDays : 21;
    var list = (Array.isArray(takes) ? takes : []).filter(function (t) {
      return t && t.kind === "baseline" && !t.deleted;
    }).sort(function (a, b) {
      return String(b.createdAt || b.date || "").localeCompare(String(a.createdAt || a.date || ""));
    });
    if (!list.length) return true;
    var last = String(list[0].date || list[0].createdAt || "").slice(0, 10);
    var days = daysBetween(last, today);
    return days == null ? true : days >= gap;
  }

  return {
    mergeById: mergeById,
    mergePath: mergePath,
    mergeScriptsPack: mergeScriptsPack,
    mergeHabits: mergeHabits,
    flattenLessons: flattenLessons,
    stripDriveRepPrefix: stripDriveRepPrefix,
    dailyPrompt: dailyPrompt,
    currentStructureFramework: currentStructureFramework,
    resolveDailyFramework: resolveDailyFramework,
    sortRepsNewest: sortRepsNewest,
    frameworkLabel: frameworkLabel,
    isVocalDrill: isVocalDrill,
    findLesson: findLesson,
    nextLesson: nextLesson,
    baselineDue: baselineDue,
    daysBetween: daysBetween,
  };
});
