/**
 * Year review for 2026. Fifty-two weeks, each + / − / blank, plus a note.
 * Do more and Do less start from those notes and stay editable.
 * One two-week experiment stores an item, a start date, and Keep, Tweak, or Drop.
 *
 * Saved as year-review.json in Dong-Xuyong/progress-sync through GhSync.
 * The token stays in localStorage dong-gh-sync. This file never reads or writes it.
 *
 * File shape:
 *   { version, year, weeks: [{ n, mark, note }], doMore, doLess, listsCustom, experiment }
 */
(function (root) {
  "use strict";

  var YEAR = 2026;
  var WEEK_COUNT = 52;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MARKS = { "+": "+", "-": "-", "−": "-", "": "" };

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function parseIso(value) {
    var match;
    var y;
    var m;
    var d;
    var dt;
    if (typeof value !== "string") return null;
    match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    y = +match[1];
    m = +match[2];
    d = +match[3];
    dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }

  function iso(dt) {
    var m = dt.getUTCMonth() + 1;
    var d = dt.getUTCDate();
    return dt.getUTCFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
  }

  function formatDay(value) {
    var dt = parseIso(value);
    var text;
    if (!dt) return "";
    text = dt.getUTCDate() + " " + MONTHS[dt.getUTCMonth()];
    if (dt.getUTCFullYear() !== YEAR) text += " " + dt.getUTCFullYear();
    return text;
  }

  function formatSpan(start, end) {
    var a = parseIso(start);
    var b = parseIso(end);
    if (!a || !b) return "";
    if (a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()) {
      return a.getUTCDate() + "–" + b.getUTCDate() + " " + MONTHS[a.getUTCMonth()];
    }
    return formatDay(start) + "–" + formatDay(end);
  }

  function weekSpan(n) {
    var start;
    var end;
    var yearEnd;
    var startIso;
    var endIso;
    if (typeof n !== "number" || n !== (n | 0) || n < 1 || n > WEEK_COUNT) return null;
    start = new Date(Date.UTC(YEAR, 0, 1 + (n - 1) * 7));
    end = new Date(start.getTime());
    end.setUTCDate(end.getUTCDate() + 6);
    yearEnd = new Date(Date.UTC(YEAR, 11, 31));
    if (n === WEEK_COUNT || end > yearEnd) end = yearEnd;
    startIso = iso(start);
    endIso = iso(end);
    return { n: n, start: startIso, end: endIso, label: formatSpan(startIso, endIso) };
  }

  function experimentEnd(start) {
    var dt = parseIso(start);
    if (!dt) return "";
    dt.setUTCDate(dt.getUTCDate() + 13);
    return iso(dt);
  }

  function experimentHint(start) {
    var end = experimentEnd(start);
    if (!end) return "";
    return "Ends " + formatDay(end);
  }

  function emptyState() {
    var weeks = [];
    var i;
    for (i = 0; i < WEEK_COUNT; i++) weeks.push({ mark: "", note: "" });
    return {
      year: YEAR,
      weeks: weeks,
      doMore: [],
      doLess: [],
      listsCustom: false,
      experiment: { item: "", start: "", result: "" },
    };
  }

  function clone(state) {
    var next = emptyState();
    var i;
    for (i = 0; i < WEEK_COUNT; i++) {
      next.weeks[i] = { mark: state.weeks[i].mark, note: state.weeks[i].note };
    }
    next.doMore = state.doMore.slice();
    next.doLess = state.doLess.slice();
    next.listsCustom = state.listsCustom;
    next.experiment = {
      item: state.experiment.item,
      start: state.experiment.start,
      result: state.experiment.result,
    };
    return next;
  }

  function noteText(note) {
    return String(note || "").replace(/\s+/g, " ").trim();
  }

  function derive(weeks, mark) {
    var out = [];
    var i;
    var text;
    for (i = 0; i < weeks.length; i++) {
      if (weeks[i].mark !== mark) continue;
      text = noteText(weeks[i].note);
      if (!text) continue;
      out.push(text);
    }
    return out;
  }

  function syncDerived(state) {
    if (state.listsCustom) return state;
    state.doMore = derive(state.weeks, "+");
    state.doLess = derive(state.weeks, "-");
    return state;
  }

  function takeLines(lines) {
    var out = [];
    var i;
    if (!Array.isArray(lines)) return out;
    for (i = 0; i < lines.length; i++) {
      if (typeof lines[i] !== "string") continue;
      out.push(lines[i].slice(0, 4000));
    }
    return out;
  }

  function cleanList(lines) {
    var raw = takeLines(lines);
    var out = [];
    var i;
    var text;
    for (i = 0; i < raw.length; i++) {
      text = noteText(raw[i]);
      if (!text) continue;
      out.push(text);
    }
    return out;
  }

  function sameList(a, b) {
    var i;
    if (a.length !== b.length) return false;
    for (i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function applyWeekRecord(state, row) {
    var n;
    var mark;
    var note;
    if (!isRecord(row)) return;
    n = row.n;
    if (typeof n !== "number" || n !== (n | 0) || !weekSpan(n)) return;
    mark = row.mark === "−" ? "-" : row.mark;
    if (mark !== "+" && mark !== "-") mark = "";
    note = typeof row.note === "string" ? row.note.slice(0, 4000) : "";
    state.weeks[n - 1].mark = mark;
    state.weeks[n - 1].note = note;
  }

  function normalizeExperiment(raw) {
    var exp = { item: "", start: "", result: "" };
    if (!isRecord(raw)) return exp;
    if (typeof raw.item === "string") exp.item = raw.item.slice(0, 4000);
    if (typeof raw.start === "string" && parseIso(raw.start)) exp.start = raw.start;
    if (raw.result === "keep" || raw.result === "tweak" || raw.result === "drop") exp.result = raw.result;
    return exp;
  }

  function normalize(raw) {
    var state = emptyState();
    var derivedMore;
    var derivedLess;
    var custom;
    var savedMore;
    var savedLess;
    var i;
    if (!isRecord(raw)) return state;
    if (Array.isArray(raw.weeks)) {
      for (i = 0; i < raw.weeks.length; i++) applyWeekRecord(state, raw.weeks[i]);
    } else if (isRecord(raw.weeks)) {
      Object.keys(raw.weeks).forEach(function (key) {
        var row = raw.weeks[key];
        if (!isRecord(row)) return;
        applyWeekRecord(state, { n: +key, mark: row.mark, note: row.note });
      });
    }
    derivedMore = derive(state.weeks, "+");
    derivedLess = derive(state.weeks, "-");
    if (raw.listsCustom === true) custom = true;
    else if (raw.listsCustom === false) custom = false;
    else if (Object.prototype.hasOwnProperty.call(raw, "doMore") || Object.prototype.hasOwnProperty.call(raw, "doLess")) {
      savedMore = cleanList(raw.doMore);
      savedLess = cleanList(raw.doLess);
      custom = !sameList(savedMore, derivedMore) || !sameList(savedLess, derivedLess);
    } else custom = false;
    state.listsCustom = custom;
    state.doMore = custom ? cleanList(raw.doMore) : derivedMore;
    state.doLess = custom ? cleanList(raw.doLess) : derivedLess;
    state.experiment = normalizeExperiment(raw.experiment);
    return state;
  }

  function setMark(state, n, mark) {
    var stored;
    var next;
    if (!Object.prototype.hasOwnProperty.call(MARKS, mark)) return state;
    if (!weekSpan(n)) return state;
    stored = MARKS[mark];
    if (state.weeks[n - 1].mark === stored) return state;
    next = clone(state);
    next.weeks[n - 1].mark = stored;
    return syncDerived(next);
  }

  function setNote(state, n, note) {
    var text;
    var next;
    if (!weekSpan(n)) return state;
    text = typeof note === "string" ? note.slice(0, 4000) : "";
    if (state.weeks[n - 1].note === text) return state;
    next = clone(state);
    next.weeks[n - 1].note = text;
    return syncDerived(next);
  }

  function setLists(state, key, lines) {
    var next;
    if (key !== "doMore" && key !== "doLess") return state;
    next = clone(state);
    next.listsCustom = true;
    next[key] = takeLines(lines);
    return next;
  }

  function resetLists(state) {
    var next = clone(state);
    next.listsCustom = false;
    return syncDerived(next);
  }

  function setExperiment(state, patch) {
    var next;
    if (!isRecord(patch)) return state;
    next = clone(state);
    if (Object.prototype.hasOwnProperty.call(patch, "item")) {
      next.experiment.item = typeof patch.item === "string" ? patch.item.slice(0, 4000) : "";
    }
    if (Object.prototype.hasOwnProperty.call(patch, "start")) {
      next.experiment.start = typeof patch.start === "string" && parseIso(patch.start) ? patch.start : "";
    }
    if (Object.prototype.hasOwnProperty.call(patch, "result")) {
      next.experiment.result = patch.result === "keep" || patch.result === "tweak" || patch.result === "drop" ? patch.result : "";
    }
    return next;
  }

  function summary(state) {
    var plus = 0;
    var minus = 0;
    var blank = 0;
    var i;
    for (i = 0; i < state.weeks.length; i++) {
      if (state.weeks[i].mark === "+") plus += 1;
      else if (state.weeks[i].mark === "-") minus += 1;
      else blank += 1;
    }
    return {
      plus: plus,
      minus: minus,
      blank: blank,
      text: plus + " + · " + minus + " − · " + blank + " blank",
    };
  }

  function serialize(state) {
    return {
      version: 1,
      year: YEAR,
      weeks: state.weeks.map(function (week, i) {
        return { n: i + 1, mark: week.mark, note: week.note };
      }),
      doMore: cleanList(state.doMore),
      doLess: cleanList(state.doLess),
      listsCustom: !!state.listsCustom,
      experiment: {
        item: state.experiment.item,
        start: state.experiment.start,
        result: state.experiment.result,
      },
    };
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function boot() {
    var review = document.getElementById("review");
    var weeksEl = document.getElementById("weeks");
    var state = emptyState();
    var saving = false;
    var listSig = { doMore: "\u0000", doLess: "\u0000" };
    if (!review || !weeksEl || review.getAttribute("data-ready") === "1") return;
    review.setAttribute("data-ready", "1");

    function setStatus(text) {
      var top = document.getElementById("sync-status");
      var bottom = document.getElementById("sync-status-bottom");
      if (top) top.textContent = text;
      if (bottom) bottom.textContent = text;
    }

    function allowSave(on) {
      var nodes = document.querySelectorAll("[data-save]");
      var i;
      for (i = 0; i < nodes.length; i++) nodes[i].disabled = !on;
    }

    function readList(node) {
      var inputs = node ? node.querySelectorAll("input") : [];
      var out = [];
      var i;
      for (i = 0; i < inputs.length; i++) out.push(inputs[i].value);
      return out;
    }

    function paintSummary() {
      var node = document.getElementById("week-summary");
      if (node) node.textContent = summary(state).text;
    }

    function paintWeek(n) {
      var row = weeksEl.querySelector('[data-week="' + n + '"]');
      var week;
      var buttons;
      var input;
      var i;
      if (!row) return;
      week = state.weeks[n - 1];
      buttons = row.querySelectorAll("[data-mark]");
      for (i = 0; i < buttons.length; i++) {
        buttons[i].setAttribute("aria-pressed", buttons[i].getAttribute("data-mark") === week.mark ? "true" : "false");
      }
      input = row.querySelector("input");
      if (input && document.activeElement !== input) input.value = week.note;
    }

    function paintOneList(id, key, label, force) {
      var node = document.getElementById(id);
      var lines = state[key];
      var sig = lines.join("\u0000");
      var focused;
      var i;
      var row;
      var input;
      var remove;
      if (!node) return;
      focused = node.contains(document.activeElement);
      if (!force && (focused || sig === listSig[key])) return;
      listSig[key] = sig;
      node.textContent = "";
      if (!lines.length) {
        node.appendChild(el("p", "dx-muted yr-empty", "Nothing here yet."));
        return;
      }
      for (i = 0; i < lines.length; i++) {
        row = el("div", "yr-row");
        input = el("input", "yr-input");
        input.type = "text";
        input.maxLength = 4000;
        input.autocomplete = "off";
        input.setAttribute("data-list", key);
        input.setAttribute("aria-label", label + " " + (i + 1));
        input.value = lines[i];
        remove = el("button", "dx-btn dx-btn--ghost yr-remove", "×");
        remove.type = "button";
        remove.setAttribute("data-list", key);
        remove.setAttribute("data-remove", String(i));
        remove.setAttribute("aria-label", "Remove " + label + " " + (i + 1));
        row.appendChild(input);
        row.appendChild(remove);
        node.appendChild(row);
      }
    }

    function paintLists(force) {
      paintOneList("do-more", "doMore", "Do more", force);
      paintOneList("do-less", "doLess", "Do less", force);
    }

    function paintExperiment() {
      var item = document.getElementById("exp-item");
      var start = document.getElementById("exp-start");
      var hint = document.getElementById("exp-hint");
      var buttons = document.querySelectorAll("[data-result]");
      var text;
      var i;
      if (item && document.activeElement !== item) item.value = state.experiment.item;
      if (start && document.activeElement !== start) start.value = state.experiment.start;
      text = experimentHint(state.experiment.start);
      if (hint) {
        hint.textContent = text;
        hint.hidden = !text;
      }
      for (i = 0; i < buttons.length; i++) {
        buttons[i].setAttribute("aria-pressed", buttons[i].getAttribute("data-result") === state.experiment.result ? "true" : "false");
      }
    }

    function paintAll() {
      var n;
      for (n = 1; n <= WEEK_COUNT; n++) paintWeek(n);
      paintLists(true);
      paintSummary();
      paintExperiment();
    }

    function renderWeeks() {
      var n;
      weeksEl.textContent = "";
      for (n = 1; n <= WEEK_COUNT; n++) {
        var span = weekSpan(n);
        var row = el("div", "yr-week");
        var head = el("div", "yr-week-head");
        var copy = el("div");
        var marks = el("div", "yr-marks");
        var note = el("label", "yr-note");
        var input = el("input", "yr-input");
        var buttons = [
          ["-", "−", "Minus"],
          ["", "·", "Blank"],
          ["+", "+", "Plus"],
        ];
        var i;
        row.setAttribute("data-week", String(n));
        copy.appendChild(el("div", "yr-week-name", "Week " + n));
        copy.appendChild(el("div", "yr-week-when", span.label));
        marks.setAttribute("role", "group");
        marks.setAttribute("aria-label", "Week " + n + " mark");
        for (i = 0; i < buttons.length; i++) {
          var button = el("button", "yr-mark", buttons[i][1]);
          button.type = "button";
          button.setAttribute("data-mark", buttons[i][0]);
          button.setAttribute("aria-label", buttons[i][2]);
          button.setAttribute("aria-pressed", "false");
          marks.appendChild(button);
        }
        input.type = "text";
        input.maxLength = 4000;
        input.autocomplete = "off";
        input.placeholder = "Note";
        input.setAttribute("aria-label", "Week " + n + " note");
        note.appendChild(el("span", "yr-sr", "Week " + n + " note"));
        note.appendChild(input);
        head.appendChild(copy);
        head.appendChild(marks);
        row.appendChild(head);
        row.appendChild(note);
        weeksEl.appendChild(row);
      }
    }

    function onClick(event) {
      var markBtn;
      var addBtn;
      var removeBtn;
      var resultBtn;
      var week;
      var key;
      var lines;
      var listId;
      if (!event.target || !event.target.closest) return;
      markBtn = event.target.closest("[data-mark]");
      if (event.target.closest("[data-save]")) {
        onSave();
        return;
      }
      if (!review.contains(event.target)) return;
      if (markBtn) {
        week = markBtn.closest("[data-week]");
        if (!week) return;
        state = setMark(state, +week.getAttribute("data-week"), markBtn.getAttribute("data-mark"));
        paintWeek(+week.getAttribute("data-week"));
        paintLists(false);
        paintSummary();
        return;
      }
      addBtn = event.target.closest("[data-add]");
      if (addBtn) {
        key = addBtn.getAttribute("data-add");
        listId = key === "doMore" ? "do-more" : "do-less";
        lines = readList(document.getElementById(listId));
        lines.push("");
        state = setLists(state, key, lines);
        paintLists(true);
        return;
      }
      removeBtn = event.target.closest("[data-remove]");
      if (removeBtn) {
        key = removeBtn.getAttribute("data-list");
        listId = key === "doMore" ? "do-more" : "do-less";
        lines = readList(document.getElementById(listId));
        lines.splice(+removeBtn.getAttribute("data-remove"), 1);
        state = setLists(state, key, lines);
        paintLists(true);
        return;
      }
      if (event.target.closest("#use-weeks")) {
        state = resetLists(state);
        paintLists(true);
        return;
      }
      resultBtn = event.target.closest("[data-result]");
      if (resultBtn) {
        key = resultBtn.getAttribute("data-result");
        state = setExperiment(state, { result: state.experiment.result === key ? "" : key });
        paintExperiment();
      }
    }

    function onInput(event) {
      var target = event.target;
      var week;
      var key;
      var listId;
      if (!target || !target.closest) return;
      if (target.id === "exp-item") {
        state = setExperiment(state, { item: target.value });
        return;
      }
      if (target.id === "exp-start") {
        state = setExperiment(state, { start: target.value });
        paintExperiment();
        return;
      }
      key = target.getAttribute && target.getAttribute("data-list");
      if (key === "doMore" || key === "doLess") {
        listId = key === "doMore" ? "do-more" : "do-less";
        state = setLists(state, key, readList(document.getElementById(listId)));
        return;
      }
      week = target.closest("[data-week]");
      if (week && target.tagName === "INPUT") {
        state = setNote(state, +week.getAttribute("data-week"), target.value);
        paintLists(false);
      }
    }

    function onSave() {
      var cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
      var payload;
      if (saving) return;
      if (!cfg || !root.GhSync || typeof root.GhSync.saveJson !== "function") {
        setStatus("Sync is off on this device.");
        return;
      }
      saving = true;
      allowSave(false);
      setStatus("Saving…");
      payload = serialize(state);
      root.GhSync.saveJson(cfg, "year-review", payload).then(function () {
        state = normalize(payload);
        paintAll();
        setStatus("Saved.");
        saving = false;
        allowSave(true);
      }, function () {
        setStatus("Couldn't save.");
        saving = false;
        allowSave(true);
      });
    }

    function showReview() {
      review.hidden = false;
    }

    function load() {
      var cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
      if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") {
        setStatus("Sync is off on this device.");
        showReview();
        allowSave(true);
        return;
      }
      setStatus("Loading…");
      allowSave(false);
      root.GhSync.fetchJson(cfg, "year-review").then(function (data) {
        state = normalize(data);
        paintAll();
        setStatus(data ? "Loaded." : "Nothing saved yet.");
        showReview();
        allowSave(true);
      }, function () {
        setStatus("Couldn't load. Save is off so a blank page can't replace the file.");
        showReview();
        allowSave(false);
      });
    }

    renderWeeks();
    paintAll();
    document.addEventListener("click", onClick);
    review.addEventListener("input", onInput);
    load();
  }

  var api = {
    YEAR: YEAR,
    WEEK_COUNT: WEEK_COUNT,
    weekSpan: weekSpan,
    experimentHint: experimentHint,
    emptyState: emptyState,
    normalize: normalize,
    serialize: serialize,
    setMark: setMark,
    setNote: setNote,
    setLists: setLists,
    resetLists: resetLists,
    setExperiment: setExperiment,
    summary: summary,
  };

  root.YearReview = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  if (typeof document !== "undefined" && document.getElementById) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
