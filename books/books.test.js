"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var Core = require("./core.js");
var GhSync = require("../dong-ui/gh-sync.js");

var TODAY = "2026-12-23";
var NOW = "2026-12-23T14:30:00+00:00";

function makeDoc(books, extra) {
  return Core.normalizeDocument(
    Object.assign(
      {
        schemaVersion: 1,
        updatedAt: NOW,
        yearlyGoal: 12,
        books: books || [],
      },
      extra || {}
    ),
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

test("Progress uses pages when available and percent otherwise; finished books read 100%", function () {
  var pages = Core.progressOf({ status: "reading", currentPage: 78, totalPages: 312 });
  assert.strictEqual(pages.percent, 25);
  assert.strictEqual(pages.mode, "pages");

  var pct = Core.progressOf({ status: "reading", progressPercent: 34 });
  assert.strictEqual(pct.percent, 34);
  assert.strictEqual(pct.mode, "percent");

  var done = Core.progressOf({ status: "finished", currentPage: 10, totalPages: 200, progressPercent: 12 });
  assert.strictEqual(done.percent, 100);

  assert.strictEqual(Core.normalizeStatus("Want to Read"), "want");
  assert.strictEqual(Core.normalizeRating(9), 5);
  assert.strictEqual(Core.normalizeRating(0), 0);
  assert.deepStrictEqual(Core.normalizeTags("Systems, writing, systems"), ["systems", "writing"]);
});

test("Add book, capture takeaways/quotes, reorder takeaways, and update yearly stats", function () {
  var doc = Core.emptyDocument(NOW);
  var added = Core.addBook(
    doc,
    {
      title: "The Quiet Architecture",
      author: "Mira Solenne",
      status: "reading",
      currentPage: 40,
      totalPages: 200,
      tags: "systems, craft",
    },
    { today: TODAY, now: NOW, bookId: "bk_quiet1" }
  );

  assert.strictEqual(added.book.id, "bk_quiet1");
  assert.strictEqual(added.book.status, "reading");
  assert.strictEqual(added.book.startedOn, TODAY);
  assert.strictEqual(Core.progressOf(added.book).percent, 20);
  assert.deepStrictEqual(added.book.tags, ["systems", "craft"]);

  var withTake = Core.addTakeaway(added.doc, "bk_quiet1", "Name the constraint first.", {
    now: NOW,
    takeawayId: "tk_one001",
  });
  withTake = Core.addTakeaway(withTake.doc, "bk_quiet1", "Review the seams first.", {
    now: NOW,
    takeawayId: "tk_two002",
  });
  withTake = Core.addTakeaway(withTake.doc, "bk_quiet1", "Keep a decision log.", {
    now: NOW,
    takeawayId: "tk_thr003",
  });
  assert.deepStrictEqual(
    Core.activeTakeaways(withTake.book).map(function (item) { return item.id; }),
    ["tk_one001", "tk_two002", "tk_thr003"]
  );

  var moved = Core.moveTakeaway(withTake.doc, "bk_quiet1", "tk_thr003", -1, { now: NOW });
  assert.deepStrictEqual(
    Core.activeTakeaways(moved.book).map(function (item) { return item.id; }),
    ["tk_one001", "tk_thr003", "tk_two002"]
  );

  var edited = Core.updateTakeaway(moved.doc, "bk_quiet1", "tk_one001", "Name the constraint before the design.", {
    now: NOW,
  });
  assert.strictEqual(Core.activeTakeaways(edited.book)[0].text, "Name the constraint before the design.");

  var quoted = Core.addQuote(edited.doc, "bk_quiet1", { text: "A calm system is one whose next change is obvious.", page: 42 }, {
    now: NOW,
    quoteId: "qt_one001",
  });
  assert.strictEqual(quoted.quote.page, 42);

  var finished = Core.updateBook(quoted.doc, "bk_quiet1", { status: "finished", rating: 5 }, { today: TODAY, now: NOW });
  assert.strictEqual(finished.book.finishedOn, TODAY);
  assert.strictEqual(Core.progressOf(finished.book).percent, 100);

  var stats = Core.computeStats(finished.doc, TODAY);
  assert.strictEqual(stats.finishedThisYear, 1);
  assert.strictEqual(stats.takeawayCount, 3);
  assert.strictEqual(stats.quoteCount, 1);
  assert.strictEqual(stats.yearlyGoal, 24);

  var goalDoc = Core.setYearlyGoal(finished.doc, 8, { now: NOW });
  assert.strictEqual(Core.computeStats(goalDoc, TODAY).goalPercent, 13);

  assert.throws(function () {
    Core.addBook(doc, { title: "   " }, { today: TODAY, now: NOW });
  }, /Title is required/);
});

test("Shelves, accent-insensitive search, takeaway feed, and random takeaway resurfacing", function () {
  var doc = makeDoc([
    {
      id: "bk_read01",
      title: "Café Notes",
      author: "Elena Lindqvist",
      status: "reading",
      currentPage: 50,
      totalPages: 100,
      tags: ["writing"],
      takeaways: [{ id: "tk_read01", text: "Read yesterday aloud.", updatedAt: NOW }],
      quotes: [{ id: "qt_read01", text: "Leave a wide margin.", page: 12, updatedAt: NOW }],
    },
    {
      id: "bk_done01",
      title: "Harbor Notes",
      author: "Julian Park",
      status: "finished",
      rating: 5,
      finishedOn: "2026-05-09",
      tags: ["attention"],
      takeaways: [{ id: "tk_done01", text: "Cut the second example.", updatedAt: NOW }],
      quotes: [],
    },
    {
      id: "bk_want01",
      title: "Maps of Attention",
      author: "Noah Ellis",
      status: "want",
      tags: ["focus"],
      takeaways: [],
      quotes: [],
    },
    {
      id: "bk_del001",
      title: "Deleted Draft",
      author: "Nobody",
      status: "reading",
      deleted: true,
      takeaways: [{ id: "tk_del001", text: "Should stay hidden.", updatedAt: NOW }],
    },
  ]);

  assert.deepStrictEqual(
    Core.filterBooks(doc, { shelf: "reading" }).map(function (b) { return b.id; }),
    ["bk_read01"]
  );
  assert.strictEqual(Core.filterBooks(doc, { shelf: "all" }).length, 3);
  assert.strictEqual(Core.filterBooks(doc, { shelf: "want" })[0].id, "bk_want01");

  var byAccent = Core.filterBooks(doc, { shelf: "all", query: "cafe notes" });
  assert.strictEqual(byAccent.length, 1);
  assert.strictEqual(byAccent[0].id, "bk_read01");

  var byTakeaway = Core.filterBooks(doc, { shelf: "all", query: "second example" });
  assert.strictEqual(byTakeaway.length, 1);
  assert.strictEqual(byTakeaway[0].id, "bk_done01");

  var byQuote = Core.filterBooks(doc, { shelf: "all", query: "wide margin" });
  assert.strictEqual(byQuote[0].id, "bk_read01");

  var feed = Core.takeawayFeed(doc, "margin");
  assert.strictEqual(feed.length, 1);
  assert.strictEqual(feed[0].kind, "quote");

  var pick = Core.pickRandomTakeaway(doc, function () { return 0; });
  assert.strictEqual(pick.id, "tk_done01", "random highlight prefers finished-book lessons");
  assert.strictEqual(pick.title, "Harbor Notes");

  var stats = Core.computeStats(doc, TODAY);
  assert.deepStrictEqual(stats.shelfCounts, { all: 3, reading: 1, finished: 1, want: 1 });
  assert.strictEqual(stats.takeawayCount, 2);
  assert.strictEqual(stats.finishedThisYear, 1);
});

test("Soft-delete hides a book from shelves and restore brings it back", function () {
  var doc = makeDoc([
    { id: "bk_keep01", title: "Keep", author: "A", status: "want", takeaways: [], quotes: [] },
    { id: "bk_gone01", title: "Gone", author: "B", status: "reading", takeaways: [], quotes: [] },
  ]);
  var deleted = Core.softDeleteBook(doc, "bk_gone01", { now: NOW });
  assert.strictEqual(Core.filterBooks(deleted, { shelf: "all" }).length, 1);
  assert.strictEqual(deleted.books.find(function (b) { return b.id === "bk_gone01"; }).deleted, true);

  var restored = Core.restoreBook(deleted, "bk_gone01", { now: NOW });
  assert.strictEqual(Core.filterBooks(restored, { shelf: "all" }).length, 2);
});

test("409 union-by-id merge: newer updatedAt wins, preserves unknown keys, never hard-deletes", function () {
  var local = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T15:00:00+00:00",
    yearlyGoal: 18,
    localMeta: "keep-local-top",
    books: [
      {
        id: "bk_shared",
        title: "Quiet Architecture (Local Newer)",
        author: "Mira Solenne",
        status: "reading",
        currentPage: 90,
        totalPages: 300,
        updatedAt: "2026-12-23T15:00:00+00:00",
        localCustomTag: "vip",
        takeaways: [
          { id: "tk_shared", text: "Older local takeaway", updatedAt: "2026-12-10T10:00:00+00:00", localFlag: true },
        ],
        quotes: [],
      },
      {
        id: "bk_local1",
        title: "Only Local",
        author: "Local Author",
        status: "want",
        updatedAt: "2026-12-23T14:55:00+00:00",
        takeaways: [],
        quotes: [],
      },
    ],
  };

  var remote = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T14:50:00+00:00",
    yearlyGoal: 12,
    remoteMeta: "keep-remote-top",
    books: [
      {
        id: "bk_shared",
        title: "Quiet Architecture (Remote Older)",
        author: "Mira Solenne",
        status: "reading",
        currentPage: 40,
        totalPages: 300,
        updatedAt: "2026-12-20T10:00:00+00:00",
        remoteExtra: { source: "phone" },
        takeaways: [
          { id: "tk_shared", text: "Remote newer edited takeaway", updatedAt: "2026-12-22T18:00:00+00:00", remoteExtraTake: 99 },
        ],
        quotes: [
          { id: "qt_remote", text: "Remote quote from another device", page: 8, updatedAt: "2026-12-22T21:00:00+00:00" },
        ],
      },
      {
        id: "bk_remot1",
        title: "Only Remote (Soft Deleted)",
        author: "Remote Author",
        status: "finished",
        deleted: true,
        updatedAt: "2026-12-22T09:00:00+00:00",
        takeaways: [],
        quotes: [],
      },
    ],
  };

  var merged = Core.mergeDocuments(local, remote, "2026-12-23T15:05:00+00:00");
  assert.strictEqual(merged.schemaVersion, 1);
  assert.strictEqual(merged.localMeta, "keep-local-top");
  assert.strictEqual(merged.remoteMeta, "keep-remote-top");
  assert.strictEqual(merged.yearlyGoal, 18);
  assert.strictEqual(merged.books.length, 3, "union preserves all 3 books including soft-deleted");

  var shared = merged.books.find(function (b) { return b.id === "bk_shared"; });
  assert.strictEqual(shared.title, "Quiet Architecture (Local Newer)");
  assert.strictEqual(shared.currentPage, 90);
  assert.strictEqual(shared.localCustomTag, "vip");
  assert.deepStrictEqual(shared.remoteExtra, { source: "phone" });
  assert.strictEqual(shared.takeaways[0].text, "Remote newer edited takeaway");
  assert.strictEqual(shared.takeaways[0].remoteExtraTake, 99);
  assert.strictEqual(shared.takeaways[0].localFlag, true);
  assert.strictEqual(shared.quotes.length, 1);
  assert.strictEqual(shared.quotes[0].id, "qt_remote");

  var remoteDeleted = merged.books.find(function (b) { return b.id === "bk_remot1"; });
  assert.strictEqual(remoteDeleted.deleted, true, "soft-deleted record is never hard-deleted");
});

