"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var Core = require("./core.js");
var GhSync = require("../dong-ui/gh-sync.js");

var TODAY = "2026-12-24";
var NOW = "2026-12-24T14:30:00+00:00";

function makeDoc(overrides) {
  return Core.normalizeDocument(
    Object.assign(
      {
        schemaVersion: 1,
        updatedAt: NOW,
        nextBlock: { action: "Write one paragraph.", updatedAt: NOW },
        chapters: [],
        sprints: [],
        advisorItems: [],
      },
      overrides || {}
    ),
    NOW
  );
}

test("Lisbon timestamps include explicit offset and never end with Z", function () {
  var winter = Core.lisbonNow(new Date("2026-12-24T14:30:00Z"));
  var summer = Core.lisbonNow(new Date("2026-07-15T14:30:00Z"));
  var midnight = Core.lisbonNow(new Date("2026-12-24T00:05:00Z"));
  assert.match(winter, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/);
  assert.match(summer, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+01:00$/);
  assert.strictEqual(winter.endsWith("Z"), false);
  assert.strictEqual(summer.endsWith("Z"), false);
  assert.ok(midnight.indexOf("T00:05:00") !== -1, "midnight hour normalizes 24 -> 00");
  assert.strictEqual(Core.lisbonDay(new Date("2026-07-14T23:30:00Z")), "2026-07-15");
});

test("default MEGSI chapters seed with statuses, targets, and sub-tasks", function () {
  var doc = Core.emptyDocument(NOW);
  var titles = doc.chapters.map(function (ch) {
    return ch.title;
  });
  assert.deepStrictEqual(titles, [
    "1. Introduction",
    "2. Literature Review",
    "3. Methodology",
    "4. Implementation & Experiments",
    "5. Results & Discussion",
    "6. Conclusion",
    "Formatting & Defense",
  ]);
  doc.chapters.forEach(function (ch) {
    assert.strictEqual(ch.status, "not_started");
    assert.ok(Array.isArray(ch.tasks) && ch.tasks.length >= 2);
    assert.strictEqual(typeof ch.wordCount, "number");
    assert.strictEqual(typeof ch.wordTarget, "number");
  });
  assert.strictEqual(doc.chapters[6].wordTarget, 0);
  assert.strictEqual(Core.APP_ID, "thesis-sprint");
  assert.strictEqual(typeof GhSync.updateJson, "function");
});

test("timer formatting, progress, urgency, and elapsed minutes clamp cleanly", function () {
  assert.strictEqual(Core.formatTimer(25 * 60), "25:00");
  assert.strictEqual(Core.formatTimer(15 * 60), "15:00");
  assert.strictEqual(Core.formatTimer(45 * 60), "45:00");
  assert.strictEqual(Core.formatTimer(65), "01:05");
  assert.strictEqual(Core.formatTimer(9), "00:09");
  assert.strictEqual(Core.formatTimer(0), "00:00");
  assert.strictEqual(Core.formatTimer(-12), "00:00");
  assert.strictEqual(Core.formatTimer(NaN), "00:00");

  assert.strictEqual(Core.timerProgress(1500, 1500), 1);
  assert.strictEqual(Core.timerProgress(750, 1500), 0.5);
  assert.strictEqual(Core.timerProgress(0, 1500), 0);
  assert.strictEqual(Core.timerUrgency(1500, 1500), "normal");
  assert.strictEqual(Core.timerUrgency(180, 1500), "warn");
  assert.strictEqual(Core.timerUrgency(60, 1500), "urgent");
  assert.strictEqual(Core.timerUrgency(0, 1500), "done");

  assert.strictEqual(Core.elapsedMinutes(0), 0);
  assert.strictEqual(Core.elapsedMinutes(20), 1);
  assert.strictEqual(Core.elapsedMinutes(90), 2);
  assert.strictEqual(Core.elapsedMinutes(25 * 60), 25);
  assert.deepStrictEqual(Core.TIMER_PRESETS, [15, 25, 45]);
});

test("chapter progress and overall completion weight status, words, and tasks", function () {
  var empty = Core.emptyDocument(NOW);
  assert.strictEqual(Core.overallCompletion(empty), 0);

  var drafting = Core.updateChapter(empty, "ch_intro", {
    status: "drafting",
    wordCount: 1000,
    wordTarget: 2000,
  }).doc;
  var intro = drafting.chapters[0];
  var progress = Core.chapterProgress(intro);
  assert.ok(progress > 0.3 && progress < 0.5, "drafting + half words should land mid-range, got " + progress);

  var done = Core.updateChapter(drafting, "ch_intro", { status: "done" }).doc;
  assert.strictEqual(Core.chapterProgress(done.chapters[0]), 1);
  assert.ok(Core.overallCompletion(done) > Core.overallCompletion(empty));
  assert.ok(Core.overallCompletion(done) < 20);
});

