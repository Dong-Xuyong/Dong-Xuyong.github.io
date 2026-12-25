(function (root) {
  "use strict";

  var YEAR = 2026;
  var WEEK_COUNT = 52;
  var GOALS = ["thesis", "training", "applications", "mood"];
  var GOAL_LABELS = { thesis: "Thesis", training: "Training", applications: "Applications", mood: "Mood" };
  var PILLARS = ["people", "places", "learning"];
  var PILLAR_LABELS = { people: "New People", places: "New Places", learning: "New Things Learned" };
  var GROWTH_KEYS = ["people", "places", "learned"];
  var GROWTH_LABELS = { people: "New People", places: "New Places", learned: "New Things Learned" };
  var GROWTH_EMPTY = {
    people: "No confirmed new people logged yet — add a line in your evening journal to track people, places & things learned",
    places: "No confirmed new places logged yet — add a line in your evening journal to track people, places & things learned",
    learned: "No confirmed new things logged yet — add a line in your evening journal to track people, places & things learned",
  };
  var GROWTH_DRAFT = "Draft / unconfirmed";
  var QUARTERS = [
    { q: 1, label: "Q1", range: "Jan–Mar", start: 1, end: 13 },
    { q: 2, label: "Q2", range: "Apr–Jun", start: 14, end: 26 },
    { q: 3, label: "Q3", range: "Jul–Sep", start: 27, end: 39 },
    { q: 4, label: "Q4", range: "Oct–Dec", start: 40, end: 52 },
  ];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var CACHE_KEY = "year-review-v2-cache";

  var PILLAR_PATTERNS = {
    people: /\b(met|meet|meeting|friend|friends|dinner|coffee|lunch|chat|conversation|conversations|mentor|family|date|community|networking|colleague|colleagues|peer|peers|panel|host|party|gala|hangout|call with|talked with|spoke with|people|person|jantar|caf[eé]|amigo|amigos|conversa|conversas|conheci|fam[ií]lia|pessoas|almo[cç]o)\b/i,
    places: /\b(visit|visited|visiting|trip|travel|travelled|traveled|explored|explore|city|town|hike|hiked|trail|beach|museum|library|restaurant|concert|festival|event|stadium|park|flight|train|roadtrip|weekend in|hall|porto|lisbon|lisboa|braga|famalic[aã]o|s[aã]o mamede|ger[eê]s|guimar[aã]es|coimbra|madrid|london|paris|viajei|visitei|cidade|praia|trilho|passeio|lugar|lugares)\b/i,
    learning: /\b(learn|learned|learning|book|books|read|reading|course|paper|thesis|skill|skills|study|studied|studying|mandarin|chinese|piano|aws|coding|code|research|podcast|breakthrough|insight|insights|workshop|practice|speaking|eval|evals|architecture|harness|shipped|built|experiment|aprendi|aprender|livro|livros|curso|tese|estudo|estudei|pr[aá]tica)\b/i,
  };
  var HEALTH_NOTE = /\b(gym|treino|training sessions?|training session|squat|protein|no training|ran \d|km run|\d+(?:\.\d+)?\s*km)\b/i;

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

  function quarterOf(n) {
    if (n <= 13) return QUARTERS[0];
    if (n <= 26) return QUARTERS[1];
    if (n <= 39) return QUARTERS[2];
    return QUARTERS[3];
  }

  function weekCode(n) {
    return YEAR + "-W" + (n < 10 ? "0" : "") + n;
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

  function sanitizePillars(raw) {
    var out = {};
    var hasAny = false;
    if (!isRecord(raw)) return null;
    PILLARS.forEach(function (key) {
      var val = raw[key];
      if (typeof val === "boolean") {
        if (val) {
          out[key] = true;
          hasAny = true;
        }
      } else if (typeof val === "string") {
        var clean = noteText(val).slice(0, 280);
        if (clean) {
          out[key] = clean;
          hasAny = true;
        }
      } else if (Array.isArray(val)) {
        var list = cleanList(val).slice(0, 10);
        if (list.length) {
          out[key] = list;
          hasAny = true;
        }
      }
    });
    return hasAny ? out : null;
  }

  function sanitizeMoments(raw) {
    var out = [];
    if (!Array.isArray(raw)) return null;
    raw.forEach(function (entry) {
      var pillar;
      var text;
      if (!isRecord(entry)) return;
      pillar = entry.pillar === "learned" ? "learning" : entry.pillar;
      if (PILLARS.indexOf(pillar) === -1) return;
      text = typeof entry.text === "string" ? noteText(entry.text).slice(0, 280) : "";
      if (!text) return;
      out.push({ pillar: pillar, text: text });
    });
    return out.length ? out : null;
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
    if (own(row, "pillars")) {
      var cleanP = sanitizePillars(row.pillars);
      if (cleanP) row.pillars = cleanP;
      else delete row.pillars;
    }
    if (own(row, "moments")) {
      var cleanM = sanitizeMoments(row.moments);
      if (cleanM) row.moments = cleanM;
      else delete row.moments;
    }
    return row;
  }

  function noteText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function isHealthNote(note) {
    var text = noteText(note);
    if (!text) return false;
    if (PILLAR_PATTERNS.people.test(text) || PILLAR_PATTERNS.places.test(text) || PILLAR_PATTERNS.learning.test(text)) {
      return false;
    }
    return HEALTH_NOTE.test(text) || /^(mood average \d)(, no training)?$/i.test(text);
  }

  function weekTouchesMonth(n, month) {
    var span = weekSpan(n);
    var start;
    var end;
    var cursor;
    if (!span || month === "all" || month == null || month === "") return true;
    month = +month;
    if (month < 1 || month > 12) return true;
    start = parseDay(span.start);
    end = parseDay(span.end);
    if (!start || !end) return false;
    cursor = new Date(start.getTime());
    while (cursor <= end) {
      if (cursor.getUTCMonth() + 1 === month) return true;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return false;
  }

  function weekNumberForDay(day) {
    var n;
    if (!parseDay(day)) return currentWeek();
    for (n = 1; n <= WEEK_COUNT; n++) {
      var span = weekSpan(n);
      if (day >= span.start && day <= span.end) return n;
    }
    return day < YEAR + "-01-01" ? 1 : WEEK_COUNT;
  }

  function makeId(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 8);
  }

  function sanitizeMilestone(raw, index) {
    var pillar;
    var text;
    var date;
    var week;
    var item;
    if (!isRecord(raw)) return null;
    pillar = raw.pillar === "learned" ? "learning" : raw.pillar;
    if (PILLARS.indexOf(pillar) === -1) return null;
    text = typeof raw.text === "string" ? noteText(raw.text).slice(0, 280) : "";
    if (!text && typeof raw.name === "string") text = noteText(raw.name).slice(0, 280);
    if (!text) return null;
    date = parseDay(raw.date) ? raw.date : "";
    week = typeof raw.week === "string" && weekSortKey(raw.week) != null ? raw.week.trim() : (date ? weekCode(weekNumberForDay(date)) : "");
    item = copyRecord(raw);
    item.id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : ("ms_" + (index + 1));
    item.pillar = pillar;
    item.text = text;
    item.date = date;
    item.week = week;
    item.createdAt = validTimestamp(raw.createdAt) ? raw.createdAt : "";
    item.source = raw.source === "dong" || raw.source === "auto" ? raw.source : "dong";
    return item;
  }

  function sanitizeMilestones(raw) {
    var out = [];
    var seen = {};
    if (!Array.isArray(raw)) return [];
    raw.forEach(function (entry, index) {
      var item = sanitizeMilestone(entry, index);
      if (!item || seen[item.id]) return;
      seen[item.id] = true;
      out.push(item);
    });
    return out;
  }

  function milestonesForWeek(milestones, n) {
    var code = weekCode(n);
    return (milestones || []).filter(function (item) {
      if (item.week && item.week === code) return true;
      if (item.date) return weekNumberForDay(item.date) === n;
      return false;
    });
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
      _milestonesDirty: { value: false, writable: true, enumerable: false },
      _hadMilestones: { value: false, writable: true, enumerable: false },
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
    state.milestones = sanitizeMilestones(source.milestones);
    state = addMeta(state);
    state._hadMilestones = Array.isArray(source.milestones);
    return state;
  }

  function cloneState(state) {
    var next = normalize(serialize(state, state.updatedAt));
    next._dirtyWeeks = copyRecord(state._dirtyWeeks);
    next._dirtyLists = copyRecord(state._dirtyLists);
    next._experimentDirty = state._experimentDirty;
    next._milestonesDirty = state._milestonesDirty;
    next._hadMilestones = state._hadMilestones;
    next.milestones = sanitizeMilestones(state.milestones);
    return next;
  }

  function refreshDerived(state) {
    if (!state.doMoreStored.length && !state._dirtyLists.doMore) state.doMore = derive(state.weeks, "+");
    if (!state.doLessStored.length && !state._dirtyLists.doLess) state.doLess = derive(state.weeks, "-");
    return state;
  }

  function overrideWeek(state, n, mark, note, stamp, extras) {
    var next;
    var row;
    if (!weekSpan(n)) return state;
    next = cloneState(state);
    row = next.weeks[n - 1];
    row.mark = normalizeMark(mark);
    row.note = typeof note === "string" ? note.slice(0, 4000) : "";
    row.source = "dong";
    row.updatedAt = validTimestamp(stamp) ? stamp : lisbonNow();
    if (isRecord(extras)) {
      if (own(extras, "pillars")) {
        var cleanP = sanitizePillars(extras.pillars);
        if (cleanP) row.pillars = cleanP;
        else delete row.pillars;
      }
      if (own(extras, "moments")) {
        var cleanM = sanitizeMoments(extras.moments);
        if (cleanM) row.moments = cleanM;
        else delete row.moments;
      }
    }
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

  function addMilestone(state, input, stamp) {
    var next;
    var item;
    var day;
    if (!isRecord(input)) return state;
    item = sanitizeMilestone({
      id: typeof input.id === "string" && input.id.trim() ? input.id.trim() : makeId("ms"),
      pillar: input.pillar,
      text: input.text,
      date: parseDay(input.date) ? input.date : lisbonDay(),
      createdAt: validTimestamp(stamp) ? stamp : lisbonNow(),
      source: "dong",
    }, (state.milestones || []).length);
    if (!item) return state;
    next = cloneState(state);
    next.milestones = (next.milestones || []).concat([item]);
    next._milestonesDirty = true;
    next._hadMilestones = true;
    day = item.date;
    if (day) item.week = weekCode(weekNumberForDay(day));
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
    merged.milestones = mergeMilestones(local.milestones, remote.milestones, isRecord(localRaw) && Array.isArray(localRaw.milestones), Array.isArray(remoteRaw.milestones));
    if (!merged.milestones) delete merged.milestones;
    return normalize(merged);
  }

  function mergeMilestones(localList, remoteList, localHad, remoteHad) {
    var byId = {};
    var order = [];
    function take(list) {
      (list || []).forEach(function (item) {
        if (!item || !item.id) return;
        if (!byId[item.id]) order.push(item.id);
        if (!byId[item.id] || (validTimestamp(item.createdAt) && (!validTimestamp(byId[item.id].createdAt) || Date.parse(item.createdAt) >= Date.parse(byId[item.id].createdAt)))) {
          byId[item.id] = item;
        }
      });
    }
    if (!localHad && !remoteHad) return null;
    take(remoteList);
    take(localList);
    return order.map(function (id) { return byId[id]; });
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
      if (own(row, "pillars")) {
        var cleanP = sanitizePillars(row.pillars);
        if (cleanP) row.pillars = cleanP;
        else delete row.pillars;
      }
      if (own(row, "moments")) {
        var cleanM = sanitizeMoments(row.moments);
        if (cleanM) row.moments = cleanM;
        else delete row.moments;
      }
      return row;
    });
    out.doMore = state.doMoreStored.slice();
    out.doLess = state.doLessStored.slice();
    out.experiment = normalizeExperiment(state.experiment);
    if (state._hadMilestones || (state.milestones && state.milestones.length)) {
      out.milestones = sanitizeMilestones(state.milestones);
    } else {
      delete out.milestones;
    }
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
    if (state._milestonesDirty) {
      merged.milestones = sanitizeMilestones(state.milestones);
      merged._hadMilestones = true;
    }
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

  function growthCount(value) {
    if (typeof value !== "number" || !isFinite(value) || value < 0) return 0;
    return value;
  }

  function growthPhrase(count, one, many) {
    return count + " " + (count === 1 ? one : many);
  }

  function weekSortKey(week) {
    var match = typeof week === "string" ? /^(\d{4})-W(\d{1,2})$/.exec(week) : null;
    if (!match) return null;
    return (+match[1]) * 100 + (+match[2]);
  }

  function growthItem(raw, index) {
    var name;
    var date;
    var draft;
    if (!isRecord(raw)) return null;
    name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) return null;
    date = parseDay(raw.date) ? raw.date : "";
    draft = raw.confirmed === false;
    return {
      name: name,
      date: date,
      dateLabel: date ? formatDay(date) : "",
      week: typeof raw.week === "string" ? raw.week.trim() : "",
      note: typeof raw.note === "string" ? raw.note.trim() : "",
      confirmed: raw.confirmed !== false,
      draft: draft,
      badge: draft ? GROWTH_DRAFT : "",
      order: index,
    };
  }

  function compareGrowthItems(a, b) {
    var aw = weekSortKey(a.week);
    var bw = weekSortKey(b.week);
    if (aw != null && bw != null && aw !== bw) return bw - aw;
    if (aw != null && bw == null) return -1;
    if (aw == null && bw != null) return 1;
    if (a.date !== b.date) {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date < b.date ? 1 : -1;
    }
    return a.order - b.order;
  }

  function groupGrowthItems(items) {
    var sorted = items.slice().sort(compareGrowthItems);
    var groups = [];
    var index = Object.create(null);
    sorted.forEach(function (item) {
      var key = item.week || "Undated";
      if (index[key] == null) {
        index[key] = groups.length;
        groups.push({ week: key, items: [] });
      }
      groups[index[key]].items.push(item);
    });
    return groups;
  }

  // Read-only view of the optional top-level growth log. Counts stay confirmed-only
  // (confirmed !== false). The raw object is left untouched so week saves can round-trip it.
  function growthModel(raw, options) {
    var showUnconfirmed = !!(options && options.showUnconfirmed);
    var missing = !isRecord(raw);
    var source = missing ? {} : raw;
    var categoriesRaw = isRecord(source.categories) ? source.categories : {};
    var weeklyRaw = isRecord(source.weekly) ? source.weekly : {};
    var unconfirmedTotal = 0;
    var weekly = [];
    var max = 0;
    var categories = GROWTH_KEYS.map(function (key) {
      var bucket = isRecord(categoriesRaw[key]) ? categoriesRaw[key] : {};
      var rawItems = Array.isArray(bucket.items) ? bucket.items : [];
      var confirmedItems = [];
      var draftItems = [];
      rawItems.forEach(function (item, index) {
        var row = growthItem(item, index);
        if (!row) return;
        if (row.confirmed) confirmedItems.push(row);
        else draftItems.push(row);
      });
      unconfirmedTotal += draftItems.length;
      return {
        key: key,
        label: GROWTH_LABELS[key],
        confirmedCount: confirmedItems.length,
        unconfirmedCount: draftItems.length,
        empty: confirmedItems.length === 0,
        emptyMessage: GROWTH_EMPTY[key],
        groups: groupGrowthItems(showUnconfirmed ? confirmedItems.concat(draftItems) : confirmedItems),
      };
    });
    Object.keys(weeklyRaw).forEach(function (week) {
      var sort = weekSortKey(week);
      var row;
      var people;
      var places;
      var learned;
      if (sort == null) return;
      row = isRecord(weeklyRaw[week]) ? weeklyRaw[week] : {};
      people = growthCount(row.people);
      places = growthCount(row.places);
      learned = growthCount(row.learned);
      weekly.push({
        week: week,
        sort: sort,
        people: people,
        places: places,
        learned: learned,
        total: people + places + learned,
      });
    });
    weekly.sort(function (a, b) {
      return a.sort - b.sort || (a.week < b.week ? -1 : a.week > b.week ? 1 : 0);
    });
    weekly.forEach(function (row) { if (row.total > max) max = row.total; });
    weekly.forEach(function (row) {
      var match = /^(\d{4})-W(\d{1,2})$/.exec(row.week);
      var num = match[2];
      if (num.length < 2) num = "0" + num;
      row.weekLabel = "W" + num;
      row.height = max > 0 ? Math.round((row.total / max) * 100) : 0;
      row.ariaLabel = row.week + ": " +
        growthPhrase(row.people, "person", "people") + ", " +
        growthPhrase(row.places, "place", "places") + ", " +
        growthPhrase(row.learned, "thing learned", "things learned");
      row.segments = GROWTH_KEYS.map(function (key) {
        return { key: key, count: row[key], share: row.total ? row[key] / row.total : 0 };
      });
      delete row.sort;
    });
    return {
      missing: missing,
      notes: !missing && typeof source.notes === "string" ? source.notes.trim() : "",
      unconfirmedTotal: unconfirmedTotal,
      showUnconfirmed: showUnconfirmed,
      toggleLabel: unconfirmedTotal
        ? (showUnconfirmed ? "Hide unconfirmed" : "Show unconfirmed (" + unconfirmedTotal + ")")
        : "",
      weeklyMax: max,
      weekly: weekly,
      stripLabel: weekly.map(function (row) { return row.ariaLabel; }).join(". "),
      categories: categories,
    };
  }

  function growthByWeek(growthRaw) {
    var byWeek = Object.create(null);
    var model = growthModel(growthRaw);
    var mapKey = { people: "people", places: "places", learned: "learning" };
    if (model.missing) return byWeek;
    model.categories.forEach(function (cat) {
      var pillar = mapKey[cat.key];
      cat.groups.forEach(function (group) {
        var key = weekSortKey(group.week);
        if (key == null) return;
        var num = key % 100;
        if (!byWeek[num]) byWeek[num] = { people: [], places: [], learning: [] };
        group.items.forEach(function (item) {
          byWeek[num][pillar].push({
            pillar: pillar,
            text: item.name + (item.note ? " — " + item.note : ""),
            fromGrowth: true,
          });
        });
      });
    });
    model.weekly.forEach(function (row) {
      var key = weekSortKey(row.week);
      if (key == null) return;
      var num = key % 100;
      if (!byWeek[num]) byWeek[num] = { people: [], places: [], learning: [] };
      if (row.people > 0 && !byWeek[num].people.length) byWeek[num].peopleCount = row.people;
      if (row.places > 0 && !byWeek[num].places.length) byWeek[num].placesCount = row.places;
      if (row.learned > 0 && !byWeek[num].learning.length) byWeek[num].learningCount = row.learned;
    });
    return byWeek;
  }

  function classifyWeekPillars(week, growthRaw, milestones) {
    var flags = { people: false, places: false, learning: false };
    var moments = [];
    var seenMoment = {};
    var text = week && typeof week.note === "string" ? noteText(week.note) : "";
    var weekGrowth = growthRaw ? growthByWeek(growthRaw)[week && week.n] : null;
    var weekMilestones = milestonesForWeek(milestones, week && week.n);

    function pushMoment(pillar, label) {
      var clean = noteText(label);
      var key = pillar + ":" + clean.toLocaleLowerCase();
      if (!clean || seenMoment[key]) return;
      seenMoment[key] = true;
      moments.push({ pillar: pillar, text: clean });
    }

    if (week && isRecord(week.pillars)) {
      PILLARS.forEach(function (pillar) {
        var val = week.pillars[pillar];
        if (val === true) flags[pillar] = true;
        else if (typeof val === "string" && noteText(val)) {
          flags[pillar] = true;
          pushMoment(pillar, val);
        } else if (Array.isArray(val) && val.length) {
          flags[pillar] = true;
          val.forEach(function (item) { pushMoment(pillar, item); });
        }
      });
    }

    if (week && Array.isArray(week.moments)) {
      week.moments.forEach(function (entry) {
        if (!isRecord(entry)) return;
        var pillar = entry.pillar === "learned" ? "learning" : entry.pillar;
        if (PILLARS.indexOf(pillar) === -1) return;
        flags[pillar] = true;
        if (typeof entry.text === "string") pushMoment(pillar, entry.text);
      });
    }

    if (weekGrowth) {
      PILLARS.forEach(function (pillar) {
        if (weekGrowth[pillar] && weekGrowth[pillar].length) {
          flags[pillar] = true;
          weekGrowth[pillar].forEach(function (item) { pushMoment(pillar, item.text); });
        } else if (weekGrowth[pillar + "Count"] > 0) {
          flags[pillar] = true;
        }
      });
    }

    weekMilestones.forEach(function (item) {
      flags[item.pillar] = true;
      pushMoment(item.pillar, item.text);
    });

    if (text) {
      PILLARS.forEach(function (pillar) {
        if (!flags[pillar] && PILLAR_PATTERNS[pillar].test(text)) flags[pillar] = true;
      });
    }

    var tags = PILLARS.filter(function (pillar) { return flags[pillar]; });
    return {
      people: flags.people,
      places: flags.places,
      learning: flags.learning,
      tags: tags,
      moments: moments,
    };
  }

  function weekMatchesFilter(week, filter, growthRaw, milestones, month) {
    if (!weekTouchesMonth(week && week.n, month)) return false;
    if (!filter || filter === "all") return true;
    if (filter === "+" || filter === "-") return week.mark === filter;
    if (PILLARS.indexOf(filter) !== -1) {
      return !!classifyWeekPillars(week, growthRaw, milestones)[filter];
    }
    return true;
  }

  function filterWeeks(weeks, filter, growthRaw, milestones, month) {
    return (weeks || []).filter(function (week) {
      return weekMatchesFilter(week, filter, growthRaw, milestones, month);
    });
  }

  function peopleSummary(raw) {
    var people = 0;
    var interactions = 0;
    var met = 0;
    if (!isRecord(raw)) return { present: false, people: 0, interactions: 0, met: 0 };
    (Array.isArray(raw.people) ? raw.people : []).forEach(function (person) {
      if (!isRecord(person) || person.deleted === true) return;
      people += 1;
      if (parseDay(person.metOn) && String(person.metOn).slice(0, 4) === String(YEAR)) met += 1;
    });
    (Array.isArray(raw.interactions) ? raw.interactions : []).forEach(function (row) {
      if (!isRecord(row) || row.deleted === true) return;
      if (parseDay(row.date) && String(row.date).slice(0, 4) === String(YEAR)) interactions += 1;
    });
    return { present: true, people: people, interactions: interactions, met: met };
  }

  function placesSummary(raw) {
    var items = [];
    var count = 0;
    function take(list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (item) {
        if (!isRecord(item) || item.deleted === true || item.confirmed === false) return;
        if (item.date && parseDay(item.date) && String(item.date).slice(0, 4) !== String(YEAR)) return;
        if (typeof item.name === "string" && noteText(item.name)) count += 1;
        else if (typeof item.title === "string" && noteText(item.title)) count += 1;
        else if (typeof item.place === "string" && noteText(item.place)) count += 1;
      });
    }
    if (!isRecord(raw)) return { present: false, places: 0 };
    take(raw.places);
    take(raw.items);
    take(raw.visits);
    if (isRecord(raw.categories) && isRecord(raw.categories.places)) take(raw.categories.places.items);
    items = count;
    return { present: true, places: items };
  }

  function weekReflection(week, growthRaw, milestones) {
    var info = classifyWeekPillars(week, growthRaw, milestones);
    var note = noteText(week && week.note);
    var healthOnly = isHealthNote(note);
    var growthBits = info.moments.map(function (item) { return item.text; });
    var reflection;
    if (growthBits.length) reflection = growthBits.slice(0, 3).join(" · ");
    else if (note && !healthOnly) reflection = note;
    else if (week && week.mark === "+") reflection = "A good week. Log who you met, somewhere new, or something you learned.";
    else if (week && week.mark === "-") reflection = "A hard week. Capture one personal-development moment if you can.";
    else reflection = "Not reviewed yet — log a person, a place, or something learned.";
    return {
      reflection: reflection,
      note: note,
      showNote: !!(note && (healthOnly || (growthBits.length && note !== reflection))),
      noteLabel: healthOnly ? "Health signal" : "Week note",
      healthOnly: healthOnly,
      info: info,
    };
  }

  function growthStory(state, nowWeek, extras) {
    var cur = nowWeek || currentWeek();
    var q = quarterOf(cur);
    var stats = summary(state);
    var gModel = growthModel(state.growth);
    var milestones = state.milestones || [];
    var peopleExt = extras && extras.people ? extras.people : peopleSummary(null);
    var placesExt = extras && extras.places ? extras.places : placesSummary(null);
    var confirmed = {
      people: gModel.categories[0].confirmedCount,
      places: gModel.categories[1].confirmedCount,
      learning: gModel.categories[2].confirmedCount,
    };
    var weekCounts = { people: 0, places: 0, learning: 0 };
    var momentCounts = { people: 0, places: 0, learning: 0 };
    var milestoneCounts = { people: 0, places: 0, learning: 0 };
    var qPlus = 0;
    var qReviewed = 0;
    var qPillars = { people: 0, places: 0, learning: 0 };
    var latestQuarterHighlight = null;
    var reviewed = 0;

    milestones.forEach(function (item) {
      if (milestoneCounts[item.pillar] != null) milestoneCounts[item.pillar] += 1;
    });

    state.weeks.forEach(function (week) {
      var info = classifyWeekPillars(week, state.growth, milestones);
      var view = weekReflection(week, state.growth, milestones);
      var hasContent = !!(week.mark || noteText(week.note) || info.tags.length);
      if (week.mark || noteText(week.note)) reviewed += 1;
      PILLARS.forEach(function (pillar) {
        if (info[pillar]) weekCounts[pillar] += 1;
      });
      info.moments.forEach(function (m) {
        momentCounts[m.pillar] += 1;
      });
      if (week.n >= q.start && week.n <= q.end) {
        if (week.mark || noteText(week.note)) qReviewed += 1;
        if (week.mark === "+") qPlus += 1;
        PILLARS.forEach(function (pillar) {
          if (info[pillar]) qPillars[pillar] += 1;
        });
        if (info.moments.length || (noteText(week.note) && !view.healthOnly)) {
          latestQuarterHighlight = {
            n: week.n,
            span: weekSpan(week.n).label,
            note: info.moments.length ? info.moments[0].text : noteText(week.note),
            tags: info.tags,
          };
        }
      }
    });

    var totals = {
      people: Math.max(confirmed.people, momentCounts.people, weekCounts.people, milestoneCounts.people, peopleExt.met || 0),
      places: Math.max(confirmed.places, momentCounts.places, weekCounts.places, milestoneCounts.places, placesExt.places || 0),
      learning: Math.max(confirmed.learning, momentCounts.learning, weekCounts.learning, milestoneCounts.learning),
    };

    var reflection;
    if (latestQuarterHighlight) {
      reflection = "Latest in " + q.label + " (W" + latestQuarterHighlight.n + ", " + latestQuarterHighlight.span + "): " + latestQuarterHighlight.note;
    } else {
      reflection = q.label + " (" + q.range + ") is open — log who you met, somewhere new you visited, or something you learned this week.";
    }

    return {
      plus: stats.plus,
      minus: stats.minus,
      reviewed: reviewed,
      totals: totals,
      weekCounts: weekCounts,
      confirmed: confirmed,
      milestoneCounts: milestoneCounts,
      peopleExternal: peopleExt,
      placesExternal: placesExt,
      quarter: {
        q: q.q,
        label: q.label,
        range: q.range,
        start: q.start,
        end: q.end,
        plus: qPlus,
        reviewed: qReviewed,
        pillars: qPillars,
        reflection: reflection,
      },
    };
  }

  function demoDocument() {
    var stamp = "2026-12-20T18:30:00+00:00";
    return {
      app: "year-review",
      version: 2,
      year: YEAR,
      updatedAt: stamp,
      weeks: [
        {
          n: 6,
          mark: "+",
          note: "Dinner with two new engineering friends in Porto and finished reading a systems book.",
          source: "dong",
          updatedAt: stamp,
          pillars: { people: "Dinner with Tomás & Inês", places: "Ribeira bookshop", learning: "Distributed eval design" },
          signals: { moodAvg: 4.3, energyAvg: 4.0, trainingSessions: 3, thesisHours: 14, thesisCommits: 6, appsSubmitted: 2, crewJobs: [] },
          goalChecks: { thesis: "pass", training: "pass", applications: "pass", mood: "pass" },
        },
        {
          n: 17,
          mark: "+",
          note: "First visit to the Braga city library — deep focus on thesis architecture.",
          source: "auto",
          updatedAt: stamp,
          signals: { moodAvg: 4.1, energyAvg: 3.9, trainingSessions: 2, thesisHours: 18, thesisCommits: 8, appsSubmitted: 1, crewJobs: [] },
          goalChecks: { thesis: "pass", training: "pass", applications: null, mood: "pass" },
        },
        {
          n: 30,
          mark: "+",
          note: "Started structured Mandarin tone practice and spoke with a mentor about career paths.",
          source: "auto",
          updatedAt: stamp,
          signals: { moodAvg: 4.0, energyAvg: 3.8, trainingSessions: 3, thesisHours: 12, thesisCommits: 4, appsSubmitted: 3, crewJobs: [] },
          goalChecks: { thesis: "pass", training: "pass", applications: "pass", mood: "pass" },
        },
        {
          n: 41,
          mark: "+",
          note: "Explored São Mamede trail and refereed an evening match in Famalicão.",
          source: "auto",
          updatedAt: stamp,
          signals: { moodAvg: 4.5, energyAvg: 4.2, trainingSessions: 3, thesisHours: 10, thesisCommits: 3, appsSubmitted: 1, crewJobs: [] },
          goalChecks: { thesis: "pass", training: "pass", applications: null, mood: "pass" },
        },
        {
          n: 46,
          mark: "-",
          note: "Stayed indoors all week catching up on admin; low energy and skipped social plans.",
          source: "dong",
          updatedAt: stamp,
          signals: { moodAvg: 2.8, energyAvg: 2.6, trainingSessions: 1, thesisHours: 6, thesisCommits: 1, appsSubmitted: 0, crewJobs: [] },
          goalChecks: { thesis: "fail", training: "fail", applications: "fail", mood: "fail" },
        },
        {
          n: 51,
          mark: "+",
          note: "Met two alumni founders for coffee in Lisbon and learned practical agent eval workflows.",
          source: "dong",
          updatedAt: stamp,
          pillars: { people: "Coffee with two alumni founders", places: "Príncipe Real, Lisbon", learning: "Agent eval workflows" },
          signals: { moodAvg: 4.6, energyAvg: 4.3, trainingSessions: 3, thesisHours: 15, thesisCommits: 7, appsSubmitted: 2, crewJobs: [] },
          goalChecks: { thesis: "pass", training: "pass", applications: "pass", mood: "pass" },
        },
      ],
      doMore: [
        "Say yes to coffee or dinner with someone new each week",
        "Explore one new neighbourhood, trail, or library",
        "Write one concrete takeaway from what I studied",
      ],
      doLess: [
        "Staying indoors all week without seeing friends",
        "Late-night scrolling before sleep",
      ],
      experiment: {
        item: "Reach out to one new person every Wednesday",
        start: "2026-12-09",
        verdict: null,
        goal: "mood",
      },
      milestones: [
        { id: "ms_demo1", pillar: "learning", text: "Finished a systems reading sprint", date: "2026-02-08", week: "2026-W06", createdAt: stamp, source: "dong" },
      ],
      growth: {
        updatedAt: stamp,
        source: "auto",
        notes: "Only confirmed items are counted.",
        categories: {
          people: {
            label: "New people met",
            items: [
              { date: "2026-02-07", week: "2026-W06", name: "Tomás & Inês", note: "Dinner in Porto", confirmed: true },
              { date: "2026-07-22", week: "2026-W30", name: "Miguel (mentor)", note: "Career conversation", confirmed: true },
              { date: "2026-12-18", week: "2026-W51", name: "Sofia & Rui", note: "Alumni founders coffee in Lisbon", confirmed: true },
            ],
          },
          places: {
            label: "New places visited",
            items: [
              { date: "2026-04-22", week: "2026-W17", name: "Braga City Library", note: "First study session", confirmed: true },
              { date: "2026-10-05", week: "2026-W41", name: "São Mamede", note: "10 km trail loop", confirmed: true },
              { date: "2026-10-10", week: "2026-W41", name: "Famalicão", note: "Evening match", confirmed: true },
              { date: "2026-12-18", week: "2026-W51", name: "Príncipe Real", note: "Quiet afternoon walk", confirmed: true },
            ],
          },
          learned: {
            label: "New things learned",
            items: [
              { date: "2026-02-08", week: "2026-W06", name: "Distributed eval design", note: "Notes from systems reading", confirmed: true },
              { date: "2026-07-20", week: "2026-W30", name: "Mandarin tone pairs", note: "Daily speaking reps", confirmed: true },
              { date: "2026-12-19", week: "2026-W51", name: "Agent eval workflows", note: "Applied to side project", confirmed: true },
            ],
          },
        },
        weekly: {
          "2026-W06": { people: 1, places: 0, learned: 1 },
          "2026-W17": { people: 0, places: 1, learned: 0 },
          "2026-W30": { people: 1, places: 0, learned: 1 },
          "2026-W41": { people: 0, places: 2, learned: 0 },
          "2026-W51": { people: 1, places: 1, learned: 1 },
        },
      },
    };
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

  function isDemoSearch(search) {
    try {
      return new URLSearchParams(String(search || "")).get("demo") === "1";
    } catch (ignore) {
      return false;
    }
  }

  function boot() {
    var review = document.getElementById("review");
    var grid = document.getElementById("weeks");
    var state = normalize(null);
    var selected = currentWeek();
    var activeFilter = "all";
    var activeMonth = "all";
    var quickPillar = "people";
    var saving = false;
    var external = { people: peopleSummary(null), places: placesSummary(null) };
    var demoMode = isDemoSearch(root.location ? root.location.search : "");
    var view = root.location && (root.location.hash === "#growth" || /(?:^|[?&])view=growth(?:&|$)/.test(root.location.search || ""))
      ? "growth" : "weeks";
    var showUnconfirmed = false;
    var openCats = { people: true, places: true, learned: true };
    if (!review || !grid || review.getAttribute("data-ready") === "1") return;
    review.setAttribute("data-ready", "1");

    function status(text) {
      var node = document.getElementById("sync-status");
      if (node) node.textContent = text;
    }

    function isDesktopLayout() {
      return !!(root.matchMedia && root.matchMedia("(min-width: 960px)").matches);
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

    function renderPillarTags(host, info) {
      if (!host) return;
      host.textContent = "";
      info.tags.forEach(function (pillar) {
        var tag = el("span", "yr-pillar-tag yr-pillar-tag--" + pillar);
        var dot = el("i", "yr-pillar-dot yr-pillar-dot--" + pillar);
        dot.setAttribute("aria-hidden", "true");
        tag.appendChild(dot);
        tag.appendChild(document.createTextNode(PILLAR_LABELS[pillar]));
        host.appendChild(tag);
      });
    }

    function renderMomentsList(host, moments) {
      if (!host) return;
      host.textContent = "";
      host.hidden = !moments.length;
      moments.forEach(function (item) {
        var li = el("li", "yr-moment-item");
        li.appendChild(el("span", "yr-moment-badge yr-moment-badge--" + item.pillar, PILLAR_LABELS[item.pillar]));
        li.appendChild(el("span", "", item.text));
        host.appendChild(li);
      });
    }

    function renderStory() {
      var story = growthStory(state, currentWeek(), external);
      var support = document.getElementById("story-support");
      var extra = document.getElementById("story-external");
      var bits = [];
      document.getElementById("story-people-count").textContent = String(story.totals.people);
      document.getElementById("story-people-sub").textContent = growthPhrase(story.weekCounts.people, "week", "weeks");
      document.getElementById("story-places-count").textContent = String(story.totals.places);
      document.getElementById("story-places-sub").textContent = growthPhrase(story.weekCounts.places, "week", "weeks");
      document.getElementById("story-learning-count").textContent = String(story.totals.learning);
      document.getElementById("story-learning-sub").textContent = growthPhrase(story.weekCounts.learning, "week", "weeks");
      if (support) support.textContent = story.plus + " good weeks · " + story.reviewed + " of " + WEEK_COUNT + " reviewed";
      if (extra) {
        if (story.peopleExternal.present) bits.push(story.peopleExternal.met + " people met · " + story.peopleExternal.interactions + " conversations in People");
        if (story.placesExternal.present) bits.push(story.placesExternal.places + " places in Places");
        extra.hidden = !bits.length;
        extra.textContent = bits.join(" · ");
      }

      document.getElementById("quarter-badge").textContent = story.quarter.label + " · " + story.quarter.range;
      document.getElementById("quarter-label").textContent = story.quarter.label + " reflection · Weeks " + story.quarter.start + "–" + story.quarter.end;
      document.getElementById("quarter-summary").textContent =
        story.quarter.pillars.people + " people · " +
        story.quarter.pillars.places + " places · " +
        story.quarter.pillars.learning + " learning · " +
        story.quarter.plus + " good";
      document.getElementById("quarter-reflection").textContent = story.quarter.reflection;

      document.querySelectorAll("[data-story-filter]").forEach(function (btn) {
        btn.classList.toggle("is-active", btn.getAttribute("data-story-filter") === activeFilter);
      });
    }

    function renderFilters() {
      var counts = {
        all: filterWeeks(state.weeks, "all", state.growth, state.milestones, activeMonth).length,
        people: filterWeeks(state.weeks, "people", state.growth, state.milestones, activeMonth).length,
        places: filterWeeks(state.weeks, "places", state.growth, state.milestones, activeMonth).length,
        learning: filterWeeks(state.weeks, "learning", state.growth, state.milestones, activeMonth).length,
        "+": filterWeeks(state.weeks, "+", state.growth, state.milestones, activeMonth).length,
        "-": filterWeeks(state.weeks, "-", state.growth, state.milestones, activeMonth).length,
      };
      var labels = {
        all: "All",
        people: "New People",
        places: "New Places",
        learning: "New Things Learned",
        "+": "+ Good",
        "-": "− Hard",
      };
      document.querySelectorAll("#pillar-filters [data-filter]").forEach(function (btn) {
        var key = btn.getAttribute("data-filter");
        var on = key === activeFilter;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.textContent = "";
        btn.appendChild(document.createTextNode(labels[key] || key));
        if (key !== "all") {
          btn.appendChild(document.createTextNode(" "));
          btn.appendChild(el("span", "yr-chip-count tnum", String(counts[key])));
        }
      });
      document.querySelectorAll("#month-filters [data-month]").forEach(function (btn) {
        var key = btn.getAttribute("data-month");
        var on = key === String(activeMonth);
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      document.querySelectorAll("[data-quick-pillar]").forEach(function (btn) {
        btn.setAttribute("aria-pressed", btn.getAttribute("data-quick-pillar") === quickPillar ? "true" : "false");
      });
    }

    function renderSelectedDetail() {
      var now = currentWeek();
      var week = state.weeks[selected - 1];
      var span = weekSpan(selected);
      var q = quarterOf(selected);
      var view = weekReflection(week, state.growth, state.milestones);
      var info = view.info;
      var noteNode = document.getElementById("this-week-note");
      var jobs = document.getElementById("detail-jobs");
      document.getElementById("detail-context-pill").textContent = selected === now ? "This week" : "Selected week";
      document.getElementById("detail-current").hidden = selected === now;
      document.getElementById("detail-prev").disabled = selected <= 1;
      document.getElementById("detail-next").disabled = selected >= WEEK_COUNT;
      document.getElementById("detail-quarter").textContent = q.label + " · " + q.range;
      document.getElementById("this-week-span").textContent = "Week " + selected + " · " + span.label;
      document.getElementById("this-week-mark").textContent = week.mark || "·";
      document.getElementById("this-week-mark").setAttribute("data-mark", week.mark || "blank");
      document.getElementById("this-week-reflection").textContent = view.reflection;
      noteNode.hidden = !view.showNote;
      noteNode.textContent = view.showNote ? view.noteLabel + ": " + view.note : "";
      renderPillarTags(document.getElementById("detail-pillars"), info);
      renderMomentsList(document.getElementById("detail-moments"), info.moments);
      renderDots(document.getElementById("this-week-goals"), week.goalChecks);
      document.getElementById("detail-signals").textContent = signalText(week.signals);
      jobs.textContent = "";
      week.signals.crewJobs.forEach(function (job) { jobs.appendChild(el("li", "", job.title)); });
      jobs.hidden = !week.signals.crewJobs.length;
      document.getElementById("detail-source").textContent = week.source === "dong" ? "edited by you" : "auto";
    }

    function renderGrid() {
      var now = currentWeek();
      grid.textContent = "";
      QUARTERS.forEach(function (q) {
        var block = el("div", "yr-quarter-block");
        var head = el("div", "yr-quarter-row-head");
        var row = el("div", "yr-week-grid");
        var n;
        head.appendChild(el("span", "yr-quarter-title", q.label + " · " + q.range));
        head.appendChild(el("span", "yr-quarter-range tnum", "W" + q.start + "–W" + q.end));
        block.appendChild(head);
        for (n = q.start; n <= q.end; n++) {
          var week = state.weeks[n - 1];
          var info = classifyWeekPillars(week, state.growth, state.milestones);
          var matches = weekMatchesFilter(week, activeFilter, state.growth, state.milestones, activeMonth);
          var button = el("button", "yr-week-cell");
          var markEl = el("span", "", week.mark || "·");
          var dots = el("span", "yr-cell-dots");
          button.type = "button";
          button.setAttribute("data-week", week.n);
          button.setAttribute("data-mark", week.mark || "blank");
          button.setAttribute("aria-label", "Week " + week.n + ", " + weekSpan(week.n).label + ", " +
            (week.mark === "+" ? "plus" : week.mark === "-" ? "minus" : "not reviewed") +
            (info.tags.length ? ", " + info.tags.join(", ") : ""));
          if (week.n === now) button.classList.add("is-current");
          if (week.n === selected) button.classList.add("is-selected");
          if (activeFilter !== "all" && !matches) button.classList.add("is-dimmed");
          info.tags.forEach(function (pillar) {
            dots.appendChild(el("i", "yr-cell-dot yr-cell-dot--" + pillar));
          });
          button.appendChild(markEl);
          button.appendChild(dots);
          row.appendChild(button);
        }
        block.appendChild(row);
        grid.appendChild(block);
      });
    }

    function renderHighlights() {
      var host = document.getElementById("week-highlights");
      var badge = document.getElementById("highlights-count");
      var matches;
      if (!host) return;
      matches = state.weeks.filter(function (week) {
        var info = classifyWeekPillars(week, state.growth, state.milestones);
        var view = weekReflection(week, state.growth, state.milestones);
        var hasData = !!(week.mark || noteText(week.note) || info.tags.length);
        if (!hasData) return false;
        if (activeFilter === "all" && view.healthOnly && !info.tags.length) return weekMatchesFilter(week, activeFilter, state.growth, state.milestones, activeMonth);
        return weekMatchesFilter(week, activeFilter, state.growth, state.milestones, activeMonth);
      }).reverse();

      if (badge) badge.textContent = String(matches.length);
      host.textContent = "";

      if (!matches.length) {
        var empty = el("div", "yr-highlights-empty");
        empty.appendChild(el("p", "", activeFilter === "all"
          ? "No weekly notes logged yet. Tap any week on the map to add a note or log people, places, and learning."
          : "No weeks match this filter yet."));
        if (activeFilter !== "all") {
          var clearBtn = el("button", "ui-btn ui-btn-ghost", "Show all weeks");
          clearBtn.type = "button";
          clearBtn.setAttribute("data-filter", "all");
          empty.appendChild(clearBtn);
        }
        host.appendChild(empty);
        return;
      }

      matches.forEach(function (week) {
        var view = weekReflection(week, state.growth, state.milestones);
        var info = view.info;
        var row = el("button", "yr-highlight-row" + (week.n === selected ? " is-selected" : "") + (info.moments.length ? " is-milestone" : ""));
        var mark = el("span", "yr-highlight-mark", week.mark || "·");
        var body = el("div", "yr-highlight-body");
        var meta = el("div", "yr-highlight-meta tnum");
        var note = view.reflection;
        row.type = "button";
        row.setAttribute("data-highlight-week", week.n);
        mark.setAttribute("data-mark", week.mark || "blank");
        meta.appendChild(el("span", "", "W" + week.n + " · " + weekSpan(week.n).label));
        if (view.healthOnly) meta.appendChild(el("span", "yr-highlight-kind", "Health signal"));
        else if (info.moments.length) meta.appendChild(el("span", "yr-highlight-kind", "Growth"));
        body.appendChild(meta);
        body.appendChild(el("p", "yr-highlight-note", note));
        if (view.showNote) body.appendChild(el("p", "yr-week-note", view.noteLabel + ": " + view.note));
        if (info.tags.length) {
          var tags = el("div", "yr-pillar-tags");
          renderPillarTags(tags, info);
          body.appendChild(tags);
        }
        row.appendChild(mark);
        row.appendChild(body);
        host.appendChild(row);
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

    function applyView() {
      var growthOn = view === "growth";
      var growth = document.getElementById("growth");
      var weeksBtn = document.getElementById("view-weeks");
      var growthBtn = document.getElementById("view-growth");
      review.hidden = growthOn;
      if (growth) growth.hidden = !growthOn;
      if (weeksBtn) weeksBtn.setAttribute("aria-selected", growthOn ? "false" : "true");
      if (growthBtn) growthBtn.setAttribute("aria-selected", growthOn ? "true" : "false");
    }

    function setView(next) {
      var base;
      var url;
      var current;
      view = next === "growth" ? "growth" : "weeks";
      applyView();
      if (root.history && root.location) {
        base = root.location.pathname + root.location.search;
        url = base + (view === "growth" ? "#growth" : "");
        current = root.location.pathname + root.location.search + root.location.hash;
        if (current !== url) root.history.pushState({ yrView: view }, "", url);
      }
      if (root.scrollTo) root.scrollTo(0, 0);
    }

    function renderGrowthLists(model) {
      var host = document.getElementById("growth-lists");
      if (!host) return;
      host.textContent = "";
      model.categories.forEach(function (cat) {
        var section = el("section", "ui-card yr-card yr-growth-cat");
        var head = el("div", "yr-section-head");
        var visible = 0;
        var details;
        var summaryEl;
        section.id = "growth-cat-" + cat.key;
        head.appendChild(el("h2", "", cat.label));
        head.appendChild(el("span", "yr-growth-total", String(cat.confirmedCount)));
        section.appendChild(head);
        cat.groups.forEach(function (group) { visible += group.items.length; });
        if (!visible) {
          section.appendChild(el("p", "yr-growth-empty", cat.emptyMessage));
          host.appendChild(section);
          return;
        }
        details = document.createElement("details");
        details.className = "yr-growth-details";
        details.setAttribute("data-cat", cat.key);
        if (openCats[cat.key]) details.open = true;
        summaryEl = document.createElement("summary");
        summaryEl.textContent = visible === 1 ? "1 entry" : visible + " entries";
        details.appendChild(summaryEl);
        cat.groups.forEach(function (group) {
          var list = el("ul", "yr-growth-items");
          details.appendChild(el("h3", "yr-growth-week", group.week));
          group.items.forEach(function (item) {
            var li = el("li", item.draft ? "yr-growth-item is-draft" : "yr-growth-item");
            var name = el("p", "yr-growth-name", item.name);
            var meta = [];
            if (item.badge) name.appendChild(el("span", "yr-draft", item.badge));
            li.appendChild(name);
            if (item.dateLabel) meta.push(item.dateLabel);
            if (item.week) meta.push(item.week);
            if (meta.length) li.appendChild(el("p", "yr-growth-meta", meta.join(" · ")));
            if (item.note) li.appendChild(el("p", "yr-growth-note", item.note));
            list.appendChild(li);
          });
          details.appendChild(list);
        });
        section.appendChild(details);
        host.appendChild(section);
      });
    }

    function renderGrowth() {
      var cards = document.getElementById("growth-cards");
      var weeklyHost = document.getElementById("growth-weekly");
      var notes = document.getElementById("growth-notes");
      var toggle = document.getElementById("growth-unconfirmed");
      var model;
      if (!cards || !weeklyHost) return;
      model = growthModel(state.growth, { showUnconfirmed: showUnconfirmed });
      cards.textContent = "";
      model.categories.forEach(function (cat) {
        var button = el("button", "yr-growth-card");
        var count = el("strong", "", String(cat.confirmedCount));
        button.type = "button";
        button.setAttribute("data-growth-cat", cat.key);
        button.setAttribute("aria-label", cat.label + ", " + cat.confirmedCount + " confirmed");
        count.setAttribute("data-growth-count", cat.key);
        button.appendChild(count);
        button.appendChild(el("span", "", cat.label));
        cards.appendChild(button);
      });
      if (toggle) {
        toggle.hidden = !model.toggleLabel;
        toggle.setAttribute("aria-pressed", model.showUnconfirmed ? "true" : "false");
        toggle.textContent = model.toggleLabel;
      }
      weeklyHost.textContent = "";
      if (!model.weekly.length) {
        weeklyHost.appendChild(el("p", "yr-muted", "No weekly counts yet."));
      } else {
        var legend = el("div", "yr-growth-legend");
        var strip = el("div", "yr-growth-strip");
        weeklyHost.appendChild(el("p", "yr-eyebrow", "Confirmed per week"));
        GROWTH_KEYS.forEach(function (key) {
          var item = el("span", "");
          var swatch = el("i", "yr-growth-swatch yr-growth-swatch--" + key);
          swatch.setAttribute("aria-hidden", "true");
          item.appendChild(swatch);
          item.appendChild(document.createTextNode(GROWTH_LABELS[key]));
          legend.appendChild(item);
        });
        weeklyHost.appendChild(legend);
        strip.setAttribute("role", "img");
        strip.setAttribute("aria-label", model.stripLabel);
        model.weekly.forEach(function (week) {
          var col = el("div", "yr-growth-col");
          var plot = el("div", "yr-growth-plot");
          var stack = el("div", week.total ? "yr-growth-stack" : "yr-growth-stack is-empty");
          col.setAttribute("aria-hidden", "true");
          stack.style.height = (week.total ? Math.max(8, Math.round((week.height / 100) * 72)) : 3) + "px";
          if (week.total) {
            week.segments.forEach(function (seg) {
              var bar;
              if (!seg.count) return;
              bar = el("span", "yr-growth-seg yr-growth-seg--" + seg.key);
              bar.style.flexGrow = String(seg.count);
              bar.style.flexBasis = "0";
              stack.appendChild(bar);
            });
          }
          plot.appendChild(stack);
          col.appendChild(plot);
          col.appendChild(el("span", "yr-growth-tick", week.weekLabel));
          strip.appendChild(col);
        });
        weeklyHost.appendChild(strip);
      }
      if (notes) {
        notes.hidden = !model.notes;
        notes.textContent = model.notes;
      }
      renderGrowthLists(model);
    }

    function paint() {
      renderStory();
      renderFilters();
      renderGrid();
      renderHighlights();
      renderSelectedDetail();
      renderLists();
      renderExperiment();
      renderGrowth();
      applyView();
    }

    function openSheet(n, openFormImmediately) {
      var week = state.weeks[n - 1];
      var sheet = document.getElementById("week-sheet");
      var jobs = document.getElementById("sheet-jobs");
      var view = weekReflection(week, state.growth, state.milestones);
      var info = view.info;
      var sheetNote = document.getElementById("sheet-note");
      selected = n;
      renderGrid();
      renderHighlights();
      renderSelectedDetail();
      document.getElementById("sheet-title").textContent = "Week " + n;
      document.getElementById("sheet-span").textContent = quarterOf(n).label + " · " + weekSpan(n).label;
      document.getElementById("sheet-mark").textContent = week.mark || "·";
      document.getElementById("sheet-mark").setAttribute("data-mark", week.mark || "blank");
      document.getElementById("sheet-reflection").textContent = view.reflection;
      sheetNote.hidden = !view.showNote;
      sheetNote.textContent = view.showNote ? view.noteLabel + ": " + view.note : "";
      renderPillarTags(document.getElementById("sheet-pillars"), info);
      renderMomentsList(document.getElementById("sheet-moments"), info.moments);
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
      if (openFormImmediately) showOverride();
      else document.getElementById("sheet-close").focus();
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
      var pillars = isRecord(week.pillars) ? week.pillars : {};
      form.hidden = false;
      document.getElementById("override-note").value = week.note;
      document.querySelectorAll("[data-override-mark]").forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-override-mark") === week.mark ? "true" : "false");
      });
      form.setAttribute("data-mark", week.mark);
      PILLARS.forEach(function (pillar) {
        var btn = document.querySelector('[data-override-pillar="' + pillar + '"]');
        var input = document.getElementById("override-" + pillar);
        var val = pillars[pillar];
        var pressed = !!val;
        if (btn) btn.setAttribute("aria-pressed", pressed ? "true" : "false");
        if (input) input.value = typeof val === "string" ? val : (Array.isArray(val) ? val.join("; ") : "");
      });
      document.getElementById("override-note").focus();
    }

    function collectOverrideExtras() {
      var pillars = {};
      var hasAny = false;
      PILLARS.forEach(function (pillar) {
        var btn = document.querySelector('[data-override-pillar="' + pillar + '"]');
        var input = document.getElementById("override-" + pillar);
        var text = input ? noteText(input.value).slice(0, 280) : "";
        var pressed = btn && btn.getAttribute("aria-pressed") === "true";
        if (text) {
          pillars[pillar] = text;
          hasAny = true;
        } else if (pressed) {
          pillars[pillar] = true;
          hasAny = true;
        }
      });
      return { pillars: hasAny ? pillars : null };
    }

    function save(done) {
      var cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
      var stamp = lisbonNow();
      if (demoMode) {
        status("Preview mode");
        if (done) done(false);
        return;
      }
      if (saving || !cfg || !root.GhSync || typeof root.GhSync.updateJson !== "function") {
        status(cfg ? "Saving…" : "Saved locally");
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
        status("Couldn’t save");
        if (done) done(false);
      });
    }

    function selectWeek(n, preferSheetOnMobile) {
      if (!weekSpan(n)) return;
      selected = n;
      if (preferSheetOnMobile && !isDesktopLayout()) {
        openSheet(n, false);
        return;
      }
      renderGrid();
      renderHighlights();
      renderSelectedDetail();
    }

    document.addEventListener("click", function (event) {
      var target = event.target.closest && event.target.closest("button, [data-week], [data-highlight-week], [data-edit-list], [data-filter], [data-story-filter], [data-month], [data-quick-pillar]");
      var catKey;
      var catNode;
      if (!target) return;
      if (target.id === "view-weeks" || target.id === "view-growth") {
        setView(target.id === "view-growth" ? "growth" : "weeks");
        return;
      }
      if (target.id === "growth-unconfirmed") {
        showUnconfirmed = !showUnconfirmed;
        renderGrowth();
        return;
      }
      if (target.hasAttribute("data-growth-cat")) {
        catKey = target.getAttribute("data-growth-cat");
        openCats[catKey] = true;
        renderGrowth();
        catNode = document.getElementById("growth-cat-" + catKey);
        if (catNode && catNode.scrollIntoView) catNode.scrollIntoView({ block: "start" });
        return;
      }
      if (target.hasAttribute("data-story-filter")) {
        var nextStoryFilter = target.getAttribute("data-story-filter");
        activeFilter = activeFilter === nextStoryFilter ? "all" : nextStoryFilter;
        paint();
        return;
      }
      if (target.hasAttribute("data-filter")) {
        activeFilter = target.getAttribute("data-filter") || "all";
        paint();
        return;
      }
      if (target.hasAttribute("data-month")) {
        activeMonth = target.getAttribute("data-month") || "all";
        paint();
        return;
      }
      if (target.hasAttribute("data-quick-pillar")) {
        quickPillar = target.getAttribute("data-quick-pillar") || "people";
        renderFilters();
        return;
      }
      if (target.id === "quick-add-save") {
        var text = noteText(document.getElementById("quick-add-text").value);
        var dateInput = document.getElementById("quick-add-date");
        if (!text) {
          document.getElementById("quick-add-text").focus();
          return;
        }
        state = addMilestone(state, {
          pillar: quickPillar,
          text: text,
          date: dateInput && dateInput.value ? dateInput.value : lisbonDay(),
        });
        document.getElementById("quick-add-text").value = "";
        selected = weekNumberForDay(dateInput && dateInput.value ? dateInput.value : lisbonDay());
        paint();
        return save();
      }
      if (target.hasAttribute("data-week")) {
        selectWeek(+target.getAttribute("data-week"), true);
        return;
      }
      if (target.hasAttribute("data-highlight-week")) {
        selectWeek(+target.getAttribute("data-highlight-week"), true);
        return;
      }
      if (target.id === "detail-prev") {
        selectWeek(Math.max(1, selected - 1), false);
        return;
      }
      if (target.id === "detail-next") {
        selectWeek(Math.min(WEEK_COUNT, selected + 1), false);
        return;
      }
      if (target.id === "detail-current") {
        selectWeek(currentWeek(), false);
        return;
      }
      if (target.id === "detail-edit") {
        openSheet(selected, true);
        return;
      }
      if (target.id === "sheet-close" || target.id === "sheet-backdrop") return closeSheet();
      if (target.id === "sheet-override") return showOverride();
      if (target.hasAttribute("data-override-mark")) {
        document.getElementById("override-form").setAttribute("data-mark", target.getAttribute("data-override-mark"));
        document.querySelectorAll("[data-override-mark]").forEach(function (button) {
          button.setAttribute("aria-pressed", button === target ? "true" : "false");
        });
        return;
      }
      if (target.hasAttribute("data-override-pillar")) {
        var isOn = target.getAttribute("aria-pressed") === "true";
        target.setAttribute("aria-pressed", isOn ? "false" : "true");
        return;
      }
      if (target.id === "override-save") {
        state = overrideWeek(
          state,
          selected,
          document.getElementById("override-form").getAttribute("data-mark"),
          document.getElementById("override-note").value,
          null,
          collectOverrideExtras()
        );
        paint();
        openSheet(selected, false);
        return save();
      }
      if (target.id === "sheet-reset") {
        state = resetWeek(state, selected);
        paint();
        openSheet(selected, false);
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
      if (event.key === "Escape") {
        if (!document.getElementById("week-sheet").hidden) closeSheet();
        if (!document.getElementById("list-editor").hidden) document.getElementById("list-editor").hidden = true;
      }
    });

    var growthLists = document.getElementById("growth-lists");
    if (growthLists) {
      growthLists.addEventListener("toggle", function (event) {
        var key = event.target && event.target.getAttribute && event.target.getAttribute("data-cat");
        if (key) openCats[key] = !!event.target.open;
      }, true);
    }
    if (root.addEventListener) {
      root.addEventListener("popstate", function () {
        view = root.location && root.location.hash === "#growth" ? "growth" : "weeks";
        applyView();
      });
    }

    function fillQuickDate() {
      var input = document.getElementById("quick-add-date");
      if (input && !input.value) input.value = lisbonDay();
    }

    function loadExternal(cfg) {
      if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") return Promise.resolve();
      return Promise.all([
        root.GhSync.fetchJson(cfg, "people").then(function (data) {
          external.people = peopleSummary(data);
        }, function () {
          external.people = peopleSummary(null);
        }),
        root.GhSync.fetchJson(cfg, "places").then(function (data) {
          external.places = placesSummary(data);
        }, function () {
          external.places = placesSummary(null);
        }),
      ]).then(function () {}, function () {});
    }

    fillQuickDate();

    if (demoMode) {
      state = normalize(demoDocument());
      selected = 51;
      status("Preview mode");
      paint();
      return;
    }

    paint();
    if (view === "growth" && root.scrollTo) {
      root.scrollTo(0, 0);
      if (root.setTimeout) root.setTimeout(function () { root.scrollTo(0, 0); }, 0);
    }
    var cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
    if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") {
      status("Sync off");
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
      return loadExternal(cfg).then(function () {
        paint();
        status(data ? "Up to date" : "Nothing saved yet");
      });
    }, function () {
      status("Couldn’t load");
    });
  }

  var api = {
    YEAR: YEAR,
    WEEK_COUNT: WEEK_COUNT,
    GOALS: GOALS,
    PILLARS: PILLARS,
    QUARTERS: QUARTERS,
    CACHE_KEY: CACHE_KEY,
    weekSpan: weekSpan,
    weekCode: weekCode,
    quarterOf: quarterOf,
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
    addMilestone: addMilestone,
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
    growthModel: growthModel,
    classifyWeekPillars: classifyWeekPillars,
    weekMatchesFilter: weekMatchesFilter,
    filterWeeks: filterWeeks,
    growthStory: growthStory,
    weekReflection: weekReflection,
    isHealthNote: isHealthNote,
    weekTouchesMonth: weekTouchesMonth,
    peopleSummary: peopleSummary,
    placesSummary: placesSummary,
    demoDocument: demoDocument,
  };

  root.YearReview = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document !== "undefined" && document.getElementById) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
