var assert = require("assert");
var fs = require("fs");
var path = require("path");
var YearReview = require("./app.js");
var GhSync = require("../dong-ui/gh-sync.js");

var page = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
var appSrc = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
var syncSrc = fs.readFileSync(path.join(__dirname, "../dong-ui/gh-sync.js"), "utf8");
var home = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");

function addDays(iso, days) {
  var parts = iso.split("-");
  var dt = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2] + days));
  var m = dt.getUTCMonth() + 1;
  var d = dt.getUTCDate();
  return dt.getUTCFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
}

var seen = {};
var n;
var span;
var day;
for (n = 1; n <= 52; n++) {
  span = YearReview.weekSpan(n);
  assert.ok(span, n);
  assert.strictEqual(span.n, n);
  day = span.start;
  while (day <= span.end) {
    assert.strictEqual(seen[day], undefined, day);
    seen[day] = n;
    day = addDays(day, 1);
  }
}
day = "2026-01-01";
while (day <= "2026-12-31") {
  assert.ok(seen[day], day);
  day = addDays(day, 1);
}
assert.strictEqual(Object.keys(seen).length, 365);
assert.strictEqual(YearReview.weekSpan(1).start, "2026-01-01");
assert.strictEqual(YearReview.weekSpan(1).end, "2026-01-07");
assert.strictEqual(YearReview.weekSpan(1).label, "1–7 Jan");
assert.strictEqual(YearReview.weekSpan(5).start, "2026-01-29");
assert.strictEqual(YearReview.weekSpan(5).end, "2026-02-04");
assert.strictEqual(YearReview.weekSpan(5).label, "29 Jan–4 Feb");
assert.strictEqual(YearReview.weekSpan(52).start, "2026-12-24");
assert.strictEqual(YearReview.weekSpan(52).end, "2026-12-31");
assert.strictEqual(YearReview.weekSpan(52).label, "24–31 Dec");
assert.strictEqual(YearReview.weekSpan(0), null);
assert.strictEqual(YearReview.weekSpan(53), null);
assert.strictEqual(YearReview.weekSpan(1.5), null);

assert.strictEqual(YearReview.experimentHint(""), "");
assert.strictEqual(YearReview.experimentHint("2026-02-31"), "");
assert.strictEqual(YearReview.experimentHint("soon"), "");
assert.strictEqual(YearReview.experimentHint("2026-03-02"), "Ends 15 Mar");
assert.strictEqual(YearReview.experimentHint("2026-12-20"), "Ends 2 Jan 2027");

var empty = YearReview.emptyState();
assert.strictEqual(empty.weeks.length, 52);
assert.deepStrictEqual(YearReview.summary(empty), {
  plus: 0,
  minus: 0,
  blank: 52,
  text: "0 + · 0 − · 52 blank",
});
assert.strictEqual(YearReview.setMark(empty, 3, "x"), empty);
assert.strictEqual(YearReview.setMark(empty, 99, "+"), empty);

var state = YearReview.setMark(empty, 10, "+");
state = YearReview.setNote(state, 10, "  Late run  ");
state = YearReview.setMark(state, 2, "+");
state = YearReview.setNote(state, 2, "Ship the review");
state = YearReview.setMark(state, 4, "−");
state = YearReview.setNote(state, 4, "Late nights");
state = YearReview.setMark(state, 6, "+");
state = YearReview.setNote(state, 6, "   ");
assert.deepStrictEqual(state.doMore, ["Ship the review", "Late run"]);
assert.deepStrictEqual(state.doLess, ["Late nights"]);
assert.strictEqual(state.listsCustom, false);
assert.strictEqual(state.weeks[3].mark, "-");
assert.deepStrictEqual(YearReview.summary(state), {
  plus: 3,
  minus: 1,
  blank: 48,
  text: "3 + · 1 − · 48 blank",
});

var custom = YearReview.setLists(state, "doMore", ["Ship the review", "Walk", ""]);
custom = YearReview.setNote(custom, 2, "Changed the week");
assert.strictEqual(custom.listsCustom, true);
assert.deepStrictEqual(custom.doMore, ["Ship the review", "Walk", ""]);
assert.deepStrictEqual(custom.doLess, ["Late nights"]);
assert.deepStrictEqual(YearReview.serialize(custom).doMore, ["Ship the review", "Walk"]);

var reset = YearReview.resetLists(custom);
assert.strictEqual(reset.listsCustom, false);
assert.deepStrictEqual(reset.doMore, ["Changed the week", "Late run"]);
assert.deepStrictEqual(reset.doLess, ["Late nights"]);

var moved = YearReview.setMark(reset, 2, "-");
assert.deepStrictEqual(moved.doMore, ["Late run"]);
assert.deepStrictEqual(moved.doLess, ["Changed the week", "Late nights"]);
var cleared = YearReview.setMark(moved, 2, "");
assert.deepStrictEqual(cleared.doMore, ["Late run"]);
assert.deepStrictEqual(cleared.doLess, ["Late nights"]);

var experiment = YearReview.setExperiment(cleared, {
  item: "Morning pages",
  start: "2026-03-02",
  result: "tweak",
});
experiment = YearReview.setExperiment(experiment, { result: "nope", start: "March" });
assert.strictEqual(experiment.experiment.item, "Morning pages");
assert.strictEqual(experiment.experiment.start, "");
assert.strictEqual(experiment.experiment.result, "");
experiment = YearReview.setExperiment(experiment, { start: "2026-12-20", result: "drop" });
assert.deepStrictEqual(experiment.experiment, {
  item: "Morning pages",
  start: "2026-12-20",
  result: "drop",
});

