/**
 * Headless UI verification for Music (Wave 2 dong-ui polish).
 * Serves repo root and drives Chrome at 390x844 mobile and 1280x800 desktop,
 * in both light and dark modes via shared `dong-ui-theme` + cross-tab storage event.
 */
var assert = require("assert");
var fs = require("fs");
var http = require("http");
var path = require("path");
var puppeteer;
try {
  puppeteer = require("puppeteer-core");
} catch (err) {
  puppeteer = require("/tmp/music-verify/node_modules/puppeteer-core");
}

var ROOT = path.join(__dirname, "..");
var MUSIC = "/music/";
var CHROME = process.env.CHROME_PATH ||
  (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : "/usr/local/bin/google-chrome");
var OUT_DIR = process.env.SCREENSHOT_DIR ||
  (fs.existsSync("/opt/cursor/artifacts") ? "/opt/cursor/artifacts" : "/tmp");
var errors = [];

function serve() {
  return new Promise(function (resolve) {
    var server = http.createServer(function (req, res) {
      var url = decodeURIComponent((req.url || "/").split("?")[0]);
      var rel = url === "/" ? "index.html" : url.replace(/^\/+/, "");
      var file = path.join(ROOT, rel);
      if (file.indexOf(ROOT) !== 0) {
        res.writeHead(403);
        res.end();
        return;
      }
      fs.stat(file, function (statErr, st) {
        var target = !statErr && st.isDirectory() ? path.join(file, "index.html") : file;
        fs.readFile(target, function (err, data) {
          if (err) {
            res.writeHead(404);
            res.end("missing");
            return;
          }
          var ext = path.extname(target);
          var types = {
            ".html": "text/html",
            ".js": "text/javascript",
            ".css": "text/css",
            ".json": "application/json",
            ".png": "image/png",
            ".svg": "image/svg+xml",
          };
          res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
          res.end(data);
        });
      });
    });
    server.listen(0, "127.0.0.1", function () {
      resolve(server);
    });
  });
}

function watch(page) {
  page.on("pageerror", function (err) { errors.push(String(err && err.message ? err.message : err)); });
  page.on("console", function (msg) {
    var text = msg.text();
    if (msg.type() !== "error") return;
    // External YouTube/LRCLIB/Google Fonts requests in headless mode are outside the app shell.
    if (/youtube|ytimg|web-share|iframe_api|lrclib|fonts\.googleapis|Failed to load resource/i.test(text)) return;
    errors.push(text);
  });
}

