/**
 * Headless UI check for favorites, play counts, and listening stats.
 * Serves music/ and drives Chrome at mobile and desktop sizes, light and dark.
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
var CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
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
        var types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };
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
    // YouTube's iframe and headless playback are outside the app shell.
    if (/youtube|ytimg|web-share|iframe_api|Failed to load resource/i.test(text)) return;
    errors.push(text);
  });
}

async function setTheme(page, theme) {
  await page.evaluate(function (next) {
    document.documentElement.classList.toggle("dark", next === "dark");
    try { localStorage.setItem("dong-ui-theme", next); } catch (err) {}
  }, theme);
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
  var context = await browser.createBrowserContext();
  var page = await context.newPage();
  watch(page);
  await page.setViewport(viewport);
  await page.goto(base + MUSIC, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".card[data-id='midnight-city']", { timeout: 20000 });
  await setTheme(page, theme);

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
  assert.ok(likedId, theme + " " + viewport.width + ": a catalog Liked track starts favorited");

  var beforeHash = await page.evaluate(function () { return location.hash; });
  await page.click('.card[data-id="midnight-city"] .card-fav');
  var plain = await cardState(page, "midnight-city");
  assert.strictEqual(plain.pressed, "true", "non-Liked track can be favorited");
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), beforeHash, "favorite click does not open the song");
  assert.strictEqual(await page.evaluate(function () { return document.getElementById("now-title").textContent; }), "", "favorite click does not start playback");

  await page.click('.card[data-id="' + likedId + '"] .card-fav');
  var likedOff = await cardState(page, likedId);
  assert.strictEqual(likedOff.pressed, "false", "catalog Liked track can be unfavorited");

  await page.click('button[data-favorites="1"]');
  await page.waitForSelector(".card");
  var favIds = await page.$$eval(".card[data-id]", function (cards) {
    return cards.map(function (card) { return card.getAttribute("data-id"); });
  });
  assert.ok(favIds.indexOf("midnight-city") !== -1, "Favorites filter includes a newly favorited track");
  assert.ok(favIds.indexOf(likedId) === -1, "Favorites filter drops an unfavorited Liked track");
  favIds.forEach(function (id) {
    // every visible card is favorited
  });
  var allFav = await page.$$eval(".card-fav", function (btns) {
    return btns.every(function (btn) { return btn.getAttribute("aria-pressed") === "true"; });
  });
  assert.ok(allFav, "Favorites filter shows only favorited cards");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".card");
  await setTheme(page, theme);
  var persistedPlain = await cardState(page, "midnight-city");
  assert.strictEqual(persistedPlain.pressed, "true", "favorite persists across reload");
  var stillFiltered = await page.$eval('button[data-favorites="1"]', function (btn) {
    return btn.getAttribute("aria-pressed");
  });
  assert.strictEqual(stillFiltered, "true", "Favorites filter persists across reload");

  await page.click('button[data-all="1"]');
  await page.waitForSelector('.card[data-id="midnight-city"]');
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
  assert.strictEqual(playsAfterYt, 1, "Play on YouTube counts once per session");

  await page.$eval('.card[data-id="midnight-city"] .card-link', function (el) { el.click(); });
  await page.waitForFunction(function () {
    return document.getElementById("now-title").textContent.length > 0;
  }, { timeout: 10000 });
  if (!(await page.$eval("#back-btn", function (btn) { return btn.hidden; }))) {
    await page.click("#back-btn");
  } else {
    await page.evaluate(function () { location.hash = "#/"; });
  }
  await page.waitForSelector('.card[data-id="midnight-city"] .card-plays');
  var played = await cardState(page, "midnight-city");
  assert.ok(/1 play/.test(played.plays), "play count renders on the card");
  var againCount = await page.evaluate(function () {
    return JSON.parse(localStorage.getItem("music-plays") || "{}")["midnight-city"];
  });
  assert.strictEqual(againCount, 1, "same play session does not double-count");

  await page.click("#stats-open");
  await page.waitForSelector("#stats-sheet:not([hidden])");
  var statsText = await page.$eval("#stats-body", function (el) { return el.textContent; });
  assert.ok(statsText.indexOf("Total plays") !== -1, "stats show total plays");
  assert.ok(statsText.indexOf("Midnight City") !== -1, "stats list the played track");
  await page.click("#stats-close");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.card[data-id="midnight-city"]');
  await page.click('button[data-all="1"]');
  await page.waitForSelector('.card[data-id="midnight-city"] .card-plays');
  var afterReload = await cardState(page, "midnight-city");
  assert.ok(/1 play/.test(afterReload.plays), "play count persists across reload");

  var favBox = await page.$eval('.card[data-id="midnight-city"] .card-fav', function (btn) {
    var r = btn.getBoundingClientRect();
    return { w: r.width, h: r.height };
  });
  assert.ok(favBox.w >= 40 && favBox.h >= 40, "favorite tap target is at least 40px");

  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({
    path: "/tmp/music-" + viewport.width + "-" + theme + ".png",
    fullPage: false,
  });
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
    await runViewport(browser, base, { width: 1280, height: 800 }, "light");
    await runViewport(browser, base, { width: 1280, height: 800 }, "dark");
    assert.deepStrictEqual(errors, [], "zero console errors or JS exceptions: " + errors.join(" | "));
    console.log("verify-ui ok");
  } finally {
    await browser.close();
    server.close();
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
