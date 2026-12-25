/**
 * Life Admin — core pure logic & data contract.
 * Syncs with Dong-Xuyong/progress-sync (`life-admin.json`, schemaVersion: 1).
 * Zero DOM dependencies; runnable in both browser and Node (`node --test`).
 */
(function (root) {
  "use strict";

  var SCHEMA_VERSION = 1;
  var APP_ID = "life-admin";
  var CACHE_KEY = "life-admin-v1-cache";
  var DIRTY_KEY = "life-admin-v1-dirty";
  var DUE_SOON_DAYS = 14;
  var ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

  var CATEGORIES = [
    "bureaucracy",
    "health",
    "tech",
    "finance",
    "home",
    "other",
  ];

  var CATEGORY_META = {
    bureaucracy: { id: "bureaucracy", label: "Bureaucracy & IDs" },
    health: { id: "health", label: "Health & Exams" },
    tech: { id: "tech", label: "Tech & Tokens" },
    finance: { id: "finance", label: "Finance & Contracts" },
    home: { id: "home", label: "Home & Car" },
    other: { id: "other", label: "Other" },
  };

  var RECURRENCES = ["none", "monthly", "quarterly", "yearly", "biennial"];
  var RECURRENCE_META = {
    none: { id: "none", label: "One-off", months: 0 },
    monthly: { id: "monthly", label: "Monthly", months: 1 },
    quarterly: { id: "quarterly", label: "Quarterly", months: 3 },
    yearly: { id: "yearly", label: "Yearly", months: 12 },
    biennial: { id: "biennial", label: "Every 2 years", months: 24 },
  };

  var BUCKETS = ["overdue", "dueSoon", "upcoming", "completed"];
  var BUCKET_META = {
    overdue: { id: "overdue", label: "Overdue" },
    dueSoon: { id: "dueSoon", label: "Due Soon" },
    upcoming: { id: "upcoming", label: "Upcoming" },
    completed: { id: "completed", label: "Completed" },
  };

  var SNOOZE_DAYS = [3, 7];
  var LEAD_PRESETS = [0, 3, 7, 14, 30, 60, 90];
  var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var KNOWN_TOP_KEYS = {
    schemaVersion: true,
    updatedAt: true,
    items: true,
  };

  var KNOWN_ITEM_KEYS = {
    id: true,
    title: true,
    category: true,
    dueDate: true,
    reminderLeadDays: true,
    recurrence: true,
    checklist: true,
    notes: true,
    portalUrl: true,
    status: true,
    completedAt: true,
    lastCompletedOn: true,
    history: true,
    updatedAt: true,
    deleted: true,
  };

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

  function copyUnknownKeys(target, source, known) {
    if (!isRecord(source)) return target;
    Object.keys(source).forEach(function (key) {
      if (!known[key] && !own(target, key)) target[key] = source[key];
    });
    return target;
  }

  function cleanText(value, maxLen) {
    var text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
    if (maxLen && text.length > maxLen) return text.slice(0, maxLen).trim();
    return text;
  }

  function cleanNotes(value, maxLen) {
    var text = String(value == null ? "" : value).replace(/\r\n/g, "\n").trim();
    if (maxLen && text.length > maxLen) return text.slice(0, maxLen).trim();
    return text;
  }

  function normalizeSearch(value) {
    var text = String(value == null ? "" : value).toLowerCase();
    if (typeof text.normalize === "function") {
      text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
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

  function daysInMonth(year, monthIndex) {
    return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  }

  function addMonths(dayStr, months) {
    var d = parseDay(dayStr);
    var year;
    var month;
    var day;
    var target;
    var last;
    if (!d) return null;
    year = d.getUTCFullYear();
    month = d.getUTCMonth() + Math.trunc(Number(months) || 0);
    day = d.getUTCDate();
    target = new Date(Date.UTC(year, month, 1));
    last = daysInMonth(target.getUTCFullYear(), target.getUTCMonth());
    target.setUTCDate(Math.min(day, last));
    return dayIso(target);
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

  function generateId(prefix, existingMap) {
    var used = existingMap || {};
    var attempt;
    var out;
    var i;
    for (attempt = 0; attempt < 120; attempt++) {
      out = prefix + "_";
      for (i = 0; i < 6; i++) {
        out += ID_ALPHABET.charAt(Math.floor(Math.random() * ID_ALPHABET.length));
      }
      if (!used[out]) return out;
    }
    return prefix + "_" + Date.now().toString(36);
  }

  function normalizeCategory(value) {
    var key = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (CATEGORIES.indexOf(key) !== -1) return key;
    var label = cleanText(value);
    var found = CATEGORIES.filter(function (id) {
      return CATEGORY_META[id].label.toLowerCase() === label.toLowerCase();
    })[0];
    return found || "other";
  }

  function normalizeRecurrence(value) {
    var key = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (RECURRENCES.indexOf(key) !== -1) return key;
    if (key === "one-off" || key === "oneoff" || key === "once") return "none";
    if (key === "every 2 years" || key === "2years" || key === "2-years") return "biennial";
    return "none";
  }

  function normalizeLeadDays(value) {
    var num = Math.round(Number(value));
    if (!isFinite(num) || num < 0) return 14;
    if (num > 365) return 365;
    return num;
  }

  function normalizePortalUrl(value) {
    var text = cleanText(value, 400);
    if (!text) return "";
    if (/^https?:\/\//i.test(text)) return text;
    if (/^[a-z0-9.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(text)) return "https://" + text;
    return "";
  }

  function normalizeChecklistItem(raw, existingIds) {
    var src = isRecord(raw) ? raw : { text: raw };
    var text = cleanText(src.text || src.label || src.title, 160);
    if (!text) return null;
    var id = cleanText(src.id, 40);
    if (!id) id = generateId("stp", existingIds);
    if (existingIds) existingIds[id] = true;
    var item = {
      id: id,
      text: text,
      done: src.done === true,
    };
    copyUnknownKeys(item, src, { id: true, text: true, label: true, title: true, done: true });
    return item;
  }

  function normalizeChecklist(list) {
    var used = Object.create(null);
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (raw) {
      var item = normalizeChecklistItem(raw, used);
      if (item) out.push(item);
    });
    return out;
  }

  function normalizeHistoryEntry(raw) {
    if (!isRecord(raw)) return null;
    var completedOn = isValidDay(raw.completedOn) ? raw.completedOn : null;
    var dueDate = isValidDay(raw.dueDate) ? raw.dueDate : null;
    if (!completedOn && !dueDate) return null;
    var entry = {
      completedOn: completedOn,
      dueDate: dueDate,
      at: validTimestamp(raw.at) ? raw.at : null,
    };
    copyUnknownKeys(entry, raw, { completedOn: true, dueDate: true, at: true });
    return entry;
  }

  function normalizeHistory(list) {
    return (Array.isArray(list) ? list : [])
      .map(normalizeHistoryEntry)
      .filter(Boolean)
      .slice(-40);
  }

  function normalizeItem(raw, nowStamp) {
    if (!isRecord(raw)) return null;
    var id = cleanText(raw.id, 40);
    var title = cleanText(raw.title, 160);
    if (!id || !title) return null;
    var dueDate = isValidDay(raw.dueDate) ? raw.dueDate : null;
    if (!dueDate) return null;
    var status = raw.status === "completed" ? "completed" : "open";
    var item = {
      id: id,
      title: title,
      category: normalizeCategory(raw.category),
      dueDate: dueDate,
      reminderLeadDays: normalizeLeadDays(raw.reminderLeadDays),
      recurrence: normalizeRecurrence(raw.recurrence),
      checklist: normalizeChecklist(raw.checklist),
      notes: cleanNotes(raw.notes, 2000),
      portalUrl: normalizePortalUrl(raw.portalUrl),
      status: status,
      completedAt: validTimestamp(raw.completedAt) ? raw.completedAt : null,
      lastCompletedOn: isValidDay(raw.lastCompletedOn) ? raw.lastCompletedOn : null,
      history: normalizeHistory(raw.history),
      updatedAt: validTimestamp(raw.updatedAt) ? raw.updatedAt : nowStamp || lisbonNow(),
      deleted: raw.deleted === true,
    };
    if (item.status === "completed" && !item.completedAt) item.completedAt = item.updatedAt;
    copyUnknownKeys(item, raw, KNOWN_ITEM_KEYS);
    return item;
  }

  function emptyDocument(stamp) {
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: validTimestamp(stamp) ? stamp : lisbonNow(),
      items: [],
    };
  }

  function normalizeDocument(raw, stamp) {
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    var src = isRecord(raw) ? raw : {};
    var seen = Object.create(null);
    var items = [];
    (Array.isArray(src.items) ? src.items : []).forEach(function (row) {
      var item = normalizeItem(row, now);
      if (!item || seen[item.id]) return;
      seen[item.id] = true;
      items.push(item);
    });
    var doc = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: validTimestamp(src.updatedAt) ? src.updatedAt : now,
      items: items,
    };
    copyUnknownKeys(doc, src, KNOWN_TOP_KEYS);
    return doc;
  }

  function cloneDoc(doc) {
    var base = normalizeDocument(doc);
    var out = copyRecord(base);
    out.items = base.items.map(function (item) {
      var copy = copyRecord(item);
      copy.checklist = (item.checklist || []).map(copyRecord);
      copy.history = (item.history || []).map(copyRecord);
      return copy;
    });
    return out;
  }

  function existingIdsOf(list) {
    var map = Object.create(null);
    (list || []).forEach(function (item) {
      if (item && item.id) map[item.id] = true;
    });
    return map;
  }

  function findItem(doc, id) {
    var list = doc && Array.isArray(doc.items) ? doc.items : [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function daysUntil(item, todayDay) {
    if (!item || !isValidDay(item.dueDate) || !isValidDay(todayDay)) return null;
    return daysBetween(todayDay, item.dueDate);
  }

  function countdownLabel(days) {
    var n = Number(days);
    if (!isFinite(n)) return "";
    if (n < 0) {
      var overdue = Math.abs(Math.trunc(n));
      return overdue + "d overdue";
    }
    if (n === 0) return "due today";
    return Math.trunc(n) + "d left";
  }

  function isCompletedOneOff(item) {
    return !!(item && item.deleted !== true && item.status === "completed" && item.recurrence === "none");
  }

  function bucketFor(item, todayDay) {
    if (!item || item.deleted) return null;
    if (isCompletedOneOff(item)) return "completed";
    var days = daysUntil(item, todayDay);
    if (days == null) return "upcoming";
    if (days < 0) return "overdue";
    if (days <= DUE_SOON_DAYS) return "dueSoon";
    return "upcoming";
  }

  function inReminderWindow(item, todayDay) {
    if (!item || item.deleted || isCompletedOneOff(item)) return false;
    var days = daysUntil(item, todayDay);
    if (days == null) return false;
    return days <= item.reminderLeadDays;
  }

  function formatShortDate(dayStr, todayDay) {
    var d = parseDay(dayStr);
    var today = parseDay(todayDay || lisbonDay());
    if (!d) return "";
    if (today) {
      var diff = Math.round((d.getTime() - today.getTime()) / 86400000);
      if (diff === 0) return "Today";
      if (diff === 1) return "Tomorrow";
      if (diff === -1) return "Yesterday";
      if (d.getUTCFullYear() === today.getUTCFullYear()) {
        return d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()];
      }
    }
    return d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()] + " " + d.getUTCFullYear();
  }

  function categoryLabel(id) {
    var meta = CATEGORY_META[normalizeCategory(id)];
    return meta ? meta.label : CATEGORY_META.other.label;
  }

  function recurrenceLabel(id) {
    var meta = RECURRENCE_META[normalizeRecurrence(id)];
    return meta ? meta.label : RECURRENCE_META.none.label;
  }

  function checklistProgress(item) {
    var list = item && Array.isArray(item.checklist) ? item.checklist : [];
    var done = 0;
    list.forEach(function (step) {
      if (step && step.done) done += 1;
    });
    return { done: done, total: list.length };
  }

  function itemHaystack(item) {
    var parts = [
      item.title,
      categoryLabel(item.category),
      item.notes,
      item.portalUrl,
      recurrenceLabel(item.recurrence),
    ];
    (item.checklist || []).forEach(function (step) {
      if (step && step.text) parts.push(step.text);
    });
    return normalizeSearch(parts.join(" "));
  }

  function matchesQuery(item, query) {
    var q = normalizeSearch(query);
    if (!q) return true;
    return itemHaystack(item).indexOf(q) !== -1;
  }

  function matchesCategory(item, category) {
    if (!category || category === "all") return true;
    return item.category === normalizeCategory(category);
  }

  function sortOpenItems(a, b) {
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    if (a.title !== b.title) return a.title < b.title ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  }

  function sortCompletedItems(a, b) {
    var aStamp = a.completedAt || a.lastCompletedOn || a.updatedAt || "";
    var bStamp = b.completedAt || b.lastCompletedOn || b.updatedAt || "";
    if (aStamp !== bStamp) return aStamp < bStamp ? 1 : -1;
    return a.id < b.id ? -1 : 1;
  }

  function activeItems(doc) {
    return (doc && Array.isArray(doc.items) ? doc.items : []).filter(function (item) {
      return item && item.deleted !== true;
    });
  }

  function filterItems(doc, filters, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var category = filters && filters.category ? filters.category : "all";
    var query = filters && filters.query ? filters.query : "";
    var bucket = filters && filters.bucket ? filters.bucket : "all";
    return activeItems(doc).filter(function (item) {
      if (!matchesCategory(item, category)) return false;
      if (!matchesQuery(item, query)) return false;
      if (bucket && bucket !== "all" && bucketFor(item, today) !== bucket) return false;
      return true;
    });
  }

  function groupByBucket(doc, filters, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var groups = {
      overdue: [],
      dueSoon: [],
      upcoming: [],
      completed: [],
    };
    filterItems(doc, { category: filters && filters.category, query: filters && filters.query }, today).forEach(
      function (item) {
        var bucket = bucketFor(item, today);
        if (groups[bucket]) groups[bucket].push(item);
      }
    );
    groups.overdue.sort(sortOpenItems);
    groups.dueSoon.sort(sortOpenItems);
    groups.upcoming.sort(sortOpenItems);
    groups.completed.sort(sortCompletedItems);
    return groups;
  }

  function computeStats(doc, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var groups = groupByBucket(doc, { category: "all", query: "" }, today);
    var categoryCounts = { all: 0 };
    CATEGORIES.forEach(function (id) {
      categoryCounts[id] = 0;
    });
    activeItems(doc).forEach(function (item) {
      categoryCounts.all += 1;
      categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
    });
    return {
      overdue: groups.overdue.length,
      dueSoon: groups.dueSoon.length,
      upcoming: groups.upcoming.length,
      completed: groups.completed.length,
      reminderWindow: activeItems(doc).filter(function (item) {
        return inReminderWindow(item, today);
      }).length,
      categoryCounts: categoryCounts,
    };
  }

  function parseChecklistInput(value) {
    if (Array.isArray(value)) return normalizeChecklist(value);
    var text = String(value == null ? "" : value);
    return normalizeChecklist(
      text
        .split(/\n+/)
        .map(function (line) {
          return line.replace(/^[-*]\s*/, "").trim();
        })
        .filter(Boolean)
        .map(function (line) {
          return { text: line, done: false };
        })
    );
  }

  function addItem(doc, input, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var title = cleanText(input && input.title, 160);
    var dueDate = input && isValidDay(input.dueDate) ? input.dueDate : null;
    if (!title) throw new Error("Title is required");
    if (!dueDate) throw new Error("Due date is required");
    var id = cleanText(opts.itemId, 40) || generateId("la", existingIdsOf(next.items));
    var item = normalizeItem(
      {
        id: id,
        title: title,
        category: input.category,
        dueDate: dueDate,
        reminderLeadDays: input.reminderLeadDays,
        recurrence: input.recurrence,
        checklist: parseChecklistInput(input.checklist),
        notes: input.notes,
        portalUrl: input.portalUrl,
        status: "open",
        completedAt: null,
        lastCompletedOn: null,
        history: [],
        updatedAt: now,
        deleted: false,
      },
      now
    );
    next.items.push(item);
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function updateItem(doc, id, input, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var item = findItem(next, id);
    if (!item || item.deleted) throw new Error("Item not found");
    if (input && own(input, "title")) {
      var title = cleanText(input.title, 160);
      if (!title) throw new Error("Title is required");
      item.title = title;
    }
    if (input && own(input, "dueDate")) {
      if (!isValidDay(input.dueDate)) throw new Error("Due date is required");
      item.dueDate = input.dueDate;
    }
    if (input && own(input, "category")) item.category = normalizeCategory(input.category);
    if (input && own(input, "reminderLeadDays")) item.reminderLeadDays = normalizeLeadDays(input.reminderLeadDays);
    if (input && own(input, "recurrence")) item.recurrence = normalizeRecurrence(input.recurrence);
    if (input && own(input, "checklist")) item.checklist = parseChecklistInput(input.checklist);
    if (input && own(input, "notes")) item.notes = cleanNotes(input.notes, 2000);
    if (input && own(input, "portalUrl")) item.portalUrl = normalizePortalUrl(input.portalUrl);
    item.updatedAt = now;
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function toggleChecklistStep(doc, itemId, stepId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var item = findItem(next, itemId);
    if (!item || item.deleted) throw new Error("Item not found");
    var found = false;
    item.checklist = (item.checklist || []).map(function (step) {
      if (step.id !== stepId) return step;
      found = true;
      var copy = copyRecord(step);
      copy.done = !step.done;
      return copy;
    });
    if (!found) throw new Error("Checklist step not found");
    item.updatedAt = now;
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function nextDueAfterComplete(item, todayDay) {
    var months = RECURRENCE_META[item.recurrence] ? RECURRENCE_META[item.recurrence].months : 0;
    var next;
    var guard = 0;
    if (!months) return null;
    next = addMonths(item.dueDate, months);
    while (next && isValidDay(todayDay) && next <= todayDay && guard < 48) {
      next = addMonths(next, months);
      guard += 1;
    }
    return next;
  }

  function completeItem(doc, id, opts) {
    opts = opts || {};
    var today = isValidDay(opts.today) ? opts.today : lisbonDay();
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var item = findItem(next, id);
    if (!item || item.deleted) throw new Error("Item not found");
    if (isCompletedOneOff(item)) return { doc: next, item: item, advanced: false };

    var history = (item.history || []).slice();
    history.push({
      completedOn: today,
      dueDate: item.dueDate,
      at: now,
    });
    item.history = history.slice(-40);
    item.lastCompletedOn = today;
    item.completedAt = now;
    item.checklist = (item.checklist || []).map(function (step) {
      var copy = copyRecord(step);
      copy.done = false;
      return copy;
    });

    if (item.recurrence === "none") {
      item.status = "completed";
      item.updatedAt = now;
      next.updatedAt = now;
      return { doc: next, item: item, advanced: false };
    }

    var advancedDue = nextDueAfterComplete(item, today);
    if (!advancedDue) throw new Error("Could not advance recurrence");
    item.dueDate = advancedDue;
    item.status = "open";
    item.completedAt = null;
    item.updatedAt = now;
    next.updatedAt = now;
    return { doc: next, item: item, advanced: true };
  }

  function reopenItem(doc, id, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var item = findItem(next, id);
    if (!item || item.deleted) throw new Error("Item not found");
    item.status = "open";
    item.completedAt = null;
    item.updatedAt = now;
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function snoozeItem(doc, id, days, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var delta = Math.trunc(Number(days) || 0);
    if (SNOOZE_DAYS.indexOf(delta) === -1) throw new Error("Snooze must be +3d or +7d");
    var next = cloneDoc(doc);
    var item = findItem(next, id);
    if (!item || item.deleted) throw new Error("Item not found");
    if (isCompletedOneOff(item)) throw new Error("Completed items cannot be snoozed");
    var shifted = addDays(item.dueDate, delta);
    if (!shifted) throw new Error("Invalid due date");
    item.dueDate = shifted;
    item.updatedAt = now;
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function softDeleteItem(doc, id, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var item = findItem(next, id);
    if (!item) throw new Error("Item not found");
    item.deleted = true;
    item.updatedAt = now;
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function restoreItem(doc, id, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(doc);
    var item = findItem(next, id);
    if (!item) throw new Error("Item not found");
    item.deleted = false;
    item.updatedAt = now;
    next.updatedAt = now;
    return { doc: next, item: item };
  }

  function mergeRecordLists(localList, remoteList, nowStamp) {
    var byId = Object.create(null);
    var order = [];

    function consider(raw) {
      var item = normalizeItem(raw, nowStamp);
      var prev;
      var winner;
      var loser;
      if (!item) return;
      prev = byId[item.id];
      if (!prev) {
        byId[item.id] = item;
        order.push(item.id);
        return;
      }
      if (timestampMs(item.updatedAt) > timestampMs(prev.updatedAt)) {
        winner = item;
        loser = prev;
      } else if (timestampMs(item.updatedAt) < timestampMs(prev.updatedAt)) {
        winner = prev;
        loser = item;
      } else if (item.deleted && !prev.deleted) {
        winner = item;
        loser = prev;
      } else {
        winner = prev;
        loser = item;
      }
      copyUnknownKeys(winner, loser, KNOWN_ITEM_KEYS);
      byId[item.id] = winner;
    }

    (Array.isArray(remoteList) ? remoteList : []).forEach(consider);
    (Array.isArray(localList) ? localList : []).forEach(consider);
    return order.map(function (id) {
      return byId[id];
    });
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
      if (KNOWN_TOP_KEYS[key]) return;
      merged[key] = local[key];
    });
    copyUnknownKeys(merged, remote, KNOWN_TOP_KEYS);
    merged.schemaVersion = SCHEMA_VERSION;
    var bestStamp = now;
    if (timestampMs(remote.updatedAt) > timestampMs(bestStamp)) bestStamp = remote.updatedAt;
    if (timestampMs(local.updatedAt) > timestampMs(bestStamp)) bestStamp = local.updatedAt;
    merged.updatedAt = bestStamp;
    merged.items = mergeRecordLists(local.items, remote.items, now);
    return merged;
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

  /**
   * Clean, clearly fictional preview fixtures for demo mode (no GitHub PAT).
   * Contains zero real personal IDs, secrets, phone numbers, or addresses.
   */
  function createDemoDocument(todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var stamp = today + "T09:00:00+00:00";
    var raw = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: stamp,
      items: [
        {
          id: "la_demo01",
          title: "Renew residence appointment packet",
          category: "bureaucracy",
          dueDate: addDays(today, -2),
          reminderLeadDays: 21,
          recurrence: "yearly",
          checklist: [
            { id: "stp_d01a", text: "Gather supporting documents", done: true },
            { id: "stp_d01b", text: "Book an appointment slot", done: false },
            { id: "stp_d01c", text: "Submit the renewal form", done: false },
          ],
          notes: "Demo only. Use the public appointment portal and keep copies of every confirmation.",
          portalUrl: "https://example.com/appointments",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo02",
          title: "Rotate expired personal access token",
          category: "tech",
          dueDate: addDays(today, -5),
          reminderLeadDays: 7,
          recurrence: "quarterly",
          checklist: [
            { id: "stp_d02a", text: "Create a replacement token", done: false },
            { id: "stp_d02b", text: "Update local apps", done: false },
            { id: "stp_d02c", text: "Revoke the old token", done: false },
          ],
          notes: "Demo reminder. Never paste real tokens into this tracker.",
          portalUrl: "https://example.com/tokens",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo03",
          title: "Annual dental checkup",
          category: "health",
          dueDate: addDays(today, 3),
          reminderLeadDays: 14,
          recurrence: "yearly",
          checklist: [
            { id: "stp_d03a", text: "Confirm clinic hours", done: true },
            { id: "stp_d03b", text: "Bring insurance card", done: false },
          ],
          notes: "Demo appointment. Ask for a written follow-up if any treatment is recommended.",
          portalUrl: "https://example.com/clinic",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo04",
          title: "Replace national ID card",
          category: "bureaucracy",
          dueDate: addDays(today, 8),
          reminderLeadDays: 30,
          recurrence: "biennial",
          checklist: [
            { id: "stp_d04a", text: "Check photo requirements", done: false },
            { id: "stp_d04b", text: "Book a civic counter slot", done: false },
          ],
          notes: "Demo ID renewal. Keep the appointment confirmation with the rest of the packet.",
          portalUrl: "https://example.com/id-renewal",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo05",
          title: "Home insurance renewal",
          category: "finance",
          dueDate: addDays(today, 11),
          reminderLeadDays: 21,
          recurrence: "yearly",
          checklist: [
            { id: "stp_d05a", text: "Compare two quotes", done: false },
            { id: "stp_d05b", text: "Confirm coverage dates", done: false },
          ],
          notes: "Demo contract. Review the renewal notice before the due date.",
          portalUrl: "https://example.com/insurance",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo06",
          title: "Car inspection booking",
          category: "home",
          dueDate: addDays(today, 28),
          reminderLeadDays: 21,
          recurrence: "yearly",
          checklist: [
            { id: "stp_d06a", text: "Check inspection window", done: false },
            { id: "stp_d06b", text: "Book a weekday slot", done: false },
          ],
          notes: "Demo vehicle reminder. Keep the last inspection sheet in the glovebox.",
          portalUrl: "https://example.com/inspection",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo07",
          title: "Passport validity check",
          category: "bureaucracy",
          dueDate: addDays(today, 90),
          reminderLeadDays: 60,
          recurrence: "yearly",
          checklist: [
            { id: "stp_d07a", text: "Confirm remaining validity", done: false },
            { id: "stp_d07b", text: "Start renewal if under 12 months", done: false },
          ],
          notes: "Demo passport reminder. Many trips need extra validity beyond the travel dates.",
          portalUrl: "https://example.com/passport",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo08",
          title: "Streaming subscription review",
          category: "finance",
          dueDate: addDays(today, 18),
          reminderLeadDays: 7,
          recurrence: "monthly",
          checklist: [
            { id: "stp_d08a", text: "List active plans", done: false },
            { id: "stp_d08b", text: "Cancel unused extras", done: false },
          ],
          notes: "Demo subscription check. Keep only the plans used this month.",
          portalUrl: "https://example.com/subscriptions",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo09",
          title: "SSH key inventory",
          category: "tech",
          dueDate: addDays(today, 45),
          reminderLeadDays: 14,
          recurrence: "quarterly",
          checklist: [
            { id: "stp_d09a", text: "List machines and keys", done: false },
            { id: "stp_d09b", text: "Remove unused keys", done: false },
          ],
          notes: "Demo key hygiene. Record key names only, never private key material.",
          portalUrl: "https://example.com/keys",
          status: "open",
          history: [],
          updatedAt: stamp,
        },
        {
          id: "la_demo10",
          title: "Submit annual tax packet",
          category: "finance",
          dueDate: addDays(today, -20),
          reminderLeadDays: 30,
          recurrence: "none",
          checklist: [
            { id: "stp_d10a", text: "Collect statements", done: true },
            { id: "stp_d10b", text: "File the return", done: true },
          ],
          notes: "Demo completed filing. Keep the confirmation receipt with the year folder.",
          portalUrl: "https://example.com/tax",
          status: "completed",
          completedAt: addDays(today, -18) + "T16:20:00+00:00",
          lastCompletedOn: addDays(today, -18),
          history: [
            {
              completedOn: addDays(today, -18),
              dueDate: addDays(today, -20),
              at: addDays(today, -18) + "T16:20:00+00:00",
            },
          ],
          updatedAt: stamp,
        },
        {
          id: "la_demo11",
          title: "Boiler service visit",
          category: "home",
          dueDate: addDays(today, -40),
          reminderLeadDays: 14,
          recurrence: "none",
          checklist: [
            { id: "stp_d11a", text: "Book the technician", done: true },
            { id: "stp_d11b", text: "File the service report", done: true },
          ],
          notes: "Demo completed home visit.",
          portalUrl: "",
          status: "completed",
          completedAt: addDays(today, -38) + "T11:00:00+00:00",
          lastCompletedOn: addDays(today, -38),
          history: [
            {
              completedOn: addDays(today, -38),
              dueDate: addDays(today, -40),
              at: addDays(today, -38) + "T11:00:00+00:00",
            },
          ],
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
    DUE_SOON_DAYS: DUE_SOON_DAYS,
    CATEGORIES: CATEGORIES,
    CATEGORY_META: CATEGORY_META,
    RECURRENCES: RECURRENCES,
    RECURRENCE_META: RECURRENCE_META,
    BUCKETS: BUCKETS,
    BUCKET_META: BUCKET_META,
    SNOOZE_DAYS: SNOOZE_DAYS,
    LEAD_PRESETS: LEAD_PRESETS,
    lisbonDay: lisbonDay,
    lisbonNow: lisbonNow,
    parseDay: parseDay,
    isValidDay: isValidDay,
    addDays: addDays,
    addMonths: addMonths,
    daysBetween: daysBetween,
    generateId: generateId,
    normalizeCategory: normalizeCategory,
    normalizeRecurrence: normalizeRecurrence,
    normalizeLeadDays: normalizeLeadDays,
    normalizePortalUrl: normalizePortalUrl,
    normalizeItem: normalizeItem,
    normalizeDocument: normalizeDocument,
    emptyDocument: emptyDocument,
    daysUntil: daysUntil,
    countdownLabel: countdownLabel,
    bucketFor: bucketFor,
    inReminderWindow: inReminderWindow,
    formatShortDate: formatShortDate,
    categoryLabel: categoryLabel,
    recurrenceLabel: recurrenceLabel,
    checklistProgress: checklistProgress,
    filterItems: filterItems,
    groupByBucket: groupByBucket,
    computeStats: computeStats,
    addItem: addItem,
    updateItem: updateItem,
    toggleChecklistStep: toggleChecklistStep,
    nextDueAfterComplete: nextDueAfterComplete,
    completeItem: completeItem,
    reopenItem: reopenItem,
    snoozeItem: snoozeItem,
    softDeleteItem: softDeleteItem,
    restoreItem: restoreItem,
    mergeDocuments: mergeDocuments,
    syncSave: syncSave,
    createDemoDocument: createDemoDocument,
  };

  root.LifeAdminCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
