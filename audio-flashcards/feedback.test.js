var assert = require("assert");
require("./karaoke.js");
var Feedback = require("./feedback.js");

var transcript = "So um I wanted to share one point. The pause is the point.";
var analysis = Feedback.analyzeTake({
  transcript: transcript,
  durationSec: 8,
  segments: [
    { start: 0.2, end: 3.4, text: "So um I wanted to share one point." },
    { start: 4.1, end: 6.0, text: "The pause is the point." },
  ],
  habits: [{ id: "fillers-hedges", label: "Fillers and hedges", fix: "Pause instead." }],
  focus: "Ending pitch",
});

assert.ok(analysis.metrics.fillers.count >= 2);
assert.ok(analysis.metrics.wpm > 0);
assert.strictEqual(analysis.metrics.pauseCount, 1);
assert.ok(analysis.annotatedHtml.indexOf("fb-filler") !== -1);
assert.ok(analysis.annotatedHtml.indexOf("fb-pause") !== -1);
assert.strictEqual(Feedback.focusFix("Ending pitch"), "Land the last word with a downward pitch.");
var focused = Feedback.analyzeTake({
  transcript: "The pause is the point.",
  durationSec: 4,
  habits: [],
  focus: "Ending pitch",
});
assert.strictEqual(focused.fix, "Land the last word with a downward pitch.");
assert.ok(analysis.praise);
assert.ok(analysis.fix);
assert.strictEqual(analysis.habits[0].count >= 2, true);

var silent = [];
for (var i = 0; i < 8000; i++) silent.push(i > 2000 && i < 5000 ? 0 : 0.2);
var pauses = Feedback.pausesFromSilence(silent, 8000, 0.02, 0.3);
assert.ok(pauses.length >= 1);

var edged = [];
for (var e = 0; e < 16000; e++) edged.push(e < 2000 || e > 14000 || (e > 6000 && e < 10000) ? 0 : 0.2);
var mid = Feedback.pausesFromSilence(edged, 8000, 0.02, 0.3);
assert.strictEqual(mid.length, 1, "leading and trailing silence are not pauses");
assert.ok(mid[0].start > 0.5 && mid[0].end < 1.5);

var shortPause = Feedback.analyzeTake({
  transcript: "One point. Then another.",
  durationSec: 8,
  segments: [
    { start: 0.2, end: 2.0, text: "One point." },
    { start: 3.0, end: 5.0, text: "Then another." },
  ],
  habits: [],
});
assert.ok(shortPause.praise.indexOf("pause") === -1, "short takes are not praised for pauses");

var longPause = Feedback.analyzeTake({
  transcript: "One point. Then another.",
  durationSec: 12,
  segments: [
    { start: 0.2, end: 2.0, text: "One point." },
    { start: 3.0, end: 5.0, text: "Then another." },
  ],
  habits: [],
});
assert.ok(longPause.praise.indexOf("pause") !== -1);

var stamped = Feedback.segmentFromFinal("The pause is the point.", 5.2, 3.4);
assert.ok(stamped.start >= 3.4);
assert.strictEqual(stamped.end, 5.2);
assert.ok(stamped.start - 3.4 >= 0.45 || stamped.end - stamped.start > 0);

var noTranscript = Feedback.analyzeTake({ durationSec: 12, habits: [] });
assert.strictEqual(noTranscript.metrics.fillers, null);
assert.strictEqual(noTranscript.metrics.wpm, null);
assert.strictEqual(noTranscript.canScore, false);
assert.ok(noTranscript.praise);

assert.strictEqual(Feedback.paceWpm(0, 10), null);
assert.strictEqual(Feedback.restartCount("I I wanted to start."), 1);
assert.ok(Feedback.detectHedges("This is probably fine, kind of.").count >= 2);

console.log("feedback.test.js ok");