test("Core.syncSave handles HTTP 409 conflict by fetching fresh books.json, merging union-by-id, and retrying PUT once", async function () {
  var TOKEN = "ghp_test_token_redacted";
  var FILE_URL = "https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/books.json";

  function toB64(obj) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
  }
  function fromB64(b64) {
    return JSON.parse(decodeURIComponent(escape(atob(String(b64).replace(/\s/g, "")))));
  }

  var remoteV1 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T10:00:00+00:00",
    yearlyGoal: 12,
    books: [
      {
        id: "bk_a00001",
        title: "Harbor Notes",
        author: "Julian Park",
        status: "reading",
        currentPage: 20,
        totalPages: 200,
        updatedAt: "2026-12-23T10:00:00+00:00",
        takeaways: [],
        quotes: [],
      },
    ],
  };

  var remoteV2 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T12:00:00+00:00",
    yearlyGoal: 12,
    extraServerMeta: "preserve-me",
    books: [
      {
        id: "bk_a00001",
        title: "Harbor Notes",
        author: "Julian Park",
        status: "reading",
        currentPage: 20,
        totalPages: 200,
        updatedAt: "2026-12-23T10:00:00+00:00",
        takeaways: [],
        quotes: [],
      },
      {
        id: "bk_b00002",
        title: "Concurrent Title",
        author: "Phone Reader",
        status: "want",
        updatedAt: "2026-12-23T12:00:00+00:00",
        takeaways: [],
        quotes: [],
      },
    ],
  };

  var localEdited = Core.addTakeaway(remoteV1, "bk_a00001", "Write the closing sentence first.", {
    now: "2026-12-23T14:00:00+00:00",
    takeawayId: "tk_local9",
  }).doc;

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
    assert.strictEqual(finalPayload.books.length, 2, "concurrent remote book preserved");
    var harbor = finalPayload.books.find(function (b) { return b.id === "bk_a00001"; });
    assert.strictEqual(harbor.takeaways.length, 1);
    assert.strictEqual(harbor.takeaways[0].text, "Write the closing sentence first.");
    assert.strictEqual(result.books.length, 2);
  } finally {
    global.fetch = origFetch;
  }
});

