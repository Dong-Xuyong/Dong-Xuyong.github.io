/**
 * Daily goal for Audio Flashcards. Same count as Mandarin: 20 in Europe/Lisbon.
 * reviewedToday is the study event for today, else cards whose srs.last is today.
 */
(function (global) {
  "use strict";

  var GOAL = 20;
  var ZONE = "Europe/Lisbon";
  var JOURNEY_KEY = "af-journey-v1";
  var GAME_KEY = "af-game-v1";
  var RING_RADIUS = 46;
  var RING_CIRC = 2 * Math.PI * RING_RADIUS;

  function isPlain(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function num(value) {
    return typeof value === "number" && isFinite(value) ? value : 0;
  }

  function lisbonDay(date) {
    var instant = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    var formatted = new Intl.DateTimeFormat("en-CA", {
      timeZone: ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(instant);
    return /^\d{4}-\d{2}-\d{2}$/.test(formatted) ? formatted : "";
  }

  function lisbonStamp(date) {
    var instant = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    var fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    });
    var parts = fmt.formatToParts(instant);
    var get = function (type) {
      var i;
      for (i = 0; i < parts.length; i++) if (parts[i].type === type) return parts[i].value;
      return "";
    };
    var hour = get("hour") === "24" ? "00" : get("hour");
    var offset = get("timeZoneName").replace("GMT", "");
    if (!offset || offset === "Z") offset = "+00:00";
    if (/^[+-]\d{2}$/.test(offset)) offset = offset + ":00";
    return get("year") + "-" + get("month") + "-" + get("day") + "T" + hour + ":" + get("minute") + ":" + get("second") + offset;
  }

  function readJson(key) {
    try {
      var parsed = JSON.parse(localStorage.getItem(key) || "null");
      return isPlain(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function loadJourney() {
    return readJson(JOURNEY_KEY) || { events: [] };
  }

  function saveJourney(journey) {
    localStorage.setItem(JOURNEY_KEY, JSON.stringify(journey || { events: [] }));
  }

  function loadGame() {
    return readJson(GAME_KEY) || {};
  }

  function saveGame(game) {
    localStorage.setItem(GAME_KEY, JSON.stringify(game || {}));
  }

  function eventDeck(ev) {
    return isPlain(ev) && typeof ev.deck === "string" ? ev.deck : "";
  }

  function studyCount(journey, day, deck) {
    var events = isPlain(journey) && Array.isArray(journey.events) ? journey.events : [];
    var want = deck || "";
    var total = 0;
    var saw = false;
    var i;
    for (i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!isPlain(ev) || ev.type !== "study" || ev.date !== day) continue;
      if (eventDeck(ev) !== want) continue;
      saw = true;
      var fromCards = Array.isArray(ev.cards) ? ev.cards.length : 0;
      var fromCount = num(ev.count);
      if (fromCount < 0) fromCount = 0;
      total += fromCards > fromCount ? fromCards : fromCount;
    }
    return saw ? total : null;
  }

  function reviewedToday(now, deck) {
    var day = lisbonDay(now || new Date());
    var fromLog = studyCount(loadJourney(), day, deck || "");
    if (fromLog != null) return fromLog;
    if (deck) return 0;
    var srs = global.SRS && global.SRS.load ? global.SRS.load() : null;
    if (!isPlain(srs)) return 0;
    var count = 0;
    Object.keys(srs).forEach(function (id) {
      var card = srs[id];
      if (!isPlain(card) || typeof card.last !== "number") return;
      if (lisbonDay(new Date(card.last)) === day) count += 1;
    });
    return count;
  }

  function findStudy(journey, day, deck) {
    var want = deck || "";
    var events = journey.events;
    var i;
    for (i = 0; i < events.length; i++) {
      var ev = events[i];
      if (ev && ev.type === "study" && ev.date === day && eventDeck(ev) === want) return ev;
    }
    return null;
  }

  // Count this card once today for Good, Mark as known, or a swipe.
  function logAnswer(cardId, now, deck) {
    var day = lisbonDay(now || new Date());
    var journey = loadJourney();
    if (!Array.isArray(journey.events)) journey.events = [];
    var ev = findStudy(journey, day, deck);
    if (!ev) {
      ev = { date: day, type: "study", count: 0, cards: [] };
      if (deck) ev.deck = deck;
      journey.events.push(ev);
    }
    if (!Array.isArray(ev.cards)) ev.cards = [];
    if (ev.cards.indexOf(cardId) === -1) {
      ev.cards.push(cardId);
      ev.count = num(ev.count) + 1;
    }
    saveJourney(journey);
    return num(ev.count);
  }

  function logStudy(count, now, deck) {
    var day = lisbonDay(now || new Date());
    var journey = loadJourney();
    if (!Array.isArray(journey.events)) journey.events = [];
    var ev = findStudy(journey, day, deck);
    if (!ev) {
      ev = { date: day, type: "study", count: 0 };
      if (deck) ev.deck = deck;
      journey.events.push(ev);
    }
    ev.count = num(ev.count) + (count > 0 ? count : 1);
    saveJourney(journey);
    var n = studyCount(journey, day, deck);
    return n == null ? 0 : n;
  }

  function shiftDay(day, delta) {
    var bits = String(day || "").split("-");
    if (bits.length !== 3) return "";
    var utc = new Date(Date.UTC(+bits[0], +bits[1] - 1, +bits[2]));
    utc.setUTCDate(utc.getUTCDate() + delta);
    var month = String(utc.getUTCMonth() + 1);
    var date = String(utc.getUTCDate());
    if (month.length < 2) month = "0" + month;
    if (date.length < 2) date = "0" + date;
    return utc.getUTCFullYear() + "-" + month + "-" + date;
  }

  function streak(now, deck) {
    var today = lisbonDay(now || new Date());
    var journey = loadJourney();
    var todayCount = studyCount(journey, today, deck || "");
    var cursor = (todayCount != null && todayCount >= GOAL) ? today : shiftDay(today, -1);
    var n = 0;
    var count;
    while (cursor && n < 5000) {
      count = studyCount(journey, cursor, deck || "");
      if (count == null || count < GOAL) break;
      n += 1;
      cursor = shiftDay(cursor, -1);
    }
    return n;
  }

  function ringDisplay(reviewed) {
    var count = num(reviewed);
    var shown = count > GOAL ? GOAL : count;
    if (shown < 0) shown = 0;
    return {
      shown: shown,
      goal: GOAL,
      extra: count > GOAL ? count - GOAL : 0,
      complete: count >= GOAL,
      label: shown + "/" + GOAL,
      offset: RING_CIRC * (1 - shown / GOAL),
      circ: RING_CIRC,
    };
  }

  global.Daily = {
    GOAL: GOAL,
    lisbonDay: lisbonDay,
    lisbonStamp: lisbonStamp,
    loadJourney: loadJourney,
    saveJourney: saveJourney,
    loadGame: loadGame,
    saveGame: saveGame,
    studyCount: studyCount,
    reviewedToday: reviewedToday,
    logAnswer: logAnswer,
    logStudy: logStudy,
    streak: streak,
    ringDisplay: ringDisplay,
  };
})(typeof window !== "undefined" ? window : globalThis);
