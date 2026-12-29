var assert = require("assert");
var fs = require("fs");
var path = require("path");
var DeliveryCues = require("./delivery-cues.js");
var StoriesCore = require("./stories-core.js");
var WikiStories = require("./wiki-stories.js");

function htmlOf(text, cues) {
  return DeliveryCues.renderHtml(DeliveryCues.parse(text, cues));
}

// Span cue
var slow = DeliveryCues.parse("Say [[slow:this line]] now.");
assert.strictEqual(slow.plain, "Say this line now.");
assert.deepStrictEqual(slow.used, ["slow"]);
assert.ok(htmlOf("Say [[slow:this line]] now.").indexOf("st-cue--slow") !== -1);
assert.ok(htmlOf("Say [[slow:this line]] now.").indexOf("this line") !== -1);
assert.strictEqual(htmlOf("Say [[slow:this line]] now.").indexOf("[["), -1);

// Optional note
var noted = DeliveryCues.parse("Try [[gesture|open palms:both hands]] here.");
assert.strictEqual(noted.plain, "Try both hands here.");
assert.strictEqual(noted.segments[1].note, "open palms");
assert.ok(htmlOf("Try [[gesture|open palms:both hands]] here.").indexOf('data-cue-note="open palms"') !== -1);

// Point cues
var points = DeliveryCues.parse("Wait.[[pause]] Then[[pause-long]] breathe[[breath]] go.");
assert.strictEqual(points.plain, "Wait. Then breathe go.");
assert.deepStrictEqual(points.used, ["pause", "pause-long", "breath"]);
var pointHtml = htmlOf("Wait.[[pause]] Then[[pause-long]] breathe[[breath]] go.");
assert.ok(pointHtml.indexOf("st-cue--pause") !== -1);
assert.ok(pointHtml.indexOf("st-cue--pause-long") !== -1);
assert.ok(pointHtml.indexOf("st-cue--breath") !== -1);
assert.strictEqual(pointHtml.indexOf("[[pause]]"), -1);

// Nested-safe: inner span stays inside the outer span, brackets never leak
var nested = DeliveryCues.parse("[[slow:hold [[fast:this]] still]]");
assert.strictEqual(nested.plain, "hold this still");
assert.ok(nested.used.indexOf("slow") !== -1);
assert.ok(nested.used.indexOf("fast") !== -1);
var nestedHtml = htmlOf("[[slow:hold [[fast:this]] still]]");
assert.ok(nestedHtml.indexOf("st-cue--slow") !== -1);
assert.ok(nestedHtml.indexOf("st-cue--fast") !== -1);
assert.strictEqual(nestedHtml.indexOf("[["), -1);
assert.strictEqual(nestedHtml.indexOf("]]"), -1);

// Unknown cue names render inner text plain
var unknown = DeliveryCues.parse("Keep [[mystery:the words]] and [[odd]] too.");
assert.strictEqual(unknown.plain, "Keep the words and odd too.");
assert.strictEqual(unknown.hasCues, false);
assert.strictEqual(htmlOf("Keep [[mystery:the words]] and [[odd]] too."), "Keep the words and odd too.");
assert.strictEqual(htmlOf("Keep [[mystery:the words]] and [[odd]] too.").indexOf("[["), -1);

// Escaping: never emit raw HTML from story text or notes
var unsafe = htmlOf('Say [[loud:<script>alert("x")</script>]] and [[gesture|note <b>:hands]] 2 < 3.');
assert.ok(unsafe.indexOf("<script>") === -1);
assert.ok(unsafe.indexOf("&lt;script&gt;") !== -1);
assert.ok(unsafe.indexOf("2 &lt; 3") !== -1);
assert.ok(unsafe.indexOf('data-cue-note="note &lt;b&gt;"') !== -1);

// No-markup passthrough matches escaped paragraph rendering
var plain = "You keep your mouth closed and count three silent seconds.";
assert.strictEqual(DeliveryCues.parse(plain).plain, plain);
assert.strictEqual(DeliveryCues.parse(plain).hasCues, false);
assert.strictEqual(htmlOf(plain), plain);
assert.strictEqual(
  DeliveryCues.renderParagraphsHtml(DeliveryCues.parse("One.\n\nTwo < three.")),
  "<p>One.</p><p>Two &lt; three.</p>"
);

// Structured offsets into plain lesson text
var structured = DeliveryCues.parse("Hold the first beat, then speak clearly.", [
  { type: "pause", start: 0, end: 0, note: "open" },
  { type: "slow", start: 0, end: 20 },
  { type: "stress", start: 26, end: 31 },
]);
assert.strictEqual(structured.plain, "Hold the first beat, then speak clearly.");
assert.ok(structured.used.indexOf("pause") !== -1);
assert.ok(structured.used.indexOf("slow") !== -1);
assert.ok(structured.used.indexOf("stress") !== -1);
var structuredHtml = DeliveryCues.renderHtml(structured);
assert.ok(structuredHtml.indexOf("st-cue--pause") !== -1);
assert.ok(structuredHtml.indexOf("st-cue--slow") !== -1);
assert.ok(structuredHtml.indexOf("st-cue--stress") !== -1);
assert.ok(structuredHtml.indexOf('data-cue-note="open"') !== -1);

