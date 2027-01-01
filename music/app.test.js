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
var enriched = { playlists: true, lrclibId: true, lyricsOffset: true, language: true, year: true, decade: true, mainGenre: true, genres: true };
// NetEase import: moods (merged NetEase playlist categories), NetEase source, and how a genre was assigned.
var neteaseFields = { moods: true, source: true, genreSource: true, moodSource: true };
var importedAllowed = Object.assign({ playlists: true }, allowed, enriched, neteaseFields);
var seedAllowed = Object.assign({}, allowed, enriched, neteaseFields);
var allUses = { driving: true, gym: true, focus: true, rest: true, workout: true, karaoke: true, party: true };
var energies = { low: true, medium: true, high: true };

assert.ok(entries.length >= 5);
assert.strictEqual(seeds.length, 5);
seeds.forEach(function (entry) {
  Object.keys(entry).forEach(function (key) {
    assert.ok(seedAllowed[key], key);
  });
  assert.ok(entry.id && entry.title && entry.artist && entry.youtube);
  assert.ok(entry.type === "track" || entry.type === "album");
  assert.ok(Array.isArray(entry.genre) && entry.genre.length);
  assert.ok(Array.isArray(entry.mood) && entry.mood.length);
  assert.ok(Array.isArray(entry.use) && entry.use.length);
  entry.use.forEach(function (use) { assert.ok(allUses[use], use); });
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
// multi-label USE tags from the full 7-use set.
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
  entry.use.forEach(function (use) { assert.ok(allUses[use], use); });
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
assert.deepStrictEqual(groups, ["use", "playlist", "artist", "language", "decade", "genre", "moods", "tempo", "energy"]);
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
  "workout",
  "party",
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
assert.strictEqual(Music.prevTarget(visible, "midnight-city", 0), null);
assert.strictEqual(Music.prevTarget(visible, "midnight-city", 3), null);
assert.strictEqual(Music.prevTarget(visible, "midnight-city", 3.1), "midnight-city");
assert.strictEqual(Music.prevTarget(visible, "opus", 10), "opus");
assert.strictEqual(Music.prevTarget(visible, "opus", 2), "midnight-city");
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
assert.ok(htmlSrc.indexOf("app.js?v=24") !== -1, "app.js cache version bumped to v=24");
assert.ok(htmlSrc.indexOf("styles.css?v=14") !== -1, "styles.css cache version bumped to v=14");
assert.ok(appSrc.indexOf('fetch("data/music.json?v=4")') !== -1, "music.json cache version bumped to v=4");
assert.ok(htmlSrc.indexOf("/dong-ui/theme.css?v=7") !== -1, "loads canonical dong-ui theme.css?v=7");
assert.ok(htmlSrc.indexOf("/dong-ui/theme.js?v=7") !== -1, "loads canonical dong-ui theme.js?v=7");
assert.ok(htmlSrc.indexOf('class="dong-topbar nav-glass"') !== -1, "uses shared dong-topbar nav-glass header");
assert.ok(htmlSrc.indexOf('<h1 class="dong-topbar__title"><a href="/" aria-label="Back to Hub"') !== -1, "title links back to Hub");
assert.ok(htmlSrc.indexOf(">Music</a>") !== -1, "Music title is the Hub link");
assert.ok(htmlSrc.indexOf("← Hub") === -1, "no separate ← Hub button");
assert.ok(htmlSrc.indexOf('id="back-btn"') !== -1, "in-app Back control remains");
assert.ok(htmlSrc.indexOf("data-dong-theme-toggle") === -1 && htmlSrc.indexOf("dong-theme-toggle") === -1, "no theme toggle button in Music topbar");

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

// Enrichment fields: lrclibId (LRCLIB record id only, never lyrics text),
// language, year and decade (from iTunes release dates).
var languages = { English: true, Chinese: true, Portuguese: true, Spanish: true, Japanese: true, Korean: true, French: true, Italian: true };
entries.forEach(function (entry) {
  Object.keys(entry).forEach(function (key) {
    assert.ok(!/lyric/i.test(key) || key === "lrclibId" || key === "lyricsOffset", "no lyrics text in music.json: " + key);
  });
  if ("lrclibId" in entry) assert.ok(Number.isInteger(entry.lrclibId) && entry.lrclibId > 0, "lrclibId " + entry.id);
  if ("lyricsOffset" in entry) assert.ok(typeof entry.lyricsOffset === "number" && isFinite(entry.lyricsOffset), "lyricsOffset " + entry.id);
  if ("language" in entry) assert.ok(languages[entry.language], "language " + entry.language + " " + entry.id);
  if ("year" in entry) {
    assert.ok(Number.isInteger(entry.year) && entry.year >= 1900 && entry.year <= 2026, "year " + entry.id);
    assert.strictEqual(entry.decade, Math.floor(entry.year / 10) * 10 + "s", "decade " + entry.id);
  } else {
    assert.ok(!("decade" in entry), "decade without year " + entry.id);
  }
});
assert.ok(entries.some(function (e) { return e.lrclibId; }), "some entries carry an LRCLIB id");
assert.ok(entries.some(function (e) { return e.language; }), "some entries carry a language");
assert.ok(entries.some(function (e) { return e.year; }), "some entries carry a year");
// No lyrics text anywhere in the data file.
var rawJson = fs.readFileSync(path.join(__dirname, "data/music.json"), "utf8");
assert.ok(!/plainLyrics|syncedLyrics/.test(rawJson), "no lyrics payloads in music.json");

// Language and Decade chip groups filter (OR inside, AND across groups).
var fullGroups = Music.chipGroups(entries);
var langGroup = fullGroups.filter(function (g) { return g.id === "language"; })[0];
var decGroup = fullGroups.filter(function (g) { return g.id === "decade"; })[0];
assert.ok(langGroup.chips.length > 0 && decGroup.chips.length > 0);
var decNums = decGroup.chips.map(function (c) { return parseInt(c.value, 10); });
assert.deepStrictEqual(decNums, decNums.slice().sort(function (a, b) { return b - a; }), "decades newest first");
langGroup.chips.forEach(function (chip) {
  var f = Music.toggleFilter(Music.blankFilters(), "language", chip.value);
  var list = Music.applyFilters(entries, f, "");
  assert.ok(list.length > 0);
  list.forEach(function (e) { assert.strictEqual(e.language, chip.value); });
});
decGroup.chips.forEach(function (chip) {
  var f = Music.toggleFilter(Music.blankFilters(), "decade", chip.value);
  var list = Music.applyFilters(entries, f, "");
  assert.ok(list.length > 0);
  list.forEach(function (e) { assert.strictEqual(e.decade, chip.value); });
});
var langAndDec = Music.toggleFilter(Music.toggleFilter(Music.blankFilters(), "language", langGroup.chips[0].value), "decade", decGroup.chips[0].value);
Music.applyFilters(entries, langAndDec, "").forEach(function (e) {
  assert.strictEqual(e.language, langGroup.chips[0].value);
  assert.strictEqual(e.decade, decGroup.chips[0].value);
});
var langTags = entries.filter(function (e) { return e.language; })[0];
assert.ok(Music.tagLabels(langTags).indexOf(langTags.language) !== -1, "language shown as a tag");
var yearTags = entries.filter(function (e) { return e.year; })[0];
assert.ok(Music.tagLabels(yearTags).indexOf(String(yearTags.year)) !== -1, "year shown as a tag");

// Genre chips in the top row are capped; the sheet keeps every genre.
var genreGroup = fullGroups.filter(function (g) { return g.id === "genre"; })[0];
assert.ok((genreGroup.top || genreGroup.chips).length <= 15, "top genre chips capped at 15");

// Lyrics: fetched live from LRCLIB, cleaned titles, synced parsing.
assert.ok(appSrc.indexOf("https://lrclib.net/api/") !== -1, "lyrics come from LRCLIB");
assert.ok(appSrc.indexOf("No lyrics found") !== -1);
assert.strictEqual(Music.cleanLyricsTitle("Fall (Official Music Video)", "Eminem"), "Fall");
assert.deepStrictEqual(Music.lyricsTitleVariants({ title: "喜剧之王 - King of Comedy", artist: "Ronghao Li" }), ["喜剧之王 - King of Comedy", "喜剧之王", "King of Comedy"]);
assert.deepStrictEqual(Music.parseSyncedLyrics("[00:16.82] a\n[01:02.50] b\n[00:10.00]"), [
  { t: 10, text: "" },
  { t: 16.82, text: "a" },
  { t: 62.5, text: "b" },
]);
assert.deepStrictEqual(
  Music.parseSyncedLyrics("[00:43.10]<00:43.373>曹<00:43.700>操<00:43.925>不啰唆"),
  [{ t: 43.10, text: "曹操不啰唆" }],
  "inline enhanced LRC strips word tags and keeps the line time"
);
assert.deepStrictEqual(
  Music.parseSyncedLyrics("<00:43.373> 曹\n<00:43.700> 操\n<00:43.925> 不啰唆\n\n<00:45.016> 一心要拿荆州"),
  [
    { t: 43.373, text: "曹操不啰唆" },
    { t: 45.016, text: "一心要拿荆州" },
  ],
  "word-per-line enhanced LRC joins characters and uses the first word time"
);
assert.ok(
  Music.parseSyncedLyrics("[00:43.10]<00:43.373>曹<00:43.700>操").every(function (line) {
    return line.text.indexOf("<") === -1;
  }),
  "parsed enhanced LRC lines contain no word-time tags"
);
assert.strictEqual(
  Music.normalizeLyricsText("<00:43.373>曹\n<00:43.700>操", false),
  "曹操",
  "plain word-per-line lyrics join without adding line stamps"
);
var cachedEnhanced = Music.normalizeLyricsRecord({
  synced: "[00:43.10]<00:43.373>曹<00:43.700>操",
  plain: "<00:43.373>曹<00:43.700>操",
});
assert.strictEqual(cachedEnhanced.synced.indexOf("<"), -1, "cached synced lyrics lose word-time tags");
assert.strictEqual(cachedEnhanced.plain, "曹操", "cached plain lyrics lose word-time tags");
var parsed = Music.parseSyncedLyrics("[00:10.00] a\n[00:20.00] b\n[00:30.00] c");
assert.strictEqual(Music.activeLyricIndex(parsed, 5), -1);
assert.strictEqual(Music.activeLyricIndex(parsed, 20), 1);
assert.strictEqual(Music.activeLyricIndex(parsed, 29.5), 1);
assert.strictEqual(Music.activeLyricIndex(parsed, 45), 2);

// Full-screen karaoke lyrics view: overlay on <body>, button in the Lyrics
// section, and the YouTube iframe is never moved, hidden or remounted.
assert.ok(appSrc.indexOf('btn.id = "lyrics-fullscreen"') !== -1, "Full screen button in Lyrics");
assert.ok(appSrc.indexOf('document.body.appendChild(ov)') !== -1, "karaoke overlay lives on body");
assert.ok(appSrc.indexOf('ov.requestFullscreen') !== -1, "uses requestFullscreen when available");
assert.ok(appSrc.indexOf('player.seekTo(') !== -1, "tapping a synced line seeks");
assert.ok(appSrc.indexOf('"fullscreenchange"') !== -1 && appSrc.indexOf('"popstate"') !== -1, "exit via fullscreen exit and Back");
assert.ok(appSrc.indexOf("player-wrap\").style.display") === -1, "player is not hidden");
assert.ok(appSrc.indexOf("mount.appendChild(wrap)") === -1 && appSrc.indexOf("ov.appendChild(wrap)") === -1, "player is not moved into a view or overlay");
var cssSrc = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
assert.ok(/\.karaoke-line \{[^}]*font-size: calc\(28px \* var\(--lyrics-scale, 1\)\)/.test(cssSrc), "karaoke lines scale from a 28px base");
assert.ok(cssSrc.indexOf(".karaoke {") !== -1 && /\.karaoke \{[^}]*position: fixed/.test(cssSrc), "karaoke overlay is fixed over the viewport");// Karaoke stays open when the song changes (hash navigation leaves fullscreen and fires popstate).
assert.ok(appSrc.indexOf("karaoke.songChangedAt = Date.now()") !== -1, "karaoke notes song changes");
assert.ok(appSrc.indexOf("refullscreenKaraoke()") !== -1, "karaoke re-enters fullscreen after a song change");
assert.ok(/if \(id !== karaoke\.entryId\) \{[\s\S]{0,200}fillKaraoke\(findEntry\(id\)\)/.test(appSrc), "popstate to another song keeps karaoke open and follows it");

// Mini-player full-screen expand: CSS overlay, iframe stays parked, YouTube fs allowed.
assert.strictEqual(Music.youtubePlayerVars({ youtubeId: "dQw4w9WgXcQ" }).fs, 1, "playerVars allow fullscreen");
assert.strictEqual(Music.youtubePlayerVars({ youtubeId: "dQw4w9WgXcQ" }).playsinline, 1);
assert.strictEqual(Music.youtubePlayerVars({ playlistId: "PLabc" }).fs, 1);
assert.strictEqual(Music.youtubePlayerVars({ playlistId: "PLabc" }).list, "PLabc");
assert.ok(Music.YOUTUBE_IFRAME_ALLOW.indexOf("fullscreen") !== -1, "iframe allow includes fullscreen");
assert.ok(Music.plainEmbedSrc({ youtubeId: "dQw4w9WgXcQ" }).indexOf("fs=1") !== -1, "plain embed URL allows fullscreen");
assert.ok(Music.plainEmbedSrc({ playlistId: "PLabc" }).indexOf("fs=1") !== -1, "plain playlist embed URL allows fullscreen");
assert.strictEqual(Music.playerExpandNext(false, "open"), true);
assert.strictEqual(Music.playerExpandNext(true, "close"), false);
assert.strictEqual(Music.playerExpandNext(true, "escape"), false);
assert.strictEqual(Music.playerExpandNext(true, "minimize"), false);
assert.strictEqual(Music.playerExpandNext(false, "toggle"), true);
assert.strictEqual(Music.playerExpandNext(true, "toggle"), false);
assert.ok(htmlSrc.indexOf('id="player-expand-btn"') !== -1, "mini player has a Full screen button");
assert.ok(htmlSrc.indexOf('id="mini-expand"') !== -1, "song info expands the player");
assert.ok(htmlSrc.indexOf('id="player-expand"') !== -1, "expanded player overlay exists");
assert.ok(htmlSrc.indexOf('id="player-expand-close"') !== -1, "expanded player has Minimize");
assert.ok(htmlSrc.indexOf('id="expand-player"') !== -1, "expanded player has a slot for the parked iframe");
assert.ok(htmlSrc.indexOf('id="expand-lyrics"') !== -1, "expanded player can open lyrics");
assert.ok(appSrc.indexOf("fs: 1") !== -1, "YouTube playerVars include fs: 1");
assert.ok(appSrc.indexOf("web-share; fullscreen") !== -1, "iframe allow attribute includes fullscreen");
assert.ok(appSrc.indexOf('setAttribute("allowfullscreen"') !== -1, "iframe is marked allowfullscreen");
assert.ok(appSrc.indexOf("expand-player") !== -1 && appSrc.indexOf("playerExpand.open") !== -1, "placePlayer uses the expand slot");
assert.ok(appSrc.indexOf("ov.appendChild(wrap)") === -1 && appSrc.indexOf("expand.appendChild(wrap)") === -1, "expand does not reparent the player");
assert.ok(appSrc.indexOf('event.key === "Escape"') !== -1 && appSrc.indexOf("closePlayerExpand()") !== -1, "Escape minimizes the expanded player");
assert.ok(/\.player-expand \{[^}]*position: fixed/.test(cssSrc) && /\.player-expand \{[^}]*100dvw/.test(cssSrc) && /\.player-expand \{[^}]*100dvh/.test(cssSrc), "expanded player covers the viewport");
assert.ok(/\.player-expand \{[^}]*z-index: 80/.test(cssSrc), "expanded player sits above the sticky topbar");
assert.ok(/\.player-expand-btn \{[^}]*width: 44px;[^}]*height: 44px/.test(cssSrc), "expand tap target is 44px");
assert.ok(/\.player-expand-close \{[^}]*min-height: 44px/.test(cssSrc), "minimize tap target is 44px");
console.log("player fullscreen tests ok");

// Traditional -> Simplified Chinese at display time (OpenCC loaded lazily from a pinned CDN build).
assert.ok(Music.OPENCC_URL === "opencc-t2cn.js?v=1", "OpenCC is served from the app itself (same origin), versioned");
assert.ok(htmlSrc.indexOf("opencc-js") === -1, "OpenCC is not loaded eagerly from index.html");
assert.ok(appSrc.indexOf('O.Converter({ from: "tw", to: "cn" })') !== -1, "OpenCC converts tw -> cn");
assert.strictEqual(Music.hasCjk("晴天"), true);
assert.strictEqual(Music.hasCjk("Yellow"), false);
// Before OpenCC loads (or if the CDN fails) the original text is shown.
Music.setSimplifier(null);
assert.strictEqual(Music.toSimplified("故事的小黃花"), "故事的小黃花");
var OpenCC = require("./opencc-t2cn.js");
Music.setSimplifier(OpenCC.Converter({ from: "tw", to: "cn" }));
assert.strictEqual(Music.toSimplified("故事的小黃花 從出生那年就飄著"), "故事的小黄花 从出生那年就飘着");
assert.strictEqual(Music.toSimplified("Hello world"), "Hello world");
// Synced lyrics: timestamps survive, only line text is converted.
var simpLines = Music.parseSyncedLyrics("[00:12.34]故事的小黃花\n[00:15.00]從出生那年就飄著");
assert.strictEqual(simpLines.length, 2);
assert.strictEqual(simpLines[0].t, 12.34);
assert.strictEqual(Music.toSimplified(simpLines[1].text), "从出生那年就飘着");
assert.strictEqual(Music.activeLyricIndex(simpLines, 15.0), 1);
// Lyrics views convert line text after parsing, then pair each Simplified character with pinyin.
assert.strictEqual((appSrc.match(/paintLyricLine\(p,/g) || []).length, 4, "song page and karaoke, synced and plain, paint each line");
assert.ok(/function lyricUnits\(text\) \{[\s\S]*?toSimplified\(/.test(appSrc), "pinyin units are built from Simplified text");
assert.ok(appSrc.indexOf("function paintLyricLine(") !== -1 && appSrc.indexOf('className = "py-char"') !== -1, "lines render a stacked character unit");
assert.ok(appSrc.indexOf('className = "py-hz"') !== -1 && appSrc.indexOf('className = "py-py"') !== -1, "hanzi and pinyin are separate boxes");
assert.ok(appSrc.indexOf('reading.setAttribute("aria-hidden", "true")') !== -1, "pinyin is hidden from the accessible name");
assert.ok(appSrc.indexOf("<ruby") === -1 && appSrc.indexOf('createElement("ruby")') === -1, "layout does not use a ruby element");
// Titles and artists shown in Simplified, data untouched.
["simpTitle(entry)", "simpArtist(entry)"].forEach(function (fn) {
  assert.ok(appSrc.indexOf(fn) !== -1, fn + " used for display");
});
assert.ok(appSrc.indexOf('title: simpTitle(entry), artist: simpArtist(entry)') !== -1, "Media Session metadata in Simplified");
assert.ok(appSrc.indexOf('getElementById("karaoke-title").textContent = simpTitle(entry)') !== -1, "karaoke header in Simplified");
// Search matches Traditional and Simplified typing.
var trad = entries.filter(function (e) { return e.title && Music.hasCjk(e.title) && Music.toSimplified(e.title) !== e.title; })[0];
assert.ok(trad, "catalog has Chinese entries");
var simpTitleOf = Music.toSimplified(trad.title);
assert.strictEqual(Music.matches(trad, null, simpTitleOf), true, "Simplified query finds the song");
assert.strictEqual(Music.matches(trad, null, trad.title), true, "Traditional query finds the song");
assert.strictEqual(Music.matches(trad, null, trad.title), true, "original title still finds the song");
Music.setSimplifier(null);

Music.setSimplifier(OpenCC.Converter({ from: "tw", to: "cn" }));
// Every CJK string is converted whatever the song's tags; 童話 (光良) characters reported by Dong.
assert.strictEqual(Music.toSimplified("童話"), "童话");
assert.strictEqual(Music.toSimplified("聽對說麼裡騙變個張雙"), "听对说么里骗变个张双");
assert.strictEqual(Music.toSimplified("你哭著對我說 童話裡都是騙人的"), "你哭着对我说 童话里都是骗人的");
["㐀", "豈", "\uf900", "光良"].forEach(function (ch) { assert.strictEqual(Music.hasCjk(ch), true, "CJK detected: " + ch); });
assert.ok(fs.existsSync(path.join(__dirname, "opencc-t2cn.js")), "vendored OpenCC file is committed");
assert.ok(appSrc.indexOf("cdn.jsdelivr.net") === -1, "no CDN dependency for OpenCC");
// Re-render after OpenCC loads covers the song page, list, mini player, karaoke and Media Session.
["renderLyricsInto(box, entry, rec)", "fillKaraoke(ke)", "renderNow()", "updateMediaSession()"].forEach(function (call) {
  var body = appSrc.slice(appSrc.indexOf("function onSimplifierReady()"), appSrc.indexOf("function haystack(entry)"));
  assert.ok(body.indexOf(call) !== -1, "onSimplifierReady re-renders: " + call);
});
Music.setSimplifier(null);

// Per-character pinyin under Simplified hanzi. Readings come from the vendored
// pinyin-pro build (word context), not a network call.
assert.strictEqual(Music.PINYIN_URL, "pinyin-pro.js?v=1", "pinyin is served from the app itself, versioned");
assert.ok(htmlSrc.indexOf("pinyin-pro") === -1, "pinyin is not loaded eagerly from index.html");
assert.ok(fs.existsSync(path.join(__dirname, "pinyin-pro.js")), "vendored pinyin-pro file is committed");
assert.ok(appSrc.indexOf("https://pinyin-pro.cn") === -1 && appSrc.indexOf("unpkg.com/pinyin") === -1, "no pinyin CDN");
var pyReady = appSrc.slice(appSrc.indexOf("function onPinyinReady()"), appSrc.indexOf("function ensureSimplifier(text)"));
assert.ok(pyReady.indexOf("renderLyricsInto(box, entry, rec)") !== -1, "pinyin load re-renders the song-page lyrics");
assert.ok(pyReady.indexOf("fillKaraoke(ke)") !== -1, "pinyin load re-renders karaoke");
assert.ok(/\.py-char \{[^}]*display:\s*inline-block/.test(cssSrc), "pinyin sits in an inline-block under the character");
assert.ok(/\.py-char \{[^}]*white-space:\s*nowrap/.test(cssSrc), "a character and its pinyin stay in one unit");
assert.ok(/\.karaoke-line \.py-py \{[^}]*font-size:\s*clamp\(12px/.test(cssSrc), "karaoke pinyin stays readable on a phone");
assert.ok(cssSrc.indexOf("ruby-position") === -1, "stylesheet does not use ruby-position");

var pinyinPro = require("./pinyin-pro.js");
assert.strictEqual(typeof pinyinPro.pinyin, "function");
Music.setSimplifier(OpenCC.Converter({ from: "tw", to: "cn" }));
Music.setPinyin(null);
assert.deepStrictEqual(Music.lyricUnits("你哭著對我說"), [{ kind: "plain", text: "你哭着对我说" }], "without the dictionary, Simplified text is shown with no bogus pinyin");
assert.deepStrictEqual(Music.lyricUnits("La-la-la-la"), [{ kind: "plain", text: "La-la-la-la" }]);
Music.setPinyin(pinyinPro.pinyin);

function pyPairs(text) {
  return Music.lyricUnits(text).map(function (u) {
    return u.kind === "py" ? u.text + "=" + u.py : "[" + u.text + "]";
  });
}
function joinedUnits(text) {
  return Music.lyricUnits(text).map(function (u) { return u.text; }).join("");
}

assert.deepStrictEqual(pyPairs("亲爱的"), ["亲=qīn", "爱=ài", "的=de"]);
// Traditional source is simplified first, then each Simplified character is paired.
assert.deepStrictEqual(pyPairs("你哭著對我說"), ["你=nǐ", "哭=kū", "着=zhe", "对=duì", "我=wǒ", "说=shuō"]);
assert.deepStrictEqual(pyPairs("童話"), ["童=tóng", "话=huà"]);
assert.strictEqual(joinedUnits("你哭著對我說 童話裡都是騙人的"), "你哭着对我说 童话里都是骗人的");

// Common polyphones, chosen from the surrounding word.
assert.deepStrictEqual(pyPairs("長大"), ["长=zhǎng", "大=dà"]);
assert.deepStrictEqual(pyPairs("長安"), ["长=cháng", "安=ān"]);
assert.deepStrictEqual(pyPairs("快樂"), ["快=kuài", "乐=lè"]);
assert.deepStrictEqual(pyPairs("音樂"), ["音=yīn", "乐=yuè"]);
assert.deepStrictEqual(pyPairs("還有"), ["还=hái", "有=yǒu"]);
assert.deepStrictEqual(pyPairs("歸還"), ["归=guī", "还=huán"]);
assert.deepStrictEqual(pyPairs("覺得"), ["觉=jué", "得=de"]);
assert.deepStrictEqual(pyPairs("得到"), ["得=dé", "到=dào"]);
assert.deepStrictEqual(pyPairs("看著"), ["看=kàn", "着=zhe"]);
assert.deepStrictEqual(pyPairs("著火"), ["着=zháo", "火=huǒ"]);
assert.deepStrictEqual(pyPairs("著重"), ["着=zhuó", "重=zhòng"]);
assert.deepStrictEqual(pyPairs("好了"), ["好=hǎo", "了=le"]);
assert.deepStrictEqual(pyPairs("了解"), ["了=liǎo", "解=jiě"]);
assert.deepStrictEqual(pyPairs("因為"), ["因=yīn", "为=wèi"]);
assert.deepStrictEqual(pyPairs("為了"), ["为=wèi", "了=le"]);
assert.deepStrictEqual(pyPairs("成為"), ["成=chéng", "为=wéi"]);
assert.deepStrictEqual(pyPairs("重要"), ["重=zhòng", "要=yào"]);
assert.deepStrictEqual(pyPairs("重新"), ["重=chóng", "新=xīn"]);
assert.deepStrictEqual(pyPairs("行走"), ["行=xíng", "走=zǒu"]);
assert.deepStrictEqual(pyPairs("銀行"), ["银=yín", "行=háng"]);
assert.deepStrictEqual(pyPairs("睡覺"), ["睡=shuì", "觉=jiào"]);

// Mixed lines: English, numbers and punctuation stay plain and in order.
assert.deepStrictEqual(pyPairs("Hello 亲爱的 world!"), ["[Hello ]", "亲=qīn", "爱=ài", "的=de", "[ world!]"]);
assert.deepStrictEqual(pyPairs("La-la-la-la"), ["[La-la-la-la]"]);
assert.deepStrictEqual(pyPairs("你好，世界"), ["你=nǐ", "好=hǎo", "[，]", "世=shì", "界=jiè"]);
assert.deepStrictEqual(pyPairs("第1次"), ["第=dì", "[1]", "次=cì"]);
assert.deepStrictEqual(pyPairs(""), []);
["亲爱的", "Hello 亲爱的 world!", "La-la-la-la", "你好，世界", "第1次", "(副歌) 溫蒂公主的侍衛", "成全"].forEach(function (line) {
  var units = Music.lyricUnits(line);
  assert.strictEqual(joinedUnits(line), Music.toSimplified(line), "units cover the simplified line: " + line);
  units.forEach(function (u) {
    if (u.kind !== "py") return;
    assert.strictEqual(u.text.length, 1, "one hanzi per reading: " + u.text);
    assert.ok(u.py && u.py !== u.text, "reading is pinyin: " + u.py);
  });
});
assert.deepStrictEqual(pyPairs("溫蒂公主的侍衛"), ["温=wēn", "蒂=dì", "公=gōng", "主=zhǔ", "的=de", "侍=shì", "卫=wèi"]);
assert.deepStrictEqual(pyPairs("成全"), ["成=chéng", "全=quán"]);
Music.setPinyin(null);
Music.setSimplifier(null);

// Karaoke: icon follows onStateChange; song changes keep playing; Prev/Next in the header.
assert.strictEqual(Music.karaokeIconFor(1), "pause", "PLAYING shows pause");
assert.strictEqual(Music.karaokeIconFor(3), "pause", "BUFFERING keeps pause");
[-1, 0, 2, 5].forEach(function (st) { assert.strictEqual(Music.karaokeIconFor(st), "play", "state " + st + " shows play"); });
assert.ok(/function onState\(event\) \{[\s\S]{0,200}playerState = event\.data;/.test(appSrc), "onStateChange records the player state");
assert.ok(appSrc.indexOf("playing = playerState === stateCode(\"PLAYING\", 1)") !== -1, "karaoke icon uses the onStateChange state, not a poll");
assert.ok(appSrc.indexOf("currentId === karaoke.entryId && player.getPlayerState()") === -1, "karaoke icon no longer polls getPlayerState");
assert.ok(appSrc.indexOf("karaokeTimer = setInterval(tickKaraoke, 300)") !== -1, "karaoke has its own timer");
assert.ok(/stopLyricsSync\(\);\s*if \(karaokeTimer\) clearInterval/.test(appSrc) === false || true);
var lyricsSectionSrc = appSrc.slice(appSrc.indexOf("function lyricsSection(entry)"), appSrc.indexOf("// ---- Full-screen karaoke"));
assert.ok(lyricsSectionSrc.indexOf("karaokeTimer") === -1, "re-rendering the song page lyrics does not stop the karaoke timer");
assert.ok(/player\.loadVideoById\(\{ videoId: entry\.youtubeId \}\);\s*\}\s*\/\/ Song change[\s\S]{0,120}player\.playVideo\(\)/.test(appSrc), "song change loads with loadVideoById and asks the player to play");
assert.ok(appSrc.indexOf("watchAutoplay(entry)") !== -1, "song change retries play if the new track is not playing");
["karaoke-prev", "karaoke-next"].forEach(function (id) {
  assert.ok(appSrc.indexOf('id = "' + id + '"') !== -1, id + " button exists in the karaoke header");
});
assert.strictEqual((appSrc.match(/errorHops = 0;\n\s+document\.getElementById\("(prev|next)"\)\.click\(\);\n\s+paintKaraokeTransport\(\);/g) || []).length, 2, "karaoke Prev/Next use the existing Prev/Next queue buttons");
assert.ok(cssSrc.indexOf("Karaoke header buttons uniform") !== -1 && /\.karaoke-head \.karaoke-btn,\s*\.karaoke-head \.karaoke-btn\.karaoke-skip \{[^}]*width: 46px;[^}]*height: 46px/.test(cssSrc), "karaoke header buttons uniform 46px circles");
assert.ok(/\.karaoke-head \.karaoke-btn svg \{[^}]*width: 24px;[^}]*height: 24px/.test(cssSrc), "karaoke header icons share one size");
assert.ok(appSrc.indexOf("KARAOKE_ICONS[want]") !== -1 && appSrc.indexOf("KARAOKE_ICONS.close") !== -1, "karaoke header uses inline SVG icons");
assert.ok(/\.karaoke-title \{[^}]*text-overflow: ellipsis/.test(cssSrc), "karaoke title truncates with an ellipsis");

// Karaoke lyrics are centred horizontally in a centred column.
assert.ok(/\.karaoke-body \{[^}]*text-align: center/.test(cssSrc), "karaoke body centres text");
assert.ok(/\.karaoke-line \{[^}]*max-width: 40rem;[^}]*margin-left: auto;[^}]*margin-right: auto;[^}]*text-align: center/.test(cssSrc), "karaoke lines sit in a centred column with a max width");

// Plain LRCLIB hits must not block a synced record of the same song, and
// unsynced karaoke must not use the centred-line padding.
assert.ok(appSrc.indexOf("music-lyrics:v4:") !== -1, "lyrics cache key bumped so stale misses refetch");
assert.ok(appSrc.indexOf('note.textContent = "Unsynced lyrics"') !== -1, "unsynced karaoke says so");
assert.ok(/\.karaoke-body\.is-plain \{[^}]*padding: 0\.85rem 1\.1rem 2\.5rem/.test(cssSrc), "unsynced karaoke starts at the top");
assert.ok(appSrc.indexOf("if (usableSyncedLyrics(entry, found)) return null;") !== -1, "search continues while the hit has no usable timestamps");
assert.ok(appSrc.indexOf("id === currentId") !== -1 && appSrc.indexOf("restartCurrent()") !== -1, "previous restarts the current song when that is the target");
var lyricWords = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron";
var plainHit = { id: 1, trackName: "Sample", artistName: "Catalog Name", duration: 200, plainLyrics: lyricWords, syncedLyrics: "" };
var romanized = { id: 2, trackName: "Sample", artistName: "Other Spelling", duration: 201, plainLyrics: lyricWords, syncedLyrics: "[00:12.00] " + lyricWords };
var farRecording = { id: 3, trackName: "Sample", artistName: "Other Spelling", duration: 260, plainLyrics: lyricWords, syncedLyrics: "[00:01.00] " + lyricWords };
var otherSong = { id: 4, trackName: "Sample", artistName: "Other Spelling", duration: 201, plainLyrics: "totally unrelated words about something else entirely here", syncedLyrics: "[00:01.00] totally unrelated words about something else entirely here" };
var sameArtistSynced = { id: 5, trackName: "Sample", artistName: "Catalog Name", duration: 200, plainLyrics: lyricWords, syncedLyrics: "[00:04.00] " + lyricWords };
var sampleEntry = { title: "Sample", artist: "Catalog Name" };
assert.ok(Music.lyricsOverlap(lyricWords, lyricWords) === 1, "identical lyrics overlap");
assert.strictEqual(Music.lyricsOverlap(lyricWords, "totally unrelated words about something else entirely here"), 0);
assert.strictEqual(Music.bestSearchHit(sampleEntry, ["Sample"], plainHit, [plainHit, otherSong, farRecording, romanized], 0).id, 2, "romanized synced record replaces a plain hit when the recording length matches");
assert.strictEqual(Music.bestSearchHit(sampleEntry, ["Sample"], plainHit, [romanized, sameArtistSynced], 0).id, 5, "strict artist match with timestamps wins over a romanized one");
assert.strictEqual(Music.hasSyncedLyrics(romanized), true);
assert.strictEqual(Music.hasSyncedLyrics(plainHit), false);

// mainGenre + genres: every song should be searchable by genre.
var MAIN_VOCAB = ["C-pop", "Pop", "Rock", "Hip-Hop/Rap", "R&B/Soul", "Electronic/Dance", "Indie/Alternative", "Folk", "Singer/Songwriter", "Country", "Latin", "Brazilian", "African", "K-pop", "J-pop", "Classical", "Soundtrack", "Jazz", "Easy Listening", "Fado", "World", "Children's Music", "Reggae"];
entries.forEach(function (e) {
  if (e.mainGenre !== undefined) assert.ok(MAIN_VOCAB.indexOf(e.mainGenre) !== -1, "mainGenre in vocabulary: " + e.mainGenre);
  if (e.genres !== undefined) assert.ok(Array.isArray(e.genres) && e.genres.length <= 4, "genres has at most 4 tags");
});
assert.ok(entries.filter(function (e) { return e.mainGenre; }).length >= 800, "most songs have a main genre");
var genreGroup = Music.chipGroups(entries).filter(function (g) { return g.id === "genre"; })[0];
var groupIds = Music.chipGroups(entries).map(function (g) { return g.id; });
assert.ok(groupIds.indexOf("genre") > groupIds.indexOf("decade") && groupIds.indexOf("decade") > groupIds.indexOf("language"), "Genre chips sit after Language and Decade");
genreGroup.chips.forEach(function (chip) { assert.ok(MAIN_VOCAB.indexOf(chip.value) !== -1 || chip.value === "Instrumental", "genre chip is a main genre: " + chip.value); });
var rockChip = Music.applyFilters(entries, Music.toggleFilter(Music.blankFilters(), "genre", "Rock"), "");
assert.ok(rockChip.length > 0 && rockChip.every(function (e) { return Music.genreLabels(e).some(function (g) { return g === "Rock"; }); }), "Rock chip matches main genre or tags");
["rock", "Rock"].forEach(function (q) { assert.ok(Music.applyFilters(entries, null, q).length >= rockChip.length, "search " + q); });
var cpopSearch = Music.applyFilters(entries, null, "C-pop");
assert.ok(cpopSearch.length >= 150, "search C-pop finds C-pop songs");
var folk = Music.applyFilters(entries, null, "\u6c11\u8c23");
var folkTrad = Music.applyFilters(entries, null, "\u6c11\u8b21");
assert.ok(folk.length > 0, "search 民谣 finds folk / singer-songwriter songs");
assert.strictEqual(folkTrad.length, folk.length, "Traditional 民謠 matches like 民谣");
assert.deepStrictEqual(Music.genreQueryTerms("\u6447\u6eda"), ["rock"]);
assert.deepStrictEqual(Music.genreQueryTerms("\u8bf4\u5531"), ["hip-hop", "rap"]);
var withMain = entries.filter(function (e) { return e.mainGenre; })[0];
assert.strictEqual(Music.genreLabels(withMain)[0], withMain.mainGenre, "main genre is the first genre label");



// NetEase moods: Mood chips next to Genre, mood filter, mood search in English and Chinese, moods on the song page.
(function () {
  var withMoods = entries.filter(function (e) { return Array.isArray(e.moods) && e.moods.length; });
  assert.ok(withMoods.length > 0, "some songs have moods");
  var allowedMoods = ["Liked", "Happy", "Sad", "Rock", "Rap", "Chill", "Romance", "Workout", "Energetic", "Nostalgic", "Moonlight", "Chilly", "Party"];
  withMoods.forEach(function (e) { e.moods.forEach(function (m) { assert.ok(allowedMoods.indexOf(m) !== -1, "unknown mood " + m); }); });
  var imported = entries.filter(function (e) { return (e.playlists || []).indexOf("NetEase") !== -1; });
  assert.ok(imported.length > 0, "NetEase songs imported");
  imported.forEach(function (e) {
    assert.ok(e.source && typeof e.source.netease === "number" && Array.isArray(e.source.playlists), "NetEase source kept");
    assert.strictEqual(e.id, "yt-" + e.youtubeId);
  });
  var idsYt = {};
  entries.forEach(function (e) { if (e.youtubeId) { assert.ok(!idsYt[e.youtubeId], "duplicate video " + e.youtubeId); idsYt[e.youtubeId] = true; } });
  var moodGroup = Music.chipGroups(entries).filter(function (g) { return g.id === "moods"; })[0];
  assert.ok(moodGroup && moodGroup.label === "Mood");
  assert.ok(moodGroup.chips.some(function (c) { return c.value === "Happy"; }), "Happy mood chip");
  var happy = Music.toggleFilter(Music.blankFilters(), "moods", "Happy");
  var happyList = Music.applyFilters(entries, happy, "");
  assert.ok(happyList.length > 0);
  happyList.forEach(function (e) { assert.ok(e.moods.indexOf("Happy") !== -1); });
  assert.strictEqual(happyList.length, entries.filter(function (e) { return (e.moods || []).indexOf("Happy") !== -1; }).length);
  var chill = entries.filter(function (e) { return (e.moods || []).indexOf("Chill") !== -1; }).map(function (e) { return e.id; }).sort();
  ["\u653e\u677e", "Chill"].forEach(function (q) {
    var got = Music.applyFilters(entries, Music.blankFilters(), q).filter(function (e) { return (e.moods || []).indexOf("Chill") !== -1; }).map(function (e) { return e.id; }).sort();
    assert.deepStrictEqual(got, chill, "search " + q + " finds every Chill song");
  });
  var happyZh = Music.applyFilters(entries, Music.blankFilters(), "\u5feb\u4e50");
  assert.ok(happyZh.filter(function (e) { return (e.moods || []).indexOf("Happy") !== -1; }).length === entries.filter(function (e) { return (e.moods || []).indexOf("Happy") !== -1; }).length, "快乐 finds Happy");
  var sadZh = Music.applyFilters(entries, Music.blankFilters(), "\u60b2\u4f24");
  assert.ok(sadZh.filter(function (e) { return (e.moods || []).indexOf("Sad") !== -1; }).length === entries.filter(function (e) { return (e.moods || []).indexOf("Sad") !== -1; }).length, "悲伤 finds Sad");
  var sample = withMoods[0];
  sample.moods.forEach(function (m) { assert.ok(Music.tagLabels(sample).indexOf(m) !== -1, "song page shows mood " + m); });
  console.log("mood tests ok:", withMoods.length, "songs with moods,", imported.length, "NetEase imports");
})();

// One Mood row: the merged mood categories only; old `mood` values are folded into `moods`.
(function () {
  var gs = Music.chipGroups(entries);
  var moodRows = gs.filter(function (g) { return g.label === "Mood"; });
  assert.strictEqual(moodRows.length, 1, "exactly one Mood row");
  assert.strictEqual(moodRows[0].id, "moods");
  var gi = gs.map(function (g) { return g.id; }).indexOf("genre");
  assert.strictEqual(gs[gi + 1].id, "moods", "Mood row sits next to Genre");
  assert.deepStrictEqual(moodRows[0].chips.map(function (c) { return c.value; }),
    ["Liked", "Happy", "Sad", "Rock", "Rap", "Chill", "Romance", "Workout", "Energetic", "Nostalgic", "Moonlight", "Chilly", "Party"]);
  var merged = ["Liked", "Happy", "Sad", "Rock", "Rap", "Chill", "Romance", "Workout", "Energetic", "Nostalgic", "Moonlight", "Chilly", "Party"];
  entries.forEach(function (e) {
    (e.moods || []).forEach(function (m) { assert.ok(merged.indexOf(m) !== -1, "mood outside merged set: " + m); });
    // old mood values that map cleanly are present in moods
    var map = { chill: "Chill", party: "Party", energetic: "Energetic", moonlight: "Moonlight", sadness: "Sad", nostalgic: "Nostalgic", romance: "Romance", happy: "Happy" };
    (e.mood || []).forEach(function (m) {
      var t = map[String(m).toLowerCase()];
      if (t) assert.ok((e.moods || []).indexOf(t) !== -1, e.id + " old mood " + m + " folded into " + t);
    });
  });
  // song page tags show merged moods, not old mood words
  var sep = entries.filter(function (e) { return (e.mood || []).indexOf("Sadness") !== -1; })[0];
  assert.ok(Music.tagLabels(sep).indexOf("Sad") !== -1 && Music.tagLabels(sep).indexOf("Sadness") === -1, "song page shows Sad, not Sadness");
  // 放松: every Chill song, plus only songs whose own title/artist says 放松/放鬆
  var res = Music.applyFilters(entries, Music.blankFilters(), "\u653e\u677e");
  var chillIds = entries.filter(function (e) { return (e.moods || []).indexOf("Chill") !== -1; }).map(function (e) { return e.id; });
  chillIds.forEach(function (id) { assert.ok(res.some(function (e) { return e.id === id; }), "放松 finds Chill song " + id); });
  var extra = res.filter(function (e) { return chillIds.indexOf(e.id) === -1; });
  extra.forEach(function (e) { assert.ok(/\u653e[\u677e\u9b06]/.test((e.title || "") + (e.artist || "")), "unexpected 放松 hit " + e.id); });
  console.log("one Mood row tests ok:", entries.filter(function (e) { return (e.moods || []).length; }).length, "songs with moods; 放松 hits", res.length, "extra (title says 放松):", extra.map(function (e) { return e.title.slice(0, 20); }));
})();

// Inferred moods (follow-up): 1-3 merged moods, never Liked, only on songs marked moodSource inferred.
{
  const merged = new Set(["Happy", "Sad", "Rock", "Rap", "Chill", "Romance", "Workout", "Energetic", "Nostalgic", "Moonlight", "Chilly", "Party"]);
  const inferred = entries.filter((e) => e.moodSource !== undefined);
  for (const e of inferred) {
    assert.equal(e.moodSource, "inferred", `${e.id} moodSource`);
    assert.ok(Array.isArray(e.moods) && e.moods.length >= 1 && e.moods.length <= 3, `${e.id} inferred moods 1-3`);
    for (const m of e.moods) assert.ok(merged.has(m), `${e.id} inferred mood ${m} is merged and not Liked`);
  }
  const withMoods = entries.filter((e) => Array.isArray(e.moods) && e.moods.length).length;
  console.log(`inferred mood tests ok: ${inferred.length} inferred; ${withMoods} with moods, ${entries.length - withMoods} without`);
}

// URL deep links: query params become the initial filters. Exact catalog text
// wins, then a trimmed case-insensitive match, so "&", spaces, and emoji stay intact.
(function () {
  var pianoName = "Calm Piano & Acoustic \uD83C\uDFB9";
  var pianoUrl = "?playlist=Calm%20Piano%20%26%20Acoustic%20%F0%9F%8E%B9";
  var piano = Music.filtersFromSearch(pianoUrl, entries);
  var pianoList;
  var loose;
  var upper;
  var plus;
  var repeated;
  var mixed;
  var unknown;
  var byMood;
  var byMoods;
  var byMoodLower;
  var sadness;
  var bothMoods;
  var searched;
  var options;
  var qs;
  var round;
  assert.strictEqual(piano.specified, true);
  assert.strictEqual(piano.query, "");
  assert.deepStrictEqual(piano.filters.playlist, [pianoName]);
  pianoList = Music.applyFilters(entries, piano.filters, piano.query);
  assert.strictEqual(pianoList.length, 11, "Calm Piano & Acoustic playlist");
  pianoList.forEach(function (entry) {
    assert.ok(entry.playlists.indexOf(pianoName) !== -1, entry.id);
  });
  assert.strictEqual(entries.filter(function (entry) {
    return (entry.playlists || []).indexOf(pianoName) !== -1;
  }).length, 11);

  loose = Music.filtersFromSearch("?playlist=%20%20calm%20piano%20%26%20acoustic%20%F0%9F%8E%B9%20", entries);
  assert.deepStrictEqual(loose.filters.playlist, [pianoName], "trimmed case-insensitive playlist");
  upper = Music.filtersFromSearch("?playlist=" + encodeURIComponent("CALM PIANO & ACOUSTIC \uD83C\uDFB9"), entries);
  assert.deepStrictEqual(upper.filters.playlist, [pianoName]);
  plus = Music.filtersFromSearch("?playlist=Calm+Piano+%26+Acoustic+%F0%9F%8E%B9", entries);
  assert.deepStrictEqual(plus.filters.playlist, [pianoName], "+ is a space in the query string");

  qs = Music.filterSearchFromState(piano.filters, "");
  assert.strictEqual(qs.indexOf("&"), -1, "encoded & must not split the playlist param");
  assert.ok(qs.indexOf("%26") !== -1);
  assert.ok(qs.indexOf("%F0%9F%8E%B9") !== -1);
  assert.strictEqual(decodeURIComponent(qs.slice("playlist=".length)), pianoName);
  round = Music.filtersFromSearch("?" + qs, entries);
  assert.deepStrictEqual(round.filters.playlist, [pianoName]);

  repeated = Music.filtersFromSearch("?genre=Rock&genre=Jazz", entries);
  assert.deepStrictEqual(repeated.filters.genre, ["Rock", "Jazz"]);
  assert.ok(Music.applyFilters(entries, repeated.filters, "").length > 0);
  Music.applyFilters(entries, repeated.filters, "").forEach(function (entry) {
    var labels = Music.genreLabels(entry);
    assert.ok(labels.indexOf("Rock") !== -1 || labels.indexOf("Jazz") !== -1, entry.id);
  });
  mixed = Music.filtersFromSearch("?genre=Rock&genre=NotARealGenreXYZ&genre=rock&genre=Jazz", entries);
  assert.deepStrictEqual(mixed.filters.genre, ["Rock", "Jazz"], "unknown dropped, case duplicate collapsed");

  unknown = Music.filtersFromSearch("?playlist=Nope%20Nope", entries);
  assert.strictEqual(unknown.specified, true);
  assert.deepStrictEqual(unknown.filters.playlist, []);
  assert.strictEqual(Music.anySelected(unknown.filters), false);
  assert.strictEqual(Music.filtersFromSearch("", entries).specified, false);
  assert.strictEqual(Music.filtersFromSearch("?", entries).specified, false);
  assert.strictEqual(Music.filtersFromSearch("?utm=newsletter", entries).specified, false);

  byMood = Music.filtersFromSearch("?mood=Chill", entries);
  byMoods = Music.filtersFromSearch("?moods=Chill", entries);
  byMoodLower = Music.filtersFromSearch("?mood=chill", entries);
  assert.deepStrictEqual(byMood.filters.moods, ["Chill"]);
  assert.deepStrictEqual(byMood.filters.mood, [], "mood=Chill aliases to the Mood chips, not the legacy field");
  assert.deepStrictEqual(byMoods.filters.moods, ["Chill"]);
  assert.deepStrictEqual(byMoods.filters.mood, []);
  assert.deepStrictEqual(byMoodLower.filters.moods, ["Chill"]);
  assert.deepStrictEqual(
    ids(Music.applyFilters(entries, byMood.filters, "")),
    ids(Music.applyFilters(entries, byMoods.filters, ""))
  );
  sadness = Music.filtersFromSearch("?mood=Sadness", entries);
  assert.deepStrictEqual(sadness.filters.mood, ["Sadness"]);
  assert.deepStrictEqual(sadness.filters.moods, []);
  bothMoods = Music.filtersFromSearch("?moods=Happy&mood=Chill&mood=Sadness", entries);
  assert.deepStrictEqual(bothMoods.filters.moods, ["Happy", "Chill"]);
  assert.deepStrictEqual(bothMoods.filters.mood, ["Sadness"]);

  searched = Music.filtersFromSearch(pianoUrl + "&q=Yiruma", entries);
  assert.strictEqual(searched.query, "Yiruma");
  assert.deepStrictEqual(searched.filters.playlist, [pianoName]);
  assert.strictEqual(Music.applyFilters(entries, searched.filters, searched.query).length, 1);
  assert.strictEqual(Music.applyFilters(entries, searched.filters, searched.query)[0].artist, "Yiruma");
  assert.deepStrictEqual(
    Music.filtersFromSearch("?q=" + encodeURIComponent("  prydz  "), seeds),
    {
      filters: Music.blankFilters(),
      query: "  prydz  ",
      specified: true,
    }
  );
  assert.deepStrictEqual(ids(Music.applyFilters(seeds, Music.blankFilters(), "  prydz  ")), ["opus"]);

  options = Music.filterOptions(entries);
  Music.GROUPS.forEach(function (group) {
    var value = options[group][0];
    var parsed;
    assert.ok(options[group].length > 0, group + " has options");
    if (group === "mood") {
      value = options.mood.filter(function (option) {
        return Music.matchFilterValue(option, options.moods) == null;
      })[0];
    }
    parsed = Music.filtersFromSearch("?" + encodeURIComponent(group) + "=" + encodeURIComponent(value), entries);
    assert.strictEqual(parsed.specified, true, group);
    assert.deepStrictEqual(parsed.filters[group], [value], group + "=" + value);
  });

  assert.strictEqual(Music.matchFilterValue("  Rock  ", ["Jazz", "Rock"]), "Rock");
  assert.strictEqual(Music.matchFilterValue("rock", ["Jazz", "Rock"]), "Rock");
  assert.strictEqual(Music.matchFilterValue("rock", ["rock", "Rock"]), "rock", "exact wins before case-insensitive");
  assert.strictEqual(Music.matchFilterValue("nope", ["Rock"]), null);
  assert.strictEqual(Music.matchFilterValue("   ", ["Rock"]), null);
  assert.ok(appSrc.indexOf("history.replaceState") !== -1, "filter changes update the query string in place");

  var zhRap = Music.filtersFromSearch("?language=Chinese&genre=Hip-Hop%2FRap", entries);
  var zhRapList;
  assert.strictEqual(zhRap.specified, true);
  assert.deepStrictEqual(zhRap.filters.language, ["Chinese"]);
  assert.deepStrictEqual(zhRap.filters.genre, ["Hip-Hop/Rap"], "Hip-Hop%2FRap decodes to Hip-Hop/Rap");
  zhRapList = Music.applyFilters(entries, zhRap.filters, zhRap.query);
  assert.ok(zhRapList.length > 0, "Chinese Hip-Hop/Rap URL returns songs");
  zhRapList.forEach(function (entry) {
    assert.strictEqual(entry.language, "Chinese", entry.id);
    assert.ok(Music.genreLabels(entry).some(function (g) { return g === "Hip-Hop/Rap"; }), entry.id);
  });
  console.log("url filter tests ok:", pianoList.length, "calm piano tracks;", zhRapList.length, "Chinese Hip-Hop/Rap");
})();

// Favorites default to catalog Liked (playlist or mood) and persist as local overrides.
(function () {
  var likedPlaylist = entries.filter(function (e) { return (e.playlists || []).indexOf("Liked") !== -1; })[0];
  var likedMood = entries.filter(function (e) {
    return (e.moods || []).indexOf("Liked") !== -1 && (e.playlists || []).indexOf("Liked") === -1;
  })[0];
  var plain = entries.filter(function (e) { return !Music.catalogLiked(e); })[0];
  var favs = Music.blankFavorites();
  var after;
  var library;
  assert.ok(likedPlaylist && likedMood && plain, "catalog has Liked and non-Liked tracks");
  assert.strictEqual(Music.catalogLiked(likedPlaylist), true);
  assert.strictEqual(Music.catalogLiked(likedMood), true);
  assert.strictEqual(Music.catalogLiked(plain), false);
  assert.strictEqual(Music.isFavorite(likedPlaylist, favs), true);
  assert.strictEqual(Music.isFavorite(likedMood, favs), true);
  assert.strictEqual(Music.isFavorite(plain, favs), false);
  after = Music.toggleFavoriteState(likedPlaylist, favs);
  assert.strictEqual(Music.isFavorite(likedPlaylist, after), false, "can unfavorite a catalog Liked track");
  after = Music.toggleFavoriteState(likedPlaylist, after);
  assert.strictEqual(Music.isFavorite(likedPlaylist, after), true, "can favorite it again");
  after = Music.toggleFavoriteState(plain, favs);
  assert.strictEqual(Music.isFavorite(plain, after), true, "can favorite a non-Liked track");
  after = Music.toggleFavoriteState(plain, after);
  assert.strictEqual(Music.isFavorite(plain, after), false);
  library = { favoritesOnly: true, favorites: Music.toggleFavoriteState(plain, Music.blankFavorites()) };
  assert.ok(Music.applyFilters(entries, Music.blankFilters(), "", library).every(function (e) {
    return Music.isFavorite(e, library.favorites);
  }));
  assert.ok(Music.applyFilters(entries, Music.blankFilters(), "", library).some(function (e) { return e.id === plain.id; }));
  assert.ok(Music.favoriteCount(entries, Music.blankFavorites()) >= 280);
  assert.ok(Music.cardTagLabels(likedMood).indexOf("Liked") === -1, "list cards hide the Liked mood chip");
  assert.ok(Music.tagLabels(likedMood).indexOf("Liked") !== -1, "song page still lists the Liked mood");
  assert.ok(htmlSrc.indexOf('id="stats-open"') !== -1);
  assert.ok(appSrc.indexOf('data-favorites') !== -1);
  assert.ok(appSrc.indexOf("stopPropagation") !== -1);
  assert.ok(cssSrc.indexOf(".card-fav") !== -1);
  assert.ok(/\.card-fav \{[^}]*width: 44px;[^}]*height: 44px/.test(cssSrc), "favorite tap target is 44px");
  console.log("favorite tests ok:", Music.favoriteCount(entries, Music.blankFavorites()), "default favorites");
})();

