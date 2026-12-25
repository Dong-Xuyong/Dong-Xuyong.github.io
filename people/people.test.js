"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var Core = require("./core.js");
var GhSync = require("../dong-ui/gh-sync.js");

var TODAY = "2026-12-23";
var NOW = "2026-12-23T14:30:00+00:00";

function makeDoc(people, interactions) {
  return Core.normalizeDocument(
    {
      schemaVersion: 1,
      updatedAt: NOW,
      people: people || [],
      interactions: interactions || [],
    },
    NOW
  );
}

test("Lisbon timestamps include explicit offset and never end with Z", function () {
  var winter = Core.lisbonNow(new Date("2026-12-23T14:30:00Z"));
  var summer = Core.lisbonNow(new Date("2026-07-15T14:30:00Z"));
  var midnight = Core.lisbonNow(new Date("2026-12-23T00:05:00Z"));
  assert.match(winter, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/);
  assert.match(summer, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+01:00$/);
  assert.strictEqual(winter.endsWith("Z"), false);
  assert.strictEqual(summer.endsWith("Z"), false);
  assert.ok(midnight.indexOf("T00:05:00") !== -1, "midnight hour normalizes 24 -> 00");
  assert.strictEqual(Core.lisbonDay(new Date("2026-07-14T23:30:00Z")), "2026-07-15");
});

test("Category default cadences match Personal CRM defaults", function () {
  var fam = Core.defaultCadenceFor("family");
  var fri = Core.defaultCadenceFor("friends");
  assert.ok(fam >= 7 && fam <= 14, "Family default cadence in 7-14d");
  assert.ok(fri >= 21 && fri <= 30, "Friends default cadence in 21-30d");
  assert.strictEqual(Core.defaultCadenceFor("new"), 14);
  assert.strictEqual(Core.defaultCadenceFor("career"), 45);
});

test("Birthday window handles exact 14-day bounds, year wrap-around, and leap day", function () {
  assert.strictEqual(Core.daysUntilBirthday("12-23", TODAY), 0);
  assert.strictEqual(Core.daysUntilBirthday("12-24", TODAY), 1);
  assert.strictEqual(Core.daysUntilBirthday("01-03", TODAY), 11);
  assert.strictEqual(Core.daysUntilBirthday("01-06", TODAY), 14);
  assert.strictEqual(Core.daysUntilBirthday("01-07", TODAY), 15);
  assert.strictEqual(Core.daysUntilBirthday("12-22", TODAY), 364);

  // Leap day in non-leap year (2026) and leap year (2028).
  assert.strictEqual(Core.daysUntilBirthday("02-29", "2026-02-25"), 3);
  assert.strictEqual(Core.daysUntilBirthday("02-29", "2028-02-25"), 4);

  // Invalid birthdays normalize to null.
  assert.strictEqual(Core.normalizeBirthday("13-01"), null);
  assert.strictEqual(Core.normalizeBirthday("02-30"), null);
  assert.strictEqual(Core.normalizeBirthday("not-a-date"), null);
  assert.strictEqual(Core.normalizeBirthday("4-7"), "04-07");
});

