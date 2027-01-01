/**
 * Headless pinch-to-zoom check for Music lyrics at 390x844.
 * Uses Chrome DevTools Input.dispatchTouchEvent for synthetic two-finger pinches.
 * Lyrics fixtures are generic demo lines only.
 */
var assert = require("assert");
var fs = require("fs");
var http = require("http");
var path = require("path");
var playwright;
try {
  playwright = require("playwright-core");
} catch (err) {
  playwright = require("/tmp/music-pinch/node_modules/playwright-core");
}

var ROOT = path.join(__dirname, "..");
var MUSIC = "/music/";
var CHROME = process.env.CHROME_PATH ||
  (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : "/usr/local/bin/google-chrome");
var OUT_DIR = process.env.SCREENSHOT_DIR ||
  (fs.existsSync("/opt/cursor/artifacts") ? "/opt/cursor/artifacts" : "/tmp");
var SONG_ID = "midnight-city";
var CACHE_KEY = "music-lyrics:v4:" + SONG_ID;
var SCALE_KEY = "music-lyrics-scale";
var DEMO_LINES = [];
var i;
for (i = 1; i <= 36; i++) {
  DEMO_LINES.push("Demo lyric line " + i + " for the sample song");
}
var DEMO_SYNCED = DEMO_LINES.map(function (line, idx) {
  var sec = idx * 3;
  var mm = String(Math.floor(sec / 60)).padStart(2, "0");
  var ss = String(sec % 60).padStart(2, "0");
  return "[" + mm + ":" + ss + ".00] " + line;
}).join("\n");
var DEMO_REC = {
  id: 1,
  trackName: "Midnight City",
  artistName: "M83",
  duration: 240,
  syncedLyrics: DEMO_SYNCED,
  plainLyrics: DEMO_LINES.join("\n"),
  instrumental: false,
};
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

async function lyricsMetrics(page, bodySelector, lineSelector) {
  return page.evaluate(function (sel) {
    var body = document.querySelector(sel.body);
    var line = body && body.querySelector(sel.line);
    var style = line ? getComputedStyle(line) : null;
    return {
      fontSize: style ? parseFloat(style.fontSize) : 0,
      scale: getComputedStyle(document.documentElement).getPropertyValue("--lyrics-scale").trim(),
      stored: localStorage.getItem("music-lyrics-scale"),
      pageFont: parseFloat(getComputedStyle(document.body).fontSize),
      titleFont: parseFloat(getComputedStyle(document.querySelector(".dong-topbar__title")).fontSize),
      hash: location.hash,
      lineCount: body ? body.querySelectorAll(sel.line).length : 0,
      visualScale: window.visualViewport ? window.visualViewport.scale : 1,
    };
  }, { body: bodySelector, line: lineSelector });
}

async function dispatchTouch(client, type, points) {
  await client.send("Input.dispatchTouchEvent", {
    type: type,
    touchPoints: points.map(function (pt, idx) {
      return { x: pt.x, y: pt.y, id: pt.id != null ? pt.id : idx, radiusX: 2, radiusY: 2, force: 1 };
    }),
  });
}

async function pinch(client, cx, cy, fromSpan, toSpan, steps) {
  var n;
  var t;
  var span;
  var left;
  var right;
  steps = steps || 8;
  left = { x: cx - fromSpan / 2, y: cy, id: 0 };
  right = { x: cx + fromSpan / 2, y: cy, id: 1 };
  await dispatchTouch(client, "touchStart", [left, right]);
  for (n = 1; n <= steps; n++) {
    t = n / steps;
    span = fromSpan + (toSpan - fromSpan) * t;
    left = { x: cx - span / 2, y: cy, id: 0 };
    right = { x: cx + span / 2, y: cy, id: 1 };
    await dispatchTouch(client, "touchMove", [left, right]);
  }
  await dispatchTouch(client, "touchEnd", []);
}

async function oneFingerScroll(client, x, y, dy, steps) {
  var n;
  var t;
  steps = steps || 8;
  await dispatchTouch(client, "touchStart", [{ x: x, y: y, id: 0 }]);
  for (n = 1; n <= steps; n++) {
    t = n / steps;
    await dispatchTouch(client, "touchMove", [{ x: x, y: y + dy * t, id: 0 }]);
  }
  await dispatchTouch(client, "touchEnd", []);
}

async function seedDemoLyrics(page) {
  await page.evaluate(function (payload) {
    localStorage.setItem(payload.cacheKey, JSON.stringify({
      synced: payload.synced,
      plain: payload.plain,
      instrumental: false,
      at: Date.now(),
    }));
    localStorage.removeItem(payload.scaleKey);
  }, {
    cacheKey: CACHE_KEY,
    scaleKey: SCALE_KEY,
    synced: DEMO_SYNCED,
    plain: DEMO_LINES.join("\n"),
  });
}

