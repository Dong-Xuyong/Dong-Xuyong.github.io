var assert = require("assert");
var fs = require("fs");
var path = require("path");
var Markdown = require("./markdown.js");
var Notes = require("./app.js");

function memory() {
  var data = {};
  return {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem: function (key, value) {
      data[key] = String(value);
    },
    dump: function () {
      return data;
    },
  };
}

// Headings, emphasis, links.
var heads = Markdown.render("# One\n\n## Two\n\n### Three\n");
assert.ok(heads.indexOf("<h1>One</h1>") !== -1);
assert.ok(heads.indexOf("<h2>Two</h2>") !== -1);
assert.ok(heads.indexOf("<h3>Three</h3>") !== -1);

var emph = Markdown.render("**bold** and *italic* and ~~gone~~ and `code`");
assert.ok(emph.indexOf("<strong>bold</strong>") !== -1);
assert.ok(emph.indexOf("<em>italic</em>") !== -1);
assert.ok(emph.indexOf("<del>gone</del>") !== -1);
assert.ok(emph.indexOf("<code>code</code>") !== -1);

var coded = Markdown.render("Use `**not bold**` here");
assert.ok(coded.indexOf("<code>**not bold**</code>") !== -1);
assert.strictEqual(coded.indexOf("<strong>"), -1);

var links = Markdown.render("[Journal](https://dong-xuyong.github.io/journal/)\n\nSee https://example.com/path.");
assert.ok(links.indexOf('href="https://dong-xuyong.github.io/journal/"') !== -1);
assert.ok(links.indexOf('href="https://example.com/path"') !== -1);
assert.ok(links.indexOf('target="_blank"') !== -1);
assert.ok(links.indexOf('rel="noopener noreferrer"') !== -1);
assert.ok(links.indexOf(">Journal</a>") !== -1);
assert.ok(links.indexOf("https://example.com/path</a>.") !== -1 || links.indexOf("https://example.com/path</a>") !== -1);

// Lists, tasks, nesting.
var nested = Markdown.render("- a\n  - b\n");
assert.strictEqual((nested.match(/<ul>/g) || []).length, 2);
assert.ok(nested.indexOf(">a</") !== -1 || nested.indexOf(">a<") !== -1 || nested.indexOf("a") !== -1);
assert.ok(Markdown.render("1. one\n2. two\n").indexOf("<ol>") !== -1);

var tasks = Markdown.render("- [ ] Write\n- [x] Done\n  - [ ] Nested\n");
assert.ok(tasks.indexOf('data-task="0" aria-pressed="false"') !== -1);
assert.ok(tasks.indexOf('data-task="1" aria-pressed="true"') !== -1);
assert.ok(tasks.indexOf('data-task="2" aria-pressed="false"') !== -1);
assert.ok(tasks.indexOf("is-done") !== -1);
assert.ok(tasks.indexOf('class="task-li"') !== -1);

var overridden = Markdown.render("- [ ] Write\n- [x] Done", { checks: { 0: true, 1: false } });
assert.ok(overridden.indexOf('data-task="0" aria-pressed="true"') !== -1);
assert.ok(overridden.indexOf('data-task="1" aria-pressed="false"') !== -1);

// XSS: raw HTML and javascript URLs never become markup.
var evil = Markdown.render('# <script>alert(1)</script>\n\n[click](javascript:alert(1))\n\n<img src=x onerror="alert(1)">\n\n[ok](https://example.com/?q="><script>)\n');
assert.strictEqual(evil.indexOf("<script"), -1);
assert.strictEqual(evil.indexOf("<img"), -1);
assert.strictEqual(evil.indexOf("javascript:"), -1);
assert.ok(evil.indexOf("&lt;script&gt;") !== -1);
assert.ok(evil.indexOf("&lt;img") !== -1);
assert.ok(evil.indexOf(">click<") !== -1 || evil.indexOf(">click</") !== -1 || evil.indexOf("click") !== -1);
assert.strictEqual(Markdown.sanitizeUrl("javascript:alert(1)"), "");
assert.strictEqual(Markdown.sanitizeUrl("https://example.com"), "https://example.com");

// Quote, rule, fence, table.
var block = Markdown.render("> a *quote*\n\n---\n\n```js\nconst n = 1 < 2;\n```\n\n| A | B |\n| --- | --- |\n| **1** | 2 |\n\n~~no~~ and `x < y`\n");
assert.ok(block.indexOf("<blockquote>") !== -1);
assert.ok(block.indexOf("<em>quote</em>") !== -1);
assert.ok(block.indexOf("<hr>") !== -1);
assert.ok(block.indexOf('<pre><code class="language-js">') !== -1);
assert.ok(block.indexOf("1 &lt; 2") !== -1);
assert.ok(block.indexOf("<table>") !== -1);
assert.ok(block.indexOf("<th>") !== -1);
assert.ok(block.indexOf("<td>") !== -1);
assert.ok(block.indexOf("<strong>1</strong>") !== -1);
assert.ok(block.indexOf("<del>no</del>") !== -1);
assert.ok(block.indexOf("<code>x &lt; y</code>") !== -1);

