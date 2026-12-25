/**
 * Places — core pure logic & data contract.
 * Syncs with Dong-Xuyong/progress-sync (`places.json`, schemaVersion: 1).
 * Zero DOM dependencies; runnable in both browser and Node (`node --test`).
 */
(function (root) {
  "use strict";

  var SCHEMA_VERSION = 1;
  var APP_ID = "places";
  var CACHE_KEY = "places-v1-cache";
  var DIRTY_KEY = "places-v1-dirty";
  var ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

  var CATEGORIES = ["city", "food", "nature", "culture", "trip", "other"];
  var CATEGORY_META = {
    city: { id: "city", label: "City" },
    food: { id: "food", label: "Food & Café" },
    nature: { id: "nature", label: "Nature & Hike" },
    culture: { id: "culture", label: "Culture" },
    trip: { id: "trip", label: "Trip" },
    other: { id: "other", label: "Other" },
  };

  var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MONTHS_LONG = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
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

  function formatMonthHeading(dayStr) {
    var d = parseDay(dayStr);
    if (!d) return "";
    return MONTHS_LONG[d.getUTCMonth()] + " " + d.getUTCFullYear();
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
    for (attempt = 0; attempt < 100; attempt++) {
      out = prefix + "_";
      for (i = 0; i < 6; i++) {
        out += ID_ALPHABET.charAt(Math.floor(Math.random() * ID_ALPHABET.length));
      }
      if (!used[out]) return out;
    }
    return prefix + "_" + Date.now().toString(36).slice(-6);
  }

  function normalizeCategory(value) {
    var raw = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (raw === "food & café" || raw === "food & cafe" || raw === "food and cafe" || raw === "cafe" || raw === "café") {
      return "food";
    }
    if (raw === "nature & hike" || raw === "nature and hike" || raw === "hike" || raw === "hiking") {
      return "nature";
    }
    if (CATEGORIES.indexOf(raw) !== -1) return raw;
    return "other";
  }

  function categoryLabel(category) {
    var meta = CATEGORY_META[normalizeCategory(category)];
    return meta ? meta.label : "Other";
  }

  function normalizeRating(value) {
    var num = Math.round(Number(value));
    if (!isFinite(num) || num < 1) return 0;
    if (num > 5) return 5;
    return num;
  }

  function parseTags(value) {
    var list = [];
    var seen = Object.create(null);
    var source = [];
    if (Array.isArray(value)) source = value;
    else if (typeof value === "string") source = value.split(/[,#]/);
    source.forEach(function (item) {
      var tag = cleanText(item, 32).toLowerCase();
      if (!tag || seen[tag]) return;
      seen[tag] = true;
      list.push(tag);
    });
    return list.slice(0, 12);
  }

  function placeIdentity(place) {
    return [
      normalizeSearch(cleanText(place && place.name)),
      normalizeSearch(cleanText(place && place.city)),
      normalizeSearch(cleanText(place && place.country)),
    ].join("|");
  }

  function cityKey(place) {
    var city = normalizeSearch(cleanText(place && place.city));
    var country = normalizeSearch(cleanText(place && place.country));
    if (!city && !country) return "";
    return city + "|" + country;
  }

  function countryKey(place) {
    return normalizeSearch(cleanText(place && place.country));
  }

  function normalizePlace(raw, fallbackStamp) {
    if (!isRecord(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return null;
    var visitedOn = isValidDay(raw.visitedOn) ? raw.visitedOn.trim() : null;
    if (!visitedOn) return null;
    var out = copyRecord(raw);
    var stamp = validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : validTimestamp(fallbackStamp)
        ? fallbackStamp
        : lisbonNow();

    out.id = id;
    out.name = cleanText(raw.name, 120) || "Untitled place";
    out.city = cleanText(raw.city, 80);
    out.country = cleanText(raw.country, 80);
    out.category = normalizeCategory(raw.category);
    out.visitedOn = visitedOn;
    out.rating = normalizeRating(raw.rating);
    out.companions = cleanText(raw.companions, 160);
    out.takeaway = cleanText(raw.takeaway, 280);
    out.wouldReturn = raw.wouldReturn === true;
    out.tags = parseTags(raw.tags);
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
    var places = [];

    if (Array.isArray(source.places)) {
      source.places.forEach(function (item) {
        var norm = normalizePlace(item, docStamp);
        if (!norm || seen[norm.id]) return;
        seen[norm.id] = true;
        places.push(norm);
      });
    }

    out.schemaVersion = SCHEMA_VERSION;
    out.updatedAt = docStamp;
    out.places = places;
    return out;
  }

  function emptyDocument(stamp) {
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: now,
      places: [],
    };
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

    var merged = copyRecord(remote);
    Object.keys(local).forEach(function (key) {
      if (key === "places" || key === "schemaVersion" || key === "updatedAt") return;
      merged[key] = local[key];
    });

    var bestStamp = now;
    if (timestampMs(remote.updatedAt) > timestampMs(bestStamp)) bestStamp = remote.updatedAt;
    if (timestampMs(local.updatedAt) > timestampMs(bestStamp)) bestStamp = local.updatedAt;

    merged.schemaVersion = SCHEMA_VERSION;
    merged.updatedAt = bestStamp;
    merged.places = mergeRecordLists(local.places, remote.places, normalizePlace, now);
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

  function existingIdsOf(list) {
    var map = Object.create(null);
    (list || []).forEach(function (item) {
      if (item && item.id) map[item.id] = true;
    });
    return map;
  }

  function cloneDoc(doc) {
    var out = copyRecord(doc);
    out.places = (doc.places || []).map(function (place) {
      var copy = copyRecord(place);
      copy.tags = Array.isArray(place.tags) ? place.tags.slice() : [];
      return copy;
    });
    return out;
  }

  function activePlaces(doc) {
    return (doc && Array.isArray(doc.places) ? doc.places : []).filter(function (place) {
      return place && place.deleted !== true;
    });
  }

  function compareVisits(a, b) {
    if (a.visitedOn !== b.visitedOn) return a.visitedOn < b.visitedOn ? -1 : 1;
    var stamp = timestampMs(a.updatedAt) - timestampMs(b.updatedAt);
    if (stamp !== 0) return stamp;
    return String(a.id).localeCompare(String(b.id));
  }

  function annotateVisits(doc) {
    var places = activePlaces(doc).slice().sort(compareVisits);
    var seenIdentity = Object.create(null);
    var firstCity = Object.create(null);
    var firstCountry = Object.create(null);
    return places.map(function (place) {
      var identity = placeIdentity(place);
      var city = cityKey(place);
      var country = countryKey(place);
      var firstVisit = !seenIdentity[identity];
      if (firstVisit) seenIdentity[identity] = place.id;
      var newCity = !!(city && !firstCity[city]);
      if (newCity) firstCity[city] = place.id;
      var newCountry = !!(country && !firstCountry[country]);
      if (newCountry) firstCountry[country] = place.id;
      return {
        place: place,
        identity: identity,
        firstVisit: firstVisit,
        returnVisit: !firstVisit,
        newCity: newCity,
        newCountry: newCountry,
      };
    });
  }

  function visitKindMap(doc) {
    var map = Object.create(null);
    annotateVisits(doc).forEach(function (row) {
      map[row.place.id] = row;
    });
    return map;
  }

  function findPriorVisit(doc, input, excludeId) {
    var identity = placeIdentity(input || {});
    if (!identity || identity === "||") return null;
    var rows = annotateVisits(doc);
    var match = null;
    rows.forEach(function (row) {
      if (excludeId && row.place.id === excludeId) return;
      if (row.identity === identity) match = row.place;
    });
    return match;
  }

  function validatePlaceInput(input, todayDay) {
    var errors = {};
    var name = cleanText(input && input.name, 120);
    var city = cleanText(input && input.city, 80);
    var country = cleanText(input && input.country, 80);
    var visitedOn = input && isValidDay(input.visitedOn) ? input.visitedOn.trim() : "";
    var rating = normalizeRating(input && input.rating);
    if (!name) errors.name = "Please enter a place name.";
    if (!city && !country) errors.location = "Add a city or country.";
    if (!visitedOn) errors.visitedOn = "Choose a valid visit date.";
    if (visitedOn && todayDay && visitedOn > todayDay) errors.visitedOn = "Visit date cannot be in the future.";
    if (rating < 1) errors.rating = "Pick a rating from 1 to 5.";
    return {
      ok: Object.keys(errors).length === 0,
      errors: errors,
      value: {
        name: name,
        city: city,
        country: country,
        category: normalizeCategory(input && input.category),
        visitedOn: visitedOn,
        rating: rating,
        companions: cleanText(input && input.companions, 160),
        takeaway: cleanText(input && input.takeaway, 280),
        wouldReturn: !!(input && input.wouldReturn),
        tags: parseTags(input && input.tags),
      },
    };
  }

  function addPlace(doc, input, opts) {
    opts = opts || {};
    var today = isValidDay(opts.today) ? opts.today : lisbonDay();
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var checked = validatePlaceInput(input, today);
    if (!checked.ok) {
      var err = new Error(checked.errors.name || checked.errors.location || checked.errors.visitedOn || checked.errors.rating || "Invalid place");
      err.errors = checked.errors;
      throw err;
    }
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var place = {
      id: opts.placeId || generateId("plc", existingIdsOf(next.places)),
      name: checked.value.name,
      city: checked.value.city,
      country: checked.value.country,
      category: checked.value.category,
      visitedOn: checked.value.visitedOn,
      rating: checked.value.rating,
      companions: checked.value.companions,
      takeaway: checked.value.takeaway,
      wouldReturn: checked.value.wouldReturn,
      tags: checked.value.tags,
      updatedAt: now,
    };
    next.places.push(place);
    next.updatedAt = now;
    return { doc: next, place: place };
  }

  function updatePlace(doc, placeId, patch, opts) {
    opts = opts || {};
    var today = isValidDay(opts.today) ? opts.today : lisbonDay();
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var found = null;

    next.places = next.places.map(function (place) {
      if (place.id !== placeId) return place;
      var updated = copyRecord(place);
      updated.tags = Array.isArray(place.tags) ? place.tags.slice() : [];
      var mergedInput = {
        name: own(patch, "name") ? patch.name : updated.name,
        city: own(patch, "city") ? patch.city : updated.city,
        country: own(patch, "country") ? patch.country : updated.country,
        category: own(patch, "category") ? patch.category : updated.category,
        visitedOn: own(patch, "visitedOn") ? patch.visitedOn : updated.visitedOn,
        rating: own(patch, "rating") ? patch.rating : updated.rating,
        companions: own(patch, "companions") ? patch.companions : updated.companions,
        takeaway: own(patch, "takeaway") ? patch.takeaway : updated.takeaway,
        wouldReturn: own(patch, "wouldReturn") ? patch.wouldReturn : updated.wouldReturn,
        tags: own(patch, "tags") ? patch.tags : updated.tags,
      };
      var checked = validatePlaceInput(mergedInput, today);
      if (!checked.ok) {
        var err = new Error(checked.errors.name || checked.errors.location || checked.errors.visitedOn || checked.errors.rating || "Invalid place");
        err.errors = checked.errors;
        throw err;
      }
      updated.name = checked.value.name;
      updated.city = checked.value.city;
      updated.country = checked.value.country;
      updated.category = checked.value.category;
      updated.visitedOn = checked.value.visitedOn;
      updated.rating = checked.value.rating;
      updated.companions = checked.value.companions;
      updated.takeaway = checked.value.takeaway;
      updated.wouldReturn = checked.value.wouldReturn;
      updated.tags = checked.value.tags;
      updated.updatedAt = now;
      found = updated;
      return updated;
    });

    if (!found) return { doc: base, place: null };
    next.updatedAt = now;
    return { doc: next, place: found };
  }

  function softDeletePlace(doc, placeId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var touched = false;
    next.places = next.places.map(function (place) {
      if (place.id !== placeId) return place;
      var updated = copyRecord(place);
      updated.tags = Array.isArray(place.tags) ? place.tags.slice() : [];
      updated.deleted = true;
      updated.updatedAt = now;
      touched = true;
      return updated;
    });
    if (!touched) return base;
    next.updatedAt = now;
    return next;
  }

  function restorePlace(doc, placeId, opts) {
    opts = opts || {};
    var now = validTimestamp(opts.now) ? opts.now : lisbonNow();
    var base = normalizeDocument(doc, now);
    var next = cloneDoc(base);
    var touched = false;
    next.places = next.places.map(function (place) {
      if (place.id !== placeId) return place;
      var updated = copyRecord(place);
      updated.tags = Array.isArray(place.tags) ? place.tags.slice() : [];
      delete updated.deleted;
      updated.updatedAt = now;
      touched = true;
      return updated;
    });
    if (!touched) return base;
    next.updatedAt = now;
    return next;
  }

  function yearsInDoc(doc) {
    var years = Object.create(null);
    activePlaces(doc).forEach(function (place) {
      years[place.visitedOn.slice(0, 4)] = true;
    });
    return Object.keys(years).sort().reverse();
  }

  function computeYearSummary(doc, year, todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var targetYear = String(year || today.slice(0, 4));
    var rows = annotateVisits(doc);
    var yearRows = rows.filter(function (row) {
      return row.place.visitedOn.slice(0, 4) === targetYear;
    });

    var categoryCounts = { all: yearRows.length };
    CATEGORIES.forEach(function (cat) {
      categoryCounts[cat] = 0;
    });

    var firstTime = 0;
    var returnVisit = 0;
    var newCities = Object.create(null);
    var newCountries = Object.create(null);
    var wouldReturn = 0;
    var ratingSum = 0;
    var rated = 0;

    yearRows.forEach(function (row) {
      if (own(categoryCounts, row.place.category)) categoryCounts[row.place.category] += 1;
      if (row.firstVisit) firstTime += 1;
      else returnVisit += 1;
      if (row.newCity) newCities[cityKey(row.place)] = true;
      if (row.newCountry) newCountries[countryKey(row.place)] = true;
      if (row.place.wouldReturn) wouldReturn += 1;
      if (row.place.rating >= 1) {
        ratingSum += row.place.rating;
        rated += 1;
      }
    });

    return {
      year: targetYear,
      totalPlaces: yearRows.length,
      uniquePlaces: uniqueCount(yearRows, function (row) { return row.identity; }),
      newCities: Object.keys(newCities).length,
      newCountries: Object.keys(newCountries).length,
      firstTime: firstTime,
      returnVisit: returnVisit,
      wouldReturn: wouldReturn,
      averageRating: rated ? Math.round((ratingSum / rated) * 10) / 10 : 0,
      categoryCounts: categoryCounts,
    };
  }

  function uniqueCount(rows, keyFn) {
    var seen = Object.create(null);
    var count = 0;
    rows.forEach(function (row) {
      var key = keyFn(row);
      if (!key || seen[key]) return;
      seen[key] = true;
      count += 1;
    });
    return count;
  }

  function filterPlaces(doc, filters) {
    filters = filters || {};
    var category = String(filters.category || "all").trim().toLowerCase();
    var year = String(filters.year || "all").trim();
    var wouldReturn = String(filters.wouldReturn || "all").trim().toLowerCase();
    var query = normalizeSearch(cleanText(filters.query || ""));
    var kinds = visitKindMap(doc);

    var rows = activePlaces(doc).map(function (place) {
      var kind = kinds[place.id] || { firstVisit: true, returnVisit: false };
      return {
        place: place,
        firstVisit: kind.firstVisit,
        returnVisit: kind.returnVisit,
      };
    });

    rows = rows.filter(function (row) {
      var place = row.place;
      if (category && category !== "all" && place.category !== category) return false;
      if (year && year !== "all" && place.visitedOn.slice(0, 4) !== year) return false;
      if (wouldReturn === "yes" && !place.wouldReturn) return false;
      if (wouldReturn === "no" && place.wouldReturn) return false;
      if (!query) return true;
      var hay = normalizeSearch(
        [
          place.name,
          place.city,
          place.country,
          categoryLabel(place.category),
          place.companions,
          place.takeaway,
          (place.tags || []).join(" "),
        ].join(" ")
      );
      return hay.indexOf(query) !== -1;
    });

    var view = String(filters.view || "explore");
    rows.sort(function (a, b) {
      if (view === "timeline") {
        if (a.place.visitedOn !== b.place.visitedOn) return a.place.visitedOn > b.place.visitedOn ? -1 : 1;
        return timestampMs(b.place.updatedAt) - timestampMs(a.place.updatedAt);
      }
      if (a.place.visitedOn !== b.place.visitedOn) return a.place.visitedOn > b.place.visitedOn ? -1 : 1;
      return a.place.name.localeCompare(b.place.name);
    });
    return rows;
  }

  function groupTimeline(rows) {
    var groups = [];
    var current = null;
    (rows || []).forEach(function (row) {
      var key = row.place.visitedOn.slice(0, 7);
      if (!current || current.key !== key) {
        current = {
          key: key,
          label: formatMonthHeading(row.place.visitedOn),
          rows: [],
        };
        groups.push(current);
      }
      current.rows.push(row);
    });
    return groups;
  }

  function exportDocument(doc) {
    var normalized = normalizeDocument(doc);
    return JSON.stringify(normalized, null, 2) + "\n";
  }

  function importDocument(raw, stamp) {
    var parsed = raw;
    if (typeof raw === "string") {
      parsed = JSON.parse(raw);
    }
    if (!isRecord(parsed)) throw new Error("Backup must be a JSON object");
    if (!Array.isArray(parsed.places) && !Array.isArray(parsed.visits)) {
      throw new Error("Backup is missing a places list");
    }
    if (!Array.isArray(parsed.places) && Array.isArray(parsed.visits)) {
      parsed = copyRecord(parsed);
      parsed.places = parsed.visits;
    }
    return normalizeDocument(parsed, stamp);
  }

  function locationLabel(place) {
    var city = cleanText(place && place.city);
    var country = cleanText(place && place.country);
    if (city && country) return city + ", " + country;
    return city || country || "Unknown location";
  }

  function starsLabel(rating) {
    var n = normalizeRating(rating);
    if (!n) return "Unrated";
    return n + "/5";
  }

  /**
   * Clean, clearly fictional preview fixtures for demo mode (no GitHub PAT).
   * Contains zero real personal data, emails, phone numbers, or home addresses.
   */
  function createDemoDocument(todayDay) {
    var today = isValidDay(todayDay) ? todayDay : lisbonDay();
    var stamp = today + "T09:00:00+00:00";
    var year = today.slice(0, 4);
    var prevYear = String(Number(year) - 1);

    function yearDay(month, day) {
      var candidate = year + "-" + pad2(month) + "-" + pad2(day);
      if (!isValidDay(candidate)) candidate = year + "-" + pad2(month) + "-28";
      if (candidate > today) return today;
      if (candidate.slice(0, 4) !== year) return today;
      return candidate;
    }

    var raw = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: stamp,
      demoNote: "Fictional preview data for Places. Not a real travel log.",
      places: [
        {
          id: "plc_demo01",
          name: "Harbor Light Café",
          city: "Northhaven",
          country: "Portugal",
          category: "food",
          visitedOn: yearDay(12, 18),
          rating: 5,
          companions: "Maya",
          takeaway: "Cardamom bun and a window seat facing the ferry lights.",
          wouldReturn: true,
          tags: ["pastry", "weekend"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo02",
          name: "Mossback Ridge Trail",
          city: "Cedarhaven",
          country: "Portugal",
          category: "nature",
          visitedOn: yearDay(11, 22),
          rating: 4,
          companions: "Solo",
          takeaway: "Fog lifted after the first switchback; packed out every wrapper.",
          wouldReturn: true,
          tags: ["trail", "morning"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo03",
          name: "Lantern Street Market",
          city: "Northhaven",
          country: "Portugal",
          category: "city",
          visitedOn: yearDay(10, 14),
          rating: 4,
          companions: "Jules",
          takeaway: "Best to arrive before noon, then walk the tiled side streets.",
          wouldReturn: true,
          tags: ["market", "walk"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo04",
          name: "Old Clocktower Gallery",
          city: "Westmere",
          country: "Spain",
          category: "culture",
          visitedOn: yearDay(9, 6),
          rating: 5,
          companions: "Priya",
          takeaway: "The top-floor map room is quieter than the main hall.",
          wouldReturn: true,
          tags: ["museum", "maps"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo05",
          name: "Westmere Weekend",
          city: "Westmere",
          country: "Spain",
          category: "trip",
          visitedOn: yearDay(9, 5),
          rating: 4,
          companions: "Priya",
          takeaway: "Slow trains, late dinners, and one unplanned bookstore stop.",
          wouldReturn: true,
          tags: ["weekend", "train"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo06",
          name: "Copper Kettle Roastery",
          city: "Cedarhaven",
          country: "Portugal",
          category: "food",
          visitedOn: yearDay(8, 19),
          rating: 3,
          companions: "",
          takeaway: "Good espresso, loud grinders — better as a takeaway stop.",
          wouldReturn: false,
          tags: ["coffee"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo07",
          name: "Glasshouse Conservatory",
          city: "Lumen Bay",
          country: "France",
          category: "culture",
          visitedOn: yearDay(7, 11),
          rating: 5,
          companions: "Maya, Jules",
          takeaway: "Humid fern hall, then citrus trees. Go on a weekday morning.",
          wouldReturn: true,
          tags: ["garden", "rainy-day"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo08",
          name: "Harbor Light Café",
          city: "Northhaven",
          country: "Portugal",
          category: "food",
          visitedOn: yearDay(6, 4),
          rating: 4,
          companions: "Jules",
          takeaway: "Same window seat, quieter weekday queue, still excellent pastry.",
          wouldReturn: true,
          tags: ["pastry", "weekday"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo09",
          name: "Saltwind Overlook",
          city: "Lumen Bay",
          country: "France",
          category: "nature",
          visitedOn: yearDay(5, 16),
          rating: 4,
          companions: "Solo",
          takeaway: "Windy cliff path. Bring a layer even in August.",
          wouldReturn: true,
          tags: ["coast", "sunset"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo10",
          name: "Night Tram Loop",
          city: "Northhaven",
          country: "Portugal",
          category: "other",
          visitedOn: yearDay(4, 8),
          rating: 3,
          companions: "Maya",
          takeaway: "A cheap way to see the hills after dinner.",
          wouldReturn: false,
          tags: ["night", "transit"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo11",
          name: "Paper Lantern Bookshop",
          city: "Westmere",
          country: "Spain",
          category: "city",
          visitedOn: prevYear + "-11-16",
          rating: 5,
          companions: "Priya",
          takeaway: "Last year's find — travel essays stacked by the window.",
          wouldReturn: true,
          tags: ["books"],
          updatedAt: stamp,
        },
        {
          id: "plc_demo12",
          name: "Mossback Ridge Trail",
          city: "Cedarhaven",
          country: "Portugal",
          category: "nature",
          visitedOn: prevYear + "-09-02",
          rating: 4,
          companions: "Jules",
          takeaway: "First time on the ridge, before this year's foggy return.",
          wouldReturn: true,
          tags: ["trail"],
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
    CATEGORIES: CATEGORIES,
    CATEGORY_META: CATEGORY_META,
    MONTHS_SHORT: MONTHS_SHORT,
    lisbonDay: lisbonDay,
    lisbonNow: lisbonNow,
    parseDay: parseDay,
    isValidDay: isValidDay,
    addDays: addDays,
    formatShortDate: formatShortDate,
    formatMonthHeading: formatMonthHeading,
    generateId: generateId,
    normalizeCategory: normalizeCategory,
    categoryLabel: categoryLabel,
    normalizeRating: normalizeRating,
    parseTags: parseTags,
    placeIdentity: placeIdentity,
    normalizePlace: normalizePlace,
    normalizeDocument: normalizeDocument,
    emptyDocument: emptyDocument,
    mergeDocuments: mergeDocuments,
    syncSave: syncSave,
    annotateVisits: annotateVisits,
    visitKindMap: visitKindMap,
    findPriorVisit: findPriorVisit,
    validatePlaceInput: validatePlaceInput,
    addPlace: addPlace,
    updatePlace: updatePlace,
    softDeletePlace: softDeletePlace,
    restorePlace: restorePlace,
    yearsInDoc: yearsInDoc,
    computeYearSummary: computeYearSummary,
    filterPlaces: filterPlaces,
    groupTimeline: groupTimeline,
    exportDocument: exportDocument,
    importDocument: importDocument,
    locationLabel: locationLabel,
    starsLabel: starsLabel,
    createDemoDocument: createDemoDocument,
  };

  root.PlacesCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
