var assert = require("assert");
var fs = require("fs");
var path = require("path");
var src = fs.readFileSync(path.join(__dirname, "private-data.js"), "utf8");

assert.ok(src.indexOf("res.status === 409 || (res.status === 422 && !sha)") !== -1, "create race 422 treated like 409");
assert.ok(src.indexOf("err.status === 409 || err.status === 422") !== -1, "updateJson retries 422");

var puts = [];
global.localStorage = {
  getItem: function () { return JSON.stringify({ token: "test-token" }); },
};
global.window = global;
global.SpeakingMock = { enabled: function () { return false; } };

var files = {};
var reads = 0;
global.fetch = function (url, opts) {
  var method = (opts && opts.method) || "GET";
  var accept = opts && opts.headers && opts.headers.Accept;
  if (method === "PUT") {
    var body = JSON.parse(opts.body);
    puts.push(body);
    if (!body.sha) {
      files["data/user-state.json"] = { sha: "sha-raced", data: { v: 1, raced: true } };
      return Promise.resolve({ status: 422, ok: false, json: function () { return Promise.resolve({}); } });
    }
    files["data/user-state.json"] = {
      sha: "sha-" + puts.length,
      data: JSON.parse(Buffer.from(body.content, "base64").toString("utf8")),
    };
    return Promise.resolve({
      status: 200,
      ok: true,
      json: function () { return Promise.resolve({ content: { sha: files["data/user-state.json"].sha } }); },
    });
  }
  reads += 1;
  if (accept && accept.indexOf("json") !== -1) {
    if (!files["data/user-state.json"]) return Promise.resolve({ status: 404, ok: false });
    var row = files["data/user-state.json"];
    return Promise.resolve({
      status: 200,
      ok: true,
      json: function () {
        return Promise.resolve({
          sha: row.sha,
          encoding: "base64",
          content: Buffer.from(JSON.stringify(row.data)).toString("base64"),
        });
      },
    });
  }
  return Promise.resolve({ status: 404, ok: false });
};

eval(src);

(async function () {
  var merged = await global.PrivateData.updateJson("data/user-state.json", function (remote) {
    return Object.assign({}, remote || {}, { pushed: true });
  }, "test");
  assert.strictEqual(merged.pushed, true);
  assert.strictEqual(merged.raced, true);
  assert.ok(puts.length >= 2, "422 create race retries after re-read");
  assert.ok(puts[puts.length - 1].sha, "retry includes sha");
  console.log("private-data.test.js ok");
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
