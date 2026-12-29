var assert = require("assert");
var Hub = require("./hub.js");

var today = "2026-10-16";

function itemById(items, id) {
  var i;
  for (i = 0; i < items.length; i++) {
    if (items[i].id === id) return items[i];
  }
  return null;
}

function baseSources() {
  return {
    journal: { entries: {} },
    nutrition: { days: {} },
    streetlifting: { sessions: {} },
    wiki: null,
    chinese: null,
    piano: null,
    referee: { games: [] },
    speakingRaw: null,
  };
}

// 1. Date distance still feeds the referee tile. Pendentes helpers are gone.
assert.strictEqual(Hub.daysLeft(today, "2026-10-19"), 3);
assert.strictEqual(Hub.daysLeft(today, "2026-10-14"), -2);
assert.strictEqual(Hub.daysLeft(today, "soon"), null);
assert.strictEqual(Hub.MISSIONS, undefined);
assert.strictEqual(Hub.activeMissions, undefined);
assert.strictEqual(Hub.countdown, undefined);
assert.strictEqual(Hub.crewMissions, undefined);
assert.strictEqual(Hub.missionHeadline, undefined);
assert.strictEqual(Hub.missionUrgent, undefined);

// 3. Habits no longer double count.
assert.strictEqual(Hub.habitsLeft(null, today), 4);
assert.strictEqual(Hub.habitsLeft({
  habitDefs: [
    { id: "thesis" },
    { id: "training" },
    { id: "food_logged" },
    { id: "speaking" },
    { id: "weigh_in" },
  ],
}, today), 2);
assert.strictEqual(Hub.habitsLeft({
  habitDefs: [
    { id: "thesis" },
    { id: "training" },
    { id: "food_logged" },
    { id: "speaking" },
    { id: "weigh_in" },
  ],
  entries: {
    "2026-10-16": {
      habits: { thesis: true, training: false, speaking: true },
    },
  },
}, today), 1);

// 4. Food left only after the first meal.
assert.strictEqual(itemById(Hub.missingItems(baseSources(), today, 12).items, "food"), null);
var withMeal = baseSources();
withMeal.nutrition = {
  days: {
    "2026-10-16": {
      dayType: "training",
      meals: {
        lunch: [{ name: "rice", kcal: 400, protein: 20, carbs: 50, fat: 10 }],
      },
    },
  },
};
var food = itemById(Hub.missingItems(withMeal, today, 12).items, "food");
assert.ok(food);
assert.strictEqual(food.label, "Food left");

// 5. No training row on rest days.
var rest = baseSources();
rest.nutrition = { days: { "2026-10-16": { dayType: "rest" } } };
assert.strictEqual(itemById(Hub.missingItems(rest, today, 12).items, "training"), null);
var trainDay = baseSources();
trainDay.nutrition = { days: { "2026-10-16": { dayType: "training" } } };
assert.ok(itemById(Hub.missingItems(trainDay, today, 12).items, "training"));
var missingNutrition = baseSources();
missingNutrition.nutrition = null;
assert.ok(itemById(Hub.missingItems(missingNutrition, today, 12).items, "training"));

// 6. Speaking counts the Journal habit.
var spoken = baseSources();
spoken.journal = {
  entries: {
    "2026-10-16": { habits: { speaking: true } },
  },
};
assert.strictEqual(itemById(Hub.missingItems(spoken, today, 19).items, "speaking"), null);
assert.ok(itemById(Hub.missingItems(baseSources(), today, 19).items, "speaking"));
assert.strictEqual(Hub.speakingStatus(baseSources(), today).action, "Go");
assert.strictEqual(Hub.speakingStatus(baseSources(), today).badge, "open");

// 6b. Speaking practice reads the speaking-analysis session and practice logs.
var practiced = baseSources();
practiced.speakingPractice = [
  { date: "2026-10-16", title: "RAG eval", done: true },
  { date: "2026-10-15", title: "Sunday", focus: "No like" },
];
assert.strictEqual(Hub.speakingStatus(practiced, today).done, true);
assert.strictEqual(Hub.speakingStatus(practiced, today).action, "✓");
assert.strictEqual(Hub.speakingStatus(practiced, today).badge, "✓");
assert.strictEqual(itemById(Hub.missingItems(practiced, today, 19).items, "speaking"), null);
assert.strictEqual(Hub.missingItems(practiced, today, 19).speakingDone, true);
assert.strictEqual(Hub.missingItems(practiced, today, 19).unknown, false);
var promptOnly = baseSources();
promptOnly.speakingPractice = [{ date: "2026-10-16", title: "Prompt" }];
assert.strictEqual(Hub.speakingStatus(promptOnly, today).done, false);
assert.ok(itemById(Hub.missingItems(promptOnly, today, 19).items, "speaking"));
var catalogToday = baseSources();
catalogToday.speakingCatalog = {
  sessions: [{ slug: "today", date: "2026-10-16", title: "Drive rep" }],
};
assert.strictEqual(Hub.speakingStatus(catalogToday, today).done, true);
assert.strictEqual(itemById(Hub.missingItems(catalogToday, today, 19).items, "speaking"), null);
var catalogOld = baseSources();
catalogOld.speakingCatalog = {
  sessions: [{ slug: "old", date: "2026-10-14", title: "Thesis" }],
};
assert.strictEqual(Hub.speakingStatus(catalogOld, today).done, false);
var catalogArray = baseSources();
catalogArray.speakingCatalog = [{ date: "2026-10-16", slug: "bare" }];
assert.strictEqual(Hub.speakingStatus(catalogArray, today).done, true);
var repsObject = baseSources();
repsObject.speakingPractice = { reps: [{ date: "2026-10-16", done: true }] };
assert.strictEqual(Hub.speakingStatus(repsObject, today).done, true);
assert.strictEqual(Hub.speakingStatus(repsObject, today).action, "✓");
var notProgressSync = baseSources();
notProgressSync.speaking = { sessions: { "2026-10-16": { minutes: 2 } } };
notProgressSync.speakingRaw = JSON.stringify({ checkins: ["2026-10-16"] });
assert.strictEqual(Hub.speakingStatus(notProgressSync, today).done, false);
var broken = baseSources();
broken.speakingCatalog = "{";
broken.speakingPractice = { done: true };
assert.strictEqual(Hub.speakingStatus(broken, today).done, false);
assert.strictEqual(Hub.missingItems(broken, today, 19).unknown, false);
assert.ok(itemById(Hub.missingItems(broken, today, 19).items, "speaking"));
var marked = baseSources();
marked.speakingMark = true;
assert.strictEqual(Hub.speakingStatus(marked, today).done, true);

// 7. Evening journal from 18:00.
assert.strictEqual(itemById(Hub.missingItems(baseSources(), today, 9).items, "evening"), null);
assert.ok(itemById(Hub.missingItems(baseSources(), today, 18).items, "evening"));
assert.ok(itemById(Hub.missingItems(baseSources(), today, 19).items, "evening"));
assert.ok(itemById(Hub.missingItems(baseSources(), today).items, "evening"));
assert.strictEqual(Hub.lisbonHour(new Date("2026-10-16T17:30:00Z")), 18);
assert.strictEqual(Hub.lisbonHour(new Date("2026-01-15T00:00:00Z")), 0);

// 8. No past games.
assert.strictEqual(Hub.nextGameItem({
  games: [
    { date: "2026-10-10", home: "A", away: "B", time: "15:00", status: "upcoming" },
    { date: "2026-10-12", home: "C", away: "D", time: "18:00", status: "finished" },
  ],
}, today), null);
var next = Hub.nextGameItem({
  games: [
    { date: "2026-10-20", home: "Late", away: "Side", time: "20:00", status: "upcoming" },
    { date: "2026-10-17", home: "Soon", away: "Team", time: "16:00", status: "upcoming" },
    { date: "2026-10-10", home: "Old", away: "Club", time: "15:00", status: "upcoming" },
  ],
}, today);
assert.ok(next);
assert.ok(next.detail.indexOf("Soon x Team") !== -1);
assert.strictEqual(next.badge, "tomorrow");

// 9. Piano practice opens the log route.
var piano = itemById(Hub.missingItems(baseSources(), today, 12).items, "piano");
assert.ok(piano);
assert.strictEqual(piano.label, "Piano practice");
assert.strictEqual(piano.href, "/piano/#/log");