// Lisbon timestamps.
assert.strictEqual(
  Notes.formatUpdated("2026-12-17T03:32:00+00:00", new Date("2026-12-17T15:32:00Z")),
  "Updated 17 Dec, 03:32 PT · 12h ago"
);
assert.strictEqual(
  Notes.formatUpdated("2026-07-17T03:32:00+00:00", new Date("2026-07-17T03:32:30Z")),
  "Updated 17 Jul, 04:32 PT · just now"
);
assert.strictEqual(
  Notes.formatUpdated("2026-12-15T07:30:00+00:00", new Date("2026-12-17T07:30:00Z")),
  "Updated 15 Dec, 07:30 PT · 2d ago"
);
assert.strictEqual(Notes.formatUpdated("not-a-date", new Date("2026-12-17T15:32:00Z")), "Updated —");
assert.strictEqual(Notes.freshness("2026-12-17T12:00:00Z", new Date("2026-12-17T15:00:00Z")).id, "fresh");
assert.strictEqual(Notes.freshness("2026-12-17T03:32:00Z", new Date("2026-12-17T15:32:00Z")).id, "today");
assert.strictEqual(Notes.freshness("2026-12-15T15:32:00Z", new Date("2026-12-17T15:32:00Z")).id, "recent");
assert.strictEqual(Notes.freshness("2026-12-14T03:32:00Z", new Date("2026-12-17T15:32:00Z")).id, "older");
assert.strictEqual(Notes.freshness("nope", new Date("2026-12-17T15:32:00Z")).label, "");

// Checklist persistence is keyed by id and updatedAt.
var store = memory();
var hoje = { id: "hoje", updatedAt: "2026-12-17T03:32:00+00:00" };
var later = { id: "hoje", updatedAt: "2026-12-18T03:32:00+00:00" };
Notes.saveChecks(hoje, { 0: true, 1: false, junk: true }, store);
assert.deepStrictEqual(Notes.loadChecks(hoje, store), { 0: true, 1: false });
assert.deepStrictEqual(Notes.loadChecks(later, store), {});
var savedKey = Object.keys(store.dump())[0];
assert.ok(savedKey.indexOf("hoje") !== -1);
assert.ok(savedKey.indexOf("2026-12-17T03:32:00+00:00") !== -1);
assert.strictEqual(Notes.checkKey(hoje), savedKey);
var toggled = Notes.toggleTask({ 0: true, 1: false }, 0);
assert.deepStrictEqual(toggled, { 0: false, 1: false });
assert.strictEqual(Notes.loadChecks(hoje, store)["0"], true);

// File order is the swipe order. Deep links read the hash, then ?note=.
var demo = Notes.demoFile();
assert.deepStrictEqual(demo.notes.map(function (note) { return note.id; }), [
  "hoje",
  "fim-do-dia",
  "review-falar",
  "habitos",
  "ai-news",
  "tracking",
]);
var messy = Notes.normalizeNotes({
  updatedAt: "2026-12-17T00:00:00Z",
  notes: [
    { id: "b", markdown: "second", updatedAt: "2026-12-01T00:00:00Z" },
    { id: "  ", markdown: "skip" },
    { id: "a", markdown: "first", updatedAt: "2026-12-17T00:00:00Z" },
    { markdown: "missing id" },
    { id: "c", markdown: 3 },
  ],
});
assert.deepStrictEqual(messy.map(function (note) { return note.id; }), ["b", "a"]);
assert.strictEqual(Notes.indexOfNote(demo.notes, "ai-news"), 4);
assert.strictEqual(Notes.indexOfNote(demo.notes, "missing"), -1);
assert.strictEqual(Notes.noteIdFromLocation("?demo=1&note=habitos", ""), "habitos");
assert.strictEqual(Notes.noteIdFromLocation("?demo=1", "#ai-news"), "ai-news");
assert.strictEqual(Notes.noteIdFromLocation("?note=hoje", "#ai-news"), "ai-news");
assert.strictEqual(Notes.isDemo("?demo=1&note=habitos"), true);
assert.strictEqual(Notes.isDemo("?note=habitos"), false);

