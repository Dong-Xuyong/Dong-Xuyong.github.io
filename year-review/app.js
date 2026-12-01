(function (root) {
  "use strict";

  var YEAR = 2026;
  var WEEK_COUNT = 52;
  var GOALS = ["thesis", "training", "applications", "mood"];
  var GOAL_LABELS = { thesis: "Thesis", training: "Training", applications: "Applications", mood: "Mood" };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var CACHE_KEY = "year-review-v2-cache";

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function own(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function copyRecord(value) {
    var out = {};
    if (!isRecord(value)) return out;
    Object.keys(value).forEach(function (key) { out[key] = value[key]; });
    return out;
  }

  function parseDay(value) {
    var match;
    var date;
    if (typeof value !== "string") return null;
    match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
    if (date.getUTCFullYear() !== +match[1] || date.getUTCMonth() !== +match[2] - 1 || date.getUTCDate() !== +match[3]) return null;
    return date;
  }

  function dayIso(date) {
    var month = date.getUTCMonth() + 1;
    var day = date.getUTCDate();
    return date.getUTCFullYear() + "-" + (month < 10 ? "0" : "") + month + "-" + (day < 10 ? "0" : "") + day;
  }

  function lisbonParts(date) {
    var parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "shortOffset",
    }).formatToParts(date || new Date());
    var out = {};
    parts.forEach(function (part) { out[part.type] = part.value; });
    return out;
  }

  function lisbonDay(date) {
    var parts = lisbonParts(date || new Date());
    return parts.year + "-" + parts.month + "-" + parts.day;
  }

  function lisbonNow(date) {
    var parts = lisbonParts(date || new Date());
    var match = /^GMT(?:(\+|-)(\d{1,2})(?::(\d{2}))?)?$/.exec(parts.timeZoneName || "GMT");
    var sign = match && match[1] ? match[1] : "+";
    var hour = match && match[2] ? +match[2] : 0;
    var minute = match && match[3] ? +match[3] : 0;
    return parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute + ":" + parts.second +
      sign + (hour < 10 ? "0" : "") + hour + ":" + (minute < 10 ? "0" : "") + minute;
  }

  function validTimestamp(value) {
    return typeof value === "string" && !/Z$/i.test(value) &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?[+-]\d{2}:\d{2}$/.test(value) &&
      !isNaN(Date.parse(value));
  }

  function formatDay(value) {
    var date = parseDay(value);
    if (!date) return "";
    return date.getUTCDate() + " " + MONTHS[date.getUTCMonth()] + (date.getUTCFullYear() === YEAR ? "" : " " + date.getUTCFullYear());
  }

  function weekSpan(n) {
    var start;
    var end;
    var yearEnd;
    var startText;
    var endText;
    var label;
    if (typeof n !== "number" || n !== (n | 0) || n < 1 || n > WEEK_COUNT) return null;
    start = new Date(Date.UTC(YEAR, 0, 1 + (n - 1) * 7));
    end = new Date(start.getTime());
    end.setUTCDate(end.getUTCDate() + 6);
    yearEnd = new Date(Date.UTC(YEAR, 11, 31));
    if (n === WEEK_COUNT || end > yearEnd) end = yearEnd;
    startText = dayIso(start);
    endText = dayIso(end);
    if (start.getUTCMonth() === end.getUTCMonth()) label = start.getUTCDate() + "–" + end.getUTCDate() + " " + MONTHS[start.getUTCMonth()];
    else label = formatDay(startText) + "–" + formatDay(endText);
    return { n: n, start: startText, end: endText, label: label };
  }

  function currentWeek(day) {
    var value = typeof day === "string" ? day : lisbonDay();
    var n;
    for (n = 1; n <= WEEK_COUNT; n++) {
      var span = weekSpan(n);
      if (value >= span.start && value <= span.end) return n;
    }
    return value < YEAR + "-01-01" ? 1 : WEEK_COUNT;
  }

  function emptySignals(raw) {
    var out = copyRecord(raw);
    ["moodAvg", "energyAvg", "trainingSessions", "thesisHours", "thesisCommits", "appsSubmitted"].forEach(function (key) {
      out[key] = raw && typeof raw[key] === "number" && isFinite(raw[key]) ? raw[key] : null;
    });
    out.crewJobs = raw && Array.isArray(raw.crewJobs) ? raw.crewJobs.filter(isRecord).slice(0, 5).map(function (job) {
      var item = copyRecord(job);
      item.id = String(job.id == null ? "" : job.id);
      item.title = String(job.title == null ? "" : job.title);
      return item;
    }) : [];
    return out;
  }

  function emptyGoalChecks(raw) {
    var out = copyRecord(raw);
    GOALS.forEach(function (goal) {
      out[goal] = raw && (raw[goal] === "pass" || raw[goal] === "fail") ? raw[goal] : null;
    });
    return out;
  }

  function normalizeMark(value) {
    if (value === "−") return "-";
    return value === "+" || value === "-" ? value : "";
  }

  function emptyWeek(n, stamp) {
    return {
      n: n,
      mark: "",
      note: "",
      source: "auto",
      updatedAt: stamp || lisbonNow(),
      signals: emptySignals(),
      goalChecks: emptyGoalChecks(),
    };
  }

  function normalizeWeek(raw, n, fallbackStamp, isV2) {
    var row = copyRecord(raw);
    var mark = normalizeMark(raw && raw.mark);
    var note = raw && typeof raw.note === "string" ? raw.note.slice(0, 4000) : "";
    row.n = n;
    row.mark = mark;
    row.note = note;
    row.source = isV2 && raw && (raw.source === "auto" || raw.source === "dong")
      ? raw.source
      : (mark || note ? "dong" : "auto");
    row.updatedAt = raw && validTimestamp(raw.updatedAt)
      ? raw.updatedAt
      : (validTimestamp(fallbackStamp) ? fallbackStamp : lisbonNow());
    row.signals = emptySignals(raw && raw.signals);
    row.goalChecks = emptyGoalChecks(raw && raw.goalChecks);
    return row;
  }

  function noteText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function cleanList(value) {
    var out = [];
    var seen = {};
    if (!Array.isArray(value)) return out;
    value.forEach(function (line) {
      var text = typeof line === "string" ? noteText(line).slice(0, 4000) : "";
      var key = text.toLocaleLowerCase();
      if (!text || seen[key]) return;
      seen[key] = true;
      out.push(text);
    });
    return out;
  }

  function derive(weeks, mark) {
    return cleanList((weeks || []).filter(function (week) {
      return week.mark === mark;
    }).map(function (week) {
      return week.note;
    }));
  }

  function normalizeExperiment(raw) {
    var out = copyRecord(raw);
    out.item = raw && typeof raw.item === "string" ? raw.item.slice(0, 4000) : "";
    out.start = raw && parseDay(raw.start) ? raw.start : null;
    out.verdict = raw && (raw.verdict === "keep" || raw.verdict === "tweak" || raw.verdict === "drop")
      ? raw.verdict
      : (raw && (raw.result === "keep" || raw.result === "tweak" || raw.result === "drop") ? raw.result : null);
    out.goal = raw && GOALS.indexOf(raw.goal) !== -1 ? raw.goal : null;
    delete out.result;
    return out;
  }

  function addMeta(state) {
    Object.defineProperties(state, {
      _dirtyWeeks: { value: {}, writable: true, enumerable: false },
      _dirtyLists: { value: {}, writable: true, enumerable: false },
      _experimentDirty: { value: false, writable: true, enumerable: false },
    });
    return state;
  }

  function normalize(raw) {
    var source = isRecord(raw) ? raw : {};
    var state = copyRecord(source);
    var byNumber = {};
    var isV2 = source.version === 2;
    var stamp = validTimestamp(source.updatedAt) ? source.updatedAt : lisbonNow();
    var n;
    if (Array.isArray(source.weeks)) {
      source.weeks.forEach(function (row) {
        if (isRecord(row) && +row.n >= 1 && +row.n <= WEEK_COUNT) byNumber[+row.n] = row;
      });
    } else if (isRecord(source.weeks)) {
      Object.keys(source.weeks).forEach(function (key) {
        if (+key >= 1 && +key <= WEEK_COUNT && isRecord(source.weeks[key])) byNumber[+key] = source.weeks[key];
      });
    }
    state.app = "year-review";
    state.version = 2;
    state.year = YEAR;
    state.updatedAt = stamp;
    delete state.listsCustom;
    state.weeks = [];
    for (n = 1; n <= WEEK_COUNT; n++) state.weeks.push(normalizeWeek(byNumber[n], n, stamp, isV2));
    state.doMoreStored = cleanList(source.doMore);
    state.doLessStored = cleanList(source.doLess);
    state.doMore = state.doMoreStored.length ? state.doMoreStored.slice() : derive(state.weeks, "+");
    state.doLess = state.doLessStored.length ? state.doLessStored.slice() : derive(state.weeks, "-");
    state.experiment = normalizeExperiment(source.experiment);
    return addMeta(state);
  }

  function cloneState(state) {
    var next = normalize(serialize(state, state.updatedAt));
    next._dirtyWeeks = copyRecord(state._dirtyWeeks);
    next._dirtyLists = copyRecord(state._dirtyLists);
    next._experimentDirty = state._experimentDirty;
    return next;
  }

  function refreshDerived(state) {
    if (!state.doMoreStored.length && !state._dirtyLists.doMore) state.doMore = derive(state.weeks, "+");
    if (!state.doLessStored.length && !state._dirtyLists.doLess) state.doLess = derive(state.weeks, "-");
    return state;
  }

  function overrideWeek(state, n, mark, note, stamp) {
    var next;
    var row;
    if (!weekSpan(n)) return state;
    next = cloneState(state);
    row = next.weeks[n - 1];
    row.mark = normalizeMark(mark);
    row.note = typeof note === "string" ? note.slice(0, 4000) : "";
    row.source = "dong";
    row.updatedAt = validTimestamp(stamp) ? stamp : lisbonNow();
    next._dirtyWeeks[n] = true;
    return refreshDerived(next);
  }

  function resetWeek(state, n, stamp) {
    var next;
    if (!weekSpan(n)) return state;
    next = cloneState(state);
    next.weeks[n - 1].source = "auto";
    next.weeks[n - 1].updatedAt = validTimestamp(stamp) ? stamp : lisbonNow();
    next._dirtyWeeks[n] = true;
    return next;
  }

  function setLists(state, key, lines) {
    var next;
    var cleaned;
    if (key !== "doMore" && key !== "doLess") return state;
    next = cloneState(state);
    cleaned = cleanList(lines);
    next[key] = cleaned.slice();
    next[key + "Stored"] = cleaned.slice();
    next._dirtyLists[key] = true;
    return next;
  }

  function resetLists(state) {
    var next = cloneState(state);
    next.doMoreStored = [];
    next.doLessStored = [];
    next._dirtyLists.doMore = true;
    next._dirtyLists.doLess = true;
    next.doMore = derive(next.weeks, "+");
    next.doLess = derive(next.weeks, "-");
    return next;
  }

  function setExperiment(state, patch) {
    var next;
    if (!isRecord(patch)) return state;
    next = cloneState(state);
    if (own(patch, "item")) next.experiment.item = typeof patch.item === "string" ? patch.item.slice(0, 4000) : "";
    if (own(patch, "start")) next.experiment.start = parseDay(patch.start) ? patch.start : null;
    if (own(patch, "verdict")) next.experiment.verdict =
      patch.verdict === "keep" || patch.verdict === "tweak" || patch.verdict === "drop" ? patch.verdict : null;
    if (own(patch, "goal")) next.experiment.goal = GOALS.indexOf(patch.goal) !== -1 ? patch.goal : null;
    next._experimentDirty = true;
    return next;
  }

  function suggestedGoal(state, n) {
    var checks = state.weeks[(n || currentWeek()) - 1].goalChecks;
    var i;
    for (i = 0; i < GOALS.length; i++) if (checks[GOALS[i]] === "pass") return GOALS[i];
    return null;
  }

  function startExperiment(state, day, n) {
    var item = state.experiment.item || state.doMore[0] || "";
    var goal = state.experiment.goal || suggestedGoal(state, n);
    if (!item || !goal) return state;
    return setExperiment(state, { item: item, start: parseDay(day) ? day : lisbonDay(), verdict: null, goal: goal });
  }

  function experimentReady(experiment, day) {
    var start = parseDay(experiment && experiment.start);
    var today = parseDay(day || lisbonDay());
    if (!start || !today) return false;
    start.setUTCDate(start.getUTCDate() + 14);
    return today >= start;
  }

  function newerAuto(a, b) {
    var aTime = validTimestamp(a.updatedAt) ? Date.parse(a.updatedAt) : 0;
    var bTime = validTimestamp(b.updatedAt) ? Date.parse(b.updatedAt) : 0;
    return aTime >= bTime ? a : b;
  }

  function mergeDocuments(localRaw, remoteRaw) {
    if (!isRecord(remoteRaw)) return normalize(localRaw);
    var local = normalize(localRaw);
    var remote = normalize(remoteRaw);
    var merged = copyRecord(remoteRaw);
    var localBy = {};
    var remoteBy = {};
    var numbers = {};
    local.weeks.forEach(function (row) { localBy[row.n] = row; numbers[row.n] = true; });
    remote.weeks.forEach(function (row) { remoteBy[row.n] = row; numbers[row.n] = true; });
    merged.app = "year-review";
    merged.version = 2;
    merged.year = YEAR;
    merged.updatedAt = newerAuto(local, remote).updatedAt;
    merged.weeks = Object.keys(numbers).map(Number).sort(function (a, b) { return a - b; }).map(function (n) {
      var a = localBy[n];
      var b = remoteBy[n];
      if (!a) return b;
      if (!b) return a;
      if (a.source === "dong" && b.source !== "dong") return a;
      if (b.source === "dong" && a.source !== "dong") return b;
      if (a.source === "dong" && b.source === "dong") return newerAuto(a, b);
      return newerAuto(a, b);
    });
    if (!Array.isArray(merged.doMore)) merged.doMore = local.doMoreStored.slice();
    if (!Array.isArray(merged.doLess)) merged.doLess = local.doLessStored.slice();
    if (!isRecord(merged.experiment)) merged.experiment = copyRecord(local.experiment);
    return normalize(merged);
  }

  function serialize(state, stamp) {
    var out = copyRecord(state);
    var now = validTimestamp(stamp) ? stamp : lisbonNow();
    delete out.doMoreStored;
    delete out.doLessStored;
    out.app = "year-review";
    out.version = 2;
    out.year = YEAR;
    out.updatedAt = now;
    out.weeks = state.weeks.map(function (week, index) {
      var row = copyRecord(week);
      row.n = index + 1;
      row.mark = normalizeMark(row.mark);
      row.note = typeof row.note === "string" ? row.note.slice(0, 4000) : "";
      row.source = row.source === "dong" ? "dong" : "auto";
      row.updatedAt = validTimestamp(row.updatedAt) ? row.updatedAt : now;
      row.signals = emptySignals(row.signals);
      row.goalChecks = emptyGoalChecks(row.goalChecks);
      return row;
    });
    out.doMore = state.doMoreStored.slice();
    out.doLess = state.doLessStored.slice();
    out.experiment = normalizeExperiment(state.experiment);
    return out;
  }

  function prepareSave(state, latestRaw, stamp) {
    var merged = mergeDocuments(serialize(state, stamp), latestRaw || {});
    Object.keys(state._dirtyWeeks).forEach(function (n) {
      merged.weeks[+n - 1] = normalizeWeek(state.weeks[+n - 1], +n, stamp, true);
    });
    ["doMore", "doLess"].forEach(function (key) {
      if (!state._dirtyLists[key]) return;
      merged[key + "Stored"] = state[key + "Stored"].slice();
      merged[key] = state[key].slice();
    });
    if (state._experimentDirty) merged.experiment = normalizeExperiment(state.experiment);
    return serialize(merged, stamp);
  }

  function goalDots(checks) {
    return GOALS.map(function (goal) {
      var status = checks && (checks[goal] === "pass" || checks[goal] === "fail") ? checks[goal] : null;
      return {
        goal: goal,
        label: GOAL_LABELS[goal],
        status: status,
        className: "yr-goal-dot yr-goal-dot--" + (status || "empty"),
        ariaLabel: GOAL_LABELS[goal] + ": " + (status || "no data"),
      };
    });
  }

  function signalText(signals) {
    var bits = [];
    if (signals && typeof signals.moodAvg === "number") bits.push("Mood " + signals.moodAvg + " avg");
    if (signals && typeof signals.energyAvg === "number") bits.push("Energy " + signals.energyAvg + " avg");
    if (signals && typeof signals.trainingSessions === "number") bits.push(signals.trainingSessions + " training session" + (signals.trainingSessions === 1 ? "" : "s"));
    if (signals && typeof signals.thesisHours === "number") bits.push(signals.thesisHours + " thesis hour" + (signals.thesisHours === 1 ? "" : "s"));
    if (signals && typeof signals.thesisCommits === "number") bits.push(signals.thesisCommits + " thesis commit" + (signals.thesisCommits === 1 ? "" : "s"));
    if (signals && typeof signals.appsSubmitted === "number") bits.push(signals.appsSubmitted + " application" + (signals.appsSubmitted === 1 ? "" : "s"));
    return bits.join(" · ") || "No signals yet";
  }

  function summary(state) {
    var plus = 0;
    var minus = 0;
    state.weeks.forEach(function (week) {
      if (week.mark === "+") plus += 1;
      if (week.mark === "-") minus += 1;
    });
    return { plus: plus, minus: minus, blank: WEEK_COUNT - plus - minus };
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function cache(data) {
    try {
      if (root.localStorage) root.localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch (ignore) {}
  }

  function boot() {
    var review = document.getElementById("review");
    var grid = document.getElementById("weeks");
    var state = normalize(null);
    var selected = currentWeek();
    var saving = false;
    if (!review || !grid || review.getAttribute("data-ready") === "1") return;
    review.setAttribute("data-ready", "1");

    function status(text) {
      var node = document.getElementById("sync-status");
      if (node) node.textContent = text;
    }

    function renderDots(host, checks) {
      if (!host) return;
      host.textContent = "";
      goalDots(checks).forEach(function (dot) {
        var item = el("span", "yr-goal");
        var mark = el("span", dot.className);
        mark.setAttribute("role", "img");
        mark.setAttribute("aria-label", dot.ariaLabel);
        item.appendChild(mark);
        item.appendChild(el("span", "yr-goal-label", dot.label));
        host.appendChild(item);
      });
    }

    function renderThisWeek() {
      var n = currentWeek();
      var week = state.weeks[n - 1];
      document.getElementById("this-week-span").textContent = "Week " + n + " · " + weekSpan(n).label;
      document.getElementById("this-week-mark").textContent = week.mark || "·";
      document.getElementById("this-week-mark").setAttribute("data-mark", week.mark || "blank");
      document.getElementById("this-week-note").textContent = noteText(week.note) || "Not reviewed yet";
      renderDots(document.getElementById("this-week-goals"), week.goalChecks);
    }

    function renderGrid() {
      var now = currentWeek();
      grid.textContent = "";
      state.weeks.forEach(function (week) {
        var button = el("button", "yr-week-cell", week.mark || "·");
        button.type = "button";
        button.setAttribute("data-week", week.n);
        button.setAttribute("data-mark", week.mark || "blank");
        button.setAttribute("aria-label", "Week " + week.n + ", " + weekSpan(week.n).label + ", " +
          (week.mark === "+" ? "plus" : week.mark === "-" ? "minus" : "not reviewed"));
        if (week.n === now) button.classList.add("is-current");
        grid.appendChild(button);
      });
    }

    function renderLists() {
      ["doMore", "doLess"].forEach(function (key) {
        var host = document.getElementById(key === "doMore" ? "do-more" : "do-less");
        host.textContent = "";
        if (!state[key].length) host.appendChild(el("li", "yr-list-empty", "Nothing yet"));
        state[key].forEach(function (line) { host.appendChild(el("li", "", line)); });
      });
    }

    function renderExperiment() {
      var exp = state.experiment;
      var item = exp.item || state.doMore[0] || "";
      var goal = exp.goal || suggestedGoal(state, currentWeek());
      var active = !!exp.start;
      document.getElementById("exp-item").textContent = item || "Add a Do more item first";
      document.getElementById("exp-meta").textContent = active
        ? "Started " + formatDay(exp.start) + (exp.goal ? " · " + GOAL_LABELS[exp.goal] : "")
        : (goal ? "For " + GOAL_LABELS[goal] : "Choose the goal it serves");
      document.getElementById("exp-start").hidden = active;
      document.getElementById("exp-start").disabled = !item || !goal;
      document.getElementById("exp-verdicts").hidden = !active || !experimentReady(exp);
      GOALS.forEach(function (name) {
        var button = document.querySelector('[data-exp-goal="' + name + '"]');
        if (button) button.setAttribute("aria-pressed", goal === name ? "true" : "false");
      });
      document.querySelectorAll("[data-verdict]").forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-verdict") === exp.verdict ? "true" : "false");
      });
    }

    function paint() {
      renderThisWeek();
      renderGrid();
      renderLists();
      renderExperiment();
    }

    function openSheet(n) {
      var week = state.weeks[n - 1];
      var sheet = document.getElementById("week-sheet");
      var jobs = document.getElementById("sheet-jobs");
      selected = n;
      document.getElementById("sheet-title").textContent = "Week " + n;
      document.getElementById("sheet-span").textContent = weekSpan(n).label;
      document.getElementById("sheet-mark").textContent = week.mark || "·";
      document.getElementById("sheet-mark").setAttribute("data-mark", week.mark || "blank");
      document.getElementById("sheet-note").textContent = noteText(week.note) || "Not reviewed yet";
      document.getElementById("sheet-source").textContent = week.source === "dong" ? "edited by you" : "auto";
      document.getElementById("sheet-signals").textContent = signalText(week.signals);
      renderDots(document.getElementById("sheet-goals"), week.goalChecks);
      jobs.textContent = "";
      week.signals.crewJobs.forEach(function (job) { jobs.appendChild(el("li", "", job.title)); });
      jobs.hidden = !week.signals.crewJobs.length;
      document.getElementById("override-form").hidden = true;
      document.getElementById("sheet-reset").hidden = week.source !== "dong";
      sheet.hidden = false;
      sheet.setAttribute("aria-hidden", "false");
      document.body.classList.add("yr-sheet-open");
      document.getElementById("sheet-close").focus();
    }

    function closeSheet() {
      var sheet = document.getElementById("week-sheet");
      sheet.hidden = true;
      sheet.setAttribute("aria-hidden", "true");
      document.body.classList.remove("yr-sheet-open");
    }

    function showOverride() {
      var week = state.weeks[selected - 1];
      var form = document.getElementById("override-form");
      form.hidden = false;
      document.getElementById("override-note").value = week.note;
      document.querySelectorAll("[data-override-mark]").forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-override-mark") === week.mark ? "true" : "false");
      });
      form.setAttribute("data-mark", week.mark);
      document.getElementById("override-note").focus();
    }

    function save(done) {
      var cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
      var stamp = lisbonNow();
      if (saving || !cfg || !root.GhSync || typeof root.GhSync.updateJson !== "function") {
        status(cfg ? "Saving…" : "Saved on this device only.");
        cache(serialize(state, stamp));
        if (done) done(false);
        return;
      }
      saving = true;
      status("Saving…");
      root.GhSync.updateJson(cfg, "year-review", function (latest) {
        return prepareSave(state, latest, stamp);
      }).then(function (payload) {
        state = normalize(payload);
        cache(payload);
        saving = false;
        status("Up to date");
        paint();
        if (done) done(true);
      }).catch(function () {
        saving = false;
        status("Couldn’t save. Try again.");
        if (done) done(false);
      });
    }

    document.addEventListener("click", function (event) {
      var target = event.target.closest && event.target.closest("button, [data-week], [data-edit-list]");
      if (!target) return;
      if (target.hasAttribute("data-week")) return openSheet(+target.getAttribute("data-week"));
      if (target.id === "sheet-close" || target.id === "sheet-backdrop") return closeSheet();
      if (target.id === "sheet-override") return showOverride();
      if (target.hasAttribute("data-override-mark")) {
        document.getElementById("override-form").setAttribute("data-mark", target.getAttribute("data-override-mark"));
        document.querySelectorAll("[data-override-mark]").forEach(function (button) {
          button.setAttribute("aria-pressed", button === target ? "true" : "false");
        });
        return;
      }
      if (target.id === "override-save") {
        state = overrideWeek(state, selected, document.getElementById("override-form").getAttribute("data-mark"),
          document.getElementById("override-note").value);
        paint();
        openSheet(selected);
        return save();
      }
      if (target.id === "sheet-reset") {
        state = resetWeek(state, selected);
        paint();
        openSheet(selected);
        return save();
      }
      if (target.hasAttribute("data-edit-list")) {
        var key = target.getAttribute("data-edit-list");
        document.getElementById("list-editor").hidden = false;
        document.getElementById("list-editor").setAttribute("data-list", key);
        document.getElementById("list-editor-title").textContent = key === "doMore" ? "Edit Do more" : "Edit Do less";
        document.getElementById("list-editor-value").value = state[key].join("\n");
        document.getElementById("list-editor-value").focus();
        return;
      }
      if (target.id === "list-editor-cancel") {
        document.getElementById("list-editor").hidden = true;
        return;
      }
      if (target.id === "list-editor-save") {
        var editor = document.getElementById("list-editor");
        var listKey = editor.getAttribute("data-list");
        state = setLists(state, listKey, document.getElementById("list-editor-value").value.split(/\n/));
        editor.hidden = true;
        paint();
        return save();
      }
      if (target.id === "use-week-notes") {
        state = resetLists(state);
        paint();
        return save();
      }
      if (target.hasAttribute("data-exp-goal")) {
        state = setExperiment(state, { goal: target.getAttribute("data-exp-goal") });
        renderExperiment();
        return;
      }
      if (target.id === "exp-start") {
        state = startExperiment(state, lisbonDay(), currentWeek());
        paint();
        return save();
      }
      if (target.hasAttribute("data-verdict")) {
        state = setExperiment(state, { verdict: target.getAttribute("data-verdict") });
        paint();
        return save();
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !document.getElementById("week-sheet").hidden) closeSheet();
    });

    paint();
    review.hidden = false;
    var cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
    if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") {
      status("Sync is off on this device");
      try {
        var cached = root.localStorage && root.localStorage.getItem(CACHE_KEY);
        if (cached) state = normalize(JSON.parse(cached));
      } catch (ignore) {}
      paint();
      return;
    }
    status("Loading…");
    root.GhSync.fetchJson(cfg, "year-review").then(function (data) {
      state = normalize(data);
      cache(serialize(state, state.updatedAt));
      paint();
      status(data ? "Up to date" : "Nothing saved yet");
    }, function () {
      status("Couldn’t load");
    });
  }

  var api = {
    YEAR: YEAR,
    WEEK_COUNT: WEEK_COUNT,
    GOALS: GOALS,
    CACHE_KEY: CACHE_KEY,
    weekSpan: weekSpan,
    currentWeek: currentWeek,
    lisbonDay: lisbonDay,
    lisbonNow: lisbonNow,
    emptyState: function () { return normalize(null); },
    normalize: normalize,
    serialize: serialize,
    mergeDocuments: mergeDocuments,
    prepareSave: prepareSave,
    overrideWeek: overrideWeek,
    resetWeek: resetWeek,
    setLists: setLists,
    resetLists: resetLists,
    derive: derive,
    setExperiment: setExperiment,
    startExperiment: startExperiment,
    experimentReady: experimentReady,
    suggestedGoal: suggestedGoal,
    goalDots: goalDots,
    signalText: signalText,
    summary: summary,
  };

  root.YearReview = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document !== "undefined" && document.getElementById) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
