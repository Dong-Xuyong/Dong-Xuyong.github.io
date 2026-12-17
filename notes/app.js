/**
 * Phone notes. One full-screen Markdown note per panel.
 * Reads notes.json from Dong-Xuyong/progress-sync through GhSync.
 * Checklist ticks stay on this phone, keyed by note id and updatedAt.
 */
(function (root) {
  "use strict";

  var Markdown = root.NotesMarkdown;
  if (!Markdown && typeof require === "function") Markdown = require("./markdown.js");

  var CHECK_PREFIX = "notes-checks:";
  var state = { notes: [], active: 0, demo: false };
  var lockUntil = 0;
  var ignoreHash = false;
  var bound = false;

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function storageOf(storage) {
    if (storage) return storage;
    try {
      if (root.localStorage) return root.localStorage;
    } catch (e) {}
    return null;
  }

  function checkKey(note) {
    var id = note && note.id ? String(note.id) : "";
    var at = note && note.updatedAt ? String(note.updatedAt) : "";
    return CHECK_PREFIX + id + ":" + at;
  }

  function loadChecks(note, storage) {
    var store = storageOf(storage);
    var raw;
    var parsed;
    var out = {};
    if (!store) return out;
    try {
      raw = store.getItem(checkKey(note));
    } catch (e) {
      return out;
    }
    if (!raw) return out;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return out;
    }
    if (!isRecord(parsed)) return out;
    Object.keys(parsed).forEach(function (key) {
      if (!/^\d+$/.test(key)) return;
      out[key] = !!parsed[key];
    });
    return out;
  }

  function saveChecks(note, map, storage) {
    var store = storageOf(storage);
    var clean = {};
    if (!store) return;
    Object.keys(map || {}).forEach(function (key) {
      if (!/^\d+$/.test(String(key))) return;
      clean[String(key)] = !!map[key];
    });
    store.setItem(checkKey(note), JSON.stringify(clean));
  }

  function toggleTask(map, index) {
    var next = {};
    var key = String(index);
    Object.keys(map || {}).forEach(function (item) {
      next[String(item)] = !!map[item];
    });
    next[key] = !next[key];
    return next;
  }

  function lisbonParts(date) {
    var fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Lisbon",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    var out = {};
    fmt.formatToParts(date).forEach(function (part) {
      if (part.type !== "literal") out[part.type] = part.value;
    });
    return out;
  }

  function lisbonDay(date) {
    var fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return fmt.format(date);
  }

  function pad2(value) {
    var text = String(value == null ? "" : value);
    if (text === "24") return "00";
    return text.length === 1 ? "0" + text : text;
  }

  function relativeTime(thenMs, nowMs) {
    var delta = nowMs - thenMs;
    var future = delta < 0;
    var sec = Math.floor(Math.abs(delta) / 1000);
    var min;
    var hour;
    var phrase;
    if (sec < 45) return "just now";
    min = Math.floor(sec / 60);
    if (min < 1) min = 1;
    if (min < 60) phrase = min + "m";
    else {
      hour = Math.floor(min / 60);
      phrase = hour < 24 ? hour + "h" : Math.floor(hour / 24) + "d";
    }
    return future ? "in " + phrase : phrase + " ago";
  }

  function formatUpdated(iso, now) {
    var then = Date.parse(iso);
    var clock;
    var parts;
    var when = now instanceof Date ? now : new Date(now || Date.now());
    if (isNaN(then)) return "Updated —";
    parts = lisbonParts(new Date(then));
    clock = parts.day + " " + parts.month + ", " + pad2(parts.hour) + ":" + pad2(parts.minute) + " PT";
    return "Updated " + clock + " · " + relativeTime(then, when.getTime());
  }

  function freshness(iso, now) {
    var then = Date.parse(iso);
    var when = now instanceof Date ? now : new Date(now || Date.now());
    var hours;
    if (isNaN(then)) return { id: "unknown", label: "" };
    hours = Math.abs(when.getTime() - then) / 3600000;
    if (hours <= 6) return { id: "fresh", label: "Fresh" };
    if (lisbonDay(new Date(then)) === lisbonDay(when)) return { id: "today", label: "Today" };
    if (hours <= 72) return { id: "recent", label: "Recent" };
    return { id: "older", label: "Earlier" };
  }

  function noteIdFromLocation(search, hash) {
    var fragment = String(hash || "");
    var params;
    var note;
    if (fragment.charAt(0) === "#") fragment = fragment.slice(1);
    try {
      fragment = decodeURIComponent(fragment.replace(/\+/g, "%20"));
    } catch (e) {}
    fragment = fragment.trim();
    if (fragment) return fragment;
    try {
      params = new URLSearchParams(String(search || ""));
    } catch (e) {
      return "";
    }
    note = params.get("note");
    return note ? String(note).trim() : "";
  }

  function isDemo(search) {
    try {
      return new URLSearchParams(String(search || "")).get("demo") === "1";
    } catch (e) {
      return false;
    }
  }

  function normalizeNotes(file) {
    var list = isRecord(file) && Array.isArray(file.notes) ? file.notes : [];
    var fallback = isRecord(file) && typeof file.updatedAt === "string" ? file.updatedAt : "";
    var out = [];
    list.forEach(function (note) {
      var id;
      if (!isRecord(note) || typeof note.id !== "string" || !note.id.trim()) return;
      if (typeof note.markdown !== "string") return;
      id = note.id.trim();
      out.push({
        id: id,
        title: typeof note.title === "string" && note.title.trim() ? note.title.trim() : id,
        emoji: typeof note.emoji === "string" ? note.emoji.trim() : "",
        category: typeof note.category === "string" ? note.category.trim() : "",
        updatedAt: typeof note.updatedAt === "string" && note.updatedAt ? note.updatedAt : fallback,
        markdown: note.markdown,
      });
    });
    return out;
  }

  function indexOfNote(notes, id) {
    var i;
    if (!id) return -1;
    for (i = 0; i < notes.length; i++) {
      if (notes[i] && notes[i].id === id) return i;
    }
    return -1;
  }

  function chipLabel(note) {
    var title = String(note.title || note.id || "");
    var cut = title.split("·")[0].trim();
    return cut || note.id;
  }

  function atEdges(node) {
    var top = !node || node.scrollTop <= 1;
    var bottom = !node || node.scrollTop + node.clientHeight >= node.scrollHeight - 2;
    return { top: !!top, bottom: !!bottom };
  }

  function motionOk() {
    try {
      return !root.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {
      return true;
    }
  }

  function demoFile() {
    var ai = [
      "## Para ler com calma",
      "",
      "- [Own the harness](https://example.com/harness) — o loop é teu, a demo não.",
      "- Uma eval pequena antes de mudar o prompt. Sem isso, o gosto fica ao acaso.",
      "",
      "### Um recorte",
      "",
      "```txt",
      "goal: one outcome",
      "check: did the file change",
      "stop: when the test is green",
      "```",
      "",
      "## O que ficou",
      "",
      "Agents that write the plan and then forget the plan are just a faster way to get lost. Keep the checklist in the note, not in the chat.",
      "",
      "A model can sound sure and still skip the file you care about. Ask what changed, then open the diff.",
      "",
      "Lisbon morning is the reading slot. Afternoon is for one decision, not five tabs.",
      "",
      "If a post needs a thread to explain the point, the point is still soft. Save the link and write one line in your own words.",
      "",
      "*Italic aside:* read once, then decide what changes tomorrow. **Bold** is the decision, not the summary.",
      "",
      "The useful test is small: did this change what I will do on the thesis, the speaking rep, or the next note?",
      "",
      "Keep a short quote when the line is good. Drop the rest. A note is not an archive of everything that scrolled past.",
      "",
      "When the piece is about agents, look for the harness: who checks the work, where the memory lives, and what happens when the run is wrong.",
      "",
      "A bare link for the day: https://example.com/ai-news",
      "",
      "Tomorrow, reread only the lines you marked. If none of them still feel true, the note did its job by being easy to throw away.",
    ].join("\n");
    return {
      schemaVersion: 1,
      updatedAt: "2026-12-17T14:48:00+00:00",
      notes: [
        {
          id: "hoje",
          title: "✅ Hoje · 17 Dez",
          emoji: "✅",
          category: "daily",
          updatedAt: "2026-12-17T03:32:00+00:00",
          markdown: [
            "## Agora",
            "",
            "Três coisas. O resto espera.",
            "",
            "- [ ] Fechar um parágrafo da tese — a **introdução**, não a revisão",
            "- [ ] 20 minutos de speaking, em voz alta",
            "- [x] Pequeno-almoço com proteína",
            "",
            "## Se sobrar tempo",
            "",
            "- Sol na varanda, 15 minutos",
            "- Rever a nota de *hábitos* antes de deitar",
            "",
            "> Um bloco curto conta. Um dia perfeito não.",
            "",
            "---",
            "",
            "O journal de hoje: https://dong-xuyong.github.io/journal/",
          ].join("\n"),
        },
        {
          id: "fim-do-dia",
          title: "🌙 Fim do dia",
          emoji: "🌙",
          category: "evening",
          updatedAt: "2026-12-16T22:40:00+00:00",
          markdown: [
            "## Antes de dormir",
            "",
            "1. O que correu bem hoje",
            "2. O que faria *diferente*",
            "3. A primeira linha de amanhã",
            "",
            "~~Ficar a scrollar.~~ O telemóvel fica fora do quarto.",
            "",
            "> Três linhas chegam. Não é um ensaio.",
          ].join("\n"),
        },
        {
          id: "review-falar",
          title: "🎤 Review falar",
          emoji: "🎤",
          category: "speaking",
          updatedAt: "2026-12-17T09:05:00+00:00",
          markdown: [
            "## Abrir",
            "",
            "- A conclusão primeiro",
            "  - Uma frase, depois o porquê",
            "  - Sem começar por \"I think\"",
            "- Pedir a próxima acção no fim",
            "",
            "## Cortar",
            "",
            "- ~~basically~~",
            "- ~~kind of~~",
            "- Trocar `like` por uma pausa",
            "",
            "O registo fica em [Speaking](https://dong-xuyong.github.io/audio-flashcards/).",
          ].join("\n"),
        },
        {
          id: "habitos",
          title: "🔁 Hábitos",
          emoji: "🔁",
          category: "habits",
          updatedAt: "2026-12-15T07:30:00+00:00",
          markdown: [
            "## Esta semana",
            "",
            "| Hábito | Alvo |",
            "| --- | --- |",
            "| Tese | 1 bloco |",
            "| Treino | sessão ou descanso |",
            "| Proteína | 150 g |",
            "| Falar | 1 rep |",
            "",
            "- [ ] Bloco de tese",
            "- [ ] Treino ou descanso assumido",
            "- [ ] Proteína anotada",
            "- [ ] Speaking em voz alta",
            "- [ ] Sol",
            "- [ ] Balança",
          ].join("\n"),
        },
        {
          id: "ai-news",
          title: "🤖 AI news",
          emoji: "🤖",
          category: "reading",
          updatedAt: "2026-12-17T14:48:00+00:00",
          markdown: ai,
        },
        {
          id: "tracking",
          title: "📈 Tracking",
          emoji: "📈",
          category: "tracking",
          updatedAt: "2026-12-17T11:15:00+00:00",
          markdown: [
            "## Corpo",
            "",
            "- Sono: *ok*, acordei sem alarme",
            "- Energia: **alta de manhã**, cai depois do almoço",
            "- Foco: tese primeiro, apps só à tarde",
            "",
            "---",
            "",
            "`notes.json` no progress-sync é a fonte. Este ecrã só lê.",
            "",
            "| Dia | Nota |",
            "| --- | --- |",
            "| Seg | leve |",
            "| Ter | treino |",
            "",
            "Comparar no código: `1 < 2`.",
          ].join("\n"),
        },
      ],
    };
  }

  function $(id) {
    return document.getElementById(id);
  }

  function feedEl() {
    return $("feed");
  }

  function currentIndex() {
    var feed = feedEl();
    var height = feed && feed.clientHeight ? feed.clientHeight : 1;
    var index = Math.round((feed ? feed.scrollTop : 0) / height);
    if (index < 0) return 0;
    if (index > state.notes.length - 1) return Math.max(0, state.notes.length - 1);
    return index;
  }

  function safeDomId(id, used) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id) || used[id]) return "";
    used[id] = true;
    return id;
  }

  function renderMarkdown(note) {
    if (!Markdown || typeof Markdown.render !== "function") return "";
    return Markdown.render(note.markdown, { checks: loadChecks(note) });
  }

  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function statusPanel(kind, title, body) {
    var panel = el("article", "panel status-panel");
    var box = el("div", "status");
    var kicker = el("p", "kicker");
    var heading = el("h1", "title");
    var copy = el("p", "status-copy");
    var actions = el("div", "status-actions");
    var demo = el("a", "status-link");
    var home = el("a", "status-link status-link-quiet");
    kicker.textContent = "Notes";
    heading.textContent = title;
    copy.textContent = body;
    demo.href = "?demo=1";
    demo.textContent = "Preview sample notes";
    home.href = "/";
    home.textContent = "Back to apps";
    actions.appendChild(demo);
    actions.appendChild(home);
    box.appendChild(kicker);
    box.appendChild(heading);
    box.appendChild(copy);
    box.appendChild(actions);
    panel.appendChild(box);
    panel.setAttribute("data-kind", kind);
    return panel;
  }

  function fillChrome(notes) {
    var jump = $("jump");
    var dots = $("dots");
    if (jump) jump.textContent = "";
    if (dots) dots.textContent = "";
    notes.forEach(function (note, index) {
      var chip;
      var dot;
      if (jump) {
        chip = el("button", "chip");
        chip.type = "button";
        chip.setAttribute("data-jump", note.id);
        chip.textContent = chipLabel(note);
        jump.appendChild(chip);
      }
      if (dots) {
        dot = el("button", "dot");
        dot.type = "button";
        dot.setAttribute("data-jump", note.id);
        dot.setAttribute("aria-label", chipLabel(note));
        dots.appendChild(dot);
      }
      if (index < 0) return;
    });
  }

  function buildPanel(note, index, total, used, now) {
    var panel = el("article", "panel");
    var head = el("header", "panel-head swipe-zone");
    var kicker = el("p", "kicker");
    var title = el("h1", "title");
    var updated = el("p", "updated");
    var stamp = el("span", "updated-text");
    var fresh = freshness(note.updatedAt, now);
    var badge = el("span", "fresh");
    var body = el("div", "panel-body");
    var foot = el("footer", "panel-foot swipe-zone");
    var pos = el("span", "pos");
    var hint = el("span", "hint");
    var domId = safeDomId(note.id, used);
    if (domId) panel.id = domId;
    panel.setAttribute("data-id", note.id);
    panel.setAttribute("aria-label", note.title);
    kicker.textContent = note.category || "Note";
    title.textContent = note.title;
    stamp.textContent = formatUpdated(note.updatedAt, now);
    updated.appendChild(stamp);
    if (fresh.label) {
      badge.textContent = fresh.label;
      badge.setAttribute("data-fresh", fresh.id);
      updated.appendChild(badge);
    }
    if (state.demo) {
      var sample = el("span", "sample");
      sample.textContent = "Sample";
      updated.appendChild(sample);
    }
    body.innerHTML = renderMarkdown(note);
    pos.textContent = (index + 1) + " / " + total;
    hint.textContent = "Swipe";
    head.appendChild(kicker);
    head.appendChild(title);
    head.appendChild(updated);
    foot.appendChild(pos);
    foot.appendChild(hint);
    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(foot);
    return panel;
  }

  function renderFile(file, options) {
    var feed = feedEl();
    var notes = normalizeNotes(file);
    var now = new Date();
    var used = {};
    state.demo = !!(options && options.demo);
    state.notes = notes;
    if (document.body) document.body.classList.toggle("is-single", notes.length < 2);
    if (!feed) return notes;
    feed.textContent = "";
    if (!notes.length) {
      feed.appendChild(statusPanel("empty", "No notes yet", "notes.json is there, and the notes list is empty."));
      fillChrome([]);
      setActive(0);
      return notes;
    }
    notes.forEach(function (note, index) {
      feed.appendChild(buildPanel(note, index, notes.length, used, now));
    });
    fillChrome(notes);
    return notes;
  }

  function renderStatus(kind) {
    var feed = feedEl();
    var copy = {
      setup: ["Connect this phone", "Notes reads notes.json from progress-sync with the GitHub token already saved for Journal and Health. This page never asks you to paste a token."],
      missing: ["No notes.json yet", "This phone is connected, and progress-sync has no notes.json on main yet."],
      error: ["Could not refresh", "GitHub did not return notes.json. Your token stays on this phone. Try again in a moment."],
      loading: ["Loading notes", "Reading notes.json from progress-sync."],
    };
    var pair = copy[kind] || copy.error;
    state.notes = [];
    state.demo = false;
    if (document.body) document.body.classList.add("is-single");
    if (!feed) return;
    feed.textContent = "";
    feed.appendChild(statusPanel(kind, pair[0], pair[1]));
    fillChrome([]);
    setActive(0);
  }

  function setActive(index) {
    var note = state.notes[index];
    var prev = $("prev");
    var next = $("next");
    state.active = index;
    Array.prototype.forEach.call(document.querySelectorAll("[data-jump]"), function (node) {
      var on = note && node.getAttribute("data-jump") === note.id;
      node.classList.toggle("is-on", !!on);
      if (on) node.setAttribute("aria-current", "true");
      else node.removeAttribute("aria-current");
    });
    if (prev) prev.disabled = !state.notes.length || index <= 0;
    if (next) next.disabled = !state.notes.length || index >= state.notes.length - 1;
    scrollChip(note);
    if (!note || !root.history || !root.location) return;
    var hash = "#" + encodeURIComponent(note.id);
    if (root.location.hash === hash) return;
    ignoreHash = true;
    root.history.replaceState(null, "", root.location.pathname + root.location.search + hash);
    ignoreHash = false;
  }

  function scrollChip(note) {
    var jump = $("jump");
    var chip;
    var left;
    if (!jump || !note) return;
    chip = jump.querySelector('[data-jump="' + cssEscape(note.id) + '"]');
    if (!chip) return;
    left = chip.offsetLeft - (jump.clientWidth - chip.offsetWidth) / 2;
    if (typeof jump.scrollTo === "function") jump.scrollTo({ left: Math.max(0, left), behavior: motionOk() ? "smooth" : "auto" });
  }

  function cssEscape(value) {
    if (root.CSS && CSS.escape) return CSS.escape(value);
    return String(value).replace(/"/g, "");
  }

  function jump(index, smooth) {
    var feed = feedEl();
    var max = Math.max(0, state.notes.length - 1);
    var next = index < 0 ? 0 : index > max ? max : index;
    var behavior = smooth && motionOk() ? "smooth" : "auto";
    if (!feed) return;
    if (!state.notes.length) return;
    feed.scrollTo({ top: next * (feed.clientHeight || 0), behavior: behavior });
    setActive(next);
  }

  function step(dir, force) {
    var index;
    var next;
    if (!state.notes.length) return;
    if (!force && Date.now() < lockUntil) return;
    index = currentIndex();
    next = index + dir;
    if (next < 0 || next >= state.notes.length) return;
    if (!force) lockUntil = Date.now() + 450;
    jump(next, true);
  }

  function findNote(id) {
    var index = indexOfNote(state.notes, id);
    return index < 0 ? null : state.notes[index];
  }

  function onTaskClick(event) {
    var button = event.target && event.target.closest ? event.target.closest(".task") : null;
    var panel;
    var note;
    var buttons;
    var states = {};
    var next;
    if (!button) return;
    panel = button.closest(".panel");
    note = panel ? findNote(panel.getAttribute("data-id")) : null;
    if (!note) return;
    buttons = panel.querySelectorAll(".task");
    Array.prototype.forEach.call(buttons, function (node) {
      states[node.getAttribute("data-task")] = node.getAttribute("aria-pressed") === "true";
    });
    next = toggleTask(states, button.getAttribute("data-task"));
    saveChecks(note, next);
    Array.prototype.forEach.call(buttons, function (node) {
      var on = !!next[node.getAttribute("data-task")];
      node.classList.toggle("is-done", on);
      node.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function onJumpClick(event) {
    var button = event.target && event.target.closest ? event.target.closest("[data-jump]") : null;
    var index;
    if (!button) return;
    index = indexOfNote(state.notes, button.getAttribute("data-jump"));
    if (index >= 0) jump(index, true);
  }

  function onWheel(event) {
    var body = event.target && event.target.closest ? event.target.closest(".panel-body") : null;
    var edges;
    var up;
    if (!body) return;
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    edges = atEdges(body);
    up = event.deltaY < 0;
    if ((up && !edges.top) || (!up && !edges.bottom)) return;
    event.preventDefault();
    if (Math.abs(event.deltaY) < 4) return;
    step(up ? -1 : 1, false);
  }

  function bindTouch(feed) {
    var gesture = null;
    feed.addEventListener("touchstart", function (event) {
      var body = event.target.closest ? event.target.closest(".panel-body") : null;
      if (!body || !event.touches || !event.touches[0]) {
        gesture = null;
        return;
      }
      gesture = {
        y: event.touches[0].clientY,
        body: body,
        top: body.scrollTop,
        edges: atEdges(body),
        interactive: !!(event.target.closest && event.target.closest("a, button, input, textarea")),
      };
    }, { passive: true });
    feed.addEventListener("touchend", function (event) {
      var dy;
      var body;
      if (!gesture || !event.changedTouches || !event.changedTouches[0]) return;
      body = gesture.body;
      if (body && Math.abs(body.scrollTop - gesture.top) > 2) {
        gesture = null;
        return;
      }
      dy = gesture.y - event.changedTouches[0].clientY;
      if (gesture.interactive && Math.abs(dy) < 18) {
        gesture = null;
        return;
      }
      if (dy > 56 && gesture.edges.bottom) step(1, false);
      else if (dy < -56 && gesture.edges.top) step(-1, false);
      gesture = null;
    }, { passive: true });
  }

  function bindChromeSwipe() {
    var chrome = $("chrome");
    var startX = 0;
    var startY = 0;
    var armed = false;
    if (!chrome) return;
    chrome.addEventListener("touchstart", function (event) {
      if (!event.touches || !event.touches[0]) return;
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      armed = true;
    }, { passive: true });
    chrome.addEventListener("touchend", function (event) {
      var dx;
      var dy;
      if (!armed || !event.changedTouches || !event.changedTouches[0]) return;
      armed = false;
      dx = startX - event.changedTouches[0].clientX;
      dy = startY - event.changedTouches[0].clientY;
      if (Math.abs(dy) < 48 || Math.abs(dx) > Math.abs(dy)) return;
      step(dy > 0 ? 1 : -1, false);
    }, { passive: true });
    chrome.addEventListener("wheel", function (event) {
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) < 4) return;
      step(event.deltaY > 0 ? 1 : -1, false);
    }, { passive: false });
  }

  function bind() {
    var feed = feedEl();
    if (bound || !feed) return;
    bound = true;
    feed.addEventListener("click", onTaskClick);
    feed.addEventListener("wheel", onWheel, { passive: false });
    bindTouch(feed);
    bindChromeSwipe();
    document.addEventListener("click", function (event) {
      var inChrome = event.target && event.target.closest && event.target.closest("#jump, #dots");
      if (inChrome) onJumpClick(event);
    });
    var prev = $("prev");
    var next = $("next");
    var refresh = $("refresh");
    if (prev) prev.addEventListener("click", function () { step(-1, true); });
    if (next) next.addEventListener("click", function () { step(1, true); });
    if (refresh) refresh.addEventListener("click", function () { reload(true); });
    feed.addEventListener("scroll", function () {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(function () { setActive(currentIndex()); }, 70);
    }, { passive: true });
    document.addEventListener("keydown", function (event) {
      var tag = event.target && event.target.tagName;
      var key = event.key;
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (key === "ArrowDown" || key === "j") {
        event.preventDefault();
        step(1, true);
      } else if (key === "ArrowUp" || key === "k") {
        event.preventDefault();
        step(-1, true);
      }
    });
    window.addEventListener("hashchange", function () {
      var index;
      if (ignoreHash) return;
      index = indexOfNote(state.notes, noteIdFromLocation(location.search, location.hash));
      if (index >= 0) jump(index, true);
    });
  }

  var scrollTimer = 0;

  function openInitial() {
    var id = noteIdFromLocation(location.search, location.hash);
    var index = indexOfNote(state.notes, id);
    if (index < 0) index = 0;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { jump(index, false); });
    });
  }

  function reload(keepPlace) {
    var index = keepPlace ? currentIndex() : 0;
    var button = $("refresh");
    if (button) button.setAttribute("aria-busy", "true");
    return load().then(function () {
      if (button) button.removeAttribute("aria-busy");
      if (keepPlace) jump(Math.min(index, Math.max(0, state.notes.length - 1)), false);
      else openInitial();
    }, function () {
      if (button) button.removeAttribute("aria-busy");
    });
  }

  function load() {
    var search = root.location ? root.location.search : "";
    var cfg;
    if (isDemo(search)) {
      renderFile(demoFile(), { demo: true });
      return Promise.resolve(state.notes);
    }
    cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
    if (!cfg) {
      renderStatus("setup");
      return Promise.resolve([]);
    }
    if (!state.notes.length) renderStatus("loading");
    return root.GhSync.fetchJson(cfg, "notes").then(function (file) {
      if (!file) {
        renderStatus("missing");
        return [];
      }
      renderFile(file, { demo: false });
      return state.notes;
    }, function () {
      if (!state.notes.length) renderStatus("error");
      return state.notes;
    });
  }

  function boot() {
    bind();
    load().then(function () { openInitial(); });
  }

  var api = {
    checkKey: checkKey,
    loadChecks: loadChecks,
    saveChecks: saveChecks,
    toggleTask: toggleTask,
    formatUpdated: formatUpdated,
    freshness: freshness,
    noteIdFromLocation: noteIdFromLocation,
    isDemo: isDemo,
    normalizeNotes: normalizeNotes,
    indexOfNote: indexOfNote,
    atEdges: atEdges,
    demoFile: demoFile,
    renderFile: renderFile,
    boot: boot,
  };

  root.Notes = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  if (typeof document !== "undefined" && document.getElementById && document.getElementById("feed")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
