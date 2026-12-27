/**
 * Read-only GitHub reader for Wiki Stories.
 * The hub /dong-ui/gh-sync.js has no readRaw/readBlob, so this app reads
 * progress-sync itself. Never writes, never prompts, never stores a token.
 *
 *   WikiStoriesReader.hasToken() -> boolean
 *   WikiStoriesReader.readRaw(path)  -> Promise<string|null>
 *   WikiStoriesReader.readBlob(path) -> Promise<Blob|null>
 */
(function (root) {
  "use strict";

  var CONFIG_KEY = "dong-gh-sync";
  var DEFAULT_REPO = "Dong-Xuyong/progress-sync";
  var API = "https://api.github.com/repos/";

  function mockOn() {
    return !!(root.MockStories && root.MockStories.enabled && root.MockStories.enabled());
  }

  function peekConfig() {
    try {
      var cfg = JSON.parse(root.localStorage.getItem(CONFIG_KEY) || "null");
      if (cfg && typeof cfg.token === "string" && cfg.token.trim()) {
        return {
          token: cfg.token.trim(),
          repo: typeof cfg.repo === "string" && cfg.repo.trim() ? cfg.repo.trim() : DEFAULT_REPO,
        };
      }
    } catch (e) {}
    return null;
  }

  function hasToken() {
    return mockOn() || !!peekConfig();
  }

  function cleanPath(path) {
    var clean = String(path || "").replace(/^\/+/, "");
    if (!clean || /(^|\/)\.\.(\/|$)/.test(clean)) return "";
    return clean;
  }

  function requestRaw(path) {
    if (mockOn()) return root.MockStories.raw(path);
    var cfg = peekConfig();
    if (!cfg) return Promise.resolve(null);
    var clean = cleanPath(path);
    if (!clean) return Promise.reject(new Error("Invalid path"));
    var encoded = clean.split("/").map(encodeURIComponent).join("/");
    return fetch(API + cfg.repo + "/contents/" + encoded, {
      method: "GET",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + cfg.token,
        Accept: "application/vnd.github.raw",
      },
    }).then(function (res) {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("GitHub error " + res.status);
      return res;
    });
  }

  function readRaw(path) {
    return requestRaw(path).then(function (res) {
      return res ? res.text() : null;
    });
  }

  function readBlob(path) {
    return requestRaw(path).then(function (res) {
      return res ? res.blob() : null;
    });
  }

  var api = { hasToken: hasToken, readRaw: readRaw, readBlob: readBlob };
  root.WikiStoriesReader = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
