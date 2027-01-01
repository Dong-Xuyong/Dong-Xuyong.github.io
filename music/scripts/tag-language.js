#!/usr/bin/env node
/**
 * Tag catalog language and fill obvious missing mainGenre values.
 *
 * Language:
 * - kana (ぁ-ヿ) -> Japanese
 * - Hangul -> Korean
 * - Han characters and no kana -> Chinese
 * - otherwise, a romanized title is Chinese when the artist is on the
 *   allowlist or already tagged Chinese elsewhere in the catalog
 * Existing non-empty language is kept unless it is clearly wrong
 * (Han title/artist, no kana, tagged Japanese).
 *
 * mainGenre is filled only when missing:
 * - strict majority of the same artist's other songs
 * - else a Chinese rap allowlist, and only for artists present here
 *
 * Usage:
 *   node music/scripts/tag-language.js          # dry run, print counts
 *   node music/scripts/tag-language.js --write  # update data/music.json
 */
var fs = require("fs");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var CATALOG = path.join(ROOT, "data", "music.json");
var WRITE = process.argv.indexOf("--write") !== -1;

var HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
var KANA = /[\u3040-\u30ff]/;
var HANGUL = /[\uac00-\ud7af\u1100-\u11ff]/;

// Romanized Chinese artists whose titles are often English.
var CHINESE_ARTIST_ALLOWLIST = [
  "ryan.b",
  "ryan.b.",
  "永彬ryan.b",
  "capper",
  "h3r3",
];

// Chinese rap artists. Only names that actually appear in the catalog are used.
// h3R3 and Ryan.B stay mixed, so majority vote decides those songs.
var RAP_ARTIST_ALLOWLIST = [
  "capper",
  "马思唯",
  "馬思唯",
  "higher brothers",
  "knowknow",
  "法老",
  "gai",
  "gai周延",
  "黄旭",
  "黃旭",
  "ty.",
  "艾福杰尼",
  "小鬼",
  "pg one",
  "vava",
  "宋宇宁",
  "宋宇寧",
];

function fold(s) {
  return String(s || "").normalize("NFKC").trim().toLowerCase();
}

function artistTokens(artist) {
  return String(artist || "")
    .split(/\s*(?:,|&|\/| feat\.? | ft\.? | x )\s*/i)
    .map(fold)
    .filter(Boolean);
}

function textOf(entry) {
  return String(entry.title || "") + " " + String(entry.artist || "");
}

function scriptLanguage(entry) {
  var text = textOf(entry);
  if (KANA.test(text)) return "Japanese";
  if (HANGUL.test(text)) return "Korean";
  if (HAN.test(text)) return "Chinese";
  return null;
}

function clearlyWrongJapanese(entry) {
  var text = textOf(entry);
  return entry.language === "Japanese" && HAN.test(text) && !KANA.test(text);
}

function counts(entries) {
  var languageChinese = 0;
  var languageJapanese = 0;
  var languageMissing = 0;
  var chineseRap = 0;
  var mainGenre = 0;
  entries.forEach(function (e) {
    if (e.language === "Chinese") languageChinese += 1;
    if (e.language === "Japanese") languageJapanese += 1;
    if (!e.language) languageMissing += 1;
    if (e.mainGenre) mainGenre += 1;
    if (e.language === "Chinese" && genreHas(e, "Hip-Hop/Rap")) chineseRap += 1;
  });
  return {
    songs: entries.length,
    languageChinese: languageChinese,
    languageJapanese: languageJapanese,
    languageMissing: languageMissing,
    chineseHipHop: chineseRap,
    mainGenreFilled: mainGenre,
  };
}

function genreHas(entry, name) {
  var labels = [];
  if (entry.mainGenre) labels.push(entry.mainGenre);
  (entry.genres || []).forEach(function (g) { labels.push(g); });
  (entry.genre || []).forEach(function (g) { labels.push(g); });
  return labels.some(function (g) { return String(g).toLowerCase() === name.toLowerCase(); });
}

function nameMatchesToken(token, name) {
  var next;
  token = fold(token);
  name = fold(name);
  if (!token || !name) return false;
  if (token === name) return true;
  if (token.indexOf(name) !== 0) return false;
  // 黄旭BooM and VaVa毛衍七. Short Latin names stay exact so "gai" does not match "gaia".
  if (HAN.test(name)) return true;
  if (name.length < 4) return false;
  next = token.charAt(name.length);
  return !!next && !/[a-z0-9.]/.test(next);
}

function tokenMatchesAny(token, names) {
  return names.some(function (name) { return nameMatchesToken(token, name); });
}

function buildChineseArtists(entries) {
  var set = {};
  CHINESE_ARTIST_ALLOWLIST.forEach(function (name) { set[fold(name)] = true; });
  entries.forEach(function (entry) {
    if (entry.language !== "Chinese") return;
    artistTokens(entry.artist).forEach(function (token) { set[token] = true; });
    set[fold(entry.artist)] = true;
  });
  return set;
}