test("Nudge queue sorts birthdays today, soon birthdays, pinned & ratio-ordered overdue, and later birthdays", function () {
  var doc = makeDoc([
    {
      id: "ppl_fresh1",
      name: "Fresh Friend",
      category: "friends",
      cadenceDays: 21,
      lastTalked: "2026-12-20",
      birthday: "05-10",
    },
    {
      id: "ppl_due001",
      name: "Due Exact Cadence",
      category: "new",
      cadenceDays: 14,
      lastTalked: "2026-12-09", // exactly 14d (not exceeding cadence)
      birthday: null,
    },
    {
      id: "ppl_bday00",
      name: "Zoe Birthday Today",
      category: "friends",
      cadenceDays: 21,
      lastTalked: "2026-12-20",
      birthday: "12-23",
    },
    {
      id: "ppl_bday02",
      name: "Liam Birthday In Two Days",
      category: "friends",
      cadenceDays: 21,
      lastTalked: "2026-12-21",
      birthday: "12-25",
    },
    {
      id: "ppl_overlo",
      name: "Aaron Lightly Overdue",
      category: "career",
      cadenceDays: 45,
      lastTalked: "2026-11-06", // 47d -> 2d overdue (ratio 0.044)
      pinned: false,
    },
    {
      id: "ppl_overhi",
      name: "Maya Very Overdue",
      category: "family",
      cadenceDays: 10,
      lastTalked: "2026-12-03", // 20d -> 10d overdue (ratio 1.0)
      pinned: false,
    },
    {
      id: "ppl_pinovr",
      name: "Noah Pinned Overdue",
      category: "friends",
      cadenceDays: 21,
      lastTalked: "2026-12-01", // 22d -> 1d overdue, pinned!
      pinned: true,
    },
    {
      id: "ppl_bday11",
      name: "Iris New Year Birthday",
      category: "career",
      cadenceDays: 45,
      lastTalked: "2026-12-18",
      birthday: "01-03", // 11d away across year wrap
    },
    {
      id: "ppl_bday15",
      name: "Outside Birthday Window",
      category: "career",
      cadenceDays: 45,
      lastTalked: "2026-12-18",
      birthday: "01-07", // 15d away -> outside 14d window
    },
    {
      id: "ppl_del001",
      name: "Deleted Overdue",
      category: "family",
      cadenceDays: 7,
      lastTalked: "2026-10-01",
      deleted: true,
    },
  ]);

  var queue = Core.getNudgeQueue(doc, TODAY);
  assert.deepStrictEqual(
    queue.map(function (entry) { return entry.person.id; }),
    [
      "ppl_bday00", // Tier 0: birthday today
      "ppl_bday02", // Tier 1: birthday in 2d
      "ppl_pinovr", // Tier 2: pinned overdue
      "ppl_overhi", // Tier 2: higher overdue ratio
      "ppl_overlo", // Tier 2: lower overdue ratio
      "ppl_bday11", // Tier 3: upcoming birthday in 11d (year-wrap)
    ]
  );

  // Logging today for birthday-today contact clears their birthday-today nudge.
  var wished = Core.logCatchUp(
    doc,
    { personId: "ppl_bday00", date: TODAY, kind: "message", note: "Happy birthday!" },
    { today: TODAY, now: NOW }
  ).doc;
  var nextQueue = Core.getNudgeQueue(wished, TODAY);
  assert.strictEqual(
    nextQueue.some(function (e) { return e.person.id === "ppl_bday00"; }),
    false
  );
});

test("+ Met someone new creates person with defaults, auto-logs met interaction, and updates stats", function () {
  var doc = Core.emptyDocument(NOW);
  var res = Core.addNewPerson(
    doc,
    {
      name: "Clara Okafor",
      whereMet: "Neighborhood bookshop",
      context: "Documentary photographer",
      birthday: "01-02",
    },
    { today: TODAY, now: NOW }
  );

  assert.match(res.person.id, /^ppl_[a-z0-9]{6}$/);
  assert.match(res.interaction.id, /^int_[a-z0-9]{6}$/);
  assert.strictEqual(res.person.category, "new");
  assert.strictEqual(res.person.cadenceDays, 14);
  assert.strictEqual(res.person.metOn, TODAY);
  assert.strictEqual(res.person.lastTalked, TODAY);
  assert.strictEqual(res.person.birthday, "01-02");
  assert.strictEqual(res.person.pinned, false);
  assert.strictEqual(res.interaction.personId, res.person.id);
  assert.strictEqual(res.interaction.date, TODAY);
  assert.strictEqual(res.interaction.kind, "met");
  assert.strictEqual(res.interaction.note, "Met at Neighborhood bookshop");

  var stats = Core.computeStats(res.doc, TODAY);
  assert.strictEqual(stats.newMetThisMonth, 1);
  assert.strictEqual(stats.newMetThisYear, 1);
  assert.strictEqual(stats.catchUpsLast30d, 1);
  assert.strictEqual(stats.upcomingBirthdayCount, 1);

  assert.throws(function () {
    Core.addNewPerson(doc, { name: "   " }, { today: TODAY, now: NOW });
  }, /Name is required/);
});

