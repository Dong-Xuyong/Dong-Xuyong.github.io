/**
 * Natural male voice engine for /audio-flashcards/.
 * Upgrades browser speechSynthesis fallback across dynamic Speaking prompts
 * (Compass prompts, Interview prompts, #voice-of-day, or fallback teleprompter TTS)
 * to always prefer natural/enhanced/neural male voices for the active language,
 * strips inline vocal cue tokens ([PAUSE], [SLOW], etc.), applies natural rate/pitch,
 * and exposes a compact localStorage-persisted Voice picker when multiple voices exist.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.SpeakingVoice = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DEFAULT_RATE = 0.96;
  var DEFAULT_PITCH = 0.98;
  var STORAGE_KEY = "speaking-voice-pref-v1";

  var EN_MALE_TIER1 = ["andrew", "brian", "guy", "ryan"];
  var EN_MALE_TIER2 = [
    "daniel", "alex", "aaron", "arthur", "christopher", "eric", "steffan",
    "davis", "tony", "brandon", "oliver", "evan", "nathan", "gordon",
    "lee", "reed", "rishi", "malcolm", "jamie", "liam", "william",
    "george", "james", "david", "mark", "thomas", "benjamin", "nicholas",
  ];
  var PT_MALE_TIER1 = ["duarte", "cristiano"];
  var PT_MALE_TIER2 = [
    "jorge", "antonio", "antónio", "pedro", "tiago", "miguel",
    "joao", "joão", "henrique", "diogo", "carlos", "daniel",
  ];
  var FEMALE_NAMES = [
    "samantha", "victoria", "karen", "moira", "tessa", "fiona", "veena",
    "zira", "jenny", "aria", "ava", "emma", "sonia", "libby", "hazel",
    "susan", "heera", "linda", "catherine", "allison", "kate", "serena",
    "martha", "stephanie", "claire", "emily", "zoe", "sara", "sarah",
    "raquel", "fernanda", "ines", "inês", "joana", "catarina", "francisca",
    "luciana", "maria", "sofia", "helena", "female", "feminin", "woman",
  ];
  var ROBOTIC_NAMES = [
    "espeak", "compact", "eloquence", "albert", "bad news", "bahh",
    "bells", "boing", "bubbles", "cellos", "fred", "good news",
    "hysterical", "junior", "kathy", "organ", "princess", "ralph",
    "trinoids", "whisper", "zarvox", "wobble", "superstar",
    "eddy", "flo", "grandma", "grandpa", "jacques", "rocko", "sandy", "shelley",
  ];

  var speakTimer = 0;
  var speakToken = 0;

  function cleanStr(val) {
    return String(val == null ? "" : val).trim();
  }

  function langBucket(lang) {
    var low = cleanStr(lang).toLowerCase();
    if (low.indexOf("pt") === 0) return "pt-PT";
    return "en";
  }

  function stripCueTokens(text) {
    var s = String(text == null ? "" : text);
    s = s.replace(/\[(?:PAUSE|SLOW|EMPHASIZE|DROP PITCH|LOUDER|BREATHE)\]/gi, " ");
    s = s.replace(/\[[A-Z][A-Z0-9\s-]{1,24}\]/g, " ");
    s = s.replace(/\*\*/g, "");
    try { s = s.replace(/\p{Extended_Pictographic}/gu, ""); } catch (err) { /* keep text */ }
    s = s.replace(/[\u200D\uFE0E\uFE0F]/g, "");
    s = s.replace(/\s+([.,;:!?])/g, "$1");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  function hasWord(haystack, word) {
    if (!haystack || !word) return false;
    var escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(?:^|[^a-z\\u00c0-\\u024f])" + escaped + "(?:$|[^a-z\\u00c0-\\u024f])", "i").test(haystack);
  }

  function matchesAny(haystack, list) {
    for (var i = 0; i < list.length; i++) {
      if (hasWord(haystack, list[i])) return true;
    }
    return false;
  }

  function isRobotic(voice) {
    var name = cleanStr(voice && voice.name).toLowerCase();
    var uri = cleanStr(voice && voice.voiceURI).toLowerCase();
    var full = name + " " + uri;
    for (var i = 0; i < ROBOTIC_NAMES.length; i++) {
      if (full.indexOf(ROBOTIC_NAMES[i]) !== -1) return true;
    }
    return false;
  }

  function isLikelyFemale(voice) {
    var name = cleanStr(voice && voice.name).toLowerCase();
    var uri = cleanStr(voice && voice.voiceURI).toLowerCase();
    var full = name + " " + uri;
    return matchesAny(full, FEMALE_NAMES);
  }

  function isLikelyMale(voice, lang) {
    var bucket = langBucket(lang);
    var name = cleanStr(voice && voice.name).toLowerCase();
    var uri = cleanStr(voice && voice.voiceURI).toLowerCase();
    var full = name + " " + uri;
    if (hasWord(full, "female") || hasWord(full, "feminin")) return false;
    if (hasWord(full, "male") || hasWord(full, "masculin")) return true;
    if (bucket === "pt-PT") {
      return matchesAny(full, PT_MALE_TIER1) || matchesAny(full, PT_MALE_TIER2);
    }
    return matchesAny(full, EN_MALE_TIER1) || matchesAny(full, EN_MALE_TIER2);
  }

  function langMatchScore(voiceLang, targetLang) {
    var vl = cleanStr(voiceLang).toLowerCase().replace(/_/g, "-");
    var bucket = langBucket(targetLang);
    if (bucket === "pt-PT") {
      if (vl === "pt-pt") return 50;
      if (vl === "pt") return 20;
      if (vl.indexOf("pt-") === 0) return 10;
      return -1000;
    }
    if (vl === "en-us" || vl === "en-gb") return 32;
    if (vl === "en-au" || vl === "en-ca" || vl === "en-ie" || vl === "en-nz") return 24;
    if (vl === "en" || vl.indexOf("en-") === 0) return 16;
    return -1000;
  }

  function scoreVoice(voice, lang) {
    if (!voice || typeof voice !== "object") return -9999;
    var langScore = langMatchScore(voice.lang, lang);
    if (langScore < 0) return -1000;

    var bucket = langBucket(lang);
    var name = cleanStr(voice.name).toLowerCase();
    var uri = cleanStr(voice.voiceURI).toLowerCase();
    var full = name + " " + uri;
    var score = langScore;

    if (isRobotic(voice)) score -= 500;

    if (bucket === "pt-PT") {
      if (matchesAny(full, PT_MALE_TIER1)) score += 140;
      else if (matchesAny(full, PT_MALE_TIER2)) score += 105;
      else if (hasWord(full, "male") || hasWord(full, "masculin")) score += 90;
    } else {
      if (matchesAny(full, EN_MALE_TIER1)) score += 130;
      else if (matchesAny(full, EN_MALE_TIER2)) score += 100;
      else if (hasWord(full, "male")) score += 88;
    }

    if (isLikelyFemale(voice)) score -= 130;

    if (full.indexOf("multilingual") !== -1) score += 36;
    if (full.indexOf("neural") !== -1) score += 34;
    if (full.indexOf("natural") !== -1) score += 34;
    if (full.indexOf("enhanced") !== -1) score += 30;
    if (full.indexOf("premium") !== -1) score += 30;
    if (full.indexOf("online") !== -1) score += 18;
    if (full.indexOf("siri") !== -1) score += 18;
    if (full.indexOf("microsoft") !== -1) score += 10;
    if (full.indexOf("google") !== -1) score += 12;

    if (voice.localService === false && full.indexOf("online") !== -1) score += 6;
    return score;
  }

  function rankVoices(voices, lang) {
    if (!Array.isArray(voices)) return [];
    var bucket = langBucket(lang);
    var scored = [];
    for (var i = 0; i < voices.length; i++) {
      var v = voices[i];
      if (!v) continue;
      var sc = scoreVoice(v, bucket);
      if (sc <= -900) continue;
      scored.push({ voice: v, score: sc, idx: i });
    }
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return cleanStr(a.voice.name).localeCompare(cleanStr(b.voice.name)) || (a.idx - b.idx);
    });
    return scored.map(function (row) { return row.voice; });
  }

  function listPickerVoices(voices, lang) {
    var ranked = rankVoices(voices, lang);
    if (!ranked.length) return [];
    var clean = ranked.filter(function (v) { return !isRobotic(v); });
    var pool = clean.length ? clean : ranked;
    var males = pool.filter(function (v) { return isLikelyMale(v, lang); });
    if (males.length >= 2) return males;
    var nonFemale = pool.filter(function (v) { return !isLikelyFemale(v); });
    if (nonFemale.length >= 2) return nonFemale;
    return pool;
  }

  function voiceId(voice) {
    if (!voice) return "";
    return cleanStr(voice.voiceURI) || cleanStr(voice.name);
  }

  function shortLabel(voice) {
    if (!voice) return "System voice";
    var name = cleanStr(voice.name) || cleanStr(voice.voiceURI) || "Voice";
    name = name
      .replace(/^Microsoft\s+/i, "")
      .replace(/\s+Online\s+\(Natural\)/i, " (Natural)")
      .replace(/\s+-\s+English\s+\([^)]+\)/i, "")
      .replace(/\s+-\s+Portuguese\s+\([^)]+\)/i, "")
      .replace(/\s+Multilingual/i, "");
    var lang = cleanStr(voice.lang);
    return lang ? name + " · " + lang : name;
  }

  function storageOf(storage) {
    if (storage) return storage;
    try { return globalThis.localStorage; } catch (err) { return null; }
  }

  function loadAllPrefs(storage) {
    var store = storageOf(storage);
    if (!store) return {};
    try {
      var raw = store.getItem(STORAGE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (err) {
      return {};
    }
  }

  function loadPreference(lang, storage) {
    var prefs = loadAllPrefs(storage);
    var bucket = langBucket(lang);
    return typeof prefs[bucket] === "string" ? prefs[bucket] : "";
  }

  function savePreference(lang, id, storage) {
    var store = storageOf(storage);
    if (!store) return;
    var prefs = loadAllPrefs(store);
    var bucket = langBucket(lang);
    if (id) prefs[bucket] = String(id);
    else delete prefs[bucket];
    try { store.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch (err) { /* private mode */ }
  }

  function pickVoice(voices, lang, savedUri) {
    var ranked = rankVoices(voices, lang);
    if (!ranked.length) return null;
    var want = cleanStr(savedUri);
    if (want) {
      for (var i = 0; i < ranked.length; i++) {
        if (voiceId(ranked[i]) === want || cleanStr(ranked[i].name) === want) {
          return ranked[i];
        }
      }
    }
    return ranked[0];
  }

  function isSupported() {
    return typeof globalThis !== "undefined" &&
      !!(globalThis.speechSynthesis && typeof globalThis.speechSynthesis.speak === "function" &&
        typeof globalThis.SpeechSynthesisUtterance === "function");
  }

  function getVoices() {
    if (!isSupported()) return [];
    try {
      var list = globalThis.speechSynthesis.getVoices();
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return [];
    }
  }

  function stop() {
    speakToken += 1;
    if (speakTimer) {
      clearTimeout(speakTimer);
      speakTimer = 0;
    }
    if (!isSupported()) return;
    try { globalThis.speechSynthesis.cancel(); } catch (err) { /* already quiet */ }
  }

  function speak(text, opts) {
    var options = opts || {};
    var cleaned = stripCueTokens(text);
    if (!cleaned || !isSupported()) {
      if (options.onEnd) options.onEnd();
      return false;
    }
    stop();
    var myToken = ++speakToken;
    var lang = options.lang || "en";
    var bucket = langBucket(lang);
    var saved = options.voiceUri != null ? options.voiceUri : loadPreference(bucket);
    var voice = pickVoice(getVoices(), bucket, saved);
    var utter = new globalThis.SpeechSynthesisUtterance(cleaned);
    var rateMul = typeof options.speed === "number" && options.speed > 0 ? options.speed : 1;
    utter.rate = (typeof options.rate === "number" && options.rate > 0 ? options.rate : DEFAULT_RATE) * rateMul;
    utter.pitch = typeof options.pitch === "number" && options.pitch > 0 ? options.pitch : DEFAULT_PITCH;
    utter.lang = bucket === "pt-PT" ? "pt-PT" : "en-US";
    if (voice) {
      utter.voice = voice;
      if (voice.lang) utter.lang = voice.lang;
    }
    utter.onstart = function () {
      if (myToken !== speakToken) return;
      if (options.onStart) options.onStart();
    };
    utter.onboundary = function (ev) {
      if (myToken !== speakToken) return;
      if (options.onBoundary) options.onBoundary(ev);
    };
    utter.onend = function () {
      if (myToken !== speakToken) return;
      if (options.onEnd) options.onEnd();
    };
    utter.onerror = function () {
      if (myToken !== speakToken) return;
      if (options.onError) options.onError();
      else if (options.onEnd) options.onEnd();
    };
    speakTimer = setTimeout(function () {
      speakTimer = 0;
      if (myToken !== speakToken) return;
      try {
        globalThis.speechSynthesis.speak(utter);
      } catch (err) {
        if (options.onEnd) options.onEnd();
      }
    }, 30);
    return true;
  }

  function mountPicker(container, opts) {
    if (!container) return function () {};
    var options = opts || {};
    var bucket = langBucket(options.lang || "en");

    function render() {
      var choices = listPickerVoices(getVoices(), bucket);
      if (choices.length < 2) {
        container.hidden = true;
        container.textContent = "";
        return;
      }
      var saved = loadPreference(bucket);
      var picked = pickVoice(choices, bucket, saved) || choices[0];
      var selectedId = voiceId(picked);

      container.hidden = false;
      container.textContent = "";

      var wrap = document.createElement("label");
      wrap.className = "sp-voice-picker";

      var tag = document.createElement("span");
      tag.className = "sp-voice-label";
      tag.textContent = "Voice";

      var sel = document.createElement("select");
      sel.className = "sp-voice-select";
      sel.setAttribute("aria-label", "Speaking voice");

      choices.forEach(function (v) {
        var opt = document.createElement("option");
        var id = voiceId(v);
        opt.value = id;
        opt.textContent = shortLabel(v);
        if (id === selectedId) opt.selected = true;
        sel.appendChild(opt);
      });

      sel.addEventListener("change", function () {
        savePreference(bucket, sel.value);
        if (typeof options.onChange === "function") {
          var next = pickVoice(choices, bucket, sel.value);
          options.onChange(next);
        }
      });

      wrap.appendChild(tag);
      wrap.appendChild(sel);
      container.appendChild(wrap);
    }

    render();
    var onChanged = function () { render(); };
    if (isSupported() && typeof globalThis.speechSynthesis.addEventListener === "function") {
      globalThis.speechSynthesis.addEventListener("voiceschanged", onChanged);
      return function () {
        try { globalThis.speechSynthesis.removeEventListener("voiceschanged", onChanged); } catch (err) { /* noop */ }
      };
    }
    return function () {};
  }

  return {
    DEFAULT_RATE: DEFAULT_RATE,
    DEFAULT_PITCH: DEFAULT_PITCH,
    STORAGE_KEY: STORAGE_KEY,
    langBucket: langBucket,
    stripCueTokens: stripCueTokens,
    isRobotic: isRobotic,
    isLikelyMale: isLikelyMale,
    isLikelyFemale: isLikelyFemale,
    scoreVoice: scoreVoice,
    rankVoices: rankVoices,
    listPickerVoices: listPickerVoices,
    voiceId: voiceId,
    shortLabel: shortLabel,
    loadPreference: loadPreference,
    savePreference: savePreference,
    pickVoice: pickVoice,
    isSupported: isSupported,
    getVoices: getVoices,
    speak: speak,
    stop: stop,
    mountPicker: mountPicker,
  };
});
