/**
 * Books & Takeaways — DOM controller & GitHub progress-sync wiring.
 */
(function (root) {
  "use strict";

  var Core = root.BooksCore;
  if (!Core && typeof require === "function") Core = require("./core.js");

  var BANNER_DISMISS_KEY = "books-demo-banner-dismissed";

  var state = {
    doc: null,
    demo: true,
    shelf: "reading",
    query: "",
    openDetailId: null,
    bookFormMode: "create",
    bookStatus: "want",
    highlight: null,
    saving: false,
    pendingSave: false,
    toastTimer: 0,
    toastContext: null,
    editingTakeawayId: null,
    editingQuoteId: null,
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
    return root.GhSync && typeof root.GhSync.readConfig === "function" ? root.GhSync.readConfig() : null;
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

  function findBook(id) {
    var list = (state.doc && state.doc.books) || [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i].id === id && list[i].deleted !== true) return list[i];
    }
    return null;
  }

  function starsText(rating) {
    var n = Core.normalizeRating(rating);
    if (!n) return "";
    return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
  }

  function progressLabel(book) {
    var p = Core.progressOf(book);
    if (p.mode === "pages" && p.totalPages) {
      return (p.currentPage || 0) + " / " + p.totalPages + " · " + p.percent + "%";
    }
    return p.percent + "%";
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

  function showToast(message, undoFn) {
    var toast = $("toast");
    if (!toast) return;
    hideToast();
    toast.appendChild(el("p", "bk-toast-msg", message));
    if (typeof undoFn === "function") {
      var undo = el("button", "bk-toast-btn", "Undo");
      undo.type = "button";
      undo.addEventListener("click", function () {
        hideToast();
        undoFn();
      });
      toast.appendChild(undo);
    }
    toast.hidden = false;
    state.toastTimer = setTimeout(hideToast, 4200);
  }

  function openModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("bk-modal-open");
  }

  function closeModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    if ($("detail-drawer").hidden && $("book-sheet").hidden) {
      document.body.classList.remove("bk-modal-open");
    }
    if (id === "detail-drawer") {
      state.openDetailId = null;
      state.editingTakeawayId = null;
      state.editingQuoteId = null;
    }
  }

  function setBookStatusChips(status) {
    state.bookStatus = Core.normalizeStatus(status);
    var chips = document.querySelectorAll("[data-book-status]");
    chips.forEach(function (chip) {
      var on = chip.getAttribute("data-book-status") === state.bookStatus;
      chip.classList.toggle("is-active", on);
      chip.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function fillBookForm(book) {
    $("book-id").value = book ? book.id : "";
    $("book-title").value = book ? book.title : "";
    $("book-author").value = book ? book.author : "";
    $("book-current-page").value = book && book.currentPage != null ? String(book.currentPage) : "";
    $("book-total-pages").value = book && book.totalPages != null ? String(book.totalPages) : "";
    $("book-progress").value = book ? String(Core.progressOf(book).percent) : "";
    $("book-tags").value = book ? (book.tags || []).join(", ") : "";
    $("book-title-err").hidden = true;
    setBookStatusChips(book ? book.status : "want");
    $("book-sheet-eyebrow").textContent = book ? "Edit book" : "New book";
    $("book-sheet-title").textContent = book ? "Update this book" : "Add a book";
    $("book-submit-btn").textContent = book ? "Save book" : "Add book";
    state.bookFormMode = book ? "edit" : "create";
  }

  function openBookSheet(book) {
    fillBookForm(book || null);
    openModal("book-sheet");
    setTimeout(function () {
      $("book-title").focus();
    }, 20);
  }

  function readBookForm() {
    return {
      title: $("book-title").value,
      author: $("book-author").value,
      status: state.bookStatus,
      currentPage: $("book-current-page").value,
      totalPages: $("book-total-pages").value,
      progressPercent: $("book-progress").value,
      tags: $("book-tags").value,
    };
  }

  function renderHero() {
    var stats = Core.computeStats(state.doc, today());
    $("goal-year-label").textContent = stats.year + " reading goal";
    $("goal-progress-label").textContent = stats.finishedThisYear + " / " + stats.yearlyGoal;
    $("goal-input").value = String(stats.yearlyGoal);
    $("goal-progress-fill").style.width = stats.goalPercent + "%";
    $("goal-progressbar").setAttribute("aria-valuenow", String(stats.goalPercent));
    $("stat-takeaways").textContent = String(stats.takeawayCount);
    $("stat-takeaways-sub").textContent = stats.takeawayCount === 1 ? "lesson captured" : "lessons captured";
    $("stat-quotes").textContent = String(stats.quoteCount);
    $("stat-reading").textContent = String(stats.readingCount);
    $("stat-reading-sub").textContent = stats.averageReadingProgress + "% average";
    Object.keys(stats.shelfCounts).forEach(function (shelf) {
      var node = document.querySelector('[data-shelf-count="' + shelf + '"]');
      if (node) node.textContent = String(stats.shelfCounts[shelf]);
    });
  }

  function refreshHighlight(force) {
    if (!force && state.highlight) {
      var stillThere = Core.collectTakeaways(state.doc, { preferFinished: false }).some(function (item) {
        return item.id === state.highlight.id;
      });
      if (stillThere) return;
    }
    state.highlight = Core.pickRandomTakeaway(state.doc);
  }

  function renderHighlight() {
    refreshHighlight(false);
    var text = $("highlight-text");
    var meta = $("highlight-meta");
    meta.textContent = "";
    if (!state.highlight) {
      text.textContent = "Finish a book and capture a takeaway to resurface it here.";
      return;
    }
    text.textContent = state.highlight.text;
    var btn = el("button", "", state.highlight.title);
    btn.type = "button";
    btn.addEventListener("click", function () {
      openDetail(state.highlight.bookId);
    });
    meta.appendChild(btn);
    if (state.highlight.author) {
      meta.appendChild(document.createTextNode(" · " + state.highlight.author));
    }
  }

  function renderShelves() {
    document.querySelectorAll("[data-shelf]").forEach(function (tab) {
      var on = tab.getAttribute("data-shelf") === state.shelf;
      tab.classList.toggle("is-active", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  function renderGrid() {
    var grid = $("book-grid");
    var shelf = state.query ? "all" : state.shelf;
    var books = Core.filterBooks(state.doc, { shelf: shelf, query: state.query });
    $("library-count").textContent = String(books.length);
    $("search-clear").hidden = !state.query;
    grid.textContent = "";
    if (!books.length) {
      grid.appendChild(
        el(
          "p",
          "bk-empty",
          state.query ? "No books match that search." : "This shelf is empty. Add a book to get started."
        )
      );
      return;
    }
    books.forEach(function (book) {
      var card = el("button", "ui-card bk-card");
      card.type = "button";
      card.setAttribute("data-card-id", book.id);
      card.appendChild(el("span", "bk-cover", Core.initialsOf(book.title)));
      var body = el("div", "bk-card-body");
      body.appendChild(el("h3", "bk-card-title", book.title));
      body.appendChild(el("p", "bk-card-author", book.author || "Unknown author"));
      var meta = el("p", "bk-card-meta");
      var pill = el("span", "ui-pill bk-status-pill--" + book.status, Core.statusLabel(book.status));
      meta.appendChild(pill);
      if (book.rating) {
        meta.appendChild(document.createTextNode(" "));
        meta.appendChild(el("span", "bk-stars", starsText(book.rating)));
      }
      var takeaways = Core.activeTakeaways(book).length;
      meta.appendChild(
        document.createTextNode(" · " + takeaways + (takeaways === 1 ? " takeaway" : " takeaways"))
      );
      body.appendChild(meta);
      if (book.status === "reading" || book.status === "finished") {
        var bar = el("div", "bk-card-progress");
        var fill = el("div", "bk-card-progress-fill");
        fill.style.width = Core.progressOf(book).percent + "%";
        bar.appendChild(fill);
        body.appendChild(bar);
        body.appendChild(el("p", "bk-card-meta tnum", progressLabel(book)));
      }
      if (book.tags && book.tags.length) {
        var tags = el("div", "bk-tag-row");
        book.tags.slice(0, 3).forEach(function (tag) {
          tags.appendChild(el("span", "ui-pill", tag));
        });
        body.appendChild(tags);
      }
      card.appendChild(body);
      card.addEventListener("click", function () {
        openDetail(book.id);
      });
      grid.appendChild(card);
    });
  }

  function renderFeed() {
    var section = $("takeaway-feed-section");
    var feedEl = $("takeaway-feed");
    var query = state.query;
    if (!query) {
      section.hidden = true;
      feedEl.textContent = "";
      return;
    }
    var hits = Core.takeawayFeed(state.doc, query);
    section.hidden = false;
    $("feed-count").textContent = String(hits.length);
    feedEl.textContent = "";
    if (!hits.length) {
      feedEl.appendChild(el("p", "bk-empty", "No takeaways or quotes match that search."));
      return;
    }
    hits.forEach(function (hit) {
      var item = el("button", "ui-card bk-feed-item");
      item.type = "button";
      item.appendChild(
        el("span", "ui-pill bk-feed-kind" + (hit.kind === "quote" ? " bk-feed-kind--quote" : ""), hit.kind === "quote" ? "Quote" : "Takeaway")
      );
      item.appendChild(el("p", "bk-feed-text", hit.kind === "quote" ? "“" + hit.text + "”" : hit.text));
      item.appendChild(
        el(
          "p",
          "bk-card-meta",
          hit.title + (hit.author ? " · " + hit.author : "") + (hit.page ? " · p. " + hit.page : "")
        )
      );
      item.addEventListener("click", function () {
        openDetail(hit.bookId);
      });
      feedEl.appendChild(item);
    });
  }

  function field(labelText, input) {
    var wrap = el("label", "bk-detail-field");
    wrap.appendChild(el("span", "bk-label", labelText));
    wrap.appendChild(input);
    return wrap;
  }

  function renderDetail() {
    var book = state.openDetailId ? findBook(state.openDetailId) : null;
    var rootEl = $("detail-content");
    if (!rootEl) return;
    rootEl.textContent = "";
    if (!book) return;

    var head = el("div", "bk-detail-head");
    var titles = el("div");
    titles.appendChild(el("p", "bk-eyebrow", Core.statusLabel(book.status)));
    var title = el("h2", "bk-detail-title", book.title);
    title.id = "detail-title";
    titles.appendChild(title);
    titles.appendChild(el("p", "bk-card-author", book.author || "Unknown author"));
    head.appendChild(titles);
    var close = el("button", "bk-close-btn", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", function () {
      closeModal("detail-drawer");
    });
    head.appendChild(close);
    rootEl.appendChild(head);

    var coverRow = el("div", "bk-detail-cover-row");
    coverRow.appendChild(el("span", "bk-cover", Core.initialsOf(book.title)));
    var summary = el("div");
    summary.appendChild(el("p", "bk-card-meta tnum", progressLabel(book)));
    if (book.startedOn) summary.appendChild(el("p", "bk-card-meta", "Started " + book.startedOn));
    if (book.finishedOn) summary.appendChild(el("p", "bk-card-meta", "Finished " + book.finishedOn));
    coverRow.appendChild(summary);
    rootEl.appendChild(coverRow);

    var form = el("div", "bk-detail-form");

    var statusWrap = el("div", "bk-detail-field");
    statusWrap.appendChild(el("span", "bk-label", "Shelf"));
    var statusRow = el("div", "bk-choice-row");
    Core.STATUSES.forEach(function (status) {
      var chip = el("button", "ui-chip" + (book.status === status ? " is-active" : ""), Core.statusLabel(status));
      chip.type = "button";
      chip.setAttribute("aria-pressed", book.status === status ? "true" : "false");
      chip.addEventListener("click", function () {
        commitDoc(Core.updateBook(state.doc, book.id, { status: status }, { today: today() }).doc);
        renderDetail();
      });
      statusRow.appendChild(chip);
    });
    statusWrap.appendChild(statusRow);
    form.appendChild(statusWrap);

    var ratingWrap = el("div", "bk-detail-field");
    ratingWrap.appendChild(el("span", "bk-label", "Rating"));
    var ratingRow = el("div", "bk-rating-row");
    ratingRow.setAttribute("role", "group");
    ratingRow.setAttribute("aria-label", "Rating 1 to 5");
    for (var r = 1; r <= 5; r++) {
      (function (value) {
        var btn = el("button", "bk-star-btn" + (book.rating >= value ? " is-on" : ""), "★");
        btn.type = "button";
        btn.setAttribute("aria-label", value + " star" + (value === 1 ? "" : "s"));
        btn.setAttribute("aria-pressed", book.rating >= value ? "true" : "false");
        btn.addEventListener("click", function () {
          var next = book.rating === value ? 0 : value;
          commitDoc(Core.updateBook(state.doc, book.id, { rating: next }, { today: today() }).doc);
          renderDetail();
        });
        ratingRow.appendChild(btn);
      })(r);
    }
    ratingWrap.appendChild(ratingRow);
    form.appendChild(ratingWrap);

    var pages = el("div", "bk-field-row");
    var currentInput = el("input");
    currentInput.type = "number";
    currentInput.min = "0";
    currentInput.inputMode = "numeric";
    currentInput.value = book.currentPage != null ? String(book.currentPage) : "";
    currentInput.addEventListener("change", function () {
      commitDoc(Core.updateBook(state.doc, book.id, { currentPage: currentInput.value }, { today: today() }).doc);
      renderDetail();
    });
    var totalInput = el("input");
    totalInput.type = "number";
    totalInput.min = "1";
    totalInput.inputMode = "numeric";
    totalInput.value = book.totalPages != null ? String(book.totalPages) : "";
    totalInput.addEventListener("change", function () {
      commitDoc(Core.updateBook(state.doc, book.id, { totalPages: totalInput.value }, { today: today() }).doc);
      renderDetail();
    });
    pages.appendChild(field("Current page", currentInput));
    pages.appendChild(field("Total pages", totalInput));
    form.appendChild(pages);

    var pctInput = el("input");
    pctInput.type = "number";
    pctInput.min = "0";
    pctInput.max = "100";
    pctInput.inputMode = "numeric";
    pctInput.value = String(Core.progressOf(book).percent);
    pctInput.addEventListener("change", function () {
      commitDoc(
        Core.updateBook(
          state.doc,
          book.id,
          { progressPercent: pctInput.value, currentPage: null, totalPages: book.totalPages },
          { today: today() }
        ).doc
      );
      renderDetail();
    });
    form.appendChild(field("Progress percent", pctInput));

    var dates = el("div", "bk-field-row");
    var startInput = el("input");
    startInput.type = "date";
    startInput.value = book.startedOn || "";
    startInput.addEventListener("change", function () {
      commitDoc(Core.updateBook(state.doc, book.id, { startedOn: startInput.value }, { today: today() }).doc);
      renderDetail();
    });
    var finishInput = el("input");
    finishInput.type = "date";
    finishInput.value = book.finishedOn || "";
    finishInput.addEventListener("change", function () {
      commitDoc(Core.updateBook(state.doc, book.id, { finishedOn: finishInput.value }, { today: today() }).doc);
      renderDetail();
    });
    dates.appendChild(field("Started", startInput));
    dates.appendChild(field("Finished", finishInput));
    form.appendChild(dates);

    var tagsInput = el("input");
    tagsInput.type = "text";
    tagsInput.value = (book.tags || []).join(", ");
    tagsInput.addEventListener("change", function () {
      commitDoc(Core.updateBook(state.doc, book.id, { tags: tagsInput.value }, { today: today() }).doc);
      renderDetail();
    });
    form.appendChild(field("Topic tags", tagsInput));

    var takeHead = el("div", "bk-section-head");
    takeHead.appendChild(el("h3", "bk-detail-title", "Key Takeaways"));
    form.appendChild(takeHead);

    var takeList = el("ol", "bk-takeaway-list");
    var takeaways = Core.activeTakeaways(book);
    takeaways.forEach(function (item, index) {
      var li = el("li", "bk-takeaway-item");
      var top = el("div", "bk-takeaway-top");
      top.appendChild(el("span", "bk-takeaway-index tnum", String(index + 1)));
      if (state.editingTakeawayId === item.id) {
        var edit = el("input", "bk-inline-input");
        edit.type = "text";
        edit.value = item.text;
        edit.maxLength = 400;
        edit.addEventListener("keydown", function (event) {
          if (event.key === "Enter") {
            event.preventDefault();
            try {
              commitDoc(Core.updateTakeaway(state.doc, book.id, item.id, edit.value).doc);
              state.editingTakeawayId = null;
              renderDetail();
            } catch (err) {
              showToast(err.message || "Could not save takeaway");
            }
          }
        });
        top.appendChild(edit);
        setTimeout(function () {
          edit.focus();
        }, 10);
      } else {
        top.appendChild(el("p", "bk-takeaway-text", item.text));
      }
      li.appendChild(top);
      var actions = el("div", "bk-item-actions");
      var up = el("button", "bk-mini-btn", "Up");
      up.type = "button";
      up.disabled = index === 0;
      up.addEventListener("click", function () {
        commitDoc(Core.moveTakeaway(state.doc, book.id, item.id, -1).doc);
        renderDetail();
      });
      var down = el("button", "bk-mini-btn", "Down");
      down.type = "button";
      down.disabled = index === takeaways.length - 1;
      down.addEventListener("click", function () {
        commitDoc(Core.moveTakeaway(state.doc, book.id, item.id, 1).doc);
        renderDetail();
      });
      var editBtn = el("button", "bk-mini-btn", state.editingTakeawayId === item.id ? "Save" : "Edit");
      editBtn.type = "button";
      editBtn.addEventListener("click", function () {
        if (state.editingTakeawayId === item.id) {
          var input = li.querySelector("input");
          try {
            commitDoc(Core.updateTakeaway(state.doc, book.id, item.id, input ? input.value : item.text).doc);
            state.editingTakeawayId = null;
            renderDetail();
          } catch (err) {
            showToast(err.message || "Could not save takeaway");
          }
        } else {
          state.editingTakeawayId = item.id;
          renderDetail();
        }
      });
      var del = el("button", "bk-mini-btn bk-btn-danger", "Delete");
      del.type = "button";
      del.addEventListener("click", function () {
        var prev = state.doc;
        commitDoc(Core.deleteTakeaway(state.doc, book.id, item.id).doc);
        renderDetail();
        showToast("Takeaway removed", function () {
          commitDoc(prev);
          renderDetail();
        });
      });
      actions.appendChild(up);
      actions.appendChild(down);
      actions.appendChild(editBtn);
      actions.appendChild(del);
      li.appendChild(actions);
      takeList.appendChild(li);
    });
    form.appendChild(takeList);

    var addTake = el("div", "bk-inline-add");
    var takeInput = el("input", "bk-inline-input");
    takeInput.type = "text";
    takeInput.maxLength = 400;
    takeInput.placeholder = "Add a crisp, actionable takeaway…";
    var takeAddBtn = el("button", "ui-btn", "Add takeaway");
    takeAddBtn.type = "button";
    takeAddBtn.addEventListener("click", function () {
      try {
        commitDoc(Core.addTakeaway(state.doc, book.id, takeInput.value).doc);
        renderDetail();
      } catch (err) {
        showToast(err.message || "Could not add takeaway");
      }
    });
    addTake.appendChild(takeInput);
    addTake.appendChild(takeAddBtn);
    form.appendChild(addTake);

    var quoteHead = el("div", "bk-section-head");
    quoteHead.appendChild(el("h3", "bk-detail-title", "Favorite Quotes"));
    form.appendChild(quoteHead);

    var quoteList = el("ul", "bk-quote-list");
    Core.activeQuotes(book).forEach(function (item) {
      var li = el("li", "bk-quote-item");
      if (state.editingQuoteId === item.id) {
        var qEdit = el("input", "bk-inline-input");
        qEdit.type = "text";
        qEdit.value = item.text;
        qEdit.maxLength = 500;
        li.appendChild(qEdit);
      } else {
        li.appendChild(el("p", "bk-quote-text", "“" + item.text + "”"));
        if (item.page) li.appendChild(el("p", "bk-card-meta tnum", "p. " + item.page));
      }
      var qActions = el("div", "bk-item-actions");
      var qEditBtn = el("button", "bk-mini-btn", state.editingQuoteId === item.id ? "Save" : "Edit");
      qEditBtn.type = "button";
      qEditBtn.addEventListener("click", function () {
        if (state.editingQuoteId === item.id) {
          var input = li.querySelector("input");
          try {
            commitDoc(Core.updateQuote(state.doc, book.id, item.id, { text: input ? input.value : item.text }).doc);
            state.editingQuoteId = null;
            renderDetail();
          } catch (err) {
            showToast(err.message || "Could not save quote");
          }
        } else {
          state.editingQuoteId = item.id;
          renderDetail();
        }
      });
      var qDel = el("button", "bk-mini-btn bk-btn-danger", "Delete");
      qDel.type = "button";
      qDel.addEventListener("click", function () {
        var prev = state.doc;
        commitDoc(Core.deleteQuote(state.doc, book.id, item.id).doc);
        renderDetail();
        showToast("Quote removed", function () {
          commitDoc(prev);
          renderDetail();
        });
      });
      qActions.appendChild(qEditBtn);
      qActions.appendChild(qDel);
      li.appendChild(qActions);
      quoteList.appendChild(li);
    });
    form.appendChild(quoteList);

    var addQuote = el("div", "bk-inline-add");
    var quoteInput = el("input", "bk-inline-input");
    quoteInput.type = "text";
    quoteInput.maxLength = 500;
    quoteInput.placeholder = "Save a favorite quote…";
    var quotePage = el("input", "bk-inline-input");
    quotePage.type = "number";
    quotePage.min = "1";
    quotePage.placeholder = "Page (optional)";
    var quoteAddBtn = el("button", "ui-btn ui-btn-ghost", "Add quote");
    quoteAddBtn.type = "button";
    quoteAddBtn.addEventListener("click", function () {
      try {
        commitDoc(Core.addQuote(state.doc, book.id, { text: quoteInput.value, page: quotePage.value }).doc);
        renderDetail();
      } catch (err) {
        showToast(err.message || "Could not add quote");
      }
    });
    addQuote.appendChild(quoteInput);
    addQuote.appendChild(quotePage);
    addQuote.appendChild(quoteAddBtn);
    form.appendChild(addQuote);

    var actions = el("div", "bk-detail-actions");
    var editBook = el("button", "ui-btn ui-btn-ghost", "Edit details");
    editBook.type = "button";
    editBook.addEventListener("click", function () {
      closeModal("detail-drawer");
      openBookSheet(book);
    });
    var deleteBook = el("button", "ui-btn ui-btn-ghost bk-btn-danger", "Delete book");
    deleteBook.type = "button";
    deleteBook.addEventListener("click", function () {
      var prev = state.doc;
      closeModal("detail-drawer");
      commitDoc(Core.softDeleteBook(state.doc, book.id));
      showToast("Book removed", function () {
        commitDoc(prev);
      });
    });
    actions.appendChild(deleteBook);
    actions.appendChild(editBook);
    form.appendChild(actions);

    rootEl.appendChild(form);
  }

  function openDetail(id) {
    if (!findBook(id)) return;
    state.openDetailId = id;
    state.editingTakeawayId = null;
    state.editingQuoteId = null;
    renderDetail();
    openModal("detail-drawer");
  }

  function render() {
    if (!state.doc) return;
    updateDemoBanner();
    renderHero();
    renderHighlight();
    renderShelves();
    renderGrid();
    renderFeed();
    if (state.openDetailId) renderDetail();
  }

  function bindEvents() {
    $("btn-add-book").addEventListener("click", function () {
      openBookSheet(null);
    });

    $("btn-shuffle-takeaway").addEventListener("click", function () {
      refreshHighlight(true);
      renderHighlight();
    });

    $("search-input").addEventListener("input", function (event) {
      state.query = event.target.value || "";
      renderGrid();
      renderFeed();
    });

    $("search-clear").addEventListener("click", function () {
      state.query = "";
      $("search-input").value = "";
      renderGrid();
      renderFeed();
      $("search-input").focus();
    });

    $("shelf-tabs").addEventListener("click", function (event) {
      var tab = event.target.closest("[data-shelf]");
      if (!tab) return;
      state.shelf = Core.normalizeShelf(tab.getAttribute("data-shelf"));
      renderShelves();
      renderGrid();
    });

    $("goal-input").addEventListener("change", function () {
      commitDoc(Core.setYearlyGoal(state.doc, $("goal-input").value));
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

    $("book-status-chips").addEventListener("click", function (event) {
      var chip = event.target.closest("[data-book-status]");
      if (!chip) return;
      setBookStatusChips(chip.getAttribute("data-book-status"));
    });

    $("book-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var payload = readBookForm();
      if (!String(payload.title || "").trim()) {
        $("book-title-err").hidden = false;
        $("book-title").focus();
        return;
      }
      $("book-title-err").hidden = true;
      try {
        if (state.bookFormMode === "edit" && $("book-id").value) {
          commitDoc(Core.updateBook(state.doc, $("book-id").value, payload, { today: today() }).doc);
        } else {
          var added = Core.addBook(state.doc, payload, { today: today() });
          state.shelf = added.book.status;
          commitDoc(added.doc);
        }
        closeModal("book-sheet");
      } catch (err) {
        showToast(err.message || "Could not save book");
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (!$("book-sheet").hidden) {
        closeModal("book-sheet");
        return;
      }
      if (!$("detail-drawer").hidden) closeModal("detail-drawer");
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

  if (typeof document !== "undefined" && document.getElementById && document.getElementById("book-grid")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