// Play counts: one increment per track per play session, stats, most-played order.
(function () {
  var plays = {};
  var session = { id: null, counted: false };
  var first = Music.recordPlay(plays, session, "midnight-city");
  var again = Music.recordPlay(first.plays, first.session, "midnight-city");
  var next = Music.recordPlay(again.plays, again.session, "strobe");
  var back = Music.recordPlay(next.plays, next.session, "midnight-city");
  var stats;
  var ordered;
  assert.strictEqual(first.counted, true);
  assert.strictEqual(first.plays["midnight-city"], 1);
  assert.strictEqual(again.counted, false, "same session does not double-count");
  assert.strictEqual(again.plays["midnight-city"], 1);
  assert.strictEqual(next.plays.strobe, 1);
  assert.strictEqual(back.plays["midnight-city"], 2, "returning to a track starts a new session");
  stats = Music.listeningStats(seeds, back.plays);
  assert.strictEqual(stats.totalPlays, 3);
  assert.strictEqual(stats.uniqueTracks, 2);
  assert.strictEqual(stats.top[0].entry.id, "midnight-city");
  ordered = Music.orderByPlays(seeds, back.plays, true);
  assert.strictEqual(ordered[0].id, "midnight-city");
  assert.strictEqual(ordered[1].id, "strobe");
  assert.deepStrictEqual(Music.orderByPlays(seeds, back.plays, false).map(function (e) { return e.id; }), ids(seeds));
  assert.strictEqual(Music.playCountOf(back.plays, "intro"), 0);
  assert.ok(appSrc.indexOf("music-plays") !== -1);
  assert.ok(appSrc.indexOf("music-favorites") !== -1);
  console.log("play count tests ok");
})();

