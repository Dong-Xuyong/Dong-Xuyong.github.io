/**
 * Generic speaking-data mock for disconnected demos and headless checks.
 * Enabled with ?mock=1. No personal recordings or project claims.
 */
(function (global) {
  "use strict";

  function enabled() {
    return /(?:\?|&)mock=1(?:&|$)/.test(global.location && global.location.search || "");
  }

  var files = {
    "data/index.json": {
      generated: "2026-12-20T00:00:00Z",
      sessionCount: 1,
      sessions: [{
        slug: "demo-standup",
        title: "Monday standup",
        date: "2026-12-16",
        status: "full",
        summary: "A short standup that rushes the ending.",
        video_id: "jNQXAC9IVRw",
      }],
    },
    "data/reps.json": [{
      date: "2026-12-20",
      title: "20 Dec drive-rep prompt — Everyday: what is one small habit you want to keep?",
      prompt: "What is one small habit you want to keep?",
      framework: "3-2-1 · the one thing",
      focus: "Ending pitch",
      note: "Generic demo prompt.",
      audio: "audio/demo.mp3",
      transcript: "data/reps/demo.txt",
      reflectionQuestion: { number: 1, text: "Where did you rush the last line?" },
      compassQuestion: { id: "cq-demo", text: "What is one habit worth keeping this week?", category: "Focus" },
    }],
    "data/sessions/demo-standup.json": {
      slug: "demo-standup",
      title: "Monday standup",
      date: "2026-12-16",
      summary: "A short standup that rushes the ending and leans on fillers.",
      video_id: "jNQXAC9IVRw",
      whatToFix: ["Leave a pause where the filler sits."],
      perfectVersion: "I wanted to share what I learned this week. The pause is the point.",
      transcript: {
        source: "demo",
        text: "So um I wanted to share what I learned this week. The pause is the point.",
        segments: [
          { start: 0.2, end: 3.6, text: "So um I wanted to share what I learned this week." },
          { start: 4.2, end: 6.4, text: "The pause is the point." },
        ],
      },
    },
    "data/path.json": {
      version: 1,
      habitPriority: ["fillers-hedges", "restarts", "trailing-off"],
      stages: [{
        id: "voice",
        order: 3,
        title: "Voice",
        lessons: [{
          id: "voice-synced-demo",
          title: "Synced demo lesson",
          what: "This lesson arrived through content sync.",
          practice: "Read one line with a downward ending.",
          practiceKind: "guided-drill",
          drills: [{ id: "synced-line", title: "One line", cue: "Say one line and land the pitch down." }],
        }],
      }],
    },
    "data/habits.json": {
      version: 1,
      habits: [{
        id: "fillers-hedges",
        label: "Fillers and hedges",
        fix: "Drop fillers. Use a short pause instead.",
        priority: 1,
      }],
    },
    "data/scripts.json": {
      version: 1,
      scripts: [{
        id: "vocal-pauses-white-space",
        coachNote: "Synced coach note: trade the urge to fill silence for one beat.",
      }],
    },
    "data/user-state.json": {
      v: 1,
      updatedAt: "2026-12-20T10:00:00.000Z",
      habits: { ids: ["fillers-hedges", "restarts"], custom: [], updatedAt: "2026-12-20T10:00:00.000Z" },
      stories: {},
      path: { lessons: {}, rungs: {}, updatedAt: "" },
      ratings: {},
      takes: {},
      baseline: { prompt: "", updatedAt: "" },
      tombstones: {},
    },
    "data/reps/demo.txt": "I want to keep a short pause before I answer.",
  };

  var sha = 1;
  function raw(path) {
    var clean = String(path || "").split("?")[0];
    if (!Object.prototype.hasOwnProperty.call(files, clean)) {
      var err = new Error("Failed to load " + path + " (404)");
      return Promise.reject(err);
    }
    var value = files[clean];
    var body = typeof value === "string" ? value : JSON.stringify(value);
    var type = typeof value === "string" ? "text/plain" : "application/json";
    return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": type } }));
  }

  function meta(path) {
    var clean = String(path || "").split("?")[0];
    if (!Object.prototype.hasOwnProperty.call(files, clean)) return Promise.resolve(null);
    var value = files[clean];
    var text = typeof value === "string" ? value : JSON.stringify(value);
    return Promise.resolve({
      sha: "mock-" + sha,
      encoding: "base64",
      content: btoa(unescape(encodeURIComponent(text))),
    });
  }

  function putJson(path, data) {
    files[String(path).split("?")[0]] = data;
    sha += 1;
    return Promise.resolve({ content: { sha: "mock-" + sha } });
  }

  global.SpeakingMock = {
    enabled: enabled,
    raw: raw,
    meta: meta,
    putJson: putJson,
    files: files,
  };
})(window);
