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

console.log("lrc verify ok");