// 10. Merged Health hrefs.
var merged = Hub.missingItems(baseSources(), today, 20).items;
assert.strictEqual(itemById(merged, "meals").href, "/health/nutrition/#" + today);
assert.strictEqual(itemById(merged, "training").href, "/health/training/");
assert.strictEqual(itemById(Hub.missingItems(withMeal, today, 12).items, "food").href, "/health/nutrition/");
assert.strictEqual(itemById(merged, "speaking").href, "/audio-flashcards/#speak");
assert.strictEqual(itemById(merged, "wiki"), null);

// 11. Greeting from the Lisbon hour.
assert.strictEqual(Hub.greeting(5), "Good morning");
assert.strictEqual(Hub.greeting(11), "Good morning");
assert.strictEqual(Hub.greeting(4), "Good evening");
assert.strictEqual(Hub.greeting(12), "Good afternoon");
assert.strictEqual(Hub.greeting(17), "Good afternoon");
assert.strictEqual(Hub.greeting(18), "Good evening");
assert.strictEqual(Hub.greeting(0), "Good evening");
assert.strictEqual(Hub.greeting(23), "Good evening");

// 12. Focus pick follows the priority, with morning before noon and evening from 18:00.
function fake(id) {
  return { id: id, label: id, href: "/", badge: "open" };
}
var pile = [
  fake("food"),
  fake("evening"),
  fake("habits"),
  fake("piano"),
  fake("speaking"),
  fake("chinese"),
  fake("wiki"),
  fake("meals"),
  fake("training"),
  fake("morning"),
  fake("next-game"),
];
assert.strictEqual(Hub.focusItem(pile, 9).id, "morning");
assert.strictEqual(Hub.focusItem(pile, 11).id, "morning");
assert.strictEqual(Hub.focusItem(pile, 12).id, "training");
assert.strictEqual(Hub.focusItem(pile, 14).id, "training");
assert.strictEqual(Hub.focusItem(pile, 20).id, "training");
assert.strictEqual(Hub.focusItem([fake("morning"), fake("evening"), fake("food")], 20).id, "evening");
assert.strictEqual(Hub.focusItem([fake("morning"), fake("evening"), fake("food")], 14).id, "food");
assert.strictEqual(Hub.focusItem([fake("evening"), fake("food")], 17).id, "food");
assert.strictEqual(Hub.focusItem([fake("morning")], 14), null);
assert.strictEqual(Hub.focusItem([fake("next-game")], 9), null);
assert.strictEqual(Hub.focusItem([], 9), null);
assert.strictEqual(Hub.focusItem(Hub.missingItems(baseSources(), today, 9).items, 9).id, "morning");
assert.strictEqual(Hub.focusItem(Hub.missingItems(baseSources(), today, 14).items, 14).id, "training");
assert.strictEqual(Hub.focusItem(Hub.missingItems(baseSources(), today, 20).items, 20).id, "training");
assert.strictEqual(Hub.focusItem([fake("wiki")], 9), null);
assert.strictEqual(Hub.focusItem([fake("wiki"), fake("meals")], 15).id, "meals");
assert.strictEqual(Hub.focusItem([fake("wiki"), fake("morning")], 9).id, "morning");
assert.strictEqual(Hub.focusItem([fake("wiki"), fake("chinese")], 14).id, "chinese");
assert.strictEqual(Hub.hideDoneCard([fake("wiki")], 9), true);
assert.strictEqual(Hub.hideDoneCard([fake("wiki"), fake("training")], 14), false);
assert.strictEqual(Hub.hideDoneCard([fake("next-game")], 9), false);
assert.strictEqual(Hub.hideDoneCard([], 9), false);

// 13. Alert groups keep area order and drop empty ones.
var grouped = Hub.groupItems(pile);
assert.deepStrictEqual(grouped.map(function (group) { return group.area; }), [
  "Journal",
  "Health",
  "Study",
  "Mandarin",
  "Practice",
  "Referee",
]);
assert.strictEqual(grouped[0].items.length, 3);
assert.deepStrictEqual(Hub.groupItems([fake("wiki"), fake("unknown-app")]).map(function (group) {
  return group.area;
}), ["Study"]);
assert.deepStrictEqual(Hub.groupItems([]), []);
assert.strictEqual(Hub.alertHeadline("Health", 2), "Health · 2 open");
assert.strictEqual(Hub.AREA_OF.training, "Health");
assert.strictEqual(Hub.AREA_OF.chinese, "Mandarin");
assert.strictEqual(Hub.AREA_OF["next-game"], "Referee");

// 14. Leftover area grouping still names Admin then Crew for bundleSummary.
assert.deepStrictEqual(Hub.groupMissions([
  { label: "Admin row", due: "2026-10-28", days: 12, area: "Admin" },
  { label: "Crew row", due: "2026-10-20", days: 4, area: "Crew" },
]).map(function (group) { return group.area; }), ["Admin", "Crew"]);
assert.deepStrictEqual(Hub.groupMissions([
  { label: "Crew row", due: "2026-10-20", days: 4, area: "Crew" },
]).map(function (group) { return group.area; }), ["Crew"]);

// 15. Active applications ignore saved and closed. A missing file is null.
assert.strictEqual(Hub.careerActive(null), null);
assert.strictEqual(Hub.careerActive(undefined), null);
assert.strictEqual(Hub.careerActive({}), null);
assert.strictEqual(Hub.careerActive({ jobs: [] }), 0);
assert.strictEqual(Hub.careerActive({
  jobs: [
    { stage: "saved" },
    { stage: "applied" },
    { stage: "screening" },
    { stage: "interview" },
    { stage: "offer" },
    { stage: "closed" },
    { stage: "nope" },
    null,
  ],
}), 4);

// 16. Tile counts, and a failed career read does not blank the other checks.
var openReport = Hub.missingItems(baseSources(), today, 9);
var openCounts = Hub.tileCounts(baseSources(), openReport, today);
assert.strictEqual(openCounts.journal, "2 left");
assert.strictEqual(openCounts.study, "Cards");
assert.strictEqual(openCounts.health, "Train today");
assert.strictEqual(openCounts.career, "Swipe");
assert.strictEqual(openCounts.mandarin, "Cards");
assert.strictEqual(openCounts.referee, "Matches");
var counted = baseSources();
counted.career = { jobs: [{ stage: "applied" }, { stage: "saved" }, { stage: "closed" }] };
counted.wiki = { cards: { a: { due: "2026-10-16", reps: 1, st: "learning" } } };
counted.referee = { games: [{ date: "2026-10-19", home: "A", away: "B", time: "15:00" }] };
var countedReport = Hub.missingItems(counted, today, 9);
var countedTiles = Hub.tileCounts(counted, countedReport, today);
assert.strictEqual(countedTiles.career, "1 active");
assert.strictEqual(countedTiles.study, "1 left");
assert.strictEqual(countedTiles.referee, "3d");
assert.strictEqual(Hub.tileCounts(withMeal, Hub.missingItems(withMeal, today, 12), today).health, "1650 kcal");
counted.careerError = true;
assert.strictEqual(Hub.tileCounts(counted, countedReport, today).career, "Swipe");
assert.strictEqual(Hub.tileCounts(counted, countedReport, today).journal, "2 left");
var careerFail = baseSources();
careerFail.careerError = true;
assert.strictEqual(Hub.missingItems(careerFail, today, 12).unknown, false);
careerFail.journalError = true;
assert.strictEqual(Hub.missingItems(careerFail, today, 12).unknown, true);

