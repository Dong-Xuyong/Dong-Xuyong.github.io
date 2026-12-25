var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var Data = require("./data.js");
var Core = require("./core.js");
var GhSync = require("../dong-ui/gh-sync.js");

function makeSeqRng(values) {
  var i = 0;
  return function () {
    var v = values[i % values.length];
    i += 1;
    return v;
  };
}

// =========================================================
// 1. Curated Data & Shell Invariants
// =========================================================

test("curated question bank has 24+ production GenAI/RAG questions across all 7 required topics", function () {
  var expectedTopics = [
    "Retrieval",
    "Chunking",
    "Reranking",
    "Evals",
    "Agents",
    "System Design",
    "AWS & Cloud",
  ];
  assert.deepStrictEqual(Data.TOPICS, expectedTopics);
  assert.ok(Data.QUESTIONS.length >= 24, "Expected at least 24 questions, got " + Data.QUESTIONS.length);

  var ids = {};
  var byTopic = {};
  Data.QUESTIONS.forEach(function (q) {
    assert.ok(q.id && !ids[q.id], "Duplicate or missing question id: " + q.id);
    ids[q.id] = true;
    assert.ok(expectedTopics.indexOf(q.topic) !== -1, "Unexpected topic: " + q.topic);
    assert.ok(typeof q.prompt === "string" && q.prompt.length > 25, "Prompt too short: " + q.id);
    assert.ok(Array.isArray(q.keyPoints) && q.keyPoints.length >= 3, "Need >=3 key points: " + q.id);
    assert.ok(typeof q.followUp === "string" && q.followUp.length > 15, "Missing followUp: " + q.id);
    byTopic[q.topic] = (byTopic[q.topic] || 0) + 1;
  });

  expectedTopics.forEach(function (topic) {
    assert.ok(byTopic[topic] >= 3, "Expected >=3 questions in topic " + topic);
  });
});

test("pre-seeded STAR templates match Dong's 5 real projects with [fill in] metric cues", function () {
  assert.strictEqual(Data.DEFAULT_STORIES.length, 5);
  var titles = Data.DEFAULT_STORIES.map(function (s) { return s.title; }).join(" | ");
  assert.match(titles, /MEGSI/i);
  assert.match(titles, /FitnessAPP/i);
  assert.match(titles, /RAG/i);
  assert.match(titles, /AF Braga/i);
  assert.match(titles, /Zara/i);

  Data.DEFAULT_STORIES.forEach(function (st) {
    assert.match(st.id, /^str_[a-z0-9]{6}$/);
    assert.ok(st.hook && st.situation && st.task && st.action && st.result);
    assert.ok(Array.isArray(st.tags) && st.tags.length >= 2);
    assert.ok(Core.hasFillInPlaceholder(st.result), "Expected [fill in ...] metric cue in " + st.id);
    assert.strictEqual(Core.isStoryReady(st), false, "Pre-seeded template should stay not-ready until metrics filled");
  });
});

test("interview/index.html enforces dong-ui contract and zero theme toggles", function () {
  var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /\/dong-ui\/theme\.css/);
  assert.match(html, /\/dong-ui\/theme\.js/);
  assert.match(html, /\/dong-ui\/gh-sync\.js/);
  assert.match(html, /class="dong-topbar nav-glass"/);
  assert.match(html, /<h1 class="dong-topbar__title"><a href="\/" aria-label="Back to Hub"[^>]*>Interview<\/a><\/h1>/);
  assert.doesNotMatch(html, /← Hub/);
  assert.doesNotMatch(html, /dong-topbar__back/);
  assert.strictEqual(html.indexOf("data-dong-theme-toggle"), -1, "Must contain 0 theme toggles");
  assert.strictEqual(html.indexOf("dong-theme-toggle"), -1, "Must contain 0 theme toggle classes");
});

// =========================================================
// 2. Timer Formatting, Progress & Urgency
// =========================================================

