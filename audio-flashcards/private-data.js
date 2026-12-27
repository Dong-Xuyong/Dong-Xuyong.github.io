/* Private speaking data: data/ and audio/ live in the private repo Dong-Xuyong/speaking-data.
 * Read and write through the GitHub Contents API with the shared `dong-gh-sync` token (localStorage).
 * No token, or a token without access to speaking-data -> PrivateData.NoAccess error.
 * Never writes to progress-sync. Personal speaking state lives only in speaking-data. */
(function (global) {
  "use strict";
  var REPO = "Dong-Xuyong/speaking-data";
  var API = "https://api.github.com/repos/" + REPO + "/contents/";
  function token() {
    try {
      var cfg = JSON.parse(global.localStorage.getItem("dong-gh-sync") || "null");
      return cfg && typeof cfg.token === "string" && cfg.token.trim() ? cfg.token.trim() : "";
    } catch (e) { return ""; }
  }
  function NoAccess(msg) { var e = new Error(msg); e.noAccess = true; return e; }
  function mock() {
    return global.SpeakingMock && global.SpeakingMock.enabled && global.SpeakingMock.enabled()
      ? global.SpeakingMock
      : null;
  }
  function encodePath(path) {
    return String(path).split("?")[0].split("/").map(function (s) {
      return encodeURIComponent(decodeURIComponent(s));
    }).join("/");
  }
  function headers(accept) {
    return { Authorization: "Bearer " + token(), Accept: accept || "application/vnd.github.raw" };
  }
  async function raw(path) {
    var mocked = mock();
    if (mocked && mocked.raw) return mocked.raw(path);
    var t = token();
    if (!t) throw NoAccess("No sync token");
    var clean = encodePath(path);
    var res = await fetch(API + clean, { cache: "no-store", headers: headers() });
    if (res.status === 401 || res.status === 403 || (res.status === 404 && /index\.json$/.test(clean))) {
      throw NoAccess("Token cannot read " + REPO + " (" + res.status + ")");
    }
    if (!res.ok) throw new Error("Failed to load " + path + " (" + res.status + ")");
    return res;
  }
  async function meta(path) {
    var mocked = mock();
    if (mocked && mocked.meta) return mocked.meta(path);
    var t = token();
    if (!t) throw NoAccess("No sync token");
    var res = await fetch(API + encodePath(path), {
      cache: "no-store",
      headers: headers("application/vnd.github+json"),
    });
    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 403) throw NoAccess("Token cannot read " + REPO);
    if (!res.ok) throw new Error("Failed to stat " + path + " (" + res.status + ")");
    return res.json();
  }
  function fromBase64(b64) {
    return decodeURIComponent(escape(atob(String(b64).replace(/\s/g, ""))));
  }
  function toBase64(text) {
    return btoa(unescape(encodeURIComponent(String(text))));
  }
  async function jsonWithSha(path) {
    var file = await meta(path);
    if (!file) return { data: null, sha: null };
    if (file.content && file.encoding !== "none") {
      return { data: JSON.parse(fromBase64(file.content)), sha: file.sha || null };
    }
    var text = await (await raw(path)).text();
    return { data: JSON.parse(text), sha: file.sha || null };
  }
  async function putJson(path, data, sha, message) {
    var mocked = mock();
    if (mocked && mocked.putJson) return mocked.putJson(path, data, sha, message);
    var t = token();
    if (!t) throw NoAccess("No sync token");
    var body = {
      message: message || ("Update " + path),
      content: toBase64(JSON.stringify(data, null, 2) + "\n"),
    };
    if (sha) body.sha = sha;
    var res = await fetch(API + encodePath(path), {
      method: "PUT",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + t,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (res.status === 409 || (res.status === 422 && !sha)) {
      var conflict = new Error(res.status === 422 ? "Create race" : "SHA conflict");
      conflict.status = res.status;
      throw conflict;
    }
    if (res.status === 401 || res.status === 403) throw NoAccess("Token cannot write " + REPO);
    if (!res.ok) throw new Error("Failed to write " + path + " (" + res.status + ")");
    return res.json().catch(function () { return null; });
  }
  async function updateJson(path, updater, message) {
    var attempt = async function (canRetry) {
      var current = await jsonWithSha(path);
      var next = updater(current.data);
      try {
        await putJson(path, next, current.sha, message);
        return next;
      } catch (err) {
        if (canRetry && err && (err.status === 409 || err.status === 422)) return attempt(false);
        throw err;
      }
    };
    return attempt(true);
  }
  async function tryJson(path) {
    try {
      return await global.PrivateData.json(path);
    } catch (err) {
      if (err && (err.noAccess || /404/.test(String(err.message || "")))) return null;
      throw err;
    }
  }
  var urls = new Map();
  global.PrivateData = {
    repo: REPO,
    hasToken: function () { return !!token() || !!(mock() && mock().enabled()); },
    json: async function (path) { return (await raw(path)).json(); },
    text: async function (path) { return (await raw(path)).text(); },
    tryJson: tryJson,
    jsonWithSha: jsonWithSha,
    putJson: putJson,
    updateJson: updateJson,
    blobUrl: async function (path) {
      if (urls.has(path)) return urls.get(path);
      var blob = await (await raw(path)).blob();
      var u = URL.createObjectURL(new Blob([blob], { type: /\.mp3$/i.test(path) ? "audio/mpeg" : blob.type }));
      urls.set(path, u);
      return u;
    },
    hydrateAudio: function (root) {
      (root || document).querySelectorAll("audio[data-private-src]").forEach(function (el) {
        var p = el.getAttribute("data-private-src");
        el.removeAttribute("data-private-src");
        global.PrivateData.blobUrl(p).then(function (u) { el.src = u; }).catch(function () {});
      });
    }
  };
})(window);
