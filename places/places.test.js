"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var Core = require("./core.js");
var GhSync = require("../dong-ui/gh-sync.js");

var TODAY = "2026-12-23";
var NOW = "2026-12-23T14:30:00+00:00";

function makeDoc(places) {
  return Core.normalizeDocument(
    {
      schemaVersion: 1,
      updatedAt: NOW,
      places: places || [],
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

test("Add place validates required fields, normalizes tags, and logs a first visit", function () {
  var doc = Core.emptyDocument(NOW);
  var res = Core.addPlace(
    doc,
    {
      name: "Harbor Light Café",
      city: "Northhaven",
      country: "Portugal",
      category: "Food & Café",
      visitedOn: TODAY,
      rating: 5,
      companions: "Maya",
      takeaway: "Cardamom bun by the window",
      wouldReturn: true,
      tags: "Pastry, Weekend, pastry",
    },
    { today: TODAY, now: NOW }
  );

  assert.match(res.place.id, /^plc_[a-z0-9]{6}$/);
  assert.strictEqual(res.place.category, "food");
  assert.strictEqual(res.place.rating, 5);
  assert.deepStrictEqual(res.place.tags, ["pastry", "weekend"]);
  assert.strictEqual(res.place.wouldReturn, true);

  var kinds = Core.visitKindMap(res.doc);
  assert.strictEqual(kinds[res.place.id].firstVisit, true);

  assert.throws(function () {
    Core.addPlace(doc, { name: "   ", city: "Northhaven", visitedOn: TODAY, rating: 4 }, { today: TODAY, now: NOW });
  }, /place name/i);

  var invalid = Core.validatePlaceInput({ name: "Trail", visitedOn: "2026-13-40", rating: 0 }, TODAY);
  assert.strictEqual(invalid.ok, false);
  assert.ok(invalid.errors.location);
  assert.ok(invalid.errors.visitedOn);
  assert.ok(invalid.errors.rating);
});

test("Return visits are detected by name+city+country, and yearly summary counts first vs return", function () {
  var first = Core.addPlace(
    Core.emptyDocument(NOW),
    {
      name: "Harbor Light Café",
      city: "Northhaven",
      country: "Portugal",
      category: "food",
      visitedOn: "2026-06-04",
      rating: 4,
      wouldReturn: true,
    },
    { today: TODAY, now: "2026-06-04T10:00:00+00:00", placeId: "plc_first1" }
  );
  var second = Core.addPlace(
    first.doc,
    {
      name: "Harbor Light Café",
      city: "Northhaven",
      country: "Portugal",
      category: "food",
      visitedOn: "2026-12-18",
      rating: 5,
      wouldReturn: true,
    },
    { today: TODAY, now: NOW, placeId: "plc_again1" }
  );
  var withCity = Core.addPlace(
    second.doc,
    {
      name: "Lantern Street Market",
      city: "Northhaven",
      country: "Portugal",
      category: "city",
      visitedOn: "2026-10-14",
      rating: 4,
      wouldReturn: true,
    },
    { today: TODAY, now: NOW, placeId: "plc_city01" }
  );
  var withSpain = Core.addPlace(
    withCity.doc,
    {
      name: "Old Clocktower Gallery",
      city: "Westmere",
      country: "Spain",
      category: "culture",
      visitedOn: "2026-09-06",
      rating: 5,
      wouldReturn: false,
    },
    { today: TODAY, now: NOW, placeId: "plc_cult01" }
  );
  var priorYear = Core.addPlace(
    withSpain.doc,
    {
      name: "Paper Lantern Bookshop",
      city: "Westmere",
      country: "Spain",
      category: "city",
      visitedOn: "2025-11-16",
      rating: 5,
      wouldReturn: true,
    },
    { today: TODAY, now: NOW, placeId: "plc_old001" }
  );

  var kinds = Core.visitKindMap(priorYear.doc);
  assert.strictEqual(kinds.plc_first1.firstVisit, true);
  assert.strictEqual(kinds.plc_again1.returnVisit, true);
  assert.strictEqual(Core.findPriorVisit(priorYear.doc, {
    name: "Harbor Light Café",
    city: "Northhaven",
    country: "Portugal",
  }).id, "plc_again1");

  var stats = Core.computeYearSummary(priorYear.doc, "2026", TODAY);
  assert.strictEqual(stats.totalPlaces, 4);
  assert.strictEqual(stats.uniquePlaces, 3);
  assert.strictEqual(stats.firstTime, 3);
  assert.strictEqual(stats.returnVisit, 1);
  assert.strictEqual(stats.newCities, 1, "Westmere already visited in 2025");
  assert.strictEqual(stats.newCountries, 1, "Spain already visited in 2025");
  assert.strictEqual(stats.wouldReturn, 3);
  assert.strictEqual(stats.categoryCounts.food, 2);
  assert.strictEqual(stats.categoryCounts.city, 1);
  assert.strictEqual(stats.categoryCounts.culture, 1);
});

test("Explore filters search accent-insensitively and honor category, year, and would-return chips", function () {
  var doc = makeDoc([
    {
      id: "plc_a",
      name: "Café Braga Walk",
      city: "Northhaven",
      country: "Portugal",
      category: "city",
      visitedOn: "2026-12-01",
      rating: 4,
      takeaway: "Tiled streets",
      wouldReturn: true,
      tags: ["walk"],
    },
    {
      id: "plc_b",
      name: "Mossback Ridge Trail",
      city: "Cedarhaven",
      country: "Portugal",
      category: "nature",
      visitedOn: "2026-11-22",
      rating: 5,
      companions: "Solo",
      wouldReturn: true,
      tags: ["trail"],
    },
    {
      id: "plc_c",
      name: "Copper Kettle Roastery",
      city: "Cedarhaven",
      country: "Portugal",
      category: "food",
      visitedOn: "2025-08-19",
      rating: 3,
      wouldReturn: false,
      tags: ["coffee"],
    },
    {
      id: "plc_d",
      name: "Deleted Overlook",
      city: "Lumen Bay",
      country: "France",
      category: "nature",
      visitedOn: "2026-05-16",
      rating: 4,
      wouldReturn: true,
      deleted: true,
    },
  ]);

  var all = Core.filterPlaces(doc, { view: "explore" });
  assert.strictEqual(all.length, 3);

  var byAccent = Core.filterPlaces(doc, { query: "cafe braga" });
  assert.strictEqual(byAccent.length, 1);
  assert.strictEqual(byAccent[0].place.id, "plc_a");

  var nature = Core.filterPlaces(doc, { category: "nature" });
  assert.strictEqual(nature.length, 1);
  assert.strictEqual(nature[0].place.id, "plc_b");

  var year2025 = Core.filterPlaces(doc, { year: "2025" });
  assert.strictEqual(year2025.length, 1);
  assert.strictEqual(year2025[0].place.id, "plc_c");

  var skip = Core.filterPlaces(doc, { wouldReturn: "no" });
  assert.strictEqual(skip.length, 1);
  assert.strictEqual(skip[0].place.id, "plc_c");

  var timeline = Core.filterPlaces(doc, { view: "timeline", year: "2026" });
  assert.deepStrictEqual(timeline.map(function (row) { return row.place.id; }), ["plc_a", "plc_b"]);
  var groups = Core.groupTimeline(timeline);
  assert.strictEqual(groups.length, 2);
  assert.strictEqual(groups[0].label, "December 2026");
});

test("Edit, soft-delete, restore, export, and import keep unknown keys and never hard-delete", function () {
  var doc = makeDoc([
    {
      id: "plc_edit1",
      name: "Glasshouse Conservatory",
      city: "Lumen Bay",
      country: "France",
      category: "culture",
      visitedOn: "2026-07-11",
      rating: 5,
      wouldReturn: true,
      customFlag: "keep-me",
    },
  ]);

  var edited = Core.updatePlace(
    doc,
    "plc_edit1",
    { takeaway: "Weekday morning is quieter", rating: 4, tags: "garden" },
    { today: TODAY, now: NOW }
  );
  assert.strictEqual(edited.place.takeaway, "Weekday morning is quieter");
  assert.strictEqual(edited.place.rating, 4);
  assert.strictEqual(edited.place.customFlag, "keep-me");

  var deleted = Core.softDeletePlace(edited.doc, "plc_edit1", { now: NOW });
  assert.strictEqual(deleted.places[0].deleted, true);
  assert.strictEqual(Core.filterPlaces(deleted, {}).length, 0);

  var restored = Core.restorePlace(deleted, "plc_edit1", { now: NOW });
  assert.strictEqual(restored.places[0].deleted, undefined);
  assert.strictEqual(Core.filterPlaces(restored, {}).length, 1);

  var exported = Core.exportDocument(restored);
  var imported = Core.importDocument(exported, NOW);
  assert.strictEqual(imported.places[0].name, "Glasshouse Conservatory");
  assert.strictEqual(imported.places[0].customFlag, "keep-me");

  assert.throws(function () {
    Core.importDocument("{", NOW);
  });
  assert.throws(function () {
    Core.importDocument({ schemaVersion: 1 }, NOW);
  }, /places list/);
});

test("409 union-by-id merge: newer updatedAt wins, preserves unknown keys, never hard-deletes", function () {
  var local = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T15:00:00+00:00",
    localMeta: "keep-local-top",
    places: [
      {
        id: "plc_shared",
        name: "Harbor Light Café (Local Newer)",
        city: "Northhaven",
        country: "Portugal",
        category: "food",
        visitedOn: "2026-12-18",
        rating: 5,
        wouldReturn: true,
        updatedAt: "2026-12-23T15:00:00+00:00",
        localCustomTag: "vip",
      },
      {
        id: "plc_local1",
        name: "Only Local",
        city: "Northhaven",
        country: "Portugal",
        category: "city",
        visitedOn: "2026-12-23",
        rating: 4,
        wouldReturn: true,
        updatedAt: "2026-12-23T14:55:00+00:00",
      },
    ],
  };

  var remote = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T14:50:00+00:00",
    remoteMeta: "keep-remote-top",
    places: [
      {
        id: "plc_shared",
        name: "Harbor Light Café (Remote Older)",
        city: "Northhaven",
        country: "Portugal",
        category: "food",
        visitedOn: "2026-12-18",
        rating: 3,
        wouldReturn: false,
        updatedAt: "2026-12-20T10:00:00+00:00",
        remoteExtra: { source: "shortcut" },
      },
      {
        id: "plc_remot1",
        name: "Only Remote (Soft Deleted)",
        city: "Westmere",
        country: "Spain",
        category: "culture",
        visitedOn: "2026-09-06",
        rating: 4,
        wouldReturn: true,
        deleted: true,
        updatedAt: "2026-12-22T09:00:00+00:00",
      },
    ],
  };

  var merged = Core.mergeDocuments(local, remote, "2026-12-23T15:05:00+00:00");
  assert.strictEqual(merged.schemaVersion, 1);
  assert.strictEqual(merged.localMeta, "keep-local-top");
  assert.strictEqual(merged.remoteMeta, "keep-remote-top");
  assert.strictEqual(merged.places.length, 3);

  var shared = merged.places.find(function (p) { return p.id === "plc_shared"; });
  assert.strictEqual(shared.name, "Harbor Light Café (Local Newer)");
  assert.strictEqual(shared.rating, 5);
  assert.strictEqual(shared.localCustomTag, "vip");
  assert.deepStrictEqual(shared.remoteExtra, { source: "shortcut" });

  var remoteDeleted = merged.places.find(function (p) { return p.id === "plc_remot1"; });
  assert.strictEqual(remoteDeleted.deleted, true);
});

test("Core.syncSave handles HTTP 409 conflict by fetching fresh places.json, merging union-by-id, and retrying PUT once", async function () {
  var TOKEN = "ghp_test_token_redacted";
  var FILE_URL = "https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/places.json";

  function toB64(obj) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
  }
  function fromB64(b64) {
    return JSON.parse(decodeURIComponent(escape(atob(String(b64).replace(/\s/g, "")))));
  }

  var remoteV1 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T10:00:00+00:00",
    places: [
      {
        id: "plc_a00001",
        name: "Harbor Light Café",
        city: "Northhaven",
        country: "Portugal",
        category: "food",
        visitedOn: "2026-06-04",
        rating: 4,
        wouldReturn: true,
        updatedAt: "2026-12-23T10:00:00+00:00",
      },
    ],
  };

  var remoteV2 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T12:00:00+00:00",
    extraServerMeta: "preserve-me",
    places: [
      {
        id: "plc_a00001",
        name: "Harbor Light Café",
        city: "Northhaven",
        country: "Portugal",
        category: "food",
        visitedOn: "2026-06-04",
        rating: 4,
        wouldReturn: true,
        updatedAt: "2026-12-23T10:00:00+00:00",
      },
      {
        id: "plc_b00002",
        name: "Concurrent Trail",
        city: "Cedarhaven",
        country: "Portugal",
        category: "nature",
        visitedOn: "2026-12-22",
        rating: 5,
        wouldReturn: true,
        updatedAt: "2026-12-23T12:00:00+00:00",
      },
    ],
  };

  var localEdited = Core.addPlace(
    remoteV1,
    {
      name: "Night Tram Loop",
      city: "Northhaven",
      country: "Portugal",
      category: "other",
      visitedOn: "2026-12-23",
      rating: 3,
      wouldReturn: false,
    },
    { today: TODAY, now: "2026-12-23T14:00:00+00:00", placeId: "plc_local9" }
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
    assert.strictEqual(finalPayload.places.length, 3, "concurrent remote place preserved");
    assert.strictEqual(result.places.length, 3);
  } finally {
    global.fetch = origFetch;
  }
});

