/**
 * User-state merge for speaking practice.
 * Per-item updatedAt, tombstones so deletions do not resurrect,
 * unknown keys preserved. DOM-free.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StateSync = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var STATE_KEY = "speaking-user-state-v1";
  var MOCK_STATE_KEY = "speaking-user-state-mock-v1";
  var DIRTY_KEY = "speaking-user-state-dirty-v1";
  var MOCK_DIRTY_KEY = "speaking-user-state-mock-dirty-v1";
  var RATING_PREFIX = "speaking-self-rating:";
  var TAKE_CAP = 40;
  var mockMode = false;

  function isPlain(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function stamp(value) {
    var t = Date.parse(value || "");
    return isFinite(t) ? t : 0;
  }

  function newer(a, b) {
    return stamp(a && a.updatedAt) >= stamp(b && b.updatedAt) ? a : b;
  }

  function emptyState() {
    return {
      v: 1,
      updatedAt: "",
      habits: { ids: [], custom: [], updatedAt: "" },
      stories: {},
      path: { lessons: {}, rungs: {}, updatedAt: "" },
      ratings: {},
      takes: {},
      baseline: { prompt: "", updatedAt: "" },
      tombstones: {},
    };
  }

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function mergeUnknown(base, overlay) {
    var out = clone(base) || {};
    if (!isPlain(overlay)) return out;
    Object.keys(overlay).forEach(function (key) {
      if (out[key] === undefined) out[key] = clone(overlay[key]);
    });
    return out;
  }

  function mergeItemMaps(localMap, remoteMap, tombstones) {
    var ids = {};
    var out = {};
    [localMap, remoteMap].forEach(function (map) {
      if (!isPlain(map)) return;
      Object.keys(map).forEach(function (id) { ids[id] = true; });
    });
    Object.keys(tombstones || {}).forEach(function (id) { ids[id] = true; });
    Object.keys(ids).forEach(function (id) {
      var local = localMap && localMap[id];
      var remote = remoteMap && remoteMap[id];
      var tomb = tombstones && tombstones[id];
      var winner = null;
      if (local && remote) winner = newer(local, remote);
      else winner = local || remote || null;
      if (tomb && winner && stamp(tomb.deletedAt) >= stamp(winner.updatedAt)) {
        return;
      }
      if (tomb && !winner) return;
      if (winner && winner.deleted) return;
      if (winner) out[id] = clone(winner);
    });
    return out;
  }

  function mergeTombstones(a, b) {
    var out = {};
    [a, b].forEach(function (map) {
      if (!isPlain(map)) return;
      Object.keys(map).forEach(function (id) {
        var row = map[id];
        if (!row) return;
        if (!out[id] || stamp(row.deletedAt) >= stamp(out[id].deletedAt)) out[id] = clone(row);
      });
    });
    return out;
  }

  function mergeScalar(local, remote) {
    if (!isPlain(local) && !isPlain(remote)) return local != null ? local : remote;
    if (!isPlain(local)) return clone(remote);
    if (!isPlain(remote)) return clone(local);
    var winner = newer(local, remote);
    var other = winner === local ? remote : local;
    return mergeUnknown(winner, other);
  }

  function mergeState(local, remote) {
    var a = isPlain(local) ? local : emptyState();
    var b = isPlain(remote) ? remote : emptyState();
    var tombstones = mergeTombstones(a.tombstones, b.tombstones);
    var storyTombs = {};
    var takeTombs = {};
    Object.keys(tombstones).forEach(function (key) {
      if (key.indexOf("story:") === 0) storyTombs[key.slice(6)] = tombstones[key];
      if (key.indexOf("take:") === 0) takeTombs[key.slice(5)] = tombstones[key];
    });
    var out = mergeUnknown(emptyState(), a);
    out = mergeUnknown(out, b);
    out.v = 1;
    out.habits = mergeScalar(a.habits, b.habits) || emptyState().habits;
    out.path = mergeScalar(a.path, b.path) || emptyState().path;
    if (!isPlain(out.path.lessons)) out.path.lessons = {};
    if (!isPlain(out.path.rungs)) out.path.rungs = {};
    if (isPlain(a.path) && isPlain(b.path)) {
      out.path.lessons = mergeItemMaps(a.path.lessons, b.path.lessons, {});
      out.path.rungs = mergeItemMaps(a.path.rungs, b.path.rungs, {});
    }
    out.ratings = mergeItemMaps(a.ratings, b.ratings, {});
    out.stories = mergeItemMaps(a.stories, b.stories, storyTombs);
    out.takes = mergeItemMaps(a.takes, b.takes, takeTombs);
    out.baseline = mergeScalar(a.baseline, b.baseline) || emptyState().baseline;
    out.tombstones = tombstones;
    out.updatedAt = stamp(a.updatedAt) >= stamp(b.updatedAt) ? (a.updatedAt || b.updatedAt || "") : (b.updatedAt || "");
    return out;
  }

  function migrateRatings(storage, state) {
    var store = storage;
    var next = isPlain(state) ? clone(state) : emptyState();
    if (!store || typeof store.length !== "number") return next;
    if (!isPlain(next.ratings)) next.ratings = {};
    for (var i = 0; i < store.length; i++) {
      var key = store.key(i);
      if (!key || key.indexOf(RATING_PREFIX) !== 0) continue;
      var slug = key.slice(RATING_PREFIX.length);
      if (!slug || next.ratings[slug]) continue;
      try {
        var parsed = JSON.parse(store.getItem(key) || "null");
        if (!parsed || typeof parsed !== "object") continue;
        next.ratings[slug] = {
          scores: parsed.scores && typeof parsed.scores === "object" ? parsed.scores : {},
          note: typeof parsed.note === "string" ? parsed.note : "",
          updatedAt: parsed.updatedAt || parsed.updated || "",
        };
      } catch (err) { /* skip bad rows */ }
    }
    return next;
  }

  function setMockMode(on) {
    mockMode = !!on;
  }

  function stateKey() {
    return mockMode ? MOCK_STATE_KEY : STATE_KEY;
  }

  function dirtyKey() {
    return mockMode ? MOCK_DIRTY_KEY : DIRTY_KEY;
  }

  function sanitizeTake(take) {
    if (!isPlain(take)) return take;
    var next = clone(take);
    if (next.analysis && typeof next.analysis === "object") {
      delete next.analysis.annotatedHtml;
      if (next.analysis.metrics && typeof next.analysis.metrics === "object") {
        delete next.analysis.metrics.transcript;
      }
    }
    return next;
  }

  function capTakes(takes) {
    var map = isPlain(takes) ? takes : {};
    var rows = Object.keys(map).map(function (id) { return map[id]; }).filter(Boolean);
    var baseline = rows.filter(function (t) { return t.kind === "baseline"; });
    var rest = rows.filter(function (t) { return t.kind !== "baseline"; })
      .sort(function (a, b) { return String(b.createdAt || b.updatedAt || "").localeCompare(String(a.createdAt || a.updatedAt || "")); });
    var keep = baseline.concat(rest.slice(0, Math.max(0, TAKE_CAP - baseline.length)));
    var out = {};
    keep.forEach(function (t) {
      if (t && t.id) out[t.id] = sanitizeTake(t);
    });
    return out;
  }

  function sanitizeState(state) {
    var next = isPlain(state) ? clone(state) : emptyState();
    if (isPlain(next.takes)) {
      Object.keys(next.takes).forEach(function (id) {
        next.takes[id] = sanitizeTake(next.takes[id]);
      });
      next.takes = capTakes(next.takes);
    }
    return next;
  }

  function loadLocal(storage) {
    var store = storage;
    if (!store) return emptyState();
    try {
      var parsed = JSON.parse(store.getItem(stateKey()) || "null");
      var state = isPlain(parsed) ? mergeState(emptyState(), parsed) : emptyState();
      if (!mockMode) state = migrateRatings(store, state);
      return sanitizeState(state);
    } catch (err) {
      return sanitizeState(mockMode ? emptyState() : migrateRatings(store, emptyState()));
    }
  }

  function saveLocal(storage, state) {
    if (!storage) return;
    storage.setItem(stateKey(), JSON.stringify(sanitizeState(state || emptyState())));
  }

  function markDirty(storage, dirty) {
    if (!storage) return;
    if (dirty) storage.setItem(dirtyKey(), "1");
    else storage.removeItem(dirtyKey());
  }

  function isDirty(storage) {
    try { return !!(storage && storage.getItem(dirtyKey()) === "1"); } catch (err) { return false; }
  }

  function localAhead(local, remote) {
    if (!remote) return true;
    var merged = mergeState(local, remote);
    return JSON.stringify(sanitizeState(merged)) !== JSON.stringify(sanitizeState(mergeState(emptyState(), remote)));
  }

  function touch(state, iso) {
    var next = isPlain(state) ? clone(state) : emptyState();
    next.updatedAt = iso || new Date().toISOString();
    return next;
  }

  function putItem(map, id, item, iso) {
    var next = isPlain(map) ? clone(map) : {};
    next[id] = Object.assign({}, item, { updatedAt: iso || new Date().toISOString() });
    return next;
  }

  function deleteItem(state, kind, id, iso) {
    var next = isPlain(state) ? clone(state) : emptyState();
    var when = iso || new Date().toISOString();
    if (!isPlain(next.tombstones)) next.tombstones = {};
    next.tombstones[kind + ":" + id] = { deletedAt: when };
    if (kind === "story" && next.stories) delete next.stories[id];
    if (kind === "take" && next.takes) delete next.takes[id];
    next.updatedAt = when;
    return next;
  }

  return {
    STATE_KEY: STATE_KEY,
    MOCK_STATE_KEY: MOCK_STATE_KEY,
    RATING_PREFIX: RATING_PREFIX,
    TAKE_CAP: TAKE_CAP,
    emptyState: emptyState,
    mergeState: mergeState,
    migrateRatings: migrateRatings,
    loadLocal: loadLocal,
    saveLocal: saveLocal,
    touch: touch,
    putItem: putItem,
    deleteItem: deleteItem,
    setMockMode: setMockMode,
    stateKey: stateKey,
    sanitizeTake: sanitizeTake,
    sanitizeState: sanitizeState,
    capTakes: capTakes,
    markDirty: markDirty,
    isDirty: isDirty,
    localAhead: localAhead,
  };
});