async function assertNoOverflow(page, label) {
  var dims = await page.evaluate(function () {
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  assert.ok(
    dims.scrollWidth <= dims.innerWidth,
    label + ": horizontal overflow detected (scrollWidth=" + dims.scrollWidth + " > innerWidth=" + dims.innerWidth + ")"
  );
}

async function cardState(page, id) {
  return page.$eval('.card[data-id="' + id + '"]', function (card) {
    var fav = card.querySelector(".card-fav");
    var plays = card.querySelector(".card-plays");
    return {
      pressed: fav && fav.getAttribute("aria-pressed"),
      label: fav && fav.getAttribute("aria-label"),
      plays: plays ? plays.textContent : "",
      hash: location.hash,
    };
  });
}

async function runViewport(browser, base, viewport, theme) {
  var tag = theme + " " + viewport.width + "x" + viewport.height;
  var context = await browser.createBrowserContext();
  var page = await context.newPage();
  watch(page);
  await page.setViewport(viewport);

  // Set shared Hub theme preference before app loads, so dong-ui/theme.js applies it natively.
  await page.goto(base + MUSIC, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.evaluate(function (next) {
    localStorage.setItem("dong-ui-theme", next);
  }, theme);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".card[data-id='midnight-city']", { timeout: 20000 });

  // 1. Verify dong-ui theme application, palette, topbar contract, and zero theme toggle.
  var shellCheck = await page.evaluate(function () {
    var root = document.documentElement;
    var bodyStyle = getComputedStyle(document.body);
    var card = document.querySelector(".card");
    var cardStyle = card ? getComputedStyle(card) : null;
    var cardRect = card ? card.getBoundingClientRect() : null;
    var topbar = document.querySelector("#topbar.dong-topbar.nav-glass");
    var hubLink = topbar ? topbar.querySelector('.dong-topbar__title a[href="/"]') : null;
    var toggleInTopbar = topbar ? topbar.querySelector(".dong-theme-toggle, [data-dong-theme-toggle]") : null;
    var toggleAnywhere = document.querySelector(".dong-theme-toggle, [data-dong-theme-toggle]");
    return {
      isDark: root.classList.contains("dark"),
      bodyBg: bodyStyle.backgroundColor,
      cardBg: cardStyle ? cardStyle.backgroundColor : "",
      cardRadius: cardStyle ? cardStyle.borderRadius : "",
      cardLeft: cardRect ? Math.round(cardRect.left) : -1,
      cardRightGap: cardRect ? Math.round(window.innerWidth - cardRect.right) : -1,
      hasTopbar: !!topbar,
      hasHubLink: !!hubLink && /Music/.test(hubLink.textContent || "") && hubLink.getAttribute("aria-label") === "Back to Hub",
      hasSeparateHubButton: !!(topbar && /← Hub/.test(topbar.textContent || "")),
      hasToggleInTopbar: !!toggleInTopbar,
      hasToggleAnywhere: !!toggleAnywhere,
    };
  });
  assert.strictEqual(shellCheck.isDark, theme === "dark", tag + ": html.dark matches dong-ui-theme");
  assert.strictEqual(
    shellCheck.bodyBg,
    theme === "dark" ? "rgb(20, 20, 20)" : "rgb(246, 244, 239)",
    tag + ": canonical canvas color (" + shellCheck.bodyBg + ")"
  );
  assert.strictEqual(
    shellCheck.cardBg,
    theme === "dark" ? "rgb(31, 31, 31)" : "rgb(255, 255, 255)",
    tag + ": canonical card color (" + shellCheck.cardBg + ")"
  );
  assert.strictEqual(shellCheck.cardRadius, "16px", tag + ": 16px .ui-card radius");
  assert.ok(shellCheck.hasTopbar, tag + ": sticky blurred .dong-topbar.nav-glass present");
  assert.ok(shellCheck.hasHubLink, tag + ": Music title links to /");
  assert.strictEqual(shellCheck.hasSeparateHubButton, false, tag + ": no separate ← Hub button");
  assert.strictEqual(shellCheck.hasToggleInTopbar, false, tag + ": zero .dong-theme-toggle in .dong-topbar");
  assert.strictEqual(shellCheck.hasToggleAnywhere, false, tag + ": zero .dong-theme-toggle anywhere");
  if (viewport.width === 390) {
    assert.strictEqual(shellCheck.cardLeft, 16, tag + ": 16px left padding on 390px mobile");
    assert.strictEqual(shellCheck.cardRightGap, 16, tag + ": 16px right padding on 390px mobile");
  }
  await assertNoOverflow(page, tag + " list");

  // 2. Verify cross-tab storage event on `dong-ui-theme` flips theme live and restores.
  var opposite = theme === "dark" ? "light" : "dark";
  var flipped = await page.evaluate(function (next) {
    localStorage.setItem("dong-ui-theme", next);
    window.dispatchEvent(new StorageEvent("storage", {
      key: "dong-ui-theme",
      newValue: next,
      storageArea: localStorage,
    }));
    return document.documentElement.classList.contains("dark");
  }, opposite);
  assert.strictEqual(flipped, opposite === "dark", tag + ": cross-tab storage event switches theme");
  var restored = await page.evaluate(function (orig) {
    localStorage.setItem("dong-ui-theme", orig);
    window.dispatchEvent(new StorageEvent("storage", {
      key: "dong-ui-theme",
      newValue: orig,
      storageArea: localStorage,
    }));
    return document.documentElement.classList.contains("dark");
  }, theme);
  assert.strictEqual(restored, theme === "dark", tag + ": cross-tab storage event restores theme");

  // 3. Favorites toggle + filter + persistence + hidden duplicate Liked tag.
  var likedId = await page.evaluate(function () {
    var cards = Array.prototype.slice.call(document.querySelectorAll(".card[data-id]"));
    var i;
    var fav;
    for (i = 0; i < cards.length; i++) {
      fav = cards[i].querySelector(".card-fav");
      if (fav && fav.getAttribute("aria-pressed") === "true") return cards[i].getAttribute("data-id");
    }
    return "";
  });
  assert.ok(likedId, tag + ": a catalog Liked track starts favorited");

  var hasDupLikedTag = await page.$eval('.card[data-id="' + likedId + '"]', function (card) {
    var tags = Array.prototype.slice.call(card.querySelectorAll(".tag"));
    return tags.some(function (t) { return t.textContent === "Liked"; });
  });
  assert.strictEqual(hasDupLikedTag, false, tag + ": duplicate Liked tag hidden on list card");

  var beforeHash = await page.evaluate(function () { return location.hash; });
  await page.click('.card[data-id="midnight-city"] .card-fav');
  var plain = await cardState(page, "midnight-city");
  assert.strictEqual(plain.pressed, "true", tag + ": non-Liked track can be favorited");
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), beforeHash, tag + ": favorite click does not open song");
  assert.strictEqual(await page.evaluate(function () { return document.getElementById("now-title").textContent; }), "", tag + ": favorite click does not start playback");

  await page.click('.card[data-id="' + likedId + '"] .card-fav');
  var likedOff = await cardState(page, likedId);
  assert.strictEqual(likedOff.pressed, "false", tag + ": catalog Liked track can be unfavorited");

  await page.click('button[data-favorites="1"]');
  await page.waitForSelector(".card");
  var favIds = await page.$$eval(".card[data-id]", function (cards) {
    return cards.map(function (card) { return card.getAttribute("data-id"); });
  });
  assert.ok(favIds.indexOf("midnight-city") !== -1, tag + ": Favorites filter includes newly favorited track");
  assert.ok(favIds.indexOf(likedId) === -1, tag + ": Favorites filter drops unfavorited Liked track");
  var allFav = await page.$$eval(".card-fav", function (btns) {
    return btns.every(function (btn) { return btn.getAttribute("aria-pressed") === "true"; });
  });
  assert.ok(allFav, tag + ": Favorites filter shows only favorited cards");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".card");
  var persistedPlain = await cardState(page, "midnight-city");
  assert.strictEqual(persistedPlain.pressed, "true", tag + ": favorite persists across reload");
  var stillFiltered = await page.$eval('button[data-favorites="1"]', function (btn) {
    return btn.getAttribute("aria-pressed");
  });
  assert.strictEqual(stillFiltered, "true", tag + ": Favorites filter persists across reload");

  // 4. Live song counts on every category chip + click every single USE chip & Genre chip.
  await page.click('button[data-all="1"]');
  await page.waitForSelector('.card[data-id="midnight-city"]');
  var totalCount = await page.$$eval(".card[data-id]", function (cards) { return cards.length; });
  var catalogEntries = JSON.parse(fs.readFileSync(path.join(__dirname, "data/music.json"), "utf8"));
  assert.strictEqual(totalCount, catalogEntries.length, tag + ": All view renders entire catalog");

  // Verify every chip in #chip-row has a .chip-count badge with tabular-nums and no wrapping glitches.
  var chipAudit = await page.evaluate(function () {
    var chips = Array.prototype.slice.call(document.querySelectorAll("#chip-row .chip"));
    return chips.map(function (btn) {
      var countEl = btn.querySelector(".chip-count");
      var rect = btn.getBoundingClientRect();
      var countStyle = countEl ? getComputedStyle(countEl) : null;
      return {
        all: btn.hasAttribute("data-all"),
        fav: btn.hasAttribute("data-favorites"),
        group: btn.getAttribute("data-group") || "",
        value: btn.getAttribute("data-value") || "",
        countText: countEl ? countEl.textContent : null,
        tabular: countStyle ? countStyle.fontVariantNumeric : "",
        height: Math.round(rect.height),
      };
    });
  });
  assert.ok(chipAudit.length > 20, tag + ": category chips rendered in #chip-row");
  chipAudit.forEach(function (c) {
    assert.ok(c.countText !== null && /^\d+$/.test(c.countText), tag + ": chip has numeric .chip-count (" + (c.group || (c.all ? "all" : "favorites")) + ":" + c.value + ")");
    assert.ok(c.tabular.indexOf("tabular-nums") !== -1, tag + ": .chip-count uses tabular-nums");
    assert.ok(c.height <= 46, tag + ": chip stays single-line without wrapping (height=" + c.height + " for " + c.group + ":" + c.value + ")");
    if (c.all) assert.strictEqual(Number(c.countText), catalogEntries.length, tag + ": All chip count matches catalog length");
  });

  // Click every single USE chip and verify rendered cards match both catalog and chip badge.
  var useOrder = ["driving", "gym", "focus", "rest", "workout", "karaoke", "party"];
  for (var ui = 0; ui < useOrder.length; ui++) {
    var useId = useOrder[ui];
    var expectedUseCount = catalogEntries.filter(function (e) {
      return Array.isArray(e.use) && e.use.indexOf(useId) !== -1;
    }).length;
    var chipSel = '#chip-row button[data-group="use"][data-value="' + useId + '"]';
    var badgeCount = await page.$eval(chipSel + " .chip-count", function (el) { return Number(el.textContent); });
    assert.strictEqual(badgeCount, expectedUseCount, tag + ": USE chip " + useId + " badge matches catalog (" + badgeCount + ")");
    await page.$eval(chipSel, function (btn) { btn.click(); });
    await page.waitForSelector(".card[data-id]");
    var renderedUseCount = await page.$$eval(".card[data-id]", function (cards) { return cards.length; });
    assert.strictEqual(renderedUseCount, expectedUseCount, tag + ": USE chip " + useId + " renders exact count (" + renderedUseCount + ")");
    await assertNoOverflow(page, tag + " use=" + useId);
    // Toggle off so each USE chip is verified cleanly on its own.
    await page.$eval(chipSel, function (btn) { btn.click(); });
  }

  // Genre filtering check + badge count match.
  await page.click('button[data-all="1"]');
  await page.waitForSelector('.card[data-id="midnight-city"]');
  var rockBadge = await page.$eval('#chip-row button[data-group="genre"][data-value="Rock"] .chip-count', function (el) {
    return Number(el.textContent);
  });
  await page.$eval('#chip-row button[data-group="genre"][data-value="Rock"]', function (btn) { btn.click(); });
  await page.waitForSelector(".card");
  var rockCount = await page.$$eval(".card[data-id]", function (cards) { return cards.length; });
  assert.strictEqual(rockCount, rockBadge, tag + ": Rock genre chip count matches rendered cards (" + rockCount + ")");
  assert.ok(rockCount > 0 && rockCount < totalCount, tag + ": Rock genre chip filters list (" + rockCount + " < " + totalCount + ")");
  await page.click('button[data-all="1"]');
  await page.waitForSelector('.card[data-id="midnight-city"]');

  // 5. Play counts (Play on YouTube + in-app play), Stats modal, and Most Played sort.
  await page.evaluate(function () { window.open = function () { return null; }; });
  await page.click("#play-yt");
  await page.waitForFunction(function () {
    try {
      var plays = JSON.parse(localStorage.getItem("music-plays") || "{}");
      return plays["midnight-city"] === 1;
    } catch (err) { return false; }
  });
  await page.click("#play-yt");
  var playsAfterYt = await page.evaluate(function () {
    return JSON.parse(localStorage.getItem("music-plays") || "{}")["midnight-city"];
  });
  assert.strictEqual(playsAfterYt, 1, tag + ": Play on YouTube counts once per session");

  // Play Strobe (2nd track) in-app, return to list, verify both counts and Most Played sort.
  await page.$eval('.card[data-id="strobe"] .card-link', function (el) { el.click(); });
  await page.waitForFunction(function () {
    return document.getElementById("now-title").textContent === "Strobe";
  }, { timeout: 10000 });
  await assertNoOverflow(page, tag + " detail");

  // 6. Karaoke view on song detail page.
  await page.waitForSelector("#lyrics-fullscreen", { timeout: 10000 });
  await page.click("#lyrics-fullscreen");
  await page.waitForSelector("#karaoke:not([hidden])", { timeout: 5000 });
  var karaokeCheck = await page.evaluate(function () {
    var ov = document.getElementById("karaoke");
    var st = getComputedStyle(ov);
    return {
      bg: st.backgroundColor,
      title: document.getElementById("karaoke-title").textContent,
    };
  });
  assert.strictEqual(karaokeCheck.bg, "rgb(11, 11, 12)", tag + ": karaoke overlay stays clean & dark");
  assert.strictEqual(karaokeCheck.title, "Strobe", tag + ": karaoke shows active song title");
  await assertNoOverflow(page, tag + " karaoke");
  if (viewport.width === 390 && theme === "light") {
    await page.screenshot({ path: path.join(OUT_DIR, "music-390-karaoke.png"), fullPage: false });
  }
  await page.click("#karaoke-close");
  await page.waitForSelector("#karaoke[hidden]", { timeout: 5000 });

  if (viewport.width === 390 && theme === "light") {
    await page.evaluate(function () {
      window.scrollTo(0, 0);
      return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
    });
    await page.screenshot({ path: path.join(OUT_DIR, "music-390-detail-light.png"), fullPage: false });
  }

  // Return to list via #back-btn.
  assert.strictEqual(await page.$eval("#back-btn", function (btn) { return btn.hidden; }), false, tag + ": #back-btn visible on detail view");
  await page.click("#back-btn");
  await page.waitForSelector('.card[data-id="strobe"] .card-plays');

  // Re-open Strobe again so it has 1 play (same session, no double count), then play Midnight City once more (new session -> 2 plays).
  var strobeState = await cardState(page, "strobe");
  assert.ok(/1 play/.test(strobeState.plays), tag + ": Strobe play count renders on card");
  var midnightState = await cardState(page, "midnight-city");
  assert.ok(/1 play/.test(midnightState.plays), tag + ": Midnight City play count renders on card");

  // Open Stats modal and verify summary + Most Played sort reorders list.
  await page.click("#stats-open");
  await page.waitForSelector("#stats-sheet:not([hidden])");
  await assertNoOverflow(page, tag + " stats sheet");
  var statsText = await page.$eval("#stats-body", function (el) { return el.textContent; });
  assert.ok(statsText.indexOf("Total plays") !== -1, tag + ": stats show Total plays");
  assert.ok(statsText.indexOf("Tracks played") !== -1, tag + ": stats show Tracks played");
  assert.ok(statsText.indexOf("Strobe") !== -1, tag + ": stats list played track");

  if (viewport.width === 390) {
    await page.screenshot({ path: path.join(OUT_DIR, "music-390-stats-" + theme + ".png"), fullPage: false });
  }

  await page.$eval("#stats-sort", function (btn) { btn.click(); });
  var sortPressed = await page.$eval("#stats-sort", function (btn) { return btn.getAttribute("aria-pressed"); });
  assert.strictEqual(sortPressed, "true", tag + ": Most Played sort activates");
  await page.click("#stats-close");
  await page.waitForSelector("#stats-sheet[hidden]");
  var firstCardHasPlays = await page.$eval(".card[data-id]", function (card) {
    return !!card.querySelector(".card-plays");
  });
  assert.strictEqual(firstCardHasPlays, true, tag + ": Most Played sort puts a played track first");

  // Verify Filters sheet opens, every sheet chip has a numeric count without wrapping, and zero overflow.
  await page.click("#filters-open");
  await page.waitForSelector("#sheet:not([hidden])");
  var sheetChipAudit = await page.evaluate(function () {
    var chips = Array.prototype.slice.call(document.querySelectorAll("#sheet-body .chip"));
    return chips.map(function (btn) {
      var countEl = btn.querySelector(".chip-count");
      var rect = btn.getBoundingClientRect();
      return {
        label: btn.textContent,
        countText: countEl ? countEl.textContent : null,
        height: Math.round(rect.height),
      };
    });
  });
  assert.ok(sheetChipAudit.length > 30, tag + ": Filters sheet renders all category chips");
  sheetChipAudit.forEach(function (c) {
    assert.ok(c.countText !== null && /^\d+$/.test(c.countText), tag + ": sheet chip has numeric count (" + c.label + ")");
    assert.ok(c.height <= 46, tag + ": sheet chip stays single-line (" + c.label + " height=" + c.height + ")");
  });
  if (viewport.width === 390) {
    await page.screenshot({ path: path.join(OUT_DIR, "music-390-filters-" + theme + ".png"), fullPage: false });
  }
  await assertNoOverflow(page, tag + " filters sheet");
  await page.click("#filters-close");
  await page.waitForSelector("#sheet[hidden]");

  // Verify persistence across reload and 44px heart tap target.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.card[data-id="midnight-city"] .card-plays');
  var afterReload = await cardState(page, "midnight-city");
  assert.ok(/1 play/.test(afterReload.plays), tag + ": play count persists across reload");

  var favBox = await page.$eval('.card[data-id="midnight-city"] .card-fav', function (btn) {
    var r = btn.getBoundingClientRect();
    return { w: r.width, h: r.height };
  });
  assert.ok(favBox.w >= 44 && favBox.h >= 44, tag + ": favorite tap target is 44px (" + favBox.w + "x" + favBox.h + ")");

  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({
    path: path.join(OUT_DIR, "music-" + viewport.width + "-" + theme + ".png"),
    fullPage: false,
  });
  await verifyPlayerExpand(page, tag, viewport, theme);
  await page.close();
  await context.close();
}