test("timer formatting handles 90s, 2m, sub-10s, zero, negative, and fractional values", function () {
  assert.strictEqual(Core.formatTimer(90), "01:30");
  assert.strictEqual(Core.formatTimer(120), "02:00");
  assert.strictEqual(Core.formatTimer(65), "01:05");
  assert.strictEqual(Core.formatTimer(9), "00:09");
  assert.strictEqual(Core.formatTimer(0), "00:00");
  assert.strictEqual(Core.formatTimer(-12), "00:00");
  assert.strictEqual(Core.formatTimer(59.9), "00:59");
  assert.strictEqual(Core.formatTimer(NaN), "00:00");
});

test("timerProgress and timerUrgency clamp cleanly across states", function () {
  assert.strictEqual(Core.timerProgress(90, 90), 1);
  assert.strictEqual(Core.timerProgress(45, 90), 0.5);
  assert.strictEqual(Core.timerProgress(0, 90), 0);
  assert.strictEqual(Core.timerProgress(-5, 90), 0);
  assert.strictEqual(Core.timerProgress(150, 90), 1);

  assert.strictEqual(Core.timerUrgency(90, 90), "normal");
  assert.strictEqual(Core.timerUrgency(30, 120), "warn");
  assert.strictEqual(Core.timerUrgency(15, 90), "urgent");
  assert.strictEqual(Core.timerUrgency(0, 90), "done");
});

// =========================================================
// 3. Weakest-Area Selection & Topic Ranking
// =========================================================

test("weakest-area selection prioritizes rating 1 (Needs work) > Unseen > Solid (2) > Nailed it (3)", function () {
  var ratings = {
    "ret-01": { rating: 3, attempts: 2, lastAt: "2026-12-20T10:00:00+00:00" },
    "evl-02": { rating: 1, attempts: 1, lastAt: "2026-12-21T10:00:00+00:00" },
    "agt-01": { rating: 2, attempts: 1, lastAt: "2026-12-22T10:00:00+00:00" },
  };

  var weakestTopic = Core.findWeakestTopic(Data.QUESTIONS, ratings, Data.TOPICS);
  assert.strictEqual(weakestTopic.topic, "Evals", "Topic containing a Needs work (1) question should be weakest");

  var picked = Core.selectNextQuestion(Data.QUESTIONS, ratings, {
    mode: "weakest",
    topic: "All",
    topicsOrder: Data.TOPICS,
    rng: function () { return 0; },
  });
  assert.strictEqual(picked.question.id, "evl-02");
  assert.match(picked.reason, /Needs work/);

  // Excluding evl-02 moves to next weakest: unseen question inside weakest topic (Evals)
  var nextPicked = Core.selectNextQuestion(Data.QUESTIONS, ratings, {
    mode: "weakest",
    topic: "All",
    excludeId: "evl-02",
    topicsOrder: Data.TOPICS,
    rng: function () { return 0; },
  });
  assert.strictEqual(nextPicked.question.topic, "Evals");
  assert.notStrictEqual(nextPicked.question.id, "evl-02");
  assert.match(nextPicked.reason, /Unseen/);
});

test("weakest-area breaks ties by oldest lastAt once all questions are rated", function () {
  var subset = Data.QUESTIONS.slice(0, 3);
  var ratings = {
    "ret-01": { rating: 2, attempts: 1, lastAt: "2026-12-22T10:00:00+00:00" },
    "ret-02": { rating: 2, attempts: 1, lastAt: "2026-12-19T10:00:00+00:00" },
    "ret-03": { rating: 3, attempts: 2, lastAt: "2026-12-18T10:00:00+00:00" },
  };
  var picked = Core.selectNextQuestion(subset, ratings, {
    mode: "weakest",
    rng: function () { return 0; },
  });
  assert.strictEqual(picked.question.id, "ret-02", "Oldest Solid question should win over newer Solid and Nailed it");
});

test("topic filter and random mode respect constraints and excludeId", function () {
  var picked = Core.selectNextQuestion(Data.QUESTIONS, {}, {
    mode: "random",
    topic: "AWS & Cloud",
    excludeId: "aws-01",
    rng: function () { return 0; },
  });
  assert.strictEqual(picked.question.topic, "AWS & Cloud");
  assert.notStrictEqual(picked.question.id, "aws-01");
  assert.match(picked.reason, /Random · AWS & Cloud/);
});

