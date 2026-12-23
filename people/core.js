/**
 * People (Personal CRM) — core pure logic & data contract.
 * Syncs with Dong-Xuyong/progress-sync (`people.json`, schemaVersion: 1).
 * Zero DOM dependencies; runnable in both browser and Node (`node --test`).
 */
(function (root) {
  "use strict";

  var SCHEMA_VERSION = 1;
  var CACHE_KEY = "people-v1-cache";
  var DIRTY_KEY = "people-v1-dirty";
  var BIRTHDAY_WINDOW_DAYS = 14;

  var CATEGORIES = ["family", "friends", "new", "career"];
  var CATEGORY_META = {
    family: { id: "family", label: "Family", defaultCadence: 10 },
    friends: { id: "friends", label: "Friends", defaultCadence: 21 },
    new: { id: "new", label: "New", defaultCadence: 14 },
    career: { id: "career", label: "Career", defaultCadence: 45 },
  };

  var INTERACTION_KINDS = ["catchup", "hangout", "call", "message", "met"];
  var KIND_META = {
    catchup: { id: "catchup", label: "Catch-up" },
    hangout: { id: "hangout", label: "Hangout" },
    call: { id: "call", label: "Call" },
    message: { id: "message", label: "Message" },
    met: { id: "met", label: "Met" },
  };

  var CADENCE_PRESETS = [7, 10, 14, 21, 30, 45, 60, 90];
  var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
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

  function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  function normalizeBirthday(value) {
    var match;
    var m;
    var d;
    if (typeof value !== "string") return null;
    match = /^(\d{1,2})-(\d{1,2})$/.exec(value.trim());
    if (!match) return null;
    m = +match[1];
    d = +match[2];
    if (m < 1 || m > 12) return null;
    if (d < 1 || d > MONTH_DAYS[m - 1]) return null;
    return pad2(m) + "-" + pad2(d);
  }

  function isValidBirthday(value) {
    return normalizeBirthday(value) !== null;
  }

  function birthdayDateInYear(mmdd, year) {
    var norm = normalizeBirthday(mmdd);
    if (!norm) return null;
    var parts = norm.split("-");
    var month = +parts[0];
    var day = +parts[1];
    if (month === 2 && day === 29 && !isLeapYear(year)) {
      day = 28;
    }
    return new Date(Date.UTC(year, month - 1, day));
  }

  function daysUntilBirthday(mmdd, todayDay) {
    var today = parseDay(todayDay || lisbonDay());
    var norm = normalizeBirthday(mmdd);
    if (!today || !norm) return null;
    var year = today.getUTCFullYear();
    var target = birthdayDateInYear(norm, year);
    var diff = Math.round((target.getTime() - today.getTime()) / 86400000);
    if (diff < 0) {
      target = birthdayDateInYear(norm, year + 1);
      diff = Math.round((target.getTime() - today.getTime()) / 86400000);
    }
    return diff;
  }

  function formatBirthday(mmdd) {
    var norm = normalizeBirthday(mmdd);
    if (!norm) return "";
    var parts = norm.split("-");
    return MONTHS_SHORT[+parts[0] - 1] + " " + +parts[1];
  }

  function formatShortDate(dayStr, todayDay) {
    var d = parseDay(dayStr);
    var today = parseDay(todayDay || lisbonDay());
    if (!d) return "";
    if (today) {
      var diff = Math.round((today.getTime() - d.getTime()) / 86400000);
      if (diff === 0) return "Today";
      if (diff === 1) return "Yesterday";
      if (d.getUTCFullYear() === today.getUTCFullYear()) {
        return d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()];
      }
    }
    return d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()] + " " + d.getUTCFullYear();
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

  function defaultCadenceFor(category) {
    var meta = CATEGORY_META[category];
    return meta ? meta.defaultCadence : 21;
  }

  function normalizeCategory(value) {
    var key = typeof value === "string" ? value.trim().toLowerCase() : "";
    return CATEGORIES.indexOf(key) !== -1 ? key : "friends";
  }

  function normalizeKind(value) {
    var key = typeof value === "string" ? value.trim().toLowerCase() : "";
    return INTERACTION_KINDS.indexOf(key) !== -1 ? key : "catchup";
  }

  function normalizeCadence(value, category) {
    var num = Math.round(Number(value));
    if (!isFinite(num) || num < 1) return defaultCadenceFor(category);
    if (num > 365) return 365;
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

  function normalizePerson(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    var out = copyRecord(raw);
    var category = normalizeCategory(raw.category);
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();

    out.id = id;
    out.name = cleanText(raw.name, 120) || "Unnamed";
    out.category = category;
    out.cadenceDays = normalizeCadence(raw.cadenceDays, category);
    out.lastTalked = isValidDay(raw.lastTalked) ? raw.lastTalked.trim() : null;
    out.metOn = isValidDay(raw.metOn) ? raw.metOn.trim() : null;
    out.birthday = normalizeBirthday(raw.birthday);
    out.whereMet = cleanText(raw.whereMet, 160);
    out.context = cleanText(raw.context, 280);
    out.pinned = !!raw.pinned;
    out.updatedAt = stamp;
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function normalizeInteraction(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    var personId = typeof raw.personId === "string" ? raw.personId.trim() : "";
    if (!id || !personId) return null;
    var date = isValidDay(raw.date) ? raw.date.trim() : null;
    if (!date) return null;
    var out = copyRecord(raw);
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();

    out.id = id;
    out.personId = personId;
    out.date = date;
    out.kind = normalizeKind(raw.kind);
    out.note = cleanText(raw.note, 280);
    out.updatedAt = stamp;
    if (raw.deleted === true) out.deleted = true;
    else delete out.deleted;
    return out;
  }

  function recomputeLastTalked(people, interactions) {
    var hasAnyInteraction = Object.create(null);
    var latestByPerson = Object.create(null);

    (interactions || []).forEach(function (item) {
      if (!item || !item.personId) return;
      hasAnyInteraction[item.personId] = true;
      if (item.deleted === true) return;
      if (!isValidDay(item.date)) return;
      if (!latestByPerson[item.personId] || item.date > latestByPerson[item.personId]) {
        latestByPerson[item.personId] = item.date;
      }
    });

    return (people || []).map(function (person) {
      var copy = copyRecord(person);
      if (hasAnyInteraction[copy.id]) {
        copy.lastTalked = latestByPerson[copy.id] || null;
      } else {
        copy.lastTalked = isValidDay(copy.lastTalked) ? copy.lastTalked : null;
      }
      return copy;
    });
  }

  function normalizeDocument(raw, stamp) {
    var source = isRecord(raw) ? raw : {};
    var out = copyRecord(source);
    var docStamp = validTimestamp(source.updatedAt)
      ? source.updatedAt
      : validTimestamp(stamp)
        ? stamp
        : lisbonNow();
    var seenPeople = Object.create(null);
    var seenInteractions = Object.create(null);
    var people = [];
    var interactions = [];

    if (Array.isArray(source.people)) {
      source.people.forEach(function (item) {
        var norm = normalizePerson(item, docStamp);
        if (!norm || seenPeople[norm.id]) return;
        seenPeople[norm.id] = true;
        people.push(norm);
      });
    }

    if (Array.isArray(source.interactions)) {
      source.interactions.forEach(function (item) {
        var norm = normalizeInteraction(item, docStamp);
        if (!norm || seenInteractions[norm.id]) return;
        seenInteractions[norm.id] = true;
        interactions.push(norm);
      });
    }

    out.schemaVersion = SCHEMA_VERSION;
    out.updatedAt = docStamp;
    out.people = recomputeLastTalked(people, interactions);
    out.interactions = interactions;
    return out;
  }

  function emptyDocument(stamp) {
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: now,
      people: [],
      interactions: [],
    };
  }

  function mergeRecordPair(localRec, remoteRec, normalizeFn, fallbackStamp) {
    var localMs = timestampMs(localRec.updatedAt);
    var remoteMs = timestampMs(remoteRec.updatedAt);
    var winner = localMs >= remoteMs ? localRec : remoteRec;
    var loser = localMs >= remoteMs ? remoteRec : localRec;

    // Start from loser so unknown keys from either side are preserved,
    // then overlay winner so newer known & unknown keys take precedence.
    var combined = copyRecord(loser);
    Object.keys(winner).forEach(function (key) {
      combined[key] = winner[key];
    });
    if (winner.deleted !== true) {
      delete combined.deleted;
    }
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

  function mergeDocuments(localRaw, remoteRaw, stamp) {
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    if (!isRecord(remoteRaw)) {
      var single = normalizeDocument(localRaw, now);
      single.updatedAt = now;
      return single;
    }
    var local = isRecord(localRaw) ? localRaw : {};
    var remote = remoteRaw;

    // Preserve unknown top-level keys from both sides (local overlays remote).
    var merged = copyRecord(remote);
    Object.keys(local).forEach(function (key) {
      if (key === "people" || key === "interactions" || key === "schemaVersion" || key === "updatedAt") return;
      merged[key] = local[key];
    });

    var mergedPeople = mergeRecordLists(local.people, remote.people, normalizePerson, now);
    var mergedInteractions = mergeRecordLists(local.interactions, remote.interactions, normalizeInteraction, now);

    var bestStamp = now;
    if (timestampMs(remote.updatedAt) > timestampMs(bestStamp)) bestStamp = remote.updatedAt;
    if (timestampMs(local.updatedAt) > timestampMs(bestStamp)) bestStamp = local.updatedAt;

    merged.schemaVersion = SCHEMA_VERSION;
    merged.updatedAt = bestStamp;
    merged.people = recomputeLastTalked(mergedPeople, mergedInteractions);
    merged.interactions = mergedInteractions;
    return merged;
  }

  function syncSave(ghSync, cfg, localDoc, stamp) {
    if (!ghSync || typeof ghSync.updateJson !== "function") {
      return Promise.reject(new Error("GhSync.updateJson unavailable"));
    }
    var saveStamp = validTimestamp(stamp) ? stamp : lisbonNow();
    return ghSync.updateJson(cfg, "people", function (latest) {
      var merged = mergeDocuments(localDoc, latest, saveStamp);
      merged.updatedAt = saveStamp;
      return merged;
    });
  }

  function existingIdsOf(list) {
    var map = Object.create(null);
    (list || []).forEach(function (item) {
      if (item && item.id) map[item.id] = true;
    });
    return map;
  }

  function cloneDoc(doc) {
    var out = copyRecord(doc);
    out.people = (doc.people || []).map(copyRecord);
    out.interactions = (doc.interactions || []).map(copyRecord);
    return out;
  }

  function addNewPerson(doc, input, opts) {
    opts = opts || {};
    var today = isValidDay(opts.today) ? opts.today : lisbonDay();
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);

    var name = cleanText(input && input.name, 120);
    if (!name) throw new Error("Name is required");

    var category = normalizeCategory(input && input.category ? input.category : "new");
    var cadenceDays = normalizeCadence(input && input.cadenceDays, category);
    var whereMet = cleanText(input && input.whereMet, 160);
    var context = cleanText(input && input.context, 280);
    var birthday = normalizeBirthday(input && input.birthday);
    var metOn = isValidDay(input && input.metOn) ? input.metOn.trim() : today;
    var pinned = !!(input && input.pinned);

    var personId = opts.personId || generateId("ppl", existingIdsOf(next.people));
    var interactionId = opts.interactionId || generateId("int", existingIdsOf(next.interactions));

    var person = {
      id: personId,
      name: name,
      category: category,
      cadenceDays: cadenceDays,
      lastTalked: metOn,
      metOn: metOn,
      birthday: birthday,
      whereMet: whereMet,
      context: context,
      pinned: pinned,
      updatedAt: now,
    };

    var metNote = cleanText(
      input && input.metNote != null
        ? input.metNote
        : whereMet
          ? "Met at " + whereMet
          : context || "First met",
      280
    );

    var interaction = {
      id: interactionId,
      personId: personId,
      date: metOn,
      kind: "met",
      note: metNote,
      updatedAt: now,
    };

    next.people.push(person);
    next.interactions.push(interaction);
    next.people = recomputeLastTalked(next.people, next.interactions);
    next.updatedAt = now;

    return {
      doc: next,
      person: next.people[next.people.length - 1],
      interaction: interaction,
    };
  }

  function updatePerson(doc, personId, patch, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var found = null;

    next.people = next.people.map(function (person) {
      if (person.id !== personId) return person;
      var updated = copyRecord(person);
      var nextCategory = own(patch, "category") ? normalizeCategory(patch.category) : updated.category;
      if (own(patch, "name")) {
        var nextName = cleanText(patch.name, 120);
        if (!nextName) throw new Error("Name is required");
        updated.name = nextName;
      }
      updated.category = nextCategory;
      if (own(patch, "cadenceDays")) {
        updated.cadenceDays = normalizeCadence(patch.cadenceDays, nextCategory);
      }
      if (own(patch, "whereMet")) updated.whereMet = cleanText(patch.whereMet, 160);
      if (own(patch, "context")) updated.context = cleanText(patch.context, 280);
      if (own(patch, "birthday")) updated.birthday = normalizeBirthday(patch.birthday);
      if (own(patch, "metOn")) updated.metOn = isValidDay(patch.metOn) ? patch.metOn.trim() : null;
      if (own(patch, "pinned")) updated.pinned = !!patch.pinned;
      updated.updatedAt = now;
      found = updated;
      return updated;
    });

    if (!found) return { doc: base, person: null };
    next.updatedAt = now;
    return { doc: next, person: found };
  }

  function togglePin(doc, personId, opts) {
    var people = (doc && doc.people) || [];
    var current = null;
    for (var i = 0; i < people.length; i++) {
      if (people[i] && people[i].id === personId) {
        current = people[i];
        break;
      }
    }
    if (!current) return { doc: normalizeDocument(doc), person: null };
    return updatePerson(doc, personId, { pinned: !current.pinned }, opts);
  }

  function softDeletePerson(doc, personId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var touched = false;

    next.people = next.people.map(function (person) {
      if (person.id !== personId) return person;
      var updated = copyRecord(person);
      updated.deleted = true;
      updated.updatedAt = now;
      touched = true;
      return updated;
    });

    if (!touched) return base;
    next.updatedAt = now;
    return next;
  }

  function restorePerson(doc, personId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var touched = false;

    next.people = next.people.map(function (person) {
      if (person.id !== personId) return person;
      var updated = copyRecord(person);
      delete updated.deleted;
      updated.updatedAt = now;
      touched = true;
      return updated;
    });

    if (!touched) return base;
    next.updatedAt = now;
    return next;
  }

  function logCatchUp(doc, input, opts) {
    opts = opts || {};
    var today = isValidDay(opts.today) ? opts.today : lisbonDay();
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);

    var personId = input && typeof input.personId === "string" ? input.personId.trim() : "";
    var targetPerson = null;
    for (var i = 0; i < next.people.length; i++) {
      if (next.people[i].id === personId && next.people[i].deleted !== true) {
        targetPerson = next.people[i];
        break;
      }
    }
    if (!targetPerson) throw new Error("Person not found");

    var date = isValidDay(input && input.date) ? input.date.trim() : today;
    var kind = normalizeKind(input && input.kind ? input.kind : "catchup");
    var note = cleanText(input && input.note, 280);
    var interactionId = opts.interactionId || generateId("int", existingIdsOf(next.interactions));

    var interaction = {
      id: interactionId,
      personId: personId,
      date: date,
      kind: kind,
      note: note,
      updatedAt: now,
    };

    next.interactions.push(interaction);
    var prevLastTalked = targetPerson.lastTalked;
    next.people = recomputeLastTalked(next.people, next.interactions);

    next.people = next.people.map(function (person) {
      if (person.id !== personId) return person;
      if (person.lastTalked !== prevLastTalked) {
        var updated = copyRecord(person);
        updated.updatedAt = now;
        return updated;
      }
      return person;
    });
    next.updatedAt = now;

    return { doc: next, interaction: interaction };
  }

  function updateInteractionNote(doc, interactionId, note, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var touched = false;

    next.interactions = next.interactions.map(function (item) {
      if (item.id !== interactionId) return item;
      var updated = copyRecord(item);
      updated.note = cleanText(note, 280);
      updated.updatedAt = now;
      touched = true;
      return updated;
    });

    if (!touched) return base;
    next.updatedAt = now;
    return next;
  }

  function softDeleteInteraction(doc, interactionId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var affectedPersonId = null;

    next.interactions = next.interactions.map(function (item) {
      if (item.id !== interactionId) return item;
      var updated = copyRecord(item);
      updated.deleted = true;
      updated.updatedAt = now;
      affectedPersonId = updated.personId;
      return updated;
    });

    if (!affectedPersonId) return base;
    next.people = recomputeLastTalked(next.people, next.interactions).map(function (person) {
      if (person.id !== affectedPersonId) return person;
      var updated = copyRecord(person);
      updated.updatedAt = now;
      return updated;
    });
    next.updatedAt = now;
    return next;
  }

  function restoreInteraction(doc, interactionId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var affectedPersonId = null;

    next.interactions = next.interactions.map(function (item) {
      if (item.id !== interactionId) return item;
      var updated = copyRecord(item);
      delete updated.deleted;
      updated.updatedAt = now;
      affectedPersonId = updated.personId;
      return updated;
    });

    if (!affectedPersonId) return base;
    next.people = recomputeLastTalked(next.people, next.interactions).map(function (person) {
      if (person.id !== affectedPersonId) return person;
      var updated = copyRecord(person);
      updated.updatedAt = now;
      return updated;
    });
    next.updatedAt = now;
    return next;
  }

  function getContactStatus(person, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var cadenceDays = normalizeCadence(person && person.cadenceDays, person && person.category);
    var lastTalked = person && isValidDay(person.lastTalked) ? person.lastTalked : null;
    var daysSince = lastTalked ? daysBetween(lastTalked, today) : null;
    var bdayDays = person && person.birthday ? daysUntilBirthday(person.birthday, today) : null;
    var birthdaySoon = bdayDays !== null && bdayDays >= 0 && bdayDays <= BIRTHDAY_WINDOW_DAYS;

    var status;
    var overdueDays = 0;
    var label;

    if (daysSince === null) {
      var metDays = person && isValidDay(person.metOn) ? daysBetween(person.metOn, today) : null;
      if (metDays !== null && metDays > cadenceDays) {
        status = "overdue";
        overdueDays = metDays - cadenceDays;
        label = "No log · " + overdueDays + "d overdue";
      } else {
        status = "due";
        label = "No catch-up yet";
      }
    } else if (daysSince > cadenceDays) {
      status = "overdue";
      overdueDays = daysSince - cadenceDays;
      label = daysSince + "d ago";
    } else {
      var dueThreshold = Math.max(1, Math.floor(cadenceDays * 0.8));
      if (daysSince >= dueThreshold) {
        status = "due";
      } else {
        status = "fresh";
      }
      if (daysSince <= 0) label = "Today";
      else if (daysSince === 1) label = "Yesterday";
      else label = daysSince + "d ago";
    }

    return {
      daysSince: daysSince,
      cadenceDays: cadenceDays,
      overdueDays: overdueDays,
      overdueRatio: cadenceDays > 0 ? overdueDays / cadenceDays : 0,
      status: status,
      label: label,
      daysUntilBirthday: bdayDays,
      birthdaySoon: birthdaySoon,
      birthdayFormatted: person && person.birthday ? formatBirthday(person.birthday) : "",
    };
  }

  function getNudgeQueue(doc, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var people = (doc && Array.isArray(doc.people) ? doc.people : []).filter(function (p) {
      return p && p.deleted !== true;
    });

    var queue = [];
    people.forEach(function (person) {
      var st = getContactStatus(person, today);
      var isOverdue = st.overdueDays > 0;
      var talkedToday = st.daysSince === 0;
      var bdayToday = st.daysUntilBirthday === 0;
      var activeBirthday = st.birthdaySoon && !(bdayToday && talkedToday);

      if (!isOverdue && !activeBirthday) return;

      var tier;
      if (activeBirthday && bdayToday) tier = 0;
      else if (activeBirthday && st.daysUntilBirthday <= 3) tier = 1;
      else if (isOverdue) tier = 2;
      else tier = 3;

      var reasons = [];
      if (activeBirthday) {
        reasons.push(
          bdayToday
            ? "Birthday today"
            : st.daysUntilBirthday === 1
              ? "Birthday tomorrow"
              : "Birthday in " + st.daysUntilBirthday + "d"
        );
      }
      if (isOverdue) {
        reasons.push(st.overdueDays + "d past " + st.cadenceDays + "d cadence");
      }

      queue.push({
        person: person,
        status: st,
        tier: tier,
        isOverdue: isOverdue,
        activeBirthday: activeBirthday,
        reasons: reasons,
      });
    });

    queue.sort(function (a, b) {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.tier <= 1 || a.tier === 3) {
        if (a.status.daysUntilBirthday !== b.status.daysUntilBirthday) {
          return a.status.daysUntilBirthday - b.status.daysUntilBirthday;
        }
      }
      if (a.tier === 2) {
        if (!!a.person.pinned !== !!b.person.pinned) return a.person.pinned ? -1 : 1;
        if (Math.abs(b.status.overdueRatio - a.status.overdueRatio) > 0.0001) {
          return b.status.overdueRatio - a.status.overdueRatio;
        }
        if (b.status.overdueDays !== a.status.overdueDays) {
          return b.status.overdueDays - a.status.overdueDays;
        }
      }
      return a.person.name.localeCompare(b.person.name);
    });

    return queue;
  }

  function filterPeople(doc, filters, todayDay) {
    filters = filters || {};
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var category = String(filters.category || "all").trim().toLowerCase();
    var query = normalizeSearch(cleanText(filters.query || ""));
    var people = (doc && Array.isArray(doc.people) ? doc.people : []).filter(function (p) {
      return p && p.deleted !== true;
    });

    var filtered = people.filter(function (person) {
      if (category && category !== "all" && person.category !== category) return false;
      if (!query) return true;
      var hay = normalizeSearch(
        [person.name, person.context, person.whereMet, CATEGORY_META[person.category] ? CATEGORY_META[person.category].label : person.category].join(" ")
      );
      return hay.indexOf(query) !== -1;
    });

    var statusOrder = { overdue: 0, due: 1, fresh: 2 };
    return filtered
      .map(function (person) {
        return { person: person, status: getContactStatus(person, today) };
      })
      .sort(function (a, b) {
        if (!!a.person.pinned !== !!b.person.pinned) return a.person.pinned ? -1 : 1;
        var sa = statusOrder[a.status.status] != null ? statusOrder[a.status.status] : 2;
        var sb = statusOrder[b.status.status] != null ? statusOrder[b.status.status] : 2;
        if (sa !== sb) return sa - sb;
        if (a.status.status === "overdue" && b.status.overdueDays !== a.status.overdueDays) {
          return b.status.overdueDays - a.status.overdueDays;
        }
        if (a.status.daysSince !== null && b.status.daysSince !== null && a.status.daysSince !== b.status.daysSince) {
          return a.status.daysSince - b.status.daysSince;
        }
        return a.person.name.localeCompare(b.person.name);
      });
  }

  function getPersonInteractions(doc, personId) {
    var list = (doc && Array.isArray(doc.interactions) ? doc.interactions : []).filter(function (item) {
      return item && item.personId === personId && item.deleted !== true;
    });
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return timestampMs(b.updatedAt) - timestampMs(a.updatedAt);
    });
  }

  function computeStats(doc, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var currentYear = today.slice(0, 4);
    var currentMonth = today.slice(0, 7);

    var activePeople = (doc && Array.isArray(doc.people) ? doc.people : []).filter(function (p) {
      return p && p.deleted !== true;
    });
    var activePeopleIds = Object.create(null);
    var categoryCounts = { all: activePeople.length, family: 0, friends: 0, new: 0, career: 0 };

    activePeople.forEach(function (p) {
      activePeopleIds[p.id] = true;
      if (own(categoryCounts, p.category)) categoryCounts[p.category] += 1;
    });

    var activeInteractions = (doc && Array.isArray(doc.interactions) ? doc.interactions : []).filter(function (item) {
      return item && item.deleted !== true && activePeopleIds[item.personId];
    });

    var metDateByPerson = Object.create(null);
    activeInteractions.forEach(function (item) {
      if (item.kind !== "met") return;
      if (!metDateByPerson[item.personId] || item.date < metDateByPerson[item.personId]) {
        metDateByPerson[item.personId] = item.date;
      }
    });

    var newMetThisMonth = 0;
    var newMetThisYear = 0;
    var upcomingBirthdays = [];

    activePeople.forEach(function (p) {
      var metDate = p.metOn || metDateByPerson[p.id] || null;
      if (metDate) {
        if (metDate.slice(0, 7) === currentMonth) newMetThisMonth += 1;
        if (metDate.slice(0, 4) === currentYear) newMetThisYear += 1;
      }
      if (p.birthday) {
        var until = daysUntilBirthday(p.birthday, today);
        if (until !== null && until >= 0 && until <= BIRTHDAY_WINDOW_DAYS) {
          upcomingBirthdays.push({
            person: p,
            daysUntil: until,
            formatted: formatBirthday(p.birthday),
          });
        }
      }
    });

    upcomingBirthdays.sort(function (a, b) {
      if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
      return a.person.name.localeCompare(b.person.name);
    });

    var catchUpsLast30d = 0;
    activeInteractions.forEach(function (item) {
      var age = daysBetween(item.date, today);
      if (age !== null && age >= 0 && age <= 30) {
        catchUpsLast30d += 1;
      }
    });

    var nudgeQueue = getNudgeQueue(doc, today);

    return {
      today: today,
      year: currentYear,
      checkInCount: nudgeQueue.length,
      newMetThisMonth: newMetThisMonth,
      newMetThisYear: newMetThisYear,
      catchUpsLast30d: catchUpsLast30d,
      upcomingBirthdays: upcomingBirthdays,
      upcomingBirthdayCount: upcomingBirthdays.length,
      totalActive: activePeople.length,
      categoryCounts: categoryCounts,
    };
  }

  function initialsOf(name) {
    var parts = cleanText(name).split(" ").filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function mmddFromOffset(todayDay, deltaDays) {
    var target = addDays(todayDay, deltaDays);
    return target ? target.slice(5, 10) : null;
  }

  /**
   * Clean, clearly fictional preview fixtures for demo mode (no GitHub PAT).
   * Contains zero real personal data, emails, phone numbers, or addresses.
   */
  function createDemoDocument(todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var stamp = today + "T09:00:00+00:00";
    var monthStart = today.slice(0, 8) + "01";
    var daysIntoMonth = daysBetween(monthStart, today) || 0;
    var metRecentA = addDays(today, -Math.min(3, daysIntoMonth));
    var metRecentB = addDays(today, -Math.min(16, daysIntoMonth));
    // Keep Elena overdue in the nudge queue even early in a month.
    var elenaLast = addDays(today, -16);
    var yearStart = today.slice(0, 4) + "-01-10";
    var earlierThisYear = daysBetween(yearStart, today) > 45 ? addDays(today, -45) : today;

    var raw = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: stamp,
      people: [
        {
          id: "ppl_sofia1",
          name: "Sofia Vance",
          category: "family",
          cadenceDays: 10,
          lastTalked: addDays(today, -13),
          metOn: null,
          birthday: mmddFromOffset(today, 3),
          whereMet: "",
          context: "Sister — testing a new sourdough recipe and planning a coastal hike.",
          pinned: true,
          updatedAt: stamp,
        },
        {
          id: "ppl_marcu2",
          name: "Marcus Chen",
          category: "friends",
          cadenceDays: 21,
          lastTalked: addDays(today, -26),
          metOn: null,
          birthday: mmddFromOffset(today, 68),
          whereMet: "University hiking club",
          context: "Training for a spring half-marathon; recommended a quiet roastery downtown.",
          pinned: true,
          updatedAt: stamp,
        },
        {
          id: "ppl_elena3",
          name: "Elena Lindqvist",
          category: "new",
          cadenceDays: 14,
          lastTalked: elenaLast,
          metOn: metRecentB,
          birthday: null,
          whereMet: "Local design meetup",
          context: "Product designer building local-first reading tools and sketching typography.",
          pinned: false,
          updatedAt: stamp,
        },
        {
          id: "ppl_priya4",
          name: "Priya Nair",
          category: "career",
          cadenceDays: 45,
          lastTalked: addDays(today, -53),
          metOn: earlierThisYear,
          birthday: mmddFromOffset(today, 112),
          whereMet: "Systems engineering talk",
          context: "ML engineer — shared thoughtful feedback on evaluation harnesses.",
          pinned: false,
          updatedAt: stamp,
        },
        {
          id: "ppl_tomas5",
          name: "Tomasz Nowak",
          category: "friends",
          cadenceDays: 21,
          lastTalked: addDays(today, -5),
          metOn: null,
          birthday: mmddFromOffset(today, 9),
          whereMet: "Evening running group",
          context: "Loves coastal cycling routes and jazz vinyl; up for a bouldering rematch.",
          pinned: false,
          updatedAt: stamp,
        },
        {
          id: "ppl_clara6",
          name: "Clara Okafor",
          category: "new",
          cadenceDays: 14,
          lastTalked: metRecentA,
          metOn: metRecentA,
          birthday: null,
          whereMet: "Neighborhood bookshop",
          context: "Documentary photographer working on a series about small harbor towns.",
          pinned: false,
          updatedAt: stamp,
        },
        {
          id: "ppl_mateo7",
          name: "Mateo Reyes",
          category: "family",
          cadenceDays: 14,
          lastTalked: addDays(today, -12),
          metOn: null,
          birthday: mmddFromOffset(today, 195),
          whereMet: "",
          context: "Cousin — learning fingerstyle guitar and restoring a vintage steel bike.",
          pinned: false,
          updatedAt: stamp,
        },
        {
          id: "ppl_hanna8",
          name: "Hannah Brooks",
          category: "career",
          cadenceDays: 45,
          lastTalked: addDays(today, -18),
          metOn: earlierThisYear,
          birthday: null,
          whereMet: "Open-source workshop",
          context: "Frontend architect excited about fast static web apps and accessible UI.",
          pinned: false,
          updatedAt: stamp,
        },
      ],
      interactions: [
        {
          id: "int_demo01",
          personId: "ppl_sofia1",
          date: addDays(today, -13),
          kind: "call",
          note: "Sunday phone call — compared holiday travel plans and bread starters.",
          updatedAt: stamp,
        },
        {
          id: "int_demo02",
          personId: "ppl_sofia1",
          date: addDays(today, -27),
          kind: "hangout",
          note: "Lunch by the river and walked through the botanical garden.",
          updatedAt: stamp,
        },
        {
          id: "int_demo03",
          personId: "ppl_marcu2",
          date: addDays(today, -26),
          kind: "hangout",
          note: "Espresso after a morning 10k loop.",
          updatedAt: stamp,
        },
        {
          id: "int_demo04",
          personId: "ppl_elena3",
          date: elenaLast,
          kind: "met",
          note: "Met at Local design meetup — chatted about calm personal software.",
          updatedAt: stamp,
        },
        {
          id: "int_demo05",
          personId: "ppl_priya4",
          date: addDays(today, -53),
          kind: "catchup",
          note: "Coffee chat after the systems talk on evals and test fixtures.",
          updatedAt: stamp,
        },
        {
          id: "int_demo06",
          personId: "ppl_tomas5",
          date: addDays(today, -5),
          kind: "hangout",
          note: "Evening tempo run followed by tacos.",
          updatedAt: stamp,
        },
        {
          id: "int_demo07",
          personId: "ppl_clara6",
          date: metRecentA,
          kind: "met",
          note: "Met at Neighborhood bookshop — swapped favorite travel essay recommendations.",
          updatedAt: stamp,
        },
        {
          id: "int_demo08",
          personId: "ppl_mateo7",
          date: addDays(today, -12),
          kind: "message",
          note: "Sent photos of the repainted bike frame.",
          updatedAt: stamp,
        },
        {
          id: "int_demo09",
          personId: "ppl_hanna8",
          date: addDays(today, -18),
          kind: "catchup",
          note: "Caught up over video call about minimal CSS design tokens.",
          updatedAt: stamp,
        },
      ],
    };

    return normalizeDocument(raw, stamp);
  }

  var api = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    CACHE_KEY: CACHE_KEY,
    DIRTY_KEY: DIRTY_KEY,
    BIRTHDAY_WINDOW_DAYS: BIRTHDAY_WINDOW_DAYS,
    CATEGORIES: CATEGORIES,
    CATEGORY_META: CATEGORY_META,
    INTERACTION_KINDS: INTERACTION_KINDS,
    KIND_META: KIND_META,
    CADENCE_PRESETS: CADENCE_PRESETS,
    MONTHS_SHORT: MONTHS_SHORT,
    lisbonDay: lisbonDay,
    lisbonNow: lisbonNow,
    parseDay: parseDay,
    isValidDay: isValidDay,
    addDays: addDays,
    daysBetween: daysBetween,
    normalizeBirthday: normalizeBirthday,
    isValidBirthday: isValidBirthday,
    daysUntilBirthday: daysUntilBirthday,
    formatBirthday: formatBirthday,
    formatShortDate: formatShortDate,
    defaultCadenceFor: defaultCadenceFor,
    generateId: generateId,
    normalizePerson: normalizePerson,
    normalizeInteraction: normalizeInteraction,
    recomputeLastTalked: recomputeLastTalked,
    normalizeDocument: normalizeDocument,
    emptyDocument: emptyDocument,
    mergeDocuments: mergeDocuments,
    syncSave: syncSave,
    addNewPerson: addNewPerson,
    updatePerson: updatePerson,
    togglePin: togglePin,
    softDeletePerson: softDeletePerson,
    restorePerson: restorePerson,
    logCatchUp: logCatchUp,
    updateInteractionNote: updateInteractionNote,
    softDeleteInteraction: softDeleteInteraction,
    restoreInteraction: restoreInteraction,
    getContactStatus: getContactStatus,
    getNudgeQueue: getNudgeQueue,
    filterPeople: filterPeople,
    getPersonInteractions: getPersonInteractions,
    computeStats: computeStats,
    initialsOf: initialsOf,
    createDemoDocument: createDemoDocument,
  };

  root.PeopleCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
