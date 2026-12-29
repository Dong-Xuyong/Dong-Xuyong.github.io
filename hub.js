/**
 * Phone hub for dong-xuyong.github.io.
 * Today checks feed the app tiles.
 * The home does not paint a daily-goal Go banner or a Pendentes deadline list.
 */
(function (root) {
  "use strict";

  // Used only when journal.json has no usable habitDefs. Same ids as Journal.
  var DEFAULT_HABIT_IDS = [
    "thesis",
    "training",
    "food_logged",
    "weigh_in",
    "speaking",
    "sunlight",
    "protein_breakfast",
  ];

  var MORNING_FIELDS = [
    "mood",
    "energy",
    "feeling",
    "focus",
    "grateful",
    "makeGreat",
    "affirmation",
    "failureCost",
    "ifThen",
    "priorities",
  ];

  var EVENING_FIELDS = [
    "highlights",
    "better",
    "wins",
    "lesson",
    "chosenVsMomentum",
    "tomorrow",
  ];

  var LIST_FIELDS = { grateful: true, wins: true, tomorrow: true, priorities: true };

  function lisbonDay(date) {
    var fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return fmt.format(date);
  }

  // Some engines still report midnight as 24.
  function lisbonHour(date) {
    var fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Lisbon",
      hour: "2-digit",
      hourCycle: "h23",
    });
    var parts = fmt.formatToParts(date);
    var i;
    var hour = NaN;
    for (i = 0; i < parts.length; i++) {
      if (parts[i].type === "hour") hour = +parts[i].value;
    }
    if (hour === 24) return 0;
    return hour;
  }

  // 5–11 morning, 12–17 afternoon, otherwise evening. Hour is a Lisbon hour.
  function greeting(hour) {
    var h = hour;
    if (typeof h !== "number" || !isFinite(h)) h = lisbonHour(new Date());
    if (h === 24) h = 0;
    if (h >= 5 && h <= 11) return "Good morning";
    if (h >= 12 && h <= 17) return "Good afternoon";
    return "Good evening";
  }

  function todayKey(now) {
    return lisbonDay(now || new Date());
  }

  function todayLabel(now) {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Lisbon",
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(now || new Date());
  }

  function daysLeft(today, due) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
    var a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
    var b = Date.UTC(+due.slice(0, 4), +due.slice(5, 7) - 1, +due.slice(8, 10));
    return Math.round((b - a) / 86400000);
  }

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function textFilled(value) {
    return String(value == null ? "" : value).trim() !== "";
  }

  function listFilled(value) {
    if (Array.isArray(value)) {
      return value.some(function (line) {
        return textFilled(line);
      });
    }
    return textFilled(value);
  }

  function fieldFilled(key, value) {
    if (key === "mood" || key === "energy") {
      var score = typeof value === "number" ? value : typeof value === "string" && /^\d$/.test(value.trim()) ? +value : NaN;
      return score === 1 || score === 2 || score === 3 || score === 4 || score === 5;
    }
    if (LIST_FIELDS[key]) return listFilled(value);
    return textFilled(value);
  }

  function fieldsOf(entry) {
    if (!isRecord(entry)) return {};
    if (isRecord(entry.fields)) return entry.fields;
    return entry;
  }

  function dayEntry(file, today) {
    if (!isRecord(file) || !isRecord(file.entries)) return null;
    var entry = file.entries[today];
    return isRecord(entry) ? entry : null;
  }

  // journal.json quotes["YYYY-MM-DD"].text, and .author when that string
  // is set. Same file as Journal (Dong-Xuyong/journal). Today is the
  // Europe/Lisbon date from todayKey. A day with no quote yet keeps the
  // latest earlier quote, so the card stays filled until the new one is
  // published. Future dates are never shown. The card shows the whole quote
  // and author.
  var JOURNAL_CARD_EMPTY = "Journal · write today";

  function isDayKey(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  function quoteBody(quote) {
    if (!isRecord(quote) || typeof quote.text !== "string") return "";
    return quote.text.replace(/\s+/g, " ").trim();
  }

  function dayQuote(file, today) {
    var quotes;
    var keys;
    var i;
    var key;
    var best;
    if (!isRecord(file) || !isRecord(file.quotes)) return null;
    quotes = file.quotes;
    if (quoteBody(quotes[today])) return quotes[today];
    if (!isDayKey(today)) return null;
    keys = Object.keys(quotes);
    best = "";
    for (i = 0; i < keys.length; i++) {
      key = keys[i];
      if (!isDayKey(key) || key >= today) continue;
      if (!quoteBody(quotes[key])) continue;
      if (key > best) best = key;
    }
    return best ? quotes[best] : null;
  }

  function quoteOfDay(file, today) {
    return quoteBody(dayQuote(file, today));
  }

  function quoteAuthor(file, today) {
    var quote = dayQuote(file, today);
    var author;
    if (!quote) return "";
    author = quote.author;
    if (typeof author !== "string") author = quote.attribution;
    if (typeof author !== "string") return "";
    return author.replace(/\s+/g, " ").trim();
  }

  function journalCardText(file, today) {
    var text = quoteOfDay(file, today);
    var author;
    if (!text) return JOURNAL_CARD_EMPTY;
    author = quoteAuthor(file, today);
    if (!author) return text;
    if (text.toLowerCase().indexOf(author.toLowerCase()) !== -1) return text;
    return text + "\n— " + author;
  }

  function sectionFilled(entry, keys) {
    var fields = fieldsOf(entry);
    var i;
    for (i = 0; i < keys.length; i++) {
      if (fieldFilled(keys[i], fields[keys[i]])) return true;
    }
    return false;
  }

  function habitIds(file) {
    var raw = file && file.habitDefs;
    var out = [];
    var i;
    if (!Array.isArray(raw)) return DEFAULT_HABIT_IDS.slice();
    for (i = 0; i < raw.length; i++) {
      var item = raw[i];
      if (item && typeof item.id === "string" && item.id) out.push(item.id);
    }
    return out.length ? out : DEFAULT_HABIT_IDS.slice();
  }

  function habitsLeft(file, today) {
    var ids = habitIds(file);
    var entry = dayEntry(file, today);
    var habits = entry && isRecord(entry.habits) ? entry.habits : null;
    var left = 0;
    var i;
    var id;
    for (i = 0; i < ids.length; i++) {
      id = ids[i];
      if (id === "training" || id === "food_logged" || id === "speaking") continue;
      if (!habits || habits[id] !== true) left += 1;
    }
    return left;
  }

  function mealsLogged(file, today) {
    if (!isRecord(file) || !isRecord(file.days)) return false;
    var day = file.days[today];
    if (!isRecord(day)) return false;
    var meals = day.meals;
    var keys;
    var i;
    if (Array.isArray(meals)) return meals.some(Boolean);
    if (!isRecord(meals)) return false;
    keys = Object.keys(meals);
    for (i = 0; i < keys.length; i++) {
      var list = meals[keys[i]];
      if (Array.isArray(list) && list.length > 0) return true;
    }
    return false;
  }

  function trainingLogged(file, today) {
    if (!isRecord(file) || !isRecord(file.sessions)) return false;
    return isRecord(file.sessions[today]);
  }

  function dueDay(due) {
    var ms;
    var parsed;
    var day;
    if (typeof due === "number" && isFinite(due)) {
      ms = due > 0 && due < 1e12 ? due * 1000 : due;
      day = lisbonDay(new Date(ms));
      return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
    }
    if (typeof due === "string") {
      day = due.trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
      parsed = Date.parse(due);
      if (!isNaN(parsed)) return lisbonDay(new Date(parsed));
    }
    return null;
  }

  function dueOnOrBefore(due, today) {
    var day = dueDay(due);
    return !!day && day <= today;
  }

  function eachValue(collection, visit) {
    if (Array.isArray(collection)) {
      collection.forEach(visit);
      return true;
    }
    if (!isRecord(collection)) return false;
    Object.keys(collection).forEach(function (key) {
      visit(collection[key]);
    });
    return true;
  }

  function wikiDueCount(file, today) {
    var saw = false;
    var count = 0;
    if (!eachValue(file && file.cards, function (card) {
      if (!isRecord(card) || !Object.prototype.hasOwnProperty.call(card, "due")) return;
      saw = true;
      if (card.st === "known") return;
      var studied = (typeof card.reps === "number" && card.reps > 0) || card.st === "unknown";
      if (!studied) return;
      if (dueOnOrBefore(card.due, today)) count += 1;
    })) return null;
    return saw ? count : null;
  }

  function chineseDueCount(file, today) {
    var saw = false;
    var count = 0;
    if (!eachValue(file && file.srs, function (card) {
      if (!isRecord(card) || !Object.prototype.hasOwnProperty.call(card, "due")) return;
      saw = true;
      if (dueOnOrBefore(card.due, today)) count += 1;
    })) return null;
    return saw ? count : null;
  }

  function dayStamp(value) {
    if (typeof value !== "string") return "";
    var day = value.trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
  }

  function finiteNumber(value) {
    if (typeof value === "number" && isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && isFinite(+value)) return +value;
    return null;
  }

  // A calendar day stays as written. A timestamp is the Lisbon day it falls on.
  function practiceDay(value) {
    var trimmed;
    var parsed;
    if (typeof value === "number") return lisbonDayFromMs(value);
    if (typeof value !== "string") return "";
    trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{2}-\d{2}[T ]/.test(trimmed)) {
      parsed = Date.parse(trimmed);
      if (!isNaN(parsed)) return lisbonDay(new Date(parsed));
    }
    return dayStamp(trimmed);
  }

  // Legacy on-device check-in blob. Usopp does not use this key.
  function speakingDone(raw, today) {
    var parsed;
    var checkins;
    var i;
    if (raw == null || raw === "") return false;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return false;
    }
    if (!isRecord(parsed)) return false;
    checkins = Array.isArray(parsed.checkins) ? parsed.checkins : [];
    for (i = 0; i < checkins.length; i++) {
      if (practiceDay(checkins[i]) === today) return true;
    }
    return false;
  }

  // A bare array, or any list hanging off an object. Anything else is empty.
  function listsIn(file) {
    var out = [];
    var keys;
    var i;
    if (file == null || file === "") return out;
    if (typeof file === "string") {
      try {
        return listsIn(JSON.parse(file));
      } catch (e) {
        return out;
      }
    }
    if (Array.isArray(file)) {
      out.push(file);
      return out;
    }
    if (!isRecord(file)) return out;
    keys = Object.keys(file);
    for (i = 0; i < keys.length; i++) {
      if (Array.isArray(file[keys[i]])) out.push(file[keys[i]]);
    }
    return out;
  }

  // requireDone is reps.json: the row's date must match and done must be true.
  // index.json sessions count when date matches, even without a done flag.
  function listHasPractice(list, today, requireDone) {
    var i;
    var row;
    if (!Array.isArray(list)) return false;
    for (i = 0; i < list.length; i++) {
      row = list[i];
      if (!isRecord(row)) continue;
      if (practiceDay(row.date) !== today) continue;
      if (requireDone && row.done !== true) continue;
      return true;
    }
    return false;
  }

  function practiceListHas(file, today, requireDone) {
    var lists;
    var i;
    try {
      lists = listsIn(file);
    } catch (e) {
      return false;
    }
    for (i = 0; i < lists.length; i++) {
      if (listHasPractice(lists[i], today, requireDone)) return true;
    }
    return false;
  }

  function speakingHabitOn(sources, today) {
    var journalEntry;
    if (!sources || sources.journalError) return false;
    journalEntry = dayEntry(sources.journal, today);
    return !!(journalEntry && isRecord(journalEntry.habits) && journalEntry.habits.speaking === true);
  }

  // Usopp does not write practice into progress-sync. A Lisbon day is done
  // when any of these is true: localStorage speaking-done:YYYY-MM-DD === "1",
  // reps.json has that date with done true, or index.json has a session that day.
  function speakingLogged(sources, today) {
    if (!sources || typeof today !== "string") return false;
    try {
      if (sources.speakingMark === true) return true;
      if (practiceListHas(sources.speakingCatalog, today, false)) return true;
      if (practiceListHas(sources.speakingPractice, today, true)) return true;
    } catch (e) {
      return false;
    }
    return false;
  }

  function speakingStatus(sources, today) {
    var done = false;
    try {
      done = speakingHabitOn(sources, today) || speakingLogged(sources, today);
    } catch (e) {
      done = false;
    }
    return {
      done: done,
      label: "Speaking practice",
      href: "/audio-flashcards/#speak",
      badge: done ? "✓" : "open",
      action: done ? "✓" : "Go",
    };
  }

  // piano.json sessions are keyed by YYYY-MM-DD. A day is logged when minutes > 0.
  function pianoLogged(file, today) {
    var sessions;
    var session;
    var i;
    var minutes;
    if (!isRecord(file)) return false;
    sessions = file.sessions;
    session = null;
    if (Array.isArray(sessions)) {
      for (i = 0; i < sessions.length; i++) {
        if (isRecord(sessions[i]) && dayStamp(sessions[i].date) === today) session = sessions[i];
      }
    } else if (isRecord(sessions)) {
      session = sessions[today];
    } else {
      return false;
    }
    if (typeof session === "number") return session > 0;
    if (!isRecord(session)) return false;
    minutes = finiteNumber(session.minutes);
    return minutes != null && minutes > 0;
  }

  function item(id, badge, label, href) {
    return { id: id, badge: badge, label: label, href: href };
  }

  function gameTimeKey(time) {
    var match;
    var hour;
    if (typeof time !== "string") return "99:99";
    match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
    if (!match) return "99:99";
    hour = match[1].length === 1 ? "0" + match[1] : match[1];
    return hour + ":" + match[2];
  }

  function formatGameDate(date) {
    var parsed = new Date(date + "T12:00:00Z");
    if (isNaN(parsed.getTime())) return date;
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Lisbon",
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(parsed);
  }

  function gameBadge(days) {
    if (days === 0) return "today";
    if (days === 1) return "tomorrow";
    if (days > 1) return "in " + days + "d";
    return "";
  }

  // Games are upcoming when the Lisbon date is today or later. Next is the
  // soonest of those; null when none.
  function nextGameItem(file, today) {
    var games;
    var i;
    var future;
    var futureKey;
    var chosen;
    var day;
    var home;
    var away;
    var time;
    var days;
    var detail;
    var row;
    if (!isRecord(file) || !Array.isArray(file.games)) return null;
    games = file.games;
    future = null;
    futureKey = "";
    for (i = 0; i < games.length; i++) {
      var game = games[i];
      var key;
      if (!isRecord(game)) continue;
      day = dayStamp(game.date);
      if (!day) continue;
      if (day < today) continue;
      home = typeof game.home === "string" ? game.home.trim() : "";
      away = typeof game.away === "string" ? game.away.trim() : "";
      if (!home || !away) continue;
      key = day + "T" + gameTimeKey(game.time);
      if (!future || key < futureKey) {
        future = game;
        futureKey = key;
      }
    }
    chosen = future;
    if (!chosen) return null;
    day = dayStamp(chosen.date);
    home = chosen.home.trim();
    away = chosen.away.trim();
    time = typeof chosen.time === "string" ? chosen.time.trim() : "";
    days = daysLeft(today, day);
    detail = home + " x " + away + ", " + formatGameDate(day);
    if (time) detail += ", " + time;
    row = item("next-game", gameBadge(days), "Next game", "/referee-games/");
    row.detail = detail;
    return row;
  }

  var CARD_GOAL = 20;
  var TRAIN_TARGETS = { calories: 2050, protein: 150, carbs: 225, fat: 60 };
  var REST_TARGETS = { calories: 1650, protein: 150, carbs: 130, fat: 60 };

  function positiveNum(value) {
    var n = finiteNumber(value);
    return n != null && n > 0 ? n : 0;
  }

  function epochMs(value) {
    var n = finiteNumber(value);
    if (n == null) return null;
    if (n > 0 && n < 1e12) return n * 1000;
    return n;
  }

  function lisbonDayFromMs(value) {
    var ms = epochMs(value);
    if (ms == null) return "";
    return lisbonDay(new Date(ms));
  }

  function exerciseRole(name) {
    var n = String(name || "").toLowerCase();
    if (/\b(walk|walking)\b/.test(n)) return "walk";
    if (/\bmobility\b|\bstretch(?:ing)?\b/.test(n)) return "mobility";
    if (/\bwork(?:\s|-)?shift\b|\bshift\b/.test(n) || /\bwork\b/.test(n)) return "work";
    if (/\brun(?:ning)?\b|\bjog(?:ging)?\b/.test(n)) return "run";
    return "other";
  }

  function durationMinutes(entry) {
    var mins;
    if (!isRecord(entry)) return null;
    mins = finiteNumber(entry.durationMin);
    if (mins != null && mins > 0) return mins;
    mins = finiteNumber(entry.minutes);
    if (mins != null && mins > 0) return mins;
    return null;
  }

  function entryTrains(entry) {
    var minutes;
    if (!isRecord(entry)) return false;
    if (exerciseRole(entry.name || entry.type || "") !== "run") return false;
    minutes = durationMinutes(entry);
    return minutes != null && minutes >= 30;
  }

  function normalizeDayType(value) {
    var v;
    if (typeof value !== "string") return null;
    v = value.trim().toLowerCase();
    if (v === "training" || v === "active" || v === "train") return "training";
    if (v === "rest" || v === "rest-day" || v === "off") return "rest";
    return null;
  }

  function countSets(session) {
    var lifts;
    var n = 0;
    if (!isRecord(session) || !isRecord(session.lifts)) return 0;
    lifts = session.lifts;
    Object.keys(lifts).forEach(function (name) {
      if (Array.isArray(lifts[name])) n += lifts[name].length;
    });
    return n;
  }

  function hasStreetSession(session) {
    if (!isRecord(session)) return false;
    if (countSets(session) > 0) return true;
    if (positiveNum(session.liftKcal) > 0) return true;
    return Array.isArray(session.activities) && session.activities.length > 0;
  }

  function streetSession(file, today) {
    if (!isRecord(file) || !isRecord(file.sessions)) return null;
    return isRecord(file.sessions[today]) ? file.sessions[today] : null;
  }

  function inferDayType(day, session) {
    var list;
    var activities;
    var i;
    var activity;
    if (hasStreetSession(session)) return "training";
    list = day && Array.isArray(day.exercise) ? day.exercise : [];
    for (i = 0; i < list.length; i++) {
      if (entryTrains(list[i])) return "training";
    }
    activities = session && Array.isArray(session.activities) ? session.activities : [];
    for (i = 0; i < activities.length; i++) {
      activity = activities[i];
      if (!isRecord(activity)) continue;
      if (entryTrains({
        name: activity.type || activity.name,
        durationMin: activity.durationMin,
        minutes: activity.minutes,
      })) return "training";
    }
    return "rest";
  }

  // NutritionCore.resolveDayType: dayType wins, else a streetlifting session
  // or a run of 30 minutes or more. Anything else is a rest day.
  function resolveDayType(day, session) {
    var override = normalizeDayType(day && day.dayType);
    if (override) return override;
    return inferDayType(day, session);
  }

  function dayTargets(goals, type) {
    var g = isRecord(goals) ? goals : {};
    var rest = isRecord(g.restDay) ? g.restDay : {};
    var base = type === "rest" ? REST_TARGETS : TRAIN_TARGETS;
    var source = type === "rest" ? rest : g;
    return {
      calories: positiveNum(source.calories) || base.calories,
      protein: positiveNum(source.protein) || base.protein,
      carbs: positiveNum(source.carbs) || base.carbs,
      fat: positiveNum(source.fat) || base.fat,
    };
  }

  function nutritionDay(file, today) {
    if (!isRecord(file) || !isRecord(file.days)) return null;
    return isRecord(file.days[today]) ? file.days[today] : null;
  }

  function mealTotals(day) {
    var totals = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    var meals = day && day.meals;
    function addItem(entry) {
      if (!isRecord(entry)) return;
      totals.kcal += finiteNumber(entry.kcal) || 0;
      totals.protein += finiteNumber(entry.protein) || 0;
      totals.carbs += finiteNumber(entry.carbs) || 0;
      totals.fat += finiteNumber(entry.fat) || 0;
    }
    function addList(list) {
      var i;
      if (!Array.isArray(list)) return;
      for (i = 0; i < list.length; i++) addItem(list[i]);
    }
    if (Array.isArray(meals)) addList(meals);
    else if (isRecord(meals)) {
      Object.keys(meals).forEach(function (key) {
        addList(meals[key]);
      });
    }
    return totals;
  }

  function macroBit(letter, left) {
    var n = Math.round(left);
    if (n <= 0) return letter + " ✓";
    return letter + " " + n + "g";
  }

  // A missing file or a missing day counts as nothing eaten, so the row shows
  // the full targets. Once calories and every macro are met, the row is done.
  function foodLeftItem(nutrition, street, today) {
    var day = nutritionDay(nutrition, today);
    var type = resolveDayType(day, streetSession(street, today));
    var targets = dayTargets(isRecord(nutrition) ? nutrition.goals : null, type);
    var eaten = mealTotals(day);
    var leftCal = targets.calories - eaten.kcal;
    var leftP = targets.protein - eaten.protein;
    var leftC = targets.carbs - eaten.carbs;
    var leftF = targets.fat - eaten.fat;
    var row;
    if (Math.round(leftCal) <= 0 && Math.round(leftP) <= 0 && Math.round(leftC) <= 0 && Math.round(leftF) <= 0) {
      return null;
    }
    row = item("food", Math.max(0, Math.round(leftCal)) + " kcal", "Food left", "/health/nutrition/");
    row.detail = "Left: " + [macroBit("P", leftP), macroBit("C", leftC), macroBit("F", leftF)].join(" · ");
    return row;
  }

  // null reviewedToday means this file has no review timestamps and no review log.
  function cardQuota(due, reviewedToday) {
    if (due == null) return null;
    if (due <= 0) return 0;
    if (reviewedToday == null) return Math.min(due, CARD_GOAL);
    return Math.min(due, Math.max(0, CARD_GOAL - reviewedToday));
  }

  function cardTodoItem(id, name, left, href) {
    return item(id, String(left), name + ": " + left + " to do", href);
  }

  // wiki-flashcards.json analytics.events: { t, type: "review" }.
  // Count reviews whose timestamp falls on today in Europe/Lisbon.
  // Without that log, count cards whose last timestamp is today.
  // Returns null when neither is stored.
  function wikiReviewedToday(file, today) {
    var events = isRecord(file) && isRecord(file.analytics) ? file.analytics.events : null;
    var count = 0;
    var saw = false;
    var i;
    if (Array.isArray(events)) {
      for (i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!isRecord(ev) || ev.type !== "review") continue;
        if (lisbonDayFromMs(ev.t) === today) count += 1;
      }
      return count;
    }
    if (!eachValue(file && file.cards, function (card) {
      var last;
      if (!isRecord(card) || !Object.prototype.hasOwnProperty.call(card, "last")) return;
      last = epochMs(card.last);
      if (last == null) return;
      saw = true;
      if (lisbonDay(new Date(last)) === today) count += 1;
    })) return null;
    return saw ? count : null;
  }

  // wiki-insights-agent.json entries: { at, kind: "ingested" | "skipped" }.
  // Count ingested rows whose timestamp falls on today in Europe/Lisbon.
  function wikiIngestedToday(file, today) {
    var entries;
    var count = 0;
    var i;
    var row;
    var parsed;
    if (typeof today !== "string") return 0;
    entries = isRecord(file) ? file.entries : null;
    if (!Array.isArray(entries)) return 0;
    for (i = 0; i < entries.length; i++) {
      row = entries[i];
      if (!isRecord(row) || row.kind !== "ingested") continue;
      if (typeof row.at !== "string") continue;
      parsed = Date.parse(row.at.trim());
      if (isNaN(parsed)) continue;
      if (lisbonDay(new Date(parsed)) === today) count += 1;
    }
    return count;
  }

  // chinese-library.json journey.events: { date, type: "study", count }.
  // Sum today's study count. The app stores one rolling event per local date.
  // Without that log, count srs cards whose last timestamp is today in Lisbon.
  // Returns null when neither is stored.
  function chineseReviewedToday(file, today) {
    var events = isRecord(file) && isRecord(file.journey) ? file.journey.events : null;
    var count = 0;
    var saw = false;
    var i;
    if (Array.isArray(events)) {
      for (i = 0; i < events.length; i++) {
        var ev = events[i];
        var n;
        if (!isRecord(ev) || ev.type !== "study") continue;
        if (dayStamp(ev.date) !== today) continue;
        n = finiteNumber(ev.count);
        count += n != null && n > 0 ? n : 1;
      }
      return count;
    }
    if (!eachValue(file && file.srs, function (card) {
      var last;
      if (!isRecord(card) || !Object.prototype.hasOwnProperty.call(card, "last")) return;
      last = epochMs(card.last);
      if (last == null) return;
      saw = true;
      if (lisbonDay(new Date(last)) === today) count += 1;
    })) return null;
    return saw ? count : null;
  }

  /**
   * sources.journal / nutrition / streetlifting / wiki / chinese are parsed
   * JSON or null when the file is missing. A true *Error flag means that
   * read failed and the check must stay unknown.
   * speakingMark is localStorage speaking-done:YYYY-MM-DD === "1".
   * speakingCatalog is speaking-analysis data/index.json.
   * speakingPractice is speaking-analysis data/reps.json.
   * Practice is not stored in progress-sync. A missing log is not done.
   * piano is piano.json, or null when that file is missing.
   * referee is referee-games.json, or null when that file is missing.
   * Next game is omitted when the file is missing or nothing is upcoming.
   * Food left renders only after the first meal is logged.
   */
  function missingItems(sources, today, hour) {
    var items = [];
    var unknown = false;
    var wikiDue;
    var chineseDue;
    var wikiLeft;
    var chineseLeft;
    var food;
    var left;
    var next;
    var showEvening;
    var nutDay;
    var speech;
    showEvening = !(typeof hour === "number" && isFinite(hour)) || hour >= 18;
    if (sources.journalError) unknown = true;
    else {
      if (!sectionFilled(dayEntry(sources.journal, today), MORNING_FIELDS)) {
        items.push(item("morning", "open", "Morning journal", "/journal/#day/" + today));
      }
      if (showEvening && !sectionFilled(dayEntry(sources.journal, today), EVENING_FIELDS)) {
        items.push(item("evening", "open", "Evening journal", "/journal/#day/" + today));
      }
      left = habitsLeft(sources.journal, today);
      if (left > 0) {
        items.push(item("habits", String(left), "Habits not ticked", "/journal/#habits"));
      }
    }

    if (sources.nutritionError) unknown = true;
    else if (!mealsLogged(sources.nutrition, today)) {
      items.push(item("meals", "open", "Meals not logged", "/health/nutrition/#" + today));
    }

    if (!sources.nutritionError && mealsLogged(sources.nutrition, today)) {
      food = foodLeftItem(sources.nutrition, sources.streetlifting, today);
      if (food) items.push(food);
    }

    if (sources.streetError) unknown = true;
    else if (!trainingLogged(sources.streetlifting, today)) {
      nutDay = sources.nutritionError ? null : nutritionDay(sources.nutrition, today);
      if (!(nutDay && normalizeDayType(nutDay.dayType) === "rest")) {
        items.push(item("training", "open", "Training not logged", "/health/training/"));
      }
    }

    speech = speakingStatus(sources, today);
    if (!speech.done) {
      items.push(item("speaking", speech.badge, speech.label, speech.href));
    }

    if (sources.pianoError) unknown = true;
    else if (!pianoLogged(sources.piano, today)) {
      items.push(item("piano", "open", "Piano practice", "/piano/#/log"));
    }

    if (sources.wikiError) unknown = true;
    else {
      wikiDue = wikiDueCount(sources.wiki, today);
      wikiLeft = cardQuota(wikiDue, wikiReviewedToday(sources.wiki, today));
      if (wikiLeft > 0) {
        items.push(cardTodoItem("wiki", "Wiki cards", wikiLeft, "/wiki-flashcards/"));
      }
    }

    if (sources.chineseError) unknown = true;
    else {
      chineseDue = chineseDueCount(sources.chinese, today);
      chineseLeft = cardQuota(chineseDue, chineseReviewedToday(sources.chinese, today));
      if (chineseLeft > 0) {
        items.push(cardTodoItem("chinese", "Mandarin cards", chineseLeft, "/chinese-library/"));
      }
    }

    next = nextGameItem(sources.referee, today);
    if (next) items.push(next);

    return { items: items, unknown: unknown, speakingDone: speech.done };
  }

  var AREA_OF = {
    morning: "Journal",
    evening: "Journal",
    habits: "Journal",
    meals: "Health",
    food: "Health",
    training: "Health",
    wiki: "Study",
    chinese: "Mandarin",
    speaking: "Practice",
    piano: "Practice",
    "next-game": "Referee",
  };

  var AREA_ORDER = ["Journal", "Health", "Study", "Mandarin", "Practice", "Referee"];

  // Training and meals share Health. Speaking shares Career. Piano and the
  // mission groups keep their own marks; they are not palette areas.
  var ROW_VISUAL = {
    morning: { emoji: "📖", area: "journal" },
    evening: { emoji: "📖", area: "journal" },
    habits: { emoji: "📖", area: "journal" },
    meals: { emoji: "💚", area: "health" },
    food: { emoji: "💚", area: "health" },
    training: { emoji: "💚", area: "health" },
    wiki: { emoji: "📚", area: "study" },
    chinese: { emoji: "🏮", area: "mandarin" },
    speaking: { emoji: "💼", area: "career" },
    piano: { emoji: "🎹", area: "piano" },
    "next-game": { emoji: "⚽", area: "referee" },
  };

  function rowVisual(row) {
    var id = typeof row === "string" ? row : row && row.id;
    var area;
    if (id && ROW_VISUAL[id]) return ROW_VISUAL[id];
    area = row && typeof row.area === "string" ? row.area : "";
    if (area === "Admin") return { emoji: "📋", area: "admin" };
    if (area === "Crew") return { emoji: "⚓", area: "crew" };
    return null;
  }

  // Priority among today checks. The home does not paint a Go card from this
  // list; tiles still read the rows. Morning is eligible only before noon.
  // Evening joins from 18:00, matching missingItems. Wiki due is not in this list.
  var FOCUS_IDS = [
    "morning",
    "training",
    "meals",
    "chinese",
    "speaking",
    "piano",
    "habits",
    "evening",
    "food",
  ];

  var MISSION_AREAS = ["Admin", "Crew"];

  function groupByArea(rows, areaOf, order) {
    var buckets = {};
    var seen = order.slice();
    var out = [];
    if (!Array.isArray(rows)) return [];
    rows.forEach(function (row) {
      var area = areaOf(row);
      if (!area) return;
      if (!buckets[area]) buckets[area] = [];
      buckets[area].push(row);
      if (seen.indexOf(area) === -1) seen.push(area);
    });
    seen.forEach(function (area) {
      if (buckets[area] && buckets[area].length) out.push({ area: area, items: buckets[area] });
    });
    return out;
  }

  function groupItems(items) {
    return groupByArea(items, function (row) {
      if (!row || typeof row.id !== "string") return "";
      return AREA_OF[row.id] || "";
    }, AREA_ORDER);
  }

  function focusItem(items, hour) {
    var byId = {};
    var h = typeof hour === "number" && isFinite(hour) ? hour : null;
    var i;
    var id;
    if (!Array.isArray(items)) return null;
    for (i = 0; i < items.length; i++) {
      if (items[i] && typeof items[i].id === "string" && !byId[items[i].id]) byId[items[i].id] = items[i];
    }
    for (i = 0; i < FOCUS_IDS.length; i++) {
      id = FOCUS_IDS[i];
      if (!byId[id]) continue;
      if (id === "morning" && !(h != null && h < 12)) continue;
      if (id === "evening" && !(h == null || h >= 18)) continue;
      return byId[id];
    }
    return null;
  }

  // True when wiki cards are the only thing that would have filled the focus
  // card. The done card stays hidden; the count renders under Study instead.
  function hideDoneCard(items, hour) {
    var wiki;
    if (focusItem(items, hour)) return false;
    wiki = findItem(Array.isArray(items) ? items : [], "wiki");
    return !!wiki;
  }

  function groupMissions(rows) {
    return groupByArea(rows, function (row) {
      if (!row || typeof row.area !== "string") return "";
      return row.area;
    }, MISSION_AREAS);
  }

  function alertHeadline(area, count) {
    return area + " · " + count + " open";
  }

  // Count is every alert and mission row. Each area is named once, in the
  // same order as the groups, with that area's emoji.
  function bundleSummary(alerts, missions) {
    var alertRows = Array.isArray(alerts) ? alerts : [];
    var missionRows = Array.isArray(missions) ? missions : [];
    var parts = [];
    var n = alertRows.length + missionRows.length;
    function pushGroup(group) {
      var mark;
      var bit;
      if (!group || !group.area || !group.items || !group.items.length) return;
      mark = rowVisual(group.items[0]);
      bit = mark && mark.emoji ? mark.emoji + " " + group.area : group.area;
      parts.push(bit);
    }
    groupItems(alertRows).forEach(pushGroup);
    groupMissions(missionRows).forEach(pushGroup);
    if (!n) return "0 missing";
    if (!parts.length) return String(n) + " missing";
    return n + " missing · " + parts.join(", ");
  }

  // Drop the focus row. Wiki due stays, so it renders under Study.
  function rowsForAlerts(items, focusId) {
    var out = [];
    var i;
    if (!Array.isArray(items)) return out;
    for (i = 0; i < items.length; i++) {
      if (!items[i]) continue;
      if (focusId && items[i].id === focusId) continue;
      out.push(items[i]);
    }
    return out;
  }

  var ACTIVE_STAGES = { applied: true, screening: true, interview: true, offer: true };

  // Null when the career file is missing. saved and closed do not count.
  function careerActive(file) {
    var jobs;
    var n = 0;
    var i;
    var stage;
    if (!isRecord(file) || !Array.isArray(file.jobs)) return null;
    jobs = file.jobs;
    for (i = 0; i < jobs.length; i++) {
      if (!isRecord(jobs[i])) continue;
      stage = jobs[i].stage;
      if (typeof stage === "string" && ACTIVE_STAGES[stage]) n += 1;
    }
    return n;
  }

  function findItem(items, id) {
    var i;
    for (i = 0; i < items.length; i++) {
      if (items[i] && items[i].id === id) return items[i];
    }
    return null;
  }

  var TILE_FALLBACK = {
    music: "Library",
    speaking: "Practice",
    mandarin: "Cards",
    "wiki-insights": "Stories",
    study: "Cards",
    notes: "Today",
    health: "Training",
    "swipe-jobs": "Swipe",
    interview: "Drills",
    skills: "Levels",
    compass: "Focus",
    referee: "Matches",
    people: "Contacts",
    places: "New places",
    "life-admin": "Renewals & docs",
    books: "Books & notes",
    "thesis-sprint": "MEGSI sprints",
    closet: "Outfits",
  };

  var MUTED_TILES = {
    Library: true,
    Practice: true,
    Cards: true,
    Stories: true,
    Today: true,
    Training: true,
    Swipe: true,
    Drills: true,
    Levels: true,
    Focus: true,
    Matches: true,
    Contacts: true,
    "New places": true,
    "Renewals & docs": true,
    "Books & notes": true,
    "MEGSI sprints": true,
    Outfits: true,
  };

  function cleanTile(value, fallback) {
    var text = value == null ? "" : String(value).trim();
    if (!text || text === "—" || text === "-" || /^open$/i.test(text)) return fallback;
    return text;
  }

  function journalTile(sources, items) {
    var n = 0;
    var i;
    var id;
    if (!sources || sources.journalError) return "Journal";
    for (i = 0; i < items.length; i++) {
      id = items[i] && items[i].id;
      if (id === "morning" || id === "evening" || id === "habits") n += 1;
    }
    return n ? n + " left" : "✓";
  }

  function cardsTile(sources, items, id, errKey, today) {
    var file;
    var row;
    var due;
    var reviewed;
    var left;
    var fallback = "Cards";
    if (!sources || sources[errKey]) return fallback;
    row = findItem(items, id);
    if (row && row.badge) return String(row.badge) + " left";
    file = id === "wiki" ? sources.wiki : sources.chinese;
    due = id === "wiki" ? wikiDueCount(file, today) : chineseDueCount(file, today);
    reviewed = id === "wiki" ? wikiReviewedToday(file, today) : chineseReviewedToday(file, today);
    left = cardQuota(due, reviewed);
    if (left == null) return fallback;
    if (left === 0) return "✓";
    return String(left) + " left";
  }

  function plannedLiftName(file, today) {
    var programs;
    var keys;
    var i;
    var days;
    var d;
    var day;
    var best;
    var bestDate;
    var planned;
    if (!isRecord(file) || !isRecord(file.programs) || typeof today !== "string") return "";
    programs = file.programs;
    keys = Object.keys(programs);
    best = "";
    bestDate = "";
    for (i = 0; i < keys.length; i++) {
      days = isRecord(programs[keys[i]]) && Array.isArray(programs[keys[i]].days) ? programs[keys[i]].days : [];
      for (d = 0; d < days.length; d++) {
        day = days[d];
        if (!isRecord(day) || day.done) continue;
        planned = dayStamp(day.plannedDate);
        if (!planned || planned < today) continue;
        if (!bestDate || planned < bestDate) {
          bestDate = planned;
          best = keys[i] ? keys[i].charAt(0).toUpperCase() + keys[i].slice(1) : "";
        }
      }
    }
    if (!best) return "";
    if (bestDate === today) return best + " today";
    return "Next " + best.toLowerCase();
  }

  function healthTile(sources, items, today) {
    var food;
    var nutDay;
    var planned;
    if (!sources || (sources.nutritionError && sources.streetError)) return TILE_FALLBACK.health;
    food = findItem(items, "food");
    if (food && food.badge) return food.badge;
    if (!sources.streetError && trainingLogged(sources.streetlifting, today)) return "✓";
    nutDay = sources.nutritionError ? null : nutritionDay(sources.nutrition, today);
    if (nutDay && normalizeDayType(nutDay.dayType) === "rest") return "Rest day";
    planned = sources.streetError ? "" : plannedLiftName(sources.streetlifting, today);
    if (planned) return planned;
    if (findItem(items, "training")) return "Train today";
    if (sources.nutritionError || sources.streetError) return TILE_FALLBACK.health;
    return "✓";
  }

  function careerTile(sources) {
    var n;
    if (!sources || sources.careerError) return TILE_FALLBACK["swipe-jobs"];
    n = careerActive(sources.career);
    if (n == null) return TILE_FALLBACK["swipe-jobs"];
    return String(n) + " active";
  }

  function refereeTile(sources, today) {
    var next;
    var match;
    var games;
    var n = 0;
    var i;
    if (!sources || sources.refereeError) return TILE_FALLBACK.referee;
    next = nextGameItem(sources.referee, today);
    if (next && next.badge === "today") return "today";
    if (next && next.badge === "tomorrow") return "1d";
    match = next && next.badge ? /^in (\d+)d$/.exec(next.badge) : null;
    if (match) return match[1] + "d";
    games = isRecord(sources.referee) && Array.isArray(sources.referee.games) ? sources.referee.games : null;
    if (!games) return TILE_FALLBACK.referee;
    for (i = 0; i < games.length; i++) {
      if (isRecord(games[i])) n += 1;
    }
    return n ? n + " games" : TILE_FALLBACK.referee;
  }

  function wikiInsightsTile(sources, today) {
    if (!sources || sources.wikiInsightsError || !isRecord(sources.wikiInsights)) return TILE_FALLBACK["wiki-insights"];
    return wikiIngestedToday(sources.wikiInsights, today) + " today";
  }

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

  function musicFavorites(raw) {
    var added = {};
    var removed = {};
    var key;
    if (!isRecord(raw)) return { added: added, removed: removed };
    if (isRecord(raw.added)) {
      for (key in raw.added) {
        if (Object.prototype.hasOwnProperty.call(raw.added, key) && raw.added[key]) added[key] = true;
      }
    }
    if (isRecord(raw.removed)) {
      for (key in raw.removed) {
        if (Object.prototype.hasOwnProperty.call(raw.removed, key) && raw.removed[key]) removed[key] = true;
      }
    }
    return { added: added, removed: removed };
  }

  function musicFavoriteCount(catalog, favs) {
    var list = Array.isArray(catalog) ? catalog : [];
    var state = musicFavorites(favs);
    var n = 0;
    var i;
    var entry;
    for (i = 0; i < list.length; i++) {
      entry = list[i];
      if (!entry || !entry.id) continue;
      if (state.removed[entry.id]) continue;
      if (state.added[entry.id] || catalogLiked(entry)) n += 1;
    }
    return n;
  }

  function musicTile(sources) {
    var catalog;
    var tracks = 0;
    var favs;
    var liked;
    var i;
    if (!sources || sources.musicError) return TILE_FALLBACK.music;
    catalog = sources.music;
    if (!Array.isArray(catalog)) return TILE_FALLBACK.music;
    for (i = 0; i < catalog.length; i++) {
      if (catalog[i] && catalog[i].type === "track") tracks += 1;
    }
    if (!tracks) tracks = catalog.length;
    favs = sources.musicFavorites;
    liked = musicFavoriteCount(catalog, favs);
    if (liked > 0) return liked + " liked";
    if (tracks === 1) return "1 track";
    return tracks ? tracks + " tracks" : TILE_FALLBACK.music;
  }

  function speakingDates(sources) {
    var seen = {};
    var lists;
    var i;
    var j;
    var row;
    var day;
    function take(list) {
      if (!Array.isArray(list)) return;
      for (j = 0; j < list.length; j++) {
        row = list[j];
        day = isRecord(row) ? practiceDay(row.date) : practiceDay(row);
        if (day) seen[day] = true;
      }
    }
    try {
      lists = listsIn(sources && sources.speakingCatalog);
      for (i = 0; i < lists.length; i++) take(lists[i]);
      lists = listsIn(sources && sources.speakingPractice);
      for (i = 0; i < lists.length; i++) take(lists[i]);
    } catch (e) {}
    return seen;
  }

  function speakingStreak(sources, today) {
    var days = speakingDates(sources);
    var cursor = days[today] ? today : "";
    var n = 0;
    var bits;
    var utc;
    if (!cursor) {
      bits = String(today || "").split("-");
      if (bits.length === 3) {
        utc = new Date(Date.UTC(+bits[0], +bits[1] - 1, +bits[2]));
        utc.setUTCDate(utc.getUTCDate() - 1);
        cursor = utc.toISOString().slice(0, 10);
      }
    }
    while (cursor && days[cursor] && n < 400) {
      n += 1;
      bits = cursor.split("-");
      utc = new Date(Date.UTC(+bits[0], +bits[1] - 1, +bits[2]));
      utc.setUTCDate(utc.getUTCDate() - 1);
      cursor = utc.toISOString().slice(0, 10);
    }
    return n;
  }

  function speakingCardCount(file) {
    var decks;
    var n = 0;
    var i;
    if (!isRecord(file) || !Array.isArray(file.decks)) return 0;
    decks = file.decks;
    for (i = 0; i < decks.length; i++) {
      if (isRecord(decks[i]) && finiteNumber(decks[i].cardCount) > 0) n += finiteNumber(decks[i].cardCount);
    }
    return n;
  }

  function speakingTile(sources, today) {
    var dates;
    var streak;
    var cards;
    if (!sources) return TILE_FALLBACK.speaking;
    if (speakingLogged(sources, today) || speakingHabitOn(sources, today)) return "✓ today";
    dates = speakingDates(sources);
    if (dates[today]) return "Today's session";
    streak = speakingStreak(sources, today);
    if (streak > 0) return streak + " day streak";
    cards = speakingCardCount(sources.speakingCards);
    if (cards > 0) return cards + " cards";
    return TILE_FALLBACK.speaking;
  }

  function notesTaskCount(markdown) {
    var lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
    var total = 0;
    var done = 0;
    var i;
    var match;
    for (i = 0; i < lines.length; i++) {
      match = /^\s*(?:[*+-]|\d+[.)])\s+\[([ xX])\](?:\s+|$)/.exec(lines[i]);
      if (!match) continue;
      total += 1;
      if (match[1].toLowerCase() === "x") done += 1;
    }
    return { done: done, total: total, left: Math.max(0, total - done) };
  }

  function notesTile(sources, today) {
    var notes;
    var i;
    var note;
    var todayNotes = 0;
    var tasksLeft = 0;
    var stats;
    var stamp;
    if (!sources || sources.notesError || !isRecord(sources.notes) || !Array.isArray(sources.notes.notes)) {
      return TILE_FALLBACK.notes;
    }
    notes = sources.notes.notes;
    for (i = 0; i < notes.length; i++) {
      note = notes[i];
      if (!isRecord(note)) continue;
      stamp = typeof note.updatedAt === "string" ? practiceDay(note.updatedAt) : "";
      if (stamp === today) todayNotes += 1;
      stats = notesTaskCount(note.markdown);
      if (stamp === today || note.id === "hoje") tasksLeft += stats.left;
    }
    if (tasksLeft > 0) return tasksLeft + " tasks";
    if (todayNotes > 0) return todayNotes + " today";
    return notes.length ? notes.length + " notes" : TILE_FALLBACK.notes;
  }

  function decidedJobIds(state) {
    var map = {};
    var keys = ["saved", "applied", "skipped"];
    var i;
    var j;
    var list;
    if (!isRecord(state)) return map;
    for (i = 0; i < keys.length; i++) {
      list = Array.isArray(state[keys[i]]) ? state[keys[i]] : [];
      for (j = 0; j < list.length; j++) {
        if (list[j] && list[j].id != null) map[String(list[j].id)] = true;
      }
    }
    return map;
  }

  function jobsTile(sources) {
    var jobs;
    var decided;
    var n = 0;
    var i;
    var job;
    if (!sources || sources.jobsError) return TILE_FALLBACK["swipe-jobs"];
    jobs = isRecord(sources.jobsFeed) && Array.isArray(sources.jobsFeed.jobs) ? sources.jobsFeed.jobs : null;
    if (!jobs) return TILE_FALLBACK["swipe-jobs"];
    decided = decidedJobIds(sources.jobsState);
    for (i = 0; i < jobs.length; i++) {
      job = jobs[i];
      if (!isRecord(job) || job.id == null) continue;
      if (job.closed === true) continue;
      if (String(job.status || "").toLowerCase() === "submitted") continue;
      if (decided[String(job.id)]) continue;
      n += 1;
    }
    return n ? n + " new" : "Caught up";
  }

  function interviewTile(sources) {
    var stories;
    var drills;
    var ready = 0;
    var nDrills = 0;
    var i;
    var story;
    var fields;
    var f;
    var text;
    if (!sources || sources.interviewError || !isRecord(sources.interview)) return TILE_FALLBACK.interview;
    stories = Array.isArray(sources.interview.stories) ? sources.interview.stories : [];
    drills = Array.isArray(sources.interview.drills) ? sources.interview.drills : [];
    for (i = 0; i < stories.length; i++) {
      story = stories[i];
      if (!isRecord(story) || story.deleted === true) continue;
      fields = [story.title, story.situation, story.task, story.action, story.result];
      text = true;
      for (f = 0; f < fields.length; f++) {
        if (!textFilled(fields[f]) || /\[fill in\b/i.test(String(fields[f]))) text = false;
      }
      if (text && !/\[fill in\b/i.test(String(story.hook || ""))) ready += 1;
    }
    if (ready > 0) return ready + " stories";
    if (stories.length) return stories.length + " stories";
    for (i = 0; i < drills.length; i++) {
      if (isRecord(drills[i]) && drills[i].deleted !== true) nDrills += 1;
    }
    if (nDrills) return nDrills + " drills";
    return TILE_FALLBACK.interview;
  }

  function skillsTile(sources) {
    var skills;
    var scored = [];
    var active = 0;
    var i;
    var level;
    var avg;
    if (!sources || sources.skillsError || !isRecord(sources.skills) || !Array.isArray(sources.skills.skills)) {
      return TILE_FALLBACK.skills;
    }
    skills = sources.skills.skills;
    for (i = 0; i < skills.length; i++) {
      if (!isRecord(skills[i])) continue;
      level = finiteNumber(skills[i].level);
      if (level != null && level > 0) scored.push(level);
      if (skills[i].status === "ok") active += 1;
    }
    if (scored.length) {
      avg = scored.reduce(function (sum, n) { return sum + n; }, 0) / scored.length;
      return "Lv " + (Math.round(avg * 10) / 10);
    }
    if (active) return active + " active";
    return skills.length ? skills.length + " skills" : TILE_FALLBACK.skills;
  }

  function compassStreak(file, today) {
    var rows = isRecord(file) && Array.isArray(file.better) ? file.better : [];
    var days = {};
    var i;
    var day;
    var cursor;
    var n = 0;
    var bits;
    var utc;
    for (i = 0; i < rows.length; i++) {
      day = isRecord(rows[i]) ? dayStamp(rows[i].date || rows[i].day) : dayStamp(rows[i]);
      if (day) days[day] = true;
    }
    cursor = days[today] ? today : "";
    if (!cursor) {
      bits = String(today || "").split("-");
      if (bits.length === 3) {
        utc = new Date(Date.UTC(+bits[0], +bits[1] - 1, +bits[2]));
        utc.setUTCDate(utc.getUTCDate() - 1);
        cursor = utc.toISOString().slice(0, 10);
      }
    }
    while (cursor && days[cursor] && n < 400) {
      n += 1;
      bits = cursor.split("-");
      utc = new Date(Date.UTC(+bits[0], +bits[1] - 1, +bits[2]));
      utc.setUTCDate(utc.getUTCDate() - 1);
      cursor = utc.toISOString().slice(0, 10);
    }
    return n;
  }

  function compassTile(sources, today) {
    var file;
    var streak;
    var prompts = 0;
    var i;
    var weekly;
    if (!sources || sources.compassError || !isRecord(sources.compass)) return TILE_FALLBACK.compass;
    file = sources.compass;
    streak = compassStreak(file, today);
    if (streak > 0) return streak + " day streak";
    if (Array.isArray(file.speakingPrompts)) {
      for (i = 0; i < file.speakingPrompts.length; i++) {
        if (isRecord(file.speakingPrompts[i]) && file.speakingPrompts[i].active !== false) prompts += 1;
      }
    }
    if (prompts) return prompts + " queued";
    weekly = Array.isArray(file.weeklyPick) ? file.weeklyPick : Array.isArray(file.weekly) ? file.weekly : [];
    if (weekly.length) return "This week";
    return TILE_FALLBACK.compass;
  }

  function peopleDueCount(file, today) {
    var people;
    var i;
    var person;
    var last;
    var cadence;
    var days;
    var n = 0;
    if (!isRecord(file) || !Array.isArray(file.people)) return 0;
    people = file.people;
    for (i = 0; i < people.length; i++) {
      person = people[i];
      if (!isRecord(person) || person.deleted === true) continue;
      cadence = finiteNumber(person.cadenceDays);
      if (cadence == null || cadence <= 0) cadence = 21;
      last = dayStamp(person.lastTalked) || dayStamp(person.metOn);
      if (!last) {
        n += 1;
        continue;
      }
      days = daysLeft(last, today);
      if (days != null && days > cadence) n += 1;
    }
    return n;
  }

  function peopleTile(sources, today) {
    var people;
    var n = 0;
    var due;
    var i;
    if (!sources || sources.peopleError || !isRecord(sources.people) || !Array.isArray(sources.people.people)) {
      return TILE_FALLBACK.people;
    }
    people = sources.people.people;
    for (i = 0; i < people.length; i++) {
      if (isRecord(people[i]) && people[i].deleted !== true) n += 1;
    }
    due = peopleDueCount(sources.people, today);
    if (due > 0) return due + " due";
    return n + " contacts";
  }

  function placesTile(sources, today) {
    var places;
    var year;
    var total = 0;
    var thisYear = 0;
    var i;
    var place;
    var visited;
    if (!sources || sources.placesError || !isRecord(sources.places) || !Array.isArray(sources.places.places)) {
      return TILE_FALLBACK.places;
    }
    year = typeof today === "string" && today.length >= 4 ? today.slice(0, 4) : "";
    places = sources.places.places;
    for (i = 0; i < places.length; i++) {
      place = places[i];
      if (!isRecord(place) || place.deleted === true) continue;
      visited = dayStamp(place.visitedOn);
      if (!visited) continue;
      total += 1;
      if (year && visited.slice(0, 4) === year) thisYear += 1;
    }
    if (thisYear > 0) return thisYear + " this year";
    if (total > 0) return total + " places";
    return TILE_FALLBACK.places;
  }

  function lifeAdminBucket(item, today) {
    var days;
    if (!isRecord(item) || item.deleted === true) return "";
    if (item.status === "completed" && item.recurrence === "none") return "completed";
    days = daysLeft(today, dayStamp(item.dueDate));
    if (days == null) return "upcoming";
    if (days < 0) return "overdue";
    if (days <= 14) return "dueSoon";
    return "upcoming";
  }

  function lifeAdminTile(sources, today) {
    var items;
    var overdue = 0;
    var dueSoon = 0;
    var n = 0;
    var i;
    var bucket;
    if (!sources || sources.lifeAdminError || !isRecord(sources.lifeAdmin) || !Array.isArray(sources.lifeAdmin.items)) {
      return TILE_FALLBACK["life-admin"];
    }
    items = sources.lifeAdmin.items;
    for (i = 0; i < items.length; i++) {
      if (!isRecord(items[i]) || items[i].deleted === true) continue;
      n += 1;
      bucket = lifeAdminBucket(items[i], today);
      if (bucket === "overdue") overdue += 1;
      else if (bucket === "dueSoon") dueSoon += 1;
    }
    if (overdue > 0) return overdue + " overdue";
    if (dueSoon > 0) return dueSoon + " due soon";
    if (n > 0) return "All clear";
    return TILE_FALLBACK["life-admin"];
  }

  function booksYearlyGoal(value) {
    var n = finiteNumber(value);
    if (n == null) return 24;
    n = Math.round(n);
    if (n < 1) return 24;
    if (n > 365) return 365;
    return n;
  }

  function bookFinishedInYear(book, year) {
    var finishedOn;
    var stamp;
    if (!isRecord(book) || book.status !== "finished" || !year) return false;
    finishedOn = dayStamp(book.finishedOn);
    if (finishedOn) return finishedOn.slice(0, 4) === year;
    stamp = typeof book.updatedAt === "string" ? book.updatedAt.trim() : "";
    return stamp.slice(0, 4) === year;
  }

  function booksTile(sources, today) {
    var books;
    var year;
    var goal;
    var reading = 0;
    var finished = 0;
    var n = 0;
    var i;
    var book;
    if (!sources || sources.booksError || !isRecord(sources.books) || !Array.isArray(sources.books.books)) {
      return TILE_FALLBACK.books;
    }
    year = typeof today === "string" && today.length >= 4 ? today.slice(0, 4) : "";
    books = sources.books.books;
    for (i = 0; i < books.length; i++) {
      book = books[i];
      if (!isRecord(book) || book.deleted === true) continue;
      n += 1;
      if (book.status === "reading") reading += 1;
      if (bookFinishedInYear(book, year)) finished += 1;
    }
    if (reading > 0) return reading + " reading";
    goal = booksYearlyGoal(sources.books.yearlyGoal);
    if (finished > 0 && year) return finished + "/" + goal + " in " + year;
    if (n > 0) return n + " books";
    return TILE_FALLBACK.books;
  }

  var THESIS_STATUS_WEIGHT = { not_started: 0, drafting: 0.4, review: 0.75, done: 1 };

  function thesisChapterProgress(chapter) {
    var status;
    var weight;
    var wordTarget;
    var wordCount;
    var wordRatio;
    var tasks;
    var done = 0;
    var i;
    var taskRatio;
    if (!isRecord(chapter) || chapter.deleted === true) return 0;
    status = typeof chapter.status === "string" ? chapter.status : "not_started";
    weight = Object.prototype.hasOwnProperty.call(THESIS_STATUS_WEIGHT, status) ? THESIS_STATUS_WEIGHT[status] : 0;
    if (status === "done") return 1;
    wordTarget = finiteNumber(chapter.wordTarget);
    wordCount = finiteNumber(chapter.wordCount) || 0;
    wordRatio = wordTarget != null && wordTarget > 0 ? Math.min(1, wordCount / wordTarget) : weight;
    tasks = Array.isArray(chapter.tasks) ? chapter.tasks : [];
    for (i = 0; i < tasks.length; i++) {
      if (isRecord(tasks[i]) && tasks[i].deleted !== true && tasks[i].done === true) done += 1;
    }
    taskRatio = tasks.length ? done / tasks.length : weight;
    return 0.45 * weight + 0.35 * wordRatio + 0.2 * taskRatio;
  }

  function thesisSprintTile(sources) {
    var chapters;
    var sprints;
    var nChapters = 0;
    var nSprints = 0;
    var sum = 0;
    var i;
    var pct;
    if (!sources || sources.thesisSprintError || !isRecord(sources.thesisSprint)) {
      return TILE_FALLBACK["thesis-sprint"];
    }
    chapters = Array.isArray(sources.thesisSprint.chapters) ? sources.thesisSprint.chapters : [];
    sprints = Array.isArray(sources.thesisSprint.sprints) ? sources.thesisSprint.sprints : [];
    for (i = 0; i < chapters.length; i++) {
      if (!isRecord(chapters[i]) || chapters[i].deleted === true) continue;
      nChapters += 1;
      sum += thesisChapterProgress(chapters[i]);
    }
    for (i = 0; i < sprints.length; i++) {
      if (isRecord(sprints[i]) && sprints[i].deleted !== true) nSprints += 1;
    }
    if (nChapters > 0) {
      pct = Math.round((sum / nChapters) * 100);
      if (pct > 0) return pct + "% done";
    }
    if (nSprints > 0) return nSprints + " sprints";
    if (nChapters > 0) return "0% done";
    return TILE_FALLBACK["thesis-sprint"];
  }

  function closetTile() {
    return TILE_FALLBACK.closet;
  }

  function tileCounts(sources, report, today) {
    var items = report && Array.isArray(report.items) ? report.items : [];
    var counts = {
      journal: journalTile(sources, items),
      music: musicTile(sources),
      speaking: speakingTile(sources, today),
      study: cardsTile(sources, items, "wiki", "wikiError", today),
      health: healthTile(sources, items, today),
      career: careerTile(sources),
      mandarin: cardsTile(sources, items, "chinese", "chineseError", today),
      referee: refereeTile(sources, today),
      "wiki-insights": wikiInsightsTile(sources, today),
      notes: notesTile(sources, today),
      "swipe-jobs": jobsTile(sources),
      interview: interviewTile(sources),
      skills: skillsTile(sources),
      compass: compassTile(sources, today),
      people: peopleTile(sources, today),
      places: placesTile(sources, today),
      "life-admin": lifeAdminTile(sources, today),
      books: booksTile(sources, today),
      "thesis-sprint": thesisSprintTile(sources),
      closet: closetTile(),
    };
    Object.keys(TILE_FALLBACK).forEach(function (key) {
      counts[key] = cleanTile(counts[key], TILE_FALLBACK[key]);
    });
    return counts;
  }

  function fallbackTiles() {
    var out = {};
    Object.keys(TILE_FALLBACK).forEach(function (key) {
      out[key] = TILE_FALLBACK[key];
    });
    return out;
  }

  function neutralTiles() {
    return fallbackTiles();
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function renderJournal(text) {
    var card = document.getElementById("journal-card");
    var node = document.getElementById("journal-line");
    var line = text && String(text).trim() ? String(text).trim() : JOURNAL_CARD_EMPTY;
    if (node) node.textContent = line;
    if (!card) return;
    if (line === JOURNAL_CARD_EMPTY) card.removeAttribute("title");
    else card.title = line;
  }

  function tileCountState(value) {
    var text = value == null ? "" : String(value).trim();
    if (!text || text === "—" || /^open$/i.test(text) || MUTED_TILES[text]) return "muted";
    if (text === "✓" || text === "✓ today" || text === "Rest day" || text === "Caught up" || text === "All clear") return "done";
    return "active";
  }

  function renderTiles(counts) {
    var nodes;
    var i;
    var node;
    var key;
    var slot;
    var value;
    if (!counts || typeof document === "undefined") return;
    nodes = document.querySelectorAll("[data-tile]");
    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      key = node.getAttribute("data-tile");
      slot = node.querySelector(".tile-count");
      if (!slot || !Object.prototype.hasOwnProperty.call(counts, key)) continue;
      value = cleanTile(counts[key], TILE_FALLBACK[key] || counts[key]);
      slot.textContent = value;
      slot.setAttribute("data-count-state", tileCountState(value));
    }
  }

  var YEAR_REVIEW_CACHE_KEY = "year-review-v2-cache";

  function yearReviewWeek(day) {
    var start = Date.UTC(2026, 0, 1);
    var current = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
    if (current <= start) return 1;
    return Math.max(1, Math.min(52, Math.floor((current - start) / 604800000) + 1));
  }

  function yearReviewStrip(file, today) {
    var byNumber = {};
    var current = yearReviewWeek(today);
    var cells = [];
    var n;
    if (isRecord(file) && Array.isArray(file.weeks)) {
      file.weeks.forEach(function (week) {
        if (isRecord(week) && +week.n >= 1 && +week.n <= 52) byNumber[+week.n] = week;
      });
    }
    for (n = 1; n <= 52; n++) {
      cells.push({
        n: n,
        mark: byNumber[n] && (byNumber[n].mark === "+" || byNumber[n].mark === "-") ? byNumber[n].mark : "",
        current: n === current,
      });
    }
    return cells;
  }

  function renderYearReviewStrip(file, today) {
    var host = document.getElementById("year-review-strip");
    if (!host) return;
    host.textContent = "";
    yearReviewStrip(file, today).forEach(function (cell) {
      var mark = el("span", "year-cell");
      mark.setAttribute("data-mark", cell.mark || "blank");
      mark.setAttribute("aria-hidden", "true");
      if (cell.current) mark.classList.add("is-current");
      host.appendChild(mark);
    });
  }

  function cachedYearReview() {
    try {
      if (!root.localStorage) return null;
      return JSON.parse(root.localStorage.getItem(YEAR_REVIEW_CACHE_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  var SPEAKING_INDEX_URL = "https://dong-xuyong.github.io/speaking-analysis/data/index.json";
  var SPEAKING_REPS_URL = "https://dong-xuyong.github.io/speaking-analysis/data/reps.json";
  var MUSIC_CATALOG_URL = "music/data/music.json";
  var SPEAKING_CARDS_URL = "audio-flashcards/data/index.json";
  var JOBS_PUBLIC_URL = "https://dong-xuyong.github.io/job-hunt/swipe/data/latest.json";
  var FETCH_TIMEOUT_MS = 8000;

  function readSpeakingMark(today) {
    try {
      if (!root.localStorage) return false;
      return root.localStorage.getItem("speaking-done:" + today) === "1";
    } catch (e) {
      return false;
    }
  }

  function readMusicFavorites() {
    try {
      if (!root.localStorage) return null;
      return JSON.parse(root.localStorage.getItem("music-favorites") || "null");
    } catch (e) {
      return null;
    }
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        resolve(null);
      }, ms || FETCH_TIMEOUT_MS);
      Promise.resolve(promise).then(
        function (value) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(value);
        },
        function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(null);
        }
      );
    });
  }

  function fetchPublicJson(url) {
    var fetchFn = root.fetch;
    var busted;
    if (typeof fetchFn !== "function" || !url) return Promise.resolve(null);
    busted = url + (url.indexOf("?") === -1 ? "?" : "&") + "t=" + Date.now();
    return withTimeout(
      fetchFn(busted, { cache: "no-store" }).then(
        function (res) {
          if (!res || !res.ok) return null;
          return res.json().catch(function () {
            return null;
          });
        },
        function () {
          return null;
        }
      ),
      FETCH_TIMEOUT_MS
    );
  }

  function fetchGhContents(cfg, repo, path) {
    var fetchFn = root.fetch;
    var encoded;
    if (!cfg || !cfg.token || typeof fetchFn !== "function") return Promise.resolve(null);
    encoded = String(path || "")
      .split("/")
      .map(function (part) {
        return encodeURIComponent(part);
      })
      .join("/");
    return withTimeout(
      fetchFn("https://api.github.com/repos/" + repo + "/contents/" + encoded, {
        cache: "no-store",
        headers: {
          Authorization: "Bearer " + cfg.token,
          Accept: "application/vnd.github.raw",
        },
      }).then(
        function (res) {
          if (!res || !res.ok) return null;
          return res.json().catch(function () {
            return null;
          });
        },
        function () {
          return null;
        }
      ),
      FETCH_TIMEOUT_MS
    );
  }

  function fetchSyncJson(cfg, appId) {
    if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") {
      return Promise.resolve({ data: null, error: true });
    }
    return withTimeout(
      root.GhSync.fetchJson(cfg, appId).then(
        function (data) {
          return { data: data, error: false };
        },
        function () {
          return { data: null, error: true };
        }
      ),
      FETCH_TIMEOUT_MS
    ).then(function (result) {
      return result || { data: null, error: true };
    });
  }

  function fetchSpeakingPublic() {
    return Promise.all([fetchPublicJson(SPEAKING_INDEX_URL), fetchPublicJson(SPEAKING_REPS_URL)]).then(
      function (pair) {
        return {
          key: "speakingPublic",
          data: { catalog: pair[0], practice: pair[1] },
          error: false,
        };
      },
      function () {
        return { key: "speakingPublic", data: { catalog: null, practice: null }, error: false };
      }
    );
  }

  function applyFetchResult(sources, result) {
    if (!result || !result.key) return;
    sources[result.key] = result.data;
    if (result.key === "speakingPublic") {
      if (result.data && result.data.catalog) sources.speakingCatalog = result.data.catalog;
      if (result.data && result.data.practice) sources.speakingPractice = result.data.practice;
      return;
    }
    if (result.key === "speakingPrivate") {
      if (result.data && result.data.catalog) sources.speakingCatalog = result.data.catalog;
      if (result.data && result.data.practice) sources.speakingPractice = result.data.practice;
      return;
    }
    if (result.key === "jobsPublic") {
      if (!sources.jobsFeed && result.data) sources.jobsFeed = result.data;
      return;
    }
    if (result.key === "jobsPrivate") {
      if (result.data) sources.jobsFeed = result.data;
      sources.jobsError = !sources.jobsFeed;
      return;
    }
    if (result.key === "jobsState") {
      sources.jobsState = result.data;
      return;
    }
    if (result.key === "referee") {
      sources.refereeError = result.error;
      return;
    }
    if (result.key === "career") {
      sources.careerError = result.error;
      return;
    }
    if (result.key === "wikiInsights") {
      sources.wikiInsightsError = result.error;
      return;
    }
    if (result.key === "journal") sources.journalError = result.error;
    if (result.key === "nutrition") sources.nutritionError = result.error;
    if (result.key === "streetlifting") sources.streetError = result.error;
    if (result.key === "wiki") sources.wikiError = result.error;
    if (result.key === "chinese") sources.chineseError = result.error;
    if (result.key === "piano") sources.pianoError = result.error;
    if (result.key === "notes") sources.notesError = result.error;
    if (result.key === "interview") sources.interviewError = result.error;
    if (result.key === "skills") sources.skillsError = result.error;
    if (result.key === "compass") sources.compassError = result.error;
    if (result.key === "people") sources.peopleError = result.error;
    if (result.key === "places") sources.placesError = result.error;
    if (result.key === "lifeAdmin") sources.lifeAdminError = result.error;
    if (result.key === "books") sources.booksError = result.error;
    if (result.key === "thesisSprint") sources.thesisSprintError = result.error;
    if (result.key === "music") sources.musicError = result.error || !result.data;
    if (result.key === "speakingCards") sources.speakingCards = result.data;
  }

  function paintTiles(sources, today, hour) {
    var report = missingItems(sources, today, hour);
    renderJournal(sources.journalError ? JOURNAL_CARD_EMPTY : journalCardText(sources.journal, today));
    renderTiles(tileCounts(sources, report, today));
  }

  function loadToday(today) {
    var cfg = root.GhSync && root.GhSync.readConfig ? root.GhSync.readConfig() : null;
    var speakingMark = readSpeakingMark(today);
    var hour = lisbonHour(new Date());
    var sources = {
      speakingMark: speakingMark,
      musicFavorites: readMusicFavorites(),
    };
    var jobs = [];
    var names;
    renderYearReviewStrip(cachedYearReview(), today);
    renderJournal(JOURNAL_CARD_EMPTY);
    renderTiles(fallbackTiles());
    if (!cfg) renderWeather("");
    else loadBriefWeather(cfg, today);

    jobs.push(
      fetchPublicJson(MUSIC_CATALOG_URL).then(function (data) {
        return { key: "music", data: data, error: !data };
      })
    );
    jobs.push(
      fetchPublicJson(SPEAKING_CARDS_URL).then(function (data) {
        return { key: "speakingCards", data: data, error: !data };
      })
    );
    jobs.push(
      fetchPublicJson(JOBS_PUBLIC_URL).then(function (data) {
        return { key: "jobsPublic", data: data, error: !data };
      })
    );
    jobs.push(fetchSpeakingPublic());

    if (cfg) {
      withTimeout(root.GhSync.fetchJson(cfg, "year-review"), FETCH_TIMEOUT_MS).then(function (data) {
        if (!data) return;
        renderYearReviewStrip(data, today);
        try {
          if (root.localStorage) root.localStorage.setItem(YEAR_REVIEW_CACHE_KEY, JSON.stringify(data));
        } catch (ignore) {}
      });

      names = [
        ["journal", "journal"],
        ["nutrition", "nutrition"],
        ["streetlifting", "streetlifting"],
        ["wiki", "wiki-flashcards"],
        ["wikiInsights", "wiki-insights-agent"],
        ["chinese", "chinese-library"],
        ["piano", "piano"],
        ["referee", "referee-games"],
        ["career", "career"],
        ["notes", "notes"],
        ["interview", "interview"],
        ["skills", "skills"],
        ["compass", "compass"],
        ["people", "people"],
        ["places", "places"],
        ["lifeAdmin", "life-admin"],
        ["books", "books"],
        ["thesisSprint", "thesis-sprint"],
      ];

      names.forEach(function (pair) {
        jobs.push(
          fetchSyncJson(cfg, pair[1]).then(function (result) {
            return { key: pair[0], data: result.data, error: result.error };
          })
        );
      });

      jobs.push(
        Promise.all([
          fetchGhContents(cfg, "Dong-Xuyong/speaking-data", "data/index.json"),
          fetchGhContents(cfg, "Dong-Xuyong/speaking-data", "data/reps.json"),
        ]).then(function (pair) {
          return { key: "speakingPrivate", data: { catalog: pair[0], practice: pair[1] }, error: false };
        })
      );
      jobs.push(
        fetchGhContents(cfg, cfg.repo || "Dong-Xuyong/progress-sync", "jobs-swipe/latest.json").then(function (data) {
          return { key: "jobsPrivate", data: data, error: !data };
        })
      );
      jobs.push(
        fetchGhContents(cfg, cfg.repo || "Dong-Xuyong/progress-sync", "jobs-swipe/state.json").then(function (data) {
          return { key: "jobsState", data: data, error: !data };
        })
      );
    }

    jobs.forEach(function (job) {
      job.then(function (result) {
        applyFetchResult(sources, result);
        paintTiles(sources, today, hour);
      });
    });

    Promise.all(jobs).then(function () {
      paintTiles(sources, today, hour);
    });
  }

  // Morning Brief: progress-sync mirror.json via GhSync.fetchJson(cfg, "mirror").
  // days[today].hubWeather is { date, tempC, minC, maxC, emoji, updatedAt }.
  // today is the Europe/Lisbon date. Hide when the object or date does not match.
  function roundDegrees(value) {
    var n = finiteNumber(value);
    if (n == null) return null;
    return Math.round(n);
  }

  function isWeatherEmoji(token) {
    if (typeof token !== "string") return false;
    token = token.trim();
    if (!token || token.length > 16) return false;
    if (/[A-Za-z0-9]/.test(token)) return false;
    if (/^[\s.,:;·•|/\\-]+$/.test(token)) return false;
    return true;
  }

  function hubWeatherLine(file, today) {
    var day;
    var weather;
    var emoji;
    var now;
    var low;
    var high;
    if (typeof today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return "";
    if (!isRecord(file) || !isRecord(file.days)) return "";
    day = file.days[today];
    if (!isRecord(day) || !isRecord(day.hubWeather)) return "";
    weather = day.hubWeather;
    if (weather.date !== today) return "";
    emoji = typeof weather.emoji === "string" ? weather.emoji.trim() : "";
    now = roundDegrees(weather.tempC);
    low = roundDegrees(weather.minC);
    high = roundDegrees(weather.maxC);
    if (!isWeatherEmoji(emoji) || now == null || low == null || high == null) return "";
    return emoji + " " + now + "° · " + low + "°/" + high + "°";
  }

  function renderWeather(line) {
    var node;
    if (typeof document === "undefined") return;
    node = document.getElementById("today-weather");
    if (!node) return;
    if (!line) {
      node.textContent = "";
      node.hidden = true;
      return;
    }
    node.textContent = line;
    node.hidden = false;
  }

  function loadBriefWeather(cfg, today) {
    renderWeather("");
    if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") return;
    root.GhSync.fetchJson(cfg, "mirror").then(
      function (data) {
        renderWeather(hubWeatherLine(data, today));
      },
      function () {
        renderWeather("");
      }
    );
  }

  // The theme switch sits on the journal link. Stop the click here so the
  // toggle changes theme and the card does not open /journal/.
  function bindJournalCard() {
    var toggle = document.querySelector(".greet [data-dong-theme-toggle]");
    if (!toggle || toggle.getAttribute("data-journal-bound") === "1") return;
    toggle.setAttribute("data-journal-bound", "1");
    toggle.addEventListener("click", function (event) {
      event.stopPropagation();
    });
    toggle.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") event.stopPropagation();
    });
  }

  function boot() {
    var now = new Date();
    var today = todayKey(now);
    var hello = document.getElementById("greet-hello");
    var date = document.getElementById("today-date");
    if (hello) hello.textContent = greeting(lisbonHour(now));
    if (date) date.textContent = todayLabel(now);
    bindJournalCard();
    loadToday(today);
  }

  var api = {
    todayKey: todayKey,
    todayLabel: todayLabel,
    daysLeft: daysLeft,
    lisbonHour: lisbonHour,
    missingItems: missingItems,
    sectionFilled: sectionFilled,
    mealsLogged: mealsLogged,
    trainingLogged: trainingLogged,
    foodLeftItem: foodLeftItem,
    resolveDayType: resolveDayType,
    cardQuota: cardQuota,
    wikiReviewedToday: wikiReviewedToday,
    wikiIngestedToday: wikiIngestedToday,
    chineseReviewedToday: chineseReviewedToday,
    wikiDueCount: wikiDueCount,
    chineseDueCount: chineseDueCount,
    speakingDone: speakingDone,
    speakingStatus: speakingStatus,
    pianoLogged: pianoLogged,
    nextGameItem: nextGameItem,
    habitsLeft: habitsLeft,
    greeting: greeting,
    hubWeatherLine: hubWeatherLine,
    quoteOfDay: quoteOfDay,
    quoteAuthor: quoteAuthor,
    journalCardText: journalCardText,
    hideDoneCard: hideDoneCard,
    bundleSummary: bundleSummary,
    rowsForAlerts: rowsForAlerts,
    AREA_OF: AREA_OF,
    groupItems: groupItems,
    focusItem: focusItem,
    groupMissions: groupMissions,
    careerActive: careerActive,
    tileCounts: tileCounts,
    tileCountState: tileCountState,
    fallbackTiles: fallbackTiles,
    musicTile: musicTile,
    speakingTile: speakingTile,
    notesTile: notesTile,
    jobsTile: jobsTile,
    interviewTile: interviewTile,
    skillsTile: skillsTile,
    compassTile: compassTile,
    peopleTile: peopleTile,
    placesTile: placesTile,
    lifeAdminTile: lifeAdminTile,
    booksTile: booksTile,
    thesisSprintTile: thesisSprintTile,
    closetTile: closetTile,
    TILE_FALLBACK: TILE_FALLBACK,
    alertHeadline: alertHeadline,
    rowVisual: rowVisual,
    yearReviewStrip: yearReviewStrip,
    renderYearReviewStrip: renderYearReviewStrip,
    boot: boot,
  };

  root.Hub = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