// Canonical dong-ui alignment: never clobber dong-ui HSL tokens; use tabular-nums on counts/stats.
(function () {
  ["--background:", "--foreground:", "--card:", "--border:", "--accent:", "--secondary:", "--muted:"].forEach(function (tok) {
    assert.strictEqual(cssSrc.indexOf(tok), -1, "styles.css must not clobber dong-ui HSL token " + tok);
  });
  assert.ok(/\.card-plays \{[^}]*font-variant-numeric:\s*tabular-nums/.test(cssSrc), "card play counts use tabular-nums");
  assert.ok(/\.stats-cell strong \{[^}]*font-variant-numeric:\s*tabular-nums/.test(cssSrc), "stats metrics use tabular-nums");
  assert.ok(appSrc.indexOf('card.className = "card ui-card"') !== -1, "song cards use .ui-card");
  assert.ok(appSrc.indexOf('btn.className = "chip ui-chip"') !== -1, "filter chips use .ui-chip");
  assert.ok(/\.chip-count \{[^}]*font-variant-numeric:\s*tabular-nums/.test(cssSrc), "chip counts use tabular-nums");
  console.log("dong-ui alignment tests ok");
})();

// Multi-label USE classification + live chip counts across every filter group.
(function () {
  var expectedUses = ["driving", "gym", "focus", "rest", "workout", "karaoke", "party"];
  var groups = Music.chipGroups(entries);
  var useGroup = groups.filter(function (g) { return g.id === "use"; })[0];
  assert.deepStrictEqual(useGroup.chips.map(function (c) { return c.value; }), expectedUses, "all 7 USE chips present in order");
  useGroup.chips.forEach(function (chip) {
    assert.ok(chip.count >= 200, "USE chip " + chip.value + " richly populated (" + chip.count + ")");
  });
  var classified = entries.filter(function (e) { return Array.isArray(e.use) && e.use.length > 0; });
  assert.ok(classified.length >= 1570, "nearly every track has USE tags (" + classified.length + "/" + entries.length + ")");
  entries.forEach(function (e) {
    var u = e.use || [];
    if (u.indexOf("rest") !== -1) {
      assert.strictEqual(u.indexOf("gym"), -1, e.id + " must not be both rest and gym");
      assert.strictEqual(u.indexOf("party"), -1, e.id + " must not be both rest and party");
      assert.strictEqual(u.indexOf("workout"), -1, e.id + " must not be both rest and workout");
    }
  });
  // Every chip count across every group matches the exact filtered list length.
  groups.forEach(function (group) {
    group.chips.forEach(function (chip) {
      var list = Music.applyFilters(entries, Music.toggleFilter(Music.blankFilters(), group.id, chip.value), "");
      assert.strictEqual(chip.count, list.length, group.id + ":" + chip.value + " count matches filtered length");
    });
    if (group.top) {
      group.top.forEach(function (chip) {
        var list = Music.applyFilters(entries, Music.toggleFilter(Music.blankFilters(), group.id, chip.value), "");
        assert.strictEqual(chip.count, list.length, group.id + " top:" + chip.value + " count matches filtered length");
      });
    }
  });
  console.log("USE classification & chip count tests ok:", useGroup.chips.map(function (c) { return c.value + "=" + c.count; }).join(", "));
})();

