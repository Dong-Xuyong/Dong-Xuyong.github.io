"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var Core = require("./core.js");
var GhSync = require("../dong-ui/gh-sync.js");

var TODAY = "2026-12-24";
var NOW = "2026-12-24T14:30:00+00:00";

function makeDoc(items) {
  return Core.normalizeDocument(
    {
      schemaVersion: 1,
      updatedAt: NOW,
      items: items || [],
    },
    NOW
  );
}

function sampleItem(overrides) {
  return Object.assign(
    {
      id: "la_sample",
      title: "Sample renewal",
      category: "bureaucracy",
      dueDate: "2026-12-30",
      reminderLeadDays: 14,
      recurrence: "none",
      checklist: [],
      notes: "",
      portalUrl: "",
      status: "open",
      updatedAt: NOW,
    },
    overrides || {}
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

test("countdown labels use compact tabular day counts", function () {
  assert.strictEqual(Core.countdownLabel(3), "3d left");
  assert.strictEqual(Core.countdownLabel(1), "1d left");
  assert.strictEqual(Core.countdownLabel(0), "due today");
  assert.strictEqual(Core.countdownLabel(-2), "2d overdue");
  assert.strictEqual(Core.countdownLabel(-1), "1d overdue");
});

test("urgency buckets split overdue, due soon ≤14 days, upcoming, and completed", function () {
  var doc = makeDoc([
    sampleItem({ id: "la_over01", title: "Overdue packet", dueDate: "2026-12-22" }),
    sampleItem({ id: "la_soon01", title: "Soon visit", dueDate: "2026-12-27", category: "health" }),
    sampleItem({ id: "la_edge14", title: "Edge 14", dueDate: "2027-01-07" }),
    sampleItem({ id: "la_upcm01", title: "Later inspection", dueDate: "2027-01-08", category: "home" }),
    sampleItem({
      id: "la_done01",
      title: "Filed packet",
      dueDate: "2026-12-01",
      status: "completed",
      completedAt: NOW,
      lastCompletedOn: "2026-12-20",
    }),
  ]);

  assert.strictEqual(Core.bucketFor(doc.items[0], TODAY), "overdue");
  assert.strictEqual(Core.bucketFor(doc.items[1], TODAY), "dueSoon");
  assert.strictEqual(Core.daysUntil(doc.items[2], TODAY), 14);
  assert.strictEqual(Core.bucketFor(doc.items[2], TODAY), "dueSoon");
  assert.strictEqual(Core.bucketFor(doc.items[3], TODAY), "upcoming");
  assert.strictEqual(Core.bucketFor(doc.items[4], TODAY), "completed");

  var groups = Core.groupByBucket(doc, { category: "all", query: "" }, TODAY);
  assert.deepStrictEqual(
    groups.overdue.map(function (item) { return item.id; }),
    ["la_over01"]
  );
  assert.strictEqual(groups.dueSoon.length, 2);
  assert.strictEqual(groups.upcoming.length, 1);
  assert.strictEqual(groups.completed.length, 1);

  var stats = Core.computeStats(doc, TODAY);
  assert.strictEqual(stats.overdue, 1);
  assert.strictEqual(stats.dueSoon, 2);
  assert.strictEqual(stats.upcoming, 1);
  assert.strictEqual(stats.completed, 1);
});

test("add and edit persist category, lead-time, recurrence, checklist, notes, and portal URL", function () {
  var created = Core.addItem(
    Core.emptyDocument(NOW),
    {
      title: "Rotate access token",
      category: "tech",
      dueDate: "2026-12-31",
      reminderLeadDays: 7,
      recurrence: "quarterly",
      checklist: "Create replacement\nUpdate apps\nRevoke old token",
      notes: "Demo token hygiene only.",
      portalUrl: "example.com/tokens",
    },
    { now: NOW, itemId: "la_new001" }
  );

  assert.strictEqual(created.item.id, "la_new001");
  assert.strictEqual(created.item.category, "tech");
  assert.strictEqual(created.item.reminderLeadDays, 7);
  assert.strictEqual(created.item.recurrence, "quarterly");
  assert.strictEqual(created.item.checklist.length, 3);
  assert.strictEqual(created.item.portalUrl, "https://example.com/tokens");

  var edited = Core.updateItem(
    created.doc,
    "la_new001",
    {
      title: "Rotate GitHub token",
      category: "Tech & Tokens",
      dueDate: "2027-01-04",
      reminderLeadDays: 10,
      recurrence: "yearly",
      notes: "Keep the reminder generic.",
    },
    { now: "2026-12-24T15:00:00+00:00" }
  );
  assert.strictEqual(edited.item.title, "Rotate GitHub token");
  assert.strictEqual(edited.item.category, "tech");
  assert.strictEqual(edited.item.dueDate, "2027-01-04");
  assert.strictEqual(edited.item.recurrence, "yearly");
});

test("one-tap complete logs history and advances recurring renewals", function () {
  var doc = makeDoc([
    sampleItem({
      id: "la_year01",
      title: "Yearly insurance",
      category: "finance",
      dueDate: "2026-12-20",
      recurrence: "yearly",
      checklist: [{ id: "stp_1", text: "Compare quotes", done: true }],
    }),
    sampleItem({
      id: "la_month1",
      title: "Monthly review",
      dueDate: "2026-01-31",
      recurrence: "monthly",
    }),
    sampleItem({
      id: "la_once01",
      title: "One-off filing",
      dueDate: "2026-12-24",
      recurrence: "none",
    }),
  ]);

  var yearly = Core.completeItem(doc, "la_year01", { today: TODAY, now: NOW });
  assert.strictEqual(yearly.advanced, true);
  assert.strictEqual(yearly.item.status, "open");
  assert.strictEqual(yearly.item.dueDate, "2027-12-20");
  assert.strictEqual(yearly.item.lastCompletedOn, TODAY);
  assert.strictEqual(yearly.item.history.length, 1);
  assert.strictEqual(yearly.item.history[0].dueDate, "2026-12-20");
  assert.strictEqual(yearly.item.checklist[0].done, false);
  assert.strictEqual(Core.bucketFor(yearly.item, TODAY), "upcoming");

  var monthly = Core.completeItem(yearly.doc, "la_month1", { today: TODAY, now: NOW });
  assert.strictEqual(monthly.item.dueDate, "2026-12-28", "month-end clamps then advances until after today");

  var once = Core.completeItem(monthly.doc, "la_once01", { today: TODAY, now: NOW });
  assert.strictEqual(once.advanced, false);
  assert.strictEqual(once.item.status, "completed");
  assert.strictEqual(Core.bucketFor(once.item, TODAY), "completed");
});

test("snooze shifts due date by +3d or +7d and rejects other deltas", function () {
  var doc = makeDoc([sampleItem({ id: "la_snz001", dueDate: "2026-12-22" })]);
  var plus3 = Core.snoozeItem(doc, "la_snz001", 3, { now: NOW });
  assert.strictEqual(plus3.item.dueDate, "2026-12-25");
  assert.strictEqual(Core.bucketFor(plus3.item, TODAY), "dueSoon");

  var plus7 = Core.snoozeItem(plus3.doc, "la_snz001", 7, { now: NOW });
  assert.strictEqual(plus7.item.dueDate, "2027-01-01");

  assert.throws(function () {
    Core.snoozeItem(plus7.doc, "la_snz001", 5, { now: NOW });
  }, /Snooze must be \+3d or \+7d/);
});

test("search and category filters are accent-insensitive and combinable", function () {
  var doc = makeDoc([
    sampleItem({
      id: "la_src001",
      title: "Clínica checkup",
      category: "health",
      notes: "Bring the insurance card",
      dueDate: "2026-12-28",
    }),
    sampleItem({
      id: "la_src002",
      title: "Car inspection",
      category: "home",
      dueDate: "2027-02-01",
    }),
  ]);

  var byAccent = Core.filterItems(doc, { category: "all", query: "clinica" }, TODAY);
  assert.strictEqual(byAccent.length, 1);
  assert.strictEqual(byAccent[0].id, "la_src001");

  var byCat = Core.filterItems(doc, { category: "home", query: "" }, TODAY);
  assert.strictEqual(byCat.length, 1);
  assert.strictEqual(byCat[0].id, "la_src002");

  var combined = Core.filterItems(doc, { category: "health", query: "inspection" }, TODAY);
  assert.strictEqual(combined.length, 0);
});

test("addMonths clamps month-end and biennial recurrence advances two years", function () {
  assert.strictEqual(Core.addMonths("2026-01-31", 1), "2026-02-28");
  assert.strictEqual(Core.addMonths("2028-01-31", 1), "2028-02-29");
  assert.strictEqual(Core.addMonths("2026-12-24", 24), "2028-12-24");

  var doc = makeDoc([
    sampleItem({ id: "la_bi0001", dueDate: "2026-12-24", recurrence: "biennial" }),
  ]);
  var done = Core.completeItem(doc, "la_bi0001", { today: TODAY, now: NOW });
  assert.strictEqual(done.item.dueDate, "2028-12-24");
});

test("mergeDocuments unions by id, prefers newer updatedAt, and never hard-deletes", function () {
  var local = {
    schemaVersion: 1,
    updatedAt: "2026-12-24T12:00:00+00:00",
    localOnly: true,
    items: [
      sampleItem({ id: "la_shared", title: "Local title", updatedAt: "2026-12-24T12:00:00+00:00" }),
      sampleItem({ id: "la_local1", title: "Local only", updatedAt: "2026-12-24T12:00:00+00:00" }),
      sampleItem({
        id: "la_gone01",
        title: "Deleted locally",
        deleted: true,
        updatedAt: "2026-12-24T13:00:00+00:00",
      }),
    ],
  };
  var remote = {
    schemaVersion: 1,
    updatedAt: "2026-12-24T11:00:00+00:00",
    remoteOnly: "keep",
    items: [
      sampleItem({
        id: "la_shared",
        title: "Remote newer",
        updatedAt: "2026-12-24T14:00:00+00:00",
        remoteExtra: 7,
      }),
      sampleItem({ id: "la_gone01", title: "Still remote", updatedAt: "2026-12-24T10:00:00+00:00" }),
      sampleItem({ id: "la_remote", title: "Remote only", updatedAt: "2026-12-24T11:00:00+00:00" }),
    ],
  };

  var merged = Core.mergeDocuments(local, remote, NOW);
  assert.strictEqual(merged.schemaVersion, 1);
  assert.strictEqual(merged.localOnly, true);
  assert.strictEqual(merged.remoteOnly, "keep");
  var shared = merged.items.find(function (item) { return item.id === "la_shared"; });
  assert.strictEqual(shared.title, "Remote newer");
  assert.strictEqual(shared.remoteExtra, 7);
  var gone = merged.items.find(function (item) { return item.id === "la_gone01"; });
  assert.strictEqual(gone.deleted, true);
  assert.ok(merged.items.some(function (item) { return item.id === "la_local1"; }));
  assert.ok(merged.items.some(function (item) { return item.id === "la_remote"; }));
});

test("Core.syncSave handles HTTP 409 by fetching fresh life-admin.json, merging, and retrying PUT once", async function () {
  var TOKEN = "ghp_test_token_redacted";
  var FILE_URL = "https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/life-admin.json";

  function toB64(obj) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
  }
  function fromB64(b64) {
    return JSON.parse(decodeURIComponent(escape(atob(String(b64).replace(/\s/g, "")))));
  }

  var remoteV1 = {
    schemaVersion: 1,
    updatedAt: "2026-12-24T10:00:00+00:00",
    items: [sampleItem({ id: "la_sync01", title: "Remote original", updatedAt: "2026-12-24T10:00:00+00:00" })],
  };
  var remoteV2 = {
    schemaVersion: 1,
    updatedAt: "2026-12-24T12:00:00+00:00",
    extraServerMeta: "preserve-me",
    items: [
      sampleItem({ id: "la_sync01", title: "Remote original", updatedAt: "2026-12-24T10:00:00+00:00" }),
      sampleItem({ id: "la_sync02", title: "Phone edit", category: "health", updatedAt: "2026-12-24T12:00:00+00:00" }),
    ],
  };

  var localEdited = Core.addItem(remoteV1, {
    title: "Laptop add",
    category: "tech",
    dueDate: "2026-12-30",
    recurrence: "none",
  }, { now: "2026-12-24T14:00:00+00:00", itemId: "la_sync03" }).doc;

  var getCount = 0;
  var putCount = 0;
  var finalPayload = null;
  var origFetch = global.fetch;

  global.fetch = function (url, opts) {
    assert.strictEqual(String(url), FILE_URL);
    var method = ((opts && opts.method) || "GET").toUpperCase();
    if (method === "GET") {
      getCount += 1;
      var doc = getCount === 1 ? remoteV1 : remoteV2;
      return Promise.resolve({
        status: 200,
        ok: true,
        json: function () {
          return Promise.resolve({ sha: "sha-" + getCount, encoding: "base64", content: toB64(doc) });
        },
      });
    }
    putCount += 1;
    var body = JSON.parse(opts.body);
    assert.strictEqual(body.sha, "sha-" + getCount);
    assert.strictEqual(opts.body.indexOf(TOKEN), -1, "token must never appear in PUT body");
    if (putCount === 1) {
      return Promise.resolve({ status: 409, ok: false, json: function () { return Promise.resolve({}); } });
    }
    finalPayload = fromB64(body.content);
    return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve({ content: { sha: "sha-3" } }); } });
  };

  try {
    var result = await Core.syncSave(
      GhSync,
      { token: TOKEN, repo: "Dong-Xuyong/progress-sync" },
      localEdited,
      "2026-12-24T14:05:00+00:00"
    );
    assert.strictEqual(getCount, 2, "GET ran initially and again after 409");
    assert.strictEqual(putCount, 2, "PUT retried once after 409");
    assert.ok(result.items.some(function (item) { return item.id === "la_sync02"; }));
    assert.ok(result.items.some(function (item) { return item.id === "la_sync03"; }));
    assert.strictEqual(finalPayload.extraServerMeta, "preserve-me");
    assert.strictEqual(JSON.stringify(finalPayload).indexOf(TOKEN), -1);
  } finally {
    global.fetch = origFetch;
  }
});