// 17. All apps lists every kept href, hides the two removed apps, and starts collapsed.
var fs = require("fs");
var html = fs.readFileSync(require("path").join(__dirname, "index.html"), "utf8");
var hubSrc = fs.readFileSync(require("path").join(__dirname, "hub.js"), "utf8");
[
  "/wiki-flashcards/",
  "/wiki-flashcards/#/aws",
  "/wiki-flashcards/insights/",
  "/health/",
  "/health/training/",
  "/health/nutrition/",
  "/career/",
  "/audio-flashcards/",
  "/job-hunt/",
  "/Resume/",
  "/journal/",
  "/year-review/",
  "/mirror/",
  "/chinese-library/",
  "/piano/",
  "/thesis/",
  "/compass/",
  "/skills/",
  "/money/",
  "/crew-log/",
  "/referee-games/",
  "/roadmap/",
  "/last30days-archive/",
  "/afbraga-flashcards/",
  "/wiki-library/",
  "/law-wiki/",
  "/notes/",
  "/interview/",
  "/people/",
  "/places/",
  "/life-admin/",
  "/books/",
  "/thesis-sprint/",
  "/closet/",
].forEach(function (href) {
  assert.ok(html.indexOf('href="' + href + '"') !== -1, href);
});
assert.strictEqual(html.indexOf("/summer-outfits-2026/"), -1);
assert.strictEqual(html.indexOf("/gsi-study/"), -1);
["study", "health", "speaking", "mandarin", "referee", "compass", "skills"].forEach(function (name) {
  assert.ok(html.indexOf('data-tile="' + name + '"') !== -1, name);
});
assert.strictEqual(html.indexOf('data-tile="journal"'), -1);
assert.strictEqual(html.indexOf('data-tile="career"'), -1);
assert.strictEqual(html.indexOf('data-tile="aws"'), -1);
assert.ok(html.indexOf('data-tile="study" href="/wiki-flashcards/"') !== -1);
assert.ok(html.indexOf('data-tile="health" href="/health/"') !== -1);
assert.ok(html.indexOf('data-tile="speaking" href="/audio-flashcards/"') !== -1);
assert.strictEqual(html.indexOf('data-tile="audio"'), -1);
assert.strictEqual(html.indexOf("speaking-analysis"), -1);
assert.strictEqual(html.indexOf('data-tile="career" href="/career/"'), -1);
var detailTags = html.match(/<details\b[^>]*>/gi) || [];
assert.ok(detailTags.length >= 1);
detailTags.forEach(function (tag) {
  assert.ok(!/\sopen(\s|=|>)/.test(tag + ">"), tag);
});
assert.strictEqual(hubSrc.indexOf(".open = true"), -1);
assert.strictEqual(hubSrc.indexOf('setAttribute("open"'), -1);
assert.strictEqual(hubSrc.indexOf("setAttribute('open'"), -1);

// 18. Daily-use apps lead the grid: Music, Speaking, Mandarin, Wiki.
var tileOrder = [];
var tileRe = /data-tile="([^"]+)"/g;
var tileMatch;
while ((tileMatch = tileRe.exec(html))) tileOrder.push(tileMatch[1]);
assert.deepStrictEqual(tileOrder, [
  "music",
  "speaking",
  "mandarin",
  "wiki-insights",
  "study",
  "notes",
  "health",
  "swipe-jobs",
  "interview",
  "year-review",
  "skills",
  "compass",
  "referee",
  "people",
  "places",
  "life-admin",
  "books",
  "thesis-sprint",
  "closet",
]);
assert.ok(html.indexOf('data-tile="notes" href="/notes/"') !== -1);
assert.ok(html.indexOf('href="/notes/"><span class="row-emoji" aria-hidden="true">📝</span>Notes</a>') !== -1);
assert.ok(html.indexOf("assets/art/notes.svg") !== -1);
assert.ok(html.indexOf('data-tile="speaking" href="/audio-flashcards/"') !== -1);
assert.ok(html.indexOf('href="/audio-flashcards/"><span class="row-emoji" aria-hidden="true">🎤</span>Speaking</a>') !== -1);
assert.ok(html.indexOf(">Study<") !== -1);
assert.ok(html.indexOf('data-tile="study"') !== -1);
assert.ok(html.indexOf('href="/wiki-flashcards/"><span class="row-emoji" aria-hidden="true">📚</span>Study</a>') !== -1);
assert.strictEqual(html.indexOf('href="/wiki-flashcards/"><span class="row-emoji" aria-hidden="true">📚</span>Cards</a>'), -1);
assert.strictEqual(html.indexOf('data-tile="aws" href="/audio-flashcards/?deck=aws-clf-c02"'), -1);
assert.ok(html.indexOf('href="/audio-flashcards/?deck=aws-clf-c02"><span class="row-emoji" aria-hidden="true">☁️</span>AWS</a>') !== -1);
assert.ok(html.indexOf('href="/wiki-flashcards/#/aws"><span class="row-emoji" aria-hidden="true">📚</span>AWS Study</a>') !== -1);
assert.strictEqual(html.indexOf('href="/wiki-flashcards/#/aws"><span class="row-emoji" aria-hidden="true">📚</span>AWS</a>'), -1);
assert.ok(tileOrder.indexOf("wiki-insights") === 3);
assert.ok(html.indexOf('data-tile="wiki-insights" href="/wiki-flashcards/insights/"') !== -1);
assert.ok(html.indexOf('data-tile="compass" href="/compass/"') !== -1);
assert.ok(html.indexOf("assets/art/compass.webp") !== -1);
assert.ok(html.indexOf('href="/compass/"><span class="row-emoji" aria-hidden="true">🧭</span>Compass</a>') !== -1);
assert.ok(html.indexOf('data-tile="skills" href="/skills/"') !== -1);
assert.ok(html.indexOf('data-tile="swipe-jobs" href="/job-hunt/swipe/"') !== -1);
assert.ok(html.indexOf("assets/art/swipe-jobs.svg") !== -1);
assert.ok(html.indexOf('href="/job-hunt/swipe/"><span class="row-emoji" aria-hidden="true">💼</span>Jobs</a>') !== -1);
assert.ok(html.indexOf('data-tile="year-review" href="/year-review/"') !== -1);
assert.ok(html.indexOf('href="/year-review/"><span class="row-emoji" aria-hidden="true">📅</span>Year Review</a>') !== -1);
assert.ok(html.indexOf("assets/art/year-review.svg") !== -1);
assert.ok(html.indexOf('id="year-review-strip"') !== -1);
assert.ok(html.indexOf('data-tile="interview" href="/interview/"') !== -1);
assert.ok(html.indexOf('href="/interview/"><span class="row-emoji" aria-hidden="true">🧠</span>Interview</a>') !== -1);
assert.ok(html.indexOf("assets/art/interview.svg") !== -1);
assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art/interview.svg")));
assert.ok(html.indexOf('data-tile="people" href="/people/"') !== -1);
assert.ok(html.indexOf('href="/people/"><span class="row-emoji" aria-hidden="true">🤝</span>People</a>') !== -1);
assert.ok(html.indexOf("assets/art/people.svg") !== -1);
assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art/people.svg")));
var reviewStrip = Hub.yearReviewStrip({
  weeks: [{ n: 1, mark: "+" }, { n: 2, mark: "-" }, { n: 3, mark: "x" }],
}, "2026-01-08");
assert.strictEqual(reviewStrip.length, 52);
assert.strictEqual(reviewStrip[0].mark, "+");
assert.strictEqual(reviewStrip[1].mark, "-");
assert.strictEqual(reviewStrip[1].current, true);
assert.strictEqual(reviewStrip[2].mark, "");
assert.ok(html.indexOf("assets/art/skills.webp") !== -1);
assert.ok(html.indexOf('href="/skills/"><span class="row-emoji" aria-hidden="true">🎯</span>Skills</a>') !== -1);
assert.ok(html.indexOf("assets/art/banner.webp") !== -1);
assert.ok(html.indexOf("assets/art/wiki-insights.webp") !== -1);
assert.ok(html.indexOf("assets/art/journal.webp") !== -1);
assert.ok(html.indexOf('width="52"') !== -1);
assert.ok(html.indexOf('height="52"') !== -1);
assert.ok(html.indexOf('loading="lazy"') !== -1);
assert.ok(html.indexOf("styles.css?v=33") !== -1);
var speakingTileAt = html.indexOf('data-tile="speaking"');
var speakingTile = html.slice(speakingTileAt, html.indexOf("</a>", speakingTileAt));
assert.ok(speakingTile.indexOf(">Speaking<") !== -1);
assert.strictEqual(speakingTile.indexOf("Speaking Coach"), -1);
assert.ok(speakingTile.indexOf("tile-count") !== -1);
assert.ok(speakingTile.indexOf(">Practice<") !== -1);
assert.ok(speakingTile.indexOf("assets/art/speaking.webp") !== -1);
assert.ok(html.indexOf("hub.js?v=29") !== -1);
assert.ok(html.indexOf('data-tile="music" href="/music/"') !== -1);
assert.ok(html.indexOf('href="/music/"><span class="row-emoji" aria-hidden="true">🎵</span>Music</a>') !== -1);
assert.ok(html.indexOf("assets/art/music.webp") !== -1);
assert.ok(hubSrc.indexOf("https://dong-xuyong.github.io/speaking-analysis/data/reps.json") !== -1);
assert.ok(hubSrc.indexOf("https://dong-xuyong.github.io/speaking-analysis/data/index.json") !== -1);
assert.ok(hubSrc.indexOf('getItem("speaking-done:" + today) === "1"') !== -1);
assert.ok(hubSrc.indexOf('"t=" + Date.now()') !== -1);
assert.strictEqual(hubSrc.indexOf('["speaking", "speaking"]'), -1);
var css = fs.readFileSync(require("path").join(__dirname, "styles.css"), "utf8");
var palette = JSON.parse(fs.readFileSync(require("path").join(__dirname, "assets/art/palette.json"), "utf8"));
Object.keys(palette).forEach(function (key) {
  assert.ok(css.indexOf("--area-" + key + ": " + palette[key]) !== -1, key);
  assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art", key + ".webp")), key);
});
assert.ok(css.indexOf("object-fit: cover") !== -1);
assert.ok(css.indexOf("object-position: center") !== -1);
function aroundHref(href) {
  var at = html.indexOf('href="' + href + '"');
  assert.ok(at !== -1, href);
  return html.slice(Math.max(0, at - 120), at + href.length + 160);
}
assert.ok(aroundHref("/health/training/").indexOf('data-area="health"') !== -1);
assert.ok(aroundHref("/health/nutrition/").indexOf('data-area="health"') !== -1);
assert.ok(aroundHref("/health/training/").indexOf("💚") !== -1);
assert.ok(aroundHref("/health/nutrition/").indexOf("💚") !== -1);
assert.ok(aroundHref("/job-hunt/").indexOf('data-area="career"') !== -1);
assert.ok(aroundHref("/Resume/").indexOf('data-area="career"') !== -1);
assert.ok(aroundHref("/audio-flashcards/").indexOf('data-area="speaking"') !== -1);
assert.ok(aroundHref("/job-hunt/").indexOf("💼") !== -1);
assert.ok(aroundHref("/Resume/").indexOf("💼") !== -1);
assert.strictEqual(Hub.rowVisual("training").area, "health");
assert.strictEqual(Hub.rowVisual("food").area, "health");
assert.strictEqual(Hub.rowVisual("meals").emoji, Hub.rowVisual("training").emoji);
assert.strictEqual(Hub.rowVisual("speaking").area, "career");
assert.strictEqual(Hub.rowVisual("speaking").emoji, "💼");
assert.strictEqual(Hub.rowVisual({ id: "next-game" }).area, "referee");
assert.strictEqual(Hub.rowVisual({ area: "Crew" }).emoji, "⚓");