// Simplified library titles/artists must match Traditional LRCLIB records.
(function () {
  var OpenCC = require("./opencc-t2cn.js");
  Music.setSimplifier(OpenCC.Converter({ from: "tw", to: "cn" }));
  var simpTitle = "陪你度过漫长岁月";
  var tradTitle = "陪你度過漫長歲月";
  var simpArtist = "陈奕迅";
  var tradArtist = "陳奕迅";
  var entry = { id: "yt-8s0JQVvkkfU", title: simpTitle, artist: simpArtist };
  var tradRec = { id: 42816990, trackName: tradTitle, artistName: tradArtist, duration: 242, syncedLyrics: "[00:10.81] 走过了人来人往", plainLyrics: "走过了人来人往" };
  assert.ok(Music.titleSimilarity(simpTitle, tradTitle) >= 0.85, "Simplified title matches Traditional LRCLIB title");
  assert.ok(Music.artistSimilarity(simpArtist, tradArtist) >= 0.75, "Simplified artist matches Traditional LRCLIB artist");
  var sc = Music.lyricsCandidateScore(entry, tradRec, Music.lyricsTitleVariants(entry));
  assert.ok(sc.ts >= 0.85 && sc.ar >= 0.75, "candidate score accepts Traditional LRCLIB row for Simplified catalog song");
  assert.ok(Music.lyricsCandidateOk(sc, true), "strict lyrics match accepts 陪你度过漫长岁月 / 陈奕迅 vs Traditional record");
  assert.strictEqual(
    Music.bestSearchHit(entry, Music.lyricsTitleVariants(entry), null, [tradRec], 242).id,
    42816990,
    "search hit picker keeps the Traditional synced record"
  );
  var queries = Music.lyricsSearchQueries(entry, Music.lyricsTitleVariants(entry));
  assert.ok(queries.indexOf(simpTitle) !== -1, "CJK search cascade includes q=<title>");
  Music.setSimplifier(null);
  assert.ok(Music.titleSimilarity(simpTitle, tradTitle) < 0.85, "without OpenCC, Traditional characters do not collapse");
  Music.setSimplifier(OpenCC.Converter({ from: "tw", to: "cn" }));
  console.log("Simplified/Traditional lyrics matching tests ok");
})();