async function installFakes(page) {
  await page.addInitScript(function () {
    function FakePlayer(id, opts) {
      this._opts = opts || {};
      var self = this;
      this.getCurrentTime = function () { return 0; };
      this.getPlayerState = function () { return 2; };
      this.getDuration = function () { return 240; };
      this.seekTo = function () {};
      this.playVideo = function () {};
      this.pauseVideo = function () {};
      this.loadVideoById = function () {};
      this.loadPlaylist = function () {};
      this.getIframe = function () { return document.getElementById("player") || document.createElement("div"); };
      setTimeout(function () {
        if (self._opts.events && self._opts.events.onReady) self._opts.events.onReady({ target: self });
      }, 0);
    }
    window.YT = {
      Player: FakePlayer,
      PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
    };
  });
  await page.route("https://lrclib.net/**", function (route) {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(DEMO_REC),
    });
  });
  await page.route("https://www.youtube.com/iframe_api", function (route) {
    route.fulfill({ status: 200, contentType: "text/javascript", body: "/* fake youtube api */" });
  });
}

(async function main() {
  var server = await serve();
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await playwright.chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });
  var context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  var page = await context.newPage();
  var client = await context.newCDPSession(page);
  var before;
  var afterOut;
  var afterIn;
  var afterReload;
  var karaokeBefore;
  var karaokeOut;
  var karaokeIn;
  var karaokeReload;
  var box;
  var scrolled;
  watch(page);
  await installFakes(page);

  await page.goto(base + MUSIC, { waitUntil: "domcontentloaded", timeout: 60000 });
  await seedDemoLyrics(page);
  await page.goto(base + MUSIC + "#/" + SONG_ID, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("#lyrics-body .lyric-line", { timeout: 20000 });
  await page.waitForFunction(function () {
    return /Demo lyric line 1/.test(document.getElementById("lyrics-body").textContent || "");
  });

  before = await lyricsMetrics(page, "#lyrics-body", ".lyric-line");
  assert.ok(before.fontSize > 0, "song-page lyrics have a base font size");
  assert.ok(!before.stored, "pinch scale starts unset");
  await page.screenshot({ path: path.join(OUT_DIR, "music-lyrics-pinch-before.png"), fullPage: false });

  box = await page.$eval("#lyrics-body", function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: Math.min(Math.max(r.top + 80, 120), r.bottom - 20) };
  });
  await pinch(client, box.x, box.y, 70, 160, 10);
  await page.waitForTimeout(150);
  afterOut = await lyricsMetrics(page, "#lyrics-body", ".lyric-line");
  assert.ok(afterOut.fontSize > before.fontSize + 1, "pinch out grows song-page lyrics (" + before.fontSize + " -> " + afterOut.fontSize + ")");
  assert.ok(parseFloat(afterOut.scale) > 1, "pinch out raises --lyrics-scale");
  assert.strictEqual(afterOut.hash, "#/" + SONG_ID, "pinch does not change the song");
  assert.strictEqual(afterOut.pageFont, before.pageFont, "pinch does not scale body text");
  assert.strictEqual(afterOut.titleFont, before.titleFont, "pinch does not scale the app title");
  assert.ok(Math.abs(afterOut.visualScale - 1) < 0.01, "browser visual viewport stays at 1x");
  await assertNoOverflow(page, "song lyrics after pinch out");
  await page.screenshot({ path: path.join(OUT_DIR, "music-lyrics-pinch-after-out.png"), fullPage: false });

  await pinch(client, box.x, box.y, 160, 60, 10);
  await page.waitForTimeout(150);
  afterIn = await lyricsMetrics(page, "#lyrics-body", ".lyric-line");
  assert.ok(afterIn.fontSize < afterOut.fontSize - 1, "pinch in shrinks song-page lyrics (" + afterOut.fontSize + " -> " + afterIn.fontSize + ")");
  await assertNoOverflow(page, "song lyrics after pinch in");
  await page.screenshot({ path: path.join(OUT_DIR, "music-lyrics-pinch-after-in.png"), fullPage: false });

  await pinch(client, box.x, box.y, 70, 150, 8);
  await page.waitForTimeout(100);
  afterOut = await lyricsMetrics(page, "#lyrics-body", ".lyric-line");
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("#lyrics-body .lyric-line", { timeout: 20000 });
  afterReload = await lyricsMetrics(page, "#lyrics-body", ".lyric-line");
  assert.ok(Math.abs(afterReload.fontSize - afterOut.fontSize) < 0.6, "song-page lyrics scale persists after reload");
  assert.strictEqual(afterReload.stored, afterOut.stored, "localStorage keeps music-lyrics-scale across reload");

  await page.evaluate(function () { window.scrollTo(0, 0); });
  var pageScrollBefore = await page.evaluate(function () { return window.scrollY; });
  await oneFingerScroll(client, 195, 520, -220, 10);
  await page.waitForTimeout(200);
  var pageScrollAfter = await page.evaluate(function () { return window.scrollY; });
  assert.ok(pageScrollAfter > pageScrollBefore + 20, "one-finger swipe still scrolls the song page (" + pageScrollBefore + " -> " + pageScrollAfter + ")");

  await page.click("#lyrics-fullscreen");
  await page.waitForSelector("#karaoke:not([hidden]) .karaoke-line", { timeout: 8000 });
  karaokeBefore = await lyricsMetrics(page, "#karaoke-body", ".karaoke-line");
  assert.ok(karaokeBefore.lineCount > 0, "karaoke shows demo lyric lines");
  await page.screenshot({ path: path.join(OUT_DIR, "music-karaoke-pinch-before.png"), fullPage: false });
  box = await page.$eval("#karaoke-body", function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await pinch(client, box.x, box.y, 80, 170, 10);
  await page.waitForSelector("#karaoke:not([hidden]) .karaoke-line", { timeout: 8000 });
  karaokeOut = await lyricsMetrics(page, "#karaoke-body", ".karaoke-line");
  assert.ok(parseFloat(karaokeOut.scale) > parseFloat(karaokeBefore.scale), "pinch out raises karaoke --lyrics-scale");
  assert.ok(karaokeOut.fontSize > karaokeBefore.fontSize + 1, "pinch out grows karaoke lyrics (" + karaokeBefore.fontSize + " -> " + karaokeOut.fontSize + ")");
  assert.strictEqual(karaokeOut.hash, "#/" + SONG_ID, "karaoke pinch does not change the song");
  await assertNoOverflow(page, "karaoke after pinch out");
  await page.screenshot({ path: path.join(OUT_DIR, "music-karaoke-pinch-after-out.png"), fullPage: false });

  await pinch(client, box.x, box.y, 170, 70, 10);
  await page.waitForSelector("#karaoke:not([hidden]) .karaoke-line", { timeout: 8000 });
  karaokeIn = await lyricsMetrics(page, "#karaoke-body", ".karaoke-line");
  assert.ok(parseFloat(karaokeIn.scale) < parseFloat(karaokeOut.scale), "pinch in lowers karaoke --lyrics-scale");
  assert.ok(karaokeIn.fontSize < karaokeOut.fontSize - 1, "pinch in shrinks karaoke lyrics (" + karaokeOut.fontSize + " -> " + karaokeIn.fontSize + ")");
  await page.screenshot({ path: path.join(OUT_DIR, "music-karaoke-pinch-after-in.png"), fullPage: false });

  await page.$eval("#karaoke-body", function (el) { el.scrollTop = 0; });
  var karaokeScrollBefore = await page.$eval("#karaoke-body", function (el) { return el.scrollTop; });
  await oneFingerScroll(client, box.x, box.y, -180, 10);
  await page.waitForTimeout(250);
  scrolled = await page.$eval("#karaoke-body", function (el) { return el.scrollTop; });
  assert.ok(scrolled > karaokeScrollBefore + 10, "one-finger swipe still scrolls karaoke lyrics (" + karaokeScrollBefore + " -> " + scrolled + ")");

  karaokeOut = await lyricsMetrics(page, "#karaoke-body", ".karaoke-line");
  await seedDemoLyricsKeepScale(page);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("#lyrics-fullscreen", { timeout: 20000 });
  await page.click("#lyrics-fullscreen");
  await page.waitForSelector("#karaoke:not([hidden]) .karaoke-line", { timeout: 8000 });
  karaokeReload = await lyricsMetrics(page, "#karaoke-body", ".karaoke-line");
  assert.strictEqual(karaokeReload.stored, karaokeOut.stored, "karaoke scale persists in localStorage after reload");
  assert.ok(Math.abs(parseFloat(karaokeReload.scale) - parseFloat(karaokeOut.scale)) < 0.01, "karaoke --lyrics-scale persists after reload");
  await assertNoOverflow(page, "karaoke after reload");

  assert.deepStrictEqual(errors, [], "no page errors: " + errors.join(" | "));
  console.log("pinch verify ok", {
    songBefore: before.fontSize,
    songOut: afterOut.fontSize,
    songIn: afterIn.fontSize,
    songReload: afterReload.fontSize,
    karaokeBefore: karaokeBefore.fontSize,
    karaokeOut: karaokeOut.fontSize,
    karaokeIn: karaokeIn.fontSize,
    karaokeReload: karaokeReload.fontSize,
    pageScroll: pageScrollAfter,
    karaokeScroll: scrolled,
    scale: karaokeReload.scale,
  });

  await browser.close();
  server.close();
})().catch(function (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});

async function seedDemoLyricsKeepScale(page) {
  await page.evaluate(function (payload) {
    localStorage.setItem(payload.cacheKey, JSON.stringify({
      synced: payload.synced,
      plain: payload.plain,
      instrumental: false,
      at: Date.now(),
    }));
  }, {
    cacheKey: CACHE_KEY,
    synced: DEMO_SYNCED,
    plain: DEMO_LINES.join("\n"),
  });
}
