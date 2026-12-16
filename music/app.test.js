var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Music = require("./app.js");

var entries = JSON.parse(fs.readFileSync(path.join(__dirname, "data/music.json"), "utf8"));
var allowed = {
  id: true,
  type: true,
  title: true,
  artist: true,
  youtube: true,
  youtubeId: true,
  playlistId: true,
  bpm: true,
  genre: true,
  mood: true,
  use: true,
  energy: true,
};
var uses = { driving: true, gym: true, focus: true, rest: true };
var energies = { low: true, medium: true, high: true };

assert.strictEqual(entries.length, 5);
entries.forEach(function (entry) {
  Object.keys(entry).forEach(function (key) {
    assert.ok(allowed[key], key);
  });
  assert.ok(entry.id && entry.title && entry.artist && entry.youtube);
  assert.ok(entry.type === "track" || entry.type === "album");
  assert.ok(Array.isArray(entry.genre) && entry.genre.length);
  assert.ok(Array.isArray(entry.mood) && entry.mood.length);
  assert.ok(Array.isArray(entry.use) && entry.use.length);
  entry.use.forEach(function (use) { assert.ok(uses[use], use); });
  assert.ok(energies[entry.energy], entry.energy);
  if (entry.type === "track") {
    assert.strictEqual(typeof entry.youtubeId, "string");
    assert.strictEqual(typeof entry.bpm, "number");
  } else {
    assert.strictEqual(typeof entry.playlistId, "string");
    assert.strictEqual(entry.bpm, null);
  }
});

assert.strictEqual(entries[0].bpm, 105);
assert.strictEqual(entries[1].bpm, 128);
assert.strictEqual(entries[2].bpm, 100);
assert.strictEqual(entries[3].bpm, 125);
assert.strictEqual(entries[4].bpm, null);

assert.strictEqual(Music.tempoBucket(99), "<100 BPM");
assert.strictEqual(Music.tempoBucket(100), "100\u2013120 BPM");
assert.strictEqual(Music.tempoBucket(120), "100\u2013120 BPM");
assert.strictEqual(Music.tempoBucket(121), ">120 BPM");
assert.strictEqual(Music.tempoBucket(null), "");

var groups = Music.chipGroups(entries).map(function (group) { return group.id; });
assert.deepStrictEqual(groups, ["use", "genre", "mood", "artist", "tempo", "energy"]);
var tempos = Music.chipGroups(entries).filter(function (group) { return group.id === "tempo"; })[0];
assert.deepStrictEqual(tempos.chips.map(function (chip) { return chip.value; }), [
  "100\u2013120 BPM",
  ">120 BPM",
]);
var useChips = Music.chipGroups(entries).filter(function (group) { return group.id === "use"; })[0];
assert.deepStrictEqual(useChips.chips.map(function (chip) { return chip.value; }), [
  "driving",
  "gym",
  "focus",
  "rest",
]);

function ids(list) {
  return list.map(function (entry) { return entry.id; });
}

var gym = Music.toggleFilter(Music.blankFilters(), "use", "gym");
assert.deepStrictEqual(ids(Music.applyFilters(entries, gym, "")), [
  "midnight-city",
  "strobe",
  "opus",
]);

var gymOrFocus = Music.toggleFilter(gym, "use", "focus");
assert.ok(ids(Music.applyFilters(entries, gymOrFocus, "")).indexOf("intro") !== -1);
assert.ok(ids(Music.applyFilters(entries, gymOrFocus, "")).indexOf("strobe") !== -1);

var gymAndIndie = Music.toggleFilter(gym, "genre", "indie pop");
assert.deepStrictEqual(ids(Music.applyFilters(entries, gymAndIndie, "")), []);

var fast = Music.toggleFilter(Music.blankFilters(), "tempo", ">120 BPM");
assert.deepStrictEqual(ids(Music.applyFilters(entries, fast, "")), ["strobe", "opus"]);

var slow = Music.toggleFilter(Music.blankFilters(), "tempo", "<100 BPM");
assert.deepStrictEqual(ids(Music.applyFilters(entries, slow, "")), []);

var mid = Music.toggleFilter(Music.blankFilters(), "tempo", "100\u2013120 BPM");
assert.deepStrictEqual(ids(Music.applyFilters(entries, mid, "")), ["midnight-city", "intro"]);

var artist = Music.toggleFilter(Music.blankFilters(), "artist", "The xx");
var artistEnergy = Music.toggleFilter(artist, "energy", "medium");
assert.deepStrictEqual(ids(Music.applyFilters(entries, artistEnergy, "")), ["intro"]);

assert.deepStrictEqual(ids(Music.applyFilters(entries, Music.blankFilters(), "prydz")), ["opus"]);
assert.deepStrictEqual(ids(Music.applyFilters(entries, gym, "tych")), []);

var ordered = Music.orderByBpm(entries, true);
assert.deepStrictEqual(ids(ordered), ["intro", "midnight-city", "opus", "strobe", "awake"]);
assert.deepStrictEqual(ids(Music.orderByBpm(entries, false)), ids(entries));

var visible = Music.orderByBpm(Music.applyFilters(entries, gym, ""), true);
assert.strictEqual(Music.nextId(visible, "midnight-city"), "opus");
assert.strictEqual(Music.nextId(visible, "strobe"), null);
assert.strictEqual(Music.prevId(visible, "midnight-city"), null);
assert.strictEqual(Music.nextId(visible, "missing"), "midnight-city");
assert.strictEqual(Music.nextId([], "midnight-city"), null);

assert.strictEqual(Music.playlistEnded(0, 8), false);
assert.strictEqual(Music.playlistEnded(7, 8), true);
assert.strictEqual(Music.playlistEnded(8, 8), true);
assert.strictEqual(Music.playlistEnded(-1, 8), false);
assert.strictEqual(Music.playlistEnded(0, 0), false);

assert.strictEqual(Music.anySelected(Music.blankFilters()), false);
assert.strictEqual(Music.anySelected(gym), true);
assert.deepStrictEqual(Music.toggleFilter(gym, "use", "gym"), Music.blankFilters());

var cleared = Music.blankFilters();
assert.strictEqual(Music.tagLabels(entries[2]).indexOf("100 BPM") !== -1, true);
assert.ok(Music.tagLabels(entries[4]).indexOf("BPM") === -1 || Music.tagLabels(entries[4]).join(" ").indexOf(" BPM") === -1);
cleared.use.push("driving");
assert.notStrictEqual(cleared, Music.blankFilters());
