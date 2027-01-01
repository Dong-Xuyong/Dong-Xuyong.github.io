/**
 * Node verifier for Music LRC parsing, including enhanced (A2) word-time tags.
 * Fixtures are short demo lines only.
 */
var assert = require("assert");
var Music = require("./app.js");

var WORD_TAG = /<\d{1,3}:\d{1,2}(?:\.\d+)?>/;

var PLAIN_LRC = "[00:16.82] 夜空\n[00:20.50] 灯火\n[00:24.00] 晚风";
var INLINE_ENHANCED = [
  "[00:43.10]<00:43.373>曹<00:43.700>操<00:43.925>不<00:44.101>啰<00:44.341>唆",
  "[00:45.02]<00:45.016>一<00:45.352>心<00:45.544>要<00:45.720>拿<00:45.978>荆<00:46.368>州",
].join("\n");
var WORD_PER_LINE = [
  "<00:43.373> 曹",
  "<00:43.700> 操",
  "<00:43.925> 不",
  "<00:44.101> 啰",
  "<00:44.341> 唆",
  "",
  "<00:45.016> 一",
  "<00:45.352> 心",
  "<00:45.544> 要",
  "<00:45.720> 拿",
  "<00:45.978> 荆",
  "<00:46.368> 州",
].join("\n");

function assertNoWordTags(lines, label) {
  lines.forEach(function (line, idx) {
    assert.ok(!WORD_TAG.test(line.text), label + " line " + idx + " still has a word-time tag: " + line.text);
    assert.ok(String(line.text).indexOf("<") === -1, label + " line " + idx + " still contains <: " + line.text);
  });
}

function joinedText(lines) {
  return lines.map(function (line) { return line.text; }).join("\n");
}

var plain = Music.parseSyncedLyrics(PLAIN_LRC);
assert.deepStrictEqual(plain, [
  { t: 16.82, text: "夜空" },
  { t: 20.5, text: "灯火" },
  { t: 24, text: "晚风" },
]);
assertNoWordTags(plain, "plain LRC");
console.log("plain LRC ok", plain);

var inline = Music.parseSyncedLyrics(INLINE_ENHANCED);
assert.strictEqual(inline.length, 2, "inline enhanced LRC keeps one entry per line stamp");
assert.strictEqual(inline[0].t, 43.10, "inline enhanced LRC uses the [mm:ss.xx] line time");
assert.strictEqual(inline[1].t, 45.02, "second inline line keeps its [mm:ss.xx] time");
assert.strictEqual(inline[0].text, "曹操不啰唆");
assert.strictEqual(inline[1].text, "一心要拿荆州");
assert.ok(inline[0].text.indexOf("曹操") !== -1, "inline words join into 曹操");
assertNoWordTags(inline, "inline enhanced LRC");
console.log("inline enhanced LRC ok", inline);

var words = Music.parseSyncedLyrics(WORD_PER_LINE);
assert.strictEqual(words.length, 2, "word-per-line dump merges into two lyric lines");
assert.strictEqual(words[0].t, 43.373, "word-per-line line uses the first word tag time");
assert.strictEqual(words[1].t, 45.016, "blank line starts the next merged line");
assert.strictEqual(words[0].text, "曹操不啰唆");
assert.strictEqual(words[1].text, "一心要拿荆州");
assert.ok(joinedText(words).indexOf("曹操") !== -1, "joined word-per-line text contains 曹操");
assertNoWordTags(words, "word-per-line enhanced LRC");
console.log("word-per-line enhanced LRC ok", words);

var INLINE_PLAIN = [
  "<00:43.373>曹<00:43.700>操<00:43.925>不<00:44.101>啰<00:44.341>唆",
  "<00:45.016>一<00:45.352>心<00:45.544>要<00:45.720>拿<00:45.978>荆<00:46.368>州",
].join("\n");
var inlinePlain = Music.normalizeLyricsText(INLINE_PLAIN, false);
assert.strictEqual(inlinePlain, "曹操不啰唆\n一心要拿荆州", "plain enhanced lines stay split by verse");
assert.ok(inlinePlain.indexOf("<") === -1, "plain enhanced lines lose word-time tags");
var inlinePlainSynced = Music.parseSyncedLyrics(INLINE_PLAIN);
assert.strictEqual(inlinePlainSynced.length, 2, "plain enhanced verses become two synced lines");
assert.strictEqual(inlinePlainSynced[0].t, 43.373);
assert.strictEqual(inlinePlainSynced[0].text, "曹操不啰唆");
console.log("inline plain enhanced LRC ok", inlinePlainSynced);

var cached = Music.normalizeLyricsRecord({
  synced: WORD_PER_LINE,
  plain: WORD_PER_LINE,
});
assert.ok(cached.synced.indexOf("<") === -1, "normalized cache synced lyrics have no < time tags");
assert.ok(cached.plain.indexOf("<") === -1, "normalized cache plain lyrics have no < time tags");
assert.ok(cached.synced.indexOf("曹操") !== -1, "normalized cache synced lyrics join 曹操");
assert.strictEqual(cached.plain.split(/\n/).filter(Boolean)[0], "曹操不啰唆");
var cachedParsed = Music.parseSyncedLyrics(cached.synced);
assert.deepStrictEqual(cachedParsed, words, "cached word-per-line lyrics parse the same after normalization");
console.log("cache normalization ok", { synced: cached.synced, plain: cached.plain });