var hojeHtml = Markdown.render(demo.notes[0].markdown);
assert.ok(hojeHtml.indexOf("<h2>") !== -1);
assert.ok(hojeHtml.indexOf('data-task="0"') !== -1);
assert.ok(hojeHtml.indexOf('href="https://dong-xuyong.github.io/journal/"') !== -1);
assert.ok(Markdown.render(demo.notes[3].markdown).indexOf("<table>") !== -1);
assert.ok(Markdown.render(demo.notes[2].markdown).indexOf("<ul>") !== -1);
assert.ok((Markdown.render(demo.notes[2].markdown).match(/<ul>/g) || []).length >= 2);

assert.deepStrictEqual(Notes.atEdges({ scrollTop: 0, clientHeight: 100, scrollHeight: 100 }), { top: true, bottom: true });
assert.strictEqual(Notes.atEdges({ scrollTop: 10, clientHeight: 100, scrollHeight: 300 }).top, false);
assert.strictEqual(Notes.atEdges({ scrollTop: 200, clientHeight: 100, scrollHeight: 300 }).bottom, true);

var css = fs.readFileSync(path.join(__dirname, "app.css"), "utf8");
var appSrc = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
var page = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
assert.ok(css.indexOf("scroll-snap-type: y mandatory") !== -1);
assert.ok(css.indexOf("100dvh") !== -1);
assert.ok(css.indexOf("line-through") !== -1);
assert.ok(appSrc.indexOf("fetchJson") !== -1);
assert.ok(appSrc.indexOf('"notes"') !== -1);
assert.ok(page.indexOf("/dong-ui/gh-sync.js") !== -1);
assert.ok(page.indexOf("markdown.js") !== -1);

// Enhanced Markdown: h4, horizontal-scroll tables with alignment, underscore emphasis, plain text excerpt.
assert.ok(Markdown.render("#### Section Four\n").indexOf("<h4>Section Four</h4>") !== -1);
var richTable = Markdown.render("| Col A | Col B |\n| :---: | ---: |\n| 1 | 2 |\n");
assert.ok(richTable.indexOf('<div class="md-table-wrap"><table>') !== -1);
assert.ok(richTable.indexOf('class="align-center"') !== -1);
assert.ok(richTable.indexOf('class="align-right"') !== -1);
var under = Markdown.render("keep snake_case_name and _italic_ and __bold__ and ***both***");
assert.ok(under.indexOf("snake_case_name") !== -1);
assert.ok(under.indexOf("<em>italic</em>") !== -1);
assert.ok(under.indexOf("<strong>bold</strong>") !== -1);
assert.ok(under.indexOf("<strong><em>both</em></strong>") !== -1);
assert.ok(Markdown.toPlainText("## Title\n\n- [x] **Done** item with [link](https://example.com)").indexOf("Title · Done item with link") !== -1);

// Categories, instant search, and checklist progress.
var normalizedDemo = Notes.normalizeNotes(demo);
var cats = Notes.extractCategories(normalizedDemo);
assert.strictEqual(cats.length, 6);
assert.strictEqual(cats[0].id, "daily");
assert.strictEqual(Notes.filterNotes(normalizedDemo, "", "habits").length, 1);
assert.strictEqual(Notes.filterNotes(normalizedDemo, "proteína", "all").length, 2);
assert.strictEqual(Notes.filterNotes(normalizedDemo, "harness", "reading").length, 1);
assert.strictEqual(Notes.filterNotes(normalizedDemo, "harness", "habits").length, 0);
assert.deepStrictEqual(Notes.taskStats(normalizedDemo[0], {}), { done: 1, total: 3 });
assert.deepStrictEqual(Notes.taskStats(normalizedDemo[0], { 0: true }), { done: 2, total: 3 });
assert.ok(Notes.excerptOf(normalizedDemo[0].markdown, 40).length <= 40);

// Shared dong-ui chrome and Hub-only theme toggle invariant.
assert.ok(page.indexOf('class="dong-topbar nav-glass') !== -1);
assert.ok(page.indexOf('<h1 class="dong-topbar__title"><a href="/" aria-label="Back to Hub"') !== -1);
assert.ok(page.indexOf(">Notes</a>") !== -1);
assert.strictEqual(page.indexOf("← Hub"), -1);
assert.strictEqual(page.indexOf("dong-topbar__back"), -1);
assert.ok(page.indexOf("../dong-ui/theme.css") !== -1);
assert.ok(page.indexOf("../dong-ui/theme.js") !== -1);
assert.strictEqual(page.indexOf("data-dong-theme-toggle"), -1);
assert.strictEqual(page.indexOf("dong-theme-toggle"), -1);
assert.ok(page.indexOf('id="mode-feed"') !== -1);
assert.ok(page.indexOf('id="mode-list"') !== -1);
assert.ok(page.indexOf('id="search-toggle"') !== -1);
assert.ok(page.indexOf('id="refresh"') !== -1);
assert.ok(page.indexOf('id="search-input"') !== -1);

console.log("notes.test.js: ok");
