var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Karaoke = require("./karaoke.js");

function memoryStorage(seed) {
  var data = Object.assign({}, seed || {});
  return {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function (key, value) { data[key] = String(value); },
    dump: function () { return data; },
  };
}

var plain = Karaoke.proportionalSegments("First sentence. Second sentence is longer than the first. Third?", 9);
assert.strictEqual(plain.length, 3);
assert.ok(plain[0].synthetic);
assert.ok(Math.abs((plain[2].end - plain[0].start) - 9) < 0.02);
assert.ok(plain[1].end - plain[1].start > plain[0].end - plain[0].start);

var words = Karaoke.wordsForLine(plain[0]);
assert.ok(words.length >= 2);
assert.ok(words[0].start >= plain[0].start - 0.001);
assert.ok(words[words.length - 1].end <= plain[0].end + 0.001);

var session = {
  transcript: {
    text: "Alpha line here. Beta line here.",
    segments: [
      { start: 0, end: 2, text: "Alpha line here." },
      { start: 2, end: 5, text: "Beta line here." },
    ],
  },
  perfectVersion: "Alpha rewritten. Beta rewritten cleanly.",
};
var mine = Karaoke.linesFromSession(session, "mine");
assert.strictEqual(mine.length, 2);
assert.strictEqual(mine[0].synthetic, false);
assert.strictEqual(Karaoke.highlightState(mine, 0.2).line, 0);
assert.strictEqual(Karaoke.highlightState(mine, 2.4).line, 1);
assert.ok(Karaoke.highlightState(mine, 2.1).word >= 0);
var perfect = Karaoke.linesFromSession(session, "perfect");
assert.ok(perfect.length >= 2);
assert.ok(perfect.every(function (line) { return line.synthetic; }));
assert.ok(perfect[0].text.indexOf("rewritten") !== -1);

var noTimes = Karaoke.linesFromSession({ transcript: { text: "One. Two." } }, "mine");
assert.strictEqual(noTimes.length, 2);
assert.ok(noTimes[0].synthetic);

var fillers = Karaoke.detectFillers("So um I wanted, you know, to actually slow down, right? I like this. A likely win. I so wanted more.");
assert.ok(fillers.breakdown.um >= 1);
assert.ok(fillers.breakdown.so === 1, "so only at the sentence start");
assert.ok(fillers.breakdown["you know"] === 1);
assert.ok(fillers.breakdown.actually === 1);
assert.ok(fillers.breakdown["right?"] === 1);
assert.ok(fillers.breakdown.like === 1);
assert.ok(!fillers.breakdown.likely);
assert.strictEqual(fillers.count, Object.keys(fillers.breakdown).reduce(function (sum, key) {
  return sum + fillers.breakdown[key];
}, 0));
var html = Karaoke.lineHtml("So um I paused.");
assert.ok(html.indexOf("is-filler") !== -1);
assert.ok(html.indexOf("data-w=") !== -1);

var scoresOnly = Karaoke.curvesFromScores({ scores: { volume: 3, endingPitch: 2 } }, mine);
assert.strictEqual(scoresOnly.source, "scores");
var again = Karaoke.curvesFromScores({ scores: { volume: 3, endingPitch: 2 } }, mine);
assert.strictEqual(JSON.stringify(scoresOnly), JSON.stringify(again));
assert.ok(scoresOnly.volume.every(function (pt) { return pt.v >= 0 && pt.v <= 1; }));
assert.strictEqual(Karaoke.curvesFromScores({ scores: {} }, mine), null);
assert.strictEqual(Karaoke.curveNote(null), "Audio file needed for live waveform");
assert.strictEqual(Karaoke.curveNote(scoresOnly), "From session scores");

var pcm = Karaoke.synthDemo(8000, 2.5);
var live = Karaoke.curvesFromChannel(pcm, 8000);
assert.strictEqual(live.source, "audio");
assert.ok(live.volume.length > 4);
assert.ok(live.pitch.length > 2);
var voiced = live.pitch.filter(function (pt) { return pt.hz > 110 && pt.hz < 220; });
assert.ok(voiced.length >= 2, "YIN tracks the demo tone");
assert.strictEqual(Karaoke.curveNote(live), "Live volume and pitch");
var wav = Karaoke.wavBytes(pcm, 8000);
assert.strictEqual(String.fromCharCode(wav[0], wav[1], wav[2], wav[3]), "RIFF");