// =========================================================
// 4. Rating, Mastery & Readiness KPI Aggregation
// =========================================================

test("KPI aggregation counts Lisbon calendar-week drills, mastered questions/topics, STAR readiness, and weakest topic", function () {
  var now = new Date("2026-12-23T14:30:00Z"); // Wednesday in Lisbon (Mon 2026-12-21 .. Sun 2026-12-27)
  var doc = Core.ensureDefaultStories(Core.emptyDocument("2026-12-23T14:00:00+00:00"), Data.DEFAULT_STORIES);

  // Drill inside current Lisbon week
  doc = Core.recordDrill(doc, { questionId: "ret-01", topic: "Retrieval", durationSec: 84, rating: 3, note: "Good RRF" }, "2026-12-21T09:00:00+00:00").doc;
  doc = Core.recordDrill(doc, { questionId: "ret-02", topic: "Retrieval", durationSec: 90, rating: 3, note: "" }, "2026-12-22T18:00:00+00:00").doc;
  doc = Core.recordDrill(doc, { questionId: "ret-03", topic: "Retrieval", durationSec: 95, rating: 3, note: "" }, "2026-12-23T10:00:00+00:00").doc;
  doc = Core.recordDrill(doc, { questionId: "ret-04", topic: "Retrieval", durationSec: 110, rating: 3, note: "" }, "2026-12-23T12:00:00+00:00").doc;

  // Drill from previous week (Sunday 2026-12-20) -> should NOT count in drillsThisWeek
  doc = Core.recordDrill(doc, { questionId: "chk-01", topic: "Chunking", durationSec: 90, rating: 1, note: "Need parent-child" }, "2026-12-20T22:00:00+00:00").doc;

  // Soft-deleted drill inside current week -> should NOT count
  var toDel = Core.recordDrill(doc, { questionId: "agt-01", topic: "Agents", durationSec: 90, rating: 2, note: "oops" }, "2026-12-23T13:00:00+00:00");
  doc = Core.deleteDrill(toDel.doc, toDel.drill.id, "2026-12-23T13:05:00+00:00");

  // Personalize 1 STAR story so it has no [fill in] cues
  doc = Core.updateStory(doc, "str_fitapp", {
    action: "Designed a clean mobile logger and shipped weekly refinements backed by automated tests.",
    result: "Used across 140 logged workouts with sub-second session entry and zero data loss.",
  }, "2026-12-23T13:30:00+00:00");

  var kpis = Core.computeReadinessKpis(Data.QUESTIONS, doc, now, Data.TOPICS);
  assert.strictEqual(kpis.drillsThisWeek, 4);
  assert.strictEqual(kpis.totalDrills, 5);
  assert.strictEqual(kpis.masteredQuestions, 4);
  assert.strictEqual(kpis.totalQuestions, 28);
  assert.strictEqual(kpis.masteredTopics, 1, "All 4 Retrieval questions rated 3 => 1 mastered area");
  assert.strictEqual(kpis.totalTopics, 7);
  assert.strictEqual(kpis.starStoriesReady, 1);
  assert.strictEqual(kpis.starStoriesTotal, 5);
  assert.strictEqual(kpis.weakestTopic, "Chunking", "Chunking has rating 1 so it is the weakest topic");
});

// =========================================================
// 5. Speaking Deep-Link Generation
// =========================================================

test("Speaking deep-link encodes prompts cleanly for /audio-flashcards/?source=interview&prompt=", function () {
  var prompt = "How do you combine BM25 + dense vectors & RRF? (Explain 90% trade-offs)";
  var url = Core.buildSpeakingUrl(prompt);
  assert.ok(url.startsWith("/audio-flashcards/?source=interview&prompt="));

  var parsed = new URL("https://dong-xuyong.github.io" + url);
  assert.strictEqual(parsed.pathname, "/audio-flashcards/");
  assert.strictEqual(parsed.searchParams.get("source"), "interview");
  assert.strictEqual(parsed.searchParams.get("prompt"), prompt);

  var storyPrompt = Core.buildStorySpeakingPrompt(Data.DEFAULT_STORIES[0]);
  var storyUrl = Core.buildSpeakingUrl(storyPrompt);
  var parsedStory = new URL("https://dong-xuyong.github.io" + storyUrl);
  assert.strictEqual(parsedStory.searchParams.get("source"), "interview");
  assert.match(parsedStory.searchParams.get("prompt"), /MEGSI/);
});