function artistIsChinese(entry, chineseArtists) {
  var names = Object.keys(chineseArtists);
  if (chineseArtists[fold(entry.artist)]) return true;
  return artistTokens(entry.artist).some(function (token) {
    return chineseArtists[token] || tokenMatchesAny(token, names);
  });
}

function presentRapArtists(entries) {
  var present = [];
  RAP_ARTIST_ALLOWLIST.forEach(function (name) {
    var hit = entries.some(function (entry) {
      return artistTokens(entry.artist).concat([fold(entry.artist)]).some(function (token) {
        return nameMatchesToken(token, name);
      });
    });
    if (hit && present.indexOf(fold(name)) === -1) present.push(fold(name));
  });
  return present;
}

function artistIsRap(entry, rapArtists) {
  return artistTokens(entry.artist).concat([fold(entry.artist)]).some(function (token) {
    return tokenMatchesAny(token, rapArtists);
  });
}

function majorityGenre(entries, artist) {
  var votes = {};
  var total = 0;
  var best = null;
  var bestN = 0;
  var key = fold(artist);
  entries.forEach(function (entry) {
    if (fold(entry.artist) !== key || !entry.mainGenre) return;
    votes[entry.mainGenre] = (votes[entry.mainGenre] || 0) + 1;
    total += 1;
  });
  Object.keys(votes).forEach(function (genre) {
    if (votes[genre] > bestN) {
      best = genre;
      bestN = votes[genre];
    }
  });
  if (!total || bestN * 2 <= total) return null;
  return best;
}

function applyLanguage(entry, next, languageChanges) {
  if (!next || next === (entry.language || "")) return;
  languageChanges.push({
    id: entry.id,
    title: entry.title,
    artist: entry.artist,
    from: entry.language || "",
    to: next,
  });
  entry.language = next;
}

function tag(entries) {
  var chineseArtists;
  var rapArtists = presentRapArtists(entries);
  var japaneseReview = [];
  var languageChanges = [];
  var genreChanges = [];

  entries.forEach(function (entry) {
    var script = scriptLanguage(entry);
    if (entry.language === "Japanese" && HAN.test(textOf(entry))) {
      japaneseReview.push({
        id: entry.id,
        title: entry.title,
        artist: entry.artist,
        kana: KANA.test(textOf(entry)),
        action: clearlyWrongJapanese(entry)
          ? "retagged Chinese: Han characters, no kana"
          : "kept Japanese: kana present",
      });
    }
    if (clearlyWrongJapanese(entry)) {
      applyLanguage(entry, "Chinese", languageChanges);
      return;
    }
    if (entry.language) return;
    if (script) applyLanguage(entry, script, languageChanges);
  });

  // Second pass: romanized titles of artists now known to be Chinese.
  chineseArtists = buildChineseArtists(entries);
  entries.forEach(function (entry) {
    if (entry.language) return;
    if (artistIsChinese(entry, chineseArtists)) applyLanguage(entry, "Chinese", languageChanges);
  });

  entries.forEach(function (entry) {
    var majority;
    var next;
    if (entry.mainGenre) return;
    majority = majorityGenre(entries, entry.artist);
    next = majority;
    if (!next && artistIsRap(entry, rapArtists)) next = "Hip-Hop/Rap";
    if (!next) return;
    genreChanges.push({
      id: entry.id,
      title: entry.title,
      artist: entry.artist,
      mainGenre: next,
      via: majority ? "majority" : "rap-allowlist",
    });
    entry.mainGenre = next;
  });

  return {
    languageChanges: languageChanges,
    genreChanges: genreChanges,
    japaneseReview: japaneseReview,
    rapArtistsPresent: rapArtists.slice().sort(),
  };
}

function main() {
  var raw = fs.readFileSync(CATALOG, "utf8");
  var entries = JSON.parse(raw);
  var before = counts(entries);
  var report = tag(entries);
  var after = counts(entries);
  var kanaTaggedChinese = entries.filter(function (entry) {
    return KANA.test(textOf(entry)) && entry.language === "Chinese";
  }).map(function (entry) { return entry.id; });
  var out = {
    before: before,
    after: after,
    languageChanges: report.languageChanges.length,
    genreChanges: report.genreChanges.length,
    japaneseReview: report.japaneseReview,
    rapArtistsPresent: report.rapArtistsPresent,
    kanaTaggedChinese: kanaTaggedChinese,
    genreChangeSample: report.genreChanges,
  };
  console.log(JSON.stringify(out, null, 2));
  if (kanaTaggedChinese.length) {
    console.error("kana-titled songs tagged Chinese:", kanaTaggedChinese.join(", "));
    process.exitCode = 1;
  }
  if (!WRITE) {
    console.log("dry run; pass --write to update data/music.json");
    return;
  }
  fs.writeFileSync(CATALOG, JSON.stringify(entries, null, 2) + "\n");
  console.log("wrote", CATALOG);
}

main();
