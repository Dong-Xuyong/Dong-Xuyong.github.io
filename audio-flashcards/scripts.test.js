var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Scripts = require("./scripts-core.js");

// 1. Inline vocal cue parsing & styled pill HTML (zero raw bracket text)
var allCuesLine = "[BREATHE] Open strong [LOUDER] here [SLOW] with [EMPHASIZE] clarity. [DROP PITCH] [PAUSE]";
var tokens = Scripts.parseLineTokens(allCuesLine);
var cues = tokens.filter(function (t) { return t.type === "cue"; });
assert.deepStrictEqual(
  cues.map(function (c) { return c.id; }),
  ["breathe", "louder", "slow", "emphasize", "drop-pitch", "pause"]
);

var html = Scripts.renderLineHtml(allCuesLine);
assert.ok(html.indexOf("tp-cue--breathe") !== -1);
assert.ok(html.indexOf("tp-cue--louder") !== -1);
assert.ok(html.indexOf("tp-cue--slow") !== -1);
assert.ok(html.indexOf("tp-cue--emphasize") !== -1);
assert.ok(html.indexOf("tp-cue--drop-pitch") !== -1);
assert.ok(html.indexOf("tp-cue--pause") !== -1);
assert.strictEqual(html.indexOf("["), -1, "rendered line must not contain raw [ brackets");
assert.strictEqual(html.indexOf("]"), -1, "rendered line must not contain raw ] brackets");

// Escapes HTML safely
var unsafeHtml = Scripts.renderLineHtml('Say <script>alert("x")</script> [PAUSE]');
assert.strictEqual(unsafeHtml.indexOf("<script>"), -1);
assert.ok(unsafeHtml.indexOf("&lt;script&gt;") !== -1);

// stripCuesForSpeech removes all cues cleanly
assert.strictEqual(
  Scripts.stripCuesForSpeech("[BREATHE] Hold the beat , [PAUSE] then land [DROP PITCH]."),
  "Hold the beat, then land."
);

// 2. Hash routing
assert.deepStrictEqual(Scripts.parseRoute(""), { mode: "speaking", view: "home", slug: "", scriptId: "" });
assert.deepStrictEqual(Scripts.parseRoute("#speak"), { mode: "speaking", view: "home", slug: "", scriptId: "" });
assert.deepStrictEqual(Scripts.parseRoute("#speak/session/demo-standup"), {
  mode: "speaking",
  view: "session",
  slug: "demo-standup",
  scriptId: "",
});
assert.deepStrictEqual(Scripts.parseRoute("#scripts"), { mode: "speaking", view: "home", slug: "", scriptId: "" });
assert.deepStrictEqual(Scripts.parseRoute("#stories"), { mode: "stories", view: "list", slug: "", scriptId: "" });
assert.deepStrictEqual(Scripts.parseRoute("#scripts/ref-captain-talk-pt"), {
  mode: "script",
  view: "reader",
  slug: "",
  scriptId: "ref-captain-talk-pt",
});
assert.deepStrictEqual(Scripts.parseRoute("#/deck/aws-clf-c02"), {
  mode: "speaking",
  view: "home",
  slug: "",
  scriptId: "",
});
assert.deepStrictEqual(Scripts.parseRoute("#speak/lesson/baseline-mirror"), {
  mode: "speaking",
  view: "lesson",
  slug: "baseline-mirror",
  scriptId: "",
});
assert.strictEqual(Scripts.parseRoute("#speak/take?kind=daily").view, "take");

// 3. Validate bundled audio-flashcards/data/scripts.json + pre-generated neural male MP3 files
var packPath = path.join(__dirname, "data", "scripts.json");
var pack = JSON.parse(fs.readFileSync(packPath, "utf8"));
assert.strictEqual(pack.categories.length, 4);
assert.strictEqual(pack.cues.length, 6);
assert.strictEqual(pack.scripts.length, 12);

// Category filtering
assert.strictEqual(Scripts.filterScripts(pack.scripts, "all").length, 12);
assert.strictEqual(Scripts.filterScripts(pack.scripts, "vocal-drills").length, 3);
assert.strictEqual(Scripts.filterScripts(pack.scripts, "career-genai").length, 3);
assert.strictEqual(Scripts.filterScripts(pack.scripts, "story-social").length, 3);
assert.strictEqual(Scripts.filterScripts(pack.scripts, "referee-presence").length, 3);

// Every script has valid metadata, monotonic lineTimings, expected male neural voice, and non-empty MP3 on disk
pack.scripts.forEach(function (script) {
  assert.ok(script.id && script.title && script.coachNote && script.redoPrompt);
  assert.ok(Array.isArray(script.lines) && script.lines.length >= 4);
  assert.ok(script.audioUrl && script.audioUrl.indexOf("audio/scripts/") === 0);
  assert.ok(script.audioDurationSec > 10, "expected valid audio duration for " + script.id);

  if (script.lang === "pt-PT") {
    assert.strictEqual(script.voice, "pt-PT-DuarteNeural");
  } else {
    assert.strictEqual(script.voice, "en-US-AndrewMultilingualNeural");
  }

  var mp3Path = path.join(__dirname, script.audioUrl);
  assert.ok(fs.existsSync(mp3Path), "missing MP3 " + mp3Path);
  var stat = fs.statSync(mp3Path);
  assert.ok(stat.size > 10000, "MP3 too small: " + mp3Path);

  var timings = Scripts.computeLineTimings(script);
  assert.strictEqual(timings.length, script.lines.length);
  for (var i = 0; i < timings.length; i++) {
    assert.ok(timings[i].end > timings[i].start);
    if (i > 0) assert.ok(timings[i].start >= timings[i - 1].end - 0.001);
  }
  assert.strictEqual(Scripts.activeLineAt(timings, 0), 0);
  assert.strictEqual(Scripts.activeLineAt(timings, timings[timings.length - 1].start + 0.05), timings.length - 1);

  // Every line renders without raw bracket cues
  script.lines.forEach(function (line) {
    var rendered = Scripts.renderLineHtml(line);
    assert.strictEqual(rendered.indexOf("["), -1, "raw [ left in " + script.id);
    assert.strictEqual(rendered.indexOf("]"), -1, "raw ] left in " + script.id);
  });
});

// Fallback timing computation when lineTimings is omitted
var fallbackTimings = Scripts.computeLineTimings({
  durationSec: 20,
  lines: ["[BREATHE] First line. [PAUSE]", "Second line here."],
});
assert.strictEqual(fallbackTimings.length, 2);
assert.ok(Math.abs(fallbackTimings[1].end - 20) < 0.05);

assert.strictEqual(Scripts.formatDuration(45), "45s");
assert.strictEqual(Scripts.formatDuration(60), "1m");
assert.strictEqual(Scripts.formatDuration(75), "1:15");
assert.strictEqual(Scripts.langBadge("pt-PT"), "PT-PT");
assert.strictEqual(Scripts.langBadge("en"), "EN");

console.log("scripts.test.js ok");
