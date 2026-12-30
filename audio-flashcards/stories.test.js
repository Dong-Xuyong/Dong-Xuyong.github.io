var assert = require("assert");
var fs = require("fs");
var path = require("path");
var WikiStories = require("./wiki-stories.js");
var StoriesCore = require("./stories-core.js");
var Scripts = require("./scripts-core.js");

var index = WikiStories.normalizeIndex([
  { slug: "older-video", videoId: "aaa", generatedAt: "2026-12-20T10:00:00+00:00", lessons: 2, audioBytes: 10 },
  { slug: "newer-video", videoId: "bbb", generatedAt: "2026-12-26T10:00:00+00:00", lessons: 3, audioBytes: 20 },
  { slug: "newer-video", videoId: "bbb", generatedAt: "2026-12-21T10:00:00+00:00", lessons: 1, audioBytes: 5 },
  { slug: "../bad", videoId: "ccc", generatedAt: "2026-12-27T10:00:00+00:00", lessons: 1 },
  { slug: "bad slug", lessons: 1 },
  null,
]);
assert.deepStrictEqual(index.map(function (row) { return row.slug; }), ["newer-video", "older-video"]);
assert.strictEqual(index[0].lessons, 3);
assert.strictEqual(WikiStories.normalizeIndex({}).length, 0);
assert.strictEqual(WikiStories.normalizeIndex(null).length, 0);

var story = WikiStories.normalizeStory({
  slug: "newer-video",
  videoTitle: "Example title",
  channel: "Example Channel",
  lessons: [
    { n: 2, title: "Second", lesson: "Takeaway two", story: "Body two", audio: "wiki-stories-audio/newer-video/2.mp3" },
    { n: 1, title: "First", lesson: "Takeaway one", story: "Body one", phraseToSteal: "Keep this line." },
    { n: 1, title: "Duplicate" },
  ],
}, "newer-video");
assert.strictEqual(story.lessons.length, 2);
assert.strictEqual(story.lessons[0].n, 1);
assert.strictEqual(story.lessons[0].audio, "wiki-stories-audio/newer-video/1.mp3");
assert.strictEqual(story.lessons[0].phraseToSteal, "Keep this line.");

var catalog = {
  sections: [
    { id: "agents", title: "AI stack & agents", color: "#9a8cff" },
    { id: "relationships", title: "Communication & relationships", color: "#e99dff" },
    { id: "other", title: "Other", color: "#9a948a" },
  ],
  videos: [
    {
      slug: "newer-video",
      video_id: "bbb",
      title: "Catalog title",
      creator: "example-coach",
      section: "relationships",
      tags: ["public-speaking", "web-development", "always-ingest"],
      keywords: ["web development", "frameworks", "always ingest"],
      concepts: [{ slug: "prep-framework", title: "PREP framework" }],
    },
    {
      slug: "other-slug",
      video_id: "aaa",
      title: "Joined by video id",
      creator: "example-builder",
      section: "other",
      tags: ["ai-engineering", "evals"],
      keywords: ["ai coding"],
      concepts: [],
    },
    {
      slug: "plain-other",
      video_id: "zzz",
      title: "Stays other",
      creator: "example-notes",
      section: "other",
      tags: ["podcast"],
      keywords: ["walking notes"],
      concepts: [],
    },
  ],
};

var groups = StoriesCore.joinStories([
  { slug: "newer-video", videoId: "bbb", generatedAt: "2026-12-26T10:00:00+00:00", lessons: 3 },
  { slug: "missing-slug", videoId: "aaa", generatedAt: "2026-12-20T10:00:00+00:00", lessons: 2 },
  { slug: "plain-other", videoId: "zzz", generatedAt: "2026-12-19T10:00:00+00:00", lessons: 1 },
  { slug: "no-catalog", videoId: "none", generatedAt: "2026-12-18T10:00:00+00:00", lessons: 1 },
], catalog);