test("Demo fixtures are clean, fictional, privacy-safe, and rich on any calendar date", function () {
  ["2026-12-23", "2026-01-01", "2026-07-15"].forEach(function (day) {
    var demo = Core.createDemoDocument(day);
    assert.strictEqual(demo.schemaVersion, 1);
    assert.ok(demo.books.length >= 6);
    var stats = Core.computeStats(demo, day);
    assert.ok(stats.readingCount >= 1, "demo has a book in progress on " + day);
    assert.ok(stats.finishedCount >= 1, "demo has a finished book on " + day);
    assert.ok(stats.wantCount >= 1, "demo has a want-to-read book on " + day);
    assert.ok(stats.takeawayCount >= 6, "demo has takeaways on " + day);
    assert.ok(stats.quoteCount >= 3, "demo has quotes on " + day);
    assert.ok(stats.finishedThisYear >= 1, "demo counts toward the yearly goal on " + day);
    assert.ok(Core.pickRandomTakeaway(demo, function () { return 0.2; }));

    var textFields = demo.books
      .map(function (b) {
        return [b.title, b.author, (b.tags || []).join(" ")]
          .concat((b.takeaways || []).map(function (t) { return t.text; }))
          .concat((b.quotes || []).map(function (q) { return q.text; }))
          .join(" ");
      })
      .join("\n");
    assert.strictEqual(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(textFields), false);
    assert.strictEqual(/\+?\d[\d\s\-()]{6,}\d/.test(textFields), false);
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
  assert.ok(html.indexOf(">Books</a>") !== -1);
  assert.strictEqual(html.indexOf("← Hub"), -1);
  assert.strictEqual(html.indexOf("dong-topbar__back"), -1);
  assert.ok(html.indexOf("Want to Read") !== -1);
  assert.ok(html.indexOf("Random takeaway") !== -1);
  assert.ok(coreJs.indexOf('APP_ID = "books"') !== -1);
  assert.ok(appJs.indexOf("Core.APP_ID") !== -1);

  [html, css, appJs, coreJs].forEach(function (src) {
    assert.strictEqual(src.indexOf("data-dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("toggleTheme"), -1);
  });

  assert.ok(css.indexOf("tabular-nums") !== -1);
  assert.ok(css.indexOf("min-height: 44px") !== -1);
});