// 19. Journal card reads quotes[today].text and falls back with no error copy.
assert.strictEqual(Hub.quoteOfDay(null, today), "");
assert.strictEqual(Hub.quoteOfDay({}, today), "");
assert.strictEqual(Hub.quoteOfDay({ quotes: null }, today), "");
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-16": "plain" } }, today), "");
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-16": { text: "" } } }, today), "");
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-16": { text: "   " } } }, today), "");
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-16": { text: 3 } } }, today), "");
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-15": { text: "Yesterday" } } }, today), "Yesterday");
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-16": { text: "  Stay.\nToday.  " } } }, today), "Stay. Today.");
assert.strictEqual(Hub.journalCardText(null, today), "Journal · write today");
assert.strictEqual(Hub.journalCardText({ quotes: {} }, today), "Journal · write today");
assert.strictEqual(Hub.journalCardText({ quotes: { "2026-10-16": { text: "Stay." } } }, today), "Stay.");
assert.strictEqual(Hub.quoteAuthor(null, today), "");
assert.strictEqual(Hub.quoteAuthor({ quotes: { "2026-10-16": { text: "Stay." } } }, today), "");
assert.strictEqual(Hub.quoteAuthor({ quotes: { "2026-10-16": { text: "Stay.", author: "  Marcus Aurelius  " } } }, today), "Marcus Aurelius");
assert.strictEqual(Hub.quoteAuthor({ quotes: { "2026-10-16": { text: "Stay.", attribution: "Seneca" } } }, today), "Seneca");
var longQuote = "The impediment to action advances action. What stands in the way becomes the way. You have power over your mind, not outside events. Realize this, and you will find strength.";
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-16": { text: longQuote, author: "Marcus Aurelius" } } }, today), longQuote);
assert.strictEqual(Hub.journalCardText({ quotes: { "2026-10-16": { text: longQuote, author: "Marcus Aurelius" } } }, today), longQuote + "\n— Marcus Aurelius");
assert.strictEqual(Hub.journalCardText({ quotes: { "2026-10-16": { text: longQuote + " — Marcus Aurelius", author: "Marcus Aurelius" } } }, today), longQuote + " — Marcus Aurelius");
assert.ok(Hub.journalCardText({ quotes: { "2026-10-16": { text: longQuote, author: "Marcus Aurelius" } } }, today).indexOf("…") === -1);
assert.ok(html.indexOf('id="journal-card"') !== -1);
assert.ok(html.indexOf('class="journal-card"') !== -1);
assert.ok(html.indexOf('data-area="journal"') !== -1);
assert.ok(html.indexOf("Journal · write today") !== -1);
assert.ok(html.indexOf('class="greet"') < html.indexOf('id="journal-card"'));
assert.ok(html.indexOf('id="journal-card"') < html.indexOf("data-dong-theme-toggle"));
assert.ok(html.indexOf('id="journal-card"') < html.indexOf('class="tiles"'));
assert.strictEqual((html.match(/class="journal-card"/g) || []).length, 1);
assert.strictEqual((html.match(/class="greet"/g) || []).length, 1);
var journalCardAt = html.indexOf('id="journal-card"');
var journalCardTag = html.slice(html.lastIndexOf("<", journalCardAt), html.indexOf(">", journalCardAt) + 1);
assert.ok(journalCardTag.indexOf('href="/journal/"') !== -1);
assert.ok(journalCardTag.indexOf('class="journal-card"') !== -1);
var journalCardHtml = html.slice(html.indexOf('id="journal-card"'), html.indexOf('class="tiles"'));
assert.strictEqual(journalCardHtml.indexOf("Journal · write today"), journalCardHtml.lastIndexOf("Journal · write today"));
assert.ok(journalCardHtml.indexOf("error") === -1);
assert.ok(hubSrc.indexOf("event.stopPropagation()") !== -1);

// 20. Wiki due leaves the focus card and stays in the Study group.
var wikiSources = baseSources();
wikiSources.wiki = { cards: { a: { due: "2026-10-16", reps: 1, st: "learning" } } };
var wikiItems = Hub.missingItems(wikiSources, today, 14).items;
var wikiRow = itemById(wikiItems, "wiki");
assert.ok(wikiRow);
assert.strictEqual(wikiRow.label, "Wiki cards: 1 to do");
assert.strictEqual(wikiRow.badge, "1");
assert.strictEqual(wikiRow.href, "/wiki-flashcards/");
assert.strictEqual(Hub.focusItem(wikiItems, 14).id, "training");
assert.strictEqual(Hub.hideDoneCard(wikiItems, 14), false);
var wikiOnly = [wikiRow];
assert.strictEqual(Hub.focusItem(wikiOnly, 14), null);
assert.strictEqual(Hub.hideDoneCard(wikiOnly, 14), true);
var kept = Hub.rowsForAlerts([fake("training"), wikiRow, fake("meals")], "training");
assert.deepStrictEqual(kept.map(function (row) { return row.id; }), ["wiki", "meals"]);
assert.deepStrictEqual(Hub.groupItems(kept).map(function (group) { return group.area; }), ["Health", "Study"]);
assert.strictEqual(Hub.groupItems([wikiRow])[0].area, "Study");
assert.strictEqual(Hub.groupItems([wikiRow])[0].items[0].href, "/wiki-flashcards/");
assert.strictEqual(html.indexOf('id="wiki-due"'), -1);
function cssRule(source, selector) {
  var at = source.indexOf(selector);
  assert.ok(at !== -1, selector);
  return source.slice(at, at + 700);
}
assert.ok(cssRule(css, ".journal-card {").indexOf("min-height: 44px") !== -1);
var quoteRowCss = cssRule(css, ".journal-row {");
assert.ok(quoteRowCss.indexOf("background: transparent") !== -1);
assert.strictEqual(quoteRowCss.indexOf("var(--area-journal) 12%"), -1);
assert.ok(quoteRowCss.indexOf("#f2c98a") !== -1);
function cssBlock(source, selector) {
  var at = source.indexOf(selector);
  assert.ok(at !== -1, selector);
  return source.slice(at, source.indexOf("}", at) + 1);
}
var quoteLineCss = cssBlock(css, ".journal-line {");
assert.strictEqual(quoteLineCss.indexOf("line-clamp"), -1);
assert.strictEqual(quoteLineCss.indexOf("ellipsis"), -1);
assert.strictEqual(quoteLineCss.indexOf("-webkit-box"), -1);
assert.ok(quoteLineCss.indexOf("pre-wrap") !== -1);
assert.ok(cssRule(css, ".alert-group summary,").indexOf(".bundle > summary") !== -1);
assert.ok(cssRule(css, ".alert-group summary,").indexOf("min-height: 44px") !== -1);

