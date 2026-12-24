/**
 * Places — DOM controller & GitHub progress-sync wiring.
 */
(function (root) {
  "use strict";

  var Core = root.PlacesCore;
  if (!Core && typeof require === "function") Core = require("./core.js");

  var BANNER_DISMISS_KEY = "places-demo-banner-dismissed";

  var state = {
    doc: null,
    demo: true,
    view: "explore",
    category: "all",
    year: "all",
    wouldReturn: "all",
    query: "",
    summaryYear: "",
    formMode: "create",
    formCategory: "city",
    formRating: 0,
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

  function findPlace(id) {
    var list = (state.doc && state.doc.places) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id && list[i].deleted !== true) return list[i];
    }
    return null;
  }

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
    toast.appendChild(el("p", "plc-toast-msg", opts.message));
    if (opts.undoType) {
      var undoBtn = el("button", "plc-toast-btn", "Undo");
      undoBtn.type = "button";
      undoBtn.setAttribute("data-toast-action", "undo");
      toast.appendChild(undoBtn);
    }
    toast.hidden = false;
    state.toastTimer = setTimeout(hideToast, opts.duration || 5500);
  }

  function currentSummaryYear() {
    if (state.year && state.year !== "all") return state.year;
    if (state.summaryYear) return state.summaryYear;
    return today().slice(0, 4);
  }

  function renderSummary() {
    var year = currentSummaryYear();
    var stats = Core.computeYearSummary(state.doc, year, today());
    $("stat-total").textContent = String(stats.totalPlaces);
    $("stat-total-sub").textContent = stats.uniquePlaces + " unique · " + stats.year;
    $("stat-cities").textContent = String(stats.newCities);
    $("stat-cities-sub").textContent = stats.newCountries + (stats.newCountries === 1 ? " new country" : " new countries");
    $("stat-first").textContent = String(stats.firstTime);
    $("stat-first-sub").textContent = stats.returnVisit + (stats.returnVisit === 1 ? " return visit" : " return visits");
    $("stat-return").textContent = String(stats.wouldReturn);
    $("stat-return-sub").textContent = "avg " + stats.averageRating.toFixed(1) + " / 5";

    var host = $("category-breakdown");
    host.textContent = "";
    var max = 1;
    Core.CATEGORIES.forEach(function (cat) {
      if (stats.categoryCounts[cat] > max) max = stats.categoryCounts[cat];
    });
    Core.CATEGORIES.forEach(function (cat) {
      var row = el("div", "plc-break-row");
      row.appendChild(el("span", "plc-break-label", Core.categoryLabel(cat)));
      var track = el("div", "plc-break-track");
      var fill = el("div", "plc-break-fill plc-break-fill--" + cat);
      var count = stats.categoryCounts[cat] || 0;
      fill.style.width = Math.round((count / max) * 100) + "%";
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el("span", "plc-break-count tnum", String(count)));
      host.appendChild(row);
    });
  }

  function renderYearFilters() {
    var host = $("year-filters");
    if (!host) return;
    host.textContent = "";
    var years = Core.yearsInDoc(state.doc);
    var current = today().slice(0, 4);
    if (years.indexOf(current) === -1) years.unshift(current);

    function addChip(value, label) {
      var active = state.year === value;
      var btn = el("button", "ui-chip" + (active ? " is-active" : ""), label);
      btn.type = "button";
      btn.setAttribute("data-year", value);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      host.appendChild(btn);
    }

    addChip("all", "All years");
    years.forEach(function (year) {
      addChip(year, year);
    });
  }

  function syncFilterChips() {
    document.querySelectorAll("#category-filters [data-category]").forEach(function (chip) {
      var active = chip.getAttribute("data-category") === state.category;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    });
    document.querySelectorAll("#return-filters [data-return]").forEach(function (chip) {
      var active = chip.getAttribute("data-return") === state.wouldReturn;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    });
    document.querySelectorAll("[data-view]").forEach(function (chip) {
      var active = chip.getAttribute("data-view") === state.view;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-selected", active ? "true" : "false");
    });
  }

  function placeCard(row, todayDay) {
    var place = row.place;
    var card = el("article", "ui-card plc-card");
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("data-card-id", place.id);
    card.setAttribute("aria-label", "Edit " + place.name);

    var top = el("div", "plc-card-top");
    var copy = el("div");
    copy.appendChild(el("h3", "plc-card-name", place.name));
    copy.appendChild(el("p", "plc-card-loc", Core.locationLabel(place)));
    top.appendChild(copy);
    top.appendChild(el("span", "ui-pill plc-rating-pill tnum", Core.starsLabel(place.rating)));
    card.appendChild(top);

    var badges = el("div", "plc-card-badges");
    badges.appendChild(el("span", "ui-pill plc-cat-pill--" + place.category, Core.categoryLabel(place.category)));
    badges.appendChild(el("span", "ui-pill tnum", Core.formatShortDate(place.visitedOn, todayDay)));
    badges.appendChild(el("span", "ui-pill" + (row.firstVisit ? " ui-pill--accent" : ""), row.firstVisit ? "First time" : "Return visit"));
    if (place.wouldReturn) badges.appendChild(el("span", "ui-pill", "Would return"));
    card.appendChild(badges);

    if (place.takeaway) card.appendChild(el("p", "plc-card-takeaway", place.takeaway));
    if (place.companions) card.appendChild(el("p", "plc-card-meta", "With " + place.companions));

    if (place.tags && place.tags.length) {
      var tags = el("div", "plc-tag-row");
      place.tags.forEach(function (tag) {
        tags.appendChild(el("span", "ui-pill", tag));
      });
      card.appendChild(tags);
    }

    var actions = el("div", "plc-card-actions");
    var editBtn = el("button", "plc-card-action plc-card-action--primary", "Edit");
    editBtn.type = "button";
    editBtn.setAttribute("data-card-edit", place.id);
    actions.appendChild(editBtn);
    card.appendChild(actions);
    return card;
  }

  function renderPlaces() {
    var host = $("places-view");
    var countBadge = $("result-count");
    var clearSearch = $("search-clear");
    if (!host) return;
    if (clearSearch) clearSearch.hidden = !state.query;
    syncFilterChips();
    renderYearFilters();

    var rows = Core.filterPlaces(state.doc, {
      category: state.category,
      year: state.year,
      wouldReturn: state.wouldReturn,
      query: state.query,
      view: state.view,
    });
    if (countBadge) {
      countBadge.textContent = rows.length + (rows.length === 1 ? " place" : " places");
    }

    host.textContent = "";
    var totalActive = Core.filterPlaces(state.doc, { view: state.view }).length;

    if (!rows.length) {
      var empty = el("div", "ui-card plc-empty");
      if (totalActive === 0) {
        empty.appendChild(el("h3", "", "No places logged yet"));
        empty.appendChild(el("p", "", "Add a café, trail, city walk, or weekend trip to start this year's map."));
        var addBtn = el("button", "ui-btn", "+ Add place");
        addBtn.type = "button";
        addBtn.setAttribute("data-empty-add", "1");
        empty.appendChild(addBtn);
      } else {
        empty.appendChild(el("h3", "", "No matching places"));
        empty.appendChild(el("p", "", "Try another name, city, tag, or reset the filters."));
        var resetBtn = el("button", "ui-btn ui-btn-ghost", "Clear filters");
        resetBtn.type = "button";
        resetBtn.setAttribute("data-clear-filters", "1");
        empty.appendChild(resetBtn);
      }
      host.appendChild(empty);
      return;
    }

    var todayDay = today();
    if (state.view === "timeline") {
      var timeline = el("div", "plc-timeline");
      Core.groupTimeline(rows).forEach(function (group) {
        var section = el("section", "plc-month");
        var head = el("div", "plc-month-head");
        head.appendChild(el("h3", "", group.label));
        head.appendChild(el("span", "ui-pill tnum", String(group.rows.length)));
        section.appendChild(head);
        var list = el("ul", "plc-timeline-list");
        group.rows.forEach(function (row) {
          var item = el("li", "plc-timeline-item");
          item.setAttribute("data-card-id", row.place.id);
          item.tabIndex = 0;
          item.setAttribute("role", "button");
          item.appendChild(el("span", "plc-timeline-date tnum", Core.formatShortDate(row.place.visitedOn, todayDay)));
          var body = el("div");
          body.appendChild(el("strong", "", row.place.name));
          body.appendChild(el("p", "plc-card-loc", Core.locationLabel(row.place) + " · " + Core.categoryLabel(row.place.category)));
          if (row.place.takeaway) body.appendChild(el("p", "plc-card-takeaway", row.place.takeaway));
          item.appendChild(body);
          list.appendChild(item);
        });
        section.appendChild(list);
        timeline.appendChild(section);
      });
      host.appendChild(timeline);
      return;
    }

    var grid = el("div", "plc-grid");
    rows.forEach(function (row) {
      grid.appendChild(placeCard(row, todayDay));
    });
    host.appendChild(grid);
  }

  function render() {
    updateDemoBanner();
    renderSummary();
    renderPlaces();
  }

  function openModal(id) {
    var modal = $(id);
    if (!modal) return;
    hideToast();
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("plc-modal-open");
  }

  function closeModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    var anyOpen = ["place-sheet", "backup-sheet"].some(function (mid) {
      var m = $(mid);
      return m && !m.hidden;
    });
    if (!anyOpen) document.body.classList.remove("plc-modal-open");
  }

  function syncCategoryUI(category) {
    state.formCategory = category;
    document.querySelectorAll("[data-place-cat]").forEach(function (btn) {
      var on = btn.getAttribute("data-place-cat") === category;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function syncRatingUI(rating) {
    state.formRating = rating;
    document.querySelectorAll("[data-rating]").forEach(function (btn) {
      var value = Number(btn.getAttribute("data-rating"));
      var on = value <= rating && rating > 0;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", value === rating ? "true" : "false");
    });
  }

  function updateVisitHint() {
    var hint = $("place-visit-hint");
    if (!hint) return;
    var prior = Core.findPriorVisit(
      state.doc,
      {
        name: $("place-name").value,
        city: $("place-city").value,
        country: $("place-country").value,
      },
      $("place-id").value
    );
    if (prior) {
      hint.hidden = false;
      hint.textContent = "Return visit · last logged " + Core.formatShortDate(prior.visitedOn, today()) + ".";
    } else {
      hint.hidden = true;
      hint.textContent = "";
    }
  }

  function clearFormErrors() {
    ["place-name-err", "place-location-err", "place-date-err", "place-rating-err"].forEach(function (id) {
      var node = $(id);
      if (node) node.hidden = true;
    });
  }

  function openPlaceSheet(place) {
    var isEdit = !!place;
    state.formMode = isEdit ? "edit" : "create";
    $("place-sheet-eyebrow").textContent = isEdit ? "Edit visit" : "New visit";
    $("place-sheet-title").textContent = isEdit ? "Edit " + place.name : "Add place";
    $("place-submit-btn").textContent = isEdit ? "Save changes" : "Add place";
    $("place-delete-btn").hidden = !isEdit;
    $("place-id").value = isEdit ? place.id : "";
    $("place-name").value = isEdit ? place.name : "";
    $("place-city").value = isEdit ? place.city : "";
    $("place-country").value = isEdit ? place.country : "";
    $("place-date").value = isEdit ? place.visitedOn : today();
    $("place-companions").value = isEdit ? place.companions : "";
    $("place-takeaway").value = isEdit ? place.takeaway : "";
    $("place-tags").value = isEdit ? (place.tags || []).join(", ") : "";
    $("place-would-return").checked = isEdit ? !!place.wouldReturn : true;
    $("place-date").max = today();
    clearFormErrors();
    syncCategoryUI(isEdit ? place.category : "city");
    syncRatingUI(isEdit ? place.rating : 0);
    updateVisitHint();
    openModal("place-sheet");
    setTimeout(function () {
      var input = $("place-name");
      if (input) input.focus();
    }, 30);
  }

  function downloadBackup() {
    var text = Core.exportDocument(state.doc);
    var blob = new Blob([text], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "places.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 500);
    $("backup-status").textContent = "Downloaded places.json";
  }

  function importBackupFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var imported = Core.importDocument(String(reader.result || ""), Core.lisbonNow());
        var merged = Core.mergeDocuments(imported, state.doc, Core.lisbonNow());
        commitDoc(merged);
        $("backup-status").textContent = "Imported and merged " + imported.places.length + " records.";
        showToast({ message: "Imported places backup" });
      } catch (err) {
        $("backup-status").textContent = err && err.message ? err.message : "Could not import that file.";
      }
    };
    reader.readAsText(file);
  }

  function bindEvents() {
    document.addEventListener("click", function (event) {
      var target = event.target && event.target.closest ? event.target.closest("button, [data-card-id], label") : null;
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

      if (target.id === "btn-add-place" || target.hasAttribute("data-empty-add")) {
        openPlaceSheet(null);
        return;
      }

      if (target.id === "btn-backup") {
        $("backup-status").textContent = "";
        openModal("backup-sheet");
        return;
      }

      if (target.id === "btn-export") {
        downloadBackup();
        return;
      }

      if (target.hasAttribute("data-view")) {
        state.view = target.getAttribute("data-view") || "explore";
        render();
        return;
      }

      if (target.hasAttribute("data-category") && target.closest("#category-filters")) {
        state.category = target.getAttribute("data-category") || "all";
        render();
        return;
      }

      if (target.hasAttribute("data-year")) {
        state.year = target.getAttribute("data-year") || "all";
        render();
        return;
      }

      if (target.hasAttribute("data-return")) {
        state.wouldReturn = target.getAttribute("data-return") || "all";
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
        state.year = "all";
        state.wouldReturn = "all";
        state.query = "";
        var searchEl = $("search-input");
        if (searchEl) searchEl.value = "";
        render();
        return;
      }

      if (target.hasAttribute("data-card-edit")) {
        event.stopPropagation();
        openPlaceSheet(findPlace(target.getAttribute("data-card-edit")));
        return;
      }

      if (target.hasAttribute("data-card-id")) {
        openPlaceSheet(findPlace(target.getAttribute("data-card-id")));
        return;
      }

      if (target.hasAttribute("data-close-modal")) {
        closeModal(target.getAttribute("data-close-modal"));
        return;
      }

      if (target.hasAttribute("data-place-cat")) {
        syncCategoryUI(target.getAttribute("data-place-cat"));
        return;
      }

      if (target.hasAttribute("data-rating")) {
        syncRatingUI(Number(target.getAttribute("data-rating")));
        $("place-rating-err").hidden = true;
        return;
      }

      if (target.id === "place-delete-btn") {
        var delId = $("place-id").value;
        var removed = findPlace(delId);
        if (!removed) return;
        closeModal("place-sheet");
        commitDoc(Core.softDeletePlace(state.doc, delId));
        showToast({
          message: "Removed " + removed.name,
          placeId: delId,
          undoType: "place",
        });
        return;
      }

      if (target.hasAttribute("data-toast-action") && target.getAttribute("data-toast-action") === "undo" && state.toastContext) {
        var ctx = state.toastContext;
        hideToast();
        if (ctx.undoType === "place" && ctx.placeId) {
          commitDoc(Core.restorePlace(state.doc, ctx.placeId));
        }
      }
    });

    document.addEventListener("submit", function (event) {
      var form = event.target;
      if (!form || form.id !== "place-form") return;
      event.preventDefault();
      var payload = {
        name: $("place-name").value,
        city: $("place-city").value,
        country: $("place-country").value,
        category: state.formCategory,
        visitedOn: $("place-date").value,
        rating: state.formRating,
        companions: $("place-companions").value,
        takeaway: $("place-takeaway").value,
        wouldReturn: $("place-would-return").checked,
        tags: $("place-tags").value,
      };
      var checked = Core.validatePlaceInput(payload, today());
      $("place-name-err").hidden = !checked.errors.name;
      $("place-location-err").hidden = !checked.errors.location;
      $("place-date-err").hidden = !checked.errors.visitedOn;
      $("place-date-err").textContent = checked.errors.visitedOn || "Choose a valid visit date.";
      $("place-rating-err").hidden = !checked.errors.rating;
      if (!checked.ok) {
        if (checked.errors.name) $("place-name").focus();
        return;
      }

      try {
        if (state.formMode === "edit" && $("place-id").value) {
          var updated = Core.updatePlace(state.doc, $("place-id").value, payload, { today: today(), now: Core.lisbonNow() });
          commitDoc(updated.doc);
          closeModal("place-sheet");
          showToast({ message: "Updated " + updated.place.name });
        } else {
          var added = Core.addPlace(state.doc, payload, { today: today(), now: Core.lisbonNow() });
          commitDoc(added.doc);
          closeModal("place-sheet");
          showToast({ message: "Logged " + added.place.name });
        }
      } catch (err) {
        showToast({ message: err && err.message ? err.message : "Could not save place" });
      }
    });

    var searchInput = $("search-input");
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        state.query = searchInput.value;
        renderPlaces();
      });
    }

    ["place-name", "place-city", "place-country"].forEach(function (id) {
      var input = $(id);
      if (!input) return;
      input.addEventListener("input", updateVisitHint);
    });

    var importFile = $("import-file");
    if (importFile) {
      importFile.addEventListener("change", function () {
        var file = importFile.files && importFile.files[0];
        importBackupFile(file);
        importFile.value = "";
      });
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (!$("place-sheet").hidden) {
          closeModal("place-sheet");
          return;
        }
        if (!$("backup-sheet").hidden) {
          closeModal("backup-sheet");
        }
      }
      if (event.key === "Enter" || event.key === " ") {
        var card = event.target && event.target.hasAttribute && event.target.hasAttribute("data-card-id")
          ? event.target
          : null;
        if (card && event.target.tagName !== "BUTTON") {
          event.preventDefault();
          openPlaceSheet(findPlace(card.getAttribute("data-card-id")));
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

    return root.GhSync.fetchJson(cfg, "places")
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
    bindEvents();
    state.summaryYear = today().slice(0, 4);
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

  if (typeof document !== "undefined" && document.getElementById && document.getElementById("places-view")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