async function verifyPlayerExpand(page, tag, viewport, theme) {
  await page.goto(page.url().split("#")[0], { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".card[data-id='midnight-city']", { timeout: 20000 });
  await page.$eval('.card[data-id="midnight-city"] .card-link', function (el) { el.click(); });
  await page.waitForFunction(function () {
    return document.getElementById("now-title").textContent.length > 0;
  }, { timeout: 10000 });
  await page.click("#back-btn");
  await page.waitForSelector('.card[data-id="midnight-city"]');
  await page.waitForSelector("#player-expand-btn:not([hidden])", { timeout: 5000 });

  var compact = await page.evaluate(function () {
    var btn = document.getElementById("player-expand-btn");
    var mini = document.getElementById("mini-expand");
    var wrap = document.getElementById("player-wrap");
    var frame = wrap && wrap.querySelector("iframe");
    var btnRect = btn.getBoundingClientRect();
    var miniRect = mini.getBoundingClientRect();
    return {
      btnW: btnRect.width,
      btnH: btnRect.height,
      miniH: miniRect.height,
      wrapParent: wrap && wrap.parentNode === document.body,
      expanded: wrap && wrap.classList.contains("is-expanded"),
      overlayHidden: document.getElementById("player-expand").hidden,
      allow: frame ? frame.getAttribute("allow") || "" : "",
      allowFs: frame ? frame.hasAttribute("allowfullscreen") : null,
      title: document.getElementById("now-title").textContent,
      artist: document.getElementById("now-artist").textContent,
    };
  });
  assert.ok(compact.btnW >= 44 && compact.btnH >= 44, tag + ": expand tap target is 44px (" + compact.btnW + "x" + compact.btnH + ")");
  assert.ok(compact.miniH >= 44, tag + ": song-info expand target is 44px tall (" + compact.miniH + ")");
  assert.strictEqual(compact.wrapParent, true, tag + ": player stays parked on body before expand");
  assert.strictEqual(compact.expanded, false, tag + ": player starts compact");
  assert.strictEqual(compact.overlayHidden, true, tag + ": expand overlay starts hidden");
  assert.ok(compact.title.length > 0, tag + ": mini player shows the current song");
  if (compact.allow) {
    assert.ok(compact.allow.indexOf("fullscreen") !== -1, tag + ": iframe allow includes fullscreen");
    assert.strictEqual(compact.allowFs, true, tag + ": iframe has allowfullscreen");
  }
  await assertNoOverflow(page, tag + " compact mini player");
  await page.screenshot({
    path: path.join(OUT_DIR, "music-" + viewport.width + "x" + viewport.height + "-" + theme + "-mini.png"),
    fullPage: false,
  });

  await page.click("#player-expand-btn");
  await page.waitForSelector("#player-expand:not([hidden])", { timeout: 5000 });
  await page.waitForFunction(function () {
    var wrap = document.getElementById("player-wrap");
    return wrap && wrap.classList.contains("is-expanded");
  });
  var opened = await page.evaluate(function () {
    var ov = document.getElementById("player-expand");
    var wrap = document.getElementById("player-wrap");
    var close = document.getElementById("player-expand-close");
    var slot = document.getElementById("expand-player");
    var ovRect = ov.getBoundingClientRect();
    var wrapRect = wrap.getBoundingClientRect();
    var slotRect = slot.getBoundingClientRect();
    var closeRect = close.getBoundingClientRect();
    var st = getComputedStyle(ov);
    return {
      hidden: ov.hidden,
      position: st.position,
      ovW: ovRect.width,
      ovH: ovRect.height,
      wrapW: wrapRect.width,
      wrapH: wrapRect.height,
      slotW: slotRect.width,
      slotH: slotRect.height,
      closeW: closeRect.width,
      closeH: closeRect.height,
      wrapParent: wrap.parentNode === document.body,
      title: document.getElementById("expand-title").textContent,
      artist: document.getElementById("expand-artist").textContent,
      nowTitle: document.getElementById("now-title").textContent,
      nowArtist: document.getElementById("now-artist").textContent,
      bodyLocked: document.body.classList.contains("player-expanded"),
      overlayZ: Number(st.zIndex),
      topbarZ: Number(getComputedStyle(document.getElementById("topbar")).zIndex),
      closeTop: close.getBoundingClientRect().top,
      wrapTop: wrapRect.top,
    };
  });
  assert.strictEqual(opened.hidden, false, tag + ": expand overlay is visible");
  assert.strictEqual(opened.position, "fixed", tag + ": expand overlay is position fixed");
  assert.ok(opened.ovW >= viewport.width - 1, tag + ": expand overlay fills viewport width");
  assert.ok(opened.ovH >= viewport.height - 1, tag + ": expand overlay fills viewport height");
  assert.ok(opened.overlayZ > opened.topbarZ, tag + ": expand overlay sits above the topbar");
  assert.ok(opened.closeTop >= 0 && opened.wrapTop >= opened.closeTop + 40, tag + ": minimize stays above the live video");
  assert.ok(opened.wrapW >= opened.slotW - 2 && opened.wrapH >= opened.slotH - 2, tag + ": live player fills the expand slot");
  assert.ok(opened.wrapH > 120, tag + ": expanded player is larger than the mini thumbnail");
  assert.ok(opened.closeW >= 44 && opened.closeH >= 44, tag + ": minimize tap target is 44px");
  assert.strictEqual(opened.wrapParent, true, tag + ": expand does not reparent the iframe");
  assert.strictEqual(opened.title, opened.nowTitle, tag + ": expanded player shows song title");
  assert.strictEqual(opened.artist, opened.nowArtist, tag + ": expanded player shows artist");
  assert.ok(opened.title.length > 0, tag + ": expanded player title is not empty");
  assert.strictEqual(opened.bodyLocked, true, tag + ": body scroll is locked while expanded");
  await assertNoOverflow(page, tag + " expanded player");
  await page.screenshot({
    path: path.join(OUT_DIR, "music-" + viewport.width + "x" + viewport.height + "-" + theme + "-expanded.png"),
    fullPage: false,
  });

  await page.click("#player-expand-close");
  await page.waitForSelector("#player-expand[hidden]", { timeout: 5000 });
  var closed = await page.evaluate(function () {
    var wrap = document.getElementById("player-wrap");
    return {
      overlayHidden: document.getElementById("player-expand").hidden,
      expanded: wrap.classList.contains("is-expanded"),
      wrapParent: wrap.parentNode === document.body,
      title: document.getElementById("now-title").textContent,
      bodyLocked: document.body.classList.contains("player-expanded"),
    };
  });
  assert.strictEqual(closed.overlayHidden, true, tag + ": minimize hides the expand overlay");
  assert.strictEqual(closed.expanded, false, tag + ": minimize returns to the compact player");
  assert.strictEqual(closed.wrapParent, true, tag + ": minimize keeps the iframe parked on body");
  assert.ok(closed.title.length > 0, tag + ": song stays in the mini player after minimize");
  assert.strictEqual(closed.bodyLocked, false, tag + ": body scroll unlocks after minimize");
  await assertNoOverflow(page, tag + " minimized player");

  await page.click("#mini-expand");
  await page.waitForSelector("#player-expand:not([hidden])", { timeout: 5000 });
  await page.keyboard.press("Escape");
  await page.waitForSelector("#player-expand[hidden]", { timeout: 5000 });
  assert.strictEqual(
    await page.evaluate(function () { return document.getElementById("player-wrap").classList.contains("is-expanded"); }),
    false,
    tag + ": Escape minimizes the expanded player"
  );
  await assertNoOverflow(page, tag + " after escape minimize");
}

async function runLandscapeShell(browser, base, theme) {
  var viewport = { width: 844, height: 390, isMobile: true, hasTouch: true };
  var tag = theme + " 844x390";
  var context = await browser.createBrowserContext();
  var page = await context.newPage();
  watch(page);
  await page.setViewport(viewport);
  await page.goto(base + MUSIC, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.evaluate(function (next) {
    localStorage.setItem("dong-ui-theme", next);
  }, theme);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".card[data-id='midnight-city']", { timeout: 20000 });
  var shellCheck = await page.evaluate(function () {
    var topbar = document.querySelector("#topbar.dong-topbar.nav-glass");
    var hubLink = topbar ? topbar.querySelector('.dong-topbar__title a[href="/"]') : null;
    return {
      isDark: document.documentElement.classList.contains("dark"),
      hasHubLink: !!hubLink && /Music/.test(hubLink.textContent || ""),
      hasToggleAnywhere: !!document.querySelector(".dong-theme-toggle, [data-dong-theme-toggle]"),
    };
  });
  assert.strictEqual(shellCheck.isDark, theme === "dark", tag + ": html.dark matches dong-ui-theme");
  assert.ok(shellCheck.hasHubLink, tag + ": Music title links to Hub");
  assert.strictEqual(shellCheck.hasToggleAnywhere, false, tag + ": zero theme toggle in Music");
  await assertNoOverflow(page, tag + " list");
  await verifyPlayerExpand(page, tag, viewport, theme);
  await page.close();
  await context.close();
}

(async function () {
  var server = await serve();
  var port = server.address().port;
  var base = "http://127.0.0.1:" + port;
  var browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"],
  });
  try {
    await runViewport(browser, base, { width: 390, height: 844, isMobile: true, hasTouch: true }, "light");
    await runViewport(browser, base, { width: 390, height: 844, isMobile: true, hasTouch: true }, "dark");
    await runLandscapeShell(browser, base, "light");
    await runLandscapeShell(browser, base, "dark");
    await runViewport(browser, base, { width: 1280, height: 800 }, "light");
    await runViewport(browser, base, { width: 1280, height: 800 }, "dark");
    assert.deepStrictEqual(errors, [], "zero console errors or JS exceptions: " + errors.join(" | "));
    console.log("verify-ui ok (screenshots in " + OUT_DIR + ")");
  } finally {
    await browser.close();
    server.close();
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
