var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var YearReview = require("./app.js");

var STAMP_1 = "2026-03-01T10:00:00+00:00";
var STAMP_2 = "2026-03-02T10:00:00+00:00";

function row(n, source, stamp, extras) {
  return Object.assign({
    n: n,
    mark: "",
    note: "",
    source: source,
    updatedAt: stamp,
    signals: {
      moodAvg: null,
      energyAvg: null,
      trainingSessions: null,
      thesisHours: null,
      thesisCommits: null,
      appsSubmitted: null,
      crewJobs: [],
    },
    goalChecks: { thesis: null, training: null, applications: null, mood: null },
  }, extras || {});
}

function file(weeks) {
  return {
    app: "year-review",
    version: 2,
    year: 2026,
    updatedAt: STAMP_1,
    weeks: weeks || [],
    doMore: [],
    doLess: [],
    experiment: { item: "", start: null, verdict: null, goal: null },
  };
}

test("weekSpan preserves the Jan 1 blocks and eight-day final week", function () {
  assert.deepEqual(YearReview.weekSpan(1), { n: 1, start: "2026-01-01", end: "2026-01-07", label: "1–7 Jan" });
  assert.deepEqual(YearReview.weekSpan(5), { n: 5, start: "2026-01-29", end: "2026-02-04", label: "29 Jan–4 Feb" });
  assert.deepEqual(YearReview.weekSpan(52), { n: 52, start: "2026-12-24", end: "2026-12-31", label: "24–31 Dec" });
  assert.equal(YearReview.weekSpan(0), null);
});

test("normalizes v1 rows to the complete v2 contract", function () {
  var state = YearReview.normalize({
    year: 2026,
    weeks: [
      { n: 1, mark: "+", note: "Shipped" },
      { n: 2, mark: "", note: "" },
      { n: 3, mark: "−", note: "Too late" },
    ],
    experiment: { item: "Walk", start: "", result: "keep" },
    listsCustom: false,
  });
  var saved = YearReview.serialize(state, STAMP_1);
  assert.equal(saved.app, "year-review");
  assert.equal(saved.version, 2);
  assert.equal(saved.year, 2026);
  assert.equal(saved.weeks.length, 52);
  assert.equal(saved.weeks[0].source, "dong");
  assert.equal(saved.weeks[1].source, "auto");
  assert.equal(saved.weeks[2].mark, "-");
  assert.equal(saved.weeks[2].source, "dong");
  assert.deepEqual(saved.weeks[1].signals, {
    moodAvg: null,
    energyAvg: null,
    trainingSessions: null,
    thesisHours: null,
    thesisCommits: null,
    appsSubmitted: null,
    crewJobs: [],
  });
  assert.deepEqual(saved.weeks[1].goalChecks, { thesis: null, training: null, applications: null, mood: null });
  assert.deepEqual(saved.experiment, { item: "Walk", start: null, verdict: "keep", goal: null });
  assert.equal(Object.hasOwn(saved, "listsCustom"), false);
  assert.match(saved.updatedAt, /[+-]\d{2}:\d{2}$/);
  assert.equal(saved.updatedAt.endsWith("Z"), false);
});

test("merge keeps a dong row whole from either side", function () {
  var localDong = row(8, "dong", STAMP_1, {
    mark: "+",
    note: "Mine",
    signals: { moodAvg: 4, crewJobs: [] },
    goalChecks: { thesis: "pass" },
  });
  var remoteAuto = row(8, "auto", STAMP_2, {
    mark: "-",
    note: "Robot",
    signals: { moodAvg: 2, crewJobs: [] },
    goalChecks: { thesis: "fail" },
  });
  var merged = YearReview.mergeDocuments(file([localDong]), file([remoteAuto]));
  assert.equal(merged.weeks[7].note, "Mine");
  assert.equal(merged.weeks[7].signals.moodAvg, 4);

  merged = YearReview.mergeDocuments(file([remoteAuto]), file([localDong]));
  assert.equal(merged.weeks[7].note, "Mine");
  assert.equal(merged.weeks[7].source, "dong");
});

test("merge chooses the newer auto row whole and never drops a week", function () {
  var older = row(3, "auto", STAMP_1, {
    note: "Old",
    signals: { moodAvg: 2.5, thesisCommits: 1, crewJobs: [{ id: "a", title: "Old job" }] },
    goalChecks: { thesis: "fail", training: null, applications: null, mood: "fail" },
  });
  var newer = row(3, "auto", STAMP_2, {
    note: "New",
    signals: { moodAvg: 4.2, thesisCommits: 5, crewJobs: [{ id: "b", title: "New job" }] },
    goalChecks: { thesis: "pass", training: "pass", applications: null, mood: "pass" },
  });
  var merged = YearReview.mergeDocuments(file([older, row(1, "auto", STAMP_1)]), file([newer, row(52, "auto", STAMP_1)]));
  assert.equal(merged.weeks.length, 52);
  assert.deepEqual(merged.weeks.map(function (week) { return week.n; }), Array.from({ length: 52 }, function (_, i) { return i + 1; }));
  assert.equal(merged.weeks[2].note, "New");
  assert.equal(merged.weeks[2].signals.thesisCommits, 5);
  assert.equal(merged.weeks[2].goalChecks.training, "pass");
});