var store = memoryStorage();
store.setItem(Karaoke.COACH_KEY, "{\"v\":1}");
store.setItem("speaking-self-rating:demo-standup", "{\"scores\":{\"pace\":4}}");
var review = Karaoke.emptyReview(Karaoke.demoBundle().sessions["demo-standup"]);
review.vocal.volume = 4;
review.vocal.pitch = 3;
review.vocal.pace = 2;
review.vocal.pauses = 5;
review.vocal.tonality = 4;
review.vocal.note = "Land it.";
review.visual.eye = 5;
review.visual.posture = 4;
review.nextFix = "Drop the last word.";
Karaoke.saveReview(store, review);
var earlier = Karaoke.emptyReview(Karaoke.demoBundle().sessions["demo-retro"]);
earlier.vocal.volume = 2;
earlier.visual.posture = 2;
earlier.nextFix = "Shorter open.";
Karaoke.saveReview(store, earlier);
assert.strictEqual(store.dump()[Karaoke.COACH_KEY], "{\"v\":1}");
assert.ok(store.dump()["speaking-self-rating:demo-standup"].indexOf("pace") !== -1);
var summary = Karaoke.summarizeReview(Karaoke.loadFilm(store).reviews["demo-standup"]);
assert.strictEqual(summary.vocal, 3.6);
assert.strictEqual(summary.visual, 4.5);
assert.ok(summary.verbal < Karaoke.verbalScore(0, summary.fillers || 20) || summary.verbal <= 5);
assert.ok(summary.fillers >= 5);
assert.strictEqual(summary.nextFix, "Drop the last word.");
var trend = Karaoke.trendRows(store);
assert.deepStrictEqual(trend.map(function (row) { return row.slug; }), ["demo-retro", "demo-standup"]);
assert.ok(trend[1].vocal > trend[0].vocal);
assert.ok(Karaoke.sparkPath([2, null, 4], 80, 28).indexOf("M") === 0);

// Speaking-first default routing + Stories tab routing
assert.strictEqual(Karaoke.appMode(""), "speaking");
assert.strictEqual(Karaoke.appMode("#"), "speaking");
assert.strictEqual(Karaoke.appMode("#speak"), "speaking");
assert.strictEqual(Karaoke.appMode("#speak/session/demo-standup"), "speaking");
assert.strictEqual(Karaoke.appMode("#stories"), "stories");
assert.strictEqual(Karaoke.appMode("#scripts"), "script");
assert.strictEqual(Karaoke.appMode("#scripts/vocal-pauses-white-space"), "script");
assert.strictEqual(Karaoke.appMode("#/deck/aws-clf-c02"), "speaking");

var demo = Karaoke.demoBundle();
assert.ok(Array.isArray(demo.index.sessions));
assert.ok(demo.sessions["demo-standup"].transcript.segments[0].start != null);
assert.ok(demo.sessions["demo-standup"].perfectVersion);
assert.ok(Karaoke.audioCandidates(demo.sessions["demo-standup"]).indexOf("audio/demo-standup.mp3") !== -1);