// Structured cues still apply after markup is stripped
var mixed = DeliveryCues.parse("[[fast:Go now]] then wait.", [{ type: "pause", start: 7, end: 7 }]);
assert.strictEqual(mixed.plain, "Go now then wait.");
assert.ok(mixed.used.indexOf("fast") !== -1);
assert.ok(mixed.used.indexOf("pause") !== -1);

// Every listed cue type is in the table
["slow", "fast", "loud", "soft", "up", "down", "stress", "gesture", "face", "pause", "pause-long", "breath"].forEach(function (id) {
  assert.ok(DeliveryCues.cueMeta(id), id);
  assert.ok(DeliveryCues.cueMeta(id).explain);
});

var pauseCopy = DeliveryCues.popoverCopy("pause");
assert.ok(pauseCopy.explain.indexOf("gives listeners time to understand") !== -1);
assert.strictEqual(DeliveryCues.cueMeta("slow").glyph, "−");
assert.strictEqual(DeliveryCues.cueMeta("slow").color, "#2563EB");
assert.strictEqual(DeliveryCues.cueMeta("pause").glyph, "‖");
assert.strictEqual(DeliveryCues.cueMeta("breath").glyph, "~");
assert.strictEqual(DeliveryCues.cueMeta("gesture").glyph, "↗");
assert.strictEqual(DeliveryCues.cueMeta("face").label, "Facial expression");

var slowNote = DeliveryCues.popoverCopy("slow", "highlight the central lesson");
assert.strictEqual(slowNote.label, "Slow down");
assert.strictEqual(slowNote.explain, "highlight the central lesson");
assert.strictEqual(slowNote.note, "highlight the central lesson");

var gestureNote = DeliveryCues.popoverCopy("gesture", "spread both hands apart; show the huge size");
assert.strictEqual(gestureNote.action, "spread both hands apart");
assert.strictEqual(gestureNote.reason, "show the huge size");
assert.deepStrictEqual(
  DeliveryCues.splitBodyNote("wrinkle your nose; show your disappointment"),
  { action: "wrinkle your nose", reason: "show your disappointment" }
);

assert.strictEqual(
  DeliveryCues.strip("Hello. [[pause]]  World [[slow|why:there]]."),
  "Hello. World there."
);
assert.strictEqual(DeliveryCues.strip("Keep [[mystery:the words]]"), "Keep the words");
assert.ok(htmlOf("Say [[slow|why:this]]").indexOf("Slow down") !== -1);
assert.ok(htmlOf("Say [[slow|why:this]]").indexOf("−") !== -1);

// Scale math, clamping, snap detection, persistence
assert.strictEqual(StoriesCore.clampReaderScale(0.2), 0.8);
assert.strictEqual(StoriesCore.clampReaderScale(9), 2.2);
assert.strictEqual(StoriesCore.clampReaderScale("nope"), 1);
assert.strictEqual(StoriesCore.sizeToScale("sm"), 0.86);
assert.strictEqual(StoriesCore.sizeToScale("md"), 1);
assert.strictEqual(StoriesCore.sizeToScale("lg"), 1.16);
assert.strictEqual(StoriesCore.snapSizeForScale(1), "md");
assert.strictEqual(StoriesCore.snapSizeForScale(0.86), "sm");
assert.strictEqual(StoriesCore.snapSizeForScale(1.16), "lg");
assert.strictEqual(StoriesCore.snapSizeForScale(1.4), null);
assert.strictEqual(StoriesCore.cycleReaderSizeFromScale(1.4), "sm");
assert.strictEqual(StoriesCore.scaleFromPinch(1, 100, 150), 1.5);
assert.strictEqual(StoriesCore.scaleFromPinch(1, 100, 40), 0.8);
assert.strictEqual(StoriesCore.scaleFromPinch(2, 100, 200), 2.2);
assert.strictEqual(StoriesCore.parseStoredReaderScale(null, "lg"), 1.16);
assert.strictEqual(StoriesCore.parseStoredReaderScale("1.37", "sm"), 1.37);

var mem = {
  data: {},
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
  setItem: function (k, v) { this.data[k] = String(v); },
};
StoriesCore.persistReaderScale(mem, 1.42);
assert.strictEqual(StoriesCore.loadReaderScale(mem), 1.42);
assert.strictEqual(mem.getItem(StoriesCore.READER_SIZE_KEY), "lg");
StoriesCore.persistReaderScale(mem, 0.86);
assert.strictEqual(mem.getItem(StoriesCore.READER_SIZE_KEY), "sm");

var normalized = WikiStories.normalizeStory({
  slug: "demo",
  lessons: [{ n: 1, title: "One", story: "Hello", cues: [{ type: "slow", start: 0, end: 5, note: "easy" }, { type: "" }] }],
}, "demo");
assert.deepStrictEqual(normalized.lessons[0].cues, [{ type: "slow", start: 0, end: 5, note: "easy" }]);

var mockSrc = fs.readFileSync(path.join(__dirname, "mock-stories.js"), "utf8");
assert.ok(mockSrc.indexOf("example-delivery-cues") !== -1);
assert.ok(mockSrc.indexOf("[[slow|") !== -1);
assert.ok(mockSrc.indexOf("[[gesture|open both palms;") !== -1);
assert.strictEqual(mockSrc.indexOf("progress-sync"), -1);

console.log("delivery-cues.test.js ok");
