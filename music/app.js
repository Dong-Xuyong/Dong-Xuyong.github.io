/**
 * Music. Filters: OR inside a group, AND across groups.
 * One YouTube player. A playlist advances only after its last video.
 */
(function (root) {
  "use strict";

  var GROUPS = ["use", "genre", "moods", "mood", "playlist", "artist", "language", "decade", "tempo", "energy"];
  var ARTIST_CHIP_LIMIT = 30;
  var GENRE_CHIP_LIMIT = 15;
  var WATCH_VIDEOS_LIMIT = 50;
  // Traditional -> Simplified Chinese (OpenCC t2s), loaded lazily from jsDelivr.
  // Same-origin copy of opencc-js@1.4.2 dist/umd/t2cn.js: no CDN dependency (Brave Shields etc.).
  var OPENCC_URL = "opencc-t2cn.js?v=1";
  var CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
  var simp = { convert: null, loading: false, failed: false };
  // Same-origin copy of pinyin-pro@3.29.5 dist/index.js. Tone marks and word-context
  // polyphones, no CDN. Loaded only when lyrics contain Chinese characters.
  var PINYIN_URL = "pinyin-pro.js?v=1";
  var PINYIN_OPTS = { toneType: "symbol", type: "all", nonZh: "consecutive" };
  var py = { fn: null, loading: false, failed: false };
  // Last player state reported by onStateChange (-1 UNSTARTED, 0 ENDED, 1 PLAYING, 2 PAUSED, 3 BUFFERING, 5 CUED).
  var playerState = null;
  var karaokeTimer = null;
  // Chinese genre words -> the English genre words they stand for (Simplified and Traditional).
  var GENRE_ALIASES = [
    [["\u6d41\u884c"], ["pop"]],
    [["\u534e\u8bed\u6d41\u884c", "\u83ef\u8a9e\u6d41\u884c", "\u56fd\u8bed\u6d41\u884c", "\u570b\u8a9e\u6d41\u884c", "\u534e\u8bed", "\u83ef\u8a9e"], ["c-pop", "mandopop"]],
    [["\u7ca4\u8bed\u6d41\u884c", "\u7cb5\u8a9e\u6d41\u884c", "\u7ca4\u8bed", "\u7cb5\u8a9e"], ["cantopop", "c-pop"]],
    [["\u6447\u6eda", "\u6416\u6efe", "\u6447\u6efe"], ["rock"]],
    [["\u8bf4\u5531", "\u8aaa\u5531", "\u563b\u54c8"], ["hip-hop", "rap"]],
    [["\u6c11\u8c23", "\u6c11\u8b21"], ["folk", "singer/songwriter"]],
    [["\u7535\u5b50", "\u96fb\u5b50", "\u821e\u66f2"], ["electronic", "dance"]],
    [["\u7235\u58eb"], ["jazz"]],
    [["\u53e4\u5178"], ["classical"]],
    [["\u7075\u9b42", "\u9748\u9b42", "\u8282\u594f\u5e03\u9c81\u65af", "\u7bc0\u594f\u85cd\u8abf"], ["r&b", "soul"]],
    [["\u62c9\u4e01", "\u62c9\u4e01"], ["latin"]],
    [["\u4e61\u6751", "\u9109\u6751"], ["country"]],
    [["\u72ec\u7acb", "\u7368\u7acb"], ["indie", "alternative"]],
    [["\u91d1\u5c5e", "\u91d1\u5c6c"], ["metal"]],
    [["\u539f\u58f0", "\u914d\u4e50", "\u914d\u6a02"], ["soundtrack"]],
    [["\u94a2\u7434", "\u92fc\u7434"], ["piano"]],
  ];
  var USES = [
    { id: "driving", label: "🚗 Driving" },
    { id: "gym", label: "🏋️ Gym" },
    { id: "focus", label: "🎯 Focus" },
    { id: "rest", label: "😌 Rest" },
    { id: "workout", label: "💪 Workout" },
    { id: "karaoke", label: "🎤 Karaoke" },
    { id: "party", label: "🎉 Party" },
  ];
  var TEMPOS = ["<100 BPM", "100\u2013120 BPM", ">120 BPM"];
  var ENERGIES = ["low", "medium", "high"];
  var FILTER_KEY = "music-filters";
  var FAV_KEY = "music-favorites";
  var PLAYS_KEY = "music-plays";
  var LIBRARY_KEY = "music-library";

  function blankFilters() {
    return { use: [], genre: [], moods: [], mood: [], playlist: [], artist: [], language: [], decade: [], tempo: [], energy: [] };
  }

  function anySelected(filters) {
    var i;
    if (!filters) return false;
    for (i = 0; i < GROUPS.length; i++) {
      if (filters[GROUPS[i]] && filters[GROUPS[i]].length) return true;
    }
    return false;
  }

  function toggleFilter(filters, group, value) {
    var next = blankFilters();
    var i;
    var list;
    for (i = 0; i < GROUPS.length; i++) {
      next[GROUPS[i]] = filters && filters[GROUPS[i]] ? filters[GROUPS[i]].slice() : [];
    }
    list = next[group];
    if (!list) return next;
    i = list.indexOf(value);
    if (i === -1) list.push(value);
    else list.splice(i, 1);
    return next;
  }

  function tempoBucket(bpm) {
    if (typeof bpm !== "number" || !isFinite(bpm)) return "";
    if (bpm < 100) return "<100 BPM";
    if (bpm <= 120) return "100\u2013120 BPM";
    return ">120 BPM";
  }

  function labelEnergy(value) {
    if (!value) return "";
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function includesOne(selected, values) {
    var i;
    var j;
    if (!selected || !selected.length) return true;
    for (i = 0; i < selected.length; i++) {
      for (j = 0; j < values.length; j++) {
        if (selected[i] === values[j]) return true;
      }
    }
    return false;
  }

  // ---- Traditional -> Simplified Chinese, display time only ----
  function hasCjk(text) {
    return CJK_RE.test(String(text || ""));
  }

  // Returns the Simplified form once OpenCC is loaded; otherwise the original.
  function toSimplified(text) {
    var str = String(text == null ? "" : text);
    if (!simp.convert || !hasCjk(str)) return str;
    try { return simp.convert(str); } catch (err) { return str; }
  }

  // A tone-marked syllable, not a copy of the character and not another hanzi.
  function isPinyinSyllable(result, origin) {
    if (!result || result === origin) return false;
    if (CJK_RE.test(result)) return false;
    return /[A-Za-z\u00C0-\u024F]/.test(result);
  }

  function isSingleChar(str) {
    if (!str) return false;
    if (str.length === 1) return true;
    if (str.length !== 2) return false;
    var hi = str.charCodeAt(0);
    var lo = str.charCodeAt(1);
    return hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF;
  }

  // Simplified text split into hanzi (with pinyin) and plain runs.
  // Plain runs keep English, numbers, spaces and punctuation together.
  function lyricUnits(text) {
    var shown = toSimplified(String(text == null ? "" : text));
    var tokens;
    var out;
    var i;
    var tok;
    var origin;
    var syllable;
    var last;
    var joined;
    if (!shown) return [];
    if (!py.fn || !hasCjk(shown)) return [{ kind: "plain", text: shown }];
    try {
      tokens = py.fn(shown, PINYIN_OPTS);
    } catch (err) {
      return [{ kind: "plain", text: shown }];
    }
    if (!tokens || !tokens.length) return [{ kind: "plain", text: shown }];
    out = [];
    for (i = 0; i < tokens.length; i++) {
      tok = tokens[i] || {};
      origin = tok.origin == null ? "" : String(tok.origin);
      if (!origin) continue;
      syllable = tok.result == null ? "" : String(tok.result);
      if (tok.isZh && isSingleChar(origin) && isPinyinSyllable(syllable, origin)) {
        out.push({ kind: "py", text: origin, py: syllable });
        continue;
      }
      last = out[out.length - 1];
      if (last && last.kind === "plain") last.text += origin;
      else out.push({ kind: "plain", text: origin });
    }
    if (!out.length) return [{ kind: "plain", text: shown }];
    joined = "";
    for (i = 0; i < out.length; i++) joined += out[i].text;
    // Keep the line intact if the engine drops or inserts characters.
    if (joined !== shown) return [{ kind: "plain", text: shown }];
    return out;
  }

  function simpTitle(entry) {
    return toSimplified(entry && entry.title);
  }

  function simpArtist(entry) {
    return toSimplified(entry && entry.artist);
  }

  // Load pinyin-pro only when lyrics on screen have CJK characters.
  function ensurePinyin(text) {
    if (py.fn || py.loading || py.failed) return;
    if (text != null && !hasCjk(text)) return;
    if (root.pinyinPro && typeof root.pinyinPro.pinyin === "function") {
      py.fn = root.pinyinPro.pinyin;
      return;
    }
    if (typeof document === "undefined") return;
    py.loading = true;
    var sc = document.createElement("script");
    sc.src = PINYIN_URL;
    sc.async = true;
    sc.onload = function () {
      py.loading = false;
      if (root.pinyinPro && typeof root.pinyinPro.pinyin === "function") py.fn = root.pinyinPro.pinyin;
      if (!py.fn) { py.failed = true; return; }
      onPinyinReady();
    };
    sc.onerror = function () {
      py.loading = false;
      py.failed = true;
    };
    document.head.appendChild(sc);
  }

  // Re-render lyric lines once readings are available. Titles stay as they are.
  function onPinyinReady() {
    var id = hashId();
    var entry = id ? findEntry(id) : null;
    var box;
    var rec;
    var ke;
    if (entry) {
      box = document.getElementById("lyrics-body");
      rec = readLyricsCache(entry.id);
      if (box && rec && !box.classList.contains("is-loading")) renderLyricsInto(box, entry, rec);
    }
    if (karaoke.open) {
      ke = findEntry(karaoke.entryId);
      if (ke) fillKaraoke(ke);
    }
  }

  // Load OpenCC only when something on screen has CJK characters.
  function ensureSimplifier(text) {
    if (simp.convert || simp.loading || simp.failed) return;
    if (text != null && !hasCjk(text)) return;
    if (typeof document === "undefined") return;
    simp.loading = true;
    var sc = document.createElement("script");
    sc.src = OPENCC_URL;
    sc.async = true;
    sc.onload = function () {
      simp.loading = false;
      try {
        var O = root.OpenCC;
        if (O && O.Converter) simp.convert = O.Converter({ from: "tw", to: "cn" });
      } catch (err) {}
      if (!simp.convert) { simp.failed = true; flushSimplifierWaiters(); return; }
      onSimplifierReady();
      flushSimplifierWaiters();
    };
    sc.onerror = function () {
      simp.loading = false;
      simp.failed = true; // CDN failed: keep showing the original text.
      flushSimplifierWaiters();
    };
    document.head.appendChild(sc);
  }

  var simpWaiters = [];
  function flushSimplifierWaiters() {
    var q = simpWaiters;
    simpWaiters = [];
    q.forEach(function (fn) { fn(); });
  }

  // Lyrics matching for CJK songs needs OpenCC before Traditional LRCLIB
  // titles/artists can be compared with Simplified library entries.
  function whenSimplifierReady(text) {
    if (simp.convert || simp.failed) return Promise.resolve();
    if (typeof document === "undefined") return Promise.resolve();
    if (!simp.loading && text != null && !hasCjk(text)) return Promise.resolve();
    return new Promise(function (resolve) {
      simpWaiters.push(resolve);
      ensureSimplifier(hasCjk(text) ? text : "\u6c49\u5b57");
      if (!simp.loading && (simp.convert || simp.failed)) flushSimplifierWaiters();
    });
  }

  // Re-render what is on screen so it switches to Simplified in place.
  function onSimplifierReady() {
    var id = hashId();
    var entry = id ? findEntry(id) : null;
    var box;
    var rec;
    var y = window.scrollY;
    if (entry) {
      var t = document.querySelector(".detail-title");
      var a = document.querySelector(".detail-artist");
      if (t) t.textContent = simpTitle(entry);
      if (a) a.textContent = simpArtist(entry);
      box = document.getElementById("lyrics-body");
      rec = readLyricsCache(entry.id);
      if (box && rec && !box.classList.contains("is-loading")) renderLyricsInto(box, entry, rec);
    } else {
      Array.prototype.forEach.call(document.querySelectorAll(".card[data-id]"), function (card) {
        var e = findEntry(card.getAttribute("data-id"));
        var ct = card.querySelector(".card-title");
        var ca = card.querySelector(".card-artist");
        if (!e) return;
        if (ct) ct.textContent = simpTitle(e);
        if (ca) ca.textContent = simpArtist(e);
      });
      window.scrollTo(0, y);
    }
    renderNow();
    if (karaoke.open) {
      var ke = findEntry(karaoke.entryId);
      if (ke) fillKaraoke(ke);
    }
    var playing = currentId ? findEntry(currentId) : null;
    if (playing) updateMediaSession();
    if (query) render();
  }

  // All genre labels of a song: main genre first, then sub-genres, then the library's own genre tags.
  function genreLabels(entry) {
    var out = [];
    function add(g) {
      if (!g) return;
      if (out.some(function (o) { return o.toLowerCase() === String(g).toLowerCase(); })) return;
      out.push(g);
    }
    add(entry && entry.mainGenre);
    ((entry && entry.genres) || []).forEach(add);
    ((entry && entry.genre) || []).forEach(add);
    return out;
  }

  // Search terms for a query: the query itself plus English genre words for a Chinese genre word.
  function genreQueryTerms(q) {
    var terms = [];
    var text = toSimplified(String(q || "").trim().toLowerCase());
    GENRE_ALIASES.forEach(function (pair) {
      var hit = pair[0].some(function (w) { return toSimplified(w) === text; });
      if (hit) pair[1].forEach(function (t) { if (terms.indexOf(t) === -1) terms.push(t); });
    });
    return terms;
  }

  // NetEase mood categories: English name -> Chinese words (Simplified and Traditional).
  var MOOD_WORDS = {
    Liked: ["\u559c\u6b22", "\u6211\u559c\u6b22\u7684\u97f3\u4e50"],
    Happy: ["\u5feb\u4e50", "\u5f00\u5fc3"],
    Sad: ["\u60b2\u4f24", "\u96be\u8fc7", "\u96e3\u904e", "sadness"],
    Rock: ["\u6447\u6eda", "\u6416\u6efe", "\u6447\u6efe"],
    Rap: ["\u8bf4\u5531", "\u8aaa\u5531", "\u563b\u54c8"],
    Chill: ["\u653e\u677e"],
    Romance: ["\u6d6a\u6f2b"],
    Workout: ["\u5065\u8eab"],
    Energetic: ["\u95ea\u7535", "\u9583\u96fb", "lightning"],
    Nostalgic: ["\u601d\u5ff5", "\u6000\u65e7", "\u61f7\u820a"],
    Moonlight: ["\u6708\u5149"],
    Chilly: ["\u5bd2\u610f"],
    Party: ["\u6d3e\u5bf9", "\u6d3e\u5c0d", "hometown party"],
  };
  var MOOD_ORDER = ["Liked", "Happy", "Sad", "Rock", "Rap", "Chill", "Romance", "Workout", "Energetic", "Nostalgic", "Moonlight", "Chilly", "Party"];

  function moodLabels(entry) {
    return (entry && Array.isArray(entry.moods)) ? entry.moods : [];
  }

  // Moods of a song plus their Chinese words, for search.
  function moodSearchText(entry) {
    var out = [];
    moodLabels(entry).forEach(function (m) {
      out.push(m);
      (MOOD_WORDS[m] || []).forEach(function (w) { out.push(w); });
    });
    return out;
  }

  function haystack(entry) {
    var parts = [entry.title || "", entry.artist || ""];
    var i;
    if (typeof entry.bpm === "number") parts.push(String(entry.bpm));
    genreLabels(entry).forEach(function (g) { parts.push(g); });
    moodSearchText(entry).forEach(function (m) { parts.push(m); });
    for (i = 0; i < (entry.use || []).length; i++) parts.push(entry.use[i]);
    if (entry.energy) parts.push(entry.energy);
    for (i = 0; i < (entry.playlists || []).length; i++) parts.push(entry.playlists[i]);
    if (simp.convert) {
      parts.push(toSimplified(entry.title || ""));
      parts.push(toSimplified(entry.artist || ""));
    }
    if (entry.language) parts.push(entry.language);
    if (entry.decade) parts.push(entry.decade);
    if (typeof entry.year === "number") parts.push(String(entry.year));
    return parts.join("\n").toLowerCase();
  }

  function matches(entry, filters, query) {
    var f = filters || blankFilters();
    var q = String(query || "").trim().toLowerCase();
    var tempo;
    if (!entry) return false;
    if (!includesOne(f.use, entry.use || [])) return false;
    if (!includesOne(f.genre, genreLabels(entry))) return false;
    if (!includesOne(f.moods, moodLabels(entry))) return false;
    if (!includesOne(f.mood, entry.mood || [])) return false;
    if (!includesOne(f.playlist, entry.playlists || [])) return false;
    if (!includesOne(f.artist, entry.artist ? [entry.artist] : [])) return false;
    tempo = tempoBucket(entry.bpm);
    if (f.tempo && f.tempo.length && (!tempo || f.tempo.indexOf(tempo) === -1)) return false;
    if (!includesOne(f.energy, entry.energy ? [entry.energy] : [])) return false;
    if (!includesOne(f.language, entry.language ? [entry.language] : [])) return false;
    if (!includesOne(f.decade, entry.decade ? [entry.decade] : [])) return false;
    if (q && haystack(entry).indexOf(q) === -1 && haystack(entry).indexOf(toSimplified(q)) === -1) {
      var gt = genreQueryTerms(q);
      var hay = haystack(entry);
      if (!gt.some(function (t) { return hay.indexOf(t) !== -1; })) return false;
    }
    return true;
  }

  function applyFilters(entries, filters, query, library) {
    var list = Array.isArray(entries) ? entries : [];
    var out = [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (!matches(list[i], filters, query)) continue;
      if (library && library.favoritesOnly && !isFavorite(list[i], library.favorites)) continue;
      out.push(list[i]);
    }
    return out;
  }

  function orderByBpm(entries, on) {
    var list = (entries || []).slice();
    if (!on) return list;
    list.sort(function (a, b) {
      var an = typeof a.bpm === "number" ? a.bpm : Infinity;
      var bn = typeof b.bpm === "number" ? b.bpm : Infinity;
      return an - bn;
    });
    return list;
  }

  function indexOfId(entries, id) {
    var i;
    if (!id) return -1;
    for (i = 0; i < entries.length; i++) {
      if (entries[i] && entries[i].id === id) return i;
    }
    return -1;
  }

  function nextId(entries, id) {
    var i;
    if (!entries || !entries.length || !id) return null;
    i = indexOfId(entries, id);
    if (i === -1) return entries[0].id;
    if (i + 1 < entries.length) return entries[i + 1].id;
    return null;
  }

  function prevId(entries, id) {
    var i;
    if (!entries || !entries.length || !id) return null;
    i = indexOfId(entries, id);
    if (i === -1) return entries[entries.length - 1].id;
    if (i > 0) return entries[i - 1].id;
    return null;
  }

  // Previous restarts the current song after 3s; before that it goes to the
  // previous queue item, or nowhere when this song is already first.
  function prevTarget(entries, id, time) {
    if (id && typeof time === "number" && isFinite(time) && time > 3) return id;
    return prevId(entries, id);
  }

  // True only when the player reports the last playlist index.
  function playlistEnded(index, length) {
    if (typeof length !== "number" || length < 1) return false;
    if (typeof index !== "number" || index < 0) return false;
    return index >= length - 1;
  }

  function chipGroups(entries) {
    var list = Array.isArray(entries) ? entries : [];
    var useCount = {};
    var genre = [];
    var genrePrimaryCount = {};
    var genreMatchCount = {};
    var mood = [];
    var moods = [];
    var moodCount = {};
    var artist = [];
    var playlist = [];
    var playlistCount = {};
    var artistCount = {};
    var tempoCount = {};
    var energyCount = {};
    var language = [];
    var languageCount = {};
    var decade = [];
    var decadeCount = {};
    var i;
    var j;
    var entry;
    var tempo;
    var seen;
    for (i = 0; i < list.length; i++) {
      entry = list[i];
      if (!entry) continue;
      seen = {};
      for (j = 0; j < (entry.use || []).length; j++) {
        if (!seen[entry.use[j]]) {
          seen[entry.use[j]] = true;
          useCount[entry.use[j]] = (useCount[entry.use[j]] || 0) + 1;
        }
      }
      (entry.mainGenre ? [entry.mainGenre] : (entry.genre || [])).forEach(function (g) {
        if (genre.indexOf(g) === -1) genre.push(g);
        genrePrimaryCount[g] = (genrePrimaryCount[g] || 0) + 1;
      });
      seen = {};
      genreLabels(entry).forEach(function (g) {
        if (!seen[g]) {
          seen[g] = true;
          genreMatchCount[g] = (genreMatchCount[g] || 0) + 1;
        }
      });
      for (j = 0; j < (entry.mood || []).length; j++) {
        if (mood.indexOf(entry.mood[j]) === -1) mood.push(entry.mood[j]);
      }
      seen = {};
      moodLabels(entry).forEach(function (m) {
        if (moods.indexOf(m) === -1) moods.push(m);
        if (!seen[m]) {
          seen[m] = true;
          moodCount[m] = (moodCount[m] || 0) + 1;
        }
      });
      if (entry.artist && artist.indexOf(entry.artist) === -1) artist.push(entry.artist);
      if (entry.artist) artistCount[entry.artist] = (artistCount[entry.artist] || 0) + 1;
      seen = {};
      for (j = 0; j < (entry.playlists || []).length; j++) {
        if (playlist.indexOf(entry.playlists[j]) === -1) playlist.push(entry.playlists[j]);
        if (!seen[entry.playlists[j]]) {
          seen[entry.playlists[j]] = true;
          playlistCount[entry.playlists[j]] = (playlistCount[entry.playlists[j]] || 0) + 1;
        }
      }
      tempo = tempoBucket(entry.bpm);
      if (tempo) tempoCount[tempo] = (tempoCount[tempo] || 0) + 1;
      if (entry.energy) energyCount[entry.energy] = (energyCount[entry.energy] || 0) + 1;
      if (entry.language) {
        if (language.indexOf(entry.language) === -1) language.push(entry.language);
        languageCount[entry.language] = (languageCount[entry.language] || 0) + 1;
      }
      if (entry.decade) {
        if (decade.indexOf(entry.decade) === -1) decade.push(entry.decade);
        decadeCount[entry.decade] = (decadeCount[entry.decade] || 0) + 1;
      }
    }
    language.sort();
    decade.sort(function (a, b) { return parseInt(b, 10) - parseInt(a, 10); });
    return [
      {
        id: "use",
        label: "Use",
        chips: USES.filter(function (item) { return useCount[item.id]; }).map(function (item) {
          return { value: item.id, label: item.label, count: useCount[item.id] };
        }),
      },
      { id: "playlist", label: "Playlist", chips: playlist.map(function (v) { return pair(v, playlistCount[v]); }) },
      { id: "artist", label: "Artist", chips: topArtists(artist, artistCount).map(function (v) { return pair(v, artistCount[v]); }) },
      { id: "language", label: "Language", chips: language.map(function (v) { return pair(v, languageCount[v]); }) },
      { id: "decade", label: "Decade", chips: decade.map(function (v) { return pair(v, decadeCount[v]); }) },
      {
        id: "genre",
        label: "Genre",
        chips: genre.map(function (v) { return pair(v, genreMatchCount[v]); }),
        top: topGenres(genre, genrePrimaryCount).map(function (v) { return pair(v, genreMatchCount[v]); }),
      },
      { id: "moods", label: "Mood", chips: moodChips(list, moodCount) },
      {
        id: "tempo",
        label: "Tempo",
        chips: TEMPOS.filter(function (value) { return tempoCount[value]; }).map(function (v) { return pair(v, tempoCount[v]); }),
      },
      {
        id: "energy",
        label: "Energy",
        chips: ENERGIES.filter(function (value) { return energyCount[value]; }).map(function (value) {
          return { value: value, label: labelEnergy(value), count: energyCount[value] };
        }),
      },
    ];
  }

  // Mood chips in a fixed order; unknown moods follow in catalog order.
  function moodChips(list, counts) {
    var seen = [];
    list.forEach(function (entry) {
      moodLabels(entry).forEach(function (m) { if (m && seen.indexOf(m) === -1) seen.push(m); });
    });
    var known = MOOD_ORDER.filter(function (m) { return seen.indexOf(m) !== -1; });
    var extra = seen.filter(function (m) { return MOOD_ORDER.indexOf(m) === -1; });
    return known.concat(extra).map(function (v) { return pair(v, counts ? counts[v] : undefined); });
  }

  // Keep the Artist group small: the most frequent artists, ties keep catalog order.
  function topArtists(artist, counts) {
    var ranked;
    if (artist.length <= ARTIST_CHIP_LIMIT) return artist;
    ranked = artist.map(function (name, index) {
      return { name: name, index: index, count: counts[name] || 0 };
    });
    ranked.sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.index - b.index;
    });
    return ranked.slice(0, ARTIST_CHIP_LIMIT).map(function (item) { return item.name; });
  }

  // Keep the Genre row small: the most frequent genres, ties keep catalog order.
  function topGenres(genre, counts) {
    var ranked;
    if (genre.length <= GENRE_CHIP_LIMIT) return genre;
    ranked = genre.map(function (name, index) {
      return { name: name, index: index, count: counts[name] || 0 };
    });
    ranked.sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.index - b.index;
    });
    ranked = ranked.slice(0, GENRE_CHIP_LIMIT);
    ranked.sort(function (a, b) { return a.index - b.index; });
    return ranked.map(function (item) { return item.name; });
  }

  function pair(value, count) {
    var out = { value: value, label: value };
    if (typeof count === "number") out.count = count;
    return out;
  }

  function tagLabels(entry) {
    var out = [];
    var map = {};
    var i;
    for (i = 0; i < USES.length; i++) map[USES[i].id] = USES[i].label;
    for (i = 0; i < (entry.use || []).length; i++) {
      if (map[entry.use[i]]) out.push(map[entry.use[i]]);
    }
    genreLabels(entry).forEach(function (g) { out.push(g); });
    moodLabels(entry).forEach(function (m) { if (out.indexOf(m) === -1) out.push(m); });
    if (entry.energy) out.push(labelEnergy(entry.energy));
    if (typeof entry.bpm === "number") out.push(entry.bpm + " BPM");
    if (entry.language) out.push(entry.language);
    if (typeof entry.year === "number") out.push(String(entry.year));
    else if (entry.decade) out.push(entry.decade);
    return out;
  }

  // List cards hide the catalog "Liked" mood chip: the heart is the favorite state.
  function cardTagLabels(entry) {
    return tagLabels(entry).filter(function (label) { return label !== "Liked"; });
  }

  // Catalog Liked is the YouTube Music playlist name and the NetEase mood tag.
  function catalogLiked(entry) {
    var i;
    if (!entry) return false;
    for (i = 0; i < (entry.playlists || []).length; i++) {
      if (entry.playlists[i] === "Liked") return true;
    }
    for (i = 0; i < (entry.moods || []).length; i++) {
      if (entry.moods[i] === "Liked") return true;
    }
    return false;
  }

  function blankFavorites() {
    return { added: {}, removed: {} };
  }

  function copyFlagMap(raw) {
    var out = {};
    var key;
    if (!raw || typeof raw !== "object") return out;
    for (key in raw) {
      if (Object.prototype.hasOwnProperty.call(raw, key) && raw[key] && typeof key === "string" && key) {
        out[key] = true;
      }
    }
    return out;
  }

  function normalizeFavorites(raw) {
    var next = blankFavorites();
    if (!raw || typeof raw !== "object") return next;
    next.added = copyFlagMap(raw.added);
    next.removed = copyFlagMap(raw.removed);
    return next;
  }

  function isFavorite(entry, favs) {
    var state = normalizeFavorites(favs);
    if (!entry || !entry.id) return false;
    if (state.removed[entry.id]) return false;
    if (state.added[entry.id]) return true;
    return catalogLiked(entry);
  }

  function toggleFavoriteState(entry, favs) {
    var next = normalizeFavorites(favs);
    var id;
    if (!entry || !entry.id) return next;
    id = entry.id;
    if (isFavorite(entry, next)) {
      delete next.added[id];
      if (catalogLiked(entry)) next.removed[id] = true;
      else delete next.removed[id];
    } else {
      delete next.removed[id];
      if (!catalogLiked(entry)) next.added[id] = true;
      else delete next.added[id];
    }
    return next;
  }

  function favoriteCount(entries, favs) {
    var list = Array.isArray(entries) ? entries : [];
    var n = 0;
    var i;
    for (i = 0; i < list.length; i++) {
      if (isFavorite(list[i], favs)) n += 1;
    }
    return n;
  }

  function playCountOf(plays, id) {
    var n = plays && id ? plays[id] : 0;
    if (typeof n !== "number" || !isFinite(n) || n < 1) return 0;
    return Math.floor(n);
  }

  function copyPlays(plays) {
    var out = {};
    var key;
    if (!plays || typeof plays !== "object") return out;
    for (key in plays) {
      if (!Object.prototype.hasOwnProperty.call(plays, key)) continue;
      if (playCountOf(plays, key)) out[key] = playCountOf(plays, key);
    }
    return out;
  }

  // One play per track per play session. Re-clicking, pausing, or scrubbing
  // the same song does not increment again until a different track starts.
  function recordPlay(plays, session, id) {
    var nextPlays = copyPlays(plays);
    var nextSession = session && session.id === id
      ? { id: session.id, counted: !!session.counted }
      : { id: id || null, counted: false };
    if (!id) return { plays: nextPlays, session: nextSession, counted: false };
    if (nextSession.counted) return { plays: nextPlays, session: nextSession, counted: false };
    nextPlays[id] = playCountOf(nextPlays, id) + 1;
    nextSession.counted = true;
    return { plays: nextPlays, session: nextSession, counted: true };
  }

  function listeningStats(entries, plays) {
    var list = Array.isArray(entries) ? entries : [];
    var counts = copyPlays(plays);
    var total = 0;
    var unique = 0;
    var top = [];
    var i;
    var n;
    for (i = 0; i < list.length; i++) {
      n = playCountOf(counts, list[i] && list[i].id);
      if (!n) continue;
      total += n;
      unique += 1;
      top.push({ entry: list[i], plays: n, index: i });
    }
    top.sort(function (a, b) {
      if (b.plays !== a.plays) return b.plays - a.plays;
      return a.index - b.index;
    });
    return { totalPlays: total, uniqueTracks: unique, top: top };
  }

  function orderByPlays(entries, plays, on) {
    var list = (entries || []).slice();
    if (!on) return list;
    list = list.map(function (entry, index) {
      return { entry: entry, index: index, plays: playCountOf(plays, entry && entry.id) };
    });
    list.sort(function (a, b) {
      if (b.plays !== a.plays) return b.plays - a.plays;
      return a.index - b.index;
    });
    return list.map(function (item) { return item.entry; });
  }


  // ---- Lyrics (LRCLIB live lookup; NetEase/QQ fallbacks in data/lyrics-fallback.json) ----
  var LRCLIB = "https://lrclib.net/api/";
  var LYRICS_CACHE_PREFIX = "music-lyrics:v4:";
  var LYRICS_OFFSET_PREFIX = "music-lyrics-offset:";
  var LYRICS_OFFSET_STEP = 0.5;
  var FALLBACK_LYRICS_URL = "data/lyrics-fallback.json?v=1";
  var fallbackLyrics = { map: null, loading: null };
  var LYRICS_CACHE_MAX_AGE = 30 * 24 * 3600 * 1000;
  var lyricsToken = 0;
  var lyricsTimer = null;
  var lyricsState = null; // { entryId, lines: [{t, text}], els: [], active: -1 }

  var LYRICS_JUNK = /\b(official\s*(music\s*)?(video|audio|lyric[s]?\s*video|visuali[sz]er|mv)?|lyric[s]?(\s*video)?|mv|m\/v|audio|video|hd|hq|4k|visuali[sz]er|remaster(ed)?(\s*\d{4})?|v[ií]deo\s*oficial|video\s*oficial|legendado|letra[s]?|with\s*lyrics|music\s*video|live|bgm)\b/i;

  function stripJunkBrackets(t) {
    return t.replace(/[\(\[\{【〔（]([^\)\]\}】〕）]*)[\)\]\}】〕）]/g, function (all, inner) {
      inner = inner.trim();
      if (!inner || LYRICS_JUNK.test(inner) || /^(ft\.?|feat\.?|featuring|com|with)\b/i.test(inner)) return " ";
      return all;
    });
  }

  function cleanLyricsTitle(title, artist) {
    var t = String(title || "");
    try { t = t.normalize("NFKC"); } catch (err) {}
    t = stripJunkBrackets(t);
    t = t.replace(/\s*[\(\[]?\b(ft\.?|feat\.?|featuring)\s+.*?(?=\s[-–—|]\s|$)/gi, " ");
    t = t.replace(/\s*[\|\-–—/]?\s*(official\s*(music\s*)?(video|audio)|lyric[s]?\s*video|v[ií]deo\s*oficial|video\s*oficial|official)\s*$/i, "");
    t = t.replace(/\s+(mv|m\/v)\s*$/i, "");
    if (artist && t.indexOf(" - ") !== -1) {
      var left = t.split(" - ")[0];
      var right = t.split(" - ").slice(1).join(" - ");
      if (right.trim() && normText(left) === normText(artist)) t = right;
    }
    t = t.replace(/\s+/g, " ").replace(/^[\s\-–—|"']+|[\s\-–—|"']+$/g, "");
    return t || String(title || "");
  }

  function normText(s) {
    s = toSimplified(String(s || ""));
    try { s = s.normalize("NFKC"); } catch (err) {}
    s = s.toLowerCase();
    try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (err) {}
    s = s.replace(/[\(\[\{【〔（]([^\)\]\}】〕）]*)[\)\]\}】〕）]/g, " ");
    s = s.replace(/\b(ft|feat|featuring)\b.*$/, " ");
    s = s.replace(/[^\w\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g, " ");
    return s.replace(/\s+/g, " ").trim();
  }

  function similarity(a, b) {
    a = normText(a); b = normText(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    var prev = [];
    var i;
    var j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      prev = cur;
    }
    return 1 - prev[b.length] / Math.max(a.length, b.length);
  }

  function titleSimilarity(a, b) {
    var s = similarity(a, b);
    var na = normText(a);
    var nb = normText(b);
    if (na && nb && (na.indexOf(nb) !== -1 || nb.indexOf(na) !== -1) &&
        Math.min(na.length, nb.length) / Math.max(na.length, nb.length) >= 0.6) {
      s = Math.max(s, 0.88);
    }
    return s;
  }

  function artistSimilarity(entryArtist, candArtist) {
    var best = similarity(entryArtist, candArtist);
    var a = normText(entryArtist).split(" ").sort().join(" ");
    var c = normText(candArtist).split(" ").sort().join(" ");
    if (a && a === c) best = 1;
    String(entryArtist || "").split(/\s*(?:,|&|\bx\b|\/|\bfeat\.?\b|\bft\.?\b)\s*/i).forEach(function (part) {
      if (part.trim()) best = Math.max(best, similarity(part, candArtist));
    });
    var na = normText(entryArtist);
    var nc = normText(candArtist);
    if (na && nc && Math.min(na.length, nc.length) >= 3 && (na.indexOf(nc) !== -1 || nc.indexOf(na) !== -1)) {
      best = Math.max(best, 0.9);
    }
    return best;
  }

  function lyricsTitleVariants(entry) {
    var out = [];
    function add(t) {
      t = String(t || "").replace(/\s+/g, " ").replace(/^[\s\-–—|"']+|[\s\-–—|"']+$/g, "");
      if (!t) return;
      if (out.some(function (o) { return o.toLowerCase() === t.toLowerCase(); })) return;
      out.push(t);
    }
    var title = String(entry.title || "");
    var cleaned = cleanLyricsTitle(title, entry.artist);
    add(title);
    add(cleaned);
    [cleaned, title].forEach(function (base) {
      var b = base;
      try { b = b.normalize("NFKC"); } catch (err) {}
      var seps = [" - ", " – ", " — ", " | "];
      var k;
      for (k = 0; k < seps.length; k++) {
        if (b.indexOf(seps[k]) !== -1) {
          var parts = b.split(seps[k]);
          add(cleanLyricsTitle(parts[0], entry.artist));
          add(cleanLyricsTitle(parts.slice(1).join(seps[k]), entry.artist));
          break;
        }
      }
      add(stripJunkBrackets(b));
    });
    var m = /《([^》]{1,40})》/.exec(title);
    if (m) add(m[1].replace(/^#/, ""));
    var names = [normText(entry.artist)];
    return [out[0]].concat(out.slice(1).filter(function (t) { return names.indexOf(normText(t)) === -1; })).slice(0, 7);
  }

  function firstArtist(artist) {
    return String(artist || "").split(/\s*(?:,|&)\s*/)[0].trim();
  }

  function lyricsCandidateScore(entry, cand, titles) {
    var ts = 0;
    titles.forEach(function (t) { ts = Math.max(ts, titleSimilarity(t, cand.trackName || cand.name || "")); });
    var ar = artistSimilarity(entry.artist, cand.artistName || "");
    return { ts: ts, ar: ar };
  }

  function lyricsCandidateOk(sc, strict) {
    if (sc.ts >= 0.85 && sc.ar >= 0.75) return true;
    if (!strict && sc.ts >= 0.6 && sc.ar >= 0.5) return true;
    return false;
  }

  function candidateHasLyrics(c) {
    return !!(c && ((c.plainLyrics && String(c.plainLyrics).trim()) || (c.syncedLyrics && String(c.syncedLyrics).trim()) || (c.plain && String(c.plain).trim()) || (c.synced && String(c.synced).trim())));
  }

  function hasSyncedLyrics(rec) {
    return !!(rec && ((rec.syncedLyrics && String(rec.syncedLyrics).trim()) || (rec.synced && String(rec.synced).trim())));
  }

  function recordLyricsText(rec) {
    if (!rec) return "";
    return rec.syncedLyrics || rec.synced || rec.plainLyrics || rec.plain || "";
  }

  // Pinyin dumps use Latin letters plus tone marks and almost no Han characters.
  // A mixed song with English lines ("Baby I'm sorry") still has Han, so it stays.
  var PINYIN_TONE_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛÜ]/g;
  var HAN_CHAR_RE = /[\u3400-\u9fff]/g;
  var LATIN_CHAR_RE = /[A-Za-z]/g;

  function lyricsArePinyinOnly(text) {
    var body = stripLyricTimeTags(text);
    var cjk = (body.match(HAN_CHAR_RE) || []).length;
    var latin = (body.match(LATIN_CHAR_RE) || []).length;
    var tones = (body.match(PINYIN_TONE_RE) || []).length;
    HAN_CHAR_RE.lastIndex = 0;
    LATIN_CHAR_RE.lastIndex = 0;
    PINYIN_TONE_RE.lastIndex = 0;
    if (latin < 12 || tones < 3) return false;
    if (cjk === 0) return true;
    return cjk / (cjk + latin) < 0.08;
  }

  function songNeedsHanLyrics(entry) {
    var text;
    if (!entry) return false;
    if (entry.language && entry.language !== "Chinese") return false;
    if (entry.language === "Chinese") return true;
    text = String(entry.title || "") + String(entry.artist || "");
    return hasCjk(text) && !/[\u3040-\u30ff\uac00-\ud7af]/.test(text);
  }

  function lyricsRecordIsPinyinOnly(rec, entry) {
    if (entry && !songNeedsHanLyrics(entry)) return false;
    return lyricsArePinyinOnly(recordLyricsText(rec));
  }

  function lyricsRecordHasHan(rec) {
    return /[\u3400-\u9fff]/.test(stripLyricTimeTags(recordLyricsText(rec)));
  }

  function usableLyricsRecord(entry, rec) {
    return candidateHasLyrics(rec) && !lyricsRecordIsPinyinOnly(rec, entry);
  }

  function usableSyncedLyrics(entry, rec) {
    return hasSyncedLyrics(rec) && !lyricsRecordIsPinyinOnly(rec, entry);
  }

  function preferLyricsRecord(current, cand) {
    if (!cand || !cand.id) return current || null;
    if (!current) return cand;
    if (lyricsArePinyinOnly(recordLyricsText(current)) && lyricsRecordHasHan(cand) && candidateHasLyrics(cand)) return cand;
    if (lyricsRecordHasHan(current) && lyricsArePinyinOnly(recordLyricsText(cand))) return current;
    if (hasSyncedLyrics(cand) && !hasSyncedLyrics(current)) return cand;
    if (hasSyncedLyrics(current) && !hasSyncedLyrics(cand)) return current;
    if (candidateHasLyrics(cand) && !candidateHasLyrics(current)) return cand;
    return current;
  }

  function lyricsPlainText(rec) {
    var plain;
    if (!rec) return "";
    plain = rec.plainLyrics || rec.plain || "";
    if (String(plain).trim()) return stripLyricTimeTags(plain);
    return stripLyricTimeTags(rec.syncedLyrics || rec.synced || "");
  }

  // Punctuation-free text so a romanized artist record can be checked against
  // the plain lyrics we already trust (林宥嘉 vs Yoga Lin).
  function lyricsFingerprint(text) {
    var s = String(text || "");
    try { s = s.normalize("NFKC"); } catch (err) {}
    s = toSimplified(s).toLowerCase();
    s = s.replace(/\[[^\]]*\]/g, "");
    s = s.replace(WORD_TIME_TAG, "");
    s = s.replace(/[她牠祂妳]/g, "他");
    s = s.replace(/[^\w\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g, "");
    return s;
  }

  function lyricsOverlap(a, b) {
    var fa = lyricsFingerprint(a);
    var fb = lyricsFingerprint(b);
    var src;
    var dst;
    var hits = 0;
    var total = 0;
    var step;
    var i;
    if (fa.length < 24 || fb.length < 24) return 0;
    src = fa.length <= fb.length ? fa : fb;
    dst = fa.length <= fb.length ? fb : fa;
    step = Math.max(8, Math.floor(src.length / 10));
    for (i = 0; i + 8 <= src.length && total < 10; i += step) {
      total += 1;
      if (dst.indexOf(src.substr(i, 8)) !== -1) hits += 1;
    }
    return total ? hits / total : 0;
  }

  function upgradeDistance(trusted, cand, videoDuration) {
    if (typeof videoDuration === "number" && videoDuration > 1 && cand && typeof cand.duration === "number") {
      return Math.abs(videoDuration - cand.duration);
    }
    if (trusted && cand && typeof trusted.duration === "number" && typeof cand.duration === "number") {
      return Math.abs(trusted.duration - cand.duration);
    }
    return null;
  }

  // Same title and the same words, close in length, even when the artist string
  // is a romanization the strict matcher rejects. Rejects a different recording
  // whose duration is far from the one we already matched.
  function syncedUpgradeOk(entry, trusted, cand, titles, videoDuration) {
    var sc;
    var dist;
    if (!entry || !trusted || !cand || !cand.id) return false;
    if (hasSyncedLyrics(trusted) || !hasSyncedLyrics(cand) || !candidateHasLyrics(trusted)) return false;
    sc = lyricsCandidateScore(entry, cand, titles);
    if (sc.ts < 0.85) return false;
    if (lyricsOverlap(lyricsPlainText(trusted), lyricsPlainText(cand)) < 0.5) return false;
    dist = upgradeDistance(trusted, cand, videoDuration);
    if (dist !== null && dist > 20) return false;
    return true;
  }

  function bestSearchHit(entry, titles, found, list, videoDuration) {
    var trusted = found;
    var strictBest = null;
    var strictKey = -1;
    var upBest = null;
    var upDist = Infinity;
    var upScore = -1;
    (list || []).forEach(function (c) {
      var sc;
      var key;
      var dist;
      var score;
      if (!c || !c.id) return;
      sc = lyricsCandidateScore(entry, c, titles);
      if (lyricsCandidateOk(sc, true)) {
        key = (candidateHasLyrics(c) ? 10 : 0) + (hasSyncedLyrics(c) ? 2 : 0) + sc.ts + sc.ar;
        if (songNeedsHanLyrics(entry) && lyricsRecordHasHan(c)) key += 6;
        if (songNeedsHanLyrics(entry) && lyricsRecordIsPinyinOnly(c, entry)) key -= 8;
        if (key > strictKey) { strictKey = key; strictBest = c; }
        return;
      }
      if (!syncedUpgradeOk(entry, trusted, c, titles, videoDuration)) return;
      dist = upgradeDistance(trusted, c, videoDuration);
      if (dist === null) dist = 999;
      score = sc.ts + sc.ar;
      if (dist < upDist - 0.05 || (Math.abs(dist - upDist) <= 0.05 && score > upScore)) {
        upDist = dist;
        upScore = score;
        upBest = c;
      }
    });
    var merged = found || null;
    if (strictBest) merged = preferLyricsRecord(found, strictBest);
    if (upBest && (!merged || !hasSyncedLyrics(merged))) return upBest;
    return merged;
  }

  function readPlaybackDuration() {
    var d;
    if (typeof player === "undefined" || !player || !player.getDuration) return 0;
    try { d = player.getDuration(); } catch (err) { return 0; }
    return typeof d === "number" && isFinite(d) && d > 1 ? d : 0;
  }

  function fetchJson(url) {
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (res) {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("lrclib " + res.status);
      return res.json();
    });
  }

  function entryHasCjk(entry) {
    return hasCjk((entry && entry.title) || "") || hasCjk((entry && entry.artist) || "");
  }

  // LRCLIB indexes many Mandopop/Cantopop tracks in Traditional Chinese, so a
  // Simplified `track_name`+`artist_name` lookup often misses. `q=<title>` still
  // returns those Traditional records.
  function lyricsSearchQueries(entry, titles) {
    var queries = [];
    var seen = {};
    function add(q) {
      q = String(q || "").replace(/\s+/g, " ").trim();
      if (!q) return;
      var key = q.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      queries.push(q);
    }
    (titles || []).slice(0, 3).forEach(function (t) {
      add((t + " " + ((entry && entry.artist) || "")).trim());
    });
    (titles || []).slice(0, 2).forEach(function (t) { add(t); });
    if (entryHasCjk(entry)) {
      (titles || []).slice(0, 2).forEach(function (t) {
        add(toSimplified(t));
        add((toSimplified(t) + " " + toSimplified((entry && entry.artist) || "")).trim());
      });
    }
    return queries;
  }

  function fallbackLyricsRecord(entry, map) {
    var rec = map && entry && entry.id ? map[entry.id] : null;
    var synced;
    var plain;
    if (!rec || typeof rec !== "object") return null;
    synced = rec.synced || rec.syncedLyrics || "";
    plain = rec.plain || rec.plainLyrics || "";
    if (!String(synced).trim() && !String(plain).trim()) return null;
    return {
      id: rec.lrclibId || ("fallback:" + entry.id),
      trackName: entry.title || "",
      artistName: entry.artist || "",
      syncedLyrics: String(synced),
      plainLyrics: String(plain),
      instrumental: false,
      fallback: true,
      source: rec.src || rec.source || "fallback",
    };
  }

  function loadFallbackMap() {
    if (fallbackLyrics.map) return Promise.resolve(fallbackLyrics.map);
    if (fallbackLyrics.loading) return fallbackLyrics.loading;
    if (typeof fetch !== "function") {
      fallbackLyrics.map = {};
      return Promise.resolve(fallbackLyrics.map);
    }
    fallbackLyrics.loading = fetch(FALLBACK_LYRICS_URL).then(function (res) {
      if (!res.ok) return {};
      return res.json();
    }).then(function (data) {
      fallbackLyrics.map = data && typeof data === "object" && !Array.isArray(data) ? data : {};
      fallbackLyrics.loading = null;
      return fallbackLyrics.map;
    }).catch(function () {
      fallbackLyrics.map = {};
      fallbackLyrics.loading = null;
      return fallbackLyrics.map;
    });
    return fallbackLyrics.loading;
  }

  function loadFallbackLyrics(entry) {
    if (!entry || !entry.id) return Promise.resolve(null);
    return loadFallbackMap().then(function (map) {
      return fallbackLyricsRecord(entry, map);
    });
  }

  // Resolves to an LRCLIB record, a local fallback record, or null.
  function lookupLrclib(entry) {
    var titles = lyricsTitleVariants(entry);
    var artist = firstArtist(entry.artist) || entry.artist || "";
    var found = null;
    var pinyinFound = null;
    var chain = Promise.resolve();
    var cjk = entryHasCjk(entry);
    function consider(rec) {
      if (!rec || !rec.id) return;
      if (lyricsRecordIsPinyinOnly(rec, entry)) {
        if (!pinyinFound) pinyinFound = rec;
        return;
      }
      found = preferLyricsRecord(found, rec);
    }
    if (entry.lrclibId) {
      chain = chain.then(function () {
        return fetchJson(LRCLIB + "get/" + encodeURIComponent(entry.lrclibId)).then(function (rec) {
          if (rec && rec.id) consider(rec);
        });
      });
    }
    // /api/get: original title, cleaned title, then each side of " - "
    titles.slice(0, 4).forEach(function (t) {
      chain = chain.then(function () {
        if (found && usableLyricsRecord(entry, found)) return null;
        var url = LRCLIB + "get?track_name=" + encodeURIComponent(t) + "&artist_name=" + encodeURIComponent(entry.artist || artist);
        return fetchJson(url).then(function (rec) {
          if (!rec || !rec.id) return;
          if (!lyricsCandidateOk(lyricsCandidateScore(entry, rec, titles), false)) return;
          consider(rec);
        });
      });
    });
    // /api/search. A plain hit does not stop the search: the stored record for a
    // song like 成全 can be unsynced while a romanized-artist record has timestamps.
    // CJK songs also search `q=<title>` so Traditional-indexed LRCLIB rows surface.
    // A pinyin-only hit does not stop the search either: keep looking for Han lyrics.
    lyricsSearchQueries(entry, titles).forEach(function (q) {
      chain = chain.then(function () {
        if (usableSyncedLyrics(entry, found)) return null;
        return fetchJson(LRCLIB + "search?q=" + encodeURIComponent(q)).then(function (list) {
          var hit;
          if (!Array.isArray(list)) return;
          hit = bestSearchHit(entry, titles, found, list, readPlaybackDuration());
          consider(hit);
          (list || []).forEach(function (c) {
            if (c && lyricsCandidateOk(lyricsCandidateScore(entry, c, titles), true)) consider(c);
          });
        });
      });
    });
    // Title-only search, used when `q` ranking never surfaces the synced record.
    // CJK songs run this even after a miss: `track_name`+`artist_name` often
    // returns [] for Simplified queries against Traditional LRCLIB rows.
    titles.slice(0, 2).forEach(function (t) {
      chain = chain.then(function () {
        if (usableSyncedLyrics(entry, found)) return null;
        if (!cjk && (!found || !candidateHasLyrics(found))) return null;
        return fetchJson(LRCLIB + "search?track_name=" + encodeURIComponent(t)).then(function (list) {
          var hit;
          if (!Array.isArray(list)) return;
          hit = bestSearchHit(entry, titles, found, list, readPlaybackDuration());
          consider(hit);
          (list || []).forEach(function (c) {
            if (c && lyricsCandidateOk(lyricsCandidateScore(entry, c, titles), true)) consider(c);
          });
        });
      });
    });
    return chain.then(function () { return found || pinyinFound; });
  }

  function lookupLyrics(entry) {
    var ready = entryHasCjk(entry)
      ? whenSimplifierReady(((entry && entry.title) || "") + ((entry && entry.artist) || ""))
      : Promise.resolve();
    return ready.then(function () {
      return lookupLrclib(entry);
    }).then(function (found) {
      if (found && usableLyricsRecord(entry, found)) return found;
      return loadFallbackLyrics(entry).then(function (fb) {
        if (fb && usableLyricsRecord(entry, fb)) return fb;
        return found || fb || null;
      });
    });
  }

  function readLyricsCache(id) {
    try {
      var raw = localStorage.getItem(LYRICS_CACHE_PREFIX + id);
      var rec = raw ? JSON.parse(raw) : null;
      if (!rec || typeof rec !== "object") return null;
      if (rec.at && Date.now() - rec.at > LYRICS_CACHE_MAX_AGE && rec.none) return null;
      return normalizeLyricsRecord(rec);
    } catch (err) {
      return null;
    }
  }

  function writeLyricsCache(id, rec) {
    try {
      rec = normalizeLyricsRecord(rec || {});
      rec.at = Date.now();
      localStorage.setItem(LYRICS_CACHE_PREFIX + id, JSON.stringify(rec));
    } catch (err) {}
  }

  // Enhanced LRC (A2) word times: <mm:ss.xx> or <mm:ss.xxx>.
  var WORD_TIME_TAG = /<\d{1,3}:\d{1,2}(?:\.\d+)?>/g;
  var WORD_TIME_TAG_ONE = /<(\d{1,3}):(\d{1,2}(?:\.\d+)?)>/;

  function lyricTimeValue(min, sec) {
    return parseInt(min, 10) * 60 + parseFloat(sec);
  }

  function stripWordTimeTags(text) {
    return String(text || "").replace(WORD_TIME_TAG, "");
  }

  function stripLyricTimeTags(text) {
    return stripWordTimeTags(String(text || "").replace(/\[[^\]]*\]/g, " "));
  }

  function firstWordTime(text) {
    var m = WORD_TIME_TAG_ONE.exec(String(text || ""));
    return m ? { t: lyricTimeValue(m[1], m[2]), stamp: m[1] + ":" + m[2] } : null;
  }

  function lineTimeStamps(line) {
    var re = /\[(\d{1,3}):(\d{1,2}(?:\.\d+)?)\]/g;
    var m;
    var stamps = [];
    var last = 0;
    while ((m = re.exec(line))) {
      stamps.push({ t: lyricTimeValue(m[1], m[2]), stamp: m[1] + ":" + m[2] });
      last = re.lastIndex;
    }
    return { stamps: stamps, last: last };
  }

  function wordTagCount(text) {
    var m = String(text || "").match(WORD_TIME_TAG);
    WORD_TIME_TAG.lastIndex = 0;
    return m ? m.length : 0;
  }

  // A fragment is one sung character/word on its own line. A full enhanced line
  // already carries the whole verse plus several word tags, so it must not merge.
  function isWordFragmentLine(line) {
    var text = stripWordTimeTags(line).replace(/^\s+|\s+$/g, "");
    var tags = wordTagCount(line);
    var cjk;
    if (!tags) return false;
    if (!text) return true;
    cjk = text.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || [];
    if (tags >= 2 && text.replace(/\s+/g, "").length >= 2) return false;
    if (cjk.length >= 4) return false;
    if (/\s/.test(text) && text.split(/\s+/).filter(Boolean).length >= 3) return false;
    return true;
  }

  function joinLyricBits(left, right) {
    var a = String(left || "");
    var b = String(right || "");
    var end;
    var start;
    if (!a) return b;
    if (!b) return a;
    end = a.charAt(a.length - 1);
    start = b.charAt(0);
    if (/\s/.test(end) || /\s/.test(start)) return a + b;
    if (/[A-Za-z0-9]/.test(end) && /[A-Za-z0-9]/.test(start)) return a + " " + b;
    return a + b;
  }

  function formatSyncedLyricLine(stamps, body) {
    var prefix = (stamps || []).map(function (s) { return "[" + s.stamp + "]"; }).join("");
    body = String(body || "").replace(/[ \t]+/g, " ").trim();
    return prefix + (body ? body : "");
  }

  // Shared lyrics normalizer: strip A2 word tags and join word-per-line dumps
  // into standard LRC / plain lines. Used for cache, LRCLIB, and fallbacks.
  function normalizeLyricsText(text, asSynced) {
    var src = String(text || "");
    var lines;
    var out = [];
    var pending = null;
    var hasWordTags;
    if (!src) return src;
    hasWordTags = WORD_TIME_TAG.test(src);
    WORD_TIME_TAG.lastIndex = 0;
    if (!hasWordTags) return src;
    lines = src.split(/\r?\n/);

    function flushPending() {
      var body;
      if (!pending) return;
      body = pending.parts.reduce(joinLyricBits, "");
      if (asSynced || pending.stamps) out.push(formatSyncedLyricLine(pending.stamps || [{ stamp: pending.stamp }], body));
      else out.push(String(body || "").replace(/[ \t]+/g, " ").trim());
      pending = null;
    }

    lines.forEach(function (line) {
      var parsed;
      var word;
      var piece;
      if (!String(line).trim()) {
        flushPending();
        if (!asSynced) out.push("");
        return;
      }
      parsed = lineTimeStamps(line);
      if (parsed.stamps.length) {
        flushPending();
        pending = {
          stamps: parsed.stamps,
          stamp: parsed.stamps[0].stamp,
          parts: [stripWordTimeTags(line.slice(parsed.last))],
          wordOnly: false,
        };
        flushPending();
        return;
      }
      word = firstWordTime(line);
      if (word && isWordFragmentLine(line)) {
        piece = stripWordTimeTags(line).replace(/^\s+|\s+$/g, "");
        if (pending && pending.wordOnly) pending.parts.push(piece);
        else {
          flushPending();
          pending = { stamps: null, stamp: word.stamp, parts: [piece], wordOnly: true };
        }
        return;
      }
      if (word) {
        flushPending();
        pending = {
          stamps: null,
          stamp: word.stamp,
          parts: [stripWordTimeTags(line)],
          wordOnly: false,
        };
        flushPending();
        return;
      }
      flushPending();
      out.push(stripWordTimeTags(line));
    });
    flushPending();
    return out.join("\n");
  }

  function normalizeLyricsRecord(rec) {
    if (!rec || typeof rec !== "object") return rec;
    if (rec.synced) rec.synced = normalizeLyricsText(rec.synced, true);
    if (rec.plain) rec.plain = normalizeLyricsText(rec.plain, false);
    if (rec.syncedLyrics) rec.syncedLyrics = normalizeLyricsText(rec.syncedLyrics, true);
    if (rec.plainLyrics) rec.plainLyrics = normalizeLyricsText(rec.plainLyrics, false);
    // Shared guard used by live lookup, fallback lyrics, and the localStorage cache.
    rec.pinyinOnly = lyricsArePinyinOnly(recordLyricsText(rec));
    return rec;
  }

  // "[mm:ss.xx] line" -> [{t, text}], sorted by time. Empty lines are kept as gaps.
  // Enhanced LRC word tags are stripped first so cached and live lyrics share one path.
  function parseSyncedLyrics(text) {
    var out = [];
    String(normalizeLyricsText(text, true) || "").split(/\r?\n/).forEach(function (line) {
      var re = /\[(\d{1,3}):(\d{1,2}(?:\.\d+)?)\]/g;
      var m;
      var stamps = [];
      var last = 0;
      while ((m = re.exec(line))) {
        stamps.push(parseInt(m[1], 10) * 60 + parseFloat(m[2]));
        last = re.lastIndex;
      }
      if (!stamps.length) return;
      var body = stripWordTimeTags(line.slice(last)).trim();
      stamps.forEach(function (t) { out.push({ t: t, text: body }); });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function activeLyricIndex(lines, time, offset) {
    var idx = -1;
    var i;
    var clock = time - (typeof offset === "number" && isFinite(offset) ? offset : 0);
    for (i = 0; i < lines.length; i++) {
      if (lines[i].t <= clock + 0.15) idx = i;
      else break;
    }
    return idx;
  }

  function dataLyricsOffset(entry) {
    var n = entry && typeof entry.lyricsOffset === "number" ? entry.lyricsOffset : 0;
    return typeof n === "number" && isFinite(n) ? n : 0;
  }

  function readUserLyricsOffset(id, storage) {
    var raw;
    var n;
    if (!id) return 0;
    try {
      raw = storage && storage.getItem ? storage.getItem(LYRICS_OFFSET_PREFIX + id) : null;
    } catch (err) {
      return 0;
    }
    n = raw == null || raw === "" ? 0 : parseFloat(raw);
    return typeof n === "number" && isFinite(n) ? n : 0;
  }

  function writeUserLyricsOffset(id, value, storage) {
    var n = typeof value === "number" ? value : parseFloat(value);
    if (!id || !storage || typeof storage.setItem !== "function") return 0;
    if (!isFinite(n)) n = 0;
    n = Math.round(n * 10) / 10;
    try {
      if (!n) storage.removeItem(LYRICS_OFFSET_PREFIX + id);
      else storage.setItem(LYRICS_OFFSET_PREFIX + id, String(n));
    } catch (err) {}
    return n;
  }

  function songLyricsOffset(entry, storage) {
    if (!entry) return 0;
    return dataLyricsOffset(entry) + readUserLyricsOffset(entry.id, storage || (typeof localStorage !== "undefined" ? localStorage : null));
  }

  function formatLyricsOffset(sec) {
    var n = Math.round((typeof sec === "number" && isFinite(sec) ? sec : 0) * 10) / 10;
    return (n > 0 ? "+" : "") + n.toFixed(1) + "s";
  }

  function currentSongOffset(entryId) {
    var entry = entryId && typeof findEntry === "function" ? findEntry(entryId) : null;
    if (!entry && entryId && typeof catalog !== "undefined") {
      entry = { id: entryId };
    }
    return songLyricsOffset(entry || { id: entryId }, typeof localStorage !== "undefined" ? localStorage : null);
  }

  function playerIsPlaying(entryId) {
    if (!player || !playerReady || currentId !== entryId) return false;
    try {
      return player.getPlayerState() === stateCode("PLAYING", 1);
    } catch (err) {
      return false;
    }
  }

  function stopLyricsSync() {
    if (lyricsTimer) clearInterval(lyricsTimer);
    lyricsTimer = null;
  }

  function tickLyrics() {
    var box = document.getElementById("lyrics-body");
    var st = lyricsState;
    var time;
    var idx;
    var el;
    if (!st || !box || hashId() !== st.entryId || document.visibilityState !== "visible") {
      if (!box || hashId() !== (st && st.entryId)) stopLyricsSync();
      return;
    }
    if (!st.lines || !playerIsPlaying(st.entryId)) return;
    try { time = player.getCurrentTime(); } catch (err) { return; }
    if (typeof time !== "number") return;
    idx = activeLyricIndex(st.lines, time, currentSongOffset(st.entryId));
    if (idx === st.active) return;
    if (st.active >= 0 && st.els[st.active]) st.els[st.active].classList.remove("is-active");
    st.active = idx;
    el = idx >= 0 ? st.els[idx] : null;
    if (!el) return;
    el.classList.add("is-active");
    try {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    } catch (err) {
      el.scrollIntoView();
    }
  }

  // Hanzi with the reading underneath, in one inline-block per character.
  // A native ruby annotation is not used: placing it under the character is
  // unreliable on iOS Safari. Each unit is one box, so the two never split.
  function appendLyricUnit(el, unit) {
    var plain;
    var wrap;
    var hz;
    var reading;
    if (unit.kind !== "py") {
      plain = document.createElement("span");
      plain.className = "py-plain";
      plain.textContent = unit.text;
      el.appendChild(plain);
      return;
    }
    wrap = document.createElement("span");
    wrap.className = "py-char";
    hz = document.createElement("span");
    hz.className = "py-hz";
    hz.textContent = unit.text;
    reading = document.createElement("span");
    reading.className = "py-py";
    reading.setAttribute("aria-hidden", "true");
    reading.textContent = unit.py;
    wrap.appendChild(hz);
    wrap.appendChild(reading);
    el.appendChild(wrap);
  }

  function paintLyricLine(el, text) {
    var raw = String(text == null ? "" : text);
    var units;
    var i;
    var hasPy;
    var label;
    if (!raw.trim()) {
      el.textContent = "\u266a";
      el.classList.remove("has-py");
      el.removeAttribute("aria-label");
      return;
    }
    ensureSimplifier(raw);
    ensurePinyin(raw);
    units = lyricUnits(raw);
    hasPy = false;
    label = "";
    for (i = 0; i < units.length; i++) {
      label += units[i].text;
      if (units[i].kind === "py") hasPy = true;
    }
    if (!hasPy) {
      el.textContent = label;
      el.classList.remove("has-py");
      el.removeAttribute("aria-label");
      return;
    }
    el.textContent = "";
    el.classList.add("has-py");
    el.setAttribute("aria-label", label);
    for (i = 0; i < units.length; i++) appendLyricUnit(el, units[i]);
  }

  function renderLyricsInto(body, entry, rec) {
    var lines;
    var plain;
    rec = normalizeLyricsRecord(rec);
    body.textContent = "";
    lyricsState = null;
    if (!rec || rec.none || (!rec.synced && !rec.plain && !rec.instrumental)) {
      body.className = "lyrics-body is-empty";
      body.textContent = "No lyrics found";
      return;
    }
    if (rec.synced) {
      lines = parseSyncedLyrics(rec.synced);
      if (lines.length) {
        body.className = "lyrics-body is-synced";
        ensureSimplifier(rec.synced);
        var els = lines.map(function (l) {
          var p = document.createElement("p");
          p.className = "lyric-line" + (l.text ? "" : " is-gap");
          paintLyricLine(p, l.text);
          body.appendChild(p);
          return p;
        });
        lyricsState = { entryId: entry.id, lines: lines, els: els, active: -1, entry: entry };
        stopLyricsSync();
        lyricsTimer = setInterval(tickLyrics, 300);
        return;
      }
    }
    plain = String(normalizeLyricsText(rec.plain || "", false) || "").trim();
    if (!plain) {
      body.className = "lyrics-body is-empty";
      body.textContent = "No lyrics found";
      return;
    }
    body.className = "lyrics-body";
    ensureSimplifier(plain);
    plain.split(/\r?\n/).forEach(function (line) {
      var p = document.createElement("p");
      p.className = "lyric-line" + (line.trim() ? "" : " is-gap");
      paintLyricLine(p, line);
      body.appendChild(p);
    });
  }

  function lyricsSection(entry) {
    var section = document.createElement("section");
    var heading = document.createElement("h3");
    var body = document.createElement("div");
    var token = ++lyricsToken;
    var cached;
    stopLyricsSync();
    lyricsState = null;
    section.className = "lyrics ui-card";
    section.id = "lyrics";
    heading.className = "lyrics-title";
    heading.textContent = "Lyrics";
    body.id = "lyrics-body";
    body.className = "lyrics-body is-loading";
    body.setAttribute("aria-live", "polite");
    body.textContent = "Loading lyrics\u2026";
    section.appendChild(heading);
    section.appendChild(body);
    addKaraokeButton(section, entry);
    if (entry.type !== "track") {
      body.className = "lyrics-body is-empty";
      body.textContent = "No lyrics found";
      return section;
    }
    cached = readLyricsCache(entry.id);
    if (cached) {
      renderLyricsInto(body, entry, cached);
      return section;
    }
    lookupLyrics(entry).then(function (rec) {
      var store = rec ? normalizeLyricsRecord({
        synced: rec.syncedLyrics || "",
        plain: rec.plainLyrics || "",
        instrumental: !!rec.instrumental,
        lrclibId: rec.id,
      }) : { none: true };
      writeLyricsCache(entry.id, store);
      if (token !== lyricsToken || !body.isConnected) return;
      renderLyricsInto(body, entry, store);
      if (karaoke.open && karaoke.entryId === entry.id) fillKaraoke(entry);
    }).catch(function () {
      // Network error: say nothing loud, and do not cache so it retries later.
      if (token !== lyricsToken || !body.isConnected) return;
      renderLyricsInto(body, entry, null);
    });
    return section;
  }


  // ---- Full-screen karaoke lyrics view ----
  // The overlay is a separate element on <body>, placed above the YouTube
  // player. The player iframe is never moved, hidden or remounted.
  var karaoke = { open: false, entryId: null, els: [], lines: null, active: -1, synced: false, pushed: false, fs: false };

  function karaokeEl() {
    return document.getElementById("karaoke");
  }

  // Karaoke header icons as inline SVG, all drawn in the same 24x24 box so they share size and weight.
  var KARAOKE_ICONS = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 5h2.6v14H6zM19 5v14l-9.4-7z"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15.4 5H18v14h-2.6zM5 5v14l9.4-7z"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.3 4.6 12 10.3l5.7-5.7 1.7 1.7L13.7 12l5.7 5.7-1.7 1.7L12 13.7l-5.7 5.7-1.7-1.7L10.3 12 4.6 6.3z"/></svg>',
  };

  function buildKaraoke() {
    var ov = karaokeEl();
    var head, title, play, close, body, prev, next;
    if (ov) return ov;
    ov = document.createElement("div");
    ov.id = "karaoke";
    ov.className = "karaoke";
    ov.hidden = true;
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Full screen lyrics");
    head = document.createElement("div");
    head.className = "karaoke-head";
    play = document.createElement("button");
    play.type = "button";
    play.id = "karaoke-play";
    play.className = "karaoke-btn";
    play.setAttribute("aria-label", "Play or pause");
    play.innerHTML = KARAOKE_ICONS.play;
    title = document.createElement("p");
    title.id = "karaoke-title";
    title.className = "karaoke-title";
    close = document.createElement("button");
    close.type = "button";
    close.id = "karaoke-close";
    close.className = "karaoke-btn karaoke-close";
    close.setAttribute("aria-label", "Close full screen lyrics");
    close.innerHTML = KARAOKE_ICONS.close;
    prev = document.createElement("button");
    prev.type = "button";
    prev.id = "karaoke-prev";
    prev.className = "karaoke-btn karaoke-skip";
    prev.setAttribute("aria-label", "Previous song");
    prev.innerHTML = KARAOKE_ICONS.prev;
    next = document.createElement("button");
    next.type = "button";
    next.id = "karaoke-next";
    next.className = "karaoke-btn karaoke-skip";
    next.setAttribute("aria-label", "Next song");
    next.innerHTML = KARAOKE_ICONS.next;
    head.appendChild(prev);
    head.appendChild(play);
    head.appendChild(next);
    head.appendChild(title);
    head.appendChild(close);
    ov.appendChild(head);
    ov.appendChild(buildKaraokeSync());
    body = document.createElement("div");
    body.id = "karaoke-body";
    body.className = "karaoke-body";
    ov.appendChild(body);
    document.body.appendChild(ov);
    close.addEventListener("click", function () { closeKaraoke(true); });
    // Same queue logic as the mini player's Prev/Next; the overlay stays open.
    prev.addEventListener("click", function () {
      errorHops = 0;
      document.getElementById("prev").click();
      paintKaraokeTransport();
    });
    next.addEventListener("click", function () {
      errorHops = 0;
      document.getElementById("next").click();
      paintKaraokeTransport();
    });
    play.addEventListener("click", function () {
      var playing;
      if (!player || !playerReady) return;
      try {
        playing = player.getPlayerState() === stateCode("PLAYING", 1);
        if (playing) player.pauseVideo();
        else {
          if (currentId !== karaoke.entryId) {
            var e = findEntry(karaoke.entryId);
            if (e) { currentId = e.id; startPlayback(e); renderNow(); return; }
          }
          player.playVideo();
        }
      } catch (err) {}
    });
    body.addEventListener("click", function (event) {
      var line = event.target.closest(".karaoke-line");
      var idx;
      if (lyricsPinchEndedAt && Date.now() - lyricsPinchEndedAt < 450) return;
      if (!line || !karaoke.synced || !karaoke.lines) return;
      idx = parseInt(line.getAttribute("data-idx"), 10);
      if (isNaN(idx) || !karaoke.lines[idx]) return;
      if (!player || !playerReady || currentId !== karaoke.entryId) return;
      try {
        player.seekTo(karaoke.lines[idx].t + currentSongOffset(karaoke.entryId), true);
        if (player.getPlayerState() !== stateCode("PLAYING", 1)) player.playVideo();
      } catch (err) {}
      karaoke.active = -2;
      setTimeout(tickKaraoke, 200);
    });
    document.addEventListener("fullscreenchange", function () {
      if (!karaoke.open || !karaoke.fs || document.fullscreenElement) return;
      // Changing song (location.hash) makes the browser leave fullscreen. Keep the
      // overlay open as the CSS fallback and ask for fullscreen again.
      if (karaoke.songChangedAt && Date.now() - karaoke.songChangedAt < 3000) {
        karaoke.fs = false;
        refullscreenKaraoke();
        return;
      }
      closeKaraoke(true);
    });
    window.addEventListener("popstate", function () {
      if (!karaoke.open) return;
      var id = hashId();
      if (!id) { closeKaraoke(false); return; }
      if (id !== karaoke.entryId) {
        // Moved to another song while the overlay is open: follow it.
        karaoke.songChangedAt = Date.now();
        karaoke.pushed = false;
        fillKaraoke(findEntry(id));
        return;
      }
      if (history.state && history.state.karaoke) return;
      // Back on the same song: the user left the overlay.
      closeKaraoke(false);
    });
    return ov;
  }

  function refullscreenKaraoke() {
    var ov = karaokeEl();
    if (!ov || !ov.requestFullscreen || !karaoke.open) return;
    try {
      var p = ov.requestFullscreen();
      karaoke.fs = true;
      if (p && p.catch) p.catch(function () { karaoke.fs = false; });
    } catch (err) { karaoke.fs = false; }
  }

  function paintKaraokeTransport() {
    paintSkipButtons();
  }

  function paintKaraokePlay() {
    var btn = document.getElementById("karaoke-play");
    var playing = false;
    if (!btn) return;
    // Driven by onStateChange only: PLAYING/BUFFERING -> pause icon; PAUSED, ENDED, CUED, UNSTARTED -> play icon.
    playing = playerState === stateCode("PLAYING", 1) || playerState === stateCode("BUFFERING", 3);
    var want = playing ? "pause" : "play";
    if (btn.getAttribute("data-icon") !== want) {
      btn.innerHTML = KARAOKE_ICONS[want];
      btn.setAttribute("data-icon", want);
    }
    btn.setAttribute("aria-pressed", playing ? "true" : "false");
  }

  // Replacing the lines while a smooth scroll is in flight does not stick if
  // scrollTop is set in the same turn as the DOM change. Finish the reset
  // after layout, and do it instantly so the old animation cannot resume.
  function resetKaraokeScroll(body) {
    if (!body) return;
    try { body.scrollTo({ top: 0, behavior: "auto" }); } catch (err) { body.scrollTop = 0; }
    requestAnimationFrame(function () {
      if (!body.isConnected) return;
      if (karaoke.synced && karaoke.active >= 0) return;
      try { body.scrollTo({ top: 0, behavior: "auto" }); } catch (err) { body.scrollTop = 0; }
    });
  }

  function buildKaraokeSync() {
    var bar = document.createElement("div");
    var minus = document.createElement("button");
    var plus = document.createElement("button");
    var reset = document.createElement("button");
    var value = document.createElement("span");
    bar.id = "karaoke-sync";
    bar.className = "karaoke-sync";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Lyrics sync");
    minus.type = "button";
    minus.id = "karaoke-sync-minus";
    minus.className = "karaoke-sync-btn";
    minus.setAttribute("aria-label", "Lyrics earlier by 0.5 seconds");
    minus.textContent = "\u22120.5s";
    plus.type = "button";
    plus.id = "karaoke-sync-plus";
    plus.className = "karaoke-sync-btn";
    plus.setAttribute("aria-label", "Lyrics later by 0.5 seconds");
    plus.textContent = "+0.5s";
    reset.type = "button";
    reset.id = "karaoke-sync-reset";
    reset.className = "karaoke-sync-btn karaoke-sync-reset";
    reset.textContent = "Reset";
    value.id = "karaoke-sync-value";
    value.className = "karaoke-sync-value";
    value.setAttribute("aria-live", "polite");
    bar.appendChild(minus);
    bar.appendChild(value);
    bar.appendChild(plus);
    bar.appendChild(reset);
    minus.addEventListener("click", function () { nudgeKaraokeOffset(-LYRICS_OFFSET_STEP); });
    plus.addEventListener("click", function () { nudgeKaraokeOffset(LYRICS_OFFSET_STEP); });
    reset.addEventListener("click", function () { nudgeKaraokeOffset(0, true); });
    return bar;
  }

  function paintKaraokeSync(entry) {
    var value = document.getElementById("karaoke-sync-value");
    if (!value) return;
    value.textContent = formatLyricsOffset(songLyricsOffset(entry, typeof localStorage !== "undefined" ? localStorage : null));
  }

  function nudgeKaraokeOffset(delta, reset) {
    var entry = karaoke.entryId ? findEntry(karaoke.entryId) : null;
    var user;
    if (!entry) return;
    user = readUserLyricsOffset(entry.id, localStorage);
    writeUserLyricsOffset(entry.id, reset ? 0 : user + delta, localStorage);
    paintKaraokeSync(entry);
    karaoke.active = -2;
    tickKaraoke();
  }

  function fillKaraoke(entry) {
    var body = document.getElementById("karaoke-body");
    var rec = normalizeLyricsRecord(readLyricsCache(entry.id));
    var lines;
    karaoke.entryId = entry.id;
    karaoke.els = [];
    karaoke.lines = null;
    karaoke.active = -1;
    karaoke.synced = false;
    document.getElementById("karaoke-title").textContent = simpTitle(entry);
    ensureSimplifier((entry.title || "") + (rec && (rec.synced || rec.plain) || ""));
    body.textContent = "";
    body.className = "karaoke-body";
    resetKaraokeScroll(body);
    if (!rec || rec.none || (!rec.synced && !rec.plain)) {
      body.classList.add("is-empty");
      body.textContent = rec ? "No lyrics found" : "Loading lyrics\u2026";
      paintKaraokePlay();
      paintKaraokeSync(entry);
      return;
    }
    if (rec.synced) lines = parseSyncedLyrics(rec.synced);
    if (lines && lines.length) {
      karaoke.synced = true;
      karaoke.lines = lines;
      body.classList.add("is-synced");
      karaoke.els = lines.map(function (l, i) {
        var p = document.createElement("p");
        p.className = "karaoke-line" + (l.text ? "" : " is-gap");
        p.setAttribute("data-idx", String(i));
        paintLyricLine(p, l.text);
        body.appendChild(p);
        return p;
      });
    } else {
      var plainText = String(normalizeLyricsText(rec.plain || "", false) || "").trim();
      var note;
      body.classList.add("is-plain");
      if (plainText) {
        note = document.createElement("p");
        note.className = "karaoke-note";
        note.textContent = "Unsynced lyrics";
        body.appendChild(note);
      }
      plainText.split(/\r?\n/).forEach(function (line) {
        var p = document.createElement("p");
        p.className = "karaoke-line" + (line.trim() ? "" : " is-gap");
        paintLyricLine(p, line);
        body.appendChild(p);
      });
    }
    paintKaraokePlay();
    paintKaraokeSync(entry);
    resetKaraokeScroll(body);
  }

  function tickKaraoke() {
    var time;
    var idx;
    var el;
    var body;
    if (!karaoke.open) return;
    paintKaraokePlay();
    paintKaraokeTransport();
    if (!karaoke.synced || !karaoke.lines) return;
    if (document.visibilityState !== "visible") return;
    if (!player || !playerReady || currentId !== karaoke.entryId) return;
    try { time = player.getCurrentTime(); } catch (err) { return; }
    if (typeof time !== "number") return;
    idx = activeLyricIndex(karaoke.lines, time, currentSongOffset(karaoke.entryId));
    if (idx === karaoke.active) return;
    karaoke.els.forEach(function (node) { node.classList.remove("is-active"); });
    karaoke.active = idx;
    el = idx >= 0 ? karaoke.els[idx] : null;
    body = document.getElementById("karaoke-body");
    if (!el || !body) return;
    el.classList.add("is-active");
    // Centre the active line inside the overlay's own scroll area.
    var br = body.getBoundingClientRect();
    var er = el.getBoundingClientRect();
    body.scrollTo({ top: body.scrollTop + (er.top + er.height / 2) - (br.top + br.height / 2), behavior: "smooth" });
  }

  function openKaraoke(entry) {
    var ov = buildKaraoke();
    karaoke.open = true;
    fillKaraoke(entry);
    ov.hidden = false;
    document.body.classList.add("karaoke-open");
    try {
      history.pushState({ karaoke: true }, "");
      karaoke.pushed = true;
    } catch (err) { karaoke.pushed = false; }
    if (ov.requestFullscreen) {
      try {
        var p = ov.requestFullscreen();
        karaoke.fs = true;
        if (p && p.catch) p.catch(function () { karaoke.fs = false; });
      } catch (err) { karaoke.fs = false; }
    }
    stopLyricsSync();
    if (karaokeTimer) clearInterval(karaokeTimer);
    karaokeTimer = setInterval(tickKaraoke, 300);
    paintKaraokeTransport();
    document.getElementById("karaoke-close").focus();
  }

  // fromHistory: also drop the history entry added on open.
  function closeKaraoke(fromHistory) {
    var ov = karaokeEl();
    if (!karaoke.open) return;
    karaoke.open = false;
    if (ov) ov.hidden = true;
    document.body.classList.remove("karaoke-open");
    if (karaoke.fs && document.fullscreenElement && document.exitFullscreen) {
      try { document.exitFullscreen().catch(function () {}); } catch (err) {}
    }
    karaoke.fs = false;
    if (karaokeTimer) clearInterval(karaokeTimer);
    karaokeTimer = null;
    if (fromHistory && karaoke.pushed) {
      karaoke.pushed = false;
      try { history.back(); } catch (err) {}
    } else {
      karaoke.pushed = false;
    }
    placePlayer();
  }

  // Called on every render: follow song changes, close when leaving song pages.
  function syncKaraoke() {
    var id = hashId();
    var entry = id ? findEntry(id) : null;
    if (!karaoke.open) return;
    if (!entry) { closeKaraoke(true); return; }
    if (entry.id !== karaoke.entryId) {
      karaoke.songChangedAt = Date.now();
      fillKaraoke(entry);
    }
  }

  function addKaraokeButton(section, entry) {
    var head = section.querySelector(".lyrics-title");
    var btn = document.createElement("button");
    var row = document.createElement("div");
    row.className = "lyrics-head";
    btn.type = "button";
    btn.id = "lyrics-fullscreen";
    btn.className = "lyrics-fs-btn ui-chip";
    btn.textContent = "Full screen";
    btn.addEventListener("click", function () { openKaraoke(entry); });
    if (head && head.parentNode === section) {
      section.insertBefore(row, head);
      row.appendChild(head);
      row.appendChild(btn);
    }
  }

  // Every value a filter group can match in this catalog. Used to resolve
  // deep-link query params onto the same strings the chips and matcher use.
  function filterOptions(entries) {
    var list = Array.isArray(entries) ? entries : [];
    var options = blankFilters();
    var i;
    var entry;
    var tempo;
    function add(group, value) {
      if (typeof value !== "string" || !value) return;
      if (options[group].indexOf(value) === -1) options[group].push(value);
    }
    for (i = 0; i < list.length; i++) {
      entry = list[i];
      if (!entry) continue;
      (entry.use || []).forEach(function (value) { add("use", value); });
      genreLabels(entry).forEach(function (value) { add("genre", value); });
      moodLabels(entry).forEach(function (value) { add("moods", value); });
      (entry.mood || []).forEach(function (value) { add("mood", value); });
      (entry.playlists || []).forEach(function (value) { add("playlist", value); });
      add("artist", entry.artist || "");
      add("language", entry.language || "");
      add("decade", entry.decade || "");
      tempo = tempoBucket(entry.bpm);
      if (tempo) add("tempo", tempo);
      add("energy", entry.energy || "");
    }
    return options;
  }

  // Exact option text first, then a trimmed case-insensitive match.
  // Returns the catalog string so "&", spaces, and emoji are preserved.
  function matchFilterValue(raw, options) {
    var list = Array.isArray(options) ? options : [];
    var text = raw == null ? "" : String(raw);
    var folded;
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] === text) return list[i];
    }
    folded = text.trim().toLowerCase();
    if (!folded) return null;
    for (i = 0; i < list.length; i++) {
      if (String(list[i]).trim().toLowerCase() === folded) return list[i];
    }
    return null;
  }

  function addMatched(filters, group, value) {
    if (!value || !filters[group]) return;
    if (filters[group].indexOf(value) === -1) filters[group].push(value);
  }

  // Read ?playlist=...&genre=Rock&genre=Jazz&mood=Chill&q=... from a query string.
  // `mood` is an alias of the Mood chips (`moods`) when the value matches one;
  // otherwise it filters the legacy `mood` field. Unknown values are dropped.
  // `specified` is true when the URL actually carried a filter or search param.
  function filtersFromSearch(search, entries) {
    var text = String(search || "");
    var hashAt;
    var params;
    var options;
    var filters;
    var specified = false;
    var query = "";
    var i;
    var j;
    var group;
    var values;
    var moodValues;
    var asMoods;
    var qRaw;
    if (text.charAt(0) === "?") text = text.slice(1);
    hashAt = text.indexOf("#");
    if (hashAt !== -1) text = text.slice(0, hashAt);
    params = new URLSearchParams(text);
    options = filterOptions(entries);
    filters = blankFilters();
    for (i = 0; i < GROUPS.length; i++) {
      group = GROUPS[i];
      if (group === "mood") continue;
      values = params.getAll(group);
      if (values.length) specified = true;
      for (j = 0; j < values.length; j++) {
        addMatched(filters, group, matchFilterValue(values[j], options[group]));
      }
    }
    moodValues = params.getAll("mood");
    if (moodValues.length) specified = true;
    for (i = 0; i < moodValues.length; i++) {
      asMoods = matchFilterValue(moodValues[i], options.moods);
      if (asMoods) {
        addMatched(filters, "moods", asMoods);
        continue;
      }
      addMatched(filters, "mood", matchFilterValue(moodValues[i], options.mood));
    }
    if (params.has("q")) {
      qRaw = params.get("q");
      if (qRaw && String(qRaw).trim()) {
        specified = true;
        query = String(qRaw);
      }
    }
    return { filters: filters, query: query, specified: specified };
  }

  // Canonical query string (no leading "?") for the current filters and search.
  // Spaces are %20 and "&" is %26, so playlist names stay one parameter.
  function filterSearchFromState(filters, query) {
    var parts = [];
    var source = filters || blankFilters();
    var i;
    var j;
    var group;
    var values;
    var q;
    for (i = 0; i < GROUPS.length; i++) {
      group = GROUPS[i];
      values = source[group] || [];
      for (j = 0; j < values.length; j++) {
        if (!values[j]) continue;
        parts.push(encodeURIComponent(group) + "=" + encodeURIComponent(values[j]));
      }
    }
    q = String(query || "");
    if (q.trim()) parts.push("q=" + encodeURIComponent(q));
    return parts.join("&");
  }

  var YOUTUBE_IFRAME_ALLOW = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";

  function youtubePlayerVars(entry) {
    var vars = { playsinline: 1, rel: 0, modestbranding: 1, fs: 1 };
    if (entry && entry.playlistId) {
      vars.listType = "playlist";
      vars.list = entry.playlistId;
    }
    return vars;
  }

  function plainEmbedSrc(entry) {
    if (!entry) return "";
    if (entry.playlistId) {
      return "https://www.youtube.com/embed/videoseries?list=" + encodeURIComponent(entry.playlistId) + "&playsinline=1&rel=0&fs=1";
    }
    if (entry.youtubeId) {
      return "https://www.youtube.com/embed/" + encodeURIComponent(entry.youtubeId) + "?playsinline=1&rel=0&fs=1";
    }
    return "";
  }

  // Lyrics text size: two-finger pinch scales only the lyrics, not the page.
  var LYRICS_SCALE_KEY = "music-lyrics-scale";
  var LYRICS_SCALE_MIN = 0.8;
  var LYRICS_SCALE_MAX = 2.2;
  var LYRICS_SCALE_DEFAULT = 1;

  function clampLyricsScale(value) {
    var n = typeof value === "number" ? value : parseFloat(value);
    if (!isFinite(n)) return LYRICS_SCALE_DEFAULT;
    if (n < LYRICS_SCALE_MIN) return LYRICS_SCALE_MIN;
    if (n > LYRICS_SCALE_MAX) return LYRICS_SCALE_MAX;
    return Math.round(n * 1000) / 1000;
  }

  function pinchDistance(a, b) {
    var ax;
    var ay;
    var bx;
    var by;
    var dx;
    var dy;
    if (!a || !b) return 0;
    ax = typeof a.clientX === "number" ? a.clientX : a.x;
    ay = typeof a.clientY === "number" ? a.clientY : a.y;
    bx = typeof b.clientX === "number" ? b.clientX : b.x;
    by = typeof b.clientY === "number" ? b.clientY : b.y;
    if (![ax, ay, bx, by].every(function (n) { return typeof n === "number" && isFinite(n); })) return 0;
    dx = ax - bx;
    dy = ay - by;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function lyricsScaleFromPinch(startScale, startDistance, currentDistance) {
    var start = clampLyricsScale(startScale);
    if (!(startDistance > 0) || !(currentDistance > 0)) return start;
    return clampLyricsScale(start * (currentDistance / startDistance));
  }

  function readLyricsScale(storage) {
    var raw;
    try {
      raw = storage && typeof storage.getItem === "function" ? storage.getItem(LYRICS_SCALE_KEY) : null;
    } catch (err) {
      return LYRICS_SCALE_DEFAULT;
    }
    if (raw == null || raw === "") return LYRICS_SCALE_DEFAULT;
    return clampLyricsScale(parseFloat(raw));
  }

  function writeLyricsScale(storage, scale) {
    var next = clampLyricsScale(scale);
    try {
      if (storage && typeof storage.setItem === "function") storage.setItem(LYRICS_SCALE_KEY, String(next));
    } catch (err) {}
    return next;
  }

  // Expand / collapse the CSS full-screen player without touching the iframe.
  function playerExpandNext(open, action) {
    if (action === "open") return true;
    if (action === "close" || action === "escape" || action === "minimize") return false;
    if (action === "toggle") return !open;
    return !!open;
  }

  var api = {
    GROUPS: GROUPS,
    blankFilters: blankFilters,
    anySelected: anySelected,
    toggleFilter: toggleFilter,
    tempoBucket: tempoBucket,
    matches: matches,
    applyFilters: applyFilters,
    orderByBpm: orderByBpm,
    nextId: nextId,
    prevId: prevId,
    playlistEnded: playlistEnded,
    chipGroups: chipGroups,
    tagLabels: tagLabels,
    cardTagLabels: cardTagLabels,
    catalogLiked: catalogLiked,
    blankFavorites: blankFavorites,
    normalizeFavorites: normalizeFavorites,
    isFavorite: isFavorite,
    toggleFavoriteState: toggleFavoriteState,
    favoriteCount: favoriteCount,
    playCountOf: playCountOf,
    recordPlay: recordPlay,
    listeningStats: listeningStats,
    orderByPlays: orderByPlays,
    queueVideoIds: queueVideoIds,
    watchVideosUrl: watchVideosUrl,
    cleanLyricsTitle: cleanLyricsTitle,
    lyricsTitleVariants: lyricsTitleVariants,
    parseSyncedLyrics: parseSyncedLyrics,
    normalizeLyricsText: normalizeLyricsText,
    normalizeLyricsRecord: normalizeLyricsRecord,
    lyricsArePinyinOnly: lyricsArePinyinOnly,
    lyricsRecordIsPinyinOnly: lyricsRecordIsPinyinOnly,
    songNeedsHanLyrics: songNeedsHanLyrics,
    activeLyricIndex: activeLyricIndex,
    dataLyricsOffset: dataLyricsOffset,
    readUserLyricsOffset: readUserLyricsOffset,
    writeUserLyricsOffset: writeUserLyricsOffset,
    songLyricsOffset: songLyricsOffset,
    formatLyricsOffset: formatLyricsOffset,
    LYRICS_OFFSET_STEP: LYRICS_OFFSET_STEP,
    LYRICS_OFFSET_PREFIX: LYRICS_OFFSET_PREFIX,
    prevTarget: prevTarget,
    hasSyncedLyrics: hasSyncedLyrics,
    lyricsOverlap: lyricsOverlap,
    bestSearchHit: bestSearchHit,
    karaokeIconFor: function (st) { return st === 1 || st === 3 ? "pause" : "play"; },
    genreLabels: genreLabels,
    genreQueryTerms: genreQueryTerms,
    moodLabels: moodLabels,
    filterOptions: filterOptions,
    matchFilterValue: matchFilterValue,
    filtersFromSearch: filtersFromSearch,
    filterSearchFromState: filterSearchFromState,
    hasCjk: hasCjk,
    toSimplified: toSimplified,
    titleSimilarity: titleSimilarity,
    artistSimilarity: artistSimilarity,
    lyricsCandidateScore: lyricsCandidateScore,
    lyricsCandidateOk: lyricsCandidateOk,
    lyricsSearchQueries: lyricsSearchQueries,
    fallbackLyricsRecord: fallbackLyricsRecord,
    setFallbackLyrics: function (map) {
      fallbackLyrics.map = map && typeof map === "object" ? map : {};
      fallbackLyrics.loading = null;
    },
    FALLBACK_LYRICS_URL: FALLBACK_LYRICS_URL,
    setSimplifier: function (fn) { simp.convert = fn || null; },
    OPENCC_URL: OPENCC_URL,
    lyricUnits: lyricUnits,
    setPinyin: function (fn) {
      py.fn = typeof fn === "function" ? fn : null;
      py.loading = false;
      py.failed = false;
    },
    PINYIN_URL: PINYIN_URL,
    YOUTUBE_IFRAME_ALLOW: YOUTUBE_IFRAME_ALLOW,
    youtubePlayerVars: youtubePlayerVars,
    plainEmbedSrc: plainEmbedSrc,
    playerExpandNext: playerExpandNext,
    LYRICS_SCALE_KEY: LYRICS_SCALE_KEY,
    LYRICS_SCALE_MIN: LYRICS_SCALE_MIN,
    LYRICS_SCALE_MAX: LYRICS_SCALE_MAX,
    LYRICS_SCALE_DEFAULT: LYRICS_SCALE_DEFAULT,
    clampLyricsScale: clampLyricsScale,
    pinchDistance: pinchDistance,
    lyricsScaleFromPinch: lyricsScaleFromPinch,
    readLyricsScale: readLyricsScale,
    writeLyricsScale: writeLyricsScale,
  };

  root.Music = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  var catalog = [];
  var filters = blankFilters();
  var query = "";
  var bpmSort = false;
  var playsSort = false;
  var favoritesOnly = false;
  var favorites = blankFavorites();
  var plays = {};
  var playSession = { id: null, counted: false };
  var currentId = null;
  var resumePlay = false;
  var errorHops = 0;
  var player = null;
  var playerReady = false;
  var pending = null;
  var wanted = null;
  var apiFailed = false;
  var wakeOn = false;
  var wakeSentinel = null;
  var playerExpand = { open: false };

  function findEntry(id) {
    var i;
    for (i = 0; i < catalog.length; i++) {
      if (catalog[i].id === id) return catalog[i];
    }
    return null;
  }

  function hashId() {
    var hash = location.hash || "";
    var match;
    if (!hash || hash === "#" || hash === "#/") return "";
    match = /^#\/([^/]+)$/.exec(hash);
    return match ? decodeURIComponent(match[1]) : "";
  }

  function libraryState() {
    return { favoritesOnly: favoritesOnly, favorites: favorites };
  }

  function queue() {
    var list = applyFilters(catalog, filters, query, libraryState());
    if (playsSort) return orderByPlays(list, plays, true);
    return orderByBpm(list, bpmSort);
  }

  function loadJson(key, fallback) {
    var raw;
    try {
      raw = JSON.parse(localStorage.getItem(key) || "null");
    } catch (err) {
      return fallback;
    }
    return raw == null ? fallback : raw;
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {}
  }

  function loadLibrary() {
    var lib;
    favorites = normalizeFavorites(loadJson(FAV_KEY, null));
    plays = copyPlays(loadJson(PLAYS_KEY, {}));
    lib = loadJson(LIBRARY_KEY, null);
    favoritesOnly = !!(lib && lib.favoritesOnly);
    playsSort = !!(lib && lib.playsSort);
    if (playsSort) bpmSort = false;
  }

  function saveLibrary() {
    saveJson(FAV_KEY, favorites);
    saveJson(PLAYS_KEY, plays);
    saveJson(LIBRARY_KEY, { favoritesOnly: favoritesOnly, playsSort: playsSort });
  }

  function notePlay(id) {
    var result = recordPlay(plays, playSession, id);
    playSession = result.session;
    if (!result.counted) return;
    plays = result.plays;
    saveJson(PLAYS_KEY, plays);
    paintPlayBadge(id);
    if (playsSort && !hashId()) renderList();
    if (!document.getElementById("stats-sheet").hidden) paintStats();
  }

  function paintPlayBadge(id) {
    var card = document.querySelector('.card[data-id="' + String(id).replace(/"/g, "") + '"]');
    var badge;
    var n;
    if (!card) return;
    n = playCountOf(plays, id);
    badge = card.querySelector(".card-plays");
    if (!n) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "card-plays";
      (card.querySelector(".card-meta") || card).appendChild(badge);
    }
    badge.textContent = n === 1 ? "1 play" : n + " plays";
    badge.setAttribute("aria-label", badge.textContent);
  }

  function loadFilters() {
    var base = blankFilters();
    var raw;
    try {
      raw = JSON.parse(localStorage.getItem(FILTER_KEY) || "null");
    } catch (err) {
      return base;
    }
    if (!raw || typeof raw !== "object") return base;
    GROUPS.forEach(function (group) {
      if (!Array.isArray(raw[group])) return;
      base[group] = raw[group].filter(function (value) {
        return typeof value === "string" && value;
      });
    });
    return base;
  }

  function saveFilters(next) {
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(next));
    } catch (err) {}
  }

  function chipButton(label, attrs, on, count) {
    var btn = document.createElement("button");
    var text = document.createElement("span");
    var badge;
    btn.type = "button";
    btn.className = "chip ui-chip" + (on ? " is-on is-active" : "");
    text.className = "chip-label";
    text.textContent = label;
    btn.appendChild(text);
    if (typeof count === "number") {
      badge = document.createElement("span");
      badge.className = "chip-count";
      badge.textContent = String(count);
      btn.appendChild(badge);
    }
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    Object.keys(attrs).forEach(function (key) {
      btn.setAttribute(key, attrs[key]);
    });
    return btn;
  }

  function paintChips() {
    var row = document.getElementById("chip-row");
    var left = row.scrollLeft;
    var allOn = !anySelected(filters) && !favoritesOnly;
    var favTotal = favoriteCount(catalog, favorites);
    row.textContent = "";
    row.appendChild(chipButton("All", { "data-all": "1" }, allOn, catalog.length));
    row.appendChild(chipButton("Favorites", { "data-favorites": "1" }, favoritesOnly, favTotal));
    chipGroups(catalog).forEach(function (group) {
      var sep;
      var label;
      var chips = group.top || group.chips;
      if (!chips.length) return;
      sep = document.createElement("span");
      sep.className = "chip-sep";
      sep.setAttribute("aria-hidden", "true");
      label = document.createElement("span");
      label.className = "group-label";
      label.textContent = group.label;
      row.appendChild(sep);
      row.appendChild(label);
      chips.forEach(function (chip) {
        var on = (filters[group.id] || []).indexOf(chip.value) !== -1;
        row.appendChild(chipButton(chip.label, {
          "data-group": group.id,
          "data-value": chip.value,
        }, on, chip.count));
      });
    });
    row.scrollLeft = left;
    paintSheet();
  }

  function paintSheet() {
    var body = document.getElementById("sheet-body");
    var allOn = !anySelected(filters) && !favoritesOnly;
    var favTotal = favoriteCount(catalog, favorites);
    var allRow = document.createElement("div");
    body.textContent = "";
    allRow.className = "sheet-chips";
    allRow.appendChild(chipButton("All", { "data-all": "1" }, allOn, catalog.length));
    allRow.appendChild(chipButton("Favorites", { "data-favorites": "1" }, favoritesOnly, favTotal));
    body.appendChild(allRow);
    chipGroups(catalog).forEach(function (group) {
      var section;
      var heading;
      var chips;
      if (!group.chips.length) return;
      section = document.createElement("section");
      section.className = "sheet-section";
      heading = document.createElement("h3");
      heading.textContent = group.label;
      chips = document.createElement("div");
      chips.className = "sheet-chips";
      group.chips.forEach(function (chip) {
        var on = (filters[group.id] || []).indexOf(chip.value) !== -1;
        chips.appendChild(chipButton(chip.label, {
          "data-group": group.id,
          "data-value": chip.value,
        }, on, chip.count));
      });
      section.appendChild(heading);
      section.appendChild(chips);
      body.appendChild(section);
    });
  }

  function tagsFor(entry, host, labels) {
    (labels || tagLabels(entry)).forEach(function (label) {
      var span = document.createElement("span");
      span.className = "tag";
      span.textContent = label;
      host.appendChild(span);
    });
  }

  function favoriteButton(entry) {
    var btn = document.createElement("button");
    var on = isFavorite(entry, favorites);
    btn.type = "button";
    btn.className = "card-fav" + (on ? " is-on" : "");
    btn.setAttribute("data-id", entry.id);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.setAttribute("aria-label", on ? "Remove from favorites" : "Add to favorites");
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.4 10.6 19C5.4 14.4 2 11.3 2 7.5 2 4.4 4.4 2 7.5 2c1.7 0 3.4.8 4.5 2.1C13.1 2.8 14.8 2 16.5 2 19.6 2 22 4.4 22 7.5c0 3.8-3.4 6.9-8.6 11.5L12 20.4z"/></svg>';
    return btn;
  }

  function cardFor(entry) {
    var card = document.createElement("article");
    var link = document.createElement("a");
    var title = document.createElement("h2");
    var meta = document.createElement("div");
    var artist = document.createElement("p");
    var tags = document.createElement("div");
    var n = playCountOf(plays, entry.id);
    var badge;
    card.className = "card ui-card" + (entry.id === currentId ? " is-playing" : "");
    card.setAttribute("data-id", entry.id);
    if (entry.id === currentId) card.setAttribute("aria-current", "true");
    link.className = "card-link";
    link.href = "#/" + encodeURIComponent(entry.id);
    title.className = "card-title";
    title.textContent = simpTitle(entry);
    meta.className = "card-meta";
    artist.className = "card-artist";
    artist.textContent = simpArtist(entry);
    meta.appendChild(artist);
    if (n) {
      badge = document.createElement("span");
      badge.className = "card-plays";
      badge.textContent = n === 1 ? "1 play" : n + " plays";
      badge.setAttribute("aria-label", badge.textContent);
      meta.appendChild(badge);
    }
    ensureSimplifier((entry.title || "") + (entry.artist || ""));
    tags.className = "tags";
    tagsFor(entry, tags, cardTagLabels(entry));
    link.appendChild(title);
    link.appendChild(meta);
    link.appendChild(tags);
    card.appendChild(link);
    card.appendChild(favoriteButton(entry));
    return card;
  }

  function renderList() {
    var view = document.getElementById("view");
    var list = queue();
    var none;
    view.textContent = "";
    if (!list.length) {
      none = document.createElement("p");
      none.className = "none";
      none.textContent = "None";
      view.appendChild(none);
      return;
    }
    list.forEach(function (entry) {
      view.appendChild(cardFor(entry));
    });
  }

  // The YouTube iframe reloads (and forgets its video) whenever it is moved in
  // the DOM, so #player-wrap never changes parent. It sits on <body> and is
  // placed with position: fixed over a slot: #detail-player on a song page,
  // #mini-player in the bottom bar on the list.
  function parkPlayer() {
    var wrap = document.getElementById("player-wrap");
    if (!wrap) return wrap;
    if (wrap.parentNode !== document.body) document.body.appendChild(wrap);
    return wrap;
  }

  function placePlayer() {
    var wrap = document.getElementById("player-wrap");
    var expandSlot = playerExpand.open ? document.getElementById("expand-player") : null;
    var detail = document.getElementById("detail-player");
    var slot = expandSlot || detail || document.getElementById("mini-player");
    var rect;
    if (!wrap || !slot) return;
    wrap.classList.toggle("is-large", !!detail && !playerExpand.open);
    wrap.classList.toggle("is-live", !!currentId);
    wrap.classList.toggle("is-expanded", !!playerExpand.open);
    document.getElementById("mini-player").classList.toggle("is-live", !!currentId && !detail && !playerExpand.open);
    if (!playerExpand.open && !detail && !currentId) {
      wrap.classList.remove("is-placed");
      return;
    }
    wrap.classList.add("is-placed");
    wrap.style.zIndex = playerExpand.open ? "81" : (detail ? "20" : "31");
    rect = slot.getBoundingClientRect();
    wrap.style.left = rect.left + "px";
    wrap.style.top = rect.top + "px";
    wrap.style.width = rect.width + "px";
    wrap.style.height = rect.height + "px";
  }

  function armPlayerFrame() {
    var host = document.getElementById("player-wrap");
    var frame = host && host.querySelector("iframe");
    if (!frame) return;
    frame.setAttribute("allowfullscreen", "");
    frame.setAttribute("allow", YOUTUBE_IFRAME_ALLOW);
  }

  function paintPlayerExpand() {
    var entry = findEntry(currentId);
    var title = document.getElementById("expand-title");
    var artist = document.getElementById("expand-artist");
    var expandBtn = document.getElementById("player-expand-btn");
    var miniExpand = document.getElementById("mini-expand");
    if (title) title.textContent = entry ? simpTitle(entry) : "";
    if (artist) artist.textContent = entry ? simpArtist(entry) : "";
    if (expandBtn) expandBtn.hidden = !entry;
    if (miniExpand) miniExpand.disabled = !entry;
  }

  function openPlayerExpand() {
    var ov = document.getElementById("player-expand");
    if (!ov || !currentId || playerExpand.open) return;
    playerExpand.open = playerExpandNext(playerExpand.open, "open");
    paintPlayerExpand();
    ov.hidden = false;
    document.body.classList.add("player-expanded");
    placePlayer();
    requestAnimationFrame(function () { placePlayer(); });
    document.getElementById("player-expand-close").focus();
  }

  function closePlayerExpand() {
    var ov = document.getElementById("player-expand");
    if (!playerExpand.open) return;
    playerExpand.open = playerExpandNext(playerExpand.open, "close");
    if (ov) ov.hidden = true;
    document.body.classList.remove("player-expanded");
    placePlayer();
    requestAnimationFrame(function () { placePlayer(); });
  }

  function openExpandLyrics() {
    var entry = findEntry(currentId);
    if (!entry) return;
    if (hashId() !== entry.id) location.hash = "#/" + encodeURIComponent(entry.id);
    openKaraoke(entry);
  }

  // Anonymous YouTube playlist of the current filtered queue, starting at the
  // current song: track entries only, at most 50 ids.
  function queueVideoIds(list, id) {
    var tracks = (list || []).filter(function (e) { return e && e.type === "track" && e.youtubeId; });
    var start = -1;
    var i;
    for (i = 0; i < tracks.length; i++) {
      if (tracks[i].id === id) { start = i; break; }
    }
    if (start === -1) start = 0;
    return tracks.slice(start, start + WATCH_VIDEOS_LIMIT).map(function (e) { return e.youtubeId; });
  }

  function watchVideosUrl(list, id) {
    var ids = queueVideoIds(list, id);
    if (!ids.length) return "";
    if (ids.length === 1) return "https://www.youtube.com/watch?v=" + encodeURIComponent(ids[0]);
    return "https://www.youtube.com/watch_videos?video_ids=" + ids.map(encodeURIComponent).join(",");
  }

  function renderDetail(entry) {
    var view = document.getElementById("view");
    var article = document.createElement("article");
    var title = document.createElement("h2");
    var artist = document.createElement("p");
    var mount = document.createElement("div");
    var link = document.createElement("a");
    var tags = document.createElement("div");
    article.className = "detail";
    title.className = "detail-title";
    title.textContent = simpTitle(entry);
    artist.className = "detail-artist";
    artist.textContent = simpArtist(entry);
    ensureSimplifier((entry.title || "") + (entry.artist || ""));
    mount.id = "detail-player";
    link.className = "yt-link";
    link.href = entry.youtube;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open on YouTube";
    tags.className = "tags";
    tagsFor(entry, tags);
    article.appendChild(title);
    article.appendChild(artist);
    article.appendChild(mount);
    article.appendChild(link);
    article.appendChild(tags);
    article.appendChild(lyricsSection(entry));
    view.appendChild(article);
  }

  // Lock-screen / notification metadata and Previous/Next controls.
  function updateMediaSession() {
    var ms = navigator.mediaSession;
    var entry = findEntry(currentId);
    if (!ms) return;
    try {
      if (entry && root.MediaMetadata) {
        var art = entry.youtubeId ? [{ src: "https://i.ytimg.com/vi/" + entry.youtubeId + "/hqdefault.jpg", sizes: "480x360", type: "image/jpeg" }] : [];
        ms.metadata = new root.MediaMetadata({ title: simpTitle(entry), artist: simpArtist(entry), album: "Music", artwork: art });
      } else if (!entry) {
        ms.metadata = null;
      }
    } catch (err) {}
  }

  function bindMediaSession() {
    var ms = navigator.mediaSession;
    if (!ms || !ms.setActionHandler) return;
    try {
      ms.setActionHandler("previoustrack", function () { document.getElementById("prev").click(); });
      ms.setActionHandler("nexttrack", function () { document.getElementById("next").click(); });
    } catch (err) {}
  }

  function renderNow() {
    var entry = findEntry(currentId);
    var ytBtn = document.getElementById("play-yt");
    if (ytBtn) ytBtn.disabled = !queue().length;
    var list = queue();
    document.getElementById("now-title").textContent = entry ? simpTitle(entry) : "";
    document.getElementById("now-artist").textContent = entry ? simpArtist(entry) : "";
    document.getElementById("play-all").disabled = !list.length;
    paintSkipButtons();
    paintPlayerExpand();
    updateMediaSession();
  }

  function render() {
    var id = hashId();
    var entry = id ? findEntry(id) : null;
    var wrap = parkPlayer();
    if (wrap) wrap.classList.toggle("is-live", !!currentId);
    document.getElementById("back-btn").hidden = !entry;
    document.getElementById("tools").hidden = !!entry;
    document.getElementById("view").textContent = "";
    if (entry) renderDetail(entry);
    else renderList();
    paintChips();
    renderNow();
    syncKaraoke();
    pinTools();
    placePlayer();
    ensureEmbed();
  }

  function pinTools() {
    var bar = document.getElementById("topbar");
    if (!bar) return;
    document.documentElement.style.setProperty("--topbar-h", bar.offsetHeight + "px");
  }

  function whenReady(fn) {
    if (playerReady) fn();
    else pending = fn;
  }

  function startPlayback(entry) {
    if (!entry) return;
    wanted = entry;
    notePlay(entry.id);
    whenReady(function () {
      if (!player || !player.loadVideoById) return;
      if (entry.playlistId) {
        player.loadPlaylist({ listType: "playlist", list: entry.playlistId, index: 0 });
      } else if (entry.youtubeId) {
        player.loadVideoById({ videoId: entry.youtubeId });
      }
      // Song change (Next/Prev, auto-advance, list change): make sure the new track plays.
      try { if (player.playVideo) player.playVideo(); } catch (err) {}
      watchAutoplay(entry);
    });
  }

  // If the new track is still not playing shortly after loading (e.g. autoplay blocked),
  // try once more; if it stays CUED/UNSTARTED the buttons show play and one tap starts it.
  function watchAutoplay(entry) {
    setTimeout(function () {
      var st;
      if (!player || wanted !== entry) return;
      try { st = player.getPlayerState(); } catch (err) { return; }
      if (st === stateCode("PLAYING", 1) || st === stateCode("BUFFERING", 3) || st === stateCode("PAUSED", 2)) return;
      try { player.playVideo(); } catch (err) {}
    }, 1500);
  }

  function cuePlayback(entry) {
    if (!entry) return;
    currentId = entry.id;
    wanted = entry;
    whenReady(function () {
      if (!player) return;
      if (entry.playlistId && player.cuePlaylist) {
        player.cuePlaylist({ listType: "playlist", list: entry.playlistId, index: 0 });
      } else if (entry.youtubeId && player.cueVideoById) {
        player.cueVideoById({ videoId: entry.youtubeId });
      }
    });
    renderNow();
  }

  function showEntry(id, mode) {
    var entry = findEntry(id);
    var nextHash;
    if (!entry) return;
    currentId = id;
    resumePlay = true;
    nextHash = "#/" + encodeURIComponent(id);
    if (mode === "detail" || hashId()) {
      if (location.hash !== nextHash) {
        location.hash = nextHash;
        return;
      }
    }
    render();
    startPlayback(entry);
    resumePlay = false;
  }

  function playId(id) {
    showEntry(id, true);
  }

  function readPlayerTime() {
    var t;
    if (!player || !player.getCurrentTime) return 0;
    try { t = player.getCurrentTime(); } catch (err) { return 0; }
    return typeof t === "number" && isFinite(t) ? t : 0;
  }

  function restartCurrent() {
    var body;
    try {
      if (player && player.seekTo) player.seekTo(0, true);
      if (player && player.playVideo && player.getPlayerState() !== stateCode("PLAYING", 1)) player.playVideo();
    } catch (err) {}
    if (!karaoke.open) return;
    karaoke.active = -2;
    body = document.getElementById("karaoke-body");
    if (body) body.scrollTop = 0;
    setTimeout(tickKaraoke, 200);
  }

  function paintSkipButtons() {
    var list = queue();
    var time = readPlayerTime();
    var prevOk = !!prevTarget(list, currentId, time);
    var nextOk = !!nextId(list, currentId);
    var prevBtn = document.getElementById("prev");
    var nextBtn = document.getElementById("next");
    var kPrev = document.getElementById("karaoke-prev");
    var kNext = document.getElementById("karaoke-next");
    var ePrev = document.getElementById("expand-prev");
    var eNext = document.getElementById("expand-next");
    var restart = !!(currentId && time > 3);
    if (prevBtn) prevBtn.disabled = !prevOk;
    if (nextBtn) nextBtn.disabled = !nextOk;
    if (ePrev) ePrev.disabled = !prevOk;
    if (eNext) eNext.disabled = !nextOk;
    if (kPrev) {
      kPrev.disabled = !prevOk;
      kPrev.setAttribute("aria-label", restart ? "Restart song" : "Previous song");
    }
    if (kNext) kNext.disabled = !nextOk;
  }

  function goNext(fromError) {
    var list;
    var id;
    if (fromError) {
      errorHops += 1;
      list = queue();
      if (errorHops > list.length) {
        setWake(false);
        return;
      }
    }
    list = queue();
    id = nextId(list, currentId);
    if (!id) {
      setWake(false);
      return;
    }
    playId(id);
  }

  function showEmbedError(entry) {
    var link = document.getElementById("embed-error-link");
    if (!link) return;
    if (!entry || !entry.youtube) {
      link.hidden = true;
      link.removeAttribute("href");
      return;
    }
    link.hidden = false;
    link.href = entry.youtube;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

  function clearEmbedError() {
    var link = document.getElementById("embed-error-link");
    if (!link) return;
    link.hidden = true;
    link.removeAttribute("href");
  }

  function stateCode(name, fallback) {
    if (root.YT && root.YT.PlayerState && typeof root.YT.PlayerState[name] === "number") {
      return root.YT.PlayerState[name];
    }
    return fallback;
  }

  function readIndex() {
    try { return player.getPlaylistIndex(); } catch (err) { return -1; }
  }

  function readLength() {
    try {
      var list = player.getPlaylist();
      return list && list.length ? list.length : 0;
    } catch (err) {
      return 0;
    }
  }

  function onState(event) {
    var entry;
    if (!event) return;
    playerState = event.data;
    if (karaoke.open) paintKaraokePlay();
    if (event.data === stateCode("PLAYING", 1)) {
      errorHops = 0;
      clearEmbedError();
      setWake(true);
      if (currentId) notePlay(currentId);
      // Previous stays disabled at 0:00 on the first song until playback passes 3s.
      setTimeout(paintSkipButtons, 3100);
      return;
    }
    if (event.data === stateCode("PAUSED", 2)) {
      setWake(false);
      return;
    }
    if (event.data !== stateCode("ENDED", 0)) return;
    entry = findEntry(currentId);
    if (entry && entry.playlistId && !playlistEnded(readIndex(), readLength())) return;
    goNext(false);
  }

  function onPlayerError() {
    showEmbedError(findEntry(currentId));
    goNext(true);
  }

  function requestWake() {
    if (!wakeOn) return;
    if (!navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return;
    if (wakeSentinel) return;
    navigator.wakeLock.request("screen").then(function (sentinel) {
      if (!wakeOn) {
        if (sentinel.release) sentinel.release().catch(function () {});
        return;
      }
      wakeSentinel = sentinel;
      if (sentinel.addEventListener) {
        sentinel.addEventListener("release", function () { wakeSentinel = null; });
      }
    }).catch(function () {});
  }

  function setWake(on) {
    var sentinel;
    wakeOn = !!on;
    if (!wakeOn) {
      sentinel = wakeSentinel;
      wakeSentinel = null;
      if (sentinel && sentinel.release) sentinel.release().catch(function () {});
      return;
    }
    requestWake();
  }

  function createPlayer(entry) {
    var vars;
    var opts;
    if (player || !root.YT || !root.YT.Player) return;
    vars = youtubePlayerVars(entry);
    opts = {
      host: "https://www.youtube-nocookie.com",
      width: "100%",
      height: "100%",
      playerVars: vars,
      events: {
        onReady: function () {
          playerReady = true;
          armPlayerFrame();
          if (pending) {
            var fn = pending;
            pending = null;
            fn();
          }
        },
        onStateChange: onState,
        onError: onPlayerError,
      },
    };
    if (entry && entry.youtubeId && !entry.playlistId) opts.videoId = entry.youtubeId;
    player = new root.YT.Player("player", opts);
    armPlayerFrame();
    setTimeout(armPlayerFrame, 0);
  }

  // Fallback when the IFrame API cannot run (script blocked or failed): put a
  // plain YouTube embed in the player box so the song page still shows the
  // thumbnail and YouTube's play button. Play all / Prev / Next swap its src.

  function ensureEmbed() {
    var host;
    var frame;
    var entry;
    var src;
    if (!apiFailed || player) return;
    entry = findEntry(currentId) || findEntry(hashId());
    src = plainEmbedSrc(entry);
    host = document.getElementById("player-wrap");
    if (!host || !src) return;
    frame = host.querySelector("iframe.plain-embed");
    if (!frame) {
      host.textContent = "";
      frame = document.createElement("iframe");
      frame.className = "plain-embed";
      frame.id = "player";
      frame.title = "YouTube video player";
      frame.setAttribute("allow", YOUTUBE_IFRAME_ALLOW);
      frame.setAttribute("allowfullscreen", "");
      frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
      host.appendChild(frame);
    }
    if (frame.getAttribute("src") !== src) frame.setAttribute("src", src);
  }

  function apiUnavailable() {
    if (player || apiFailed) return;
    apiFailed = true;
    var wrap = document.getElementById("player-wrap");
    if (wrap) wrap.classList.add("is-live");
    if (!currentId && hashId()) currentId = hashId();
    renderNow();
    placePlayer();
    ensureEmbed();
  }

  function loadYouTube() {
    var tag;
    var entry = findEntry(hashId());
    if (root.YT && root.YT.Player) {
      createPlayer(wanted || entry);
      return;
    }
    root.onYouTubeIframeAPIReady = function () { createPlayer(wanted || findEntry(hashId())); };
    tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.onerror = apiUnavailable;
    document.head.appendChild(tag);
    setTimeout(function () {
      if (!root.YT || !root.YT.Player) apiUnavailable();
    }, 6000);
  }

  function onChipClick(event) {
    var btn = event.target.closest("button[data-all], button[data-group], button[data-favorites]");
    if (!btn || !event.currentTarget.contains(btn)) return;
    if (btn.hasAttribute("data-all")) {
      filters = blankFilters();
      favoritesOnly = false;
    } else if (btn.hasAttribute("data-favorites")) {
      favoritesOnly = !favoritesOnly;
    } else {
      filters = toggleFilter(filters, btn.getAttribute("data-group"), btn.getAttribute("data-value"));
    }
    saveFilters(filters);
    saveLibrary();
    syncFilterUrl();
    render();
  }

  function toggleFavorite(id) {
    var entry = findEntry(id);
    var btn;
    var on;
    if (!entry) return;
    favorites = toggleFavoriteState(entry, favorites);
    saveJson(FAV_KEY, favorites);
    on = isFavorite(entry, favorites);
    btn = document.querySelector('.card-fav[data-id="' + String(id).replace(/"/g, "") + '"]');
    if (btn) {
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("aria-label", on ? "Remove from favorites" : "Add to favorites");
    }
    paintChips();
    if (favoritesOnly && !hashId()) renderList();
  }

  function paintStats() {
    var body = document.getElementById("stats-body");
    var stats = listeningStats(catalog, plays);
    var summary;
    var sortBtn;
    var list;
    var empty;
    var i;
    var item;
    var row;
    var title;
    var meta;
    if (!body) return;
    body.textContent = "";
    summary = document.createElement("div");
    summary.className = "stats-summary";
    summary.innerHTML = "";
    [
      { label: "Total plays", value: String(stats.totalPlays) },
      { label: "Tracks played", value: String(stats.uniqueTracks) },
      { label: "Favorites", value: String(favoriteCount(catalog, favorites)) },
    ].forEach(function (bit) {
      var cell = document.createElement("div");
      var strong = document.createElement("strong");
      var span = document.createElement("span");
      cell.className = "stats-cell";
      strong.textContent = bit.value;
      span.textContent = bit.label;
      cell.appendChild(strong);
      cell.appendChild(span);
      summary.appendChild(cell);
    });
    body.appendChild(summary);
    sortBtn = document.createElement("button");
    sortBtn.type = "button";
    sortBtn.id = "stats-sort";
    sortBtn.className = "stats-sort ui-btn" + (playsSort ? " is-on" : " ui-btn-ghost");
    sortBtn.setAttribute("aria-pressed", playsSort ? "true" : "false");
    sortBtn.textContent = playsSort ? "Sorted by most played" : "Sort by most played";
    body.appendChild(sortBtn);
    if (!stats.top.length) {
      empty = document.createElement("p");
      empty.className = "none";
      empty.textContent = "No plays yet";
      body.appendChild(empty);
      return;
    }
    list = document.createElement("ol");
    list.className = "stats-list";
    for (i = 0; i < Math.min(stats.top.length, 12); i++) {
      item = stats.top[i];
      row = document.createElement("li");
      title = document.createElement("button");
      title.type = "button";
      title.className = "stats-track";
      title.setAttribute("data-id", item.entry.id);
      title.textContent = simpTitle(item.entry);
      meta = document.createElement("span");
      meta.className = "stats-meta";
      meta.textContent = simpArtist(item.entry) + " · " + (item.plays === 1 ? "1 play" : item.plays + " plays");
      row.appendChild(title);
      row.appendChild(meta);
      list.appendChild(row);
    }
    body.appendChild(list);
  }

  function openStats() {
    paintStats();
    document.getElementById("stats-sheet").hidden = false;
  }

  function closeStats() {
    document.getElementById("stats-sheet").hidden = true;
  }

  function onHash() {
    var entry;
    render();
    if (!resumePlay) return;
    resumePlay = false;
    entry = findEntry(currentId);
    if (entry) startPlayback(entry);
  }

  var lyricsScale = LYRICS_SCALE_DEFAULT;
  var lyricsPinch = { active: false, startDist: 0, startScale: LYRICS_SCALE_DEFAULT };
  var lyricsPinchEndedAt = 0;

  function applyLyricsScale(scale) {
    lyricsScale = clampLyricsScale(scale);
    document.documentElement.style.setProperty("--lyrics-scale", String(lyricsScale));
    return lyricsScale;
  }

  function lyricsPinchSurface(event) {
    var t = event && event.target;
    var i;
    var touch;
    var el;
    if (t && t.closest && t.closest(".lyrics-body, .karaoke-body")) return true;
    if (!event || !event.touches) return false;
    for (i = 0; i < event.touches.length; i++) {
      touch = event.touches[i];
      el = document.elementFromPoint(touch.clientX, touch.clientY);
      if (el && el.closest && el.closest(".lyrics-body, .karaoke-body")) return true;
    }
    return false;
  }

  function lyricsTouchPair(touches) {
    if (!touches || touches.length !== 2) return null;
    return [
      { x: touches[0].clientX, y: touches[0].clientY },
      { x: touches[1].clientX, y: touches[1].clientY },
    ];
  }

  function onLyricsTouchStart(event) {
    var pair;
    if (event.touches.length !== 2) return;
    if (!lyricsPinch.active && !lyricsPinchSurface(event)) return;
    pair = lyricsTouchPair(event.touches);
    lyricsPinch.active = true;
    lyricsPinch.startDist = pinchDistance(pair[0], pair[1]);
    lyricsPinch.startScale = lyricsScale;
    if (event.cancelable) event.preventDefault();
  }

  function onLyricsTouchMove(event) {
    var pair;
    var dist;
    if (!lyricsPinch.active || event.touches.length !== 2) return;
    if (event.cancelable) event.preventDefault();
    pair = lyricsTouchPair(event.touches);
    dist = pinchDistance(pair[0], pair[1]);
    applyLyricsScale(lyricsScaleFromPinch(lyricsPinch.startScale, lyricsPinch.startDist, dist));
    writeLyricsScale(localStorage, lyricsScale);
  }

  function onLyricsTouchEnd(event) {
    if (!lyricsPinch.active) return;
    if (event.touches && event.touches.length >= 2) return;
    lyricsPinch.active = false;
    lyricsPinchEndedAt = Date.now();
    writeLyricsScale(localStorage, lyricsScale);
  }

  function bindLyricsPinch() {
    var opts = { capture: true, passive: false };
    applyLyricsScale(readLyricsScale(localStorage));
    document.addEventListener("touchstart", onLyricsTouchStart, opts);
    document.addEventListener("touchmove", onLyricsTouchMove, opts);
    document.addEventListener("touchend", onLyricsTouchEnd, opts);
    document.addEventListener("touchcancel", onLyricsTouchEnd, opts);
  }

  function bind() {
    bindLyricsPinch();
    document.getElementById("chip-row").addEventListener("click", onChipClick);
    document.getElementById("sheet-body").addEventListener("click", onChipClick);
    document.getElementById("view").addEventListener("click", function (event) {
      var fav = event.target.closest(".card-fav");
      var link;
      var track;
      if (fav) {
        event.preventDefault();
        event.stopPropagation();
        toggleFavorite(fav.getAttribute("data-id"));
        return;
      }
      track = event.target.closest(".stats-track");
      if (track) {
        event.preventDefault();
        closeStats();
        errorHops = 0;
        playId(track.getAttribute("data-id"));
        return;
      }
      link = event.target.closest("a.card-link");
      if (!link) return;
      event.preventDefault();
      errorHops = 0;
      showEntry(link.closest(".card").getAttribute("data-id"), "detail");
    });
    document.getElementById("search").addEventListener("input", function (event) {
      query = event.target.value;
      syncFilterUrl();
      if (!hashId()) renderList();
      renderNow();
    });
    document.getElementById("bpm-sort").addEventListener("click", function (event) {
      bpmSort = !bpmSort;
      if (bpmSort) playsSort = false;
      event.currentTarget.setAttribute("aria-pressed", bpmSort ? "true" : "false");
      event.currentTarget.classList.toggle("is-on", bpmSort);
      saveLibrary();
      if (!hashId()) renderList();
      renderNow();
      if (!document.getElementById("stats-sheet").hidden) paintStats();
    });
    document.getElementById("play-all").addEventListener("click", function () {
      var list = queue();
      if (!list.length) return;
      errorHops = 0;
      playId(list[0].id);
    });
    document.getElementById("prev").addEventListener("click", function () {
      var time = readPlayerTime();
      var id = prevTarget(queue(), currentId, time);
      if (!id) return;
      errorHops = 0;
      if (id === currentId) {
        restartCurrent();
        paintSkipButtons();
        return;
      }
      playId(id);
    });
    document.getElementById("play-yt").addEventListener("click", function () {
      var list = queue();
      var id = currentId || (list.length ? list[0].id : null);
      var url = watchVideosUrl(list, id);
      // Fallback: if no queue URL can be built, open just the current song.
      if (!url && id && findEntry(id)) url = findEntry(id).youtube || "";
      if (!url) return;
      if (id) notePlay(id);
      window.open(url, "_blank", "noopener");
    });
    document.getElementById("next").addEventListener("click", function () {
      var id = nextId(queue(), currentId);
      if (!id) return;
      errorHops = 0;
      playId(id);
    });
    document.getElementById("player-expand-btn").addEventListener("click", openPlayerExpand);
    document.getElementById("mini-expand").addEventListener("click", openPlayerExpand);
    document.getElementById("player-expand-close").addEventListener("click", closePlayerExpand);
    document.getElementById("expand-prev").addEventListener("click", function () {
      document.getElementById("prev").click();
    });
    document.getElementById("expand-next").addEventListener("click", function () {
      document.getElementById("next").click();
    });
    document.getElementById("expand-play-yt").addEventListener("click", function () {
      document.getElementById("play-yt").click();
    });
    document.getElementById("expand-lyrics").addEventListener("click", openExpandLyrics);
    document.getElementById("back-btn").addEventListener("click", function () {
      if (karaoke.open) {
        closeKaraoke(true);
        return;
      }
      resumePlay = false;
      if (location.hash && location.hash !== "#/") location.hash = "#/";
      else render();
    });
    document.getElementById("filters-open").addEventListener("click", function () {
      document.getElementById("sheet").hidden = false;
    });
    document.getElementById("filters-close").addEventListener("click", function () {
      document.getElementById("sheet").hidden = true;
    });
    document.getElementById("sheet").addEventListener("click", function (event) {
      if (event.target === event.currentTarget) event.currentTarget.hidden = true;
    });
    document.getElementById("stats-open").addEventListener("click", openStats);
    document.getElementById("stats-close").addEventListener("click", closeStats);
    document.getElementById("stats-sheet").addEventListener("click", function (event) {
      var sortBtn = event.target.closest("#stats-sort");
      var track = event.target.closest(".stats-track");
      if (event.target === event.currentTarget) {
        closeStats();
        return;
      }
      if (sortBtn) {
        playsSort = !playsSort;
        if (playsSort) {
          bpmSort = false;
          document.getElementById("bpm-sort").setAttribute("aria-pressed", "false");
          document.getElementById("bpm-sort").classList.remove("is-on");
        }
        saveLibrary();
        paintStats();
        if (!hashId()) renderList();
        renderNow();
        return;
      }
      if (track) {
        closeStats();
        errorHops = 0;
        playId(track.getAttribute("data-id"));
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        document.getElementById("sheet").hidden = true;
        closeStats();
        if (karaoke.open) closeKaraoke(true);
        else if (playerExpand.open) closePlayerExpand();
      }
    });
    window.addEventListener("hashchange", onHash);
    window.addEventListener("resize", function () { pinTools(); placePlayer(); });
    window.addEventListener("orientationchange", function () { placePlayer(); });
    window.addEventListener("scroll", placePlayer, { passive: true });
    document.addEventListener("visibilitychange", function () {
      var playing = false;
      if (document.visibilityState !== "visible") return;
      try {
        playing = player && player.getPlayerState() === stateCode("PLAYING", 1);
      } catch (err) {}
      if (playing || wakeOn) requestWake();
    });
  }

  // Keep the address bar shareable without adding history entries, so Back
  // still leaves the page (or closes karaoke) instead of stepping through filters.
  function syncFilterUrl() {
    var qs = filterSearchFromState(filters, query);
    var next = location.pathname + (qs ? "?" + qs : "") + location.hash;
    if (next === location.pathname + location.search + location.hash) return;
    try { history.replaceState(history.state, document.title, next); } catch (err) {}
  }

  function boot(data) {
    var parsed;
    var searchBox;
    catalog = Array.isArray(data) ? data : [];
    parsed = filtersFromSearch(location.search, catalog);
    if (parsed.specified) {
      filters = parsed.filters;
      query = parsed.query;
      saveFilters(filters);
    } else {
      filters = loadFilters();
    }
    searchBox = document.getElementById("search");
    if (searchBox) searchBox.value = query;
    loadLibrary();
    bind();
    bindMediaSession();
    render();
    if (hashId() && findEntry(hashId())) cuePlayback(findEntry(hashId()));
    loadYouTube();
  }

  fetch("data/music.json?v=4").then(function (res) {
    if (!res.ok) throw new Error("missing");
    return res.json();
  }).then(boot).catch(function () { boot([]); });
})(typeof globalThis !== "undefined" ? globalThis : this);
