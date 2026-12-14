var assert = require("assert");
var Session = require("./session.js");

assert.strictEqual(Session.GOAL, 20);
assert.strictEqual(Session.EXTRA, 10);

assert.strictEqual(
  Session.continueAfterAdvance({
    reviewedToday: 16,
    index: 16,
    queueLength: 16,
    available: 12,
  }),
  "topup"
);

assert.strictEqual(
  Session.continueAfterAdvance({
    reviewedToday: 18,
    index: 18,
    queueLength: 18,
    available: 4,
  }),
  "topup"
);

assert.strictEqual(
  Session.continueAfterAdvance({
    reviewedToday: 16,
    index: 16,
    queueLength: 16,
    available: 0,
  }),
  "short"
);

assert.strictEqual(
  Session.continueAfterAdvance({
    reviewedToday: 20,
    index: 20,
    queueLength: 20,
    available: 40,
  }),
  "goal"
);

var ids = [];
var n;
for (n = 0; n < 30; n++) ids.push("c" + n);

var full = Session.runSession(ids);
assert.strictEqual(full.ended, "goal");
assert.strictEqual(full.reviewed, 20);

var shortDeck = [];
for (n = 0; n < 10; n++) shortDeck.push("s" + n);
var replay = Session.runSession(shortDeck, {
  rate: function () {
    return "again";
  },
});
assert.strictEqual(replay.ended, "goal");
assert.strictEqual(replay.reviewed, 20);

var exhausted = Session.runSession(shortDeck, {
  rate: function () {
    return "good";
  },
});
assert.strictEqual(exhausted.ended, "short");
assert.strictEqual(exhausted.reviewed, 10);

var extra = Session.runSession(ids, {
  mode: "extra",
  reviewedToday: 20,
  extraTarget: 10,
});
assert.strictEqual(extra.ended, "goal");
assert.strictEqual(extra.reviewed, 30);

console.log("session.test.js ok");