test("+ Log catch-up updates lastTalked, respects backdated entries, and recomputes on soft-delete/restore", function () {
  var doc = makeDoc(
    [
      {
        id: "ppl_alex01",
        name: "Alex Rivera",
        category: "friends",
        cadenceDays: 21,
        lastTalked: "2026-11-20",
      },
    ],
    [
      {
        id: "int_old001",
        personId: "ppl_alex01",
        date: "2026-11-20",
        kind: "call",
        note: "Quick catch-up",
      },
    ]
  );

  // Overdue initially (33d > 21d).
  assert.strictEqual(Core.getNudgeQueue(doc, TODAY).length, 1);

  // Log catch-up today -> clears nudge & updates lastTalked.
  var logged = Core.logCatchUp(
    doc,
    { personId: "ppl_alex01", kind: "hangout", note: "Coffee near the park" },
    { today: TODAY, now: "2026-12-23T15:00:00+00:00" }
  );
  assert.strictEqual(logged.interaction.date, TODAY);
  assert.strictEqual(logged.interaction.kind, "hangout");
  assert.strictEqual(logged.doc.people[0].lastTalked, TODAY);
  assert.strictEqual(Core.getNudgeQueue(logged.doc, TODAY).length, 0);

  // Logging an older backdated message must NOT regress lastTalked.
  var backdated = Core.logCatchUp(
    logged.doc,
    { personId: "ppl_alex01", date: "2026-12-05", kind: "message", note: "Sent article" },
    { today: TODAY, now: "2026-12-23T15:05:00+00:00" }
  ).doc;
  assert.strictEqual(backdated.people[0].lastTalked, TODAY);

  // Soft-deleting today's interaction recomputes lastTalked to 2026-12-05.
  var afterDel = Core.softDeleteInteraction(backdated, logged.interaction.id, {
    now: "2026-12-23T15:10:00+00:00",
  });
  assert.strictEqual(afterDel.people[0].lastTalked, "2026-12-05");
  var deletedItem = afterDel.interactions.find(function (i) { return i.id === logged.interaction.id; });
  assert.strictEqual(deletedItem.deleted, true);

  // Restoring it brings lastTalked back to TODAY.
  var restored = Core.restoreInteraction(afterDel, logged.interaction.id, {
    now: "2026-12-23T15:12:00+00:00",
  });
  assert.strictEqual(restored.people[0].lastTalked, TODAY);
});

