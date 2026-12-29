/**
 * Generic Wiki Stories mock for ?mock=1. No private story text or audio.
 */
(function (root) {
  "use strict";

  function enabled() {
    return /(?:\?|&)mock=1(?:&|$)/.test((root.location && root.location.search) || "");
  }

  var catalog = {
    sections: [
      { id: "architecture", title: "Knowledge architecture", color: "#77b7ff" },
      { id: "agents", title: "AI stack & agents", color: "#9a8cff" },
      { id: "systems", title: "Systems, geopolitics & security", color: "#ff8e72" },
      { id: "build", title: "Build, sell & wealth", color: "#ffbc70" },
      { id: "human", title: "Human edge", color: "#ff8fac" },
      { id: "performance", title: "Performance & body", color: "#61d8ba" },
      { id: "mind", title: "Mind & habits", color: "#57c4db" },
      { id: "relationships", title: "Communication & relationships", color: "#e99dff" },
      { id: "other", title: "Other", color: "#9a948a" },
    ],
    videos: [
      {
        slug: "example-pause-meeting",
        video_id: "mockPause01",
        title: "Leave a pause before you answer",
        creator: "example-speaker",
        section: "relationships",
        tags: ["public-speaking", "communication", "always-ingest", "storytelling", "delivery"],
        keywords: ["public speaking", "pauses", "meetings", "web-development", "voice", "conversation"],
        concepts: [
          { slug: "three-second-pause", title: "Three second pause" },
          { slug: "clear-ending", title: "Clear ending" },
          { slug: "listen-first", title: "Listen first" },
        ],
      },
      {
        slug: "example-weekly-notes",
        video_id: "mockNotes02",
        title: "A short weekly note beats a long recap",
        creator: "example-coach",
        section: "relationships",
        tags: ["communication", "frameworks"],
        keywords: ["frameworks", "weekly updates", "web-development"],
        concepts: [{ slug: "prep-framework", title: "PREP framework" }],
      },
      {
        slug: "example-cache-decisions",
        video_id: "mockCache03",
        title: "Keep the decision, skip the rebuild",
        creator: "example-builder",
        section: "agents",
        tags: ["ai-coding", "frameworks"],
        keywords: ["ai coding", "web development", "frameworks"],
        concepts: [{ slug: "cache-the-decision", title: "Cache the decision" }],
      },
      {
        slug: "example-sleep-focus",
        video_id: "mockSleep04",
        title: "Sleep first, then the hard conversation",
        creator: "example-health",
        section: "performance",
        tags: ["sleep", "focus"],
        keywords: ["sleep", "focus"],
        concepts: [{ slug: "sleep-and-attention", title: "Sleep and attention" }],
      },
      {
        slug: "example-open-notes",
        video_id: "mockOther05",
        title: "Open notes from a long walk",
        creator: "example-notes",
        section: "other",
        tags: ["podcast"],
        keywords: ["podcast", "walking notes"],
        concepts: [],
      },
      {
        slug: "example-delivery-cues",
        video_id: "mockCues06",
        title: "Mark the delivery, then say the line",
        creator: "example-speaker",
        section: "relationships",
        tags: ["public-speaking", "delivery", "voice"],
        keywords: ["delivery", "voice", "gestures"],
        concepts: [{ slug: "vocal-variety", title: "Vocal variety" }],
      },
    ],
  };

  var index = [
    { slug: "example-pause-meeting", videoId: "mockPause01", generatedAt: "2026-12-26T18:00:00+00:00", lessons: 2, audioBytes: 2400 },
    { slug: "example-weekly-notes", videoId: "mockNotes02", generatedAt: "2026-12-25T18:00:00+00:00", lessons: 3, audioBytes: 3600 },
    { slug: "example-cache-decisions", videoId: "mockCache03", generatedAt: "2026-12-24T18:00:00+00:00", lessons: 2, audioBytes: 2400 },
    { slug: "example-sleep-focus", videoId: "mockSleep04", generatedAt: "2026-12-23T18:00:00+00:00", lessons: 2, audioBytes: 2400 },
    { slug: "example-open-notes", videoId: "mockOther05", generatedAt: "2026-12-22T18:00:00+00:00", lessons: 1, audioBytes: 1200 },
    { slug: "example-delivery-cues", videoId: "mockCues06", generatedAt: "2026-12-27T18:00:00+00:00", lessons: 2, audioBytes: 2400 },
  ];

  function lesson(n, title, takeaway, story, phrase) {
    return {
      n: n,
      title: title,
      lesson: takeaway,
      takeaway: takeaway,
      story: story,
      phraseToSteal: phrase || "",
      lifeTags: [],
      audio: "",
      durationSec: 8,
      bytes: 1200,
      words: 80,
    };
  }

  var stories = {
    "example-pause-meeting": {
      version: 1,
      slug: "example-pause-meeting",
      videoId: "mockPause01",
      videoTitle: "Leave a pause before you answer",
      channel: "Example Speaker",
      generatedAt: "2026-12-26T18:00:00+00:00",
      lessons: [
        lesson(
          1,
          "Count three seconds",
          "A short pause buys time and reads as composure.",
          "You hear the question and feel the urge to fill the gap. You keep your mouth closed and count three silent seconds. The room waits with you. Then you give one clear sentence. The pause did the organising that a rushed opening would have skipped.",
          "Give me a second to think."
        ),
        lesson(
          2,
          "Land the last word",
          "Finish the sentence and stop.",
          "You notice the last word rising as if you were asking permission. You drop the pitch and stop. The point sits in the silence. Nobody needs a second ending.",
          "That is the point."
        ),
      ],
    },
    "example-weekly-notes": {
      version: 1,
      slug: "example-weekly-notes",
      videoId: "mockNotes02",
      videoTitle: "A short weekly note beats a long recap",
      channel: "Example Coach",
      generatedAt: "2026-12-25T18:00:00+00:00",
      lessons: [
        lesson(
          1,
          "One point first",
          "Open with the point, then the reason.",
          "You start a weekly update by listing every task. People wait for the decision. You put the point in the first line, then one reason, then one example. The note stays short enough to read before the next meeting.",
          "The point is this."
        ),
        lesson(
          2,
          "Name the example",
          "One concrete example is enough.",
          "You almost add a third story. You keep one example that a teammate already lived through. The rest can wait for questions.",
          ""
        ),
        lesson(
          3,
          "Close on the same point",
          "Restate the point and stop.",
          "You end by repeating the first line in plainer words. The note now has a shape people can reuse next week.",
          "Same point, shorter next time."
        ),
      ],
    },
    "example-cache-decisions": {
      version: 1,
      slug: "example-cache-decisions",
      videoId: "mockCache03",
      videoTitle: "Keep the decision, skip the rebuild",
      channel: "Example Builder",
      generatedAt: "2026-12-24T18:00:00+00:00",
      lessons: [
        lesson(
          1,
          "Write the decision down",
          "A saved decision is cheaper than rebuilding the debate.",
          "You reopen a design chat and start from zero. The earlier choice is already written in a short note. You read that note, keep the decision, and only change the part that broke.",
          "Keep the decision. Change the broken part."
        ),
        lesson(
          2,
          "Reuse the proven path",
          "Borrow a path that already works.",
          "You feel the pull to invent a new layout. You copy the layout that already shipped, then adjust one label. The work finishes before lunch.",
          ""
        ),
      ],
    },
    "example-sleep-focus": {
      version: 1,
      slug: "example-sleep-focus",
      videoId: "mockSleep04",
      videoTitle: "Sleep first, then the hard conversation",
      channel: "Example Health",
      generatedAt: "2026-12-23T18:00:00+00:00",
      lessons: [
        lesson(
          1,
          "Protect the night before",
          "A tired speaker rushes the ending.",
          "You plan a hard conversation for the morning after a short night. You move it by a day and sleep. The next morning you can pause, listen, and finish the last sentence.",
          "Sleep first."
        ),
        lesson(
          2,
          "One focus, not five",
          "Pick one thing to change in the next take.",
          "You leave the conversation with a long list of fixes. You keep one: leave a pause before the answer. The next take is easier to review.",
          ""
        ),
      ],
    },
    "example-open-notes": {
      version: 1,
      slug: "example-open-notes",
      videoId: "mockOther05",
      videoTitle: "Open notes from a long walk",
      channel: "Example Notes",
      generatedAt: "2026-12-22T18:00:00+00:00",
      lessons: [
        lesson(
          1,
          "Capture one line",
          "A single captured line is enough to start.",
          "You finish a walk with three half-thoughts. You write one line before you open another app. Tomorrow that line is still there.",
          "Write the one line."
        ),
      ],
    },
    "example-delivery-cues": {
      version: 1,
      slug: "example-delivery-cues",
      videoId: "mockCues06",
      videoTitle: "Mark the delivery, then say the line",
      channel: "Example Speaker",
      generatedAt: "2026-12-27T18:00:00+00:00",
      lessons: [
        lesson(
          1,
          "Use every delivery cue",
          "Voice, body, and silence each get a mark.",
          "Open with [[slow|highlight the opening line:a calm first line]] so the room can settle. [[breath]] Then [[fast|rush with the rising energy:pick up the pace]] when the energy should rise. [[pause]] Say the key number [[loud|project the figure clearly:out loud]] and the private aside [[soft|draw the listener closer:almost quietly]]. Ask it as a question with [[up|invite a real answer:a lift at the end]] and land the answer with [[down|close with a full stop:a falling pitch]]. Put [[stress|focus on the one word that matters:weight]] on the one word that matters. [[gesture|open both palms; show the idea is shared:Show both hands]] while you explain, and let [[face|soften the eyes; match the calm sentence:your expression]] match the sentence. [[pause-long]] Then stop. An [[unknowncue:plain leftover]] should read as ordinary text, and a stray mark like 2 < 3 stays escaped.",
          "Mark the line, then say it."
        ),
        (function () {
          var row = lesson(
            2,
            "Structured offsets still work",
            "Offsets can mark a lesson that has no inline markup.",
            "Hold the first beat, then speak the middle phrase clearly, and finish.",
            ""
          );
          row.cues = [
            { type: "pause", start: 0, end: 0, note: "open in silence" },
            { type: "slow", start: 0, end: 20, note: "" },
            { type: "stress", start: 36, end: 49, note: "middle phrase" },
            { type: "down", start: 63, end: 69, note: "" },
          ];
          return row;
        })(),
      ],
    },
  };

  function wavBytes(seconds) {
    var rate = 8000;
    var samples = Math.floor(rate * (seconds || 8));
    var dataSize = samples * 2;
    var buffer = new ArrayBuffer(44 + dataSize);
    var view = new DataView(buffer);
    function writeStr(offset, str) {
      for (var i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    }
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);
    for (var s = 0; s < samples; s++) {
      var t = s / rate;
      var sample = Math.sin(2 * Math.PI * 220 * t) * 0.18 * 32767;
      view.setInt16(44 + s * 2, sample, true);
    }
    return buffer;
  }

  function jsonResponse(data) {
    return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  function raw(path) {
    var clean = String(path || "").replace(/^\/+/, "");
    if (clean === "wiki-stories/index.json") return Promise.resolve(jsonResponse(index));
    var storyMatch = /^wiki-stories\/([A-Za-z0-9._-]+)\.json$/.exec(clean);
    if (storyMatch) {
      var story = stories[storyMatch[1]];
      if (!story) return Promise.resolve(null);
      var copy = JSON.parse(JSON.stringify(story));
      copy.lessons.forEach(function (row) {
        row.audio = "wiki-stories-audio/" + copy.slug + "/" + row.n + ".wav";
      });
      return Promise.resolve(jsonResponse(copy));
    }
    var audioMatch = /^wiki-stories-audio\/([A-Za-z0-9._-]+)\/(\d+)\.(wav|mp3)$/.exec(clean);
    if (audioMatch && stories[audioMatch[1]]) {
      return Promise.resolve(new Response(wavBytes(8), { status: 200, headers: { "Content-Type": "audio/wav" } }));
    }
    return Promise.resolve(null);
  }

  function catalogJson() {
    return Promise.resolve(catalog);
  }

  root.MockStories = {
    enabled: enabled,
    raw: raw,
    catalog: catalogJson,
    index: index,
    stories: stories,
  };
})(typeof window !== "undefined" ? window : globalThis);
