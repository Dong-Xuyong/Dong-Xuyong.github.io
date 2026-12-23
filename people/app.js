/**
 * People (Personal CRM) — DOM controller & GitHub progress-sync wiring.
 */
(function (root) {
  "use strict";

  var Core = root.PeopleCore;
  if (!Core && typeof require === "function") Core = require("./core.js");

  var MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var BANNER_DISMISS_KEY = "people-demo-banner-dismissed";

  var state = {
    doc: null,
    demo: true,
    category: "all",
    query: "",
    openDetailId: null,
    openInlineNoteId: null,
    personFormMode: "create",
    personCategory: "new",
    personCadenceCustom: false,
    catchupKind: "catchup",
    saving: false,
    pendingSave: false,
    toastTimer: 0,
    toastContext: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function storage() {
    try {
      return root.localStorage || null;
    } catch (e) {
      return null;
    }
  }

  function today() {
    return Core.lisbonDay();
  }

  function isForcedDemo() {
    try {
      return new URLSearchParams(root.location ? root.location.search : "").get("demo") === "1";
    } catch (e) {
      return false;
    }
  }

  function readSyncConfig() {
    if (isForcedDemo()) return null;
    return root.GhSync && typeof root.GhSync.readConfig === "function"
      ? root.GhSync.readConfig()
      : null;
  }

  function setStatus(text) {
    var pill = $("sync-status");
    if (pill) pill.textContent = text;
  }

  function cacheDocument(doc, dirty) {
    var store = storage();
    if (!store || state.demo) return;
    try {
      store.setItem(Core.CACHE_KEY, JSON.stringify(doc));
      if (dirty === true) store.setItem(Core.DIRTY_KEY, "1");
      else if (dirty === false) store.removeItem(Core.DIRTY_KEY);
    } catch (e) {}
  }

  function readCachedDocument() {
    var store = storage();
    if (!store) return null;
    try {
      var raw = store.getItem(Core.CACHE_KEY);
      if (!raw) return null;
      return Core.normalizeDocument(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  function isCacheDirty() {
    var store = storage();
    if (!store) return false;
    try {
      return store.getItem(Core.DIRTY_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function updateDemoBanner() {
    var banner = $("demo-banner");
    var refreshBtn = $("sync-refresh");
    var store = storage();
    var dismissed = false;
    if (store) {
      try {
        dismissed = store.getItem(BANNER_DISMISS_KEY) === "1";
      } catch (e) {}
    }
    if (banner) banner.hidden = !state.demo || dismissed;
    if (refreshBtn) refreshBtn.hidden = state.demo;
  }

  function saveToSync() {
    if (state.demo) {
      setStatus("Demo preview");
      return Promise.resolve(state.doc);
    }
    cacheDocument(state.doc, true);
    var cfg = readSyncConfig();
    if (!cfg || !root.GhSync || typeof root.GhSync.updateJson !== "function") {
      setStatus("Saved locally");
      return Promise.resolve(state.doc);
    }
    if (state.saving) {
      state.pendingSave = true;
      return Promise.resolve(state.doc);
    }
    state.saving = true;
    setStatus("Saving…");
    var snapshot = state.doc;
    return Core.syncSave(root.GhSync, cfg, snapshot, Core.lisbonNow())
      .then(function (merged) {
        state.doc = Core.normalizeDocument(merged);
        cacheDocument(state.doc, false);
        state.saving = false;
        setStatus("Synced");
        render();
        if (state.pendingSave) {
          state.pendingSave = false;
          return saveToSync();
        }
        return state.doc;
      })
      .catch(function () {
        state.saving = false;
        setStatus("Saved offline");
        return state.doc;
      });
  }

  function commitDoc(nextDoc) {
    state.doc = Core.normalizeDocument(nextDoc);
    render();
    return saveToSync();
  }

  function findPerson(id) {
    var list = (state.doc && state.doc.people) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id && list[i].deleted !== true) return list[i];
    }
    return null;
  }

  function categoryLabel(cat) {
    return Core.CATEGORY_META[cat] ? Core.CATEGORY_META[cat].label : "Friends";
  }

  function kindLabel(kind) {
    return Core.KIND_META[kind] ? Core.KIND_META[kind].label : "Catch-up";
  }

  function populateDaySelect(monthStr, selectedDay) {
    var daySel = $("person-bday-day");
    if (!daySel) return;
    var maxDays = monthStr ? MONTH_DAYS[Number(monthStr) - 1] || 31 : 31;
    daySel.textContent = "";
    daySel.appendChild(el("option", "", "Day")).value = "";
    for (var d = 1; d <= maxDays; d++) {
      var val = (d < 10 ? "0" : "") + d;
      var opt = el("option", "", String(d));
      opt.value = val;
      if (val === selectedDay) opt.selected = true;
      daySel.appendChild(opt);
    }
  }

  /* ---- Toast with Undo & quick inline note ---- */

  function hideToast() {
    var toast = $("toast");
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
      state.toastTimer = 0;
    }
    state.toastContext = null;
    if (toast) {
      toast.hidden = true;
      toast.textContent = "";
    }
  }

  function showToast(opts) {
    var toast = $("toast");
    if (!toast) return;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastContext = opts;
    toast.textContent = "";

    toast.appendChild(el("p", "ppl-toast-msg", opts.message));

    if (opts.canAddNote && opts.interactionId) {
      var addNoteBtn = el("button", "ppl-toast-btn ppl-toast-btn--accent", "Add note");
      addNoteBtn.type = "button";
      addNoteBtn.setAttribute("data-toast-action", "add-note");
      toast.appendChild(addNoteBtn);
    }

    if (opts.undoType) {
      var undoBtn = el("button", "ppl-toast-btn", "Undo");
      undoBtn.type = "button";
      undoBtn.setAttribute("data-toast-action", "undo");
      toast.appendChild(undoBtn);
    }

    toast.hidden = false;
    state.toastTimer = setTimeout(hideToast, opts.duration || 5500);
  }

  function expandToastNoteInput() {
    var toast = $("toast");
    if (!toast || !state.toastContext || !state.toastContext.interactionId) return;
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
      state.toastTimer = 0;
    }
    var existing = toast.querySelector(".ppl-toast-note-form");
    if (existing) return;

    var form = el("form", "ppl-toast-note-form");
    var input = el("input");
    input.type = "text";
    input.maxLength = 280;
    input.placeholder = "Add a quick 1-line note…";
    input.setAttribute("aria-label", "Quick 1-line note");
    var saveBtn = el("button", "ppl-toast-btn ppl-toast-btn--accent", "Save");
    saveBtn.type = "submit";
    form.appendChild(input);
    form.appendChild(saveBtn);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var noteText = input.value.trim();
      var id = state.toastContext && state.toastContext.interactionId;
      if (id && noteText) {
        commitDoc(Core.updateInteractionNote(state.doc, id, noteText));
      }
      hideToast();
    });
    toast.appendChild(form);
    input.focus();
  }

  /* ---- Rendering ---- */

  function renderStats(todayDay) {
    var stats = Core.computeStats(state.doc, todayDay);

    var checkinEl = $("stat-checkin");
    var checkinSub = $("stat-checkin-sub");
    if (checkinEl) checkinEl.textContent = String(stats.checkInCount);
    if (checkinSub) {
      checkinSub.textContent = stats.checkInCount === 0
        ? "all caught up"
        : stats.checkInCount === 1
          ? "1 person due"
          : "overdue & birthdays";
    }

    var metEl = $("stat-met");
    var metSub = $("stat-met-sub");
    if (metEl) {
      metEl.textContent = "";
      metEl.appendChild(document.createTextNode(String(stats.newMetThisMonth)));
      var slash = el("span", "ppl-metric-slash", " / " + stats.newMetThisYear);
      metEl.appendChild(slash);
    }
    if (metSub) {
      metSub.textContent = "this month · " + stats.year;
    }

    var catchupsEl = $("stat-catchups");
    if (catchupsEl) catchupsEl.textContent = String(stats.catchUpsLast30d);

    var bdayEl = $("stat-birthdays");
    var bdaySub = $("stat-birthdays-sub");
    if (bdayEl) bdayEl.textContent = String(stats.upcomingBirthdayCount);
    if (bdaySub) {
      if (stats.upcomingBirthdays.length) {
        var first = stats.upcomingBirthdays[0];
        var when = first.daysUntil === 0
          ? "today"
          : first.daysUntil === 1
            ? "tomorrow"
            : "in " + first.daysUntil + "d";
        bdaySub.textContent = first.person.name.split(" ")[0] + " · " + when;
      } else {
        bdaySub.textContent = "next 14 days";
      }
    }

    Object.keys(stats.categoryCounts).forEach(function (key) {
      var node = document.querySelector('[data-cat-count="' + key + '"]');
      if (node) node.textContent = String(stats.categoryCounts[key]);
    });

    var catchupBtn = $("btn-log-catchup");
    if (catchupBtn) catchupBtn.disabled = stats.totalActive === 0;
  }

  function renderNudgeQueue(todayDay) {
    var host = $("nudge-list");
    var badge = $("nudge-count");
    if (!host) return;
    var queue = Core.getNudgeQueue(state.doc, todayDay);
    if (badge) {
      badge.textContent = queue.length ? String(queue.length) + " due" : "All clear";
    }
    host.textContent = "";

    if (!queue.length) {
      var empty = el("div", "ppl-empty");
      empty.appendChild(el("h3", "", "All caught up this week"));
      empty.appendChild(el("p", "", "Everyone is within their check-in cadence and no birthdays are due right now."));
      host.appendChild(empty);
      return;
    }

    queue.forEach(function (entry) {
      var person = entry.person;
      var st = entry.status;
      var card = el("article", "ppl-nudge-card");
      card.setAttribute("data-nudge-id", person.id);

      var top = el("div", "ppl-nudge-top");
      var avatar = el("div", "ppl-avatar ppl-avatar--" + person.category, Core.initialsOf(person.name));
      avatar.setAttribute("aria-hidden", "true");
      top.appendChild(avatar);

      var body = el("div", "ppl-nudge-body");
      var nameRow = el("div", "ppl-nudge-name-row");
      var nameBtn = el("button", "ppl-name-link", person.name);
      nameBtn.type = "button";
      nameBtn.setAttribute("data-open-detail", person.id);
      nameRow.appendChild(nameBtn);
      nameRow.appendChild(el("span", "ui-pill ppl-cat-pill--" + person.category, categoryLabel(person.category)));
      body.appendChild(nameRow);

      var reasons = el("div", "ppl-nudge-reasons");
      if (entry.activeBirthday) {
        var bText = st.daysUntilBirthday === 0
          ? "Birthday today (" + st.birthdayFormatted + ")"
          : st.daysUntilBirthday === 1
            ? "Birthday tomorrow (" + st.birthdayFormatted + ")"
            : "Birthday in " + st.daysUntilBirthday + "d · " + st.birthdayFormatted;
        reasons.appendChild(el("span", "ui-pill ppl-bday-pill tnum", bText));
      }
      if (entry.isOverdue) {
        var oText = st.daysSince != null
          ? st.daysSince + "d ago · " + st.overdueDays + "d overdue"
          : st.label;
        reasons.appendChild(el("span", "ui-pill ppl-status-pill--overdue tnum", oText));
      }
      body.appendChild(reasons);

      if (person.context) {
        body.appendChild(el("p", "ppl-nudge-context", person.context));
      }
      top.appendChild(body);
      card.appendChild(top);

      var actions = el("div", "ppl-nudge-actions");
      var quickBtn = el("button", "ppl-quick-log", "Logged today ✓");
      quickBtn.type = "button";
      quickBtn.setAttribute("data-quick-log", person.id);
      actions.appendChild(quickBtn);

      var noteOpen = state.openInlineNoteId === person.id;
      var noteBtn = el("button", "ppl-note-toggle", noteOpen ? "Close" : "+ Note");
      noteBtn.type = "button";
      noteBtn.setAttribute("data-toggle-inline-note", person.id);
      noteBtn.setAttribute("aria-expanded", noteOpen ? "true" : "false");
      actions.appendChild(noteBtn);
      card.appendChild(actions);

      var inlineForm = el("form", "ppl-inline-note");
      inlineForm.hidden = !noteOpen;
      inlineForm.setAttribute("data-inline-note-form", person.id);
      var noteInput = el("input");
      noteInput.type = "text";
      noteInput.maxLength = 280;
      noteInput.placeholder = "Quick 1-line note…";
      noteInput.setAttribute("aria-label", "1-line catch-up note for " + person.name);
      var saveBtn = el("button", "ui-btn ppl-inline-save", "Save ✓");
      saveBtn.type = "submit";
      inlineForm.appendChild(noteInput);
      inlineForm.appendChild(saveBtn);
      card.appendChild(inlineForm);

      host.appendChild(card);
    });
  }

  function renderDirectory(todayDay) {
    var grid = $("people-grid");
    var countBadge = $("directory-count");
    var clearSearch = $("search-clear");
    if (!grid) return;

    if (clearSearch) clearSearch.hidden = !state.query;

    document.querySelectorAll("#category-filters [data-category]").forEach(function (chip) {
      var active = chip.getAttribute("data-category") === state.category;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    });

    var rows = Core.filterPeople(state.doc, { category: state.category, query: state.query }, todayDay);
    if (countBadge) {
      countBadge.textContent = rows.length + (rows.length === 1 ? " person" : " people");
    }

    grid.textContent = "";
    var activeTotal = Core.computeStats(state.doc, todayDay).totalActive;

    if (!rows.length) {
      var empty = el("div", "ui-card ppl-empty");
      if (activeTotal === 0) {
        empty.appendChild(el("h3", "", "No people added yet"));
        empty.appendChild(el("p", "", "Start with someone you met recently or a friend you want to stay close to."));
        var addBtn = el("button", "ui-btn", "+ Met someone new");
        addBtn.type = "button";
        addBtn.setAttribute("data-empty-add", "1");
        empty.appendChild(addBtn);
      } else {
        empty.appendChild(el("h3", "", "No matching contacts"));
        empty.appendChild(el("p", "", "Try another name, context keyword, or reset the category filter."));
        var resetBtn = el("button", "ui-btn ui-btn-ghost", "Clear filters");
        resetBtn.type = "button";
        resetBtn.setAttribute("data-clear-filters", "1");
        empty.appendChild(resetBtn);
      }
      grid.appendChild(empty);
      return;
    }

    rows.forEach(function (row) {
      var person = row.person;
      var st = row.status;
      var card = el("article", "ui-card ppl-card");
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("data-card-id", person.id);
      card.setAttribute("aria-label", "Open details for " + person.name);

      var head = el("div", "ppl-card-head");
      var avatar = el("div", "ppl-avatar ppl-avatar--" + person.category, Core.initialsOf(person.name));
      avatar.setAttribute("aria-hidden", "true");
      head.appendChild(avatar);

      var titleWrap = el("div", "ppl-card-title-wrap");
      var nameRow = el("div", "ppl-card-name-row");
      nameRow.appendChild(el("h3", "ppl-card-name", person.name));
      if (person.pinned) {
        var pin = el("span", "ppl-pin-mark", "★");
        pin.title = "Pinned";
        pin.setAttribute("aria-label", "Pinned");
        nameRow.appendChild(pin);
      }
      titleWrap.appendChild(nameRow);

      var badges = el("div", "ppl-card-badges");
      badges.appendChild(el("span", "ui-pill ppl-cat-pill--" + person.category, categoryLabel(person.category)));

      var statusText = st.status === "overdue" && st.daysSince != null
        ? st.daysSince + "d ago · Overdue"
        : st.status === "due" && st.daysSince != null
          ? st.daysSince + "d ago · Due"
          : st.label;
      badges.appendChild(el("span", "ui-pill ppl-status-pill--" + st.status + " tnum", statusText));

      if (person.birthday) {
        var bdayLabel = st.birthdaySoon
          ? st.daysUntilBirthday === 0
            ? "🎂 Today"
            : "🎂 " + st.birthdayFormatted + " · " + st.daysUntilBirthday + "d"
          : "🎂 " + st.birthdayFormatted;
        badges.appendChild(
          el("span", "ui-pill " + (st.birthdaySoon ? "ppl-bday-pill" : "ppl-bday-pill--muted") + " tnum", bdayLabel)
        );
      }
      titleWrap.appendChild(badges);
      head.appendChild(titleWrap);
      card.appendChild(head);

      if (person.context) {
        card.appendChild(el("p", "ppl-card-context", person.context));
      }

      if (person.whereMet) {
        card.appendChild(el("p", "ppl-card-meta", "Where met: " + person.whereMet));
      }

      var actions = el("div", "ppl-card-actions");
      var logBtn = el("button", "ppl-card-action ppl-card-action--primary", "Log catch-up");
      logBtn.type = "button";
      logBtn.setAttribute("data-card-log", person.id);
      actions.appendChild(logBtn);

      var editBtn = el("button", "ppl-card-action", "Edit");
      editBtn.type = "button";
      editBtn.setAttribute("data-card-edit", person.id);
      actions.appendChild(editBtn);

      var pinBtn = el("button", "ppl-card-action", person.pinned ? "Pinned" : "Pin");
      pinBtn.type = "button";
      pinBtn.setAttribute("data-card-pin", person.id);
      pinBtn.setAttribute("aria-pressed", person.pinned ? "true" : "false");
      actions.appendChild(pinBtn);

      card.appendChild(actions);
      grid.appendChild(card);
    });
  }

  function renderDetailDrawer(todayDay) {
    var drawer = $("detail-drawer");
    var host = $("detail-content");
    if (!drawer || !host || !state.openDetailId) return;

    var person = findPerson(state.openDetailId);
    if (!person) {
      closeModal("detail-drawer");
      return;
    }

    var st = Core.getContactStatus(person, todayDay);
    var interactions = Core.getPersonInteractions(state.doc, person.id);
    host.textContent = "";

    var head = el("div", "ppl-detail-head");
    var avatar = el("div", "ppl-avatar ppl-avatar--lg ppl-avatar--" + person.category, Core.initialsOf(person.name));
    avatar.setAttribute("aria-hidden", "true");
    head.appendChild(avatar);

    var ident = el("div", "ppl-detail-ident");
    var h2 = el("h2", "", person.name);
    h2.id = "detail-name";
    ident.appendChild(h2);

    var badges = el("div", "ppl-card-badges");
    badges.appendChild(el("span", "ui-pill ppl-cat-pill--" + person.category, categoryLabel(person.category)));
    badges.appendChild(
      el(
        "span",
        "ui-pill ppl-status-pill--" + st.status + " tnum",
        st.status === "overdue" ? st.label + " · Overdue" : st.label
      )
    );
    if (person.pinned) {
      badges.appendChild(el("span", "ui-pill ui-pill--accent", "★ Pinned"));
    }
    ident.appendChild(badges);
    head.appendChild(ident);

    var closeBtn = el("button", "ppl-close-btn", "×");
    closeBtn.type = "button";
    closeBtn.setAttribute("data-close-modal", "detail-drawer");
    closeBtn.setAttribute("aria-label", "Close details");
    head.appendChild(closeBtn);
    host.appendChild(head);

    if (person.context) {
      host.appendChild(el("p", "ppl-detail-context", person.context));
    }

    var facts = el("div", "ppl-detail-facts");
    var factItems = [
      { label: "Last talked", val: person.lastTalked ? Core.formatShortDate(person.lastTalked, todayDay) : "Not logged yet" },
      { label: "Cadence", val: "Every " + person.cadenceDays + " days" },
      { label: "Where met", val: person.whereMet || "—" },
      {
        label: "Birthday",
        val: person.birthday
          ? st.birthdayFormatted + (st.daysUntilBirthday === 0 ? " (Today!)" : st.birthdaySoon ? " (in " + st.daysUntilBirthday + "d)" : "")
          : "—",
      },
    ];
    if (person.metOn) {
      factItems.push({ label: "Met on", val: Core.formatShortDate(person.metOn, todayDay) });
    }
    factItems.forEach(function (f) {
      var box = el("div", "ppl-fact");
      box.appendChild(el("span", "ppl-fact-label", f.label));
      box.appendChild(el("span", "ppl-fact-val tnum", f.val));
      facts.appendChild(box);
    });
    host.appendChild(facts);

    var cadenceSection = el("div", "ppl-detail-cadence");
    var cadHead = el("div", "ppl-detail-cadence-head");
    cadHead.appendChild(el("span", "ppl-label", "Check-in cadence"));
    cadHead.appendChild(el("span", "ui-pill tnum", person.cadenceDays + "d"));
    cadenceSection.appendChild(cadHead);

    var cadChips = el("div", "ppl-choice-row");
    Core.CADENCE_PRESETS.forEach(function (days) {
      var active = person.cadenceDays === days;
      var btn = el("button", "ui-chip ppl-mini-chip" + (active ? " is-active" : ""), days + "d");
      btn.type = "button";
      btn.setAttribute("data-detail-cadence", String(days));
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      cadChips.appendChild(btn);
    });
    cadenceSection.appendChild(cadChips);
    host.appendChild(cadenceSection);

    var actions = el("div", "ppl-detail-actions");
    var logBtn = el("button", "ui-btn", "+ Log catch-up");
    logBtn.type = "button";
    logBtn.setAttribute("data-detail-log", person.id);
    actions.appendChild(logBtn);

    var editBtn = el("button", "ui-btn ui-btn-ghost", "Edit");
    editBtn.type = "button";
    editBtn.setAttribute("data-detail-edit", person.id);
    actions.appendChild(editBtn);

    var pinBtn = el("button", "ui-btn ui-btn-ghost", person.pinned ? "Unpin" : "Pin");
    pinBtn.type = "button";
    pinBtn.setAttribute("data-detail-pin", person.id);
    actions.appendChild(pinBtn);

    var delBtn = el("button", "ui-btn ui-btn-ghost ppl-btn-danger", "Delete");
    delBtn.type = "button";
    delBtn.setAttribute("data-detail-delete", person.id);
    actions.appendChild(delBtn);
    host.appendChild(actions);

    var timeline = el("div", "ppl-timeline");
    var tlHead = el("div", "ppl-timeline-head");
    tlHead.appendChild(el("h3", "", "Interaction timeline"));
    tlHead.appendChild(el("span", "ui-pill tnum", String(interactions.length)));
    timeline.appendChild(tlHead);

    if (!interactions.length) {
      var noInt = el("div", "ppl-empty");
      noInt.appendChild(el("p", "", "No interactions logged yet. Tap Log catch-up to start the timeline."));
      timeline.appendChild(noInt);
    } else {
      var ul = el("ul", "ppl-timeline-list");
      interactions.forEach(function (item) {
        var li = el("li", "ppl-timeline-item");
        var main = el("div", "ppl-timeline-main");
        var top = el("div", "ppl-timeline-top");
        top.appendChild(el("span", "ui-pill ui-pill--accent", kindLabel(item.kind)));
        top.appendChild(el("span", "ppl-timeline-date tnum", Core.formatShortDate(item.date, todayDay)));
        main.appendChild(top);
        if (item.note) {
          main.appendChild(el("p", "ppl-timeline-note", item.note));
        }
        li.appendChild(main);

        var delInt = el("button", "ppl-timeline-del", "×");
        delInt.type = "button";
        delInt.setAttribute("data-delete-interaction", item.id);
        delInt.setAttribute("aria-label", "Remove interaction");
        delInt.title = "Remove interaction";
        li.appendChild(delInt);

        ul.appendChild(li);
      });
      timeline.appendChild(ul);
    }
    host.appendChild(timeline);
  }

  function render() {
    var todayDay = today();
    updateDemoBanner();
    renderStats(todayDay);
    renderNudgeQueue(todayDay);
    renderDirectory(todayDay);
    if (state.openDetailId) renderDetailDrawer(todayDay);
  }

  /* ---- Modals ---- */

  function openModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("ppl-modal-open");
  }

  function closeModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    if (id === "detail-drawer") state.openDetailId = null;
    var anyOpen = ["detail-drawer", "person-sheet", "catchup-sheet"].some(function (mid) {
      var m = $(mid);
      return m && !m.hidden;
    });
    if (!anyOpen) document.body.classList.remove("ppl-modal-open");
  }

  function openDetail(personId) {
    if (!findPerson(personId)) return;
    state.openDetailId = personId;
    renderDetailDrawer(today());
    openModal("detail-drawer");
  }

  function syncPersonCategoryUI(category) {
    state.personCategory = category;
    document.querySelectorAll("[data-person-cat]").forEach(function (btn) {
      var on = btn.getAttribute("data-person-cat") === category;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function syncPersonCadencePresets(days) {
    document.querySelectorAll("[data-cadence-preset]").forEach(function (btn) {
      var on = Number(btn.getAttribute("data-cadence-preset")) === Number(days);
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function openPersonSheet(person) {
    var isEdit = !!person;
    state.personFormMode = isEdit ? "edit" : "create";
    state.personCadenceCustom = isEdit;

    $("person-sheet-eyebrow").textContent = isEdit ? "Edit contact" : "New connection";
    $("person-sheet-title").textContent = isEdit ? "Edit " + person.name : "Met someone new";
    $("person-submit-btn").textContent = isEdit ? "Save changes" : "Add person";

    $("person-id").value = isEdit ? person.id : "";
    $("person-name").value = isEdit ? person.name : "";
    $("person-where").value = isEdit ? person.whereMet : "";
    $("person-context").value = isEdit ? person.context : "";
    $("person-name-err").hidden = true;
    $("person-bday-err").hidden = true;

    var cat = isEdit ? person.category : "new";
    syncPersonCategoryUI(cat);

    var cadence = isEdit ? person.cadenceDays : Core.defaultCadenceFor(cat);
    $("person-cadence").value = String(cadence);
    syncPersonCadencePresets(cadence);

    var bMonth = "";
    var bDay = "";
    if (isEdit && person.birthday) {
      var parts = person.birthday.split("-");
      bMonth = parts[0] || "";
      bDay = parts[1] || "";
    }
    $("person-bday-month").value = bMonth;
    populateDaySelect(bMonth, bDay);

    openModal("person-sheet");
    setTimeout(function () {
      var input = $("person-name");
      if (input) input.focus();
    }, 30);
  }

  function syncCatchupKindUI(kind) {
    state.catchupKind = kind;
    document.querySelectorAll("[data-catchup-kind]").forEach(function (btn) {
      var on = btn.getAttribute("data-catchup-kind") === kind;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function openCatchUpSheet(preselectPersonId) {
    var select = $("catchup-person");
    var err = $("catchup-person-err");
    var active = Core.filterPeople(state.doc, { category: "all", query: "" }, today());
    select.textContent = "";

    if (!active.length) {
      err.hidden = false;
      $("catchup-submit-btn").disabled = true;
    } else {
      err.hidden = true;
      $("catchup-submit-btn").disabled = false;
      active.forEach(function (row) {
        var opt = el("option", "", row.person.name + " (" + categoryLabel(row.person.category) + ")");
        opt.value = row.person.id;
        if (row.person.id === preselectPersonId) opt.selected = true;
        select.appendChild(opt);
      });
    }

    syncCatchupKindUI("catchup");
    $("catchup-date").value = today();
    $("catchup-note").value = "";

    openModal("catchup-sheet");
    setTimeout(function () {
      var target = preselectPersonId ? $("catchup-note") : $("catchup-person");
      if (target) target.focus();
    }, 30);
  }

  /* ---- Actions ---- */

  function quickLogToday(personId, noteText) {
    var person = findPerson(personId);
    if (!person) return;
    var res = Core.logCatchUp(
      state.doc,
      {
        personId: personId,
        date: today(),
        kind: "catchup",
        note: noteText || "",
      },
      { today: today(), now: Core.lisbonNow() }
    );
    state.openInlineNoteId = null;
    commitDoc(res.doc);
    showToast({
      message: "Logged catch-up with " + person.name + " ✓",
      interactionId: res.interaction.id,
      canAddNote: !noteText,
      undoType: "interaction",
    });
  }

  function bindEvents() {
    document.addEventListener("click", function (event) {
      var target = event.target && event.target.closest ? event.target.closest("button, [data-card-id]") : null;
      if (!target) return;

      if (target.id === "demo-banner-dismiss") {
        var store = storage();
        if (store) {
          try {
            store.setItem(BANNER_DISMISS_KEY, "1");
          } catch (e) {}
        }
        updateDemoBanner();
        return;
      }

      if (target.id === "sync-refresh") {
        loadFromRemote();
        return;
      }

      if (target.id === "btn-met-new" || target.hasAttribute("data-empty-add")) {
        openPersonSheet(null);
        return;
      }

      if (target.id === "btn-log-catchup") {
        openCatchUpSheet(null);
        return;
      }

      if (target.hasAttribute("data-metric-action")) {
        var action = target.getAttribute("data-metric-action");
        if (action === "nudge") {
          var nudgeEl = $("nudge-section");
          if (nudgeEl && nudgeEl.scrollIntoView) nudgeEl.scrollIntoView({ behavior: "smooth", block: "start" });
        } else if (action === "new") {
          state.category = state.category === "new" ? "all" : "new";
          render();
          var dirEl = $("directory-section");
          if (dirEl && dirEl.scrollIntoView) dirEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }

      if (target.hasAttribute("data-category")) {
        state.category = target.getAttribute("data-category") || "all";
        render();
        return;
      }

      if (target.id === "search-clear") {
        state.query = "";
        var input = $("search-input");
        if (input) {
          input.value = "";
          input.focus();
        }
        render();
        return;
      }

      if (target.hasAttribute("data-clear-filters")) {
        state.category = "all";
        state.query = "";
        var searchEl = $("search-input");
        if (searchEl) searchEl.value = "";
        render();
        return;
      }

      if (target.hasAttribute("data-quick-log")) {
        quickLogToday(target.getAttribute("data-quick-log"), "");
        return;
      }

      if (target.hasAttribute("data-toggle-inline-note")) {
        var pid = target.getAttribute("data-toggle-inline-note");
        state.openInlineNoteId = state.openInlineNoteId === pid ? null : pid;
        renderNudgeQueue(today());
        if (state.openInlineNoteId) {
          var inlineInput = document.querySelector('[data-inline-note-form="' + pid + '"] input');
          if (inlineInput) inlineInput.focus();
        }
        return;
      }

      if (target.hasAttribute("data-open-detail")) {
        openDetail(target.getAttribute("data-open-detail"));
        return;
      }

      if (target.hasAttribute("data-card-log")) {
        event.stopPropagation();
        openCatchUpSheet(target.getAttribute("data-card-log"));
        return;
      }

      if (target.hasAttribute("data-card-edit")) {
        event.stopPropagation();
        openPersonSheet(findPerson(target.getAttribute("data-card-edit")));
        return;
      }

      if (target.hasAttribute("data-card-pin")) {
        event.stopPropagation();
        var pinId = target.getAttribute("data-card-pin");
        commitDoc(Core.togglePin(state.doc, pinId).doc);
        return;
      }

      if (target.hasAttribute("data-card-id")) {
        openDetail(target.getAttribute("data-card-id"));
        return;
      }

      if (target.hasAttribute("data-close-modal")) {
        closeModal(target.getAttribute("data-close-modal"));
        return;
      }

      if (target.hasAttribute("data-person-cat")) {
        var nextCat = target.getAttribute("data-person-cat");
        syncPersonCategoryUI(nextCat);
        if (!state.personCadenceCustom) {
          var defDays = Core.defaultCadenceFor(nextCat);
          $("person-cadence").value = String(defDays);
          syncPersonCadencePresets(defDays);
        }
        return;
      }

      if (target.hasAttribute("data-cadence-preset")) {
        var preset = Number(target.getAttribute("data-cadence-preset"));
        state.personCadenceCustom = true;
        $("person-cadence").value = String(preset);
        syncPersonCadencePresets(preset);
        return;
      }

      if (target.hasAttribute("data-catchup-kind")) {
        syncCatchupKindUI(target.getAttribute("data-catchup-kind"));
        return;
      }

      if (target.hasAttribute("data-detail-cadence") && state.openDetailId) {
        var newDays = Number(target.getAttribute("data-detail-cadence"));
        commitDoc(Core.updatePerson(state.doc, state.openDetailId, { cadenceDays: newDays }).doc);
        return;
      }

      if (target.hasAttribute("data-detail-log")) {
        openCatchUpSheet(target.getAttribute("data-detail-log"));
        return;
      }

      if (target.hasAttribute("data-detail-edit")) {
        openPersonSheet(findPerson(target.getAttribute("data-detail-edit")));
        return;
      }

      if (target.hasAttribute("data-detail-pin")) {
        commitDoc(Core.togglePin(state.doc, target.getAttribute("data-detail-pin")).doc);
        return;
      }

      if (target.hasAttribute("data-detail-delete")) {
        var delId = target.getAttribute("data-detail-delete");
        var removed = findPerson(delId);
        if (!removed) return;
        closeModal("detail-drawer");
        commitDoc(Core.softDeletePerson(state.doc, delId));
        showToast({
          message: "Removed " + removed.name,
          personId: delId,
          undoType: "person",
        });
        return;
      }

      if (target.hasAttribute("data-delete-interaction")) {
        var intId = target.getAttribute("data-delete-interaction");
        commitDoc(Core.softDeleteInteraction(state.doc, intId));
        showToast({
          message: "Removed interaction",
          interactionId: intId,
          undoType: "interaction",
        });
        return;
      }

      if (target.hasAttribute("data-toast-action")) {
        var tAction = target.getAttribute("data-toast-action");
        if (tAction === "add-note") {
          expandToastNoteInput();
          return;
        }
        if (tAction === "undo" && state.toastContext) {
          var ctx = state.toastContext;
          hideToast();
          if (ctx.undoType === "person" && ctx.personId) {
            commitDoc(Core.restorePerson(state.doc, ctx.personId));
          } else if (ctx.undoType === "interaction" && ctx.interactionId) {
            // Undo either a just-logged interaction (soft-delete it) or a soft-deleted one (restore it).
            var match = null;
            (state.doc.interactions || []).forEach(function (it) {
              if (it.id === ctx.interactionId) match = it;
            });
            if (match && match.deleted === true) {
              commitDoc(Core.restoreInteraction(state.doc, ctx.interactionId));
            } else if (match) {
              commitDoc(Core.softDeleteInteraction(state.doc, ctx.interactionId));
            }
          }
        }
      }
    });

    document.addEventListener("submit", function (event) {
      var form = event.target;
      if (!form) return;

      if (form.hasAttribute && form.hasAttribute("data-inline-note-form")) {
        event.preventDefault();
        var personId = form.getAttribute("data-inline-note-form");
        var input = form.querySelector("input");
        quickLogToday(personId, input ? input.value.trim() : "");
        return;
      }

      if (form.id === "person-form") {
        event.preventDefault();
        var name = $("person-name").value.trim();
        var nameErr = $("person-name-err");
        var bdayErr = $("person-bday-err");
        nameErr.hidden = !!name;
        if (!name) {
          $("person-name").focus();
          return;
        }

        var bMonth = $("person-bday-month").value;
        var bDay = $("person-bday-day").value;
        var birthday = null;
        if (bMonth || bDay) {
          if (!bMonth || !bDay || !Core.isValidBirthday(bMonth + "-" + bDay)) {
            bdayErr.hidden = false;
            return;
          }
          birthday = bMonth + "-" + bDay;
        }
        bdayErr.hidden = true;

        var payload = {
          name: name,
          category: state.personCategory,
          whereMet: $("person-where").value.trim(),
          context: $("person-context").value.trim(),
          birthday: birthday,
          cadenceDays: Number($("person-cadence").value) || Core.defaultCadenceFor(state.personCategory),
        };

        var editId = $("person-id").value;
        if (state.personFormMode === "edit" && editId) {
          commitDoc(Core.updatePerson(state.doc, editId, payload).doc);
          closeModal("person-sheet");
          showToast({ message: "Updated " + name });
        } else {
          var added = Core.addNewPerson(state.doc, payload, { today: today(), now: Core.lisbonNow() });
          commitDoc(added.doc);
          closeModal("person-sheet");
          showToast({ message: "Added " + added.person.name + " & logged met today ✓" });
        }
        return;
      }

      if (form.id === "catchup-form") {
        event.preventDefault();
        var pickedId = $("catchup-person").value;
        if (!pickedId) return;
        var dateVal = $("catchup-date").value || today();
        var noteVal = $("catchup-note").value.trim();
        var person = findPerson(pickedId);
        var res = Core.logCatchUp(
          state.doc,
          {
            personId: pickedId,
            date: dateVal,
            kind: state.catchupKind,
            note: noteVal,
          },
          { today: today(), now: Core.lisbonNow() }
        );
        commitDoc(res.doc);
        closeModal("catchup-sheet");
        showToast({
          message: "Logged " + kindLabel(state.catchupKind).toLowerCase() + (person ? " with " + person.name : "") + " ✓",
          interactionId: res.interaction.id,
          undoType: "interaction",
        });
      }
    });

    var searchInput = $("search-input");
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        state.query = searchInput.value;
        renderDirectory(today());
      });
    }

    var bMonthSel = $("person-bday-month");
    if (bMonthSel) {
      bMonthSel.addEventListener("change", function () {
        var currentDay = $("person-bday-day").value;
        populateDaySelect(bMonthSel.value, currentDay);
        $("person-bday-err").hidden = true;
      });
    }

    var cadenceInput = $("person-cadence");
    if (cadenceInput) {
      cadenceInput.addEventListener("input", function () {
        state.personCadenceCustom = true;
        syncPersonCadencePresets(Number(cadenceInput.value));
      });
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (!$("person-sheet").hidden) {
          closeModal("person-sheet");
          return;
        }
        if (!$("catchup-sheet").hidden) {
          closeModal("catchup-sheet");
          return;
        }
        if (!$("detail-drawer").hidden) {
          closeModal("detail-drawer");
          return;
        }
      }
      if (event.key === "Enter" || event.key === " ") {
        var card = event.target && event.target.hasAttribute && event.target.hasAttribute("data-card-id")
          ? event.target
          : null;
        if (card) {
          event.preventDefault();
          openDetail(card.getAttribute("data-card-id"));
        }
      }
    });
  }

  function loadFromRemote() {
    var cfg = readSyncConfig();
    var refreshBtn = $("sync-refresh");
    if (!cfg || !root.GhSync || typeof root.GhSync.fetchJson !== "function") {
      state.demo = true;
      state.doc = Core.createDemoDocument(today());
      setStatus("Demo preview");
      render();
      return Promise.resolve(state.doc);
    }

    state.demo = false;
    var cached = readCachedDocument();
    var dirty = isCacheDirty();
    if (cached && !state.doc) {
      state.doc = cached;
      render();
    } else if (!state.doc) {
      state.doc = Core.emptyDocument();
      render();
    }

    setStatus("Syncing…");
    if (refreshBtn) refreshBtn.setAttribute("aria-busy", "true");

    return root.GhSync.fetchJson(cfg, "people")
      .then(function (remote) {
        if (refreshBtn) refreshBtn.removeAttribute("aria-busy");
        if (!remote) {
          if (dirty && cached) {
            state.doc = cached;
            render();
            return saveToSync();
          }
          state.doc = Core.emptyDocument();
          cacheDocument(state.doc, false);
          setStatus("Ready to sync");
          render();
          return state.doc;
        }
        if (dirty && cached) {
          state.doc = Core.mergeDocuments(cached, remote, Core.lisbonNow());
          render();
          return saveToSync();
        }
        state.doc = Core.normalizeDocument(remote);
        cacheDocument(state.doc, false);
        setStatus("Synced");
        render();
        return state.doc;
      })
      .catch(function () {
        if (refreshBtn) refreshBtn.removeAttribute("aria-busy");
        setStatus(cached ? "Offline cache" : "Sync error");
        return state.doc;
      });
  }

  function boot() {
    populateDaySelect("", "");
    bindEvents();
    var cfg = readSyncConfig();
    if (!cfg) {
      state.demo = true;
      state.doc = Core.createDemoDocument(today());
      setStatus("Demo preview");
      render();
      return;
    }
    loadFromRemote();
  }

  if (typeof document !== "undefined" && document.getElementById && document.getElementById("people-grid")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