test("409 union-by-id merge: newer updatedAt wins, preserves unknown keys, never hard-deletes, recomputes lastTalked", function () {
  var local = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T15:00:00+00:00",
    localMeta: "keep-local-top",
    people: [
      {
        id: "ppl_shared",
        name: "Sofia Vance (Local Newer)",
        category: "family",
        cadenceDays: 10,
        lastTalked: "2026-12-10",
        updatedAt: "2026-12-23T15:00:00+00:00",
        localCustomTag: "vip",
      },
      {
        id: "ppl_local1",
        name: "Only Local",
        category: "new",
        cadenceDays: 14,
        lastTalked: "2026-12-23",
        metOn: "2026-12-23",
        updatedAt: "2026-12-23T14:55:00+00:00",
      },
    ],
    interactions: [
      {
        id: "int_shared",
        personId: "ppl_shared",
        date: "2026-12-10",
        kind: "call",
        note: "Older note",
        updatedAt: "2026-12-10T10:00:00+00:00",
        localFlag: true,
      },
      {
        id: "int_local1",
        personId: "ppl_local1",
        date: "2026-12-23",
        kind: "met",
        note: "Met at cafe",
        updatedAt: "2026-12-23T14:55:00+00:00",
      },
    ],
  };

  var remote = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T14:50:00+00:00",
    remoteMeta: "keep-remote-top",
    people: [
      {
        id: "ppl_shared",
        name: "Sofia Vance (Remote Older)",
        category: "family",
        cadenceDays: 14,
        lastTalked: "2026-12-10",
        updatedAt: "2026-12-20T10:00:00+00:00",
        remoteExtra: { source: "shortcut" },
      },
      {
        id: "ppl_remot1",
        name: "Only Remote (Soft Deleted)",
        category: "career",
        cadenceDays: 45,
        lastTalked: "2026-11-01",
        deleted: true,
        updatedAt: "2026-12-22T09:00:00+00:00",
      },
    ],
    interactions: [
      {
        id: "int_shared",
        personId: "ppl_shared",
        date: "2026-12-10",
        kind: "call",
        note: "Remote newer edited note",
        updatedAt: "2026-12-22T18:00:00+00:00",
        remoteExtraInt: 99,
      },
      {
        id: "int_remot2",
        personId: "ppl_shared",
        date: "2026-12-22",
        kind: "hangout",
        note: "Remote dinner logged concurrently",
        updatedAt: "2026-12-22T21:00:00+00:00",
      },
    ],
  };

  var merged = Core.mergeDocuments(local, remote, "2026-12-23T15:05:00+00:00");

  assert.strictEqual(merged.schemaVersion, 1);
  assert.strictEqual(merged.localMeta, "keep-local-top");
  assert.strictEqual(merged.remoteMeta, "keep-remote-top");
  assert.strictEqual(merged.people.length, 3, "union preserves all 3 people including soft-deleted");
  assert.strictEqual(merged.interactions.length, 3, "union preserves all 3 interactions");

  var sharedPerson = merged.people.find(function (p) { return p.id === "ppl_shared"; });
  assert.strictEqual(sharedPerson.name, "Sofia Vance (Local Newer)");
  assert.strictEqual(sharedPerson.cadenceDays, 10);
  assert.strictEqual(sharedPerson.localCustomTag, "vip");
  assert.deepStrictEqual(sharedPerson.remoteExtra, { source: "shortcut" });
  // Recomputed from remote's concurrent 2026-12-22 hangout!
  assert.strictEqual(sharedPerson.lastTalked, "2026-12-22");

  var remoteDeleted = merged.people.find(function (p) { return p.id === "ppl_remot1"; });
  assert.strictEqual(remoteDeleted.deleted, true, "soft-deleted record is never hard-deleted");

  var sharedInt = merged.interactions.find(function (i) { return i.id === "int_shared"; });
  assert.strictEqual(sharedInt.note, "Remote newer edited note", "newer remote interaction wins");
  assert.strictEqual(sharedInt.remoteExtraInt, 99);
  assert.strictEqual(sharedInt.localFlag, true, "unknown key from losing interaction preserved");
});