// 21. The today-checks sheet and the Pendentes banner are off the home screen.
// bundleSummary still names areas for the old header; the page no longer paints it.
assert.strictEqual(Hub.bundleSummary(
  [{ id: "morning" }, { id: "chinese" }, { id: "next-game" }],
  []
), "3 missing · 📖 Journal, 🏮 Mandarin, ⚽ Referee");
assert.strictEqual(Hub.bundleSummary(
  [{ id: "next-game" }, { id: "habits" }, { id: "evening" }, { id: "chinese" }],
  []
), "4 missing · 📖 Journal, 🏮 Mandarin, ⚽ Referee");
assert.strictEqual(Hub.bundleSummary(
  [{ id: "wiki" }, { id: "training" }, { id: "speaking" }],
  [{ area: "Crew", days: 1 }, { area: "Admin", days: 2 }]
), "5 missing · 💚 Health, 📚 Study, 💼 Practice, 📋 Admin, ⚓ Crew");
assert.strictEqual(Hub.bundleSummary([{ id: "piano" }], []), "1 missing · 🎹 Practice");
assert.strictEqual(Hub.bundleSummary([], []), "0 missing");
assert.strictEqual(Hub.bundleSummary(null, null), "0 missing");
assert.strictEqual(html.indexOf('id="bundle"'), -1);
assert.strictEqual(html.indexOf('id="alerts"'), -1);
assert.strictEqual(html.indexOf('id="bundle-label"'), -1);
assert.strictEqual(html.indexOf(">0 missing<"), -1);
assert.strictEqual(html.indexOf("missing"), -1);
assert.strictEqual(html.indexOf('id="focus"'), -1);
assert.strictEqual(html.indexOf("focus-card"), -1);
assert.strictEqual(hubSrc.indexOf("renderFocus"), -1);
assert.strictEqual(hubSrc.indexOf("focus-card"), -1);
assert.ok(html.indexOf('id="journal-card"') < html.indexOf('class="tiles"'));
assert.ok(html.indexOf('data-tile="mandarin"') !== -1);
assert.ok(html.indexOf(">Mandarin<") !== -1);
assert.strictEqual(html.indexOf('id="missions"'), -1);
assert.strictEqual(html.indexOf('aria-label="Pendentes"'), -1);
assert.strictEqual(html.indexOf("Pendentes"), -1);
assert.strictEqual(hubSrc.indexOf("Pendentes · "), -1);
assert.strictEqual(hubSrc.indexOf("Missions · "), -1);
assert.strictEqual(hubSrc.indexOf("renderMissions"), -1);
assert.strictEqual(hubSrc.indexOf('getElementById("missions")'), -1);
assert.strictEqual(hubSrc.indexOf('fetchJson(cfg, "crew-log")'), -1);
assert.strictEqual(hubSrc.indexOf("missionUrgent"), -1);
assert.strictEqual(hubSrc.indexOf("paintBundle"), -1);
assert.strictEqual(css.indexOf(".missions"), -1);
assert.strictEqual(css.indexOf("missions-details"), -1);
assert.strictEqual(hubSrc.indexOf("renderAlerts"), -1);
assert.strictEqual(hubSrc.indexOf('getElementById("alerts")'), -1);
assert.strictEqual(hubSrc.indexOf("alert-group"), -1);

// 22. Greeting weather is days[today].hubWeather from mirror.json.
function mirrorFile(day, extra) {
  var days = {};
  days[today] = day;
  if (extra) Object.keys(extra).forEach(function (key) { days[key] = extra[key]; });
  return { version: 1, days: days };
}
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({
  hubWeather: {
    date: today,
    tempC: 14,
    minC: 10,
    maxC: 19,
    emoji: "🌤️",
    updatedAt: "2026-10-16T07:00:00Z",
  },
  weather: { emoji: "⛅", now_c: 1, min_c: 2, max_c: 3, date: today },
  brief: "⛅ 9° · 8°/10°",
}), today), "🌤️ 14° · 10°/19°");
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({
  hubWeather: { date: today, tempC: 14.4, minC: 9.6, maxC: 19.2, emoji: "🌤️", updatedAt: "2026-10-16T07:00:00Z" },
}), today), "🌤️ 14° · 10°/19°");
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({
  hubWeather: { date: today, tempC: -1.5, minC: -3.2, maxC: 0.4, emoji: "🌨️", updatedAt: "2026-10-16T07:00:00Z" },
}), today), "🌨️ -1° · -3°/0°");
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({
  hubWeather: { date: "2026-10-15", tempC: 14, minC: 10, maxC: 19, emoji: "🌤️", updatedAt: "2026-10-15T07:00:00Z" },
  brief: "🌤️ 14° · 10°/19°",
}), today), "");
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({
  weather: { summary: "Dry morning.", hiC: 21, loC: 12, code: 2 },
  brief: "🌤️ 14° · 10°/19°",
}), today), "");
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({
  hubWeather: { date: today, tempC: 14, minC: 10, maxC: 19, emoji: "🌤️", updatedAt: "2026-10-16T07:00:00Z" },
}), "2026-10-15"), "");
assert.strictEqual(Hub.hubWeatherLine({
  version: 1,
  days: {
    "2026-10-15": {
      hubWeather: { date: "2026-10-15", tempC: 14, minC: 10, maxC: 19, emoji: "🌤️", updatedAt: "2026-10-15T07:00:00Z" },
    },
  },
}, today), "");
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({
  hubWeather: { date: today, minC: 10, maxC: 19, emoji: "🌤️", updatedAt: "2026-10-16T07:00:00Z" },
}), today), "");
assert.strictEqual(Hub.hubWeatherLine(null, today), "");
assert.strictEqual(Hub.hubWeatherLine({}, today), "");
assert.strictEqual(Hub.hubWeatherLine(mirrorFile({}), today), "");
assert.strictEqual(Hub.hubWeatherLine({
  version: 1,
  days: {
    "2026-10-17": {
      hubWeather: {
        date: "2026-10-17",
        tempC: 21,
        minC: 13,
        maxC: 24,
        emoji: "🌤️",
        updatedAt: "2026-10-17T07:00:00Z",
      },
    },
  },
}, "2026-10-17"), "🌤️ 21° · 13°/24°");
assert.ok(html.indexOf('href="/mirror/"><span class="row-emoji" aria-hidden="true">📖</span>Brief</a>') !== -1);
assert.strictEqual(html.indexOf("Morning Brief"), -1);
assert.ok(hubSrc.indexOf('"Morning journal"') !== -1);
assert.ok(hubSrc.indexOf('fetchJson(cfg, "mirror")') !== -1);
assert.strictEqual(hubSrc.indexOf("open-meteo.com"), -1);
assert.strictEqual(hubSrc.indexOf("hub-weather"), -1);
assert.strictEqual(hubSrc.indexOf("now_c"), -1);
assert.ok(hubSrc.indexOf("day.hubWeather") !== -1);
assert.ok(hubSrc.indexOf('fetchJson(cfg, "mirror")') !== -1);
assert.ok(hubSrc.indexOf('getElementById("today-weather")') !== -1);
assert.ok(hubSrc.indexOf('node.hidden = true') !== -1);
var greetText = html.slice(html.indexOf('class="greet-text"'), html.indexOf("data-dong-theme-toggle"));
assert.ok(greetText.indexOf('id="today-date"') !== -1);
assert.ok(greetText.indexOf('id="today-weather"') > greetText.indexOf('id="today-date"'));
assert.ok(greetText.indexOf('class="greet-weather"') !== -1);
assert.ok(/\shidden[\s>]/.test(greetText.slice(greetText.indexOf("today-weather"), greetText.indexOf("today-weather") + 80)));
var weatherCss = cssRule(css, ".greet .greet-weather {");
assert.ok(weatherCss.indexOf("#b8b8b8") !== -1);
assert.ok(weatherCss.indexOf("white-space: nowrap") !== -1);
assert.ok(weatherCss.indexOf("text-overflow: ellipsis") !== -1);

