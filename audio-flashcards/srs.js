/**
 * SM-2 scheduler from the Mandarin app (chinese-library/js/srs.js).
 * Storage key is separate so the two apps do not share card state.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "af-srs-v1";
  var DEFAULT_EASE = 2.5;
  var MIN_EASE = 1.3;
  var MINUTE_MS = 60 * 1000;
  var DAY_MS = 24 * 60 * 60 * 1000;
  var cachedRaw;
  var cachedState = {};

  function asMap(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw === cachedRaw && cachedState && !Array.isArray(cachedState)) return cachedState;
      if (!raw) {
        cachedRaw = raw;
        cachedState = {};
        return cachedState;
      }
      var map = asMap(JSON.parse(raw));
      if (!map) {
        cachedState = {};
        save(cachedState);
        return cachedState;
      }
      cachedState = map;
      cachedRaw = raw;
      return cachedState;
    } catch (e) {
      cachedState = {};
      return cachedState;
    }
  }

  function save(state) {
    var next = state || {};
    var raw = JSON.stringify(next);
    localStorage.setItem(STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedState = next;
  }

  function cloneCard(card) {
    var copy = {
      ease: card.ease,
      interval: card.interval,
      repetitions: card.repetitions,
      due: card.due,
      lapses: card.lapses,
    };
    if (typeof card.last === "number") copy.last = card.last;
    if (card.known === true) copy.known = true;
    return copy;
  }

  function review(id, rating, now) {
    now = typeof now === "number" ? now : Date.now();
    var state = load();
    var card = state[id] ? cloneCard(state[id]) : {
      ease: DEFAULT_EASE,
      interval: 0,
      repetitions: 0,
      due: now,
      lapses: 0,
    };
    var ease = typeof card.ease === "number" ? card.ease : DEFAULT_EASE;
    var interval = typeof card.interval === "number" ? card.interval : 0;
    var repetitions = typeof card.repetitions === "number" ? card.repetitions : 0;
    var lapses = typeof card.lapses === "number" ? card.lapses : 0;

    if (rating === "again") {
      repetitions = 0;
      interval = 0;
      ease = Math.max(MIN_EASE, ease - 0.2);
      lapses += 1;
      card.due = now + MINUTE_MS;
    } else if (rating === "hard") {
      interval = Math.max(1, interval * 1.2);
      ease = Math.max(MIN_EASE, ease - 0.15);
      repetitions += 1;
      card.due = now + interval * DAY_MS;
    } else if (rating === "good") {
      if (repetitions === 0) interval = 1;
      else if (repetitions === 1) interval = 3;
      else interval = Math.round(interval * ease);
      repetitions += 1;
      card.due = now + interval * DAY_MS;
    } else if (rating === "easy") {
      if (repetitions === 0) interval = 3;
      else interval = Math.round(interval * ease * 1.3);
      ease += 0.15;
      repetitions += 1;
      card.due = now + interval * DAY_MS;
    } else {
      throw new Error("Unknown rating: " + rating);
    }

    card.ease = ease;
    card.interval = interval;
    card.repetitions = repetitions;
    card.lapses = lapses;
    card.last = now;
    state[id] = card;
    save(state);
    return cloneCard(card);
  }

  function dueCards(cardIds, now) {
    if (now == null) now = Date.now();
    var ids = cardIds || [];
    var state = load();
    var due = [];
    for (var i = 0; i < ids.length; i++) {
      var row = state[ids[i]];
      if (row && row.known === true) continue;
      if (!row || typeof row.due !== "number" || row.due <= now) due.push(ids[i]);
    }
    return due;
  }

  function markKnown(id, now) {
    now = typeof now === "number" ? now : Date.now();
    var state = load();
    var card = state[id] ? cloneCard(state[id]) : {
      ease: DEFAULT_EASE,
      interval: 0,
      repetitions: 0,
      due: now,
      lapses: 0,
    };
    card.known = true;
    card.last = now;
    state[id] = card;
    save(state);
    return cloneCard(card);
  }

  global.SRS = {
    STORAGE_KEY: STORAGE_KEY,
    load: load,
    save: save,
    review: review,
    dueCards: dueCards,
    markKnown: markKnown,
    getCardState: function (id) {
      return load()[id] || null;
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