assert.strictEqual(groups[0].title, "Catalog title");
assert.strictEqual(groups[0].section, "relationships");
assert.strictEqual(groups[1].title, "Joined by video id");
assert.strictEqual(groups[1].section, "agents", "other + agent tags should fall back to agents");
assert.strictEqual(groups[2].section, "other");
assert.strictEqual(groups[3].section, "other");
assert.strictEqual(groups[3].catalogHit, false);

var keys = groups[0].keywords.map(function (kw) { return kw.key; });
assert.ok(keys.indexOf("web development") !== -1);
assert.strictEqual(keys.filter(function (key) { return key === "web development"; }).length, 1);
assert.ok(keys.indexOf("prep framework") !== -1);
assert.strictEqual(keys.indexOf("always ingest"), -1);
assert.ok(StoriesCore.isHiddenKeyword("always-ingest"));
assert.ok(StoriesCore.isHiddenKeyword("always ingest"));

assert.strictEqual(StoriesCore.filterStories(groups, { category: "all" }).length, 4);
assert.deepStrictEqual(
  StoriesCore.filterStories(groups, { category: "relationships" }).map(function (g) { return g.slug; }),
  ["newer-video"]
);
assert.deepStrictEqual(
  StoriesCore.filterStories(groups, { category: "agents" }).map(function (g) { return g.slug; }),
  ["missing-slug"]
);
assert.deepStrictEqual(
  StoriesCore.filterStories(groups, { category: "relationships", keyword: "web-development" }).map(function (g) { return g.slug; }),
  ["newer-video"]
);
assert.strictEqual(StoriesCore.filterStories(groups, { category: "agents", keyword: "web development" }).length, 0);
assert.deepStrictEqual(
  StoriesCore.filterStories(groups, { category: "all", keyword: "ai coding" }).map(function (g) { return g.slug; }),
  ["missing-slug"]
);

var noCatalog = StoriesCore.joinStories(index, null);
assert.strictEqual(noCatalog.length, 2);
assert.strictEqual(noCatalog[0].title, "newer-video");

var counts = StoriesCore.categoryCounts(groups, StoriesCore.sectionList(catalog));
assert.strictEqual(counts.all, 4);
assert.strictEqual(counts.relationships, 1);
assert.strictEqual(counts.agents, 1);
assert.deepStrictEqual(
  StoriesCore.orderedSections(StoriesCore.sectionList(catalog), counts).map(function (section) { return section.id; }),
  ["relationships", "agents", "other"]
);

var compact = StoriesCore.compactKeywords([
  { key: "a", label: "a" },
  { key: "b", label: "b" },
  { key: "c", label: "c" },
  { key: "d", label: "d" },
  { key: "frameworks", label: "frameworks" },
], "frameworks", false);
assert.deepStrictEqual(compact.shown.map(function (kw) { return kw.key; }), ["a", "b", "frameworks"]);
assert.strictEqual(compact.hidden, 2);
assert.strictEqual(StoriesCore.compactKeywords(compact.shown.concat([{ key: "d", label: "d" }, { key: "frameworks", label: "frameworks" }]), "", true).shown.length, 5);

var kwCounts = StoriesCore.keywordCounts(StoriesCore.filterStories(groups, { category: "relationships" }), "web");
assert.strictEqual(kwCounts[0].key, "web development");