// =========================================================
// 6. Drill & STAR CRUD (with Soft-Delete & Unknown Keys)
// =========================================================

test("STAR story CRUD creates str_xxxxxx ids, updates without losing unknown keys, and soft-deletes", function () {
  var doc = Core.emptyDocument("2026-12-23T10:00:00+00:00");
  var created = Core.createStory(
    doc,
    {
      title: "Latency Cut on Retrieval Service",
      hook: "Cut p95 RAG latency by batching reranker pairs and caching embeddings.",
      situation: "Production assistant p95 latency exceeded 4s during peak usage.",
      task: "Bring p95 under 1.8s without losing Recall@5.",
      action: "Profiled stage timings, batched cross-encoder pairs, and added prefix caching.",
      result: "Brought p95 down to 1.4s while keeping Recall@5 steady.",
      tags: ["System trade-off", "Ownership", "ownership", "  Execution  "],
    },
    "2026-12-23T10:05:00+00:00",
    makeSeqRng([0.1, 0.2, 0.3, 0.4, 0.5, 0.6])
  );

  assert.match(created.story.id, /^str_[a-z0-9]{6}$/);
  assert.deepStrictEqual(created.story.tags, ["System trade-off", "Ownership", "Execution"]);
  assert.strictEqual(Core.isStoryReady(created.story), true);
  assert.strictEqual(Core.activeStories(created.doc).length, 1);

  // Inject an unknown key as if written by another client/script
  created.doc.stories[0].customSource = "obsidian-note";
  var updatedDoc = Core.updateStory(
    created.doc,
    created.story.id,
    { hook: "Updated crisp hook." },
    "2026-12-23T10:15:00+00:00"
  );
  assert.strictEqual(updatedDoc.stories[0].hook, "Updated crisp hook.");
  assert.strictEqual(updatedDoc.stories[0].customSource, "obsidian-note", "Unknown key preserved on edit");
  assert.strictEqual(updatedDoc.stories[0].updatedAt, "2026-12-23T10:15:00+00:00");

  // Soft-delete only
  var deletedDoc = Core.deleteStory(updatedDoc, created.story.id, "2026-12-23T10:20:00+00:00");
  assert.strictEqual(deletedDoc.stories.length, 1, "Soft-delete must retain record in array");
  assert.strictEqual(deletedDoc.stories[0].deleted, true);
  assert.strictEqual(deletedDoc.stories[0].updatedAt, "2026-12-23T10:20:00+00:00");
  assert.strictEqual(Core.activeStories(deletedDoc).length, 0);

  // Blank title rejected
  assert.throws(function () {
    Core.createStory(doc, { title: "   " }, "2026-12-23T10:00:00+00:00");
  }, /title/i);
});

test("recordDrill updates questionRatings attempts, takeaway note, and Lisbon timestamp format", function () {
  var doc = Core.emptyDocument("2026-12-23T10:00:00+00:00");
  doc.questionRatings["ret-01"] = {
    rating: 1,
    attempts: 2,
    lastAt: "2026-12-22T10:00:00+00:00",
    extraFlag: "keep-me",
  };

  var res = Core.recordDrill(
    doc,
    { questionId: "ret-01", topic: "Retrieval", durationSec: 88, rating: 3, note: "Nailed BM25 + RRF" },
    "2026-12-23T11:00:00+00:00"
  );
  assert.match(res.drill.id, /^drl_[a-z0-9]{6}$/);
  assert.strictEqual(Core.validTimestamp(res.drill.at), true);
  assert.strictEqual(res.doc.questionRatings["ret-01"].rating, 3);
  assert.strictEqual(res.doc.questionRatings["ret-01"].attempts, 3);
  assert.strictEqual(res.doc.questionRatings["ret-01"].extraFlag, "keep-me");

  var withUpdatedNote = Core.updateDrillNote(
    res.doc,
    res.drill.id,
    "Also mention analyzer tokenization for SKUs",
    "2026-12-23T11:02:00+00:00"
  );
  assert.strictEqual(withUpdatedNote.drills[0].note, "Also mention analyzer tokenization for SKUs");
  assert.strictEqual(withUpdatedNote.drills[0].updatedAt, "2026-12-23T11:02:00+00:00");

  // Lisbon timestamp validation rejects Z suffix and accepts WET/WEST offsets
  assert.strictEqual(Core.validTimestamp("2026-12-23T11:00:00Z"), false);
  assert.strictEqual(Core.validTimestamp("2026-07-15T11:00:00+01:00"), true);
  assert.match(Core.lisbonNow(new Date("2026-07-15T10:00:00Z")), /^2026-07-15T11:00:00\+01:00$/);
  assert.match(Core.lisbonNow(new Date("2026-12-23T10:00:00Z")), /^2026-12-23T10:00:00\+00:00$/);
});