test("merge preserves unknown keys", function () {
  var remote = file([row(1, "auto", STAMP_2, { futureWeekKey: "keep" })]);
  remote.futureTopKey = { keep: true };
  var merged = YearReview.serialize(YearReview.mergeDocuments(file([row(1, "auto", STAMP_1)]), remote), STAMP_2);
  assert.deepEqual(merged.futureTopKey, { keep: true });
  assert.equal(merged.weeks[0].futureWeekKey, "keep");
});

test("override and reset only change ownership, mark, note, and timestamp", function () {
  var original = YearReview.normalize(file([row(4, "auto", STAMP_1, {
    mark: "+",
    note: "Auto note",
    signals: { moodAvg: 3.4, thesisCommits: 2, crewJobs: [{ id: "1", title: "Crew task" }] },
    goalChecks: { thesis: "pass", training: "fail", applications: null, mood: "pass" },
  })]));
  var overridden = YearReview.overrideWeek(original, 4, "-", "Dong note", STAMP_2);
  assert.equal(overridden.weeks[3].source, "dong");
  assert.equal(overridden.weeks[3].mark, "-");
  assert.equal(overridden.weeks[3].note, "Dong note");
  assert.deepEqual(overridden.weeks[3].signals, original.weeks[3].signals);
  assert.deepEqual(overridden.weeks[3].goalChecks, original.weeks[3].goalChecks);

  var reset = YearReview.resetWeek(overridden, 4, "2026-03-03T10:00:00+00:00");
  assert.equal(reset.weeks[3].source, "auto");
  assert.equal(reset.weeks[3].mark, "-");
  assert.equal(reset.weeks[3].note, "Dong note");
  assert.deepEqual(reset.weeks[3].signals, original.weeks[3].signals);
});

test("an intentional reset survives merge with the previously saved dong row", function () {
  var remote = file([row(4, "dong", STAMP_1, { mark: "+", note: "Dong" })]);
  var state = YearReview.resetWeek(YearReview.normalize(remote), 4, STAMP_2);
  var payload = YearReview.prepareSave(state, remote, STAMP_2);
  assert.equal(payload.weeks[3].source, "auto");
  assert.equal(payload.weeks[3].note, "Dong");
});

test("derives deduplicated and trimmed lists until stored lists exist", function () {
  var state = YearReview.normalize(file([
    row(1, "auto", STAMP_1, { mark: "+", note: "  Ship it  " }),
    row(2, "auto", STAMP_1, { mark: "+", note: "ship it" }),
    row(3, "auto", STAMP_1, { mark: "-", note: " Late nights " }),
  ]));
  assert.deepEqual(state.doMore, ["Ship it"]);
  assert.deepEqual(state.doLess, ["Late nights"]);
  assert.deepEqual(YearReview.serialize(state, STAMP_1).doMore, []);
  state = YearReview.setLists(state, "doMore", ["Walk", " walk ", "", "Read"]);
  assert.deepEqual(state.doMore, ["Walk", "Read"]);
  assert.deepEqual(YearReview.serialize(state, STAMP_1).doMore, ["Walk", "Read"]);
});

test("starts an experiment from top Do more and a passing current goal", function () {
  var state = YearReview.normalize(file([
    row(10, "auto", STAMP_1, { mark: "+", note: "Morning pages", goalChecks: { thesis: null, training: "pass", applications: null, mood: null } }),
  ]));
  state = YearReview.startExperiment(state, "2026-03-05", 10);
  assert.deepEqual(state.experiment, { item: "Morning pages", start: "2026-03-05", verdict: null, goal: "training" });
  assert.equal(YearReview.experimentReady(state.experiment, "2026-03-18"), false);
  assert.equal(YearReview.experimentReady(state.experiment, "2026-03-19"), true);
  state = YearReview.setExperiment(state, { verdict: "tweak", goal: "mood" });
  assert.equal(state.experiment.verdict, "tweak");
  assert.equal(state.experiment.goal, "mood");
});

test("null goal checks render as accessible hollow dots", function () {
  var dots = YearReview.goalDots({ thesis: "pass", training: "fail", applications: null, mood: null });
  assert.equal(dots[0].className, "yr-goal-dot yr-goal-dot--pass");
  assert.equal(dots[2].className, "yr-goal-dot yr-goal-dot--empty");
  assert.equal(dots[2].ariaLabel, "Applications: no data");
  var css = fs.readFileSync(path.join(__dirname, "app.css"), "utf8");
  assert.match(css, /\.yr-goal-dot--empty\s*\{[^}]*border:[^}]*background:\s*transparent/s);
});

test("page is read-mostly and keeps sync, title link, and theme controls", function () {
  var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  var script = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  assert.match(html, /<a class="dx-title-link" href="https:\/\/dong-xuyong\.github\.io\/" aria-label="Back to apps hub">Year Review<\/a>/);
  assert.doesNotMatch(html, /class="dx-home"/);
  assert.match(html, /id="this-week-goals"/);
  assert.match(html, /id="weeks"/);
  assert.match(html, /id="week-sheet"/);
  assert.match(html, /data-dong-theme-toggle/);
  assert.doesNotMatch(html, /placeholder="Note"/);
  assert.doesNotMatch(script, /prompt\(/);
  assert.match(script, /fetchJson\(cfg, "year-review"\)/);
  assert.match(script, /updateJson\(cfg, "year-review"/);
});