var order = StoriesCore.autoplayOrder(
  StoriesCore.filterStories(groups, { category: "all", keyword: "" }),
  { "newer-video": story }
);
assert.deepStrictEqual(order.slice(0, 3), ["newer-video#1", "newer-video#2", "missing-slug#1"]);
assert.strictEqual(StoriesCore.nextAutoplayKey(order, "newer-video#2", {}), "missing-slug#1");
assert.strictEqual(WikiStories.nextKey(order, "newer-video#1", { "newer-video#2": "missing" }), "missing-slug#1");
assert.strictEqual(StoriesCore.neighborKey(order, "newer-video#2", 1, {}), "missing-slug#1");
assert.strictEqual(StoriesCore.neighborKey(order, "newer-video#2", -1, {}), "newer-video#1");
assert.strictEqual(StoriesCore.neighborKey(order, "newer-video#1", -1, {}), null);
assert.strictEqual(StoriesCore.neighborKey(order, "newer-video#1", 1, { "newer-video#2": "missing" }), "missing-slug#1");
assert.strictEqual(StoriesCore.cycleReaderSize("sm"), "md");
assert.strictEqual(StoriesCore.cycleReaderSize("lg"), "sm");
assert.strictEqual(StoriesCore.normalizeReaderSize("nope"), "md");
assert.strictEqual(StoriesCore.normalizeReaderSpeed(1.25), 1.25);
assert.strictEqual(StoriesCore.normalizeReaderSpeed(2), 1);
assert.deepStrictEqual(StoriesCore.splitParagraphs("One.\n\nTwo.\nStill two."), ["One.", "Two.\nStill two."]);
assert.deepStrictEqual(StoriesCore.readerFields(story.lessons[0]), {
  keyLine: "Takeaway one",
  lesson: "",
  paragraphs: ["Body one"],
  phraseToSteal: "Keep this line.",
  story: "Body one",
  cues: [],
});
assert.deepStrictEqual(
  StoriesCore.readerFields({ takeaway: "Key line", lesson: "Longer lesson note", story: "Para one.\n\nPara two.", phraseToSteal: "" }),
  { keyLine: "Key line", lesson: "Longer lesson note", paragraphs: ["Para one.", "Para two."], phraseToSteal: "", story: "Para one.\n\nPara two.", cues: [] }
);
assert.deepStrictEqual(StoriesCore.readerMeta(story, story.lessons[0]), {
  title: "First",
  meta: "Lesson 1 · Example title",
  n: 1,
  videoTitle: "Example title",
});

var ended = WikiStories.reduce(WikiStories.initialState(), { type: "press", key: "newer-video#1", duration: 8 });
ended = WikiStories.reduce(ended, { type: "playing", key: "newer-video#1", duration: 8 });
ended = WikiStories.reduce(ended, { type: "ended", key: "newer-video#1", order: order, autoplay: true });
assert.strictEqual(ended.current, "newer-video#2");
ended = WikiStories.reduce(ended, { type: "ended", key: "newer-video#2", order: order, autoplay: true });
assert.strictEqual(ended.current, "missing-slug#1");
var stopped = WikiStories.reduce(ended, { type: "ended", key: "missing-slug#1", order: ["missing-slug#1"], autoplay: true });
assert.strictEqual(stopped.current, null);

var filteredOrder = StoriesCore.autoplayOrder(
  StoriesCore.filterStories(groups, { category: "relationships", keyword: "frameworks" }),
  { "newer-video": story }
);
assert.deepStrictEqual(filteredOrder, ["newer-video#1", "newer-video#2"]);

var pathPack = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "path.json"), "utf8"));
var scriptsPack = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "scripts.json"), "utf8"));
var linked = StoriesCore.linkedScriptIds(pathPack);
scriptsPack.scripts.forEach(function (script) {
  assert.ok(linked.indexOf(script.id) !== -1, "script " + script.id + " needs a path lesson entry");
});
assert.strictEqual(StoriesCore.lessonHashForScript(pathPack, "vocal-pauses-white-space"), "#speak/lesson/voice-foundations");
assert.strictEqual(StoriesCore.lessonHashForScript(pathPack, "ref-captain-talk-pt"), "#speak/lesson/audience-ladder");
assert.strictEqual(StoriesCore.scriptCloseHash("#speak/lesson/voice-foundations"), "#speak/lesson/voice-foundations");
assert.strictEqual(StoriesCore.scriptCloseHash(""), "#speak");
assert.deepStrictEqual(Scripts.parseRoute("#scripts/vocal-pauses-white-space"), {
  mode: "script",
  view: "reader",
  slug: "",
  scriptId: "vocal-pauses-white-space",
});