test("Demo fixtures are clean, fictional, privacy-safe, and fill every urgency bucket", function () {
  ["2026-12-24", "2026-01-01", "2026-07-15"].forEach(function (day) {
    var demo = Core.createDemoDocument(day);
    var textFields = demo.items
      .map(function (item) {
        return [item.title, item.notes, item.portalUrl]
          .concat((item.checklist || []).map(function (step) { return step.text; }))
          .join(" ");
      })
      .join("\n");
    assert.strictEqual(demo.schemaVersion, 1);
    assert.ok(demo.items.length >= 8);
    assert.strictEqual(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(textFields), false);
    assert.strictEqual(/\+?\d[\d\s\-()]{6,}\d/.test(textFields), false);
    assert.strictEqual(/ghp_[A-Za-z0-9]{10,}/.test(textFields), false);
    demo.items.forEach(function (item) {
      assert.strictEqual("phone" in item, false);
      assert.strictEqual("email" in item, false);
      assert.strictEqual("address" in item, false);
      assert.ok(Core.CATEGORIES.indexOf(item.category) !== -1);
    });
    var stats = Core.computeStats(demo, day);
    assert.ok(stats.overdue >= 1, "demo has overdue items on " + day);
    assert.ok(stats.dueSoon >= 1, "demo has due-soon items on " + day);
    assert.ok(stats.upcoming >= 1, "demo has upcoming items on " + day);
    assert.ok(stats.completed >= 1, "demo has completed items on " + day);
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
  assert.ok(html.indexOf(">Life Admin</a>") !== -1);
  assert.strictEqual(html.indexOf("← Hub"), -1);
  assert.strictEqual(html.indexOf("dong-topbar__back"), -1);
  assert.ok(html.indexOf("Due Soon") !== -1);
  assert.ok(html.indexOf("progress-sync") !== -1 || appJs.indexOf("life-admin") !== -1);
  assert.ok(css.indexOf("tabular-nums") !== -1);
  assert.ok(css.indexOf("16px") !== -1);
  assert.ok(css.indexOf("999px") !== -1);
  assert.ok(css.indexOf("44px") !== -1);
  assert.ok(appJs.indexOf('GhSync.fetchJson(cfg, Core.APP_ID)') !== -1);
  assert.ok(coreJs.indexOf('APP_ID = "life-admin"') !== -1);

  [html, css, appJs, coreJs].forEach(function (src) {
    assert.strictEqual(src.indexOf("data-dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("toggleTheme"), -1);
  });
});