// Speaking-first shell HTML & zero Cards/Decks static invariants
var appHtml = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
var appJs = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
assert.ok(appHtml.indexOf('data-mode="speaking"') !== -1);
assert.ok(appHtml.indexOf('data-mode="stories"') !== -1);
assert.strictEqual(appHtml.indexOf('data-mode="scripts"'), -1, "Scripts switcher must be removed");
assert.strictEqual(appHtml.indexOf('data-mode="cards"'), -1, "Cards switcher must be removed");
assert.strictEqual(appHtml.indexOf('id="cards-main"'), -1, "Cards main must be removed");
assert.strictEqual(appHtml.indexOf('id="deck-select"'), -1, "Deck dropdown must be removed");
assert.strictEqual(appHtml.indexOf('id="goal-ring"'), -1, "Cards goal ring must be removed");
assert.strictEqual(appHtml.indexOf('id="view-decks"'), -1, "Decks view must be removed");
assert.ok(appHtml.indexOf('id="speaking-root"') !== -1);
assert.ok(appHtml.indexOf('id="stories-root"') !== -1);
assert.strictEqual(appHtml.indexOf('id="scripts-root"'), -1, "Scripts browsing list must be removed");
assert.ok(appHtml.indexOf('dong-topbar nav-glass') !== -1);
assert.ok(appHtml.indexOf('href="https://dong-xuyong.github.io/"') !== -1);
assert.ok(appHtml.indexOf('class="af-topbar-title" id="app-title" href="https://dong-xuyong.github.io/"') !== -1, "title links back to Hub");
assert.ok(appHtml.indexOf(">Speaking</a>") !== -1, "clickable title is Speaking");
assert.strictEqual(appHtml.indexOf("← Hub"), -1, "no separate ← Hub button");
assert.strictEqual(appHtml.indexOf("af-hub-link"), -1);
assert.ok(appHtml.indexOf('/dong-ui/theme.css?v=8') !== -1);
assert.ok(appHtml.indexOf('/dong-ui/theme.js?v=7') !== -1);
assert.ok(appHtml.indexOf("app.css?v=15") !== -1);
assert.ok(appHtml.indexOf("karaoke.js?v=6") !== -1);
assert.strictEqual(appHtml.indexOf("dong-theme-toggle"), -1, "theme toggle lives only in the Hub");
assert.ok(appJs.indexOf('data-mode') !== -1);
assert.ok(appJs.indexOf("TeleprompterView") !== -1);
assert.ok(appJs.indexOf("dong-ui-theme") !== -1);
assert.strictEqual(appJs.indexOf("Math.random"), -1);
assert.strictEqual(fs.readFileSync(path.join(__dirname, "karaoke.js"), "utf8").indexOf("Math.random"), -1);
assert.strictEqual(fs.readFileSync(path.join(__dirname, "scripts-core.js"), "utf8").indexOf("Math.random"), -1);
assert.strictEqual(fs.readFileSync(path.join(__dirname, "voice.js"), "utf8").indexOf("Math.random"), -1);
assert.strictEqual(fs.readFileSync(path.join(__dirname, "teleprompter.js"), "utf8").indexOf("Math.random"), -1);

assert.strictEqual(Karaoke.formatClock(0), "0:00");
assert.strictEqual(Karaoke.formatClock(65), "1:05");
assert.strictEqual(Karaoke.fillerRatePer100(3, 60), 5);
assert.strictEqual(Karaoke.fillerRatePer100(0, 0), null);

var m1Audio = Karaoke.filmMuteState(0, true);
assert.strictEqual(m1Audio.muted, false);
assert.strictEqual(m1Audio.audioMuted, false);
assert.strictEqual(m1Audio.videoMuted, true);
var m1NoAudio = Karaoke.filmMuteState(0, false);
assert.strictEqual(m1NoAudio.muted, false);
assert.strictEqual(m1NoAudio.videoMuted, false);
var m2 = Karaoke.filmMuteState(1, true);
assert.strictEqual(m2.muted, true);
assert.strictEqual(m2.audioMuted, true);
assert.strictEqual(m2.videoMuted, true);
var m3 = Karaoke.filmMuteState(2, true);
assert.strictEqual(m3.muted, false);
assert.strictEqual(m3.audioMuted, false);
assert.strictEqual(m3.videoVisible, false);

var prog = Karaoke.reviewProgress(review);
assert.strictEqual(prog.vocalRated, 5);
assert.strictEqual(prog.vocalTotal, 5);
assert.strictEqual(prog.vocalAvg, 3.6);
assert.strictEqual(prog.visualRated, 2);
assert.strictEqual(prog.visualTotal, 4);
assert.strictEqual(prog.visualAvg, 4.5);

var hubHtml = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
assert.ok(hubHtml.indexOf('data-tile="speaking" href="/audio-flashcards/"') !== -1);

console.log("karaoke.test.js ok");