var pathUi = fs.readFileSync(path.join(__dirname, "path-ui.js"), "utf8");
assert.ok(pathUi.indexOf('href="#scripts/') !== -1);
assert.ok(pathUi.indexOf("speaking-script-return") !== -1);
assert.ok(pathUi.indexOf("WikiStoriesView.stop") !== -1);

var appJs = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
assert.ok(appJs.indexOf("closeScriptToLesson") !== -1);
assert.ok(appJs.indexOf("#scripts/") !== -1);
assert.strictEqual(appJs.indexOf("scripts-list"), -1);

var mockSrc = fs.readFileSync(path.join(__dirname, "mock-stories.js"), "utf8");
assert.ok(mockSrc.indexOf("example-pause-meeting") !== -1);
assert.strictEqual(mockSrc.indexOf("progress-sync"), -1);
assert.ok(mockSrc.indexOf("always-ingest") !== -1);

var viewSrc = fs.readFileSync(path.join(__dirname, "stories-view.js"), "utf8");
assert.ok(viewSrc.indexOf("renderKeywordPicks") !== -1);
assert.ok(viewSrc.indexOf("scrollFilteredTop") !== -1);
assert.ok(viewSrc.indexOf("st-switch") !== -1);
assert.ok(viewSrc.indexOf("openReader") !== -1);
assert.ok(viewSrc.indexOf("story-reader") !== -1);
assert.ok(viewSrc.indexOf("Escape") !== -1);
assert.ok(viewSrc.indexOf("readerScrollY") !== -1);
assert.ok(viewSrc.indexOf("neighborKey") !== -1);
assert.ok(viewSrc.indexOf("speaking-stories-reader-size-v1") !== -1 || viewSrc.indexOf("READER_SIZE_KEY") !== -1);
assert.strictEqual(viewSrc.indexOf("st-lesson-body"), -1);
assert.strictEqual(viewSrc.indexOf("input.focus()"), -1);

var appHtml = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
assert.ok(appHtml.indexOf('id="stories-kw-input"') !== -1);
assert.ok(appHtml.indexOf("stories-core.js?v=4") !== -1);
assert.ok(appHtml.indexOf("delivery-cues.js?v=1") !== -1);
assert.ok(viewSrc.indexOf("DeliveryCues") !== -1);
assert.ok(viewSrc.indexOf("st-cue-legend") !== -1);
assert.ok(viewSrc.indexOf("plainStoryText") !== -1);
assert.ok(viewSrc.indexOf("scaleFromPinch") !== -1);
assert.ok(viewSrc.indexOf("touch-action") === -1);
assert.ok(viewSrc.indexOf("Connect sync") !== -1);
assert.ok(viewSrc.indexOf("The token is stored only in this browser and shared by all your apps on this site.") !== -1);
assert.strictEqual(viewSrc.indexOf("all his apps"), -1);
assert.ok(viewSrc.indexOf("st-connect-token") !== -1);
assert.ok(viewSrc.indexOf('type="password"') !== -1);
assert.ok(viewSrc.indexOf("That token can't read progress-sync") !== -1);
assert.ok(viewSrc.indexOf("writeConfig") !== -1);
assert.strictEqual(viewSrc.indexOf("Stories need the sync token."), -1);
assert.strictEqual(viewSrc.indexOf("console.log"), -1);
assert.ok(appHtml.indexOf("app.css?v=15") !== -1);
assert.ok(appHtml.indexOf("stories-view.js?v=6") !== -1);
assert.ok(appHtml.indexOf("/dong-ui/gh-sync.js?v=4") !== -1);
assert.ok(appHtml.indexOf("speaking-app.js?v=11") !== -1);
assert.strictEqual(appHtml.indexOf("dong-theme-toggle"), -1);
assert.strictEqual(appHtml.indexOf("← Hub"), -1);

console.log("stories.test.js ok");