test("Demo fixtures are clean, fictional, privacy-safe, and rich on any calendar date", function () {
  ["2026-12-23", "2026-01-01", "2026-07-15"].forEach(function (day) {
    var demo = Core.createDemoDocument(day);
    assert.strictEqual(demo.schemaVersion, 1);
    assert.ok(demo.places.length >= 8);
    var textFields = demo.places
      .map(function (p) {
        return [p.name, p.city, p.country, p.companions, p.takeaway, (p.tags || []).join(" ")].join(" ");
      })
      .join("\n");
    assert.strictEqual(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(textFields), false);
    assert.strictEqual(/\+?\d[\d\s\-()]{6,}\d/.test(textFields), false);
    demo.places.forEach(function (p) {
      assert.strictEqual("phone" in p, false);
      assert.strictEqual("email" in p, false);
      assert.strictEqual("address" in p, false);
      assert.ok(p.visitedOn <= day, p.id + " visit is not in the future on " + day);
    });

    var stats = Core.computeYearSummary(demo, day.slice(0, 4), day);
    assert.ok(stats.totalPlaces >= 1, "demo has places this year on " + day);
    var kinds = Core.annotateVisits(demo);
    assert.ok(kinds.some(function (row) { return row.returnVisit; }), "demo includes a return visit on " + day);
  });
});