test("Core.syncSave handles HTTP 409 conflict by fetching fresh people.json, merging union-by-id, and retrying PUT once", async function () {
  var TOKEN = "ghp_test_token_redacted";
  var FILE_URL = "https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/people.json";

  function toB64(obj) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
  }
  function fromB64(b64) {
    return JSON.parse(decodeURIComponent(escape(atob(String(b64).replace(/\s/g, "")))));
  }

  var remoteV1 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T10:00:00+00:00",
    people: [
      { id: "ppl_a00001", name: "Sofia Vance", category: "family", cadenceDays: 10, lastTalked: "2026-12-10", updatedAt: "2026-12-23T10:00:00+00:00" },
    ],
    interactions: [
      { id: "int_a00001", personId: "ppl_a00001", date: "2026-12-10", kind: "call", note: "Initial", updatedAt: "2026-12-23T10:00:00+00:00" },
    ],
  };

  // Concurrent write from another device arrives before our first PUT.
  var remoteV2 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T12:00:00+00:00",
    extraServerMeta: "preserve-me",
    people: [
      { id: "ppl_a00001", name: "Sofia Vance", category: "family", cadenceDays: 10, lastTalked: "2026-12-22", updatedAt: "2026-12-23T12:00:00+00:00" },
      { id: "ppl_b00002", name: "Concurrent Friend", category: "new", cadenceDays: 14, lastTalked: "2026-12-23", metOn: "2026-12-23", updatedAt: "2026-12-23T12:00:00+00:00" },
    ],
    interactions: [
      { id: "int_a00001", personId: "ppl_a00001", date: "2026-12-10", kind: "call", note: "Initial", updatedAt: "2026-12-23T10:00:00+00:00" },
      { id: "int_b00002", personId: "ppl_a00001", date: "2026-12-22", kind: "hangout", note: "Dinner from phone", updatedAt: "2026-12-23T12:00:00+00:00" },
    ],
  };

  var localEdited = Core.logCatchUp(
    remoteV1,
    { personId: "ppl_a00001", date: "2026-12-23", kind: "message", note: "Checked in from laptop" },
    { today: TODAY, now: "2026-12-23T14:00:00+00:00", interactionId: "int_local9" }
  ).doc;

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
      "2026-12-23T14:05:00+00:00"
    );

    assert.strictEqual(getCount, 2, "GET ran initially and again after 409");
    assert.strictEqual(putCount, 2, "PUT retried once after 409");
    assert.strictEqual(finalPayload.schemaVersion, 1);
    assert.strictEqual(finalPayload.extraServerMeta, "preserve-me");
    assert.strictEqual(finalPayload.people.length, 2, "concurrent remote person preserved");
    assert.strictEqual(finalPayload.interactions.length, 3, "all 3 interactions merged");
    var sofia = finalPayload.people.find(function (p) { return p.id === "ppl_a00001"; });
    assert.strictEqual(sofia.lastTalked, "2026-12-23", "recomputed latest non-deleted date");
    assert.strictEqual(result.people.length, 2);
  } finally {
    global.fetch = origFetch;
  }
});

test("People pillar stats and directory filtering compute accurate counts and search results", function () {
  var doc = makeDoc(
    [
      {
        id: "ppl_1",
        name: "Ana Costa",
        category: "new",
        cadenceDays: 14,
        lastTalked: "2026-12-20",
        metOn: "2026-12-05",
        birthday: "12-30",
        whereMet: "Café Braga",
        context: "Discussed design systems",
        pinned: false,
      },
      {
        id: "ppl_2",
        name: "Bruno Lima",
        category: "friends",
        cadenceDays: 21,
        lastTalked: "2026-11-15",
        metOn: "2026-04-12",
        birthday: "06-15",
        whereMet: "Running club",
        context: "Marathon buddy",
        pinned: true,
      },
      {
        id: "ppl_3",
        name: "Deleted Contact",
        category: "new",
        cadenceDays: 14,
        lastTalked: "2026-12-22",
        metOn: "2026-12-22",
        birthday: "12-24",
        deleted: true,
      },
    ],
    [
      { id: "int_1", personId: "ppl_1", date: "2026-12-05", kind: "met", note: "Met at café" },
      { id: "int_2", personId: "ppl_1", date: "2026-12-20", kind: "catchup", note: "Follow-up coffee" },
      { id: "int_3", personId: "ppl_2", date: "2026-11-15", kind: "hangout", note: "Old > 30d" },
      { id: "int_4", personId: "ppl_1", date: "2026-12-21", kind: "message", note: "Deleted int", deleted: true },
      { id: "int_5", personId: "ppl_3", date: "2026-12-22", kind: "met", note: "Deleted person int" },
    ]
  );

  var stats = Core.computeStats(doc, TODAY);
  assert.strictEqual(stats.totalActive, 2);
  assert.strictEqual(stats.newMetThisMonth, 1);
  assert.strictEqual(stats.newMetThisYear, 2);
  assert.strictEqual(stats.catchUpsLast30d, 2);
  assert.strictEqual(stats.upcomingBirthdayCount, 1);
  assert.strictEqual(stats.upcomingBirthdays[0].person.id, "ppl_1");
  assert.strictEqual(stats.checkInCount, 2, "Ana upcoming bday + Bruno overdue");
  assert.deepStrictEqual(stats.categoryCounts, { all: 2, family: 0, friends: 1, new: 1, career: 0 });

  // Pinned first ordering.
  var all = Core.filterPeople(doc, { category: "all", query: "" }, TODAY);
  assert.strictEqual(all[0].person.id, "ppl_2");

  // Accent-insensitive search across whereMet & context.
  var byAccent = Core.filterPeople(doc, { category: "all", query: "cafe braga" }, TODAY);
  assert.strictEqual(byAccent.length, 1);
  assert.strictEqual(byAccent[0].person.id, "ppl_1");

  var byCat = Core.filterPeople(doc, { category: "friends", query: "" }, TODAY);
  assert.strictEqual(byCat.length, 1);
  assert.strictEqual(byCat[0].person.id, "ppl_2");
});

