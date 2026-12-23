var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Compass = require("./compass.js");

// 1. normalizePrompts & buildDeck: active filtering + pinnedPromptId first
var raw = {
  pinnedPromptId: "p-2",
  speakingPrompts: [
    {
      id: "p-1",
      prompt: "First active prompt",
      context: "Lead with numbers.",
      goalId: "g-1",
      category: "Strategy",
      tags: ["q1"],
      active: true,
    },
    {
      id: "p-inactive",
      prompt: "Archived prompt",
      context: "Should be skipped.",
      active: false,
    },
    {
      id: "p-2",
      prompt: "Pinned prompt should appear first",
      context: "End on a lower pitch.",
      goalId: "g-2",
      category: "Executive",
      tags: ["pinned", "voice"],
      active: true,
    },
  ],
};

var deck = Compass.buildDeck(raw);
assert.ok(deck);
assert.strictEqual(deck.slug, "compass-speaking");
assert.strictEqual(deck.title, "Compass Speaking");
assert.strictEqual(deck.cards.length, 2);
assert.strictEqual(deck.cards[0].id, "p-2");
assert.strictEqual(deck.cards[0].pinned, true);
assert.strictEqual(deck.cards[0].domain, "Executive");
assert.strictEqual(deck.cards[0].answer, "End on a lower pitch.");
assert.strictEqual(deck.cards[1].id, "p-1");
assert.strictEqual(deck.cards[1].pinned, false);

// Graceful fallback for missing / empty / inactive-only compass.json
assert.strictEqual(Compass.buildDeck(null), null);
assert.strictEqual(Compass.buildDeck({}), null);
assert.strictEqual(Compass.buildDeck({ speakingPrompts: [{ id: "x", prompt: "Off", active: false }] }), null);

// 2. parseDeepLink & resolveDeepLinkCard
assert.strictEqual(Compass.parseDeepLink(""), null);
assert.strictEqual(Compass.parseDeepLink("?deck=aws-clf-c02"), null);

var dlMatch = Compass.parseDeepLink("?source=compass&promptId=p-1&prompt=Fallback%20text");
assert.ok(dlMatch && dlMatch.isCompass);
assert.strictEqual(dlMatch.promptId, "p-1");
assert.strictEqual(dlMatch.prompt, "Fallback text");

// Matches by promptId in loaded compassDeck
var matchedCard = Compass.resolveDeepLinkCard(dlMatch, deck);
assert.ok(matchedCard);
assert.strictEqual(matchedCard.id, "p-1");
assert.strictEqual(matchedCard.question, "First active prompt");
assert.strictEqual(matchedCard.answer, "Lead with numbers.");

// Falls back gracefully to URL prompt text when compass.json is missing/offline
var offlineCard = Compass.resolveDeepLinkCard(dlMatch, null);
assert.ok(offlineCard);
assert.strictEqual(offlineCard.id, "p-1");
assert.strictEqual(offlineCard.question, "Fallback text");
assert.strictEqual(offlineCard.deckSlug, "compass-speaking");

// Falls back gracefully to URL prompt text when promptId is unknown in loaded compassDeck
var dlUnknown = Compass.parseDeepLink("?source=compass&promptId=missing-99&prompt=Brand%20new%20prompt");
var unknownCard = Compass.resolveDeepLinkCard(dlUnknown, deck);
assert.strictEqual(unknownCard.id, "missing-99");
assert.strictEqual(unknownCard.question, "Brand new prompt");

// 3. normalizeRepQuestions for Daily Speaking reps
var both = Compass.normalizeRepQuestions({
  reflectionQuestion: "What moment landed best?",
  compassQuestion: { id: "cq-1", text: "What is your #1 priority this week?", category: "Focus" },
});
assert.strictEqual(both.reflectionQuestion, "What moment landed best?");
assert.deepStrictEqual(both.compassQuestion, {
  id: "cq-1",
  text: "What is your #1 priority this week?",
  category: "Focus",
});

var none = Compass.normalizeRepQuestions({ title: "Rep without prompts" });
assert.strictEqual(none.reflectionQuestion, null);
assert.strictEqual(none.compassQuestion, null);

var href = Compass.buildDeepLinkHref(both.compassQuestion);
assert.ok(href.indexOf("source=compass") !== -1);
assert.ok(href.indexOf("promptId=cq-1") !== -1);
assert.ok(href.indexOf("prompt=") !== -1);

// 4. fetchCompass is strictly read-only (only calls fetchJson("compass"), never saveJson/updateJson)
var fetchedApps = [];
var writesCalled = 0;
var fakeGhSync = {
  fetchJson: function (cfg, appId) {
    fetchedApps.push(appId);
    return Promise.resolve(raw);
  },
  saveJson: function () { writesCalled += 1; return Promise.resolve(); },
  updateJson: function () { writesCalled += 1; return Promise.resolve(); },
};

Compass.fetchCompass({ token: "t", repo: "r" }, { ghSync: fakeGhSync }).then(function (data) {
  assert.deepStrictEqual(fetchedApps, ["compass"]);
  assert.strictEqual(writesCalled, 0);
  assert.strictEqual(data.pinnedPromptId, "p-2");

  // Error fallback returns null cleanly
  return Compass.fetchCompass(
    { token: "t", repo: "r" },
    { ghSync: { fetchJson: function () { return Promise.reject(new Error("offline")); } } }
  );
}).then(function (fallback) {
  assert.strictEqual(fallback, null);

  // Static checks: no Math.random and never writes to compass.json
  var compassSrc = fs.readFileSync(path.join(__dirname, "compass.js"), "utf8");
  var appSrc = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  assert.strictEqual(compassSrc.indexOf("Math.random"), -1);
  assert.strictEqual(compassSrc.indexOf("saveJson"), -1);
  assert.strictEqual(compassSrc.indexOf("updateJson"), -1);
  assert.strictEqual(appSrc.indexOf('updateJson(cfg, "compass"'), -1);
  assert.strictEqual(appSrc.indexOf('saveJson(cfg, "compass"'), -1);

  console.log("compass.test.js ok");
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