test("HTML, JS & CSS honor canonical dong-ui design system, GitHub sync pattern, and zero theme toggle invariant", function () {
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
  assert.ok(html.indexOf(">Places</a>") !== -1);
  assert.strictEqual(html.indexOf("← Hub"), -1);
  assert.strictEqual(html.indexOf("dong-topbar__back"), -1);
  assert.ok(html.indexOf("Food &amp; Café") !== -1);
  assert.ok(html.indexOf("Nature &amp; Hike") !== -1);
  assert.ok(html.indexOf("Would return") !== -1);
  assert.ok(html.indexOf("Export JSON") !== -1);
  assert.ok(html.indexOf("Import JSON") !== -1);

  assert.ok(appJs.indexOf('GhSync.readConfig') !== -1);
  assert.ok(appJs.indexOf('fetchJson(cfg, "places")') !== -1);
  assert.ok(appJs.indexOf("Core.syncSave") !== -1);
  assert.ok(coreJs.indexOf('ghSync.updateJson(cfg, APP_ID') !== -1);
  assert.ok(coreJs.indexOf('var APP_ID = "places"') !== -1);

  [html, css, appJs, coreJs].forEach(function (src) {
    assert.strictEqual(src.indexOf("data-dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("dong-theme-toggle"), -1);
    assert.strictEqual(src.indexOf("toggleTheme"), -1);
  });
});