var file = YearReview.serialize(experiment);
var back = YearReview.normalize(file);
assert.deepStrictEqual(YearReview.serialize(back), file);
assert.strictEqual(back.weeks[1].note, "Changed the week");
assert.strictEqual(file.version, 1);
assert.strictEqual(file.year, 2026);
assert.strictEqual(file.weeks.length, 52);
assert.strictEqual(JSON.stringify(file).indexOf("ghp_"), -1);

assert.deepStrictEqual(YearReview.normalize(null), empty);
assert.deepStrictEqual(YearReview.normalize("nope"), empty);
var fromMap = YearReview.normalize({
  weeks: { "2": { mark: "+", note: "Ok" }, "9": { mark: "PLUS", note: 4 } },
});
assert.strictEqual(fromMap.weeks[1].mark, "+");
assert.strictEqual(fromMap.weeks[1].note, "Ok");
assert.strictEqual(fromMap.weeks[8].mark, "");
assert.deepStrictEqual(fromMap.doMore, ["Ok"]);
assert.strictEqual(fromMap.listsCustom, false);

var kept = YearReview.normalize({
  weeks: [{ n: 2, mark: "+", note: "Ok" }],
  doMore: ["Keep this"],
  doLess: [],
});
assert.strictEqual(kept.listsCustom, true);
assert.deepStrictEqual(kept.doMore, ["Keep this"]);

var forced = YearReview.normalize({
  weeks: [{ n: 2, mark: "+", note: "Ok" }],
  doMore: ["Keep this"],
  listsCustom: false,
});
assert.strictEqual(forced.listsCustom, false);
assert.deepStrictEqual(forced.doMore, ["Ok"]);

var badExperiment = YearReview.normalize({
  experiment: { item: "X", start: "2026-02-02", result: "ship" },
});
assert.deepStrictEqual(badExperiment.experiment, { item: "X", start: "2026-02-02", result: "" });

assert.ok(page.indexOf('href="/"') !== -1);
assert.ok(page.indexOf("Do more") !== -1);
assert.ok(page.indexOf("Do less") !== -1);
assert.ok(page.indexOf(">Keep<") !== -1);
assert.ok(page.indexOf(">Tweak<") !== -1);
assert.ok(page.indexOf(">Drop<") !== -1);
assert.ok(page.indexOf('id="exp-item"') !== -1);
assert.ok(page.indexOf('id="exp-start"') !== -1);
assert.ok(page.indexOf("gh-sync.js") !== -1);
assert.strictEqual(page.indexOf('type="password"'), -1);
assert.strictEqual(page.indexOf("token"), -1);
assert.strictEqual(page.indexOf("ghp_"), -1);
assert.strictEqual(page.indexOf('id="alerts"'), -1);
assert.strictEqual(appSrc.indexOf("prompt("), -1);
assert.strictEqual(appSrc.indexOf("alert("), -1);
assert.strictEqual(appSrc.indexOf("localStorage."), -1);
assert.strictEqual(appSrc.indexOf("getItem("), -1);
assert.strictEqual(appSrc.indexOf("setItem("), -1);
assert.ok(appSrc.indexOf('saveJson(cfg, "year-review"') !== -1);
assert.ok(appSrc.indexOf('fetchJson(cfg, "year-review"') !== -1);
assert.ok(syncSrc.indexOf('CONFIG_KEY = "dong-gh-sync"') !== -1);
assert.ok(syncSrc.indexOf("Dong-Xuyong/progress-sync") !== -1);
assert.ok(home.indexOf('data-tile="year-review" href="/year-review/"') !== -1);
assert.strictEqual(home.indexOf('id="alerts"'), -1);
assert.ok(fs.existsSync(path.join(__dirname, "../assets/art/year-review.svg")));

function decoded(content) {
  return decodeURIComponent(escape(atob(String(content).replace(/\s/g, ""))));
}

global.localStorage = {
  getItem: function () {
    return JSON.stringify({ token: "ghp_roundtrip", repo: "Dong-Xuyong/progress-sync" });
  },
};
var stored = null;
global.fetch = function (url, opts) {
  opts = opts || {};
  var method = (opts.method || "GET").toUpperCase();
  assert.strictEqual(String(url), "https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/year-review.json");
  assert.strictEqual(opts.headers.Authorization, "Bearer ghp_roundtrip");
  if (method === "GET") {
    if (!stored) return Promise.resolve({ status: 404, ok: false, json: function () { return Promise.resolve(null); } });
    return Promise.resolve({
      status: 200,
      ok: true,
      json: function () {
        return Promise.resolve({ sha: stored.sha, encoding: "base64", content: stored.content });
      },
    });
  }
  var body = JSON.parse(opts.body);
  var text = decoded(body.content);
  assert.strictEqual(text.indexOf("ghp_roundtrip"), -1);
  if (stored) assert.strictEqual(body.sha, stored.sha);
  stored = { sha: "sha-saved", content: body.content, text: text };
  return Promise.resolve({ status: 201, ok: true, json: function () { return Promise.resolve({ content: { sha: "sha-saved" } }); } });
};

var cfg = GhSync.readConfig();
GhSync.saveJson(cfg, "year-review", file).then(function () {
  return GhSync.fetchJson(cfg, "year-review");
}).then(function (loaded) {
  assert.deepStrictEqual(loaded, file);
  assert.deepStrictEqual(YearReview.normalize(loaded), back);
  console.log("year-review/app.test.js: ok");
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
