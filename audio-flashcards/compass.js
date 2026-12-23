/**
 * Read-only Compass -> Speaking bridge for /audio-flashcards/.
 * Reads progress-sync/compass.json (strictly GET / read-only; never writes to compass.json),
 * builds the live "Compass Speaking" queue/deck with pinnedPromptId first,
 * parses ?source=compass&promptId=...&prompt=... deep links with graceful fallback,
 * and normalizes compassQuestion + reflectionQuestion for Daily Speaking reps.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CompassBridge = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DECK_SLUG = "compass-speaking";
  var DECK_TITLE = "Compass Speaking";
  var DEFAULT_ANSWER =
    "Speak for 60 seconds: lead with your point, back it with one concrete example, and land the last sentence cleanly.";

  function cleanText(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function hashSlug(text) {
    var s = cleanText(text);
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return "compass-" + (h >>> 0).toString(36);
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
      question: prompt,
      answer: context || DEFAULT_ANSWER,
      domain: category || "Compass",
      deckSlug: DECK_SLUG,
      deckTitle: DECK_TITLE,
      pinned: isPinned,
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
    if (source !== "compass") return null;
    return {
      isCompass: true,
      promptId: cleanText(params.get("promptId")),
      prompt: cleanText(params.get("prompt")),
      category: cleanText(params.get("category")),
      context: cleanText(params.get("context")),
    };
  }

  function resolveDeepLinkCard(deepLink, compassDeck) {
    if (!deepLink || !deepLink.isCompass) return null;
    var cards = compassDeck && Array.isArray(compassDeck.cards) ? compassDeck.cards : [];
    if (deepLink.promptId) {
      for (var i = 0; i < cards.length; i++) {
        if (cards[i].id === deepLink.promptId) return cards[i];
      }
    }
    if (deepLink.prompt) {
      var id = deepLink.promptId || hashSlug(deepLink.prompt);
      var category = deepLink.category || "Compass";
      return {
        id: id,
        question: deepLink.prompt,
        answer: deepLink.context || DEFAULT_ANSWER,
        domain: category,
        deckSlug: DECK_SLUG,
        deckTitle: DECK_TITLE,
        pinned: false,
        compass: {
          id: id,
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
          id: cleanText(rep.compassQuestion.id) || hashSlug(ct),
          text: ct,
          category: cleanText(rep.compassQuestion.category),
        };
      }
    } else if (typeof rep.compassQuestion === "string" && rep.compassQuestion.trim()) {
      var cs = rep.compassQuestion.trim();
      compass = {
        id: hashSlug(cs),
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
    normalizePrompts: normalizePrompts,
    buildDeck: buildDeck,
    parseDeepLink: parseDeepLink,
    resolveDeepLinkCard: resolveDeepLinkCard,
    normalizeRepQuestions: normalizeRepQuestions,
    buildDeepLinkHref: buildDeepLinkHref,
    demoCompass: demoCompass,
    fetchCompass: fetchCompass,
  };
});