// 23. Wiki Insights counts ingested videos on the Lisbon day.
// Skipped rows and instants that fall on a neighbouring Lisbon day stay out.
function insightFile(rows) {
  return {
    app: "wiki-insights-agent",
    version: 1,
    updatedAt: "2026-12-04T06:37:56+00:00",
    entries: rows,
  };
}
function insightRow(at, kind) {
  return { id: kind + "-" + at, at: at, memberId: "dong", kind: kind, videoId: "v", title: "t" };
}
var dec4Insights = insightFile([
  insightRow("2026-12-04T00:00:00+00:00", "ingested"),
  insightRow("2026-12-04T06:37:33+00:00", "ingested"),
  insightRow("2026-12-04T23:59:59+00:00", "ingested"),
  insightRow("2026-12-04T06:37:33+00:00", "skipped"),
  insightRow("2026-12-03T23:59:59+00:00", "ingested"),
  insightRow("2026-12-05T00:00:00+00:00", "ingested"),
  // 00:30 at UTC+1 is still 3 Dec in Lisbon (WET, UTC+0).
  insightRow("2026-12-04T00:30:00+01:00", "ingested"),
  { at: "2026-12-04T12:00:00+00:00", kind: "other" },
  { kind: "ingested" },
  null,
]);
assert.strictEqual(Hub.wikiIngestedToday(dec4Insights, "2026-12-04"), 3);
var jul4Insights = insightFile([
  // 23:30 UTC is 00:30 the next morning in Lisbon (WEST, UTC+1).
  insightRow("2026-07-03T23:30:00Z", "ingested"),
  insightRow("2026-07-03T22:30:00Z", "ingested"),
  insightRow("2026-07-04T22:59:59Z", "ingested"),
  insightRow("2026-07-04T23:00:00Z", "ingested"),
  insightRow("2026-07-04T12:00:00+01:00", "skipped"),
  insightRow("2026-07-04T00:00:00+01:00", "ingested"),
]);
assert.strictEqual(Hub.wikiIngestedToday(jul4Insights, "2026-07-04"), 3);
assert.strictEqual(Hub.wikiIngestedToday(insightFile([
  insightRow("2026-10-24T23:30:00Z", "ingested"),
  insightRow("2026-10-24T22:30:00Z", "ingested"),
  insightRow("2026-10-25T00:30:00Z", "skipped"),
]), "2026-10-25"), 1);
assert.strictEqual(Hub.wikiIngestedToday(insightFile([]), "2026-12-04"), 0);
assert.strictEqual(Hub.wikiIngestedToday({ entries: [] }, "2026-12-04"), 0);
assert.strictEqual(Hub.wikiIngestedToday(null, "2026-12-04"), 0);
assert.strictEqual(Hub.wikiIngestedToday({}, "2026-12-04"), 0);
var fiveToday = [];
var fiveI;
for (fiveI = 0; fiveI < 5; fiveI++) fiveToday.push(insightRow("2026-12-04T06:37:33+00:00", "ingested"));
for (fiveI = 0; fiveI < 4; fiveI++) fiveToday.push(insightRow("2026-12-04T06:37:33+00:00", "skipped"));
assert.strictEqual(Hub.wikiIngestedToday(insightFile(fiveToday), "2026-12-04"), 5);
var insightSources = baseSources();
assert.strictEqual(Hub.tileCounts(insightSources, { items: [] }, "2026-12-04")["wiki-insights"], "Stories");
insightSources.wikiInsights = insightFile(fiveToday);
assert.strictEqual(Hub.tileCounts(insightSources, { items: [] }, "2026-12-04")["wiki-insights"], "5 today");
insightSources.wikiInsights = insightFile([]);
assert.strictEqual(Hub.tileCounts(insightSources, { items: [] }, "2026-12-04")["wiki-insights"], "0 today");
insightSources.wikiInsightsError = true;
insightSources.wikiInsights = insightFile(fiveToday);
assert.strictEqual(Hub.tileCounts(insightSources, { items: [] }, "2026-12-04")["wiki-insights"], "Stories");
var insightsTileAt = html.indexOf('data-tile="wiki-insights"');
var insightsTile = html.slice(insightsTileAt, html.indexOf("</a>", insightsTileAt));
assert.ok(insightsTile.indexOf(">Stories<") !== -1);
assert.ok(hubSrc.indexOf('["wikiInsights", "wiki-insights-agent"]') !== -1);

// 24. Quote stays up until today's is published. Today is the Lisbon date.
var carriedQuotes = {
  quotes: {
    "2026-10-14": { text: "Older", author: "Epictetus" },
    "2026-10-15": { text: "  Yesterday.\nStill.  ", author: "  Seneca  " },
    "2026-10-17": { text: "Tomorrow", author: "Future" },
    "note": { text: "Not a date", author: "Nobody" },
  },
};
assert.strictEqual(Hub.quoteOfDay(carriedQuotes, today), "Yesterday. Still.");
assert.strictEqual(Hub.quoteAuthor(carriedQuotes, today), "Seneca");
assert.strictEqual(Hub.journalCardText(carriedQuotes, today), "Yesterday. Still.\n— Seneca");
var publishedQuotes = {
  quotes: {
    "2026-10-15": { text: "Yesterday", author: "Seneca" },
    "2026-10-16": { text: "Stay.", author: "Marcus Aurelius" },
    "2026-10-17": { text: "Tomorrow", author: "Future" },
  },
};
assert.strictEqual(Hub.quoteOfDay(publishedQuotes, today), "Stay.");
assert.strictEqual(Hub.quoteAuthor(publishedQuotes, today), "Marcus Aurelius");
assert.strictEqual(Hub.journalCardText(publishedQuotes, today), "Stay.\n— Marcus Aurelius");
assert.strictEqual(Hub.quoteOfDay({ quotes: {} }, today), "");
assert.strictEqual(Hub.quoteAuthor({ quotes: {} }, today), "");
assert.strictEqual(Hub.quoteOfDay(null, today), "");
assert.strictEqual(Hub.journalCardText({ quotes: {} }, today), "Journal · write today");
assert.strictEqual(Hub.quoteOfDay({ quotes: { "2026-10-17": { text: "Tomorrow", author: "Future" } } }, today), "");
assert.strictEqual(Hub.quoteAuthor({ quotes: { "2026-10-17": { text: "Tomorrow", author: "Future" } } }, today), "");
assert.strictEqual(Hub.journalCardText({ quotes: { "2026-10-17": { text: "Tomorrow", author: "Future" } } }, today), "Journal · write today");
var skippedBlank = {
  quotes: {
    "2026-10-14": { text: "Older", author: "Epictetus" },
    "2026-10-15": { text: "   " },
    "2026-10-16": { text: "" },
    "2026-10-18": { text: "Later", author: "Future" },
  },
};
assert.strictEqual(Hub.quoteOfDay(skippedBlank, today), "Older");
assert.strictEqual(Hub.quoteAuthor(skippedBlank, today), "Epictetus");
// 11 Dec 2026 is WET (UTC+0): local midnight and UTC midnight are the same day.
assert.strictEqual(Hub.todayKey(new Date("2026-12-11T00:30:00Z")), "2026-12-11");
assert.strictEqual(Hub.todayKey(new Date("2026-12-10T23:30:00Z")), "2026-12-10");
// WEST (UTC+1): 00:30 in Lisbon is still the previous UTC calendar day.
assert.strictEqual(Hub.todayKey(new Date("2026-07-14T23:30:00Z")), "2026-07-15");
assert.strictEqual(new Date("2026-07-14T23:30:00Z").toISOString().slice(0, 10), "2026-07-14");

