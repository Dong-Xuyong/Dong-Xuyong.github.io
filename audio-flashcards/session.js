/**
 * Practice session queue. The daily goal is 20. Study more is 10.
 *
 * A session ends at the goal, or when no studyable card is left.
 * It does not end at 16/20 or 18/20 while cards are still available:
 * continueAfterAdvance returns "topup" and the caller appends more cards.
 * Cards rated Again stay available for the same session.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.AudioSession = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var GOAL = 20;
  var EXTRA = 10;

  function num(value) {
    return typeof value === "number" && isFinite(value) ? value : 0;
  }

  function reviewsNeeded(opts) {
    opts = opts || {};
    var reviewed = num(opts.reviewedToday);
    if (opts.mode === "extra") {
      var done = reviewed - num(opts.reviewsAtStart);
      if (done < 0) done = 0;
      var target = opts.extraTarget > 0 ? opts.extraTarget : EXTRA;
      return done >= target ? 0 : target - done;
    }
    var room = GOAL - reviewed;
    return room > 0 ? room : 0;
  }

  /**
   * index is already advanced past the card just rated.
   * available is how many studyable cards are not still waiting in the queue.
   * Returns "goal", "card", "topup", "widen", or "short".
   */
  function continueAfterAdvance(opts) {
    opts = opts || {};
    var need = reviewsNeeded(opts);
    var index = num(opts.index);
    var len = num(opts.queueLength);
    if (need <= 0) return "goal";
    if (index < len) return "card";
    if (num(opts.available) > 0) return "topup";
    if (opts.canWiden) return "widen";
    return "short";
  }

  function aheadSet(queue, index) {
    var set = {};
    var i;
    for (i = index; i < queue.length; i++) {
      if (queue[i]) set[queue[i]] = true;
    }
    return set;
  }

  /**
   * Studyable ids, skipping ones already waiting at or after index.
   * againIds are cards rated Again this session; they stay studyable
   * even when spaced repetition pushed their due time forward.
   */
  function availableIds(cardIds, queue, index, againIds, blocked) {
    var ahead = aheadSet(queue, index);
    var again = againIds || {};
    var block = blocked || {};
    var fresh = [];
    var replay = [];
    var i;
    var id;
    for (i = 0; i < cardIds.length; i++) {
      id = cardIds[i];
      if (ahead[id]) continue;
      if (again[id]) replay.push(id);
      else if (!block[id]) fresh.push(id);
    }
    return fresh.length ? fresh : replay;
  }

  function topUp(queue, index, cardIds, againIds, blocked, need) {
    var have = queue.length - index;
    if (have < 0) have = 0;
    var missing = need - have;
    if (missing <= 0) return 0;
    var more = availableIds(cardIds, queue, index, againIds, blocked);
    var added = 0;
    var i;
    for (i = 0; i < more.length && added < missing; i++) {
      queue.push(more[i]);
      added += 1;
    }
    return added;
  }

  /**
   * Run a whole session over card ids. rate(id, reviewedSoFar) returns
   * "again" or "good". Ends "goal" at 20 (or the extra target), or "short"
   * only when nothing studyable remains.
   */
  function runSession(cardIds, opts) {
    opts = opts || {};
    var mode = opts.mode === "extra" ? "extra" : "goal";
    var reviewed = num(opts.reviewedToday);
    var startAt = reviewed;
    var extraTarget = opts.extraTarget > 0 ? opts.extraTarget : EXTRA;
    var again = {};
    var blocked = {};
    var queue = [];
    var index = 0;
    var steps = 0;
    var ids = Array.isArray(cardIds) ? cardIds.slice() : [];

    function state() {
      return {
        mode: mode,
        reviewedToday: reviewed,
        reviewsAtStart: startAt,
        extraTarget: extraTarget,
        index: index,
        queueLength: queue.length,
        available: availableIds(ids, queue, index, again, blocked).length,
        canWiden: false,
      };
    }

    topUp(queue, index, ids, again, blocked, reviewsNeeded(state()));

    while (steps < 500) {
      steps += 1;
      var step = continueAfterAdvance(state());
      if (step === "goal") return { reviewed: reviewed, ended: "goal" };
      if (step === "short" || step === "widen") return { reviewed: reviewed, ended: "short" };
      if (step === "topup") {
        var added = topUp(queue, index, ids, again, blocked, reviewsNeeded(state()));
        if (!added) return { reviewed: reviewed, ended: "short" };
        continue;
      }
      var card = queue[index];
      var rating = typeof opts.rate === "function" ? opts.rate(card, reviewed) : "good";
      if (rating === "again") {
        again[card] = true;
        delete blocked[card];
      } else {
        blocked[card] = true;
        delete again[card];
      }
      reviewed += 1;
      index += 1;
    }
    return { reviewed: reviewed, ended: "cap" };
  }

  return {
    GOAL: GOAL,
    EXTRA: EXTRA,
    reviewsNeeded: reviewsNeeded,
    continueAfterAdvance: continueAfterAdvance,
    availableIds: availableIds,
    topUp: topUp,
    runSession: runSession,
  };
});