test("Demo fixtures are clean, fictional, privacy-safe, and rich on any calendar date", function () {
  ["2026-12-23", "2026-01-01", "2026-07-15"].forEach(function (day) {
    var demo = Core.createDemoDocument(day);
    var json = JSON.stringify(demo);
    assert.strictEqual(demo.schemaVersion, 1);
    assert.ok(demo.people.length >= 6);
    assert.ok(demo.interactions.length >= 6);
    // Hard privacy check: zero email addresses, phone numbers, or contact-detail fields.
    var textFields = demo.people
      .map(function (p) { return [p.name, p.whereMet, p.context].join(" "); })
      .concat(demo.interactions.map(function (i) { return i.note; }))
      .join("\n");
    assert.strictEqual(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(textFields), false);
    assert.strictEqual(/\+?\d[\d\s\-()]{6,}\d/.test(textFields), false);
    demo.people.forEach(function (p) {
      assert.strictEqual("phone" in p, false);
      assert.strictEqual("email" in p, false);
      assert.strictEqual("address" in p, false);
    });

    var stats = Core.computeStats(demo, day);
    assert.ok(stats.checkInCount >= 3, "demo has nudge items on " + day);
    assert.ok(stats.upcomingBirthdayCount >= 1, "demo has upcoming birthday on " + day);
    assert.ok(stats.newMetThisMonth >= 1, "demo has new person met this month on " + day);
    assert.ok(stats.catchUpsLast30d >= 3, "demo has recent catch-ups on " + day);
  });
});

test("HTML & CSS honor canonical dong-ui design system and zero theme toggle invariant", function () {
  var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  var css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  var appJs = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  var coreJs = fs.readFileSync(path.join(__dirname, "core.js"), "utf8");

  assert.ok(html.indexOf('/dong-ui/theme.css') !== -1);
  assert.ok(html.indexOf('/dong-ui/theme.js') !== -1);
  assert.ok(html.indexOf('/dong-ui/gh-sync.js') !== -1);
  assert.ok(html.indexOf('Encode+Sans') !== -1);
  assert.ok(html.indexOf('class="dong-topbar nav-glass"') !== -1);
  assert.ok(html.indexOf('<h1 class="dong-topbar__title"><a href="/" aria-label="Back to Hub"') !== -1);
  assert.ok(html.indexOf('>People</a>') !== -1);
  assert.strictEqual(html.indexOf('← Hub'), -1);
  assert.strictEqual(html.indexOf('dong-topbar__back'), -1);

  // CRITICAL: zero theme toggle anywhere in people/
  [html, css, appJs, coreJs].forEach(function (src) {
    assert.strictEqual(src.indexOf("data-dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("toggleTheme"), -1);
  });
});
