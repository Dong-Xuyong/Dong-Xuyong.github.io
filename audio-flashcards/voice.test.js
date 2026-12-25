var assert = require("assert");
var Voice = require("./voice.js");

function memoryStorage() {
  var map = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem: function (k, v) { map[k] = String(v); },
  };
}

// 1. Default rate & pitch match natural human cadence
assert.strictEqual(Voice.DEFAULT_RATE, 0.96);
assert.strictEqual(Voice.DEFAULT_PITCH, 0.98);

// 2. Cue stripping + emoji/markdown cleanup
assert.strictEqual(
  Voice.stripCueTokens("[BREATHE] Lead with **one** idea , [PAUSE] then land [DROP PITCH] 🎤."),
  "Lead with one idea, then land."
);

// 3. English male neural/natural voice ranking avoids female & robotic defaults
var enVoices = [
  { name: "eSpeak English", lang: "en-US", voiceURI: "espeak-en" },
  { name: "Fred", lang: "en-US", voiceURI: "com.apple.speech.synthesis.voice.Fred" },
  { name: "Samantha", lang: "en-US", voiceURI: "com.apple.voice.compact.en-US.Samantha" },
  { name: "Microsoft Zira - English (United States)", lang: "en-US", voiceURI: "Microsoft Zira" },
  { name: "Google UK English Female", lang: "en-GB", voiceURI: "Google UK English Female" },
  { name: "Google UK English Male", lang: "en-GB", voiceURI: "Google UK English Male" },
  { name: "Daniel (Enhanced)", lang: "en-GB", voiceURI: "com.apple.voice.enhanced.en-GB.Daniel" },
  { name: "Microsoft Brian Online (Natural) - English (United States)", lang: "en-US", voiceURI: "ms-brian" },
  { name: "Microsoft AndrewMultilingual Online (Natural) - English (United States)", lang: "en-US", voiceURI: "ms-andrew" },
  { name: "Microsoft Duarte Online (Natural) - Portuguese (Portugal)", lang: "pt-PT", voiceURI: "ms-duarte" },
];

var pickedEn = Voice.pickVoice(enVoices, "en");
assert.strictEqual(pickedEn.voiceURI, "ms-andrew", "AndrewMultilingual Natural should rank #1 for English");

var rankedEn = Voice.rankVoices(enVoices, "en");
assert.ok(rankedEn.every(function (v) { return v.lang.indexOf("en") === 0; }), "only English voices ranked for en");
assert.ok(rankedEn.indexOf(enVoices[8]) < rankedEn.indexOf(enVoices[2]), "Andrew ranks ahead of Samantha");
assert.ok(rankedEn.indexOf(enVoices[6]) < rankedEn.indexOf(enVoices[3]), "Daniel (Enhanced) ranks ahead of Zira");
assert.ok(rankedEn.indexOf(enVoices[5]) < rankedEn.indexOf(enVoices[4]), "Google UK Male ranks ahead of Google UK Female");
assert.ok(rankedEn.indexOf(enVoices[5]) < rankedEn.indexOf(enVoices[0]), "Natural male ranks ahead of eSpeak");

// Picker list filters out robotic voices and focuses on male voices when >= 2 exist
var pickerEn = Voice.listPickerVoices(enVoices, "en");
assert.ok(pickerEn.length >= 4);
assert.ok(pickerEn.every(function (v) { return !Voice.isRobotic(v); }), "no robotic voices in picker");
assert.ok(pickerEn.every(function (v) { return Voice.isLikelyMale(v, "en"); }), "male voices prioritized in picker");

// 4. European Portuguese (pt-PT) prefers Duarte male pt-PT voice over female & pt-BR
var ptVoices = [
  { name: "Luciana", lang: "pt-BR", voiceURI: "luciana-br" },
  { name: "Microsoft Antonio Online (Natural) - Portuguese (Brazil)", lang: "pt-BR", voiceURI: "antonio-br" },
  { name: "Microsoft Raquel Online (Natural) - Portuguese (Portugal)", lang: "pt-PT", voiceURI: "raquel-pt" },
  { name: "Joana", lang: "pt-PT", voiceURI: "joana-pt" },
  { name: "Microsoft Duarte Online (Natural) - Portuguese (Portugal)", lang: "pt-PT", voiceURI: "duarte-pt" },
  { name: "Microsoft AndrewMultilingual Online (Natural) - English (United States)", lang: "en-US", voiceURI: "ms-andrew" },
];

var pickedPt = Voice.pickVoice(ptVoices, "pt-PT");
assert.strictEqual(pickedPt.voiceURI, "duarte-pt", "Duarte pt-PT male neural voice should rank #1 for pt-PT");

// 5. Persistence per language bucket
var store = memoryStorage();
Voice.savePreference("en", "com.apple.voice.enhanced.en-GB.Daniel", store);
Voice.savePreference("pt-PT", "duarte-pt", store);
assert.strictEqual(Voice.loadPreference("en", store), "com.apple.voice.enhanced.en-GB.Daniel");
assert.strictEqual(Voice.loadPreference("pt-PT", store), "duarte-pt");

var pickedSaved = Voice.pickVoice(enVoices, "en", Voice.loadPreference("en", store));
assert.strictEqual(pickedSaved.voiceURI, "com.apple.voice.enhanced.en-GB.Daniel", "saved preference overrides default");

// Falls back cleanly if saved URI is no longer installed
var pickedFallback = Voice.pickVoice(enVoices, "en", "missing-voice-uri");
assert.strictEqual(pickedFallback.voiceURI, "ms-andrew");

console.log("voice.test.js ok");
