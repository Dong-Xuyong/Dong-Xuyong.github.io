/**
 * dong-ui GitHub progress sync.
 * Same localStorage key and repo as the other apps (`dong-gh-sync`,
 * Dong-Xuyong/progress-sync). This file never prompts for a token and never
 * writes a token into a data file. readConfig returns null when the key is
 * missing. writeConfig stores { token, repo } in localStorage only.
 * fetchJson is GET. saveJson writes one JSON file with the Contents
 * API, using the stored config.
 *
 *   GhSync.readConfig()                -> { token, repo } | null
 *   GhSync.writeConfig(token)          -> { token, repo } | null
 *   GhSync.fetchJson(cfg, appId)       -> Promise<object|null>
 *   GhSync.saveJson(cfg, appId, data)  -> Promise<object>
 */
(function (global) {
  "use strict";

  var CONFIG_KEY = "dong-gh-sync";
  var DEFAULT_REPO = "Dong-Xuyong/progress-sync";
  var API = "https://api.github.com/repos/";

  function readConfig() {
    var cfg = null;
    try {
      cfg = JSON.parse(global.localStorage.getItem(CONFIG_KEY) || "null");
    } catch (e) {
      return null;
    }
    if (!cfg || typeof cfg.token !== "string" || !cfg.token.trim()) return null;
    var repo = typeof cfg.repo === "string" && cfg.repo.trim() ? cfg.repo.trim() : DEFAULT_REPO;
    return { token: cfg.token.trim(), repo: repo };
  }

  function existingRepo() {
    var cfg = null;
    try {
      cfg = JSON.parse(global.localStorage.getItem(CONFIG_KEY) || "null");
    } catch (e) {
      return DEFAULT_REPO;
    }
    if (cfg && typeof cfg.repo === "string" && cfg.repo.trim()) return cfg.repo.trim();
    return DEFAULT_REPO;
  }

  function writeConfig(token) {
    var trimmed = typeof token === "string" ? token.trim() : "";
    if (!trimmed) return null;
    var cfg = { token: trimmed, repo: existingRepo() };
    try {
      global.localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
    } catch (e) {
      return null;
    }
    return cfg;
  }

  function fromBase64(b64) {
    return decodeURIComponent(escape(atob(String(b64).replace(/\s/g, ""))));
  }

  function toBase64(text) {
    return btoa(unescape(encodeURIComponent(String(text))));
  }

  function request(cfg, path) {
    return fetch(API + cfg.repo + "/" + path, {
      method: "GET",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + cfg.token,
        Accept: "application/vnd.github+json",
      },
    }).then(function (res) {
      if (res.status === 404) return null;
      if (!res.ok) {
        var err = new Error("GitHub error " + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json();
    });
  }

  function parseFile(file) {
    if (!file) return null;
    if (file.content && file.encoding !== "none") {
      return JSON.parse(fromBase64(file.content));
    }
    return null;
  }

  function fetchJson(cfg, appId) {
    if (!cfg || !cfg.token) return Promise.reject(new Error("No GitHub token"));
    return request(cfg, filePath(appId)).then(function (file) {
      if (!file) return null;
      var parsed = parseFile(file);
      if (parsed) return parsed;
      if (!file.sha) throw new Error("GitHub file had no content");
      return request(cfg, "git/blobs/" + file.sha).then(function (blob) {
        var data = parseFile(blob);
        if (!data) throw new Error("GitHub blob had no content");
        return data;
      });
    });
  }

  function parsedFile(cfg, file) {
    var parsed;
    if (!file) return Promise.resolve(null);
    parsed = parseFile(file);
    if (parsed) return Promise.resolve(parsed);
    if (!file.sha) return Promise.reject(new Error("GitHub file had no content"));
    return request(cfg, "git/blobs/" + file.sha).then(function (blob) {
      var data = parseFile(blob);
      if (!data) throw new Error("GitHub blob had no content");
      return data;
    });
  }

  function filePath(appId) {
    var name = String(appId || "").replace(/\.json$/, "");
    return "contents/" + encodeURIComponent(name) + ".json";
  }

  function write(cfg, path, body) {
    return fetch(API + cfg.repo + "/" + path, {
      method: "PUT",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + cfg.token,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }).then(function (res) {
      if (!res.ok) {
        var err = new Error("GitHub error " + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json().catch(function () {
        return null;
      });
    });
  }

  // GET the current sha, then PUT. A 404 creates the file and sends no sha.
  function saveJson(cfg, appId, data) {
    if (!cfg || !cfg.token) return Promise.reject(new Error("No GitHub token"));
    var path = filePath(appId);
    var text = JSON.stringify(data, null, 2) + "\n";
    var body = {
      message: "Save " + String(appId || "").replace(/\.json$/, "") + ".json",
      content: toBase64(text),
    };
    return request(cfg, path).then(function (file) {
      if (file && file.sha) body.sha = file.sha;
      else if (file) throw new Error("GitHub file had no sha");
      return write(cfg, path, body).then(function () {
        return data;
      });
    });
  }

  // Atomically read, transform, and write one JSON file. The sha belongs to
  // the exact document passed to updater. Retry one 409 with a fresh read.
  function updateJson(cfg, appId, updater) {
    if (!cfg || !cfg.token) return Promise.reject(new Error("No GitHub token"));
    if (typeof updater !== "function") return Promise.reject(new Error("No JSON updater"));
    var path = filePath(appId);
    function attempt(canRetry) {
      return request(cfg, path).then(function (file) {
        return parsedFile(cfg, file).then(function (latest) {
          var data = updater(latest);
          var body = {
            message: "Update " + String(appId || "").replace(/\.json$/, ""),
            content: toBase64(JSON.stringify(data, null, 2) + "\n"),
          };
          if (file && file.sha) body.sha = file.sha;
          else if (file) throw new Error("GitHub file had no sha");
          return write(cfg, path, body).then(function () { return data; });
        });
      }).catch(function (error) {
        if (canRetry && error && error.status === 409) return attempt(false);
        throw error;
      });
    }
    return attempt(true);
  }

  var api = {
    readConfig: readConfig,
    writeConfig: writeConfig,
    fetchJson: fetchJson,
    saveJson: saveJson,
    updateJson: updateJson,
  };

  global.GhSync = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
