#!/usr/bin/env node
/**
 * Validate speaking path / habits / scripts before publishing content.
 * Usage:
 *   node validate-content.js
 *   node validate-content.js --path data/path.json --scripts data/scripts.json --habits data/habits.json
 */
"use strict";

var fs = require("fs");
var path = require("path");

function arg(name, fallback) {
  var i = process.argv.indexOf(name);
  if (i !== -1 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function fail(errors, msg) {
  errors.push(msg);
}

function validateHabits(pack, errors) {
  if (!pack || !Array.isArray(pack.habits)) {
    fail(errors, "habits.json must have a habits array");
    return;
  }
  var seen = {};
  pack.habits.forEach(function (habit, i) {
    if (!habit || !habit.id) fail(errors, "habit[" + i + "] missing id");
    else if (seen[habit.id]) fail(errors, "duplicate habit id " + habit.id);
    else seen[habit.id] = true;
    if (!habit.label) fail(errors, "habit " + (habit.id || i) + " missing label");
    if (!habit.fix) fail(errors, "habit " + (habit.id || i) + " missing fix");
  });
}

function validatePath(pack, errors) {
  if (!pack || !Array.isArray(pack.stages) || !pack.stages.length) {
    fail(errors, "path.json must have stages");
    return;
  }
  if (!pack.baselinePrompt) fail(errors, "path.json missing baselinePrompt");
  var lessonIds = {};
  pack.stages.forEach(function (stage, si) {
    if (!stage.id || !stage.title) fail(errors, "stage[" + si + "] needs id and title");
    if (!Array.isArray(stage.lessons) || !stage.lessons.length) {
      fail(errors, "stage " + (stage.id || si) + " needs lessons");
      return;
    }
    stage.lessons.forEach(function (lesson, li) {
      if (!lesson.id) fail(errors, "lesson missing id in " + stage.id);
      else if (lessonIds[lesson.id]) fail(errors, "duplicate lesson id " + lesson.id);
      else lessonIds[lesson.id] = true;
      if (!lesson.title || !lesson.what || !lesson.practice) {
        fail(errors, "lesson " + (lesson.id || li) + " needs title, what, practice");
      }
    });
  });
}

function validateScripts(pack, errors, audioRoot) {
  if (!pack || !Array.isArray(pack.scripts)) {
    fail(errors, "scripts pack must have scripts");
    return;
  }
  var seen = {};
  pack.scripts.forEach(function (script, i) {
    if (!script || !script.id) {
      fail(errors, "script[" + i + "] missing id");
      return;
    }
    if (seen[script.id]) fail(errors, "duplicate script id " + script.id);
    seen[script.id] = true;
    if (!Array.isArray(script.lines) || !script.lines.length) {
      fail(errors, "script " + script.id + " needs lines");
    }
    var vocal = script.categoryId === "vocal-drills";
    if (vocal || script.audioUrl) {
      if (!script.audioUrl) fail(errors, "script " + script.id + " missing audioUrl");
      if (!Array.isArray(script.lineTimings) || script.lineTimings.length !== (script.lines || []).length) {
        fail(errors, "script " + script.id + " lineTimings must match lines");
      } else {
        script.lineTimings.forEach(function (t, ti) {
          if (!t || typeof t.start !== "number" || typeof t.end !== "number" || !(t.end > t.start)) {
            fail(errors, "script " + script.id + " bad timing at " + ti);
          }
        });
      }
      if (script.lang === "pt-PT" && script.voice && script.voice !== "pt-PT-DuarteNeural") {
        fail(errors, "script " + script.id + " PT voice must be pt-PT-DuarteNeural");
      }
      if (script.lang !== "pt-PT" && script.voice && script.voice !== "en-US-AndrewMultilingualNeural") {
        fail(errors, "script " + script.id + " EN voice must be en-US-AndrewMultilingualNeural");
      }
      if (audioRoot && script.audioUrl && script.audioUrl.indexOf("audio/") === 0) {
        var mp3 = path.join(audioRoot, script.audioUrl.replace(/^audio\//, "audio/"));
        var local = path.join(__dirname, script.audioUrl);
        if (!fs.existsSync(local) && !fs.existsSync(mp3)) {
          fail(errors, "missing audio file for " + script.id + ": " + script.audioUrl);
        }
      }
    }
  });
}

var root = __dirname;
var pathFile = path.resolve(arg("--path", path.join(root, "data", "path.json")));
var habitsFile = path.resolve(arg("--habits", path.join(root, "data", "habits.json")));
var scriptsFile = path.resolve(arg("--scripts", path.join(root, "data", "scripts.json")));
var errors = [];

try { validatePath(readJson(pathFile), errors); } catch (err) { fail(errors, "path: " + err.message); }
try { validateHabits(readJson(habitsFile), errors); } catch (err) { fail(errors, "habits: " + err.message); }
try { validateScripts(readJson(scriptsFile), errors, root); } catch (err) { fail(errors, "scripts: " + err.message); }

if (errors.length) {
  errors.forEach(function (msg) { console.error("error: " + msg); });
  process.exit(1);
}
console.log("validate-content.js ok");
