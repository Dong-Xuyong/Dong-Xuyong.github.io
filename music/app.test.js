var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Music = require("./app.js");

var entries = JSON.parse(fs.readFileSync(path.join(__dirname, "data/music.json"), "utf8"));
var seeds = entries.slice(0, 5);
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
var importedAllowed = Object.assign({ playlists: true }, allowed);
var uses = { driving: true, gym: true, focus: true, rest: true };
var importedUses = { workout: true, karaoke: true, party: true };
var energies = { low: true, medium: true, high: true };

assert.ok(entries.length >= 5);
assert.strictEqual(seeds.length, 5);
seeds.forEach(function (entry) {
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

var seenIds = {};
entries.forEach(function (entry) {
  assert.ok(!seenIds[entry.id], "duplicate id " + entry.id);
  seenIds[entry.id] = true;
});

// Imported YouTube Music tracks: bpm unverified (null), energy unknown (null),
// tags only from playlist names, so genre/mood/use may be empty.
entries.slice(5).forEach(function (entry) {
  Object.keys(entry).forEach(function (key) {
    assert.ok(importedAllowed[key], key);
  });
  assert.ok(entry.id && entry.title && entry.artist && entry.youtube);
  assert.strictEqual(entry.type, "track");
  assert.strictEqual(typeof entry.youtubeId, "string");
  assert.strictEqual(entry.youtube, "https://www.youtube.com/watch?v=" + entry.youtubeId);
  assert.strictEqual(entry.bpm, null);
  assert.strictEqual(entry.energy, null);
  assert.ok(Array.isArray(entry.genre));
  assert.ok(Array.isArray(entry.mood));
  assert.ok(Array.isArray(entry.use));
  entry.use.forEach(function (use) { assert.ok(importedUses[use], use); });
  assert.ok(Array.isArray(entry.playlists) && entry.playlists.length);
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

var groups = Music.chipGroups(seeds).map(function (group) { return group.id; });
assert.deepStrictEqual(groups, ["use", "genre", "mood", "playlist", "artist", "tempo", "energy"]);
var tempos = Music.chipGroups(seeds).filter(function (group) { return group.id === "tempo"; })[0];
assert.deepStrictEqual(tempos.chips.map(function (chip) { return chip.value; }), [
  "100\u2013120 BPM",
  ">120 BPM",
]);
var useChips = Music.chipGroups(seeds).filter(function (group) { return group.id === "use"; })[0];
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
assert.deepStrictEqual(ids(Music.applyFilters(seeds, gym, "")), [
  "midnight-city",
  "strobe",
  "opus",
]);

var gymOrFocus = Music.toggleFilter(gym, "use", "focus");
assert.ok(ids(Music.applyFilters(seeds, gymOrFocus, "")).indexOf("intro") !== -1);
assert.ok(ids(Music.applyFilters(seeds, gymOrFocus, "")).indexOf("strobe") !== -1);

var gymAndIndie = Music.toggleFilter(gym, "genre", "indie pop");
assert.deepStrictEqual(ids(Music.applyFilters(seeds, gymAndIndie, "")), []);

var fast = Music.toggleFilter(Music.blankFilters(), "tempo", ">120 BPM");
assert.deepStrictEqual(ids(Music.applyFilters(seeds, fast, "")), ["strobe", "opus"]);

var slow = Music.toggleFilter(Music.blankFilters(), "tempo", "<100 BPM");
assert.deepStrictEqual(ids(Music.applyFilters(seeds, slow, "")), []);

var mid = Music.toggleFilter(Music.blankFilters(), "tempo", "100\u2013120 BPM");
assert.deepStrictEqual(ids(Music.applyFilters(seeds, mid, "")), ["midnight-city", "intro"]);

var artist = Music.toggleFilter(Music.blankFilters(), "artist", "The xx");
var artistEnergy = Music.toggleFilter(artist, "energy", "medium");
assert.deepStrictEqual(ids(Music.applyFilters(seeds, artistEnergy, "")), ["intro"]);

assert.deepStrictEqual(ids(Music.applyFilters(seeds, Music.blankFilters(), "prydz")), ["opus"]);
assert.deepStrictEqual(ids(Music.applyFilters(seeds, gym, "tych")), []);

var ordered = Music.orderByBpm(seeds, true);
assert.deepStrictEqual(ids(ordered), ["intro", "midnight-city", "opus", "strobe", "awake"]);
assert.deepStrictEqual(ids(Music.orderByBpm(seeds, false)), ids(seeds));

var visible = Music.orderByBpm(Music.applyFilters(seeds, gym, ""), true);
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

// Playlist group and Artist cap on the full catalog.
var allGroups = Music.chipGroups(entries);
var playlistGroup = allGroups.filter(function (group) { return group.id === "playlist"; })[0];
assert.ok(playlistGroup.chips.length > 0);
assert.ok(playlistGroup.chips.some(function (chip) { return chip.value === "Liked"; }));
var liked = Music.toggleFilter(Music.blankFilters(), "playlist", "Liked");
var likedList = Music.applyFilters(entries, liked, "");
assert.ok(likedList.length > 0);
likedList.forEach(function (entry) { assert.ok(entry.playlists.indexOf("Liked") !== -1); });
var artistGroup = allGroups.filter(function (group) { return group.id === "artist"; })[0];
assert.ok(artistGroup.chips.length <= 30);
var cpop = Music.toggleFilter(Music.blankFilters(), "genre", "C-pop");
assert.ok(Music.applyFilters(entries, cpop, "").length > 0);

// Player regression: the YouTube iframe must never be moved between parents
// (moving it reloads it and drops the loaded video), and the page must load
// the bumped assets.
var appSrc = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
var htmlSrc = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
assert.ok(appSrc.indexOf("mount.appendChild(wrap)") === -1, "player must not be moved into the detail view");
assert.ok(appSrc.indexOf("dock.appendChild(wrap)") === -1, "player must not be moved back into the mini dock");
assert.ok(appSrc.indexOf("document.body.appendChild(wrap)") !== -1, "player is parked on body");
assert.ok(htmlSrc.indexOf("app.js?v=4") !== -1, "app.js cache version bumped to v=4");
assert.ok(htmlSrc.indexOf("styles.css?v=3") !== -1, "styles.css cache version bumped to v=3");

// Background-play escape hatches: "Play on YouTube" opens the filtered queue
// as an anonymous YouTube playlist, starting at the current song.
assert.ok(htmlSrc.indexOf('id="play-yt"') !== -1, "Play on YouTube button exists");
assert.ok(htmlSrc.indexOf("bg-hint") === -1, "no background-setting hint");
assert.ok(appSrc.indexOf("Open in YouTube Music") === -1 && htmlSrc.indexOf("music.youtube.com") === -1, "no YouTube Music link");
var q = Music.queueVideoIds(entries, entries[20].id);
assert.strictEqual(q.length, 50);
assert.strictEqual(q[0], entries[20].youtubeId);
assert.strictEqual(q[1], entries[21].youtubeId);
assert.ok(q.indexOf(entries[4].playlistId) === -1);
assert.deepStrictEqual(Music.queueVideoIds(entries, entries[entries.length - 1].id), [entries[entries.length - 1].youtubeId]);
assert.strictEqual(Music.queueVideoIds(entries, "awake").length, 50);
assert.strictEqual(Music.queueVideoIds(entries, "awake")[0], entries[0].youtubeId);
var rock = Music.applyFilters(entries, Music.toggleFilter(Music.blankFilters(), "genre", "Rock"), "");
var rockIds = Music.queueVideoIds(rock, rock[3].id);
assert.strictEqual(rockIds[0], rock[3].youtubeId);
rockIds.forEach(function (vid) {
  assert.ok(rock.some(function (e) { return e.youtubeId === vid; }));
});
var url = Music.watchVideosUrl(entries, entries[20].id);
assert.ok(url.indexOf("https://www.youtube.com/watch_videos?video_ids=" + entries[20].youtubeId + ",") === 0, url);
assert.strictEqual(url.split(",").length, 50);
assert.strictEqual(Music.watchVideosUrl(entries, entries[entries.length - 1].id), "https://www.youtube.com/watch?v=" + entries[entries.length - 1].youtubeId);
assert.strictEqual(Music.watchVideosUrl([], null), "");

// Media Session metadata and previous/next handlers are wired.
assert.ok(appSrc.indexOf("navigator.mediaSession") !== -1);
assert.ok(appSrc.indexOf('setActionHandler("nexttrack"') !== -1);
assert.ok(appSrc.indexOf('setActionHandler("previoustrack"') !== -1);
assert.ok(appSrc.indexOf("https://i.ytimg.com/vi/") !== -1);
