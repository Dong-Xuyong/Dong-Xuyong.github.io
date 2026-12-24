/**
 * Life Admin — DOM controller & GitHub progress-sync wiring.
 */
(function (root) {
  "use strict";

  var Core = root.LifeAdminCore;
  if (!Core && typeof require === "function") Core = require("./core.js");

  var BANNER_DISMISS_KEY = "life-admin-demo-banner-dismissed";

  var state = {
    doc: null,
    demo: true,
    category: "all",
    query: "",
    bucket: "all",
    formMode: "create",
    formCategory: "bureaucracy",
    formRecurrence: "none",
    saving: false,
    pendingSave: false,
    toastTimer: 0,
    undoDoc: null,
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
        setStatus("Offline cache");
        return state.doc;
      });
  }

  function persist(nextDoc) {
    state.doc = nextDoc;
    render();
    return saveToSync();
  }

  function hideToast() {
    var toast = $("toast");
    if (state.toastTimer) {
      root.clearTimeout(state.toastTimer);
      state.toastTimer = 0;
    }
    if (toast) {
      toast.hidden = true;
      toast.textContent = "";
    }
    state.undoDoc = null;
  }

  function showToast(message, undoDoc) {
    var toast = $("toast");
    if (!toast) return;
    hideToast();
    toast.hidden = false;
    toast.appendChild(el("span", "", message));
    if (undoDoc) {
      state.undoDoc = undoDoc;
      var undo = el("button", "", "Undo");
      undo.type = "button";
      undo.addEventListener("click", function () {
        if (!state.undoDoc) return;
        persist(state.undoDoc);
        hideToast();
      });
      toast.appendChild(undo);
    }
    state.toastTimer = root.setTimeout(hideToast, 4200);
  }

  function pillClassFor(bucket) {
    if (bucket === "overdue") return "ui-pill la-pill-overdue tnum";
    if (bucket === "dueSoon") return "ui-pill la-pill-soon tnum";
    if (bucket === "completed") return "ui-pill la-pill-done tnum";
    return "ui-pill la-pill-upcoming tnum";
  }

  function countdownFor(item, day) {
    if (Core.bucketFor(item, day) === "completed") return "done";
    return Core.countdownLabel(Core.daysUntil(item, day));
  }

  function renderItem(item, day) {
    var bucket = Core.bucketFor(item, day);
    var card = el("article", "la-item");
    card.setAttribute("data-item-id", item.id);

    var top = el("div", "la-item-top");
    var title = el("h3", "la-item-title", item.title);
    var count = el("span", pillClassFor(bucket), countdownFor(item, day));
    top.appendChild(title);
    top.appendChild(count);
    card.appendChild(top);

    var meta = el("div", "la-item-meta");
    meta.appendChild(el("span", "ui-pill la-cat-" + item.category, Core.categoryLabel(item.category)));
    meta.appendChild(el("span", "ui-pill tnum", Core.formatShortDate(item.dueDate, day)));
    meta.appendChild(el("span", "ui-pill", Core.recurrenceLabel(item.recurrence)));
    if (Core.inReminderWindow(item, day) && bucket !== "completed") {
      meta.appendChild(el("span", "ui-pill tnum", "remind " + item.reminderLeadDays + "d"));
    }
    var progress = Core.checklistProgress(item);
    if (progress.total) {
      meta.appendChild(el("span", "ui-pill tnum", progress.done + "/" + progress.total + " steps"));
    }
    card.appendChild(meta);

    if (item.notes) card.appendChild(el("p", "la-item-notes", item.notes));
    if (item.portalUrl) {
      var link = el("a", "la-item-portal", "Open portal");
      link.href = item.portalUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      card.appendChild(link);
    }

    if (item.checklist && item.checklist.length) {
      var list = el("ul", "la-checklist");
      item.checklist.forEach(function (step) {
        var li = el("li");
        var label = el("label", "la-check" + (step.done ? " is-done" : ""));
        var box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !!step.done;
        box.disabled = bucket === "completed";
        box.addEventListener("change", function () {
          persist(Core.toggleChecklistStep(state.doc, item.id, step.id, { now: Core.lisbonNow() }).doc);
        });
        label.appendChild(box);
        label.appendChild(el("span", "", step.text));
        li.appendChild(label);
        list.appendChild(li);
      });
      card.appendChild(list);
    }

    var actions = el("div", "la-item-actions");
    if (bucket === "completed") {
      var reopen = el("button", "ui-btn ui-btn-ghost", "Reopen");
      reopen.type = "button";
      reopen.addEventListener("click", function () {
        persist(Core.reopenItem(state.doc, item.id, { now: Core.lisbonNow() }).doc);
      });
      actions.appendChild(reopen);
    } else {
      var complete = el("button", "ui-btn", "Complete");
      complete.type = "button";
      complete.addEventListener("click", function () {
        var before = state.doc;
        var result = Core.completeItem(state.doc, item.id, { today: day, now: Core.lisbonNow() });
        persist(result.doc);
        if (result.advanced) {
          showToast("Logged and moved to " + Core.formatShortDate(result.item.dueDate, day), before);
        } else {
          showToast("Marked complete", before);
        }
      });
      actions.appendChild(complete);

      [3, 7].forEach(function (days) {
        var snooze = el("button", "ui-btn ui-btn-ghost tnum", "+" + days + "d");
        snooze.type = "button";
        snooze.setAttribute("aria-label", "Snooze " + days + " days");
        snooze.addEventListener("click", function () {
          var before = state.doc;
          persist(Core.snoozeItem(state.doc, item.id, days, { now: Core.lisbonNow() }).doc);
          showToast("Snoozed +" + days + "d", before);
        });
        actions.appendChild(snooze);
      });
    }

    var edit = el("button", "ui-btn ui-btn-ghost", "Edit");
    edit.type = "button";
    edit.addEventListener("click", function () {
      openSheet("edit", item.id);
    });
    actions.appendChild(edit);
    card.appendChild(actions);
    return card;
  }

  function renderSection(bucket, items, day) {
    var section = el("section", "ui-card la-section");
    section.setAttribute("data-bucket-section", bucket);
    var head = el("div", "la-section-head");
    var copy = el("div");
    copy.appendChild(el("p", "la-eyebrow", bucket === "dueSoon" ? "Next 14 days" : "Queue"));
    copy.appendChild(el("h2", "", Core.BUCKET_META[bucket].label));
    head.appendChild(copy);
    head.appendChild(el("span", "ui-pill la-count-pill tnum", String(items.length)));
    section.appendChild(head);

    if (!items.length) {
      section.appendChild(el("p", "la-empty", "Nothing in this bucket."));
      return section;
    }
    var list = el("div", "la-list");
    items.forEach(function (item) {
      list.appendChild(renderItem(item, day));
    });
    section.appendChild(list);
    return section;
  }

  function render() {
    if (!state.doc) return;
    var day = today();
    var stats = Core.computeStats(state.doc, day);
    var groups = Core.groupByBucket(
      state.doc,
      { category: state.category, query: state.query },
      day
    );

    $("stat-overdue").textContent = String(stats.overdue);
    $("stat-due-soon").textContent = String(stats.dueSoon);
    $("stat-upcoming").textContent = String(stats.upcoming);
    $("stat-completed").textContent = String(stats.completed);

    document.querySelectorAll("[data-bucket]").forEach(function (btn) {
      var active = state.bucket === btn.getAttribute("data-bucket");
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    document.querySelectorAll("[data-category]").forEach(function (btn) {
      var cat = btn.getAttribute("data-category");
      var active = state.category === cat;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    document.querySelectorAll("[data-cat-count]").forEach(function (node) {
      var key = node.getAttribute("data-cat-count");
      node.textContent = String(stats.categoryCounts[key] || 0);
    });

    var search = $("search-input");
    var clear = $("search-clear");
    if (search && search.value !== state.query) search.value = state.query;
    if (clear) clear.hidden = !state.query;

    var host = $("bucket-sections");
    host.textContent = "";
    Core.BUCKETS.forEach(function (bucket) {
      if (state.bucket !== "all" && state.bucket !== bucket) return;
      host.appendChild(renderSection(bucket, groups[bucket], day));
    });

    updateDemoBanner();
  }

  function setChoice(groupSelector, attr, value) {
    document.querySelectorAll(groupSelector).forEach(function (btn) {
      var active = btn.getAttribute(attr) === value;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function openModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("la-modal-open");
  }

  function closeModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("la-modal-open");
  }

  function checklistText(item) {
    return (item.checklist || [])
      .map(function (step) {
        return step.text;
      })
      .join("\n");
  }

  function openSheet(mode, itemId) {
    state.formMode = mode;
    $("item-title-err").hidden = true;
    $("item-due-err").hidden = true;
    $("item-id").value = itemId || "";
    $("item-sheet-eyebrow").textContent = mode === "edit" ? "Edit item" : "New item";
    $("item-sheet-title").textContent = mode === "edit" ? "Edit item" : "Add item";
    $("item-submit-btn").textContent = mode === "edit" ? "Save item" : "Add item";
    $("item-delete-btn").hidden = mode !== "edit";

    if (mode === "edit") {
      var item = (state.doc.items || []).filter(function (row) {
        return row.id === itemId;
      })[0];
      if (!item) return;
      $("item-title").value = item.title;
      $("item-due").value = item.dueDate;
      $("item-lead").value = String(item.reminderLeadDays);
      $("item-checklist").value = checklistText(item);
      $("item-notes").value = item.notes || "";
      $("item-portal").value = item.portalUrl || "";
      state.formCategory = item.category;
      state.formRecurrence = item.recurrence;
    } else {
      $("item-form").reset();
      $("item-id").value = "";
      $("item-due").value = today();
      $("item-lead").value = "14";
      state.formCategory = "bureaucracy";
      state.formRecurrence = "none";
    }
    setChoice("[data-item-cat]", "data-item-cat", state.formCategory);
    setChoice("[data-item-rec]", "data-item-rec", state.formRecurrence);
    openModal("item-sheet");
    $("item-title").focus();
  }

  function readForm() {
    return {
      title: $("item-title").value,
      category: state.formCategory,
      dueDate: $("item-due").value,
      reminderLeadDays: $("item-lead").value,
      recurrence: state.formRecurrence,
      checklist: $("item-checklist").value,
      notes: $("item-notes").value,
      portalUrl: $("item-portal").value,
    };
  }

  function bindEvents() {
    $("btn-add").addEventListener("click", function () {
      openSheet("create");
    });

    $("search-input").addEventListener("input", function (event) {
      state.query = event.target.value || "";
      render();
    });

    $("search-clear").addEventListener("click", function () {
      state.query = "";
      $("search-input").value = "";
      render();
      $("search-input").focus();
    });

    $("category-filters").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-category]");
      if (!btn) return;
      state.category = btn.getAttribute("data-category");
      render();
    });

    document.querySelector(".la-buckets").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-bucket]");
      if (!btn) return;
      var next = btn.getAttribute("data-bucket");
      state.bucket = state.bucket === next ? "all" : next;
      render();
    });

    $("demo-banner-dismiss").addEventListener("click", function () {
      var store = storage();
      if (store) {
        try {
          store.setItem(BANNER_DISMISS_KEY, "1");
        } catch (e) {}
      }
      updateDemoBanner();
    });

    $("sync-refresh").addEventListener("click", function () {
      loadFromRemote();
    });

    document.querySelectorAll("[data-close-modal]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeModal(btn.getAttribute("data-close-modal"));
      });
    });

    $("item-category-chips").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-item-cat]");
      if (!btn) return;
      state.formCategory = btn.getAttribute("data-item-cat");
      setChoice("[data-item-cat]", "data-item-cat", state.formCategory);
    });

    $("item-recurrence-chips").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-item-rec]");
      if (!btn) return;
      state.formRecurrence = btn.getAttribute("data-item-rec");
      setChoice("[data-item-rec]", "data-item-rec", state.formRecurrence);
    });

    document.querySelector(".la-lead-presets").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-lead-preset]");
      if (!btn) return;
      $("item-lead").value = btn.getAttribute("data-lead-preset");
    });

    $("item-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var input = readForm();
      var titleOk = !!String(input.title || "").trim();
      var dueOk = Core.isValidDay(input.dueDate);
      $("item-title-err").hidden = titleOk;
      $("item-due-err").hidden = dueOk;
      if (!titleOk || !dueOk) return;
      try {
        if (state.formMode === "edit") {
          persist(Core.updateItem(state.doc, $("item-id").value, input, { now: Core.lisbonNow() }).doc);
        } else {
          persist(Core.addItem(state.doc, input, { now: Core.lisbonNow() }).doc);
        }
        closeModal("item-sheet");
      } catch (err) {
        $("item-title-err").hidden = false;
        $("item-title-err").textContent = err && err.message ? err.message : "Could not save item.";
      }
    });

    $("item-delete-btn").addEventListener("click", function () {
      var id = $("item-id").value;
      if (!id) return;
      var before = state.doc;
      persist(Core.softDeleteItem(state.doc, id, { now: Core.lisbonNow() }).doc);
      closeModal("item-sheet");
      showToast("Item deleted", before);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !$("item-sheet").hidden) closeModal("item-sheet");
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

    return root.GhSync.fetchJson(cfg, Core.APP_ID)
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

  if (typeof document !== "undefined" && document.getElementById && document.getElementById("bucket-sections")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
