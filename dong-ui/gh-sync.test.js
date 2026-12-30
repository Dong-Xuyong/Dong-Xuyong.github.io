var assert = require("assert");
var GhSync = require("./gh-sync.js");

var TOKEN = "ghp_supersecret";
var FILE_URL = "https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/year-review.json";

function toBase64(text) {
  return btoa(unescape(encodeURIComponent(String(text))));
}

function storage(raw) {
  var value = raw;
  global.localStorage = {
    getItem: function (key) {
      assert.strictEqual(key, "dong-gh-sync");
      return value;
    },
    setItem: function (key, next) {
      assert.strictEqual(key, "dong-gh-sync");
      value = String(next);
    },
  };
  return global.localStorage;
}

function response(status, body) {
  return {
    status: status,
    ok: status >= 200 && status < 300,
    json: function () {
      return Promise.resolve(body);
    },
  };
}

function install(handlers) {
  var calls = [];
  global.fetch = function (url, opts) {
    opts = opts || {};
    calls.push({ url: String(url), opts: opts });
    return Promise.resolve(handlers(String(url), opts, calls.length - 1));
  };
  return calls;
}

function decoded(content) {
  return decodeURIComponent(escape(atob(String(content).replace(/\s/g, ""))));
}

function run() {
  storage(null);
  global.localStorage = { getItem: function () { throw new Error("blocked"); } };
  assert.strictEqual(GhSync.readConfig(), null);

  storage("not json");
  assert.strictEqual(GhSync.readConfig(), null);
  storage("null");
  assert.strictEqual(GhSync.readConfig(), null);
  storage(JSON.stringify({ token: "  " }));
  assert.strictEqual(GhSync.readConfig(), null);
  storage(JSON.stringify({ token: "  " + TOKEN + "  " }));
  assert.deepStrictEqual(GhSync.readConfig(), {
    token: TOKEN,
    repo: "Dong-Xuyong/progress-sync",
  });
  storage(JSON.stringify({ token: TOKEN, repo: "  other/repo  " }));
  assert.deepStrictEqual(GhSync.readConfig(), { token: TOKEN, repo: "other/repo" });

  storage(null);
  assert.strictEqual(GhSync.writeConfig("  "), null);
  assert.strictEqual(global.localStorage.getItem("dong-gh-sync"), null);
  assert.deepStrictEqual(GhSync.writeConfig("  " + TOKEN + "  "), {
    token: TOKEN,
    repo: "Dong-Xuyong/progress-sync",
  });
  assert.deepStrictEqual(JSON.parse(global.localStorage.getItem("dong-gh-sync")), {
    token: TOKEN,
    repo: "Dong-Xuyong/progress-sync",
  });
  assert.deepStrictEqual(GhSync.readConfig(), {
    token: TOKEN,
    repo: "Dong-Xuyong/progress-sync",
  });
  storage(JSON.stringify({ token: "old-token", repo: "  other/repo  " }));
  assert.deepStrictEqual(GhSync.writeConfig(TOKEN), { token: TOKEN, repo: "other/repo" });
  assert.deepStrictEqual(JSON.parse(global.localStorage.getItem("dong-gh-sync")), {
    token: TOKEN,
    repo: "other/repo",
  });
  storage(JSON.stringify({ repo: "kept/repo" }));
  assert.deepStrictEqual(GhSync.writeConfig(TOKEN), { token: TOKEN, repo: "kept/repo" });
  assert.deepStrictEqual(GhSync.readConfig(), { token: TOKEN, repo: "kept/repo" });

  storage(JSON.stringify({ token: TOKEN }));
  var cfg = GhSync.readConfig();
  var files = {};
  var calls = install(function (url, opts) {
    var method = (opts.method || "GET").toUpperCase();
    assert.strictEqual(url, FILE_URL);
    assert.strictEqual(opts.headers.Authorization, "Bearer " + TOKEN);
    assert.strictEqual(opts.headers.Accept, "application/vnd.github+json");
    assert.strictEqual(JSON.stringify(opts.headers).indexOf("\n"), -1);
    if (method === "GET") {
      if (!files.text) return response(404, null);
      return response(200, { sha: files.sha, encoding: "base64", content: files.content });
    }
    if (method === "PUT") {
      var body = JSON.parse(opts.body);
      var text = decoded(body.content);
      assert.strictEqual(body.message, "Save year-review.json");
      assert.strictEqual(text.indexOf(TOKEN), -1);
      assert.strictEqual(body.content.indexOf(TOKEN), -1);
      assert.strictEqual(body.message.indexOf(TOKEN), -1);
      if (files.sha) assert.strictEqual(body.sha, files.sha);
      else assert.strictEqual(Object.prototype.hasOwnProperty.call(body, "sha"), false);
      files = { sha: files.sha ? "sha-2" : "sha-1", content: body.content, text: text };
      return response(files.sha === "sha-1" ? 201 : 200, { content: { sha: files.sha } });
    }
    throw new Error("unexpected " + method);
  });

  var payload = {
    version: 1,
    year: 2026,
    weeks: [{ n: 1, mark: "+", note: "café — 年 📅" }],
    doMore: ["café — 年 📅"],
    doLess: [],
    listsCustom: false,
    experiment: { item: "Morning pages", start: "2026-03-02", result: "keep" },
  };

  return GhSync.saveJson(null, "year-review", payload).then(function () {
    throw new Error("save without a token should fail");
  }, function (err) {
    assert.strictEqual(err.message, "No GitHub token");
    assert.strictEqual(calls.length, 0);
    return GhSync.fetchJson(cfg, "year-review");
  }).then(function (missing) {
    assert.strictEqual(missing, null);
    return GhSync.saveJson(cfg, "year-review", payload);
  }).then(function (saved) {
    assert.deepStrictEqual(saved, payload);
    assert.strictEqual(files.sha, "sha-1");
    assert.strictEqual(decoded(files.content).indexOf(TOKEN), -1);
    return GhSync.fetchJson(cfg, "year-review.json");
  }).then(function (loaded) {
    assert.deepStrictEqual(loaded, payload);
    return GhSync.saveJson(cfg, "year-review", payload);
  }).then(function () {
    assert.strictEqual(files.sha, "sha-2");
    var put = calls.filter(function (call) { return (call.opts.method || "").toUpperCase() === "PUT"; });
    assert.strictEqual(JSON.parse(put[1].opts.body).sha, "sha-1");
    return GhSync.fetchJson(cfg, "year-review");
  }).then(function (again) {
    assert.deepStrictEqual(again, payload);
    global.fetch = function () {
      return Promise.resolve(response(401, { message: TOKEN }));
    };
    return GhSync.fetchJson(cfg, "year-review");
  }).then(function () {
    throw new Error("401 should fail");
  }, function (err) {
    assert.strictEqual(err.message, "GitHub error 401");
    assert.strictEqual(err.message.indexOf(TOKEN), -1);
    var wrapped = toBase64(JSON.stringify({ ok: true, note: "line" })).replace(/(.{8})/g, "$1\n");
    global.fetch = function (url) {
      assert.strictEqual(String(url), FILE_URL);
      return Promise.resolve(response(200, { sha: "wrap", encoding: "base64", content: wrapped }));
    };
    return GhSync.fetchJson(cfg, "year-review");
  }).then(function (wrappedFile) {
    assert.deepStrictEqual(wrappedFile, { ok: true, note: "line" });
    global.fetch = function () {
      return Promise.resolve(response(409, null));
    };
    return GhSync.saveJson(cfg, "year-review", payload);
  }).then(function () {
    throw new Error("409 should fail");
  }, function (err) {
    assert.strictEqual(err.message, "GitHub error 409");
    var reads = 0;
    var puts = 0;
    var seen = [];
    global.fetch = function (url, opts) {
      var method = ((opts && opts.method) || "GET").toUpperCase();
      assert.strictEqual(String(url), FILE_URL);
      if (method === "GET") {
        reads += 1;
        return Promise.resolve(response(200, {
          sha: "sha-" + reads,
          encoding: "base64",
          content: toBase64(JSON.stringify({ value: reads })),
        }));
      }
      puts += 1;
      var body = JSON.parse(opts.body);
      assert.strictEqual(body.message, "Update year-review");
      assert.strictEqual(body.sha, "sha-" + reads);
      if (puts === 1) return Promise.resolve(response(409, null));
      return Promise.resolve(response(200, {}));
    };
    return GhSync.updateJson(cfg, "year-review", function (latest) {
      seen.push(latest.value);
      return { value: latest.value + 10 };
    }).then(function (updated) {
      assert.deepStrictEqual(seen, [1, 2]);
      assert.deepStrictEqual(updated, { value: 12 });
      assert.strictEqual(reads, 2);
      assert.strictEqual(puts, 2);
    });
  });
}

run().then(function () {
  console.log("gh-sync.test.js: ok");
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