// 25. Tile count visual state classification and canonical dong-ui tokens.
assert.strictEqual(Hub.tileCountState(""), "muted");
assert.strictEqual(Hub.tileCountState(null), "muted");
assert.strictEqual(Hub.tileCountState("—"), "muted");
assert.strictEqual(Hub.tileCountState("Open"), "muted");
assert.strictEqual(Hub.tileCountState("✓"), "done");
assert.strictEqual(Hub.tileCountState("3 today"), "active");
assert.strictEqual(Hub.tileCountState("8 left"), "active");
assert.strictEqual(Hub.tileCountState("1420 kcal"), "active");
assert.strictEqual(Hub.tileCountState("2d"), "active");
assert.strictEqual(Hub.tileCountState("open"), "muted");
assert.strictEqual(Hub.tileCountState("Library"), "muted");
assert.strictEqual(Hub.tileCountState("Practice"), "muted");
assert.strictEqual(Hub.tileCountState("Train today"), "active");
assert.strictEqual(Hub.tileCountState("✓ today"), "done");
assert.strictEqual(Hub.tileCountState("All clear"), "done");
assert.strictEqual(Hub.tileCountState("New places"), "muted");
assert.strictEqual(Hub.tileCountState("Renewals & docs"), "muted");
assert.strictEqual(Hub.tileCountState("Books & notes"), "muted");
assert.strictEqual(Hub.tileCountState("MEGSI sprints"), "muted");
assert.strictEqual(Hub.tileCountState("Outfits"), "muted");
assert.strictEqual(Hub.tileCountState("4 this year"), "active");
assert.strictEqual(Hub.tileCountState("2 overdue"), "active");
assert.strictEqual(Hub.tileCountState("1 reading"), "active");
assert.strictEqual(Hub.tileCountState("42% done"), "active");

assert.ok(html.indexOf("dong-ui/theme.css?v=6") !== -1);
assert.ok(html.indexOf("dong-ui/theme.js?v=7") !== -1);
assert.ok(html.indexOf("Encode+Sans:wght@400;500;600;700") !== -1);
assert.strictEqual((html.match(/data-dong-theme-toggle/g) || []).length, 1);

var themeCss = fs.readFileSync(require("path").join(__dirname, "dong-ui/theme.css"), "utf8");
[
  "#f6f4ef",
  "#ffffff",
  "#ebeae5",
  "#0d0b08",
  "#5c574f",
  "#e2e0d9",
  "#2563eb",
  "#141414",
  "#1f1f1f",
  "#2b2b2b",
  "#efeeec",
  "#b8b8b8",
  "#3b82f6",
  "--app-accent",
  "tabular-nums",
  ".dong-topbar",
  ".nav-glass",
  ".ui-card",
  ".ui-chip",
  ".ui-pill",
  ".ui-btn",
  ".ui-btn-ghost",
].forEach(function (token) {
  assert.ok(themeCss.indexOf(token) !== -1, "dong-ui/theme.css missing " + token);
});

// 26. dong-ui/theme.js persists theme in localStorage, syncs on storage events,
// and never auto-injects a toggle button on sub-apps without [data-dong-theme-toggle].
(function testThemeController() {
  var vm = require("vm");
  var themeSrc = fs.readFileSync(require("path").join(__dirname, "dong-ui/theme.js"), "utf8");
  var store = { "dong-ui-theme": "dark" };
  var classes = {};
  var createdTags = [];
  var listeners = {};
  var sandbox = {
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; },
    },
    matchMedia: function () { return { matches: false, addEventListener: function () {} }; },
    addEventListener: function (ev, fn) { listeners[ev] = fn; },
    CustomEvent: function (name, opts) { return { name: name, detail: opts && opts.detail }; },
    document: {
      readyState: "complete",
      documentElement: {
        style: {},
        classList: {
          toggle: function (name, force) { classes[name] = !!force; },
        },
      },
      head: { appendChild: function () {} },
      body: { appendChild: function () { throw new Error("theme.js must not inject into body"); } },
      createElement: function (tag) {
        createdTags.push(tag);
        return { setAttribute: function () {}, removeAttribute: function () {} };
      },
      querySelectorAll: function (sel) {
        if (sel === 'meta[name="theme-color"]') return [{ hasAttribute: function () { return false; }, setAttribute: function () {}, removeAttribute: function () {} }];
        return [];
      },
      dispatchEvent: function () {},
      addEventListener: function () {},
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(themeSrc, sandbox);
  assert.strictEqual(classes.dark, true, "sub-app applies Hub saved dark theme");
  assert.strictEqual(createdTags.indexOf("button"), -1, "theme.js never auto-injects a button");
  assert.strictEqual(sandbox.DongUI.getTheme(), "dark");
  assert.strictEqual(sandbox.DongUI.toggleTheme(), "light");
  assert.strictEqual(store["dong-ui-theme"], "light");
  assert.strictEqual(classes.dark, false);
  store["dong-ui-theme"] = "dark";
  assert.strictEqual(typeof listeners.storage, "function", "listens for cross-tab storage sync");
  listeners.storage({ key: "dong-ui-theme" });
  assert.strictEqual(classes.dark, true, "cross-tab storage event updates theme");
})();