var PINYIN_ONLY = [
  "[00:10.99] Méi yǒurén kěyǐ qù děngdài",
  "[00:14.33] Bùzhībú jiào dí fàngkāi nǐ",
  "[00:17.09] Wǒ mén dōu méi yǒu nà yǒngqì",
  "[00:19.06] Baby I'm sorry I'm so lonely",
].join("\n");
var MIXED_HAN = [
  "[00:06.49] 没有人可以去等待",
  "[00:08.17] I've been waiting too long",
  "[00:11.82] 我们都没有那勇气",
  "[00:13.88] Baby I'm sorry I'm so lonely",
].join("\n");
var ENGLISH_ONLY = "[00:12.00] Baby I'm sorry I'm so lonely\n[00:16.00] I still love you";
assert.strictEqual(Music.lyricsArePinyinOnly(PINYIN_ONLY), true, "tone-marked romanization with no Han is pinyin-only");
assert.strictEqual(Music.lyricsArePinyinOnly(MIXED_HAN), false, "mixed Han plus English lines are not pinyin-only");
assert.strictEqual(Music.lyricsArePinyinOnly(ENGLISH_ONLY), false, "English lines without tone marks stay allowed");
assert.strictEqual(Music.normalizeLyricsRecord({ synced: PINYIN_ONLY }).pinyinOnly, true, "normalizer marks pinyin-only records");
assert.strictEqual(Music.normalizeLyricsRecord({ synced: MIXED_HAN }).pinyinOnly, false, "normalizer keeps mixed Han lyrics");
assert.strictEqual(Music.lyricsRecordIsPinyinOnly({ syncedLyrics: PINYIN_ONLY }, { language: "Chinese", title: "No Reason", artist: "Ryan.B, effie" }), true);
assert.strictEqual(Music.lyricsRecordIsPinyinOnly({ syncedLyrics: PINYIN_ONLY }, { language: "English", title: "Hello", artist: "Adele" }), false, "pinyin guard applies to Chinese songs");
console.log("pinyin-only detector ok");

var offsetLines = Music.parseSyncedLyrics("[00:13.52] first\n[00:16.93] second\n[00:19.84] third");
assert.strictEqual(Music.activeLyricIndex(offsetLines, 13.52), 0);
assert.strictEqual(Music.activeLyricIndex(offsetLines, 13.52, 55.5), -1, "positive offset holds the line until later");
assert.strictEqual(Music.activeLyricIndex(offsetLines, 69.02, 55.5), 0, "line starts at stamp plus offset");
assert.strictEqual(Music.activeLyricIndex(offsetLines, 72.43, 55.5), 1);
assert.strictEqual(Music.dataLyricsOffset({ lyricsOffset: 55.5 }), 55.5);
assert.strictEqual(Music.dataLyricsOffset({}), 0);
var store = {
  data: {},
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
  setItem: function (k, v) { this.data[k] = String(v); },
  removeItem: function (k) { delete this.data[k]; },
};
var song = { id: "yt-demo", lyricsOffset: 55.5 };
assert.strictEqual(Music.songLyricsOffset(song, store), 55.5, "data offset applies with no user nudge");
Music.writeUserLyricsOffset(song.id, 1.5, store);
assert.strictEqual(Music.readUserLyricsOffset(song.id, store), 1.5);
assert.strictEqual(Music.songLyricsOffset(song, store), 57, "user offset adds on top of the data offset");
assert.strictEqual(Music.formatLyricsOffset(Music.songLyricsOffset(song, store)), "+57.0s");
Music.writeUserLyricsOffset(song.id, 0, store);
assert.strictEqual(Music.songLyricsOffset(song, store), 55.5, "reset clears only the user offset");
assert.strictEqual(Music.formatLyricsOffset(-0.5), "-0.5s");
assert.strictEqual(Music.formatLyricsOffset(1.5), "+1.5s");
console.log("lyrics offset math ok");

var catalog = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "data/music.json"), "utf8"));
var KANA = /[\u3040-\u30ff]/;
catalog.forEach(function (entry) {
  var text = String(entry.title || "") + " " + String(entry.artist || "");
  if (KANA.test(text)) {
    assert.notStrictEqual(entry.language, "Chinese", "kana-titled song tagged Chinese: " + entry.id);
  }
});
var greatest = catalog.filter(function (e) { return e.id === "yt-1emA1EFsPMM"; })[0];
assert.ok(greatest, "最偉大的作品 stays in the catalog");
assert.strictEqual(greatest.youtubeId, "1emA1EFsPMM");
assert.strictEqual(greatest.lyricsOffset, 55.5, "MV intro offset is pinned on 最偉大的作品");
var noReason = catalog.filter(function (e) { return e.id === "yt-BJYKrL5pMfU"; })[0];
assert.ok(noReason, "No Reason stays in the catalog");
assert.strictEqual(noReason.lrclibId, 17461526, "No Reason pins the Han-character LRCLIB record");
console.log("catalog sync overrides ok");

console.log("lrc verify ok");
