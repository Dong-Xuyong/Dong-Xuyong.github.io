/**
 * Read-only Compass & Interview -> Speaking bridge for /audio-flashcards/.
 * Reads progress-sync/compass.json (strictly GET / read-only; never writes to compass.json),
 * normalizes active speakingPrompts[] with pinnedPromptId first,
 * parses ?source=compass&promptId=...&prompt=... AND ?source=interview&prompt=... deep links
 * with graceful fallback, and normalizes compassQuestion + reflectionQuestion for Daily reps.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CompassBridge = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DECK_SLUG = "compass-speaking";
  var DECK_TITLE = "Compass Speaking";
  var INTERVIEW_SLUG = "interview-speaking";
  var INTERVIEW_TITLE = "Interview Prep";
  var DEFAULT_ANSWER =
    "Speak for 60 seconds: lead with your point, back it with one concrete example, drop your ending pitch, and pause one beat at the end.";
  var INTERVIEW_CUE =
    "Lead with your headline in one crisp sentence, ground it in one concrete example, slow down on the key number or decision, and land downward.";

  function cleanText(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function hashSlug(text, prefix) {
    var s = cleanText(text);
    var p = cleanText(prefix) || "compass";
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return p + "-" + (h >>> 0).toString(36);
  }

  function promptToCard(item, idx, pinnedId) {
    if (!item || typeof item !== "object") return null;
    if (item.active === false) return null;
    var prompt = cleanText(item.prompt);
    if (!prompt) return null;
    var id = cleanText(item.id) || ("compass-" + (idx + 1));
    var context = cleanText(item.context);
    var category = cleanText(item.category);
    var tags = Array.isArray(item.tags)
      ? item.tags.map(cleanText).filter(Boolean)
      : [];
    var isPinned = !!(pinnedId && id === pinnedId);
    return {
      id: id,
      sourceType: "compass",
      prompt: prompt,
      question: prompt,
      context: context || DEFAULT_ANSWER,
      answer: context || DEFAULT_ANSWER,
      category: category || "Compass",
      domain: category || "Compass",
      deckSlug: DECK_SLUG,
      deckTitle: DECK_TITLE,
      pinned: isPinned,
      tags: tags,
      compass: {
        id: id,
        goalId: cleanText(item.goalId),
        category: category,
        tags: tags,
        pinned: isPinned,
        createdAt: cleanText(item.createdAt),
        updatedAt: cleanText(item.updatedAt),
      },
      source: {
        videoTitle: category ? "Compass · " + category : DECK_TITLE,
      },
    };
  }

  function normalizePrompts(data) {
    if (!data || typeof data !== "object" || !Array.isArray(data.speakingPrompts)) {
      return [];
    }
    var pinnedId = cleanText(data.pinnedPromptId);
    var cards = [];
    var seen = {};
    data.speakingPrompts.forEach(function (item, idx) {
      var card = promptToCard(item, idx, pinnedId);
      if (!card || seen[card.id]) return;
      seen[card.id] = true;
      cards.push(card);
    });
    if (pinnedId) {
      var pinIdx = -1;
      for (var i = 0; i < cards.length; i++) {
        if (cards[i].id === pinnedId) {
          pinIdx = i;
          break;
        }
      }
      if (pinIdx > 0) {
        var pinned = cards.splice(pinIdx, 1)[0];
        cards.unshift(pinned);
      }
    }
    return cards;
  }

  function buildDeck(data) {
    var cards = normalizePrompts(data);
    if (!cards.length) return null;
    var pinnedId = data && cleanText(data.pinnedPromptId);
    var hasPinned = !!(pinnedId && cards[0] && cards[0].id === pinnedId);
    return {
      slug: DECK_SLUG,
      title: DECK_TITLE,
      cards: cards,
      pinnedPromptId: hasPinned ? pinnedId : null,
      compass: true,
    };
  }

  function parseDeepLink(search) {
    var raw = typeof search === "string" ? search : "";
    if (!raw) return null;
    var params;
    try {
      params = new URLSearchParams(raw);
    } catch (err) {
      return null;
    }
    var source = cleanText(params.get("source")).toLowerCase();
    if (source !== "compass" && source !== "interview") return null;
    var promptId = cleanText(params.get("promptId"));
    var prompt = cleanText(params.get("prompt"));
    var title = cleanText(params.get("title"));
    var category = cleanText(params.get("category"));
    var context = cleanText(params.get("context"));
    if (source === "interview" && !prompt && !title) return null;
    return {
      source: source,
      isCompass: source === "compass",
      isInterview: source === "interview",
      promptId: promptId,
      prompt: prompt,
      title: title,
      category: category,
      context: context,
    };
  }

  function extractCards(compassDataOrDeck) {
    if (!compassDataOrDeck || typeof compassDataOrDeck !== "object") return [];
    if (Array.isArray(compassDataOrDeck)) return compassDataOrDeck;
    if (Array.isArray(compassDataOrDeck.cards)) return compassDataOrDeck.cards;
    if (Array.isArray(compassDataOrDeck.speakingPrompts)) return normalizePrompts(compassDataOrDeck);
    return [];
  }

  function resolveDeepLinkPrompt(deepLink, compassDataOrDeck) {
    if (!deepLink || typeof deepLink !== "object") return null;
    if (deepLink.isInterview || deepLink.source === "interview") {
      var text = cleanText(deepLink.prompt) || cleanText(deepLink.title);
      if (!text) return null;
      var id = cleanText(deepLink.promptId) || hashSlug(text, "interview");
      var cat = cleanText(deepLink.category) || INTERVIEW_TITLE;
      var cue = cleanText(deepLink.context) || INTERVIEW_CUE;
      return {
        id: id,
        sourceType: "interview",
        title: cleanText(deepLink.title),
        prompt: text,
        question: text,
        context: cue,
        answer: cue,
        category: cat,
        domain: cat,
        deckSlug: INTERVIEW_SLUG,
        deckTitle: INTERVIEW_TITLE,
        pinned: false,
        tags: [],
        source: { videoTitle: INTERVIEW_TITLE },
      };
    }

    if (!deepLink.isCompass && deepLink.source !== "compass") return null;
    var cards = extractCards(compassDataOrDeck);
    if (deepLink.promptId) {
      for (var i = 0; i < cards.length; i++) {
        if (cards[i].id === deepLink.promptId) return cards[i];
      }
    }
    if (deepLink.prompt) {
      var cid = deepLink.promptId || hashSlug(deepLink.prompt, "compass");
      var category = deepLink.category || "Compass";
      var ctx = deepLink.context || DEFAULT_ANSWER;
      return {
        id: cid,
        sourceType: "compass",
        title: cleanText(deepLink.title),
        prompt: deepLink.prompt,
        question: deepLink.prompt,
        context: ctx,
        answer: ctx,
        category: category,
        domain: category,
        deckSlug: DECK_SLUG,
        deckTitle: DECK_TITLE,
        pinned: false,
        tags: [],
        compass: {
          id: cid,
          goalId: "",
          category: deepLink.category || "",
          tags: [],
          pinned: false,
          fallback: true,
        },
        source: {
          videoTitle: DECK_TITLE,
        },
      };
    }
    return cards.length ? cards[0] : null;
  }

  function resolveDeepLinkCard(deepLink, compassDeck) {
    return resolveDeepLinkPrompt(deepLink, compassDeck);
  }

  function normalizeRepQuestions(rep) {
    if (!rep || typeof rep !== "object") {
      return { reflectionQuestion: null, compassQuestion: null };
    }
    var reflection = null;
    if (typeof rep.reflectionQuestion === "string" && rep.reflectionQuestion.trim()) {
      reflection = rep.reflectionQuestion.trim();
    } else if (rep.reflectionQuestion && typeof rep.reflectionQuestion === "object") {
      var rt = cleanText(rep.reflectionQuestion.text || rep.reflectionQuestion.prompt);
      if (rt) reflection = rt;
    }

    var compass = null;
    if (rep.compassQuestion && typeof rep.compassQuestion === "object") {
      var ct = cleanText(rep.compassQuestion.text || rep.compassQuestion.prompt);
      if (ct) {
        compass = {
          id: cleanText(rep.compassQuestion.id) || hashSlug(ct, "compass"),
          text: ct,
          category: cleanText(rep.compassQuestion.category),
        };
      }
    } else if (typeof rep.compassQuestion === "string" && rep.compassQuestion.trim()) {
      var cs = rep.compassQuestion.trim();
      compass = {
        id: hashSlug(cs, "compass"),
        text: cs,
        category: "",
      };
    }

    return {
      reflectionQuestion: reflection,
      compassQuestion: compass,
    };
  }

  function buildDeepLinkHref(question) {
    if (!question || !cleanText(question.text)) return "?source=compass";
    var q = "?source=compass";
    if (cleanText(question.id)) q += "&promptId=" + encodeURIComponent(cleanText(question.id));
    q += "&prompt=" + encodeURIComponent(cleanText(question.text));
    if (cleanText(question.category)) q += "&category=" + encodeURIComponent(cleanText(question.category));
    return q;
  }

  function demoCompass() {
    return {
      pinnedPromptId: "compass-north-star",
      speakingPrompts: [
        {
          id: "compass-tradeoff",
          prompt: "Walk me through a hard engineering tradeoff you made recently.",
          context: "Lead with the decision in one sentence, name the two constraints, then explain what you would revisit.",
          goalId: "goal-clarity",
          category: "Executive Clarity",
          tags: ["tradeoffs", "structure"],
          active: true,
          createdAt: "2026-12-10T09:00:00Z",
          updatedAt: "2026-12-18T09:00:00Z",
        },
        {
          id: "compass-north-star",
          prompt: "In 45 seconds, what is the one bottleneck blocking your top Q1 goal right now?",
          context: "Name the bottleneck plainly without hedging, state the next concrete step, and drop your pitch on the final word.",
          goalId: "goal-focus",
          category: "Weekly Focus",
          tags: ["pinned", "authority"],
          active: true,
          createdAt: "2026-12-15T09:00:00Z",
          updatedAt: "2026-12-20T09:00:00Z",
        },
        {
          id: "compass-archived",
          prompt: "Archived prompt that must not appear.",
          context: "Inactive.",
          goalId: "goal-old",
          category: "Old",
          tags: [],
          active: false,
          createdAt: "2026-11-01T09:00:00Z",
          updatedAt: "2026-11-02T09:00:00Z",
        },
      ],
    };
  }

  function fetchCompass(cfg, opts) {
    var options = opts || {};
    if (options.demo) return Promise.resolve(demoCompass());
    if (!cfg || !options.ghSync || typeof options.ghSync.fetchJson !== "function") {
      return Promise.resolve(null);
    }
    return options.ghSync.fetchJson(cfg, "compass").catch(function () {
      return null;
    });
  }

  return {
    DECK_SLUG: DECK_SLUG,
    DECK_TITLE: DECK_TITLE,
    INTERVIEW_SLUG: INTERVIEW_SLUG,
    INTERVIEW_TITLE: INTERVIEW_TITLE,
    DEFAULT_ANSWER: DEFAULT_ANSWER,
    INTERVIEW_CUE: INTERVIEW_CUE,
    normalizePrompts: normalizePrompts,
    buildDeck: buildDeck,
    parseDeepLink: parseDeepLink,
    resolveDeepLinkPrompt: resolveDeepLinkPrompt,
    resolveDeepLinkCard: resolveDeepLinkCard,
    normalizeRepQuestions: normalizeRepQuestions,
    buildDeepLinkHref: buildDeepLinkHref,
    demoCompass: demoCompass,
    fetchCompass: fetchCompass,
  };
});
