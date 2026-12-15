var assert = require("assert");

var store = {};
global.localStorage = {
  getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
  setItem: function (key, value) { store[key] = String(value); },
};
global.SRS = { load: function () { return {}; } };
require("./daily.js");

var day = Daily.lisbonDay(new Date("2026-12-15T12:00:00Z"));
Daily.saveJourney({
  events: [
    { date: day, type: "study", count: 4, cards: ["a", "b", "c", "d"] },
    { date: day, type: "study", deck: "aws-clf-c02", count: 2, cards: ["aws1", "aws2"] },
  ],
});

assert.strictEqual(Daily.reviewedToday(new Date("2026-12-15T12:00:00Z")), 4);
assert.strictEqual(Daily.reviewedToday(new Date("2026-12-15T12:00:00Z"), "aws-clf-c02"), 2);

Daily.logAnswer("aws1", new Date("2026-12-15T12:00:00Z"), "aws-clf-c02");
assert.strictEqual(Daily.reviewedToday(new Date("2026-12-15T12:00:00Z"), "aws-clf-c02"), 2);
Daily.logAnswer("aws3", new Date("2026-12-15T12:00:00Z"), "aws-clf-c02");
assert.strictEqual(Daily.reviewedToday(new Date("2026-12-15T12:00:00Z"), "aws-clf-c02"), 3);
assert.strictEqual(Daily.reviewedToday(new Date("2026-12-15T12:00:00Z")), 4);

console.log("daily.test.js ok");