test("next tiny block is editable and suggestNextBlock picks the first open task", function () {
  var doc = Core.emptyDocument(NOW);
  assert.strictEqual(Core.suggestNextBlock(doc), "1. Introduction: State the research question in one sentence");

  var updated = Core.setNextBlock(doc, "  Write the evaluation protocol paragraph.  ", { now: NOW });
  assert.strictEqual(updated.nextBlock.action, "Write the evaluation protocol paragraph.");
  assert.throws(function () {
    Core.setNextBlock(doc, "   ");
  });

  var afterTask = Core.toggleTask(updated, "ch_intro", "tsk_intro1", { now: NOW }).doc;
  afterTask = Core.toggleTask(afterTask, "ch_intro", "tsk_intro2", { now: NOW }).doc;
  afterTask = Core.toggleTask(afterTask, "ch_intro", "tsk_intro3", { now: NOW }).doc;
  afterTask = Core.updateChapter(afterTask, "ch_intro", { status: "done" }, { now: NOW }).doc;
  assert.match(Core.suggestNextBlock(afterTask), /Literature Review/);
});

test("logging a sprint records history, weekly stats, streak, and optional chapter words", function () {
  var doc = Core.emptyDocument(NOW);
  var first = Core.logSprint(
    doc,
    {
      durationMin: 25,
      elapsedMin: 25,
      words: 180,
      win: "Drafted the dataset split paragraph.",
      chapterId: "ch_method",
      startedAt: "2026-12-24T08:10:00+00:00",
      endedAt: "2026-12-24T08:35:00+00:00",
    },
    { now: NOW, sprintId: "spr_aaa111" }
  );
  assert.strictEqual(first.sprint.id, "spr_aaa111");
  assert.strictEqual(first.doc.sprints.length, 1);
  var method = first.doc.chapters.filter(function (ch) {
    return ch.id === "ch_method";
  })[0];
  assert.strictEqual(method.wordCount, 180);
  assert.strictEqual(method.status, "drafting");

  var second = Core.logSprint(
    first.doc,
    {
      durationMin: 15,
      elapsedMin: 15,
      words: 90,
      win: "Listed threats to validity.",
      chapterId: "ch_method",
      startedAt: "2026-12-23T16:20:00+00:00",
      endedAt: "2026-12-23T16:35:00+00:00",
    },
    { now: "2026-12-23T16:35:00+00:00", sprintId: "spr_bbb222" }
  );

  var stats = Core.computeMomentum(second.doc, TODAY);
  assert.strictEqual(stats.weeklyMinutes, 40);
  assert.strictEqual(stats.weeklyWords, 270);
  assert.strictEqual(stats.weeklySessions, 2);
  assert.strictEqual(stats.totalSessions, 2);
  assert.strictEqual(stats.streak, 2);
  assert.strictEqual(Core.currentStreak(second.doc, "2026-12-25"), 2);
  assert.strictEqual(Core.currentStreak(second.doc, "2026-12-26"), 0);
});

test("week bounds are Monday-Sunday in Lisbon calendar days", function () {
  var thu = Core.lisbonWeekBounds("2026-12-24");
  assert.strictEqual(thu.monday, "2026-12-21");
  assert.strictEqual(thu.sunday, "2026-12-27");
  var sun = Core.lisbonWeekBounds("2026-12-27");
  assert.strictEqual(sun.monday, "2026-12-21");
  var mon = Core.lisbonWeekBounds("2026-12-28");
  assert.strictEqual(mon.monday, "2026-12-28");
});

test("advisor log tracks feedback, questions, and deadlines with open-first sorting", function () {
  var doc = Core.emptyDocument(NOW);
  var a = Core.addAdvisorItem(
    doc,
    { kind: "question", text: "Where should the ablation live?" },
    { now: NOW, itemId: "adv_q1" }
  );
  var b = Core.addAdvisorItem(
    a.doc,
    { kind: "deadline", text: "Send Methodology draft", due: "2026-12-30" },
    { now: NOW, itemId: "adv_d1" }
  );
  var c = Core.addAdvisorItem(
    b.doc,
    { kind: "feedback", text: "Clarify the baseline choice." },
    { now: NOW, itemId: "adv_f1" }
  );
  var closed = Core.toggleAdvisorItem(c.doc, "adv_f1", { now: NOW }).doc;
  var items = Core.openAdvisorItems(closed);
  assert.strictEqual(items[0].id, "adv_d1");
  assert.strictEqual(items[items.length - 1].id, "adv_f1");
  assert.strictEqual(items[items.length - 1].done, true);

  var removed = Core.softDeleteAdvisorItem(closed, "adv_q1", { now: NOW });
  assert.strictEqual(
    Core.openAdvisorItems(removed).some(function (item) {
      return item.id === "adv_q1";
    }),
    false
  );
});

