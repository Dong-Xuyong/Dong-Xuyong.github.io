var assert = require("assert");
var fs = require("fs");
var path = require("path");
var PathCore = require("./path-core.js");

var bundled = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "scripts.json"), "utf8"));
var merged = PathCore.mergeScriptsPack(bundled, {
  scripts: [{ id: "vocal-pauses-white-space", coachNote: "Synced note only" }],
});
var row = merged.scripts.find(function (s) { return s.id === "vocal-pauses-white-space"; });
assert.strictEqual(row.coachNote, "Synced note only");
assert.strictEqual(row.audioUrl, bundled.scripts.find(function (s) { return s.id === "vocal-pauses-white-space"; }).audioUrl);

var src = fs.readFileSync(path.join(__dirname, "content-sync.js"), "utf8");
assert.ok(src.indexOf("PrivateData.blobUrl") !== -1);
assert.ok(src.indexOf("bundled === script.audioUrl") !== -1);

var tele = fs.readFileSync(path.join(__dirname, "teleprompter.js"), "utf8");
assert.ok(tele.indexOf("resolveScriptAudio") !== -1);
assert.ok(tele.indexOf("audio.src = url") !== -1);

var app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
assert.ok(app.indexOf("resolveScriptAudio") !== -1);
assert.ok(app.indexOf("kind=talk") !== -1);

console.log("content-sync.test.js ok");