// 27. Every Hub tile has a useful fallback, and live sources fill the rest.
["Open", "open", "—"].forEach(function (bad) {
  var tileCountRe = /<span class="tile-count">([^<]*)<\/span>/g;
  var match;
  while ((match = tileCountRe.exec(html))) {
    assert.notStrictEqual(match[1], bad, "tile subtitle " + match[1]);
  }
});
assert.ok(html.indexOf('class="all-apps sheet"') !== -1);
assert.ok(html.indexOf("<summary><span class=\"row-label\">All apps</span></summary>") !== -1);
assert.deepStrictEqual(Hub.fallbackTiles(), {
  music: "Library",
  speaking: "Practice",
  mandarin: "Cards",
  "wiki-insights": "Stories",
  study: "Cards",
  notes: "Today",
  health: "Training",
  "swipe-jobs": "Swipe",
  interview: "Drills",
  skills: "Levels",
  compass: "Focus",
  referee: "Matches",
  people: "Contacts",
  places: "New places",
  "life-admin": "Renewals & docs",
  books: "Books & notes",
  "thesis-sprint": "MEGSI sprints",
  closet: "Outfits",
});
assert.strictEqual(Hub.musicTile({ music: [{ id: "a", type: "track" }, { id: "b", type: "track", moods: ["Liked"] }] }), "1 liked");
assert.strictEqual(Hub.musicTile({ music: [{ id: "a", type: "track" }, { id: "b", type: "video" }] }), "1 track");
assert.strictEqual(Hub.musicTile({ musicError: true }), "Library");
assert.strictEqual(Hub.speakingTile({ speakingMark: true }, today), "✓ today");
assert.strictEqual(Hub.speakingTile({
  speakingPractice: [{ date: today, title: "Prompt" }],
}, today), "Today's session");
assert.strictEqual(Hub.speakingTile({
  speakingCatalog: { sessions: [{ date: "2026-10-15" }, { date: "2026-10-14" }] },
}, today), "2 day streak");
assert.strictEqual(Hub.speakingTile({ speakingCards: { decks: [{ cardCount: 16 }, { cardCount: 35 }] } }, today), "51 cards");
assert.strictEqual(Hub.speakingTile({}, today), "Practice");
assert.strictEqual(Hub.notesTile({
  notes: {
    notes: [{
      id: "hoje",
      updatedAt: "2026-10-16T08:00:00Z",
      markdown: "- [ ] Gym\n- [x] Cards\n- [ ] Speak",
    }],
  },
}, today), "2 tasks");
assert.strictEqual(Hub.notesTile({ notesError: true }, today), "Today");
assert.strictEqual(Hub.jobsTile({
  jobsFeed: { jobs: [{ id: "a" }, { id: "b" }, { id: "c", closed: true }] },
  jobsState: { saved: [{ id: "a" }], applied: [], skipped: [] },
}), "1 new");
assert.strictEqual(Hub.jobsTile({ jobsError: true }), "Swipe");
assert.strictEqual(Hub.interviewTile({
  interview: { stories: [{ title: "A", situation: "s", task: "t", action: "a", result: "r" }], drills: [] },
}), "1 stories");
assert.strictEqual(Hub.interviewTile({ interview: { stories: [], drills: [{ id: "d1" }] } }), "1 drills");
assert.strictEqual(Hub.interviewTile({ interviewError: true }), "Drills");
assert.strictEqual(Hub.skillsTile({
  skills: { skills: [{ level: 4, status: "ok" }, { level: 2, status: "ok" }, { level: 0, status: "pending" }] },
}), "Lv 3");
assert.strictEqual(Hub.skillsTile({ skillsError: true }), "Levels");
assert.strictEqual(Hub.compassTile({
  compass: { better: [{ date: today }, { date: "2026-10-15" }] },
}, today), "2 day streak");
assert.strictEqual(Hub.compassTile({ compass: { speakingPrompts: [{ id: "p1", prompt: "Go" }] } }, today), "1 queued");
assert.strictEqual(Hub.compassTile({ compassError: true }, today), "Focus");
assert.strictEqual(Hub.peopleTile({
  people: { people: [{ id: "p1", lastTalked: "2026-09-01", cadenceDays: 10 }] },
}, today), "1 due");
assert.strictEqual(Hub.peopleTile({ people: { people: [] } }, today), "0 contacts");
assert.strictEqual(Hub.peopleTile({ peopleError: true }, today), "Contacts");
assert.strictEqual(Hub.placesTile({
  places: {
    places: [
      { id: "p1", visitedOn: "2026-10-02" },
      { id: "p2", visitedOn: "2026-03-11" },
      { id: "p3", visitedOn: "2025-12-20" },
      { id: "gone", visitedOn: "2026-10-01", deleted: true },
    ],
  },
}, today), "2 this year");
assert.strictEqual(Hub.placesTile({
  places: { places: [{ id: "old", visitedOn: "2025-08-01" }, { id: "older", visitedOn: "2024-01-04" }] },
}, today), "2 places");
assert.strictEqual(Hub.placesTile({ places: { places: [] } }, today), "New places");
assert.strictEqual(Hub.placesTile({ placesError: true }, today), "New places");
assert.strictEqual(Hub.lifeAdminTile({
  lifeAdmin: {
    items: [
      { id: "a", dueDate: "2026-10-10", status: "open", recurrence: "none" },
      { id: "b", dueDate: "2026-10-20", status: "open", recurrence: "none" },
      { id: "c", dueDate: "2026-12-01", status: "open", recurrence: "none" },
      { id: "done", dueDate: "2026-10-01", status: "completed", recurrence: "none" },
    ],
  },
}, today), "1 overdue");
assert.strictEqual(Hub.lifeAdminTile({
  lifeAdmin: {
    items: [
      { id: "soon", dueDate: "2026-10-20", status: "open", recurrence: "yearly" },
      { id: "later", dueDate: "2026-12-01", status: "open", recurrence: "none" },
    ],
  },
}, today), "1 due soon");
assert.strictEqual(Hub.lifeAdminTile({
  lifeAdmin: { items: [{ id: "later", dueDate: "2026-12-01", status: "open", recurrence: "none" }] },
}, today), "All clear");
assert.strictEqual(Hub.lifeAdminTile({ lifeAdmin: { items: [] } }, today), "Renewals & docs");
assert.strictEqual(Hub.lifeAdminTile({ lifeAdminError: true }, today), "Renewals & docs");
assert.strictEqual(Hub.booksTile({
  books: {
    yearlyGoal: 12,
    books: [
      { id: "r1", status: "reading" },
      { id: "r2", status: "reading" },
      { id: "f1", status: "finished", finishedOn: "2026-02-01" },
    ],
  },
}, today), "2 reading");
assert.strictEqual(Hub.booksTile({
  books: {
    yearlyGoal: 12,
    books: [
      { id: "f1", status: "finished", finishedOn: "2026-02-01" },
      { id: "f2", status: "finished", finishedOn: "2026-09-18" },
      { id: "want", status: "want" },
    ],
  },
}, today), "2/12 in 2026");
assert.strictEqual(Hub.booksTile({ books: { books: [] } }, today), "Books & notes");
assert.strictEqual(Hub.booksTile({ booksError: true }, today), "Books & notes");
assert.strictEqual(Hub.thesisSprintTile({
  thesisSprint: {
    chapters: [
      { id: "ch_intro", status: "done", wordCount: 2000, wordTarget: 2000, tasks: [] },
      { id: "ch_lit", status: "not_started", wordCount: 0, wordTarget: 4000, tasks: [] },
    ],
    sprints: [{ id: "s1" }, { id: "s2" }],
  },
}), "50% done");
assert.strictEqual(Hub.thesisSprintTile({
  thesisSprint: { chapters: [], sprints: [{ id: "s1" }, { id: "s2" }, { id: "gone", deleted: true }] },
}), "2 sprints");
assert.strictEqual(Hub.thesisSprintTile({ thesisSprint: { chapters: [], sprints: [] } }), "MEGSI sprints");
assert.strictEqual(Hub.thesisSprintTile({ thesisSprintError: true }), "MEGSI sprints");
assert.strictEqual(Hub.closetTile(), "Outfits");
var liveCounts = Hub.tileCounts(baseSources(), Hub.missingItems(baseSources(), today, 9), today);
["music", "speaking", "mandarin", "wiki-insights", "study", "notes", "health", "swipe-jobs", "interview", "skills", "compass", "referee", "people", "places", "life-admin", "books", "thesis-sprint", "closet"].forEach(function (key) {
  assert.ok(liveCounts[key], key);
  assert.notStrictEqual(liveCounts[key], "Open", key);
  assert.notStrictEqual(liveCounts[key], "open", key);
  assert.notStrictEqual(liveCounts[key], "—", key);
});
assert.ok(hubSrc.indexOf("FETCH_TIMEOUT_MS") !== -1);
assert.ok(hubSrc.indexOf("music/data/music.json") !== -1);
assert.ok(hubSrc.indexOf("https://dong-xuyong.github.io/job-hunt/swipe/data/latest.json") !== -1);
assert.ok(hubSrc.indexOf("jobs-swipe/latest.json") !== -1);
assert.ok(hubSrc.indexOf('["notes", "notes"]') !== -1);
assert.ok(hubSrc.indexOf('["people", "people"]') !== -1);
assert.ok(hubSrc.indexOf('["places", "places"]') !== -1);
assert.ok(hubSrc.indexOf('["lifeAdmin", "life-admin"]') !== -1);
assert.ok(hubSrc.indexOf('["books", "books"]') !== -1);
assert.ok(hubSrc.indexOf('["thesisSprint", "thesis-sprint"]') !== -1);
assert.ok(hubSrc.indexOf("Dong-Xuyong/speaking-data") !== -1);
assert.ok(html.indexOf('data-tile="places" href="/places/"') !== -1);
assert.ok(html.indexOf('data-tile="life-admin" href="/life-admin/"') !== -1);
assert.ok(html.indexOf('data-tile="books" href="/books/"') !== -1);
assert.ok(html.indexOf('data-tile="thesis-sprint" href="/thesis-sprint/"') !== -1);
assert.ok(html.indexOf('data-tile="closet" href="/closet/"') !== -1);
assert.ok(html.indexOf("assets/art/places.svg") !== -1);
assert.ok(html.indexOf("assets/art/life-admin.svg") !== -1);
assert.ok(html.indexOf("assets/art/books.svg") !== -1);
assert.ok(html.indexOf("assets/art/thesis-sprint.svg") !== -1);
assert.ok(html.indexOf("assets/art/closet.svg") !== -1);
assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art/places.svg")));
assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art/life-admin.svg")));
assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art/books.svg")));
assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art/thesis-sprint.svg")));
assert.ok(fs.existsSync(require("path").join(__dirname, "assets/art/closet.svg")));
assert.ok(html.indexOf('href="/places/"><span class="row-emoji" aria-hidden="true">📍</span>Places</a>') !== -1);
assert.ok(html.indexOf('href="/life-admin/"><span class="row-emoji" aria-hidden="true">📋</span>Life Admin</a>') !== -1);
assert.ok(html.indexOf('href="/books/"><span class="row-emoji" aria-hidden="true">📕</span>Books</a>') !== -1);
assert.ok(html.indexOf('href="/thesis-sprint/"><span class="row-emoji" aria-hidden="true">🎓</span>Thesis Sprint</a>') !== -1);
assert.ok(html.indexOf('href="/closet/"><span class="row-emoji" aria-hidden="true">👕</span>Closet</a>') !== -1);
assert.ok(html.indexOf(">Outfits<") !== -1);
assert.strictEqual(hubSrc.indexOf('["closet", "closet"]'), -1);
assert.ok(tileOrder.indexOf("music") === 0);
assert.ok(tileOrder.indexOf("speaking") === 1);
assert.ok(tileOrder.indexOf("mandarin") === 2);
assert.ok(tileOrder.indexOf("wiki-insights") === 3);

console.log("hub.test.js: ok");
require("child_process").execFileSync(process.execPath, [require("path").join(__dirname, "hub.render.test.js")], { stdio: "inherit" });