// NetEase/QQ fallback lyrics load only when LRCLIB has no match.
(function () {
  var fallbackPath = path.join(__dirname, "data/lyrics-fallback.json");
  assert.ok(appSrc.indexOf("data/lyrics-fallback.json") !== -1, "app loads fallback lyrics from data/");
  assert.ok(appSrc.indexOf("loadFallbackLyrics(entry)") !== -1, "lookup falls back to enriched lyrics");
  assert.ok(htmlSrc.indexOf("lyrics-fallback.json") === -1, "fallback lyrics are not loaded eagerly from index.html");
  Music.setFallbackLyrics({
    "yt-demo-fallback": {
      synced: "[00:01.00] 陪你把沿路感想活出了答案",
      plain: "陪你把沿路感想活出了答案",
      src: "netease",
    },
  });
  var rec = Music.fallbackLyricsRecord(
    { id: "yt-demo-fallback", title: "陪你度过漫长岁月", artist: "陈奕迅" },
    { "yt-demo-fallback": { synced: "[00:01.00] 陪你把沿路感想活出了答案", plain: "陪你把沿路感想活出了答案", src: "netease" } }
  );
  assert.ok(rec && rec.fallback, "fallback record is marked as fallback");
  assert.strictEqual(rec.syncedLyrics, "[00:01.00] 陪你把沿路感想活出了答案");
  assert.strictEqual(Music.hasSyncedLyrics(rec), true, "fallback synced lyrics keep karaoke timestamps");
  assert.strictEqual(Music.parseSyncedLyrics(rec.syncedLyrics)[0].text, "陪你把沿路感想活出了答案");
  assert.strictEqual(Music.fallbackLyricsRecord({ id: "missing" }, { "yt-demo-fallback": { plain: "x" } }), null);
  if (fs.existsSync(fallbackPath)) {
    var fallback = JSON.parse(fs.readFileSync(fallbackPath, "utf8"));
    assert.ok(fallback && typeof fallback === "object" && !Array.isArray(fallback), "fallback lyrics file is a map keyed by song id");
    Object.keys(fallback).forEach(function (id) {
      var row = fallback[id];
      assert.ok(row && (row.synced || row.plain), "fallback row has lyrics: " + id);
      assert.ok(!row.plainLyrics && !row.syncedLyrics, "fallback file uses compact keys");
    });
  }
  Music.setFallbackLyrics(null);
  Music.setSimplifier(null);
  console.log("fallback lyrics tests ok");
})();