test("mergeDocuments unions sprints and advisor items by id and keeps newer chapter fields", function () {
  var local = makeDoc({
    updatedAt: "2026-12-24T12:00:00+00:00",
    nextBlock: { action: "Local next block", updatedAt: "2026-12-24T12:00:00+00:00" },
    chapters: [
      {
        id: "ch_intro",
        title: "1. Introduction",
        status: "drafting",
        wordCount: 400,
        wordTarget: 2000,
        tasks: [{ id: "tsk_intro1", text: "State the research question in one sentence", done: true, updatedAt: "2026-12-24T12:00:00+00:00" }],
        updatedAt: "2026-12-24T12:00:00+00:00",
        localOnly: "keep-me",
      },
    ],
    sprints: [
      {
        id: "spr_local1",
        durationMin: 25,
        elapsedMin: 25,
        words: 100,
        win: "Local sprint",
        endedAt: "2026-12-24T12:00:00+00:00",
        updatedAt: "2026-12-24T12:00:00+00:00",
      },
    ],
    advisorItems: [
      {
        id: "adv_shared",
        kind: "feedback",
        text: "Local newer feedback",
        done: false,
        updatedAt: "2026-12-24T13:00:00+00:00",
      },
    ],
  });

  var remote = {
    schemaVersion: 1,
    updatedAt: "2026-12-24T11:00:00+00:00",
    nextBlock: { action: "Remote next block", updatedAt: "2026-12-24T11:00:00+00:00" },
    extraTop: "preserve-remote",
    chapters: [
      {
        id: "ch_intro",
        title: "1. Introduction",
        status: "review",
        wordCount: 900,
        wordTarget: 2000,
        tasks: [{ id: "tsk_intro1", text: "State the research question in one sentence", done: false, updatedAt: "2026-12-24T10:00:00+00:00" }],
        updatedAt: "2026-12-24T10:00:00+00:00",
      },
    ],
    sprints: [
      {
        id: "spr_remote1",
        durationMin: 45,
        elapsedMin: 45,
        words: 300,
        win: "Remote sprint",
        endedAt: "2026-12-22T10:00:00+00:00",
        updatedAt: "2026-12-22T10:00:00+00:00",
      },
      {
        id: "spr_gone",
        durationMin: 15,
        elapsedMin: 15,
        words: 10,
        win: "Deleted remotely",
        deleted: true,
        endedAt: "2026-12-21T10:00:00+00:00",
        updatedAt: "2026-12-21T10:00:00+00:00",
      },
    ],
    advisorItems: [
      {
        id: "adv_shared",
        kind: "feedback",
        text: "Remote older feedback",
        done: false,
        updatedAt: "2026-12-24T09:00:00+00:00",
        serverSideField: "preserve-this",
      },
    ],
  };

  var merged = Core.mergeDocuments(local, remote, NOW);
  assert.strictEqual(merged.nextBlock.action, "Local next block");
  assert.strictEqual(merged.extraTop, "preserve-remote");
  var intro = merged.chapters.filter(function (ch) {
    return ch.id === "ch_intro";
  })[0];
  assert.strictEqual(intro.status, "drafting");
  assert.strictEqual(intro.wordCount, 400);
  assert.strictEqual(intro.localOnly, "keep-me");
  assert.strictEqual(intro.tasks[0].done, true);
  assert.strictEqual(merged.chapters.length, 7);

  var sprintIds = merged.sprints.map(function (s) {
    return s.id;
  }).sort();
  assert.deepStrictEqual(sprintIds, ["spr_gone", "spr_local1", "spr_remote1"]);
  var gone = merged.sprints.filter(function (s) {
    return s.id === "spr_gone";
  })[0];
  assert.strictEqual(gone.deleted, true);

  var shared = merged.advisorItems.filter(function (item) {
    return item.id === "adv_shared";
  })[0];
  assert.strictEqual(shared.text, "Local newer feedback");
  assert.strictEqual(shared.serverSideField, "preserve-this");
});