// =========================================================
// 7. 409 Conflict Union-by-ID Merge (Unit + End-to-End GhSync)
// =========================================================

test("mergeDocuments unions drills and stories by id, newer updatedAt wins, preserves unknown keys and soft-deletes, merges questionRatings by latest lastAt", function () {
  var local = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T12:00:00+00:00",
    localMeta: "from-phone",
    drills: [
      {
        id: "drl_shared",
        questionId: "ret-01",
        topic: "Retrieval",
        durationSec: 90,
        rating: 2,
        note: "Older phone note",
        at: "2026-12-23T09:00:00+00:00",
        updatedAt: "2026-12-23T09:05:00+00:00",
        phoneExtra: true,
      },
      {
        id: "drl_loc001",
        questionId: "evl-01",
        topic: "Evals",
        durationSec: 120,
        rating: 3,
        note: "Only on local",
        at: "2026-12-23T11:30:00+00:00",
        updatedAt: "2026-12-23T11:30:00+00:00",
      },
    ],
    stories: [
      {
        id: "str_megsi1",
        title: "MEGSI Thesis (Local Newer)",
        hook: "Local hook",
        situation: "S",
        task: "T",
        action: "A",
        result: "R",
        tags: ["Ownership"],
        updatedAt: "2026-12-23T11:50:00+00:00",
      },
      {
        id: "str_zaraop",
        title: "Zara",
        hook: "Old version before deletion",
        situation: "S",
        task: "T",
        action: "A",
        result: "R",
        tags: ["Teamwork"],
        updatedAt: "2026-12-20T09:00:00+00:00",
      },
    ],
    questionRatings: {
      "ret-01": { rating: 2, attempts: 2, lastAt: "2026-12-23T09:00:00+00:00", localRatingExtra: 1 },
      "evl-01": { rating: 3, attempts: 1, lastAt: "2026-12-23T11:30:00+00:00" },
    },
  };

  var remote = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T11:40:00+00:00",
    remoteMeta: "from-desktop",
    drills: [
      {
        id: "drl_shared",
        questionId: "ret-01",
        topic: "Retrieval",
        durationSec: 90,
        rating: 3,
        note: "Newer desktop note",
        at: "2026-12-23T09:00:00+00:00",
        updatedAt: "2026-12-23T10:00:00+00:00",
        desktopExtra: "kept",
      },
      {
        id: "drl_rem001",
        questionId: "aws-01",
        topic: "AWS & Cloud",
        durationSec: 90,
        rating: 1,
        note: "Only on remote",
        at: "2026-12-23T11:00:00+00:00",
        updatedAt: "2026-12-23T11:00:00+00:00",
      },
    ],
    stories: [
      {
        id: "str_megsi1",
        title: "MEGSI Thesis (Remote Older)",
        hook: "Remote hook",
        situation: "S",
        task: "T",
        action: "A",
        result: "R",
        tags: ["Ambiguity"],
        updatedAt: "2026-12-23T08:00:00+00:00",
        serverSideField: "preserve-this",
      },
      {
        id: "str_zaraop",
        title: "Zara",
        hook: "Deleted on desktop",
        situation: "S",
        task: "T",
        action: "A",
        result: "R",
        tags: ["Teamwork"],
        updatedAt: "2026-12-23T11:10:00+00:00",
        deleted: true,
      },
      {
        id: "str_rem002",
        title: "Remote-only story",
        hook: "Hook",
        situation: "S",
        task: "T",
        action: "A",
        result: "R",
        tags: ["Conflict"],
        updatedAt: "2026-12-23T11:20:00+00:00",
      },
    ],
    questionRatings: {
      "ret-01": { rating: 3, attempts: 4, lastAt: "2026-12-23T10:00:00+00:00", remoteRatingExtra: 2 },
      "aws-01": { rating: 1, attempts: 1, lastAt: "2026-12-23T11:00:00+00:00" },
    },
  };

  var merged = Core.mergeDocuments(local, remote, "2026-12-23T12:05:00+00:00");

  assert.strictEqual(merged.schemaVersion, 1);
  assert.strictEqual(merged.updatedAt, "2026-12-23T12:05:00+00:00");
  assert.strictEqual(merged.localMeta, "from-phone");
  assert.strictEqual(merged.remoteMeta, "from-desktop");

  // Drills unioned: drl_shared (remote newer wins + preserves phoneExtra & desktopExtra), drl_loc001, drl_rem001
  assert.strictEqual(merged.drills.length, 3);
  var sharedDrill = merged.drills.find(function (d) { return d.id === "drl_shared"; });
  assert.strictEqual(sharedDrill.note, "Newer desktop note");
  assert.strictEqual(sharedDrill.rating, 3);
  assert.strictEqual(sharedDrill.phoneExtra, true);
  assert.strictEqual(sharedDrill.desktopExtra, "kept");
  assert.ok(merged.drills.find(function (d) { return d.id === "drl_loc001"; }));
  assert.ok(merged.drills.find(function (d) { return d.id === "drl_rem001"; }));

  // Stories unioned: str_megsi1 (local newer wins + preserves serverSideField), str_zaraop (soft-delete wins), str_rem002
  assert.strictEqual(merged.stories.length, 3);
  var megsi = merged.stories.find(function (s) { return s.id === "str_megsi1"; });
  assert.strictEqual(megsi.title, "MEGSI Thesis (Local Newer)");
  assert.strictEqual(megsi.serverSideField, "preserve-this");
  var zara = merged.stories.find(function (s) { return s.id === "str_zaraop"; });
  assert.strictEqual(zara.deleted, true, "Newer soft-delete must win");
  assert.strictEqual(Core.activeStories(merged).length, 2);

  // questionRatings merged by latest lastAt + unknown keys preserved
  assert.strictEqual(merged.questionRatings["ret-01"].rating, 3);
  assert.strictEqual(merged.questionRatings["ret-01"].attempts, 4);
  assert.strictEqual(merged.questionRatings["ret-01"].lastAt, "2026-12-23T10:00:00+00:00");
  assert.strictEqual(merged.questionRatings["ret-01"].localRatingExtra, 1);
  assert.strictEqual(merged.questionRatings["ret-01"].remoteRatingExtra, 2);
  assert.strictEqual(merged.questionRatings["evl-01"].rating, 3);
  assert.strictEqual(merged.questionRatings["aws-01"].rating, 1);
});

