/**
 * Speaking Coach Analysis + Compass Prompts + Focused Speaking Prompt Practice.
 * Default app view at /audio-flashcards/ (#speak | #speak/session/<slug>).
 * Data: speaking-data/data/index.json, data/sessions/<slug>.json, data/reps.json.
 * Read-only Compass prompts come from app.js via setCompassPrompts() (never writes compass.json).
 * Practice logs write to audio-flashcards.json via window.SpeakingProgress.
 */

(function () {
  "use strict";

  const root = document.getElementById("speaking-root");
  const headerMeta = document.getElementById("header-meta");
  const APP_NAME = "Speaking";

  let catalogCache = null;
  let catalogError = null;
  let detailCache = new Map();
  let loadedSessions = [];
  let homeQuery = "";
  let chartSeriesId = "all";

  let compassPrompts = [];
  let compassLoaded = false;

  // Focused Speaking Prompt Practice state
  let activePrompt = null;
  let promptFromDeepLink = false;
  let timerPresetSec = 60;
  let timerRemainingSec = 60;
  let timerRunning = false;
  let timerInterval = 0;
  let promptSpeaking = false;
  let repSpeakingKey = "";
  let unmountPromptVoicePicker = null;
  let unmountRepVoicePicker = null;

  const TIER_RANK = { rookie: 1, "pretty good": 2, natural: 3 };

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parseRoute() {
    const hash = (location.hash || "").replace(/^#/, "").trim();
    if (!hash || hash === "speak") return { name: "home" };
    const qIndex = hash.indexOf("?");
    const pathOnly = qIndex === -1 ? hash : hash.slice(0, qIndex);
    const query = qIndex === -1 ? "" : hash.slice(qIndex + 1);
    const parts = pathOnly.split("/").filter(Boolean);
    if (parts[0] === "scripts" || parts[0] === "stories") return { name: "inactive" };
    if (parts[0] === "speak" && parts[1] === "session" && parts[2]) {
      return { name: "session", slug: decodeURIComponent(parts[2]) };
    }
    if (parts[0] === "speak" && parts[1] === "lesson" && parts[2]) {
      return { name: "lesson", slug: decodeURIComponent(parts[2]) };
    }
    if (parts[0] === "speak" && parts[1] === "feedback" && parts[2]) {
      return { name: "feedback", slug: decodeURIComponent(parts[2]) };
    }
    if (parts[0] === "speak" && parts[1] === "take") {
      return { name: "take", query: query };
    }
    if (parts[0] === "speak" && parts[1] === "baseline") return { name: "baseline" };
    if (parts[0] === "speak" && parts[1] === "habits") return { name: "habits" };
    if (parts[0] === "speak" && parts[1] === "stories") return { name: "stories" };
    return { name: "home" };
  }

  function demoOn() {
    return /(?:\?|&)demo=1(?:&|$)/.test(location.search) || /demo-standup|demo-retro/.test(location.hash);
  }

  async function fetchJson(path) {
    if (demoOn() && window.Karaoke && window.Karaoke.demoBundle) {
      const bundle = window.Karaoke.demoBundle();
      const clean = String(path || "");
      if (clean.indexOf("index.json") !== -1) return bundle.index;
      if (clean.indexOf("reps.json") !== -1) return bundle.reps;
      const match = /sessions\/([^/?#]+)\.json/.exec(clean);
      if (match) {
        const slug = decodeURIComponent(match[1]);
        if (bundle.sessions[slug]) return bundle.sessions[slug];
      }
    }
    return window.PrivateData.json(path);
  }

  async function loadCatalog() {
    if (catalogCache) return catalogCache;
    catalogCache = await fetchJson("data/index.json");
    return catalogCache;
  }

  function setLoading(msg) {
    root.innerHTML = `<div class="state-panel ui-card dx-card">${escapeHtml(msg || "Loading…")}</div>`;
  }

  function setError(msg) {
    root.innerHTML = `<div class="state-panel error ui-card dx-card">${escapeHtml(msg)}</div>`;
  }

  function formatDate(iso) {
    if (!iso) return "";
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso).trim());
    const d = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date(iso);
    if (Number.isNaN(d.getTime())) return escapeHtml(iso);
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function shortDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!match) return "";
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function formatScore(n) {
    if (n == null || !Number.isFinite(n)) return "—";
    const rounded = Math.round(n * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  function formatTimer(sec) {
    const s = Math.max(0, Math.ceil(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function updateHeaderMeta(text) {
    if (headerMeta) headerMeta.textContent = text || "";
  }

  function catalogStats(catalog) {
    const sessions = catalog && Array.isArray(catalog.sessions) ? catalog.sessions : [];
    const count = (catalog && catalog.sessionCount) ?? sessions.length;
    const full = sessions.filter((s) => (s.status || "full").toLowerCase() !== "provisional").length;
    const gen = catalog && catalog.generated
      ? new Date(catalog.generated).toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : "—";
    return { sessions, count, full, gen };
  }

  function sectionHead(eyebrow, title) {
    return `
      <div class="section-heading">
        <div>
          <span class="eyebrow">${escapeHtml(eyebrow)}</span>
          <h2>${escapeHtml(title)}</h2>
        </div>
      </div>`;
  }

  function scoreBar(label, value, max = 5) {
    const n = Math.max(0, Math.min(max, Number(value) || 0));
    const pct = (n / max) * 100;
    return `
      <div class="score-row">
        <span class="score-label">${escapeHtml(label)}</span>
        <div class="score-track" aria-hidden="true"><div class="score-fill" style="width:${pct}%"></div></div>
        <span class="score-num">${n}/${max}</span>
      </div>`;
  }

  function tierClass(tier) {
    const t = String(tier || "").toLowerCase();
    if (t === "natural") return "tier-natural";
    if (t === "pretty good") return "tier-pretty";
    return "tier-rookie";
  }

  function renderLevels(levels) {
    if (!levels || typeof levels !== "object") return "";
    const channels = ["voice", "body", "words"];
    const cells = channels
      .map((ch) => {
        const tier = levels[ch] || "—";
        return `
          <div class="level-cell ${tierClass(tier)}">
            <span class="level-channel">${escapeHtml(ch)}</span>
            <span class="level-tier">${escapeHtml(tier)}</span>
          </div>`;
      })
      .join("");
    return `
      <section class="levels-block">
        ${sectionHead("Communication levels", "Voice, body, words")}
        <div class="level-grid">${cells}</div>
      </section>`;
  }

  function renderTopFixes(topFixes) {
    const items = Array.isArray(topFixes) ? topFixes : [];
    if (items.length === 0) return "";
    const lis = items
      .map((item, i) => {
        const rank = item.rank || i + 1;
        const fix = item.fix || "";
        const problem = item.problem || "";
        const instead = item.instead || "";
        const drill = item.drill || "";
        return `
          <li class="focus-card">
            <span class="focus-num">${String(rank).padStart(2, "0")}</span>
            <div class="focus-body">
              <h3>${escapeHtml(fix)}</h3>
              ${problem ? `<p class="focus-why">${escapeHtml(problem)}</p>` : ""}
              ${instead ? `<p class="focus-drill"><strong>Instead:</strong> ${escapeHtml(instead)}</p>` : ""}
              ${drill ? `<p class="focus-why">${escapeHtml(drill)}</p>` : ""}
            </div>
          </li>`;
      })
      .join("");
    return `
      <section class="focus-block">
        ${sectionHead("Top fixes", "Highest-leverage changes")}
        <ol class="focus-list">${lis}</ol>
      </section>`;
  }

  function renderScores(scores) {
    if (!scores) return "";
    const layers = scores.layers || {};
    const bars = ["structure", "delivery", "authority"]
      .filter((k) => layers[k] != null)
      .map((k) => {
        const entry = layers[k];
        const val = typeof entry === "object" ? entry.score : entry;
        return scoreBar(k, val);
      })
      .join("");
    const notes = ["structure", "delivery", "authority"]
      .map((k) => {
        const entry = layers[k];
        if (!entry || typeof entry !== "object" || !entry.note) return "";
        return `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(entry.note)}</li>`;
      })
      .filter(Boolean)
      .join("");

    return `
      <section class="scores-block">
        ${sectionHead("Rubric scores", "Structure, delivery, authority")}
        <div class="score-bars">${bars}</div>
        ${notes ? `<ul class="score-notes">${notes}</ul>` : ""}
      </section>
      ${renderLevels(scores.levels)}`;
  }

  function youtubeEmbed(videoId) {
    if (!videoId) return "";
    return `
      <div class="video-embed">
        <iframe
          src="https://www.youtube-nocookie.com/embed/${escapeHtml(videoId)}"
          title="Speaking sample"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen
          loading="lazy"
        ></iframe>
      </div>`;
  }

  function coachApi() {
    return window.SpeakingCoach || null;
  }

  function tipButton(id, label) {
    return `<button type="button" class="info-tip" aria-expanded="false" aria-controls="${escapeHtml(id)}" aria-label="Wiki source for ${escapeHtml(label)}">ⓘ</button>`;
  }

  function tipPop(id, why, sources) {
    const cites = (sources || [])
      .map(
        (src) => `
        <li class="tip-cite">
          <span class="tip-title">${escapeHtml(src.title)}</span>
          <code>${escapeHtml(src.path)}</code>
        </li>`
      )
      .join("");
    return `
      <div class="tip-pop" id="${escapeHtml(id)}" role="note" hidden>
        <p class="tip-why">${escapeHtml(why)}</p>
        <ul class="tip-cites">${cites}</ul>
      </div>`;
  }

  function renderRestartBlock(session) {
    const Coach = coachApi();
    const info = Coach.restartInfo(session);
    const count = info.count == null ? "not recorded" : String(info.count);
    const source = info.source ? ` · ${info.source}` : "";
    return `
      <p class="restart-line">Restarts: ${escapeHtml(count)}${escapeHtml(source)}</p>
      <p class="chart-note">Each repeated opening is a miss on Pause, don't restart.</p>`;
  }

  function renderVocalSubs(derived) {
    const Coach = coachApi();
    return (Coach.VOCAL_PARTS || [])
      .map((part) => {
        const value = derived.subs ? derived.subs[part.id] : null;
        const missing = value == null;
        const pct = missing ? 0 : Math.max(0, Math.min(100, (value / 5) * 100));
        const num = missing ? "not recorded" : `${formatScore(value)} · ${Coach.tierFromScore(value)}`;
        return `
          <div class="vocal-sub">
            <div class="score-row score-sub">
              <span class="score-label">${escapeHtml(part.label)} ${tipButton("tip-session-" + part.id, part.label)}</span>
              <div class="score-track" aria-hidden="true"><div class="score-fill" style="width:${pct}%"></div></div>
              <span class="score-num${missing ? " is-missing" : ""}">${escapeHtml(num)}</span>
            </div>
            ${tipPop("tip-session-" + part.id, part.why, part.sources)}
          </div>`;
      })
      .join("");
  }

  function renderSessionSkills(session) {
    const Coach = coachApi();
    if (!Coach) return "";
    const derived = Coach.deriveSession(session);
    const restarts = renderRestartBlock(session);
    if (!derived || !derived.scored) {
      return `
        <section class="scores-block session-skills">
          ${sectionHead("This take", "No scores on this memo")}
          <p class="chart-note">A session with no transcript or scores still counts as a practice day.</p>
          ${restarts}
        </section>`;
    }
    const rows = Coach.SKILLS.map((skill) => {
      const value = derived.skills[skill.id];
      const missing = value == null;
      const tier = missing ? "" : Coach.tierFromScore(value) || "—";
      const pct = missing ? 0 : Math.max(0, Math.min(100, (value / 5) * 100));
      const num = missing
        ? skill.id === "vocal"
          ? "not recorded"
          : "— · —"
        : `${formatScore(value)} · ${tier}`;
      const subs = skill.id === "vocal" ? renderVocalSubs(derived) : "";
      return `
        <div class="score-row">
          <span class="score-label">${escapeHtml(skill.label)}</span>
          <div class="score-track" aria-hidden="true"><div class="score-fill" style="width:${pct}%"></div></div>
          <span class="score-num${missing && skill.id === "vocal" ? " is-missing" : ""}">${escapeHtml(num)}</span>
        </div>
        ${subs}`;
    }).join("");
    const extras = [];
    if (derived.wpm != null) extras.push(`Pace ${derived.wpm} WPM`);
    if (derived.fillerRate != null) extras.push(`Filler rate ${derived.fillerRate}`);
    return `
      <section class="scores-block session-skills">
        ${sectionHead("This session", "Six skills")}
        <div class="score-bars">${rows}</div>
        ${extras.length ? `<p class="chart-note">${escapeHtml(extras.join(" · "))}</p>` : ""}
        ${restarts}
      </section>`;
  }

  /* ---------- Compass Prompts section (strictly read-only from compass.json) ---------- */

  function isPromptPracticedToday(id) {
    return !!(window.SpeakingProgress && window.SpeakingProgress.isPracticedToday && window.SpeakingProgress.isPracticedToday(id));
  }

  function renderCompassPromptsSection() {
    if (!compassLoaded) {
      return `<section class="ui-card home-card dx-card" id="compass-prompts">
        <div class="compass-head">
          <h2 class="mini-head">Compass prompts</h2>
        </div>
        <p class="chart-note">Loading prompts…</p>
      </section>`;
    }

    if (!compassPrompts.length) {
      return `<section class="ui-card home-card dx-card" id="compass-prompts">
        <div class="compass-head">
          <h2 class="mini-head">Compass prompts</h2>
        </div>
        <p class="chart-note">No active Compass prompts loaded. Sync with Hub or open a prompt link from Compass or Interview Prep.</p>
      </section>`;
    }

    const items = compassPrompts.map((item) => {
      const done = isPromptPracticedToday(item.id);
      const pinChip = item.pinned ? '<span class="cp-pill cp-pill--pin">Pinned</span>' : "";
      const catChip = item.category && item.category !== "Compass"
        ? `<span class="cp-pill">${escapeHtml(item.category)}</span>`
        : "";
      const doneChip = done ? '<span class="cp-pill cp-pill--done">Practiced ✓</span>' : "";
      return `
        <li>
          <button type="button" class="cp-item" data-compass-practice="${escapeHtml(item.id)}">
            <div class="cp-item-top">
              <div class="cp-pills">${pinChip}${catChip}${doneChip}</div>
              <span class="cp-go" aria-hidden="true">Practice →</span>
            </div>
            <p class="cp-prompt">${escapeHtml(item.prompt || item.question)}</p>
          </button>
        </li>`;
    }).join("");

    return `
      <section class="ui-card home-card dx-card" id="compass-prompts" aria-label="Compass prompts">
        <div class="compass-head">
          <h2 class="mini-head">Compass prompts</h2>
          <span class="cp-count">${compassPrompts.length} active</span>
        </div>
        <ul class="cp-list">${items}</ul>
      </section>`;
  }

  function refreshCompassSection() {
    if (activePrompt) return;
    const box = document.getElementById("compass-prompts");
    if (!box) return;
    const tmp = document.createElement("div");
    tmp.innerHTML = renderCompassPromptsSection();
    if (tmp.firstElementChild) box.replaceWith(tmp.firstElementChild);
  }

  /* ---------- Focused Speaking Prompt Practice view ---------- */

  function stopPromptTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = 0;
    }
    timerRunning = false;
  }

  function stopAllVoice() {
    promptSpeaking = false;
    repSpeakingKey = "";
    if (window.SpeakingVoice && window.SpeakingVoice.stop) {
      window.SpeakingVoice.stop();
    }
  }

  function cleanupPickers() {
    if (unmountPromptVoicePicker) {
      unmountPromptVoicePicker();
      unmountPromptVoicePicker = null;
    }
    if (unmountRepVoicePicker) {
      unmountRepVoicePicker();
      unmountRepVoicePicker = null;
    }
  }

  function paintPromptTimer() {
    const clock = document.getElementById("pp-clock");
    const toggle = document.getElementById("pp-timer-toggle");
    if (clock) {
      clock.textContent = formatTimer(timerRemainingSec);
      clock.classList.toggle("is-done", timerRemainingSec <= 0);
    }
    if (toggle) {
      toggle.textContent = timerRunning ? "Pause" : (timerRemainingSec < timerPresetSec && timerRemainingSec > 0 ? "Resume" : "Start timer");
    }
    document.querySelectorAll("[data-pp-dur]").forEach((btn) => {
      const on = Number(btn.getAttribute("data-pp-dur")) === timerPresetSec;
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function startPromptTimer() {
    if (timerRemainingSec <= 0) timerRemainingSec = timerPresetSec;
    timerRunning = true;
    const started = performance.now();
    const startVal = timerRemainingSec;
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      timerRemainingSec = Math.max(0, startVal - elapsed);
      if (timerRemainingSec <= 0) {
        stopPromptTimer();
      }
      paintPromptTimer();
    }, 150);
    paintPromptTimer();
  }

  function nextCompassPrompt(currentId) {
    if (!compassPrompts.length) return null;
    const idx = compassPrompts.findIndex((p) => p.id === currentId);
    if (idx === -1) return compassPrompts[0] || null;
    if (compassPrompts.length <= 1) return null;
    return compassPrompts[(idx + 1) % compassPrompts.length];
  }

  function paintPromptListenBtn() {
    const btn = document.getElementById("pp-listen");
    if (!btn) return;
    btn.textContent = promptSpeaking ? "Stop voice" : "Listen to prompt";
    btn.setAttribute("aria-pressed", promptSpeaking ? "true" : "false");
  }

  function renderPromptPracticeView() {
    if (!activePrompt) return;
    cleanupPickers();
    stopPromptTimer();
    timerRemainingSec = timerPresetSec;
    root.classList.add("is-detail");
    updateHeaderMeta(activePrompt.sourceType === "interview" ? "Interview Prep" : "Compass");
    document.title = `Practice · ${APP_NAME}`;

    const sourceLabel = activePrompt.sourceType === "interview" ? "Interview Prep" : "Compass";
    const done = isPromptPracticedToday(activePrompt.id);
    const showCat = activePrompt.category && activePrompt.category !== sourceLabel;
    const nextItem = activePrompt.sourceType === "compass" ? nextCompassPrompt(activePrompt.id) : null;
    const canSpeak = !!(window.SpeakingVoice && window.SpeakingVoice.isSupported());

    root.innerHTML = `
      <div class="pp-wrap" id="prompt-practice" data-prompt-source="${escapeHtml(activePrompt.sourceType || "compass")}">
        <button type="button" class="back-link dx-on-bg pp-back" id="pp-back">← Back to Speaking</button>
        <article class="ui-card home-card dx-card pp-card">
          <div class="pp-badges">
            <span class="cp-pill cp-pill--source">${escapeHtml(sourceLabel)}</span>
            ${activePrompt.pinned ? '<span class="cp-pill cp-pill--pin">Pinned</span>' : ""}
            ${showCat ? `<span class="cp-pill">${escapeHtml(activePrompt.category)}</span>` : ""}
            ${done ? '<span class="cp-pill cp-pill--done" id="pp-done-pill">Practiced today ✓</span>' : '<span class="cp-pill cp-pill--done" id="pp-done-pill" hidden>Practiced today ✓</span>'}
          </div>
          ${activePrompt.title ? `<p class="pp-subtitle">${escapeHtml(activePrompt.title)}</p>` : ""}
          <h1 class="pp-prompt">${escapeHtml(activePrompt.prompt || activePrompt.question)}</h1>
          ${activePrompt.context || activePrompt.answer ? `
            <div class="pp-cue-box">
              <span class="mini-head">Delivery cue</span>
              <p class="pp-cue-text">${escapeHtml(activePrompt.context || activePrompt.answer)}</p>
            </div>` : ""}

          ${canSpeak ? `
            <div class="pp-voice-row">
              <button type="button" class="mini-btn mini-btn--ghost" id="pp-listen" aria-pressed="false">Listen to prompt</button>
              <div id="pp-voice-picker" class="pp-voice-picker-slot" hidden></div>
            </div>` : ""}

          <div class="pp-timer-box" aria-label="Speaking timer">
            <div class="pp-timer-head">
              <span class="mini-head">Speaking timer</span>
              <div class="pp-dur-chips" role="group" aria-label="Timer length">
                <button type="button" class="ui-chip pp-dur" data-pp-dur="45">45s</button>
                <button type="button" class="ui-chip pp-dur is-on" data-pp-dur="60">60s</button>
                <button type="button" class="ui-chip pp-dur" data-pp-dur="90">90s</button>
                <button type="button" class="ui-chip pp-dur" data-pp-dur="120">2m</button>
              </div>
            </div>
            <p class="pp-clock" id="pp-clock" aria-live="polite">${formatTimer(timerPresetSec)}</p>
            <div class="pp-timer-actions">
              <button type="button" class="mini-btn mini-btn--ghost" id="pp-timer-toggle">Start timer</button>
              <button type="button" class="mini-btn mini-btn--ghost" id="pp-timer-reset">Reset</button>
            </div>
          </div>

          <div class="pp-actions">
            <button type="button" class="ui-btn af-primary pp-mark${done ? " is-done" : ""}" id="pp-mark-practiced">
              ${done ? "Practiced today ✓" : "Mark practiced"}
            </button>
            ${nextItem ? `<button type="button" class="ui-btn ui-btn-ghost pp-next" data-pp-next="${escapeHtml(nextItem.id)}">Next Compass prompt →</button>` : ""}
          </div>
        </article>
      </div>
    `;

    paintPromptTimer();
    const pickerSlot = document.getElementById("pp-voice-picker");
    if (pickerSlot && window.SpeakingVoice && window.SpeakingVoice.mountPicker) {
      unmountPromptVoicePicker = window.SpeakingVoice.mountPicker(pickerSlot, { lang: "en" });
    }
  }

  function openPromptPractice(item, opts) {
    if (!item) return;
    stopAllVoice();
    stopPromptTimer();
    activePrompt = item;
    promptFromDeepLink = !!(opts && opts.fromDeepLink);
    timerPresetSec = 60;
    timerRemainingSec = 60;
    renderPromptPracticeView();
  }

  function closePromptPractice(silent) {
    const wasDeep = promptFromDeepLink;
    stopAllVoice();
    stopPromptTimer();
    cleanupPickers();
    activePrompt = null;
    promptFromDeepLink = false;
    if (wasDeep && window.location.search) {
      try {
        const params = new URLSearchParams(window.location.search);
        ["source", "promptId", "prompt", "context", "title", "category"].forEach((k) => params.delete(k));
        const qs = params.toString();
        const nextUrl = window.location.pathname + (qs ? "?" + qs : "") + (window.location.hash || "");
        history.replaceState(null, "", nextUrl);
      } catch (err) { /* ignore */ }
    }
    if (!silent) showHome();
  }

  /* ---------- Speaking home catalog ---------- */

  function renderCatalog(catalog, query, errState) {
    cleanupPickers();
    updateHeaderMeta("");
    root.classList.remove("is-detail");
    const { sessions } = catalogStats(catalog);
    const sorted = [...sessions].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const latest = sorted[0];
    const older = sorted.slice(1);
    let latestHtml = "";
    if (latest) {
      const full = loadedSessions.find((x) => x.slug === latest.slug) || latest;
      const r = loadRating(latest.slug);
      const avg = ratingAvg(r);
      const derived = coachApi() && !full._detailMissing ? coachApi().deriveSession(full) : null;
      const media = latest.video_id
        ? youtubeEmbed(latest.video_id)
        : full.url ? `<p><a href="${escapeHtml(full.url)}" target="_blank" rel="noopener">Open video</a></p>` : "";
      latestHtml = `<section class="ui-card home-card dx-card">
          <h2 class="mini-head">Recordings</h2>
          ${media}
          <div class="latest-row">
            <p class="latest-title"><a href="#speak/session/${encodeURIComponent(latest.slug)}">${escapeHtml(latest.title || latest.slug)}</a></p>
            <span class="report-card-meta">${escapeHtml(shortDate(latest.date))}</span>
          </div>
          <div class="speak-launch">
            <button type="button" class="mini-btn mini-btn--primary" data-film-open="${escapeHtml(latest.slug)}">Film study</button>
            <button type="button" class="mini-btn mini-btn--ghost" data-karaoke-open="${escapeHtml(latest.slug)}">Karaoke</button>
          </div>
          <details class="fold rate-fold"><summary data-rated-badge="${escapeHtml(latest.slug)}">${avg != null ? `Rated ✓ avg ${avg.toFixed(1)}` : "Rate this"}</summary>
            ${renderRatingPanel(latest.slug, derived)}
          </details>
        </section>`;
    } else if (errState) {
      const msg = errState.noAccess
        ? "Sessions are private (Dong-Xuyong/speaking-data). Add your Hub sync token to load recordings, or open a path lesson to drill right away."
        : "Could not load recordings right now.";
      latestHtml = `<section class="ui-card home-card dx-card">
          <h2 class="mini-head">Sessions</h2>
          <p class="chart-note">${escapeHtml(msg)}</p>
          <div class="speak-launch">
            <a class="mini-btn mini-btn--primary" href="#speak/lesson/voice-foundations">Open voice lesson</a>
            <a class="mini-btn mini-btn--ghost" href="?demo=1">Preview demo</a>
          </div>
        </section>`;
    } else {
      latestHtml = `<section class="ui-card home-card dx-card">
          <h2 class="mini-head">Sessions</h2>
          <p class="chart-note">No recorded sessions yet.</p>
        </section>`;
    }

    const list = older.length
      ? `<section class="ui-card home-list dx-card"><h2 class="mini-head">Older sessions</h2><ul class="compact-list">${older
          .map((s) => {
            const a = ratingAvg(loadRating(s.slug));
            return `<li><a href="#speak/session/${encodeURIComponent(s.slug)}"><span class="report-card-meta">${escapeHtml(shortDate(s.date))}</span><span class="compact-list-title">${escapeHtml(s.title || s.slug)}</span>${a != null ? `<span class="rate-coach">✓ ${a.toFixed(1)}</span>` : ""}</a></li>`;
          })
          .join("")}</ul></section>`
      : "";

    const recordingsHtml = `${latestHtml}${list}`;
    if (window.PathUI && window.PathUI.content && window.PathUI.content()) {
      root.innerHTML = window.PathUI.renderHome({
        compassHtml: renderCompassPromptsSection(),
        recordingsHtml: recordingsHtml,
      });
      window.PathUI.ensureBound(root);
      window.PathUI.hydrateDaily(root);
      return;
    }
    root.innerHTML = `
      ${latestHtml}
      <section class="ui-card home-card dx-card" id="voice-of-day"><h2 class="mini-head">Voice of the day</h2><p class="chart-note">Loading…</p></section>
      ${renderCompassPromptsSection()}
      ${list}
    `;
    renderVoiceOfDay();
  }

  let repsCache = null;
  let voiceShowOpen = false;
  document.addEventListener("click", (e) => {
    if (!e.target.closest || !e.target.closest("#speaking-root")) return;
    const done = e.target.closest("[data-rep-done]");
    const undo = e.target.closest("[data-rep-undo]");
    if (!done && !undo) return;
    const key = "speaking-done:" + (done || undo).getAttribute(done ? "data-rep-done" : "data-rep-undo");
    try {
      if (done) { localStorage.setItem(key, "1"); voiceShowOpen = false; }
      else if (localStorage.getItem(key) === "1") localStorage.removeItem(key);
      else voiceShowOpen = true;
    } catch (err) {}
    renderVoiceOfDay();
  });

  async function renderVoiceOfDay() {
    const box = document.getElementById("voice-of-day");
    if (!box) return;
    if (unmountRepVoicePicker) {
      unmountRepVoicePicker();
      unmountRepVoicePicker = null;
    }
    try {
      if (!repsCache) {
        const reps = await fetchJson("data/reps.json");
        reps.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const rep = reps[0];
        let text = "";
        if (rep && rep.transcript) { try { text = await window.PrivateData.text(rep.transcript); } catch (e) {} }
        repsCache = { rep, text };
      }
      const { rep, text } = repsCache;
      const el = document.getElementById("voice-of-day");
      if (!el) return;
      if (!rep) { el.innerHTML = `<h2 class="mini-head">Voice of the day</h2><p class="chart-note">No rep yet</p>`; return; }
      const doneKey = "speaking-done:" + rep.date;
      let manual = false;
      try { manual = localStorage.getItem(doneKey) === "1"; } catch (e) {}
      const auto = rep.done === true || (catalogCache && (catalogCache.sessions || []).some((x) => x.date === rep.date));
      if ((manual || auto) && !voiceShowOpen) {
        el.innerHTML = `<p class="rep-done-line">Today's rep done ✓ <button type="button" class="mini-btn" data-rep-undo="${escapeHtml(rep.date)}">${manual ? "Undo" : "Show"}</button></p>`;
        return;
      }
      const q = window.CompassBridge && window.CompassBridge.normalizeRepQuestions
        ? window.CompassBridge.normalizeRepQuestions(rep)
        : {
            reflectionQuestion: typeof rep.reflectionQuestion === "string" && rep.reflectionQuestion.trim() ? rep.reflectionQuestion.trim() : null,
            compassQuestion: rep.compassQuestion && rep.compassQuestion.text ? rep.compassQuestion : null,
          };
      const canSpeak = !!(window.SpeakingVoice && window.SpeakingVoice.isSupported());
      const promptBlocks = [];
      if (q.reflectionQuestion) {
        promptBlocks.push(
          `<div class="rep-prompt rep-prompt--reflection" data-rep-reflection>
            <div class="rep-prompt-head">
              <span class="rep-prompt-label">Reflection</span>
              ${canSpeak ? `<button type="button" class="rep-speak-btn" data-rep-speak="reflection" data-speak-text="${escapeHtml(q.reflectionQuestion)}" aria-label="Listen to reflection prompt">Listen</button>` : ""}
            </div>
            <p class="rep-prompt-text">${escapeHtml(q.reflectionQuestion)}</p>
          </div>`
        );
      }
      if (q.compassQuestion) {
        const href = window.CompassBridge && window.CompassBridge.buildDeepLinkHref
          ? window.CompassBridge.buildDeepLinkHref(q.compassQuestion)
          : `?source=compass&promptId=${encodeURIComponent(q.compassQuestion.id || "")}&prompt=${encodeURIComponent(q.compassQuestion.text)}`;
        promptBlocks.push(
          `<div class="rep-prompt rep-prompt--compass" data-rep-compass="${escapeHtml(q.compassQuestion.id || "")}">
            <div class="rep-prompt-head">
              <span class="rep-prompt-label">Compass</span>
              <div class="rep-prompt-head-right">
                ${q.compassQuestion.category ? `<span class="rep-prompt-cat">${escapeHtml(q.compassQuestion.category)}</span>` : ""}
                ${canSpeak ? `<button type="button" class="rep-speak-btn" data-rep-speak="compass" data-speak-text="${escapeHtml(q.compassQuestion.text)}" aria-label="Listen to compass prompt">Listen</button>` : ""}
              </div>
            </div>
            <p class="rep-prompt-text">${escapeHtml(q.compassQuestion.text)}</p>
            <a class="rep-prompt-action" href="${escapeHtml(href)}" data-rep-practice-compass="1" data-compass-id="${escapeHtml(q.compassQuestion.id || "")}" data-compass-text="${escapeHtml(q.compassQuestion.text)}" data-compass-cat="${escapeHtml(q.compassQuestion.category || "")}">Practice prompt →</a>
          </div>`
        );
      }
      el.innerHTML = `<div class="rep-head-row">
          <h2 class="mini-head">Voice of the day</h2>
          <div id="rep-voice-picker" class="rep-voice-picker-slot" hidden></div>
        </div>
        <p class="latest-title">${escapeHtml(rep.title)}</p>
        <p class="rep-meta">Focus: ${escapeHtml(rep.focus)}</p>
        ${promptBlocks.length ? `<div class="rep-prompts">${promptBlocks.join("")}</div>` : ""}
        <audio controls preload="metadata" data-private-src="${escapeHtml(rep.audio)}"></audio>
        ${text ? `<details class="fold"><summary>Transcript</summary><p class="rep-transcript">${escapeHtml(text)}</p></details>` : ""}
        ${manual || auto ? "" : `<button type="button" class="mini-btn" data-rep-done="${escapeHtml(rep.date)}">Done ✓</button>`}`;
      window.PrivateData.hydrateAudio(el);
      const repPicker = document.getElementById("rep-voice-picker");
      if (repPicker && promptBlocks.length && window.SpeakingVoice && window.SpeakingVoice.mountPicker) {
        unmountRepVoicePicker = window.SpeakingVoice.mountPicker(repPicker, { lang: "en" });
      }
    } catch (e) {
      box.innerHTML = `<h2 class="mini-head">Voice of the day</h2><p class="chart-note">${e && e.noAccess ? "Private. Add your sync token to load daily voice reps." : "Could not load daily reps."}</p>`;
    }
  }

  function renderSession(session) {
    cleanupPickers();
    updateHeaderMeta(session.date ? formatDate(session.date) : "");
    root.classList.add("is-detail");
    const fix = (session.top_fixes || session.scores?.top_fixes || [])[0];
    const focus = (session.focus_next || session.scores?.focus_next || [])[0];
    const nextFix = fix ? fix.fix : focus ? focus.title : "";
    const nextHow = fix ? fix.instead || fix.drill : focus ? focus.why : "";
    const derived = coachApi() ? coachApi().deriveSession(session) : null;

    root.innerHTML = `
      <a class="back-link dx-on-bg" href="#speak">← All sessions</a>
      <article class="report-view clean-session">
        <header class="clean-head ui-card dx-card">
          <span class="report-card-meta">${escapeHtml(formatDate(session.date))}</span>
          <h1>${escapeHtml(session.title || session.slug)}</h1>
          <div class="speak-launch">
            <button type="button" class="mini-btn mini-btn--primary" id="open-film">Film study</button>
            <button type="button" class="mini-btn mini-btn--ghost" id="open-karaoke">Karaoke</button>
          </div>
        </header>
        ${renderRatingPanel(session.slug, derived)}
        ${session.summary ? `<section class="clean-block dx-card"><h2 class="mini-head">Summary</h2><p class="clamp-3">${escapeHtml(session.summary)}</p></section>` : ""}
        ${nextFix ? `<section class="clean-block next-fix dx-card"><h2 class="mini-head">Next fix</h2><p class="next-fix-title">${escapeHtml(nextFix)}</p>${nextHow ? `<p class="chart-note">${escapeHtml(nextHow)}</p>` : ""}</section>` : ""}
        ${session.video_id ? `<details class="fold dx-card"><summary>Video</summary>${youtubeEmbed(session.video_id)}</details>` : session.url ? `<p class="video-link dx-on-bg"><a href="${escapeHtml(session.url)}" rel="noopener" target="_blank">Open video</a></p>` : ""}
        ${renderWhatToFix(session.whatToFix)}
        ${renderTranscript(session.transcript)}
        ${renderPerfectVersion(session.perfectVersion)}
        <details class="fold dx-card"><summary>Coach analysis</summary>
          <div class="synthesis-body">${session.analysisHtml || "<p>No analysis available.</p>"}</div>
          ${renderTopFixes(session.top_fixes || session.scores?.top_fixes)}
        </details>
        <details class="fold dx-card"><summary>Score breakdown</summary>
          ${renderScores(session.scores)}
          ${renderSessionSkills(session)}
        </details>
      </article>
    `;
  }

  /* ---------- Practice folds: What to fix, Transcript, Perfect version ---------- */
  function fixItems(value) {
    if (!Array.isArray(value)) return [];
    return value.map((item) => (typeof item === "string" ? item.trim() : "")).filter(Boolean);
  }

  function renderWhatToFix(value) {
    const items = fixItems(value);
    const body = items.length
      ? `<ul class="practice-fixes">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
      : `<p class="chart-note">Not written yet</p>`;
    return `<details class="fold dx-card"><summary>What to fix</summary>${body}</details>`;
  }

  function renderPerfectVersion(value) {
    const text = typeof value === "string" ? value.trim() : "";
    const body = text
      ? `<div class="perfect-version">${escapeHtml(text)}</div>`
      : `<p class="chart-note">Not written yet</p>`;
    return `<details class="fold dx-card"><summary>Perfect version</summary>${body}</details>`;
  }

  /* ---------- Transcript ---------- */
  function fmtTime(sec) {
    const t = Math.max(0, Math.floor(Number(sec) || 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  }

  function renderTranscript(tr) {
    let segs = [];
    let text = "";
    if (typeof tr === "string") text = tr;
    else if (tr && typeof tr === "object") {
      segs = Array.isArray(tr.segments) ? tr.segments : [];
      text = tr.text || segs.map((x) => x.text).join(" ");
    }
    if (!text.trim() && !segs.length) {
      return `<details class="fold dx-card"><summary>Transcript</summary><p class="chart-note">No transcript yet</p></details>`;
    }
    const body = segs.length
      ? `<ol class="transcript-segs">${segs
          .map((x) => `<li><span class="ts">${fmtTime(x.start)}</span> ${escapeHtml(x.text)}</li>`)
          .join("")}</ol>`
      : `<p class="rep-transcript">${escapeHtml(text)}</p>`;
    const meta = tr && tr.source ? `<p class="chart-note">${escapeHtml(tr.source)}</p>` : "";
    return `<details class="fold dx-card"><summary>Transcript</summary>${body}${meta}</details>`;
  }

  /* ---------- Self-rating (localStorage only, this device) ---------- */
  const RATING_PREFIX = "speaking-self-rating:";
  const RATING_SKILLS = [
    { id: "structure", label: "Structure", coach: "structure" },
    { id: "clarity", label: "Clarity", coach: "clarity" },
    { id: "pace", label: "Pace", coach: "pace" },
    { id: "fillers", label: "Filler words", coach: "fillers" },
    { id: "confidence", label: "Confidence & eye contact", coach: null },
    { id: "energy", label: "Energy", coach: null },
  ];

  function loadRating(slug) {
    try {
      if (window.PathUI && window.PathUI.loadState) {
        const synced = window.PathUI.loadState().ratings && window.PathUI.loadState().ratings[slug];
        if (synced) return { scores: synced.scores || {}, note: synced.note || "", updatedAt: synced.updatedAt };
      }
      const v = JSON.parse(localStorage.getItem(RATING_PREFIX + slug) || "null");
      return v && typeof v === "object" ? v : { scores: {}, note: "" };
    } catch (e) {
      return { scores: {}, note: "" };
    }
  }

  function saveRating(slug, r) {
    r.updated = new Date().toISOString();
    r.updatedAt = r.updated;
    localStorage.setItem(RATING_PREFIX + slug, JSON.stringify(r));
    if (window.PathUI && window.StateSync) {
      const state = window.PathUI.loadState();
      state.ratings = window.StateSync.putItem(state.ratings, slug, {
        scores: r.scores || {},
        note: r.note || "",
      }, r.updatedAt);
      window.PathUI.saveState(state);
    }
  }

  function ratingAvg(r) {
    const vals = Object.values((r && r.scores) || {}).filter((n) => n >= 1 && n <= 5);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }

  function renderRatingPanel(slug, derived) {
    const r = loadRating(slug);
    const avg = ratingAvg(r);
    const coachSkills = (derived && derived.scored && derived.skills) || {};
    const rows = RATING_SKILLS.map((sk) => {
      const mine = r.scores[sk.id] || 0;
      const coach = sk.coach ? coachSkills[sk.coach] : null;
      const btns = [1, 2, 3, 4, 5]
        .map(
          (n) =>
            `<button type="button" class="star${n <= mine ? " on" : ""}" data-rate="${sk.id}" data-val="${n}" data-slug="${escapeHtml(slug)}" aria-label="${escapeHtml(sk.label)} ${n} of 5" aria-pressed="${n === mine}">★</button>`
        )
        .join("");
      return `<div class="rate-row">
          <span class="rate-label">${escapeHtml(sk.label)}</span>
          <span class="stars" role="group" aria-label="${escapeHtml(sk.label)}">${btns}</span>
          <span class="rate-coach">${coach != null ? `coach ${formatScore(coach)}` : ""}</span>
        </div>`;
    }).join("");
    return `<section class="clean-block rating-panel dx-card" data-rating-slug="${escapeHtml(slug)}">
        <div class="rate-head">
          <h2 class="mini-head">My rating</h2>
          <span class="rate-avg">${avg != null ? `avg ${avg.toFixed(1)}` : "not rated"}</span>
        </div>
        <div class="rate-grid">${rows}</div>
        <textarea class="rate-note" data-rate-note="${escapeHtml(slug)}" rows="2" placeholder="Optional note">${escapeHtml(r.note || "")}</textarea>
        <div class="rate-actions">
          <button type="button" class="rate-save" data-rate-save="${escapeHtml(slug)}">Save</button>
          <div class="rate-secondary">
            <button type="button" class="rate-ghost" data-rate-export>Export JSON</button>
            <label class="rate-ghost">Import JSON<input type="file" accept="application/json,.json" data-rate-import /></label>
          </div>
        </div>
      </section>`;
  }

  function updateRatedBadge(slug, r) {
    const badge = document.querySelector(`[data-rated-badge="${CSS.escape(slug)}"]`);
    if (!badge) return;
    const avg = ratingAvg(r);
    badge.textContent = avg != null ? `Rated ✓ avg ${avg.toFixed(1)}` : "Rate this";
  }

  function ratingFromPanel(panel, slug) {
    const r = loadRating(slug);
    const note = panel && panel.querySelector("[data-rate-note]");
    if (note) r.note = note.value;
    const scores = {};
    panel.querySelectorAll("[data-rate].on").forEach((btn) => {
      const id = btn.getAttribute("data-rate");
      const val = Number(btn.getAttribute("data-val"));
      if (!id || val < 1 || val > 5) return;
      if (scores[id] == null || val > scores[id]) scores[id] = val;
    });
    r.scores = scores;
    return r;
  }

  let rateSaveCollapse = 0;

  function confirmRatingSave(btn) {
    const slug = btn.getAttribute("data-rate-save");
    const panel = btn.closest(".rating-panel");
    if (!slug || !panel) return;
    const r = ratingFromPanel(panel, slug);
    saveRating(slug, r);
    const avg = ratingAvg(r);
    updateRatedBadge(slug, r);
    const avgEl = panel.querySelector(".rate-avg");
    if (avgEl) avgEl.textContent = avg != null ? `Rated ✓ avg ${avg.toFixed(1)}` : "not rated";
    btn.textContent = "Saved";
    btn.classList.add("is-saved");
    window.clearTimeout(rateSaveCollapse);
    const fold = panel.closest("details.rate-fold");
    if (fold && fold.open && avg != null) {
      rateSaveCollapse = window.setTimeout(() => {
        if (!btn.isConnected || !btn.classList.contains("is-saved")) return;
        fold.open = false;
      }, 700);
    }
  }

  function exportRatings() {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(RATING_PREFIX)) {
        try { out[k.slice(RATING_PREFIX.length)] = JSON.parse(localStorage.getItem(k)); } catch (e) {}
      }
    }
    const blob = new Blob([JSON.stringify({ v: 1, exported: new Date().toISOString(), ratings: out }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `speaking-self-ratings-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function importRatings(file) {
    file.text().then((txt) => {
      const data = JSON.parse(txt);
      const ratings = (data && data.ratings) || data || {};
      let n = 0;
      Object.keys(ratings).forEach((slug) => {
        const r = ratings[slug];
        if (r && typeof r === "object" && r.scores) {
          localStorage.setItem(RATING_PREFIX + slug, JSON.stringify(r));
          n++;
        }
      });
      alert(`Imported ${n} rating${n === 1 ? "" : "s"}.`);
      route();
    }).catch(() => alert("Could not read that JSON file."));
  }

  function refreshRatingPanel(slug) {
    const panel = document.querySelector(`.rating-panel[data-rating-slug="${CSS.escape(slug)}"]`);
    if (!panel) return;
    const session = detailCache.get(slug);
    const derived = session && coachApi() ? coachApi().deriveSession(session) : null;
    const tmp = document.createElement("div");
    tmp.innerHTML = renderRatingPanel(slug, derived);
    panel.replaceWith(tmp.firstElementChild);
  }

  /* ---------- Delegated interactions inside #speaking-root ---------- */

  document.addEventListener("click", (e) => {
    if (!e.target.closest || !e.target.closest("#speaking-root")) return;

    // Speaking Prompt Practice interactions
    if (e.target.closest("#pp-back")) {
      e.preventDefault();
      closePromptPractice(false);
      return;
    }

    const durBtn = e.target.closest("[data-pp-dur]");
    if (durBtn) {
      stopPromptTimer();
      timerPresetSec = Number(durBtn.getAttribute("data-pp-dur")) || 60;
      timerRemainingSec = timerPresetSec;
      paintPromptTimer();
      return;
    }

    if (e.target.closest("#pp-timer-toggle")) {
      if (timerRunning) stopPromptTimer();
      else startPromptTimer();
      paintPromptTimer();
      return;
    }

    if (e.target.closest("#pp-timer-reset")) {
      stopPromptTimer();
      timerRemainingSec = timerPresetSec;
      paintPromptTimer();
      return;
    }

    if (e.target.closest("#pp-listen")) {
      if (!activePrompt || !window.SpeakingVoice) return;
      if (promptSpeaking) {
        stopAllVoice();
        paintPromptListenBtn();
      } else {
        stopAllVoice();
        promptSpeaking = true;
        paintPromptListenBtn();
        window.SpeakingVoice.speak(activePrompt.prompt || activePrompt.question || "", {
          lang: "en",
          onEnd: function () {
            promptSpeaking = false;
            paintPromptListenBtn();
          },
        });
      }
      return;
    }

    if (e.target.closest("#pp-mark-practiced")) {
      if (!activePrompt) return;
      if (window.SpeakingProgress && window.SpeakingProgress.logPractice) {
        window.SpeakingProgress.logPractice(
          activePrompt.id,
          activePrompt.deckSlug || (activePrompt.sourceType === "interview" ? "interview-speaking" : "compass-speaking")
        );
      }
      const btn = document.getElementById("pp-mark-practiced");
      if (btn) {
        btn.classList.add("is-done");
        btn.textContent = "Practiced today ✓";
      }
      const pill = document.getElementById("pp-done-pill");
      if (pill) pill.hidden = false;
      return;
    }

    const nextBtn = e.target.closest("[data-pp-next]");
    if (nextBtn) {
      const nextId = nextBtn.getAttribute("data-pp-next");
      const found = compassPrompts.find((p) => p.id === nextId);
      if (found) openPromptPractice(found, { fromDeepLink: false });
      return;
    }

    // Compass Prompts section tap -> open Speaking Prompt Practice
    const cpBtn = e.target.closest("[data-compass-practice]");
    if (cpBtn) {
      const id = cpBtn.getAttribute("data-compass-practice");
      const found = compassPrompts.find((p) => p.id === id);
      if (found) openPromptPractice(found, { fromDeepLink: false });
      return;
    }

    // Voice of the day -> Compass practice link opens Prompt Practice directly
    const repCompassLink = e.target.closest("[data-rep-practice-compass]");
    if (repCompassLink) {
      e.preventDefault();
      const cid = repCompassLink.getAttribute("data-compass-id") || "";
      const ctext = repCompassLink.getAttribute("data-compass-text") || "";
      const ccat = repCompassLink.getAttribute("data-compass-cat") || "";
      const resolved = window.CompassBridge
        ? window.CompassBridge.resolveDeepLinkPrompt(
            { source: "compass", isCompass: true, promptId: cid, prompt: ctext, category: ccat },
            compassPrompts
          )
        : null;
      if (resolved) openPromptPractice(resolved, { fromDeepLink: false });
      return;
    }

    // Voice of the day -> natural male Listen button
    const repSpeak = e.target.closest("[data-rep-speak]");
    if (repSpeak && window.SpeakingVoice) {
      const key = repSpeak.getAttribute("data-rep-speak");
      const txt = repSpeak.getAttribute("data-speak-text") || "";
      const resetLabels = () => {
        document.querySelectorAll("[data-rep-speak]").forEach((b) => {
          b.textContent = "Listen";
          b.setAttribute("aria-pressed", "false");
        });
      };
      if (repSpeakingKey === key) {
        stopAllVoice();
        resetLabels();
      } else {
        stopAllVoice();
        resetLabels();
        repSpeakingKey = key;
        repSpeak.textContent = "Stop";
        repSpeak.setAttribute("aria-pressed", "true");
        window.SpeakingVoice.speak(txt, {
          lang: "en",
          onEnd: function () {
            repSpeakingKey = "";
            resetLabels();
          },
        });
      }
      return;
    }

    // Ratings
    const saveBtn = e.target.closest("[data-rate-save]");
    if (saveBtn) {
      e.preventDefault();
      confirmRatingSave(saveBtn);
      return;
    }
    if (e.target.closest("[data-rate-export]")) {
      e.preventDefault();
      exportRatings();
      return;
    }
    const star = e.target.closest("[data-rate]");
    if (star) {
      window.clearTimeout(rateSaveCollapse);
      const slug = star.getAttribute("data-slug");
      const r = loadRating(slug);
      const id = star.getAttribute("data-rate");
      const val = Number(star.getAttribute("data-val"));
      r.scores = r.scores || {};
      if (r.scores[id] === val) delete r.scores[id];
      else r.scores[id] = val;
      saveRating(slug, r);
      refreshRatingPanel(slug);
      updateRatedBadge(slug, r);
    }
  });

  document.addEventListener("input", (e) => {
    if (!e.target.closest || !e.target.closest("#speaking-root")) return;
    const t = e.target.closest("[data-rate-note]");
    if (!t) return;
    const slug = t.getAttribute("data-rate-note");
    const r = loadRating(slug);
    r.note = t.value;
    saveRating(slug, r);
    const panel = t.closest(".rating-panel");
    const saveBtn = panel && panel.querySelector("[data-rate-save]");
    if (saveBtn && saveBtn.classList.contains("is-saved")) {
      window.clearTimeout(rateSaveCollapse);
      saveBtn.textContent = "Save";
      saveBtn.classList.remove("is-saved");
    }
  });

  document.addEventListener("change", (e) => {
    if (!e.target.closest || !e.target.closest("#speaking-root")) return;
    const f = e.target.closest("[data-rate-import]");
    if (f && f.files && f.files[0]) {
      const file = f.files[0];
      f.value = "";
      importRatings(file);
    }
  });

  async function loadAllSessions(catalog) {
    const metas = Array.isArray(catalog.sessions) ? catalog.sessions : [];
    return Promise.all(
      metas.map(async (meta) => {
        const slug = meta && meta.slug;
        if (!slug) return meta;
        const cached = detailCache.get(slug);
        if (cached && !cached._detailMissing) return Object.assign({}, meta, cached);
        try {
          const full = await fetchJson(`data/sessions/${encodeURIComponent(slug)}.json`);
          const merged = Object.assign({}, meta, full);
          detailCache.set(slug, merged);
          return merged;
        } catch (err) {
          console.error(err);
          const fallback = Object.assign({}, meta, { _detailMissing: true });
          detailCache.set(slug, fallback);
          return fallback;
        }
      })
    );
  }

  async function bootPath() {
    if (!window.PathUI) return;
    try {
      await window.PathUI.loadContent();
      await window.PathUI.pullState();
    } catch (err) {
      console.error(err);
    }
  }

  async function showHome() {
    if (window.PathUI && window.PathUI.abortTake) window.PathUI.abortTake();
    if (activePrompt) {
      renderPromptPracticeView();
      return;
    }
    if (!catalogCache && !catalogError) {
      setLoading("Loading speaking…");
    }
    root.classList.remove("is-detail");
    await bootPath();
    try {
      const catalog = await loadCatalog();
      catalogError = null;
      loadedSessions = await loadAllSessions(catalog);
      if (activePrompt) return;
      renderCatalog(catalog, homeQuery, null);
    } catch (err) {
      catalogError = err || { noAccess: false };
      if (activePrompt) return;
      renderCatalog(null, homeQuery, catalogError);
    }
  }

  async function showPathView(route) {
    stopAllVoice();
    stopPromptTimer();
    if (window.PathUI && window.PathUI.abortTake) window.PathUI.abortTake();
    activePrompt = null;
    root.classList.remove("is-detail");
    await bootPath();
    if (!window.PathUI || !window.PathUI.content()) {
      setError("Could not load the speaking path.");
      return;
    }
    window.PathUI.ensureBound(root);
    if (route.name === "lesson") {
      document.title = `Lesson · ${APP_NAME}`;
      root.innerHTML = window.PathUI.renderLesson(route.slug);
      return;
    }
    if (route.name === "habits") {
      document.title = `Habits · ${APP_NAME}`;
      root.innerHTML = window.PathUI.renderHabits();
      return;
    }
    if (route.name === "stories") {
      document.title = `Stories · ${APP_NAME}`;
      root.innerHTML = window.PathUI.renderStories();
      return;
    }
    if (route.name === "baseline") {
      document.title = `Baseline · ${APP_NAME}`;
      root.innerHTML = window.PathUI.renderBaseline();
      window.PathUI.hydrateBaselineAudio(root);
      return;
    }
    if (route.name === "feedback") {
      document.title = `Feedback · ${APP_NAME}`;
      await window.PathUI.showFeedback(root, route.slug);
      return;
    }
    if (route.name === "take") {
      const params = new URLSearchParams(route.query || "");
      const kind = params.get("kind") || "daily";
      const lessonId = params.get("lesson") || "";
      const storyId = params.get("story") || "";
      const content = window.PathUI.content();
      const state = window.PathUI.loadState();
      let framework = params.get("framework") || "";
      let prompt = "";
      let focus = "";
      let title = params.get("title") || "";
      let mode = params.get("mode") || "";
      let reflectionQuestion = null;
      let countdown = false;
      if (kind === "daily") {
        try {
          const reps = await fetchJson("data/reps.json");
          const daily = window.PathUI.dailyFromReps(reps);
          framework = daily.framework;
          prompt = daily.prompt;
          focus = daily.focus;
          reflectionQuestion = daily.reflectionQuestion;
          countdown = true;
        } catch (err) {
          framework = window.PathCore.resolveDailyFramework({}, content.path, state.path);
          countdown = true;
        }
      } else if (kind === "baseline") {
        framework = "Baseline";
        prompt = window.PathUI.baselinePrompt();
      } else if (kind === "body") {
        framework = "Body";
        prompt = "Give a 30-second update to the lens as one person. Open the hands on the first point.";
      } else if (kind === "talk") {
        framework = framework || title || "Prepared talk";
        prompt = title ? "Improvise a short take of " + title + "." : "Improvise a short take from the notes.";
      } else if (kind === "story" && storyId) {
        const story = (state.stories || {})[storyId] || {};
        framework = "Relive";
        prompt = story.seed || "Tell one story. One moment, one feeling, one lesson.";
        title = story.label || "Story";
      } else if (lessonId) {
        const lesson = window.PathCore.findLesson(content.path, lessonId);
        framework = window.PathCore.frameworkLabel(lesson, mode) || framework;
        prompt = lesson ? (lesson.question || lesson.practice) : "";
        countdown = !!(lesson && lesson.stageId === "structure");
      }
      document.title = `Take · ${APP_NAME}`;
      const takeOpts = {
        kind: kind,
        framework: framework,
        prompt: prompt,
        focus: focus,
        title: title,
        lessonId: lessonId,
        mode: mode,
        storyId: storyId,
        reflectionQuestion: reflectionQuestion,
        countdown: countdown,
      };
      root.innerHTML = window.PathUI.renderTake(takeOpts);
      window.PathUI.bindTake(root, takeOpts);
    }
  }

  async function showSession(slug) {
    stopAllVoice();
    stopPromptTimer();
    if (window.PathUI && window.PathUI.abortTake) window.PathUI.abortTake();
    activePrompt = null;
    setLoading("Loading session…");
    try {
      const session = await fetchJson(`data/sessions/${encodeURIComponent(slug)}.json`);
      detailCache.set(slug, session);
      document.title = `${session.title || slug} · ${APP_NAME}`;
      renderSession(session);
    } catch (err) {
      if (!(err && err.noAccess)) console.error(err);
      setError(err && err.noAccess ? "Speaking data is private. Add your sync token to view sessions." : `Session “${slug}” not found.`);
      updateHeaderMeta("");
      root.classList.remove("is-detail");
    }
  }

  function closeTips() {
    document.querySelectorAll(".tip-pop").forEach((pop) => {
      pop.hidden = true;
    });
    document.querySelectorAll(".info-tip").forEach((btn) => {
      btn.setAttribute("aria-expanded", "false");
    });
  }

  function toggleTip(btn) {
    const pop = document.getElementById(btn.getAttribute("aria-controls"));
    if (!pop) return;
    const willOpen = pop.hidden;
    closeTips();
    if (willOpen) {
      pop.hidden = false;
      btn.setAttribute("aria-expanded", "true");
    }
  }

  function rerenderHome() {
    if (!catalogCache) return;
    const input = document.getElementById("catalog-search");
    if (input) homeQuery = input.value;
    renderCatalog(catalogCache, homeQuery, null);
  }

  document.addEventListener("click", (event) => {
    if (!event.target.closest || !event.target.closest("#speaking-root")) return;
    const tip = event.target.closest(".info-tip");
    if (tip) {
      event.preventDefault();
      toggleTip(tip);
      return;
    }
    if (event.target.closest(".tip-pop")) return;

    const checkin = event.target.closest("[data-checkin]");
    const challenge = event.target.closest("[data-challenge]");
    const chart = event.target.closest("[data-chart]");
    if (!checkin && !challenge && !chart) {
      closeTips();
      return;
    }
    closeTips();
    const Coach = coachApi();
    if (!Coach || !catalogCache) return;

    if (chart) {
      chartSeriesId = chart.getAttribute("data-chart") || "all";
      rerenderHome();
      return;
    }

    if (checkin) {
      const today = Coach.todayIso();
      const state = Coach.loadState();
      const fromSessions = Coach.collectPracticeDays(loadedSessions, {
        v: 1,
        checkins: [],
        challenges: {},
      });
      const sessionToday = !!fromSessions.days[today];
      const hasCheckin = state.checkins.indexOf(today) !== -1;
      const next =
        hasCheckin && !sessionToday
          ? Coach.withCheckin(state, today, false)
          : Coach.withCheckin(state, today, true);
      Coach.saveState(next);
      rerenderHome();
      return;
    }

    if (challenge) {
      const id = challenge.getAttribute("data-challenge");
      const weekId = challenge.getAttribute("data-week");
      const state = Coach.loadState();
      const done = !Coach.challengeDone(state, weekId, id);
      Coach.saveState(Coach.withChallenge(state, weekId, id, done));
      rerenderHome();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeTips();
  });

  async function route() {
    const r = parseRoute();
    if (!root || r.name === "inactive") return;
    document.title = r.name === "session" ? `${r.slug} · ${APP_NAME}` : APP_NAME;

    if (r.name === "session") {
      await showSession(r.slug);
    } else if (r.name === "home") {
      await showHome();
    } else {
      await showPathView(r);
    }
  }

  window.SpeakingApp = {
    route: route,
    reloadPrivate: async function () {
      catalogCache = null;
      catalogError = null;
      detailCache = new Map();
      loadedSessions = [];
      if (parseRoute().name === "inactive") {
        try {
          await bootPath();
          await loadCatalog();
        } catch (err) {
          catalogError = err || { noAccess: false };
        }
        return;
      }
      return route();
    },
    setCompassPrompts: function (prompts, loaded) {
      compassPrompts = Array.isArray(prompts) ? prompts.slice() : [];
      compassLoaded = !!loaded;
      refreshCompassSection();
    },
    openPromptPractice: openPromptPractice,
    closePromptPractice: closePromptPractice,
    currentSession: function () {
      const r = parseRoute();
      if (r.name !== "session") return null;
      return detailCache.get(r.slug) || null;
    },
    sessionBySlug: function (slug) {
      if (!slug) return null;
      return detailCache.get(slug) || loadedSessions.find((x) => x && x.slug === slug) || null;
    },
  };
})();