test("syncSave writes thesis-sprint via GhSync.updateJson and merges remote", function () {
  var local = Core.logSprint(
    Core.emptyDocument(NOW),
    { durationMin: 25, elapsedMin: 25, words: 50, win: "One paragraph.", chapterId: "ch_intro" },
    { now: NOW, sprintId: "spr_sync1" }
  ).doc;

  var calls = [];
  var fakeGh = {
    updateJson: function (cfg, appId, updater) {
      calls.push({ cfg: cfg, appId: appId });
      var latest = {
        schemaVersion: 1,
        updatedAt: "2026-12-24T10:00:00+00:00",
        sprints: [
          {
            id: "spr_remote9",
            durationMin: 15,
            elapsedMin: 15,
            words: 40,
            win: "Remote already saved",
            endedAt: "2026-12-24T10:00:00+00:00",
            updatedAt: "2026-12-24T10:00:00+00:00",
          },
        ],
      };
      return Promise.resolve(updater(latest));
    },
  };

  return Core.syncSave(fakeGh, { token: "t", repo: "Dong-Xuyong/progress-sync" }, local, NOW).then(function (saved) {
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].appId, "thesis-sprint");
    var ids = saved.sprints.map(function (s) {
      return s.id;
    }).sort();
    assert.deepStrictEqual(ids, ["spr_remote9", "spr_sync1"]);
  });
});

test("Demo fixtures are clean, fictional, and rich on any calendar date", function () {
  ["2026-12-24", "2026-01-01", "2026-07-15"].forEach(function (day) {
    var demo = Core.createDemoDocument(day);
    var textFields = [demo.nextBlock.action]
      .concat(demo.sprints.map(function (s) { return s.win; }))
      .concat(demo.advisorItems.map(function (item) { return item.text; }))
      .concat(
        demo.chapters.reduce(function (acc, ch) {
          return acc.concat(
            [ch.title],
            (ch.tasks || []).map(function (task) { return task.text; })
          );
        }, [])
      )
      .join("\n");
    assert.strictEqual(demo.schemaVersion, 1);
    assert.strictEqual(demo.chapters.length, 7);
    assert.ok(demo.sprints.length >= 4);
    assert.ok(demo.advisorItems.length >= 3);
    assert.ok(demo.nextBlock.action.length > 20);
    assert.strictEqual(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(textFields), false);
    assert.strictEqual(/\+?\d[\d\s\-()]{6,}\d/.test(textFields), false);

    var stats = Core.computeMomentum(demo, day);
    assert.ok(stats.weeklyMinutes >= 25, "demo has weekly minutes on " + day);
    assert.ok(stats.weeklyWords >= 90, "demo has weekly words on " + day);
    assert.ok(stats.totalSessions >= 4, "demo has sessions on " + day);
    assert.ok(stats.streak >= 1, "demo has a streak on " + day);
    assert.ok(stats.completion > 10 && stats.completion < 90, "demo completion looks in-progress on " + day);
    assert.ok(Core.openAdvisorItems(demo).some(function (item) {
      return item.kind === "deadline" && !item.done;
    }));
  });
});

test("HTML & CSS honor canonical dong-ui design system and zero theme toggle invariant", function () {
  var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  var css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  var appJs = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  var coreJs = fs.readFileSync(path.join(__dirname, "core.js"), "utf8");

  assert.ok(html.indexOf("/dong-ui/theme.css") !== -1);
  assert.ok(html.indexOf("/dong-ui/theme.js") !== -1);
  assert.ok(html.indexOf("/dong-ui/gh-sync.js") !== -1);
  assert.ok(html.indexOf("Encode+Sans") !== -1);
  assert.ok(html.indexOf('class="dong-topbar nav-glass"') !== -1);
  assert.ok(html.indexOf('<h1 class="dong-topbar__title"><a href="/" aria-label="Back to Hub"') !== -1);
  assert.ok(html.indexOf(">Thesis Sprint</a>") !== -1);
  assert.ok(html.indexOf("Start 25-min Sprint") !== -1);
  assert.ok(html.indexOf('data-preset="15"') !== -1);
  assert.ok(html.indexOf('data-preset="25"') !== -1);
  assert.ok(html.indexOf('data-preset="45"') !== -1);
  assert.strictEqual(html.indexOf("← Hub"), -1);
  assert.strictEqual(html.indexOf("dong-topbar__back"), -1);
  assert.ok(css.indexOf("tabular-nums") !== -1);
  assert.ok(css.indexOf("44px") !== -1);
  assert.ok(appJs.indexOf("thesis-sprint") !== -1);
  assert.ok(coreJs.indexOf('APP_ID = "thesis-sprint"') !== -1);

  [html, css, appJs, coreJs].forEach(function (src) {
    assert.strictEqual(src.indexOf("data-dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("toggleTheme"), -1);
  });
});
