var assert = require("assert");
var StateSync = require("./state-sync.js");

var phone = StateSync.emptyState();
phone.updatedAt = "2026-12-20T10:00:00.000Z";
phone.habits = { ids: ["restarts"], custom: [], updatedAt: "2026-12-20T10:00:00.000Z" };
phone.ratings = {
  "demo-standup": { scores: { pace: 3 }, note: "phone", updatedAt: "2026-12-20T10:00:00.000Z" },
};
phone.stories = {
  s1: { id: "s1", seed: "A hard decision at work.", updatedAt: "2026-12-20T10:00:00.000Z" },
};
phone.takes = {
  t1: { id: "t1", kind: "daily", transcript: "Phone take", updatedAt: "2026-12-20T10:00:00.000Z" },
};
phone.extraFromPhone = { keep: true };

var ipad = StateSync.emptyState();
ipad.updatedAt = "2026-12-21T10:00:00.000Z";
ipad.habits = { ids: ["restarts", "fillers-hedges"], custom: [], updatedAt: "2026-12-21T10:00:00.000Z" };
ipad.ratings = {
  "demo-standup": { scores: { pace: 4 }, note: "ipad", updatedAt: "2026-12-21T09:00:00.000Z" },
  "demo-retro": { scores: { energy: 5 }, note: "", updatedAt: "2026-12-21T09:30:00.000Z" },
};
ipad.stories = {
  s1: { id: "s1", seed: "Stale phone copy", updatedAt: "2026-12-19T10:00:00.000Z" },
  s2: { id: "s2", seed: "Family moment", updatedAt: "2026-12-21T08:00:00.000Z" },
};
ipad.takes = {
  t1: { id: "t1", kind: "daily", transcript: "iPad redo", updatedAt: "2026-12-21T11:00:00.000Z" },
};
ipad.tombstones = { "story:s1": { deletedAt: "2026-12-21T12:00:00.000Z" } };
ipad.coachNote = "unknown-from-ipad";

var merged = StateSync.mergeState(phone, ipad);
assert.deepStrictEqual(merged.habits.ids, ["restarts", "fillers-hedges"]);
assert.strictEqual(merged.ratings["demo-standup"].note, "ipad");
assert.ok(merged.ratings["demo-retro"]);
assert.strictEqual(merged.stories.s1, undefined, "deleted story must not resurrect");
assert.strictEqual(merged.stories.s2.seed, "Family moment");
assert.strictEqual(merged.takes.t1.transcript, "iPad redo");
assert.deepStrictEqual(merged.extraFromPhone, { keep: true });
assert.strictEqual(merged.coachNote, "unknown-from-ipad");

var store = {
  data: {
    "speaking-self-rating:old-session": JSON.stringify({ scores: { clarity: 4 }, note: "local", updated: "2026-12-01T00:00:00.000Z" }),
  },
  length: 1,
  key: function (i) { return i === 0 ? "speaking-self-rating:old-session" : null; },
  getItem: function (k) { return this.data[k] || null; },
  setItem: function (k, v) { this.data[k] = String(v); this.length = Object.keys(this.data).length; },
};
var migrated = StateSync.migrateRatings(store, StateSync.emptyState());
assert.strictEqual(migrated.ratings["old-session"].scores.clarity, 4);
assert.strictEqual(migrated.ratings["old-session"].updatedAt, "2026-12-01T00:00:00.000Z");

var undatedStore = {
  data: { "speaking-self-rating:undated": JSON.stringify({ scores: { pace: 2 }, note: "" }) },
  length: 1,
  key: function (i) { return i === 0 ? "speaking-self-rating:undated" : null; },
  getItem: function (k) { return this.data[k] || null; },
};
var undated = StateSync.migrateRatings(undatedStore, StateSync.emptyState());
assert.strictEqual(undated.ratings.undated.updatedAt, "", "legacy rating without timestamp must not get now");

var dirtyTake = {
  id: "t-html",
  kind: "daily",
  transcript: "Keep one copy.",
  analysis: {
    annotatedHtml: "<mark>Keep</mark>",
    metrics: { transcript: "Keep one copy.", wpm: 120 },
  },
};
var cleaned = StateSync.sanitizeTake(dirtyTake);
assert.strictEqual(cleaned.analysis.annotatedHtml, undefined);
assert.strictEqual(cleaned.analysis.metrics.transcript, undefined);
assert.strictEqual(cleaned.transcript, "Keep one copy.");

var many = {};
many.base = { id: "base", kind: "baseline", createdAt: "2026-01-01T00:00:00.000Z" };
for (var n = 0; n < 45; n++) {
  many["t" + n] = { id: "t" + n, kind: "daily", createdAt: "2026-12-" + String((n % 27) + 1).padStart(2, "0") + "T00:00:00.000Z" };
}
var capped = StateSync.capTakes(many);
assert.ok(capped.base, "baseline takes stay");
assert.ok(Object.keys(capped).length <= StateSync.TAKE_CAP);

var mem = {
  data: {},
  getItem: function (k) { return this.data[k] || null; },
  setItem: function (k, v) { this.data[k] = String(v); },
  removeItem: function (k) { delete this.data[k]; },
};
StateSync.setMockMode(true);
assert.strictEqual(StateSync.stateKey(), "speaking-user-state-mock-v1");
StateSync.saveLocal(mem, phone);
assert.ok(mem.data["speaking-user-state-mock-v1"]);
assert.strictEqual(mem.data["speaking-user-state-v1"], undefined);
StateSync.setMockMode(false);
assert.strictEqual(StateSync.stateKey(), "speaking-user-state-v1");

var localOnly = StateSync.emptyState();
localOnly.ratings.migrated = { scores: { pace: 3 }, note: "", updatedAt: "" };
assert.strictEqual(StateSync.localAhead(localOnly, StateSync.emptyState()), true);

var inFlightLocal = StateSync.mergeState(phone, { takes: { t2: { id: "t2", transcript: "typed during push", updatedAt: "2026-12-22T00:00:00.000Z" } } });
var afterPush = StateSync.mergeState(inFlightLocal, merged);
assert.strictEqual(afterPush.takes.t2.transcript, "typed during push");

var deleted = StateSync.deleteItem(merged, "take", "t1", "2026-12-22T00:00:00.000Z");
var again = StateSync.mergeState(deleted, ipad);
assert.strictEqual(again.takes.t1, undefined, "tombstone beats older remote take");

console.log("state-sync.test.js ok");