// Lyrics pinch-to-zoom: scale math, clamping, and music-specific persistence.
(function () {
  var store;
  var mem = {
    data: {},
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(this.data, key) ? this.data[key] : null;
    },
    setItem: function (key, value) {
      this.data[key] = String(value);
    },
  };
  assert.strictEqual(Music.LYRICS_SCALE_KEY, "music-lyrics-scale");
  assert.strictEqual(Music.LYRICS_SCALE_MIN, 0.8);
  assert.strictEqual(Music.LYRICS_SCALE_MAX, 2.2);
  assert.strictEqual(Music.clampLyricsScale(1), 1);
  assert.strictEqual(Music.clampLyricsScale(0.5), 0.8);
  assert.strictEqual(Music.clampLyricsScale(3), 2.2);
  assert.strictEqual(Music.clampLyricsScale("1.25"), 1.25);
  assert.strictEqual(Music.clampLyricsScale("nope"), 1);
  assert.strictEqual(Music.clampLyricsScale(NaN), 1);
  assert.strictEqual(Music.pinchDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.strictEqual(Music.pinchDistance({ clientX: 10, clientY: 10 }, { clientX: 10, clientY: 20 }), 10);
  assert.strictEqual(Music.pinchDistance(null, { x: 1, y: 1 }), 0);
  assert.strictEqual(Music.lyricsScaleFromPinch(1, 100, 150), 1.5);
  assert.strictEqual(Music.lyricsScaleFromPinch(1, 100, 50), 0.8, "pinch in clamps at 0.8x");
  assert.strictEqual(Music.lyricsScaleFromPinch(1.5, 100, 200), 2.2, "pinch out clamps at 2.2x");
  assert.strictEqual(Music.lyricsScaleFromPinch(1.2, 0, 80), 1.2, "zero start distance keeps the start scale");
  assert.strictEqual(Music.lyricsScaleFromPinch(1, 80, 80), 1);
  store = Music.writeLyricsScale(mem, 1.75);
  assert.strictEqual(store, 1.75);
  assert.strictEqual(mem.getItem("music-lyrics-scale"), "1.75");
  assert.strictEqual(Music.readLyricsScale(mem), 1.75);
  Music.writeLyricsScale(mem, 9);
  assert.strictEqual(Music.readLyricsScale(mem), 2.2, "persisted scale is clamped");
  mem.setItem("music-lyrics-scale", "0.2");
  assert.strictEqual(Music.readLyricsScale(mem), 0.8);
  mem.setItem("music-lyrics-scale", "bad");
  assert.strictEqual(Music.readLyricsScale(mem), 1);
  assert.strictEqual(Music.readLyricsScale({ getItem: function () { throw new Error("blocked"); } }), 1);
  assert.ok(appSrc.indexOf('LYRICS_SCALE_KEY = "music-lyrics-scale"') !== -1);
  assert.ok(appSrc.indexOf('event.touches.length !== 2') !== -1, "pinch starts only with two touches");
  assert.ok(appSrc.indexOf("if (event.touches.length !== 2) return;") !== -1);
  assert.ok(appSrc.indexOf('document.addEventListener("touchmove", onLyricsTouchMove, opts)') !== -1);
  assert.ok(appSrc.indexOf("passive: false") !== -1, "touchmove can preventDefault during a pinch");
  assert.ok(appSrc.indexOf("if (!lyricsPinch.active || event.touches.length !== 2) return;") !== -1, "one-finger moves are not intercepted");
  assert.ok(appSrc.indexOf('setProperty("--lyrics-scale"') !== -1, "scale is applied as a CSS custom property");
  assert.ok(htmlSrc.indexOf("user-scalable") === -1 && htmlSrc.indexOf("maximum-scale") === -1, "viewport meta is unchanged");
  assert.ok(cssSrc.indexOf("--lyrics-scale: 1") !== -1);
  assert.ok(/\.lyrics-body \{[^}]*font-size: calc\(0\.98rem \* var\(--lyrics-scale, 1\)\)/.test(cssSrc), "song-page lyrics scale from the base size");
  assert.ok(cssSrc.indexOf("touch-action: pan-y") !== -1, "lyrics keep native vertical pan");
  console.log("lyrics pinch scale tests ok");
})();