test("syncSave handles 409 conflict end-to-end via GhSync.updateJson: GET fresh, union-by-id merge, PUT once more", async function () {
  var origFetch = global.fetch;
  var cfg = { token: "ghp_test_token", repo: "Dong-Xuyong/progress-sync" };

  function toB64(obj) {
    return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
  }
  function fromB64(b64) {
    return JSON.parse(Buffer.from(String(b64).replace(/\s/g, ""), "base64").toString("utf8"));
  }

  var remoteV1 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T10:00:00+00:00",
    drills: [
      {
        id: "drl_v1aaaa",
        questionId: "ret-01",
        topic: "Retrieval",
        durationSec: 90,
        rating: 2,
        note: "V1 remote drill",
        at: "2026-12-23T10:00:00+00:00",
        updatedAt: "2026-12-23T10:00:00+00:00",
      },
    ],
    stories: [],
    questionRatings: {
      "ret-01": { rating: 2, attempts: 1, lastAt: "2026-12-23T10:00:00+00:00" },
    },
  };

  // Concurrent write from another device before our first PUT lands
  var remoteV2 = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T10:05:00+00:00",
    drills: remoteV1.drills.concat([
      {
        id: "drl_v2bbbb",
        questionId: "sys-01",
        topic: "System Design",
        durationSec: 120,
        rating: 3,
        note: "Concurrent remote drill",
        at: "2026-12-23T10:05:00+00:00",
        updatedAt: "2026-12-23T10:05:00+00:00",
      },
    ]),
    stories: [
      {
        id: "str_rem999",
        title: "Concurrent remote story",
        hook: "Hook",
        situation: "S",
        task: "T",
        action: "A",
        result: "R",
        tags: ["Ownership"],
        updatedAt: "2026-12-23T10:05:00+00:00",
      },
    ],
    questionRatings: {
      "ret-01": { rating: 2, attempts: 1, lastAt: "2026-12-23T10:00:00+00:00" },
      "sys-01": { rating: 3, attempts: 1, lastAt: "2026-12-23T10:05:00+00:00" },
    },
  };

  var localDoc = {
    schemaVersion: 1,
    updatedAt: "2026-12-23T10:06:00+00:00",
    drills: [
      {
        id: "drl_locccc",
        questionId: "evl-02",
        topic: "Evals",
        durationSec: 90,
        rating: 1,
        note: "Local drill",
        at: "2026-12-23T10:06:00+00:00",
        updatedAt: "2026-12-23T10:06:00+00:00",
      },
    ],
    stories: [],
    questionRatings: {
      "evl-02": { rating: 1, attempts: 1, lastAt: "2026-12-23T10:06:00+00:00" },
    },
  };

  var getCount = 0;
  var putCount = 0;
  var lastPutBody = null;

  global.fetch = function (url, opts) {
    var method = ((opts && opts.method) || "GET").toUpperCase();
    assert.strictEqual(
      String(url),
      "https://api.github.com/repos/Dong-Xuyong/progress-sync/contents/interview.json"
    );
    if (method === "GET") {
      getCount += 1;
      var payload = getCount === 1 ? remoteV1 : remoteV2;
      var sha = getCount === 1 ? "sha-v1" : "sha-v2";
      return Promise.resolve({
        status: 200,
        ok: true,
        json: function () {
          return Promise.resolve({ sha: sha, encoding: "base64", content: toB64(payload) });
        },
      });
    }
    if (method === "PUT") {
      putCount += 1;
      var body = JSON.parse(opts.body);
      if (putCount === 1) {
        assert.strictEqual(body.sha, "sha-v1");
        return Promise.resolve({ status: 409, ok: false, json: function () { return Promise.resolve({}); } });
      }
      assert.strictEqual(body.sha, "sha-v2");
      lastPutBody = fromB64(body.content);
      return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve({ content: { sha: "sha-v3" } }); } });
    }
    throw new Error("Unexpected method: " + method);
  };

  try {
    var finalDoc = await Core.syncSave(GhSync, cfg, localDoc, "2026-12-23T10:07:00+00:00");
    assert.strictEqual(getCount, 2, "Must GET fresh interview.json after 409");
    assert.strictEqual(putCount, 2, "Must retry PUT once after 409");
    assert.strictEqual(lastPutBody.schemaVersion, 1);
    assert.strictEqual(lastPutBody.updatedAt, "2026-12-23T10:07:00+00:00");
    assert.strictEqual(lastPutBody.drills.length, 3, "All 3 drills (local + v1 + v2 concurrent) must survive union merge");
    assert.strictEqual(lastPutBody.stories.length, 1, "Concurrent remote story must survive");
    assert.strictEqual(lastPutBody.questionRatings["ret-01"].rating, 2);
    assert.strictEqual(lastPutBody.questionRatings["sys-01"].rating, 3);
    assert.strictEqual(lastPutBody.questionRatings["evl-02"].rating, 1);
    assert.deepStrictEqual(finalDoc, lastPutBody);
  } finally {
    global.fetch = origFetch;
  }
});
