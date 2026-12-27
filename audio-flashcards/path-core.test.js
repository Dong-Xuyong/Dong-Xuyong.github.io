var assert = require("assert");
var fs = require("fs");
var path = require("path");
var PathCore = require("./path-core.js");

var bundledPath = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "path.json"), "utf8"));
var bundledHabits = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "habits.json"), "utf8"));
var bundledScripts = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "scripts.json"), "utf8"));

assert.strictEqual(bundledPath.stages.length, 6);
assert.strictEqual(bundledPath.stages[0].id, "baseline");
assert.ok(bundledHabits.habits.length >= 8);
assert.strictEqual(PathCore.isVocalDrill(bundledScripts.scripts[0]), true);
assert.strictEqual(PathCore.isVocalDrill(bundledScripts.scripts[3]), false);

var mergedPath = PathCore.mergePath(bundledPath, {
  habitPriority: ["low-volume", "restarts"],
  stages: [{
    id: "voice",
    lessons: [
      { id: "voice-foundations", title: "Five vocal foundations (synced)", what: "Updated", practice: "Drill" },
      { id: "voice-new", title: "New synced lesson", what: "Arrived from sync", practice: "Try it" },
    ],
  }],
});
var voice = mergedPath.stages.find(function (s) { return s.id === "voice"; });
assert.ok(voice.lessons.some(function (l) { return l.id === "voice-new"; }));
assert.strictEqual(voice.lessons.find(function (l) { return l.id === "voice-foundations"; }).title, "Five vocal foundations (synced)");
assert.ok(PathCore.findLesson(mergedPath, "baseline-mirror"));

var habits = PathCore.mergeHabits(bundledHabits, {
  habits: [{ id: "low-volume", label: "Low volume", fix: "Project more.", priority: 1 }],
}, mergedPath);
assert.strictEqual(habits[0].id, "low-volume");
assert.strictEqual(habits.find(function (h) { return h.id === "low-volume"; }).fix, "Project more.");

var scripts = PathCore.mergeScriptsPack(bundledScripts, {
  scripts: [
    { id: "vocal-pauses-white-space", coachNote: "Synced note" },
    { id: "new-vocal", categoryId: "vocal-drills", title: "New", lines: ["Hi"], coachNote: "n", redoPrompt: "r" },
  ],
});
assert.strictEqual(scripts.scripts.length, 13);
assert.strictEqual(scripts.scripts.find(function (s) { return s.id === "vocal-pauses-white-space"; }).coachNote, "Synced note");
assert.ok(scripts.scripts.find(function (s) { return s.id === "vocal-pauses-white-space"; }).audioUrl);

assert.strictEqual(
  PathCore.stripDriveRepPrefix("27 Dec drive-rep prompt — Everyday: keep one habit?"),
  "Everyday: keep one habit?"
);
var daily = PathCore.dailyPrompt({
  date: "2026-12-20",
  title: "20 Dec drive-rep prompt — What is one small habit you want to keep?",
  focus: "Ending pitch",
});
assert.strictEqual(daily.prompt, "What is one small habit you want to keep?");
assert.strictEqual(daily.framework, "");
assert.strictEqual(PathCore.resolveDailyFramework(daily, bundledPath, {}), "3-2-1 · the one thing");
assert.strictEqual(PathCore.resolveDailyFramework(daily, bundledPath, { lessons: { "structure-pause": { done: true }, "structure-321": { done: true } } }), "PREP");
assert.strictEqual(daily.focus, "Ending pitch");
var daily2 = PathCore.dailyPrompt({
  title: "ignored",
  prompt: "Just the question?",
  framework: "3-2-1 · the one thing",
  focus: "Pauses",
});
assert.strictEqual(daily2.prompt, "Just the question?");
assert.strictEqual(daily2.framework, "3-2-1 · the one thing");

assert.strictEqual(PathCore.baselineDue([], "2026-12-27", 21), true);
assert.strictEqual(PathCore.baselineDue([{ kind: "baseline", date: "2026-12-20" }], "2026-12-27", 21), false);
assert.strictEqual(PathCore.baselineDue([{ kind: "baseline", date: "2026-12-01" }], "2026-12-27", 21), true);

console.log("path-core.test.js ok");
