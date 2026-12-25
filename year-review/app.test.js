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

var PEOPLE_EMPTY = "No confirmed new people logged yet — add a line in your evening journal to track people, places & things learned";

function flatGrowth(category) {
  return category.groups.reduce(function (all, group) {
    return all.concat(group.items);
  }, []);
}

function growthFixture() {
  return {
    updatedAt: "2026-12-17T15:46:26+00:00",
    source: "auto",
    notes: "Only confirmed items are counted.",
    categories: {
      people: {
        label: "New people met",
        items: [
          { date: "2026-06-18", week: "2026-W25", name: "  ", note: "blank", confirmed: false },
          { date: "2026-06-18", week: "2026-W25", name: "Vin", note: "Unclear if new", source: "journal", confirmed: false },
          { date: "2026-09-23", week: "2026-W39", name: "Interview panel", note: "Names not written down", confirmed: false },
        ],
      },
      places: {
        label: "New places visited",
        items: [
          { date: "2026-04-22", week: "2026-W17", name: "City library", note: "First visit", confirmed: true },
          { date: "2026-10-05", week: "2026-W41", name: "São Mamede", note: "Finished a 10 km", confirmed: true },
          { date: "2026-10-10", week: "2026-W41", name: "Famalicão", note: "Evening match", confirmed: true },
          { date: "2026-11-28", week: "2026-W48", name: "The Build Room", note: "Planned, not confirmed", confirmed: false },
          { date: "2026-10-02", week: "2026-W40", name: "Riverside hall", note: "A late gala" },
        ],
      },
      learned: {
        label: "New things learned",
        items: [
          { date: "2026-07-20", week: "2026-W30", name: "Mandarin", note: "Word tracking started", confirmed: true },
          { date: "not-a-date", week: "2026-W45", name: "Cloud notes", note: "EC2 billing", confirmed: true },
        ],
      },
    },
    weekly: {
      "2026-W41": { people: 0, places: 2, learned: 0 },
      soon: { people: 9, places: 9, learned: 9 },
      "2026-W17": { people: 0, places: 1, learned: 0 },
      "2026-W25": { people: 0, places: 0, learned: 0 },
      "2026-W30": { people: 0, places: 0, learned: 1 },
      "2026-W40": { people: "1", places: 1, learned: -3 },
      "2026-W48": { people: 0, places: 0, learned: 0 },
    },
  };
}

test("growth counts confirmed items only and hides drafts until asked", function () {
  var raw = growthFixture();
  var snapshot = JSON.parse(JSON.stringify(raw));
  var model = YearReview.growthModel(raw);
  var people = model.categories[0];
  var places = model.categories[1];
  var learned = model.categories[2];
  var shown;
  assert.deepEqual(raw, snapshot);
  assert.equal(model.missing, false);
  assert.equal(people.label, "New People");
  assert.equal(people.confirmedCount, 0);
  assert.equal(people.unconfirmedCount, 2);
  assert.equal(people.empty, true);
  assert.equal(people.emptyMessage, PEOPLE_EMPTY);
  assert.deepEqual(flatGrowth(people), []);
  assert.equal(places.confirmedCount, 4);
  assert.equal(places.unconfirmedCount, 1);
  assert.equal(places.empty, false);
  assert.deepEqual(flatGrowth(places).map(function (item) { return item.name; }), [
    "Famalicão", "São Mamede", "Riverside hall", "City library",
  ]);
  assert.equal(flatGrowth(places)[0].dateLabel, "10 Oct");
  assert.equal(flatGrowth(places)[0].week, "2026-W41");
  assert.equal(flatGrowth(places)[0].note, "Evening match");
  assert.equal(flatGrowth(places)[0].badge, "");
  assert.equal(places.groups[0].week, "2026-W41");
  assert.equal(learned.confirmedCount, 2);
  assert.equal(flatGrowth(learned)[0].name, "Cloud notes");
  assert.equal(flatGrowth(learned)[0].dateLabel, "");
  assert.equal(flatGrowth(learned)[0].week, "2026-W45");
  assert.equal(model.unconfirmedTotal, 3);
  assert.equal(model.toggleLabel, "Show unconfirmed (3)");

  shown = YearReview.growthModel(raw, { showUnconfirmed: true });
  assert.equal(shown.categories[0].confirmedCount, 0);
  assert.equal(shown.categories[0].empty, true);
  assert.equal(shown.toggleLabel, "Hide unconfirmed");
  assert.deepEqual(flatGrowth(shown.categories[0]).map(function (item) {
    return item.name + "|" + item.badge;
  }), ["Interview panel|Draft / unconfirmed", "Vin|Draft / unconfirmed"]);
  assert.equal(flatGrowth(shown.categories[1]).some(function (item) { return item.name === "The Build Room"; }), true);
  assert.equal(flatGrowth(shown.categories[0])[1].date, "2026-06-18");
  assert.equal(flatGrowth(shown.categories[0])[1].note, "Unclear if new");
});

