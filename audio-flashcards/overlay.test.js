var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Overlay = require("./overlay.js");

assert.strictEqual(Overlay.SPEECH_RATE, 0.95);
assert.deepStrictEqual(Overlay.ANSWER_BUTTONS, ["Good", "Mark as known"]);

assert.strictEqual(
  Overlay.highlight("Cost is <low> & fair", ["cost", "<low>"]),
  '<mark class="hl">Cost</mark> is <mark class="hl">&lt;low&gt;</mark> &amp; fair'
);
assert.strictEqual(Overlay.highlight('say "hi"', ['"hi"']), 'say <mark class="hl">&quot;hi&quot;</mark>');
assert.strictEqual(Overlay.highlight("A <b> tag", []), "A &lt;b&gt; tag");
assert.strictEqual(
  Overlay.highlight("fine-tune the fine print", ["fine", "fine-tune"]),
  '<mark class="hl">fine-tune</mark> the <mark class="hl">fine</mark> print'
);

assert.strictEqual(
  Overlay.renderStory("One **bold** line 🎯\n\nSecond <p> line"),
  "<p>One <strong>bold</strong> line 🎯</p><p>Second &lt;p&gt; line</p>"
);
assert.strictEqual(
  Overlay.renderStory("**<script>** alert"),
  "<p><strong>&lt;script&gt;</strong> alert</p>"
);

var story = Overlay.storySection({
  story: "A scene about **open source**.\n\nThe second beat.",
  takeaway: "I <keep> the harness.",
});
assert.ok(story.indexOf("📖 Story") !== -1);
assert.ok(story.indexOf('class="story-body" hidden') !== -1);
assert.ok(story.indexOf("<strong>open source</strong>") !== -1);
assert.ok(story.indexOf("<strong>I &lt;keep&gt; the harness.</strong>") !== -1);
assert.ok(story.indexOf("<p>The second beat.</p>") !== -1);
assert.strictEqual(Overlay.storySection({ emoji: "🗽", keywords: ["exam"] }), "");
assert.strictEqual(Overlay.storySection({ takeaway: "I already know this." }), "");

assert.strictEqual(
  Overlay.stripSpeech("**Pass mark** about 70% 🎯\n\nnext"),
  "Pass mark about 70% next"
);
assert.strictEqual(
  Overlay.storySpeech({
    story: "Keep the **harness** 🔧.",
    takeaway: "I own the inference.",
  }),
  "Keep the harness. I own the inference."
);
assert.strictEqual(Overlay.storySpeech({ keywords: ["x"], takeaway: "I skip this." }), "");

var voices = [
  { name: "Daniel", lang: "en-GB" },
  { name: "Samantha", lang: "en-US" },
  { name: "Microsoft Aria Online (Natural) - English (United States)", lang: "en-US" },
  { name: "Google US English", lang: "en-US" },
  { name: "Kyoko", lang: "ja-JP" },
];
assert.strictEqual(Overlay.pickVoice(voices).name, "Google US English");
assert.strictEqual(Overlay.pickVoice(voices.slice(1, 3)).name.indexOf("Microsoft") === 0, true);
assert.strictEqual(Overlay.pickVoice([{ name: "Kyoko", lang: "ja-JP" }]), null);

function ghGet(cfg, filePath) {
  ghGet.calls.push(filePath);
  if (filePath.indexOf("remote-deck.json") !== -1) {
    return Promise.resolve({
      deckSlug: "remote-deck",
      cards: { a: { emoji: "A", keywords: ["alpha"] } },
    });
  }
  if (filePath.indexOf("wrong-deck.json") !== -1) {
    return Promise.resolve({ deckSlug: "other", cards: { a: { emoji: "Z", keywords: ["z"] } } });
  }
  if (filePath.indexOf("bad-deck.json") !== -1) return Promise.reject(new Error("GitHub 500"));
  return Promise.resolve(null);
}
ghGet.calls = [];

