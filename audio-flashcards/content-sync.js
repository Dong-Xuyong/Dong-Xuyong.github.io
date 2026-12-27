/**
 * Load bundled path/habits/scripts and overlay private speaking-data copies.
 * Merge by id. Bundled files are the fallback when disconnected.
 */
(function (root) {
  "use strict";

  var cache = null;

  function fetchBundled(path) {
    return fetch(path, { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function privateJson(path) {
    if (!root.PrivateData || !root.PrivateData.hasToken || !root.PrivateData.hasToken()) {
      return Promise.resolve(null);
    }
    if (root.PrivateData.tryJson) return root.PrivateData.tryJson(path).catch(function () { return null; });
    return root.PrivateData.json(path).catch(function () { return null; });
  }

  function loadAll() {
    if (cache) return Promise.resolve(cache);
    var core = root.PathCore;
    return Promise.all([
      fetchBundled("data/path.json"),
      fetchBundled("data/habits.json"),
      fetchBundled("data/scripts.json"),
      privateJson("data/path.json"),
      privateJson("data/habits.json"),
      privateJson("data/scripts.json"),
    ]).then(function (rows) {
      var path = core.mergePath(rows[0], rows[3]);
      var habits = core.mergeHabits(rows[1], rows[4], path);
      var scripts = core.mergeScriptsPack(rows[2], rows[5]);
      cache = {
        path: path,
        habits: habits,
        scripts: scripts,
        bundledPath: rows[0],
        synced: !!(rows[3] || rows[4] || rows[5]),
      };
      return cache;
    });
  }

  function reset() { cache = null; }

  root.ContentSync = {
    loadAll: loadAll,
    reset: reset,
  };
})(typeof window !== "undefined" ? window : globalThis);