test("weekly strip renders growth.weekly without counting drafts", function () {
  var model = YearReview.growthModel(growthFixture());
  assert.deepEqual(model.weekly.map(function (week) {
    return [week.week, week.weekLabel, week.people, week.places, week.learned, week.total, week.height];
  }), [
    ["2026-W17", "W17", 0, 1, 0, 1, 50],
    ["2026-W25", "W25", 0, 0, 0, 0, 0],
    ["2026-W30", "W30", 0, 0, 1, 1, 50],
    ["2026-W40", "W40", 0, 1, 0, 1, 50],
    ["2026-W41", "W41", 0, 2, 0, 2, 100],
    ["2026-W48", "W48", 0, 0, 0, 0, 0],
  ]);
  assert.equal(model.weeklyMax, 2);
  assert.equal(model.weekly[4].segments[1].share, 1);
  assert.equal(model.weekly[4].ariaLabel, "2026-W41: 0 people, 2 places, 0 things learned");
  assert.equal(model.weekly[0].ariaLabel, "2026-W17: 0 people, 1 place, 0 things learned");
  assert.equal(model.weekly[2].ariaLabel, "2026-W30: 0 people, 0 places, 1 thing learned");
  assert.match(model.stripLabel, /2026-W17: 0 people, 1 place, 0 things learned\. 2026-W25:/);
  assert.equal(model.weekly.some(function (week) { return week.week === "soon"; }), false);
  assert.equal(model.weekly.filter(function (week) { return week.week === "2026-W25"; })[0].people, 0);
  assert.equal(model.weekly.filter(function (week) { return week.week === "2026-W48"; })[0].places, 0);
});

test("missing or broken growth does not invent entries or break weeks", function () {
  var state = YearReview.normalize(file([row(1, "auto", STAMP_1, { mark: "+", note: "Gym" })]));
  var model = YearReview.growthModel(state.growth);
  var weird;
  var emptyLog;
  assert.equal(model.missing, true);
  assert.equal(model.toggleLabel, "");
  assert.equal(model.stripLabel, "");
  assert.deepEqual(model.weekly, []);
  assert.equal(model.categories.length, 3);
  assert.deepEqual(model.categories.map(function (cat) { return cat.confirmedCount; }), [0, 0, 0]);
  assert.equal(model.categories[0].empty, true);
  assert.equal(model.categories[0].emptyMessage, PEOPLE_EMPTY);
  assert.equal(model.categories[1].emptyMessage.indexOf("No confirmed new places logged yet"), 0);
  assert.equal(Object.hasOwn(YearReview.serialize(state, STAMP_1), "growth"), false);
  assert.equal(state.weeks.length, 52);
  assert.equal(state.weeks[0].note, "Gym");

  weird = YearReview.normalize({ weeks: [{ n: 2, mark: "-", note: "Hard" }], growth: "later" });
  assert.equal(weird.weeks[1].mark, "-");
  assert.equal(weird.weeks[1].note, "Hard");
  assert.equal(YearReview.growthModel(weird.growth).missing, true);
  assert.equal(YearReview.serialize(weird, STAMP_1).growth, "later");

  emptyLog = YearReview.growthModel({ categories: null, weekly: { "2026-W01": null, nope: { people: 4 } } });
  assert.equal(emptyLog.missing, false);
  assert.equal(emptyLog.categories[2].empty, true);
  assert.equal(emptyLog.weekly.length, 1);
  assert.equal(emptyLog.weekly[0].people, 0);
  assert.equal(emptyLog.weekly[0].total, 0);
  assert.equal(emptyLog.weekly[0].height, 0);
});

