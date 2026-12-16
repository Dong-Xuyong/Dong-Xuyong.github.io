/**
 * Music. Filters: OR inside a group, AND across groups.
 * One YouTube player. A playlist advances only after its last video.
 */
(function (root) {
  "use strict";

  var GROUPS = ["use", "genre", "mood", "playlist", "artist", "tempo", "energy"];
  var ARTIST_CHIP_LIMIT = 30;
  var WATCH_VIDEOS_LIMIT = 50;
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

  function blankFilters() {
    return { use: [], genre: [], mood: [], playlist: [], artist: [], tempo: [], energy: [] };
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

  function haystack(entry) {
    var parts = [entry.title || "", entry.artist || ""];
    var i;
    if (typeof entry.bpm === "number") parts.push(String(entry.bpm));
    for (i = 0; i < (entry.genre || []).length; i++) parts.push(entry.genre[i]);
    for (i = 0; i < (entry.mood || []).length; i++) parts.push(entry.mood[i]);
    for (i = 0; i < (entry.use || []).length; i++) parts.push(entry.use[i]);
    if (entry.energy) parts.push(entry.energy);
    for (i = 0; i < (entry.playlists || []).length; i++) parts.push(entry.playlists[i]);
    return parts.join("\n").toLowerCase();
  }

  function matches(entry, filters, query) {
    var f = filters || blankFilters();
    var q = String(query || "").trim().toLowerCase();
    var tempo;
    if (!entry) return false;
    if (!includesOne(f.use, entry.use || [])) return false;
    if (!includesOne(f.genre, entry.genre || [])) return false;
    if (!includesOne(f.mood, entry.mood || [])) return false;
    if (!includesOne(f.playlist, entry.playlists || [])) return false;
    if (!includesOne(f.artist, entry.artist ? [entry.artist] : [])) return false;
    tempo = tempoBucket(entry.bpm);
    if (f.tempo && f.tempo.length && (!tempo || f.tempo.indexOf(tempo) === -1)) return false;
    if (!includesOne(f.energy, entry.energy ? [entry.energy] : [])) return false;
    if (q && haystack(entry).indexOf(q) === -1) return false;
    return true;
  }

  function applyFilters(entries, filters, query) {
    var list = Array.isArray(entries) ? entries : [];
    var out = [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (matches(list[i], filters, query)) out.push(list[i]);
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

  // True only when the player reports the last playlist index.
  function playlistEnded(index, length) {
    if (typeof length !== "number" || length < 1) return false;
    if (typeof index !== "number" || index < 0) return false;
    return index >= length - 1;
  }

  function chipGroups(entries) {
    var list = Array.isArray(entries) ? entries : [];
    var useOn = {};
    var genre = [];
    var mood = [];
    var artist = [];
    var playlist = [];
    var artistCount = {};
    var tempoOn = {};
    var energyOn = {};
    var i;
    var j;
    var entry;
    var tempo;
    for (i = 0; i < list.length; i++) {
      entry = list[i];
      if (!entry) continue;
      for (j = 0; j < (entry.use || []).length; j++) useOn[entry.use[j]] = true;
      for (j = 0; j < (entry.genre || []).length; j++) {
        if (genre.indexOf(entry.genre[j]) === -1) genre.push(entry.genre[j]);
      }
      for (j = 0; j < (entry.mood || []).length; j++) {
        if (mood.indexOf(entry.mood[j]) === -1) mood.push(entry.mood[j]);
      }
      if (entry.artist && artist.indexOf(entry.artist) === -1) artist.push(entry.artist);
      if (entry.artist) artistCount[entry.artist] = (artistCount[entry.artist] || 0) + 1;
      for (j = 0; j < (entry.playlists || []).length; j++) {
        if (playlist.indexOf(entry.playlists[j]) === -1) playlist.push(entry.playlists[j]);
      }
      tempo = tempoBucket(entry.bpm);
      if (tempo) tempoOn[tempo] = true;
      if (entry.energy) energyOn[entry.energy] = true;
    }
    return [
      {
        id: "use",
        label: "Use",
        chips: USES.filter(function (item) { return useOn[item.id]; }).map(function (item) {
          return { value: item.id, label: item.label };
        }),
      },
      { id: "genre", label: "Genre", chips: genre.map(pair) },
      { id: "mood", label: "Mood", chips: mood.map(pair) },
      { id: "playlist", label: "Playlist", chips: playlist.map(pair) },
      { id: "artist", label: "Artist", chips: topArtists(artist, artistCount).map(pair) },
      {
        id: "tempo",
        label: "Tempo",
        chips: TEMPOS.filter(function (value) { return tempoOn[value]; }).map(pair),
      },
      {
        id: "energy",
        label: "Energy",
        chips: ENERGIES.filter(function (value) { return energyOn[value]; }).map(function (value) {
          return { value: value, label: labelEnergy(value) };
        }),
      },
    ];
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

  function pair(value) {
    return { value: value, label: value };
  }

  function tagLabels(entry) {
    var out = [];
    var map = {};
    var i;
    for (i = 0; i < USES.length; i++) map[USES[i].id] = USES[i].label;
    for (i = 0; i < (entry.use || []).length; i++) {
      if (map[entry.use[i]]) out.push(map[entry.use[i]]);
    }
    for (i = 0; i < (entry.genre || []).length; i++) out.push(entry.genre[i]);
    for (i = 0; i < (entry.mood || []).length; i++) out.push(entry.mood[i]);
    if (entry.energy) out.push(labelEnergy(entry.energy));
    if (typeof entry.bpm === "number") out.push(entry.bpm + " BPM");
    return out;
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
    queueVideoIds: queueVideoIds,
    watchVideosUrl: watchVideosUrl,
  };

  root.Music = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  var catalog = [];
  var filters = blankFilters();
  var query = "";
  var bpmSort = false;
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

  function queue() {
    return orderByBpm(applyFilters(catalog, filters, query), bpmSort);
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

  function chipButton(label, attrs, on) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip" + (on ? " is-on" : "");
    btn.textContent = label;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    Object.keys(attrs).forEach(function (key) {
      btn.setAttribute(key, attrs[key]);
    });
    return btn;
  }

  function paintChips() {
    var row = document.getElementById("chip-row");
    var left = row.scrollLeft;
    var allOn = !anySelected(filters);
    row.textContent = "";
    row.appendChild(chipButton("All", { "data-all": "1" }, allOn));
    chipGroups(catalog).forEach(function (group) {
      var sep;
      var label;
      if (!group.chips.length) return;
      sep = document.createElement("span");
      sep.className = "chip-sep";
      sep.setAttribute("aria-hidden", "true");
      label = document.createElement("span");
      label.className = "group-label";
      label.textContent = group.label;
      row.appendChild(sep);
      row.appendChild(label);
      group.chips.forEach(function (chip) {
        var on = (filters[group.id] || []).indexOf(chip.value) !== -1;
        row.appendChild(chipButton(chip.label, {
          "data-group": group.id,
          "data-value": chip.value,
        }, on));
      });
    });
    row.scrollLeft = left;
    paintSheet();
  }

  function paintSheet() {
    var body = document.getElementById("sheet-body");
    var allOn = !anySelected(filters);
    var allRow = document.createElement("div");
    body.textContent = "";
    allRow.className = "sheet-chips";
    allRow.appendChild(chipButton("All", { "data-all": "1" }, allOn));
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
        }, on));
      });
      section.appendChild(heading);
      section.appendChild(chips);
      body.appendChild(section);
    });
  }

  function tagsFor(entry, host) {
    tagLabels(entry).forEach(function (label) {
      var span = document.createElement("span");
      span.className = "tag";
      span.textContent = label;
      host.appendChild(span);
    });
  }

  function cardFor(entry) {
    var link = document.createElement("a");
    var title = document.createElement("h2");
    var artist = document.createElement("p");
    var tags = document.createElement("div");
    link.className = "card" + (entry.id === currentId ? " is-playing" : "");
    link.href = "#/" + encodeURIComponent(entry.id);
    link.setAttribute("data-id", entry.id);
    if (entry.id === currentId) link.setAttribute("aria-current", "true");
    title.className = "card-title";
    title.textContent = entry.title;
    artist.className = "card-artist";
    artist.textContent = entry.artist;
    tags.className = "tags";
    tagsFor(entry, tags);
    link.appendChild(title);
    link.appendChild(artist);
    link.appendChild(tags);
    return link;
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
    var detail = document.getElementById("detail-player");
    var slot = detail || document.getElementById("mini-player");
    var rect;
    if (!wrap || !slot) return;
    wrap.classList.toggle("is-large", !!detail);
    wrap.classList.toggle("is-live", !!currentId);
    document.getElementById("mini-player").classList.toggle("is-live", !!currentId);
    if (!detail && !currentId) {
      wrap.classList.remove("is-placed");
      return;
    }
    wrap.classList.add("is-placed");
    wrap.style.zIndex = detail ? "20" : "31";
    rect = slot.getBoundingClientRect();
    wrap.style.left = rect.left + "px";
    wrap.style.top = rect.top + "px";
    wrap.style.width = rect.width + "px";
    wrap.style.height = rect.height + "px";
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
    title.textContent = entry.title;
    artist.className = "detail-artist";
    artist.textContent = entry.artist;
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
        ms.metadata = new root.MediaMetadata({ title: entry.title || "", artist: entry.artist || "", album: "Music", artwork: art });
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
    document.getElementById("now-title").textContent = entry ? entry.title : "";
    document.getElementById("now-artist").textContent = entry ? entry.artist : "";
    document.getElementById("play-all").disabled = !list.length;
    document.getElementById("prev").disabled = !prevId(list, currentId);
    document.getElementById("next").disabled = !nextId(list, currentId);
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
    whenReady(function () {
      if (!player || !player.loadVideoById) return;
      if (entry.playlistId) {
        player.loadPlaylist({ listType: "playlist", list: entry.playlistId, index: 0 });
      } else if (entry.youtubeId) {
        player.loadVideoById({ videoId: entry.youtubeId });
      }
    });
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
    if (event.data === stateCode("PLAYING", 1)) {
      errorHops = 0;
      clearEmbedError();
      setWake(true);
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
    vars = { playsinline: 1, rel: 0, modestbranding: 1 };
    if (entry && entry.playlistId) {
      vars.listType = "playlist";
      vars.list = entry.playlistId;
    }
    opts = {
      host: "https://www.youtube-nocookie.com",
      width: "100%",
      height: "100%",
      playerVars: vars,
      events: {
        onReady: function () {
          playerReady = true;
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
  }

  // Fallback when the IFrame API cannot run (script blocked or failed): put a
  // plain YouTube embed in the player box so the song page still shows the
  // thumbnail and YouTube's play button. Play all / Prev / Next swap its src.
  function plainEmbedSrc(entry) {
    if (!entry) return "";
    if (entry.playlistId) {
      return "https://www.youtube.com/embed/videoseries?list=" + encodeURIComponent(entry.playlistId) + "&playsinline=1&rel=0";
    }
    if (entry.youtubeId) {
      return "https://www.youtube.com/embed/" + encodeURIComponent(entry.youtubeId) + "?playsinline=1&rel=0";
    }
    return "";
  }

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
      frame.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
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
    var btn = event.target.closest("button[data-all], button[data-group]");
    if (!btn || !event.currentTarget.contains(btn)) return;
    if (btn.hasAttribute("data-all")) filters = blankFilters();
    else filters = toggleFilter(filters, btn.getAttribute("data-group"), btn.getAttribute("data-value"));
    saveFilters(filters);
    render();
  }

  function onHash() {
    var entry;
    render();
    if (!resumePlay) return;
    resumePlay = false;
    entry = findEntry(currentId);
    if (entry) startPlayback(entry);
  }

  function bind() {
    document.getElementById("chip-row").addEventListener("click", onChipClick);
    document.getElementById("sheet-body").addEventListener("click", onChipClick);
    document.getElementById("view").addEventListener("click", function (event) {
      var card = event.target.closest("a.card");
      if (!card) return;
      event.preventDefault();
      errorHops = 0;
      showEntry(card.getAttribute("data-id"), "detail");
    });
    document.getElementById("search").addEventListener("input", function (event) {
      query = event.target.value;
      if (!hashId()) renderList();
      renderNow();
    });
    document.getElementById("bpm-sort").addEventListener("click", function (event) {
      bpmSort = !bpmSort;
      event.currentTarget.setAttribute("aria-pressed", bpmSort ? "true" : "false");
      event.currentTarget.classList.toggle("is-on", bpmSort);
      if (!hashId()) renderList();
      renderNow();
    });
    document.getElementById("play-all").addEventListener("click", function () {
      var list = queue();
      if (!list.length) return;
      errorHops = 0;
      playId(list[0].id);
    });
    document.getElementById("prev").addEventListener("click", function () {
      var id = prevId(queue(), currentId);
      if (!id) return;
      errorHops = 0;
      playId(id);
    });
    document.getElementById("play-yt").addEventListener("click", function () {
      var list = queue();
      var id = currentId || (list.length ? list[0].id : null);
      var url = watchVideosUrl(list, id);
      // Fallback: if no queue URL can be built, open just the current song.
      if (!url && id && findEntry(id)) url = findEntry(id).youtube || "";
      if (!url) return;
      window.open(url, "_blank", "noopener");
    });
    document.getElementById("next").addEventListener("click", function () {
      var id = nextId(queue(), currentId);
      if (!id) return;
      errorHops = 0;
      playId(id);
    });
    document.getElementById("back-btn").addEventListener("click", function () {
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
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") document.getElementById("sheet").hidden = true;
    });
    window.addEventListener("hashchange", onHash);
    window.addEventListener("resize", function () { pinTools(); placePlayer(); });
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

  function boot(data) {
    catalog = Array.isArray(data) ? data : [];
    filters = loadFilters();
    bind();
    bindMediaSession();
    render();
    if (hashId() && findEntry(hashId())) cuePlayback(findEntry(hashId()));
    loadYouTube();
  }

  fetch("data/music.json").then(function (res) {
    if (!res.ok) throw new Error("missing");
    return res.json();
  }).then(boot).catch(function () { boot([]); });
})(typeof globalThis !== "undefined" ? globalThis : this);
