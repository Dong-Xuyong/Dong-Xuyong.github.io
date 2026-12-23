/**
 * Phone notes. One full-screen Markdown note per panel, plus List/Index mode,
 * instant search, and category/tag filter chips.
 * Reads notes.json from Dong-Xuyong/progress-sync through GhSync.
 * Checklist ticks stay on this phone, keyed by note id and updatedAt.
 */
(function (root) {
  "use strict";

  var Markdown = root.NotesMarkdown;
  if (!Markdown && typeof require === "function") Markdown = require("./markdown.js");

  var CHECK_PREFIX = "notes-checks:";
  var state = {
    allNotes: [],
    notes: [],
    active: 0,
    demo: false,
    mode: "feed",
    query: "",
    category: "all",
    searchOpen: false,
  };
  var lockUntil = 0;
  var ignoreHash = false;
  var bound = false;
  var scrollTimer = 0;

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

  function normalizeTags(note) {
    var raw = [];
    var seen = {};
    var out = [];
    if (typeof note.category === "string" && note.category.trim()) raw.push(note.category.trim());
    if (Array.isArray(note.tags)) {
      note.tags.forEach(function (t) {
        if (typeof t === "string" && t.trim()) raw.push(t.trim());
      });
    }
    raw.forEach(function (item) {
      var key = item.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      out.push(item);
    });
    return out;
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
        tags: normalizeTags(note),
        updatedAt: typeof note.updatedAt === "string" && note.updatedAt ? note.updatedAt : fallback,
        markdown: note.markdown,
      });
    });
    return out;
  }

  function extractCategories(notes) {
    var counts = Object.create(null);
    var labels = Object.create(null);
    var order = [];
    (notes || []).forEach(function (note) {
      var tags = Array.isArray(note.tags) && note.tags.length ? note.tags : normalizeTags(note);
      tags.forEach(function (tag) {
        var key = tag.toLowerCase();
        if (!counts[key]) {
          counts[key] = 0;
          labels[key] = tag.charAt(0).toUpperCase() + tag.slice(1);
          order.push(key);
        }
        counts[key] += 1;
      });
    });
    return order.map(function (key) {
      return { id: key, label: labels[key], count: counts[key] };
    });
  }

  function filterNotes(notes, query, category) {
    var q = String(query || "").trim().toLowerCase();
    var cat = String(category || "all").trim().toLowerCase();
    return (notes || []).filter(function (note) {
      if (cat && cat !== "all") {
        var tags = (Array.isArray(note.tags) ? note.tags : normalizeTags(note)).map(function (t) {
          return t.toLowerCase();
        });
        if (tags.indexOf(cat) === -1) return false;
      }
      if (!q) return true;
      var hay = [
        note.title || "",
        note.category || "",
        (note.tags || []).join(" "),
        note.markdown || "",
      ].join("\n").toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function taskStats(note, checks) {
    var lines = String(note && note.markdown ? note.markdown : "").replace(/\r\n/g, "\n").split("\n");
    var idx = 0;
    var done = 0;
    var inFence = false;
    lines.forEach(function (line) {
      if (/^(`{3,}|~{3,})/.test(line.trim())) {
        inFence = !inFence;
        return;
      }
      if (inFence) return;
      var match = /^\s*(?:[*+-]|\d+[.)])\s+\[([ xX])\](?:\s+|$)/.exec(line);
      if (!match) return;
      var key = String(idx);
      var on = match[1].toLowerCase() === "x";
      if (checks && Object.prototype.hasOwnProperty.call(checks, key)) on = !!checks[key];
      if (on) done += 1;
      idx += 1;
    });
    return { done: done, total: idx };
  }

  function excerptOf(markdown, maxLen) {
    var limit = maxLen || 160;
    var text = Markdown && typeof Markdown.toPlainText === "function"
      ? Markdown.toPlainText(markdown)
      : String(markdown || "").replace(/\s+/g, " ").trim();
    if (text.length <= limit) return text;
    return text.slice(0, limit - 1).trim() + "…";
  }

  function readingMinutes(markdown) {
    var words = String(markdown || "").trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 180));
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
            "| Hábito | Alvo | Estado |",
            "| --- | --- | ---: |",
            "| Tese | 1 bloco | 5/7 |",
            "| Treino | sessão ou descanso | 4/5 |",
            "| Proteína | 150 g | 6/7 |",
            "| Falar | 1 rep | 5/7 |",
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

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function syncHeaderOffset() {
    var chrome = $("chrome");
    if (!chrome || !document.documentElement) return;
    var h = chrome.offsetHeight || 96;
    document.documentElement.style.setProperty("--notes-top-offset", h + "px");
  }

  function statusPanel(kind, title, body) {
    var panel = el("article", "panel status-panel");
    var shell = el("div", "panel-shell");
    var box = el("div", "status");
    var kicker = el("p", "kicker", "Notes");
    var heading = el("h2", "title", title);
    var copy = el("p", "status-copy", body);
    var actions = el("div", "status-actions");
    var demo = el("a", "ui-btn", "Preview sample notes");
    var home = el("a", "ui-btn ui-btn-ghost", "← Back to Hub");
    demo.href = "?demo=1";
    home.href = "../";
    actions.appendChild(demo);
    actions.appendChild(home);
    box.appendChild(kicker);
    box.appendChild(heading);
    box.appendChild(copy);
    box.appendChild(actions);
    shell.appendChild(box);
    panel.appendChild(shell);
    panel.setAttribute("data-kind", kind);
    return panel;
  }

  function fillCategoryChips() {
    var jump = $("jump");
    var subbar = $("subbar");
    var cats = extractCategories(state.allNotes);
    if (!jump) return;
    jump.textContent = "";
    if (!state.allNotes.length) {
      if (subbar) subbar.classList.add("is-empty");
      syncHeaderOffset();
      return;
    }
    if (subbar) subbar.classList.remove("is-empty");

    var allBtn = el("button", "ui-chip" + (state.category === "all" ? " is-active" : ""));
    allBtn.type = "button";
    allBtn.setAttribute("data-cat", "all");
    allBtn.setAttribute("aria-pressed", state.category === "all" ? "true" : "false");
    allBtn.appendChild(document.createTextNode("All "));
    allBtn.appendChild(el("span", "chip-count tnum", String(state.allNotes.length)));
    jump.appendChild(allBtn);

    cats.forEach(function (cat) {
      var on = state.category === cat.id;
      var chip = el("button", "ui-chip" + (on ? " is-active" : ""));
      chip.type = "button";
      chip.setAttribute("data-cat", cat.id);
      chip.setAttribute("aria-pressed", on ? "true" : "false");
      chip.appendChild(document.createTextNode(cat.label + " "));
      chip.appendChild(el("span", "chip-count tnum", String(cat.count)));
      jump.appendChild(chip);
    });
    syncHeaderOffset();
  }

  function fillDots(notes) {
    var dots = $("dots");
    if (!dots) return;
    dots.textContent = "";
    notes.forEach(function (note) {
      var dot = el("button", "dot");
      dot.type = "button";
      dot.setAttribute("data-jump", note.id);
      dot.setAttribute("aria-label", chipLabel(note));
      dots.appendChild(dot);
    });
  }

  function formatCategory(value) {
    var text = String(value || "").trim();
    if (!text) return "Note";
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function buildPanel(note, index, total, used, now, nextNote) {
    var panel = el("article", "panel");
    var shell = el("div", "panel-shell");
    var head = el("header", "panel-head swipe-zone");
    var metaRow = el("div", "panel-meta-row");
    var kicker = el("span", "ui-pill ui-pill--accent", formatCategory(note.category));
    var title = el("h2", "title", note.title);
    var updated = el("p", "updated");
    var stamp = el("span", "updated-text", formatUpdated(note.updatedAt, now));
    var fresh = freshness(note.updatedAt, now);
    var checks = loadChecks(note);
    var stats = taskStats(note, checks);
    var body = el("div", "panel-body");
    var foot = el("footer", "panel-foot swipe-zone");
    var footLeft = el("div", "foot-left");
    var pos = el("span", "pos tnum", (index + 1) + " / " + total);
    var readMin = el("span", "read-time tnum", "· " + readingMinutes(note.markdown) + " min read");
    var domId = safeDomId(note.id, used);
    if (domId) panel.id = domId;
    panel.setAttribute("data-id", note.id);
    panel.setAttribute("aria-label", note.title);

    metaRow.appendChild(kicker);
    if (fresh.label) {
      var badge = el("span", "fresh", fresh.label);
      badge.setAttribute("data-fresh", fresh.id);
      metaRow.appendChild(badge);
    }
    if (stats.total > 0) {
      var taskBadge = el("span", "task-pill", stats.done + "/" + stats.total + " tasks");
      taskBadge.setAttribute("data-task-pill", note.id);
      metaRow.appendChild(taskBadge);
    }
    if (state.demo) {
      metaRow.appendChild(el("span", "sample", "Sample"));
    }

    updated.appendChild(stamp);
    body.innerHTML = renderMarkdown(note);

    footLeft.appendChild(pos);
    footLeft.appendChild(readMin);
    foot.appendChild(footLeft);
    if (nextNote) {
      var cue = el("button", "next-cue", "Next: " + chipLabel(nextNote) + " ↓");
      cue.type = "button";
      cue.setAttribute("data-jump", nextNote.id);
      foot.appendChild(cue);
    } else {
      foot.appendChild(el("span", "hint", total > 1 ? "End of feed" : ""));
    }

    head.appendChild(metaRow);
    head.appendChild(title);
    head.appendChild(updated);
    shell.appendChild(head);
    shell.appendChild(body);
    shell.appendChild(foot);
    panel.appendChild(shell);
    return panel;
  }

  function renderIndexView(notes, now) {
    var host = $("index-view");
    if (!host) return;
    host.textContent = "";
    if (!notes.length) {
      var empty = el("div", "ui-card empty-state");
      empty.appendChild(el("h2", "", state.allNotes.length ? "No matching notes" : "No notes yet"));
      empty.appendChild(el("p", "", state.allNotes.length
        ? "Try another keyword or clear your category filter."
        : "Connect sync or preview sample notes to explore the Markdown feed."));
      if (state.allNotes.length) {
        var reset = el("button", "ui-btn ui-btn-ghost", "Clear filters");
        reset.type = "button";
        reset.id = "reset-filters";
        empty.appendChild(reset);
      }
      host.appendChild(empty);
      return;
    }

    var grid = el("div", "index-grid");
    notes.forEach(function (note) {
      var card = el("button", "ui-card note-card");
      var head = el("div", "note-card-head");
      var leftMeta = el("div", "panel-meta-row");
      var fresh = freshness(note.updatedAt, now);
      var stats = taskStats(note, loadChecks(note));
      var foot = el("div", "note-card-foot");
      card.type = "button";
      card.setAttribute("data-open-note", note.id);
      leftMeta.style.marginBottom = "0";
      leftMeta.appendChild(el("span", "ui-pill ui-pill--accent", formatCategory(note.category)));
      if (fresh.label) {
        var badge = el("span", "fresh", fresh.label);
        badge.setAttribute("data-fresh", fresh.id);
        leftMeta.appendChild(badge);
      }
      head.appendChild(leftMeta);
      if (stats.total > 0) {
        head.appendChild(el("span", "task-pill", stats.done + "/" + stats.total));
      }
      card.appendChild(head);
      card.appendChild(el("h2", "note-card-title", note.title));
      card.appendChild(el("p", "note-card-excerpt", excerptOf(note.markdown, 180)));
      foot.appendChild(el("span", "", formatUpdated(note.updatedAt, now)));
      foot.appendChild(el("span", "note-card-open", "Open →"));
      card.appendChild(foot);
      grid.appendChild(card);
    });
    host.appendChild(grid);
  }

  function updateSearchUI() {
    var row = $("search-row");
    var toggle = $("search-toggle");
    var clear = $("search-clear");
    var count = $("match-count");
    var showSearch = state.mode === "list" || state.searchOpen || !!state.query;
    if (row) row.hidden = !showSearch || !state.allNotes.length;
    if (toggle) toggle.setAttribute("aria-expanded", showSearch ? "true" : "false");
    if (clear) clear.hidden = !state.query;
    if (count) {
      count.textContent = state.notes.length === state.allNotes.length
        ? state.notes.length + (state.notes.length === 1 ? " note" : " notes")
        : state.notes.length + " / " + state.allNotes.length;
    }
    syncHeaderOffset();
  }

  function renderVisibleNotes(keepId) {
    var feed = feedEl();
    var now = new Date();
    var used = {};
    var filtered = filterNotes(state.allNotes, state.query, state.category);
    state.notes = filtered;
    if (document.body) document.body.classList.toggle("is-single", filtered.length < 2);
    fillCategoryChips();
    fillDots(filtered);
    renderIndexView(filtered, now);
    updateSearchUI();

    if (!feed) return filtered;
    feed.textContent = "";
    if (!filtered.length) {
      var panel = el("article", "panel status-panel");
      var shell = el("div", "panel-shell");
      var box = el("div", "status");
      box.appendChild(el("p", "kicker", "Notes"));
      box.appendChild(el("h2", "title", state.allNotes.length ? "No matching notes" : "No notes yet"));
      box.appendChild(el("p", "status-copy", state.allNotes.length
        ? "No notes match the current search or category filter."
        : "notes.json is there, and the notes list is empty."));
      if (state.allNotes.length) {
        var actions = el("div", "status-actions");
        var clearBtn = el("button", "ui-btn ui-btn-ghost", "Clear filters");
        clearBtn.type = "button";
        clearBtn.id = "reset-filters-feed";
        actions.appendChild(clearBtn);
        box.appendChild(actions);
      }
      shell.appendChild(box);
      panel.appendChild(shell);
      feed.appendChild(panel);
      setActive(0);
      return filtered;
    }

    filtered.forEach(function (note, index) {
      var nextNote = index + 1 < filtered.length ? filtered[index + 1] : null;
      feed.appendChild(buildPanel(note, index, filtered.length, used, now, nextNote));
    });

    var targetIndex = keepId ? indexOfNote(filtered, keepId) : 0;
    if (targetIndex < 0) targetIndex = 0;
    jump(targetIndex, false);
    return filtered;
  }

  function renderFile(file, options) {
    var notes = normalizeNotes(file);
    state.demo = !!(options && options.demo);
    state.allNotes = notes;
    state.notes = notes;
    if (!feedEl()) return notes;
    return renderVisibleNotes(noteIdFromLocation(root.location ? root.location.search : "", root.location ? root.location.hash : ""));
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
    state.allNotes = [];
    state.notes = [];
    state.demo = false;
    if (document.body) document.body.classList.add("is-single");
    fillCategoryChips();
    fillDots([]);
    updateSearchUI();
    if (!feed) return;
    feed.textContent = "";
    feed.appendChild(statusPanel(kind, pair[0], pair[1]));
    setActive(0);
  }

  function setMode(nextMode, targetNoteId) {
    var listOn = nextMode === "list";
    var feed = feedEl();
    var indexView = $("index-view");
    var feedBtn = $("mode-feed");
    var listBtn = $("mode-list");
    state.mode = listOn ? "list" : "feed";
    if (document.body) document.body.classList.toggle("is-list", listOn);
    if (feed) feed.hidden = listOn;
    if (indexView) indexView.hidden = !listOn;
    if (feedBtn) feedBtn.setAttribute("aria-selected", listOn ? "false" : "true");
    if (listBtn) listBtn.setAttribute("aria-selected", listOn ? "true" : "false");
    updateSearchUI();
    if (!listOn) {
      var idx = targetNoteId ? indexOfNote(state.notes, targetNoteId) : state.active;
      if (idx < 0) idx = 0;
      requestAnimationFrame(function () { jump(idx, false); });
    } else if (root.scrollTo) {
      root.scrollTo(0, 0);
    }
  }

  function setActive(index) {
    var note = state.notes[index];
    var prev = $("prev");
    var next = $("next");
    state.active = index;
    Array.prototype.forEach.call(document.querySelectorAll("#dots [data-jump]"), function (node) {
      var on = note && node.getAttribute("data-jump") === note.id;
      node.classList.toggle("is-on", !!on);
      if (on) node.setAttribute("aria-current", "true");
      else node.removeAttribute("aria-current");
    });
    if (prev) prev.disabled = !state.notes.length || index <= 0;
    if (next) next.disabled = !state.notes.length || index >= state.notes.length - 1;
    if (!note || !root.history || !root.location) return;
    var hash = "#" + encodeURIComponent(note.id);
    if (root.location.hash === hash) return;
    ignoreHash = true;
    root.history.replaceState(null, "", root.location.pathname + root.location.search + hash);
    ignoreHash = false;
  }

  function jump(index, smooth) {
    var feed = feedEl();
    var max = Math.max(0, state.notes.length - 1);
    var next = index < 0 ? 0 : index > max ? max : index;
    var behavior = smooth && motionOk() ? "smooth" : "auto";
    if (!feed || !state.notes.length) return;
    feed.scrollTo({ top: next * (feed.clientHeight || 0), behavior: behavior });
    setActive(next);
  }

  function step(dir, force) {
    var index;
    var next;
    if (state.mode !== "feed" || !state.notes.length) return;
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
    var stats = taskStats(note, next);
    var pill = panel.querySelector("[data-task-pill]");
    if (pill && stats.total > 0) pill.textContent = stats.done + "/" + stats.total + " tasks";
    renderIndexView(state.notes, new Date());
  }

  function onWheel(event) {
    var body = event.target && event.target.closest ? event.target.closest(".panel-body") : null;
    var edges;
    var up;
    if (state.mode !== "feed" || !body) return;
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
      if (state.mode !== "feed" || !event.touches || !event.touches[0]) return;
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
      if (state.mode !== "feed") return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) < 4) return;
      step(event.deltaY > 0 ? 1 : -1, false);
    }, { passive: false });
  }

  function clearFilters() {
    state.query = "";
    state.category = "all";
    var input = $("search-input");
    if (input) input.value = "";
    renderVisibleNotes();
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
      var target = event.target && event.target.closest ? event.target.closest("button") : null;
      if (!target) return;
      if (target.id === "mode-feed") return setMode("feed");
      if (target.id === "mode-list") return setMode("list");
      if (target.id === "search-toggle") {
        state.searchOpen = !state.searchOpen;
        updateSearchUI();
        if (state.searchOpen && $("search-input")) $("search-input").focus();
        return;
      }
      if (target.id === "search-clear") {
        state.query = "";
        if ($("search-input")) $("search-input").value = "";
        renderVisibleNotes();
        if ($("search-input")) $("search-input").focus();
        return;
      }
      if (target.id === "reset-filters" || target.id === "reset-filters-feed") {
        clearFilters();
        return;
      }
      if (target.hasAttribute("data-cat")) {
        state.category = target.getAttribute("data-cat") || "all";
        renderVisibleNotes();
        return;
      }
      if (target.hasAttribute("data-open-note")) {
        var noteId = target.getAttribute("data-open-note");
        setMode("feed", noteId);
        return;
      }
      if (target.hasAttribute("data-jump")) {
        var idx = indexOfNote(state.notes, target.getAttribute("data-jump"));
        if (idx >= 0) jump(idx, true);
        return;
      }
    });

    var searchInput = $("search-input");
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        state.query = searchInput.value;
        renderVisibleNotes();
      });
    }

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
      if (key === "Escape" && state.searchOpen && state.mode === "feed") {
        state.searchOpen = false;
        updateSearchUI();
        return;
      }
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (key === "/") {
        event.preventDefault();
        state.searchOpen = true;
        updateSearchUI();
        if ($("search-input")) $("search-input").focus();
        return;
      }
      if (state.mode !== "feed") return;
      if (key === "ArrowDown" || key === "j") {
        event.preventDefault();
        step(1, true);
      } else if (key === "ArrowUp" || key === "k") {
        event.preventDefault();
        step(-1, true);
      }
    });

    window.addEventListener("resize", syncHeaderOffset);
    window.addEventListener("hashchange", function () {
      var index;
      if (ignoreHash) return;
      index = indexOfNote(state.notes, noteIdFromLocation(location.search, location.hash));
      if (index >= 0) {
        if (state.mode !== "feed") setMode("feed", state.notes[index].id);
        else jump(index, true);
      }
    });
  }

  function openInitial() {
    var id = noteIdFromLocation(location.search, location.hash);
    var index = indexOfNote(state.notes, id);
    if (index < 0) index = 0;
    requestAnimationFrame(function () {
      syncHeaderOffset();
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
    if (!state.allNotes.length) renderStatus("loading");
    return root.GhSync.fetchJson(cfg, "notes").then(function (file) {
      if (!file) {
        renderStatus("missing");
        return [];
      }
      renderFile(file, { demo: false });
      return state.notes;
    }, function () {
      if (!state.allNotes.length) renderStatus("error");
      return state.notes;
    });
  }

  function boot() {
    bind();
    syncHeaderOffset();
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
    extractCategories: extractCategories,
    filterNotes: filterNotes,
    taskStats: taskStats,
    excerptOf: excerptOf,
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