test("a week override save keeps the growth log intact", function () {
  var raw = file([row(4, "auto", STAMP_1, { mark: "+", note: "Gym" })]);
  var state;
  var payload;
  raw.growth = growthFixture();
  state = YearReview.overrideWeek(YearReview.normalize(raw), 4, "-", "Hard week", STAMP_2);
  payload = YearReview.prepareSave(state, raw, STAMP_2);
  assert.equal(payload.weeks.length, 52);
  assert.equal(payload.weeks[3].source, "dong");
  assert.equal(payload.weeks[3].note, "Hard week");
  assert.equal(payload.weeks[3].mark, "-");
  assert.deepEqual(payload.growth, raw.growth);
  assert.equal(payload.growth.categories.people.items[1].confirmed, false);
});

test("growth view sits beside the week overview", function () {
  var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  var script = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  var css = fs.readFileSync(path.join(__dirname, "app.css"), "utf8");
  var reviewChunk = html.slice(html.indexOf('id="review"'), html.indexOf('id="growth"'));
  assert.match(html, /id="view-weeks"[^>]*>Weeks</);
  assert.match(html, /id="view-growth"[^>]*>Growth</);
  assert.match(html, /id="growth-cards"/);
  assert.match(html, /id="growth-weekly"/);
  assert.match(html, /id="growth-unconfirmed"/);
  assert.match(html, /id="weeks"/);
  assert.match(html, /id="this-week-goals"/);
  assert.equal(reviewChunk.indexOf("growth-cards"), -1);
  assert.match(script, /No confirmed new people logged yet — add a line in your evening journal to track people, places & things learned/);
  assert.match(script, /Show unconfirmed \(/);
  assert.match(script, /Draft \/ unconfirmed/);
  assert.match(css, /\.yr-growth-strip\s*\{/);
  assert.match(css, /\.yr-draft\s*\{/);
  assert.match(css, /\.yr-growth-empty\s*\{/);
});

test("page uses dong-ui topbar, removes theme toggle, and keeps sync contracts", function () {
  var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  var script = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  assert.match(html, /class="dong-topbar nav-glass"/);
  assert.match(html, /<h1 class="dong-topbar__title"><a href="\/" aria-label="Back to Hub"[^>]*>Year Review<\/a><\/h1>/);
  assert.doesNotMatch(html, /← Hub/);
  assert.doesNotMatch(html, /dong-topbar__back/);
  assert.match(html, /\/dong-ui\/theme\.css/);
  assert.match(html, /\/dong-ui\/theme\.js/);
  assert.match(html, /\/dong-ui\/gh-sync\.js/);
  assert.doesNotMatch(html, /data-dong-theme-toggle/);
  assert.doesNotMatch(html, /dong-theme-toggle/);
  assert.match(html, /id="this-week-goals"/);
  assert.match(html, /id="weeks"/);
  assert.match(html, /id="week-sheet"/);
  assert.match(html, /id="pillar-filters"/);
  assert.match(html, /id="month-filters"/);
  assert.match(html, /id="quick-add-save"/);
  assert.match(html, /id="week-highlights"/);
  assert.match(html, /New People/);
  assert.match(html, /New Places/);
  assert.match(html, /New Things Learned/);
  assert.doesNotMatch(script, /prompt\(/);
  assert.match(script, /fetchJson\(cfg, "year-review"\)/);
  assert.match(script, /updateJson\(cfg, "year-review"/);
});

test("classifyWeekPillars detects people, places, and learning without over-tagging gym notes", function () {
  var gymOnly = YearReview.classifyWeekPillars(row(1, "auto", STAMP_1, { mark: "+", note: "Hit 4 heavy squats and ate protein" }));
  assert.deepEqual(gymOnly.tags, []);

  var peoplePlaces = YearReview.classifyWeekPillars(row(6, "auto", STAMP_1, { mark: "+", note: "Dinner with two new friends in Porto and explored a quiet library" }));
  assert.equal(peoplePlaces.people, true);
  assert.equal(peoplePlaces.places, true);
  assert.equal(peoplePlaces.learning, false);

  var ptLearning = YearReview.classifyWeekPillars(row(12, "auto", STAMP_1, { mark: "+", note: "Aprendi um novo método para a tese e conversei com amigos" }));
  assert.equal(ptLearning.people, true);
  assert.equal(ptLearning.learning, true);

  var structured = YearReview.classifyWeekPillars(row(18, "dong", STAMP_1, {
    mark: "+",
    note: "Quiet week",
    pillars: { people: "Coffee with Ana", learning: true },
    moments: [{ pillar: "places", text: "Gerês trail" }],
  }));
  assert.deepEqual(structured.tags, ["people", "places", "learning"]);
  assert.equal(structured.moments.length, 2);

  var fromGrowth = YearReview.classifyWeekPillars(row(41, "auto", STAMP_1, { mark: "+", note: "Good stretch" }), growthFixture());
  assert.equal(fromGrowth.places, true);
  assert.equal(fromGrowth.moments.length, 2);
});

test("filterWeeks and growthStory summarize pillars and current quarter reflection", function () {
  var state = YearReview.normalize(YearReview.demoDocument());
  assert.equal(YearReview.filterWeeks(state.weeks, "+", state.growth).length, 5);
  assert.equal(YearReview.filterWeeks(state.weeks, "-", state.growth).length, 1);
  assert.equal(YearReview.filterWeeks(state.weeks, "people", state.growth).length, 3);
  assert.equal(YearReview.filterWeeks(state.weeks, "places", state.growth).length, 4);
  assert.equal(YearReview.filterWeeks(state.weeks, "learning", state.growth).length, 4);

  var story = YearReview.growthStory(state, 51);
  assert.equal(story.plus, 5);
  assert.equal(story.minus, 1);
  assert.equal(story.reviewed, 6);
  assert.equal(story.quarter.label, "Q4");
  assert.equal(story.quarter.plus, 2);
  assert.ok(story.totals.people >= 3);
  assert.ok(story.totals.places >= 4);
  assert.ok(story.totals.learning >= 3);
  assert.match(story.quarter.reflection, /W51/);
});

test("additive pillars override preserves full v2 schema compatibility", function () {
  var base = YearReview.normalize(file([row(14, "auto", STAMP_1, { mark: "", note: "" })]));
  var updated = YearReview.overrideWeek(base, 14, "+", "Great conversation in Coimbra", STAMP_2, {
    pillars: { people: "Met João", places: "Coimbra", learning: "" },
  });
  var saved = YearReview.prepareSave(updated, file([]), STAMP_2);
  assert.equal(saved.weeks[13].mark, "+");
  assert.equal(saved.weeks[13].source, "dong");
  assert.deepEqual(saved.weeks[13].pillars, { people: "Met João", places: "Coimbra" });
  assert.equal(Object.hasOwn(saved.weeks[0], "pillars"), false);
});

test("Robin's gym marks and notes still load, display, and save", function () {
  var raw = file([
    row(1, "auto", STAMP_1, { mark: "", note: "2 gym sessions" }),
    row(2, "auto", STAMP_1, { mark: "-", note: "1 gym session" }),
    row(5, "auto", STAMP_1, { mark: "+", note: "3 gym sessions" }),
  ]);
  var state = YearReview.normalize(raw);
  var saved = YearReview.serialize(state, STAMP_1);
  var view = YearReview.weekReflection(state.weeks[4], state.growth, state.milestones);
  assert.equal(state.weeks[0].note, "2 gym sessions");
  assert.equal(state.weeks[1].mark, "-");
  assert.equal(state.weeks[4].mark, "+");
  assert.equal(saved.weeks[0].note, "2 gym sessions");
  assert.equal(saved.weeks[1].mark, "-");
  assert.equal(saved.weeks[4].note, "3 gym sessions");
  assert.equal(YearReview.isHealthNote("3 gym sessions"), true);
  assert.equal(view.healthOnly, true);
  assert.equal(view.showNote, true);
  assert.match(view.note, /3 gym sessions/);
  assert.equal(Object.hasOwn(saved, "milestones"), false);
});

test("quick-add milestones stay optional and round-trip without dropping weeks", function () {
  var raw = file([row(51, "auto", STAMP_1, { mark: "+", note: "5 gym sessions" })]);
  raw.growth = growthFixture();
  var state = YearReview.addMilestone(YearReview.normalize(raw), {
    id: "ms_test1",
    pillar: "people",
    text: "Coffee with Ana",
    date: "2026-12-18",
  }, STAMP_2);
  var payload = YearReview.prepareSave(state, raw, STAMP_2);
  var info = YearReview.classifyWeekPillars(payload.weeks[50], payload.growth, payload.milestones);
  assert.equal(payload.weeks.length, 52);
  assert.equal(payload.weeks[50].mark, "+");
  assert.equal(payload.weeks[50].note, "5 gym sessions");
  assert.equal(payload.milestones.length, 1);
  assert.equal(payload.milestones[0].text, "Coffee with Ana");
  assert.equal(payload.milestones[0].week, "2026-W51");
  assert.equal(info.people, true);
  assert.deepEqual(payload.growth, raw.growth);
});

test("month and pillar filters combine", function () {
  var state = YearReview.normalize(YearReview.demoDocument());
  assert.equal(YearReview.weekTouchesMonth(1, 1), true);
  assert.equal(YearReview.weekTouchesMonth(1, 12), false);
  assert.equal(YearReview.weekTouchesMonth(52, 12), true);
  assert.ok(YearReview.filterWeeks(state.weeks, "people", state.growth, state.milestones, 12).length >= 1);
  assert.equal(YearReview.filterWeeks(state.weeks, "people", state.growth, state.milestones, 1).length, 0);
});

test("people.json and places.json summaries never need names and fail closed", function () {
  var people = YearReview.peopleSummary({
    people: [
      { id: "ppl_aaa111", name: "Secret", metOn: "2026-03-02", deleted: false },
      { id: "ppl_bbb222", name: "Gone", metOn: "2026-04-01", deleted: true },
    ],
    interactions: [
      { id: "int_aaa111", personId: "ppl_aaa111", date: "2026-03-09" },
      { id: "int_bbb222", personId: "ppl_aaa111", date: "2025-12-01" },
    ],
  });
  var places = YearReview.placesSummary({
    places: [
      { name: "Braga library", date: "2026-04-22" },
      { name: "Old town", date: "2025-01-01" },
    ],
  });
  assert.deepEqual(people, { present: true, people: 1, interactions: 1, met: 1 });
  assert.equal(JSON.stringify(people).indexOf("Secret"), -1);
  assert.deepEqual(YearReview.peopleSummary(null), { present: false, people: 0, interactions: 0, met: 0 });
  assert.deepEqual(places, { present: true, places: 1 });
  assert.deepEqual(YearReview.placesSummary(null), { present: false, places: 0 });
});
