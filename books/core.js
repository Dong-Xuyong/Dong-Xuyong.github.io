/**
 * Books & Takeaways — core pure logic & data contract.
 * Syncs with Dong-Xuyong/progress-sync (`books.json`, schemaVersion: 1).
 * Zero DOM dependencies; runnable in both browser and Node (`node --test`).
 */
(function (root) {
  "use strict";

  var SCHEMA_VERSION = 1;
  var APP_ID = "books";
  var CACHE_KEY = "books-v1-cache";
  var DIRTY_KEY = "books-v1-dirty";
  var DEFAULT_YEARLY_GOAL = 24;
  var MAX_YEARLY_GOAL = 365;

  var STATUSES = ["reading", "finished", "want"];
  var STATUS_META = {
    reading: { id: "reading", label: "Reading" },
    finished: { id: "finished", label: "Finished" },
    want: { id: "want", label: "Want to Read" },
  };
  var SHELVES = ["reading", "finished", "want", "all"];
  var ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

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

  function clampInt(value, min, max, fallback) {
    var num = Math.round(Number(value));
    if (!isFinite(num)) return fallback;
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function optionalPositiveInt(value) {
    if (value == null || value === "") return null;
    var num = Math.round(Number(value));
    if (!isFinite(num) || num < 0) return null;
    return num;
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
    var key = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (
      key === "want-to-read" ||
      key === "want to read" ||
      key === "to-read" ||
      key === "to read" ||
      key === "wishlist" ||
      key === "toread"
    ) {
      return "want";
    }
    return STATUSES.indexOf(key) !== -1 ? key : "want";
  }

  function normalizeShelf(value) {
    var key = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (key === "want-to-read" || key === "to-read") return "want";
    return SHELVES.indexOf(key) !== -1 ? key : "all";
  }

  function normalizeRating(value) {
    if (value == null || value === "") return 0;
    var num = Math.round(Number(value));
    if (!isFinite(num) || num < 1) return 0;
    if (num > 5) return 5;
    return num;
  }

  function normalizeYearlyGoal(value) {
    var num = Math.round(Number(value));
    if (!isFinite(num) || num < 1) return DEFAULT_YEARLY_GOAL;
    if (num > MAX_YEARLY_GOAL) return MAX_YEARLY_GOAL;
    return num;
  }

  function normalizeTags(value) {
    var raw = [];
    var seen = Object.create(null);
    var out = [];
    if (Array.isArray(value)) raw = value;
    else if (typeof value === "string") raw = value.split(/[,#]/);
    raw.forEach(function (item) {
      var tag = cleanText(item, 32).toLowerCase();
      if (!tag || seen[tag]) return;
      seen[tag] = true;
      out.push(tag);
    });
    return out.slice(0, 12);
  }

  function progressOf(book) {
    var total = optionalPositiveInt(book && book.totalPages);
    var current = optionalPositiveInt(book && book.currentPage);
    var percent;
    if (book && book.status === "finished") {
      percent = 100;
      if (total && current == null) current = total;
      if (total && current != null && current > total) current = total;
      return {
        percent: 100,
        currentPage: current,
        totalPages: total,
        mode: total ? "pages" : "percent",
      };
    }
    if (total && total > 0 && current != null) {
      if (current > total) current = total;
      percent = Math.round((current / total) * 100);
      return {
        percent: clampInt(percent, 0, 100, 0),
        currentPage: current,
        totalPages: total,
        mode: "pages",
      };
    }
    percent = clampInt(book && book.progressPercent, 0, 100, 0);
    return {
      percent: percent,
      currentPage: current,
      totalPages: total,
      mode: "percent",
    };
  }

  function normalizeTakeaway(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    var text = cleanText(raw.text, 400);
    if (!id || !text) return null;
    var out = copyRecord(raw);
    out.id = id;
    out.text = text;
    out.updatedAt = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function normalizeQuote(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    var text = cleanText(raw.text, 500);
    if (!id || !text) return null;
    var out = copyRecord(raw);
    out.id = id;
    out.text = text;
    out.page = optionalPositiveInt(raw.page);
    if (out.page === 0) out.page = null;
    out.updatedAt = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function normalizeItemList(list, normalizeFn, fallbackStamp) {
    var seen = Object.create(null);
    var out = [];
    if (!Array.isArray(list)) return out;
    list.forEach(function (item) {
      var norm = normalizeFn(item, fallbackStamp);
      if (!norm || seen[norm.id]) return;
      seen[norm.id] = true;
      out.push(norm);
    });
    return out;
  }

  function normalizeBook(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    var out = copyRecord(raw);
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();
    var status = normalizeStatus(raw.status);
    var currentPage = optionalPositiveInt(raw.currentPage);
    var totalPages = optionalPositiveInt(raw.totalPages);
    if (totalPages === 0) totalPages = null;
    if (currentPage != null && totalPages && currentPage > totalPages) currentPage = totalPages;

    out.id = id;
    out.title = cleanText(raw.title, 180) || "Untitled";
    out.author = cleanText(raw.author, 120);
    out.status = status;
    out.rating = normalizeRating(raw.rating);
    out.currentPage = currentPage;
    out.totalPages = totalPages;
    out.progressPercent = progressOf({
      status: status,
      currentPage: currentPage,
      totalPages: totalPages,
      progressPercent: raw.progressPercent,
    }).percent;
    out.startedOn = isValidDay(raw.startedOn) ? raw.startedOn.trim() : null;
    out.finishedOn = isValidDay(raw.finishedOn) ? raw.finishedOn.trim() : null;
    out.tags = normalizeTags(raw.tags);
    out.takeaways = normalizeItemList(raw.takeaways, normalizeTakeaway, stamp);
    out.quotes = normalizeItemList(raw.quotes, normalizeQuote, stamp);
    out.updatedAt = stamp;
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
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
    var seen = Object.create(null);
    var books = [];

    if (Array.isArray(source.books)) {
      source.books.forEach(function (item) {
        var norm = normalizeBook(item, docStamp);
        if (!norm || seen[norm.id]) return;
        seen[norm.id] = true;
        books.push(norm);
      });
    }

    out.schemaVersion = SCHEMA_VERSION;
    out.updatedAt = docStamp;
    out.yearlyGoal = normalizeYearlyGoal(source.yearlyGoal);
    out.books = books;
    return out;
  }

  function emptyDocument(stamp) {
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: now,
      yearlyGoal: DEFAULT_YEARLY_GOAL,
      books: [],
    };
  }

  function cloneDoc(doc) {
    var out = copyRecord(doc);
    out.books = (doc.books || []).map(function (book) {
      var copy = copyRecord(book);
      copy.tags = (book.tags || []).slice();
      copy.takeaways = (book.takeaways || []).map(copyRecord);
      copy.quotes = (book.quotes || []).map(copyRecord);
      return copy;
    });
    return out;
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

  function mergeItemLists(localList, remoteList, normalizeFn, fallbackStamp) {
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

  function mergeBookPair(localBook, remoteBook, fallbackStamp) {
    var localMs = timestampMs(localBook.updatedAt);
    var remoteMs = timestampMs(remoteBook.updatedAt);
    var winner = localMs >= remoteMs ? localBook : remoteBook;
    var loser = localMs >= remoteMs ? remoteBook : localBook;
    var combined = copyRecord(loser);
    Object.keys(winner).forEach(function (key) {
      combined[key] = winner[key];
    });
    combined.takeaways = mergeItemLists(
      localBook.takeaways,
      remoteBook.takeaways,
      normalizeTakeaway,
      fallbackStamp
    );
    combined.quotes = mergeItemLists(localBook.quotes, remoteBook.quotes, normalizeQuote, fallbackStamp);
    if (winner.deleted !== true) delete combined.deleted;
    return normalizeBook(combined, fallbackStamp);
  }

  function mergeBooks(localList, remoteList, fallbackStamp) {
    var byId = Object.create(null);
    var order = [];

    (remoteList || []).forEach(function (item) {
      var norm = normalizeBook(item, fallbackStamp);
      if (!norm) return;
      if (!byId[norm.id]) order.push(norm.id);
      byId[norm.id] = byId[norm.id] ? mergeBookPair(norm, byId[norm.id], fallbackStamp) : norm;
    });

    (localList || []).forEach(function (item) {
      var norm = normalizeBook(item, fallbackStamp);
      if (!norm) return;
      if (!byId[norm.id]) {
        order.push(norm.id);
        byId[norm.id] = norm;
      } else {
        byId[norm.id] = mergeBookPair(norm, byId[norm.id], fallbackStamp);
      }
    });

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
      if (key === "books" || key === "schemaVersion" || key === "updatedAt" || key === "yearlyGoal") return;
      merged[key] = local[key];
    });

    var localMs = timestampMs(local.updatedAt);
    var remoteMs = timestampMs(remote.updatedAt);
    merged.yearlyGoal = normalizeYearlyGoal(localMs >= remoteMs ? local.yearlyGoal : remote.yearlyGoal);
    if (local.yearlyGoal == null && remote.yearlyGoal != null && localMs >= remoteMs) {
      merged.yearlyGoal = normalizeYearlyGoal(remote.yearlyGoal);
    }

    var bestStamp = now;
    if (remoteMs > timestampMs(bestStamp)) bestStamp = remote.updatedAt;
    if (localMs > timestampMs(bestStamp)) bestStamp = local.updatedAt;

    merged.schemaVersion = SCHEMA_VERSION;
    merged.updatedAt = bestStamp;
    merged.books = mergeBooks(local.books, remote.books, now);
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

  function findBook(doc, bookId) {
    var list = (doc && doc.books) || [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === bookId) return list[i];
    }
    return null;
  }

  function applyStatusDates(book, today) {
    if (book.status === "reading" && !book.startedOn) book.startedOn = today;
    if (book.status === "finished") {
      if (!book.startedOn) book.startedOn = today;
      if (!book.finishedOn) book.finishedOn = today;
      book.progressPercent = 100;
      if (book.totalPages) book.currentPage = book.totalPages;
    }
    return book;
  }

  function addBook(doc, input, opts) {
    opts = opts || {};
    var today = isValidDay(opts.today) ? opts.today : lisbonDay();
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var title = cleanText(input && input.title, 180);
    if (!title) throw new Error("Title is required");

    var book = normalizeBook(
      {
        id: opts.bookId || generateId("bk", existingIdsOf(next.books)),
        title: title,
        author: input && input.author,
        status: input && input.status ? input.status : "want",
        rating: input && input.rating,
        progressPercent: input && input.progressPercent,
        currentPage: input && input.currentPage,
        totalPages: input && input.totalPages,
        startedOn: input && input.startedOn,
        finishedOn: input && input.finishedOn,
        tags: input && input.tags,
        takeaways: [],
        quotes: [],
        updatedAt: now,
      },
      now
    );
    applyStatusDates(book, today);
    book = normalizeBook(book, now);
    next.books.push(book);
    next.updatedAt = now;
    return { doc: next, book: book };
  }

  function updateBook(doc, bookId, patch, opts) {
    opts = opts || {};
    var today = isValidDay(opts.today) ? opts.today : lisbonDay();
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var found = null;

    next.books = next.books.map(function (book) {
      if (book.id !== bookId) return book;
      var updated = copyRecord(book);
      updated.tags = (book.tags || []).slice();
      updated.takeaways = (book.takeaways || []).map(copyRecord);
      updated.quotes = (book.quotes || []).map(copyRecord);
      if (own(patch, "title")) {
        var nextTitle = cleanText(patch.title, 180);
        if (!nextTitle) throw new Error("Title is required");
        updated.title = nextTitle;
      }
      if (own(patch, "author")) updated.author = cleanText(patch.author, 120);
      if (own(patch, "status")) updated.status = normalizeStatus(patch.status);
      if (own(patch, "rating")) updated.rating = normalizeRating(patch.rating);
      if (own(patch, "progressPercent")) updated.progressPercent = clampInt(patch.progressPercent, 0, 100, 0);
      if (own(patch, "currentPage")) updated.currentPage = optionalPositiveInt(patch.currentPage);
      if (own(patch, "totalPages")) updated.totalPages = optionalPositiveInt(patch.totalPages);
      if (own(patch, "startedOn")) updated.startedOn = isValidDay(patch.startedOn) ? patch.startedOn.trim() : null;
      if (own(patch, "finishedOn")) updated.finishedOn = isValidDay(patch.finishedOn) ? patch.finishedOn.trim() : null;
      if (own(patch, "tags")) updated.tags = normalizeTags(patch.tags);
      applyStatusDates(updated, today);
      updated.updatedAt = now;
      found = normalizeBook(updated, now);
      return found;
    });

    if (!found) return { doc: base, book: null };
    next.updatedAt = now;
    return { doc: next, book: found };
  }

  function setYearlyGoal(doc, goal, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(normalizeDocument(doc, now));
    next.yearlyGoal = normalizeYearlyGoal(goal);
    next.updatedAt = now;
    return next;
  }

  function softDeleteBook(doc, bookId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(normalizeDocument(doc, now));
    var touched = false;
    next.books = next.books.map(function (book) {
      if (book.id !== bookId) return book;
      var updated = copyRecord(book);
      updated.deleted = true;
      updated.updatedAt = now;
      touched = true;
      return updated;
    });
    if (!touched) return next;
    next.updatedAt = now;
    return next;
  }

  function restoreBook(doc, bookId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var next = cloneDoc(normalizeDocument(doc, now));
    var touched = false;
    next.books = next.books.map(function (book) {
      if (book.id !== bookId) return book;
      var updated = copyRecord(book);
      delete updated.deleted;
      updated.updatedAt = now;
      touched = true;
      return updated;
    });
    if (!touched) return next;
    next.updatedAt = now;
    return next;
  }

  function mutateBookItems(doc, bookId, mutator, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var found = null;
    next.books = next.books.map(function (book) {
      if (book.id !== bookId || book.deleted === true) return book;
      var updated = copyRecord(book);
      updated.tags = (book.tags || []).slice();
      updated.takeaways = (book.takeaways || []).map(copyRecord);
      updated.quotes = (book.quotes || []).map(copyRecord);
      mutator(updated, now);
      updated.updatedAt = now;
      found = normalizeBook(updated, now);
      return found;
    });
    if (!found) return { doc: base, book: null };
    next.updatedAt = now;
    return { doc: next, book: found };
  }

  function addTakeaway(doc, bookId, text, opts) {
    opts = opts || {};
    var created = null;
    var result = mutateBookItems(
      doc,
      bookId,
      function (book, now) {
        var cleaned = cleanText(text, 400);
        if (!cleaned) throw new Error("Takeaway text is required");
        created = {
          id: opts.takeawayId || generateId("tk", existingIdsOf(book.takeaways)),
          text: cleaned,
          updatedAt: now,
        };
        book.takeaways.push(created);
      },
      opts
    );
    result.takeaway = created;
    return result;
  }

  function updateTakeaway(doc, bookId, takeawayId, text, opts) {
    return mutateBookItems(
      doc,
      bookId,
      function (book, now) {
        var cleaned = cleanText(text, 400);
        if (!cleaned) throw new Error("Takeaway text is required");
        book.takeaways = book.takeaways.map(function (item) {
          if (item.id !== takeawayId) return item;
          var updated = copyRecord(item);
          updated.text = cleaned;
          updated.updatedAt = now;
          delete updated.deleted;
          return updated;
        });
      },
      opts
    );
  }

  function deleteTakeaway(doc, bookId, takeawayId, opts) {
    return mutateBookItems(
      doc,
      bookId,
      function (book, now) {
        book.takeaways = book.takeaways.map(function (item) {
          if (item.id !== takeawayId) return item;
          var updated = copyRecord(item);
          updated.deleted = true;
          updated.updatedAt = now;
          return updated;
        });
      },
      opts
    );
  }

  function activeTakeaways(book) {
    return ((book && book.takeaways) || []).filter(function (item) {
      return item && item.deleted !== true;
    });
  }

  function activeQuotes(book) {
    return ((book && book.quotes) || []).filter(function (item) {
      return item && item.deleted !== true;
    });
  }

  function moveTakeaway(doc, bookId, takeawayId, direction, opts) {
    return mutateBookItems(
      doc,
      bookId,
      function (book, now) {
        var live = activeTakeaways(book);
        var idx = -1;
        var i;
        for (i = 0; i < live.length; i++) {
          if (live[i].id === takeawayId) idx = i;
        }
        if (idx === -1) return;
        var nextIdx = idx + (direction < 0 ? -1 : 1);
        if (nextIdx < 0 || nextIdx >= live.length) return;
        var swap = live[idx];
        live[idx] = live[nextIdx];
        live[nextIdx] = swap;
        var deleted = book.takeaways.filter(function (item) {
          return item && item.deleted === true;
        });
        book.takeaways = live.concat(deleted);
        book.takeaways.forEach(function (item) {
          if (item.id === takeawayId || item.id === live[idx].id) item.updatedAt = now;
        });
      },
      opts
    );
  }

  function reorderTakeaways(doc, bookId, orderedIds, opts) {
    return mutateBookItems(
      doc,
      bookId,
      function (book) {
        var byId = Object.create(null);
        var used = Object.create(null);
        var next = [];
        book.takeaways.forEach(function (item) {
          byId[item.id] = item;
        });
        (orderedIds || []).forEach(function (id) {
          if (byId[id] && byId[id].deleted !== true && !used[id]) {
            next.push(byId[id]);
            used[id] = true;
          }
        });
        book.takeaways.forEach(function (item) {
          if (!used[item.id]) next.push(item);
        });
        book.takeaways = next;
      },
      opts
    );
  }

  function addQuote(doc, bookId, input, opts) {
    opts = opts || {};
    var created = null;
    var payload = typeof input === "string" ? { text: input } : input || {};
    var result = mutateBookItems(
      doc,
      bookId,
      function (book, now) {
        var cleaned = cleanText(payload.text, 500);
        if (!cleaned) throw new Error("Quote text is required");
        created = {
          id: opts.quoteId || generateId("qt", existingIdsOf(book.quotes)),
          text: cleaned,
          page: optionalPositiveInt(payload.page),
          updatedAt: now,
        };
        if (created.page === 0) created.page = null;
        book.quotes.push(created);
      },
      opts
    );
    result.quote = created;
    return result;
  }

  function updateQuote(doc, bookId, quoteId, patch, opts) {
    var payload = typeof patch === "string" ? { text: patch } : patch || {};
    return mutateBookItems(
      doc,
      bookId,
      function (book, now) {
        book.quotes = book.quotes.map(function (item) {
          if (item.id !== quoteId) return item;
          var updated = copyRecord(item);
          if (own(payload, "text")) {
            var cleaned = cleanText(payload.text, 500);
            if (!cleaned) throw new Error("Quote text is required");
            updated.text = cleaned;
          }
          if (own(payload, "page")) {
            updated.page = optionalPositiveInt(payload.page);
            if (updated.page === 0) updated.page = null;
          }
          updated.updatedAt = now;
          delete updated.deleted;
          return updated;
        });
      },
      opts
    );
  }

  function deleteQuote(doc, bookId, quoteId, opts) {
    return mutateBookItems(
      doc,
      bookId,
      function (book, now) {
        book.quotes = book.quotes.map(function (item) {
          if (item.id !== quoteId) return item;
          var updated = copyRecord(item);
          updated.deleted = true;
          updated.updatedAt = now;
          return updated;
        });
      },
      opts
    );
  }

  function activeBooks(doc) {
    return ((doc && doc.books) || []).filter(function (book) {
      return book && book.deleted !== true;
    });
  }

  function bookHaystack(book) {
    var parts = [book.title, book.author, (book.tags || []).join(" ")];
    activeTakeaways(book).forEach(function (item) {
      parts.push(item.text);
    });
    activeQuotes(book).forEach(function (item) {
      parts.push(item.text);
    });
    return normalizeSearch(parts.join(" "));
  }

  function matchesQuery(book, query) {
    var q = normalizeSearch(cleanText(query || ""));
    if (!q) return true;
    return bookHaystack(book).indexOf(q) !== -1;
  }

  function sortBooks(list) {
    var statusRank = { reading: 0, want: 1, finished: 2 };
    return list.slice().sort(function (a, b) {
      var sa = statusRank[a.status] != null ? statusRank[a.status] : 9;
      var sb = statusRank[b.status] != null ? statusRank[b.status] : 9;
      if (sa !== sb) return sa - sb;
      if (a.status === "reading") {
        var pa = progressOf(a).percent;
        var pb = progressOf(b).percent;
        if (pa !== pb) return pb - pa;
      }
      if (a.status === "finished") {
        var fa = a.finishedOn || "";
        var fb = b.finishedOn || "";
        if (fa !== fb) return fa > fb ? -1 : 1;
      }
      return a.title.localeCompare(b.title);
    });
  }

  function filterBooks(doc, filters) {
    filters = filters || {};
    var shelf = normalizeShelf(filters.shelf || "all");
    var query = filters.query || "";
    var books = activeBooks(doc).filter(function (book) {
      if (shelf !== "all" && book.status !== shelf) return false;
      return matchesQuery(book, query);
    });
    return sortBooks(books);
  }

  function takeawayFeed(doc, query) {
    var q = normalizeSearch(cleanText(query || ""));
    var feed = [];
    activeBooks(doc).forEach(function (book) {
      activeTakeaways(book).forEach(function (item, index) {
        var hay = normalizeSearch([item.text, book.title, book.author, (book.tags || []).join(" ")].join(" "));
        if (q && hay.indexOf(q) === -1) return;
        feed.push({
          kind: "takeaway",
          id: item.id,
          text: item.text,
          order: index,
          bookId: book.id,
          title: book.title,
          author: book.author,
          status: book.status,
          tags: book.tags.slice(),
        });
      });
      activeQuotes(book).forEach(function (item) {
        var hay = normalizeSearch([item.text, book.title, book.author, (book.tags || []).join(" ")].join(" "));
        if (q && hay.indexOf(q) === -1) return;
        feed.push({
          kind: "quote",
          id: item.id,
          text: item.text,
          page: item.page,
          bookId: book.id,
          title: book.title,
          author: book.author,
          status: book.status,
          tags: book.tags.slice(),
        });
      });
    });
    return feed;
  }

  function collectTakeaways(doc, opts) {
    opts = opts || {};
    var preferFinished = opts.preferFinished !== false;
    var finished = [];
    var rest = [];
    activeBooks(doc).forEach(function (book) {
      activeTakeaways(book).forEach(function (item) {
        var entry = {
          kind: "takeaway",
          id: item.id,
          text: item.text,
          bookId: book.id,
          title: book.title,
          author: book.author,
          status: book.status,
        };
        if (book.status === "finished") finished.push(entry);
        else rest.push(entry);
      });
    });
    if (preferFinished && finished.length) return finished;
    return finished.concat(rest);
  }

  function pickRandomTakeaway(doc, rng, opts) {
    var pool = collectTakeaways(doc, opts);
    var rand = typeof rng === "function" ? rng : Math.random;
    if (!pool.length) return null;
    var idx = Math.floor(rand() * pool.length);
    if (idx < 0) idx = 0;
    if (idx >= pool.length) idx = pool.length - 1;
    return pool[idx];
  }

  function finishedInYear(book, year) {
    if (!book || book.status !== "finished") return false;
    if (book.finishedOn) return book.finishedOn.slice(0, 4) === String(year);
    if (book.updatedAt) return String(book.updatedAt).slice(0, 4) === String(year);
    return false;
  }

  function computeStats(doc, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var year = today.slice(0, 4);
    var books = activeBooks(doc);
    var counts = { all: books.length, reading: 0, finished: 0, want: 0 };
    var takeawayCount = 0;
    var quoteCount = 0;
    var finishedThisYear = 0;
    var readingProgressSum = 0;

    books.forEach(function (book) {
      if (own(counts, book.status)) counts[book.status] += 1;
      takeawayCount += activeTakeaways(book).length;
      quoteCount += activeQuotes(book).length;
      if (finishedInYear(book, year)) finishedThisYear += 1;
      if (book.status === "reading") readingProgressSum += progressOf(book).percent;
    });

    var goal = normalizeYearlyGoal(doc && doc.yearlyGoal);
    var goalPercent = goal > 0 ? Math.min(100, Math.round((finishedThisYear / goal) * 100)) : 0;

    return {
      today: today,
      year: year,
      yearlyGoal: goal,
      finishedThisYear: finishedThisYear,
      goalPercent: goalPercent,
      takeawayCount: takeawayCount,
      quoteCount: quoteCount,
      readingCount: counts.reading,
      finishedCount: counts.finished,
      wantCount: counts.want,
      totalActive: counts.all,
      shelfCounts: counts,
      averageReadingProgress: counts.reading ? Math.round(readingProgressSum / counts.reading) : 0,
    };
  }

  function statusLabel(status) {
    return STATUS_META[status] ? STATUS_META[status].label : "Want to Read";
  }

  function initialsOf(title) {
    var parts = cleanText(title).split(" ").filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }

  function addDays(dayStr, delta) {
    var d = parseDay(dayStr);
    if (!d) return null;
    d.setUTCDate(d.getUTCDate() + Math.trunc(Number(delta) || 0));
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }

  /**
   * Clean fictional preview fixtures for demo mode (no GitHub PAT).
   * Original titles, takeaways, and quotes — no copyrighted excerpts.
   */
  function createDemoDocument(todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var stamp = today + "T09:00:00+00:00";
    var year = today.slice(0, 4);
    function finishedOnOrToday(preferred, fallbackDelta) {
      if (preferred <= today && preferred.slice(0, 4) === year) return preferred;
      var earlier = addDays(today, fallbackDelta);
      if (earlier && earlier.slice(0, 4) === year && earlier <= today) return earlier;
      return today;
    }
    var finishedA = finishedOnOrToday(year + "-02-18", -40);
    var finishedB = finishedOnOrToday(year + "-05-09", -22);
    var finishedC = finishedOnOrToday(year + "-09-21", -8);

    var raw = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: stamp,
      yearlyGoal: 12,
      books: [
        {
          id: "bk_quiet1",
          title: "The Quiet Architecture",
          author: "Mira Solenne",
          status: "reading",
          rating: 0,
          currentPage: 186,
          totalPages: 312,
          startedOn: addDays(today, -18),
          finishedOn: null,
          tags: ["systems", "craft"],
          takeaways: [
            {
              id: "tk_quiet1",
              text: "Name the constraint before proposing the design; most rework is an unnamed limit.",
              updatedAt: stamp,
            },
            {
              id: "tk_quiet2",
              text: "Keep a one-page decision log so later you can see why a trade-off felt obvious.",
              updatedAt: stamp,
            },
            {
              id: "tk_quiet3",
              text: "Review the seams first: interfaces fail more often than the internals.",
              updatedAt: stamp,
            },
          ],
          quotes: [
            {
              id: "qt_quiet1",
              text: "A calm system is one whose next change is obvious.",
              page: 42,
              updatedAt: stamp,
            },
          ],
          updatedAt: stamp,
        },
        {
          id: "bk_harbor2",
          title: "Harbor Notes",
          author: "Julian Park",
          status: "finished",
          rating: 5,
          currentPage: 248,
          totalPages: 248,
          startedOn: addDays(finishedA, -21),
          finishedOn: finishedA,
          tags: ["writing", "attention"],
          takeaways: [
            {
              id: "tk_harb1",
              text: "Write the sentence you wish the meeting had ended on, then work backward.",
              updatedAt: stamp,
            },
            {
              id: "tk_harb2",
              text: "Cut the second example unless it changes the decision.",
              updatedAt: stamp,
            },
            {
              id: "tk_harb3",
              text: "Read yesterday's paragraph aloud before adding today's.",
              updatedAt: stamp,
            },
          ],
          quotes: [
            {
              id: "qt_harb1",
              text: "Clarity is a kindness you can practice in public.",
              page: 17,
              updatedAt: stamp,
            },
            {
              id: "qt_harb2",
              text: "Leave a margin wide enough for the next reader.",
              page: 203,
              updatedAt: stamp,
            },
          ],
          updatedAt: stamp,
        },
        {
          id: "bk_slowd3",
          title: "Field Guide to Slow Decisions",
          author: "Ada Chen",
          status: "finished",
          rating: 4,
          currentPage: 276,
          totalPages: 276,
          startedOn: addDays(finishedB, -30),
          finishedOn: finishedB,
          tags: ["judgment", "career"],
          takeaways: [
            {
              id: "tk_slow1",
              text: "Separate reversible choices from irreversible ones before you gather more data.",
              updatedAt: stamp,
            },
            {
              id: "tk_slow2",
              text: "Ask what would have to be true for the opposite option to win.",
              updatedAt: stamp,
            },
            {
              id: "tk_slow3",
              text: "Sleep on a high-stakes yes; decide a low-stakes no the same day.",
              updatedAt: stamp,
            },
          ],
          quotes: [
            {
              id: "qt_slow1",
              text: "Speed is useful after the question is honest.",
              page: 88,
              updatedAt: stamp,
            },
          ],
          updatedAt: stamp,
        },
        {
          id: "bk_maps04",
          title: "Maps of Attention",
          author: "Noah Ellis",
          status: "want",
          rating: 0,
          progressPercent: 0,
          currentPage: null,
          totalPages: 320,
          startedOn: null,
          finishedOn: null,
          tags: ["focus", "habits"],
          takeaways: [],
          quotes: [],
          updatedAt: stamp,
        },
        {
          id: "bk_light5",
          title: "The Last Lighthouse Ledger",
          author: "Clara Voss",
          status: "reading",
          rating: 0,
          progressPercent: 34,
          currentPage: null,
          totalPages: null,
          startedOn: addDays(today, -6),
          finishedOn: null,
          tags: ["fiction", "memory"],
          takeaways: [
            {
              id: "tk_lght1",
              text: "Keep a running list of images that stayed with you; they are the book's real index.",
              updatedAt: stamp,
            },
          ],
          quotes: [
            {
              id: "qt_lght1",
              text: "The light did not hurry the ships; it only told the truth about the rocks.",
              page: 61,
              updatedAt: stamp,
            },
          ],
          updatedAt: stamp,
        },
        {
          id: "bk_ritu06",
          title: "Small Rituals, Large Years",
          author: "Priya Raman",
          status: "finished",
          rating: 5,
          currentPage: 198,
          totalPages: 198,
          startedOn: addDays(finishedC, -16),
          finishedOn: finishedC,
          tags: ["habits", "life"],
          takeaways: [
            {
              id: "tk_ritu1",
              text: "Attach a new habit to a ritual you already keep, not to a burst of motivation.",
              updatedAt: stamp,
            },
            {
              id: "tk_ritu2",
              text: "Review the week on Sunday with three lines: kept, skipped, next.",
              updatedAt: stamp,
            },
          ],
          quotes: [
            {
              id: "qt_ritu1",
              text: "A year is mostly Tuesdays. Design those.",
              page: 12,
              updatedAt: stamp,
            },
          ],
          updatedAt: stamp,
        },
        {
          id: "bk_eval07",
          title: "Measuring What Matters Twice",
          author: "Owen Hale",
          status: "want",
          rating: 0,
          progressPercent: 0,
          totalPages: 264,
          tags: ["evals", "systems"],
          takeaways: [],
          quotes: [],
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
    DEFAULT_YEARLY_GOAL: DEFAULT_YEARLY_GOAL,
    STATUSES: STATUSES,
    STATUS_META: STATUS_META,
    SHELVES: SHELVES,
    lisbonDay: lisbonDay,
    lisbonNow: lisbonNow,
    parseDay: parseDay,
    isValidDay: isValidDay,
    generateId: generateId,
    normalizeStatus: normalizeStatus,
    normalizeShelf: normalizeShelf,
    normalizeRating: normalizeRating,
    normalizeYearlyGoal: normalizeYearlyGoal,
    normalizeTags: normalizeTags,
    progressOf: progressOf,
    normalizeTakeaway: normalizeTakeaway,
    normalizeQuote: normalizeQuote,
    normalizeBook: normalizeBook,
    normalizeDocument: normalizeDocument,
    emptyDocument: emptyDocument,
    mergeDocuments: mergeDocuments,
    syncSave: syncSave,
    addBook: addBook,
    updateBook: updateBook,
    setYearlyGoal: setYearlyGoal,
    softDeleteBook: softDeleteBook,
    restoreBook: restoreBook,
    addTakeaway: addTakeaway,
    updateTakeaway: updateTakeaway,
    deleteTakeaway: deleteTakeaway,
    moveTakeaway: moveTakeaway,
    reorderTakeaways: reorderTakeaways,
    addQuote: addQuote,
    updateQuote: updateQuote,
    deleteQuote: deleteQuote,
    activeBooks: activeBooks,
    activeTakeaways: activeTakeaways,
    activeQuotes: activeQuotes,
    filterBooks: filterBooks,
    takeawayFeed: takeawayFeed,
    collectTakeaways: collectTakeaways,
    pickRandomTakeaway: pickRandomTakeaway,
    computeStats: computeStats,
    statusLabel: statusLabel,
    initialsOf: initialsOf,
    createDemoDocument: createDemoDocument,
    findBook: findBook,
  };

  root.BooksCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