function fetchJson(url) {
  fetchJson.calls.push(url);
  if (url.indexOf("missing.json") !== -1 || url.indexOf("wrong-deck.json") !== -1) {
    return Promise.resolve({
      deckSlug: url.indexOf("wrong-deck") !== -1 ? "wrong-deck" : "missing",
      cards: { b: { emoji: "B", keywords: ["beta"] } },
    });
  }
  return Promise.reject(new Error("HTTP 404"));
}
fetchJson.calls = [];

var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
var app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
var actions = html.match(/id="study-actions"[\s\S]*?<\/div>/)[0];
var labels = [];
var buttonRe = /<button\b[^>]*>([^<]*)<\/button>/g;
var found;
while ((found = buttonRe.exec(actions))) labels.push(found[1].trim());
assert.deepStrictEqual(labels, Overlay.ANSWER_BUTTONS);
assert.ok(!/Again|Hard|Easy/.test(actions));
assert.ok(!/data-rate="again"|data-rate="hard"|data-rate="easy"/.test(html));
assert.ok(!/data-rate="again"|data-rate="hard"|data-rate="easy"/.test(app));
assert.ok(!/>\s*(Again|Hard|Easy)\s*</.test(html));

var deck = require("./data/decks/keep-the-harness-own-your-inference-francisco-arceo-baseten.json");
var fixture = require("./test/fixtures/story-overlay.json");
var sample = null;
deck.cards.forEach(function (card) {
  if (card.id === "afc_8qaJcrhTraA_01") sample = card;
});
Object.keys(fixture.cards).forEach(function (id) {
  var card = null;
  deck.cards.forEach(function (row) { if (row.id === id) card = row; });
  assert.ok(card, id);
  var hay = (card.question + "\n" + card.answer).toLowerCase();
  fixture.cards[id].keywords.forEach(function (kw) {
    assert.ok(hay.indexOf(String(kw).toLowerCase()) !== -1, kw);
  });
});
assert.ok(!Object.prototype.hasOwnProperty.call(fixture.cards["afc_8qaJcrhTraA_02"], "story"));
assert.strictEqual(fixture.deckSlug, deck.slug);
assert.ok(fixture.cards[sample.id].story);

Overlay.fetchOverlay("remote-deck", { cfg: { token: "t" }, ghGet: ghGet, fetchJson: fetchJson })
  .then(function (data) {
    assert.strictEqual(data.cards.a.emoji, "A");
    assert.ok(ghGet.calls.some(function (p) {
      return p === "contents/audio-flashcards/stories/remote-deck.json";
    }));
    assert.strictEqual(fetchJson.calls.length, 0);
    return Overlay.fetchOverlay("missing", { cfg: { token: "t" }, ghGet: ghGet, fetchJson: fetchJson });
  })
  .then(function (data) {
    assert.strictEqual(data.cards.b.emoji, "B");
    assert.ok(fetchJson.calls.indexOf("data/stories/missing.json") !== -1);
    return Overlay.fetchOverlay("wrong-deck", { cfg: { token: "t" }, ghGet: ghGet, fetchJson: fetchJson });
  })
  .then(function (data) {
    assert.strictEqual(data.deckSlug, "wrong-deck");
    assert.strictEqual(data.cards.b.emoji, "B");
    return Overlay.fetchOverlay("gone", { cfg: null, fetchJson: fetchJson });
  })
  .then(function (data) {
    assert.strictEqual(data, null);
    return Overlay.fetchOverlay("bad-deck", {
      cfg: { token: "t" },
      ghGet: ghGet,
      fetchJson: function () { return Promise.reject(new Error("HTTP 404")); },
    });
  })
  .then(function (data) {
    assert.strictEqual(data, null);
    return Overlay.fetchOverlay("../secret", { cfg: { token: "t" }, ghGet: ghGet, fetchJson: fetchJson });
  })
  .then(function (data) {
    assert.strictEqual(data, null);
    console.log("overlay.test.js ok");
  })
  .catch(function (err) {
    console.error(err);
    process.exit(1);
  });
