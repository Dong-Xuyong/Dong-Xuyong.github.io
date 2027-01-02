/**
 * Headless Stories sync-token check at 390x844.
 * Serves the repo root, routes api.github.com to fixtures, and uses
 * /usr/bin/google-chrome when present.
 */
var assert = require("assert");
var fs = require("fs");
var http = require("http");
var path = require("path");
var playwright;
try {
  playwright = require("playwright-core");
} catch (err) {
  playwright = require("/tmp/stories-verify/node_modules/playwright-core");
}

var ROOT = path.join(__dirname, "..");
var CHROME = process.env.CHROME_PATH ||
  (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : "/usr/local/bin/google-chrome");
var OUT_DIR = process.env.SCREENSHOT_DIR ||
  (fs.existsSync("/opt/cursor/artifacts") ? "/opt/cursor/artifacts" : "/tmp");
var FAKE_TOKEN = "fixture-stories-token";
var BAD_TOKEN = "fixture-bad-token";
var INDEX = [
  {
    slug: "example-pause-meeting",
    videoId: "fixPause01",
    generatedAt: "2026-12-26T10:00:00+00:00",
    lessons: 2,
    audioBytes: 10,
  },
];
var STORY = {
  version: 1,
  slug: "example-pause-meeting",
  videoId: "fixPause01",
  videoTitle: "Leave a pause before you answer",
  channel: "Example Speaker",
  generatedAt: "2026-12-26T10:00:00+00:00",
  lessons: [
    { n: 1, title: "Wait one beat", lesson: "A short pause gives the room time to settle.", story: "You hear the question and wait." },
    { n: 2, title: "Then answer", lesson: "The first sentence can stay short.", story: "You answer after the pause." },
  ],
};
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Accept, Content-Type",
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
};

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
            ".ico": "image/x-icon",
            ".mp3": "audio/mpeg",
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

function json(route, status, body) {
  return route.fulfill({
    status: status,
    headers: Object.assign({ "Content-Type": "application/json" }, CORS),
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function installGithub(page, mode) {
  await page.route("https://api.github.com/**", async function (route) {
    var req = route.request();
    if (req.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: CORS, body: "" });
    }
    var url = req.url();
    var auth = String(req.headers().authorization || "");
    if (mode === "deny" || auth.indexOf(BAD_TOKEN) !== -1) {
      return json(route, 401, { message: "Bad credentials" });
    }
    if (url.indexOf("/Dong-Xuyong/progress-sync/contents/wiki-stories/index.json") !== -1) {
      return route.fulfill({
        status: 200,
        headers: Object.assign({ "Content-Type": "application/json" }, CORS),
        body: JSON.stringify(INDEX),
      });
    }
    if (url.indexOf("/Dong-Xuyong/progress-sync/contents/wiki-stories/example-pause-meeting.json") !== -1) {
      return route.fulfill({
        status: 200,
        headers: Object.assign({ "Content-Type": "application/json" }, CORS),
        body: JSON.stringify(STORY),
      });
    }
    if (url.indexOf("/Dong-Xuyong/speaking-data/") !== -1) {
      return json(route, 404, { message: "Not Found" });
    }
    return json(route, 404, { message: "Not Found" });
  });
}

async function openStories(browser, origin, theme) {
  var context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  var page = await context.newPage();
  var leaks = [];
  page.on("console", function (msg) {
    var text = msg.text();
    if (text.indexOf(FAKE_TOKEN) !== -1 || text.indexOf(BAD_TOKEN) !== -1) leaks.push(text);
  });
  page.on("pageerror", function (err) {
    leaks.push(String(err && err.message ? err.message : err));
  });
  await page.addInitScript(function (nextTheme) {
    localStorage.setItem("dong-ui-theme", nextTheme);
  }, theme);
  return { context: context, page: page, leaks: leaks, origin: origin };
}

async function shot(page, name) {
  var file = path.join(OUT_DIR, name);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  var server = await serve();
  var origin = "http://127.0.0.1:" + server.address().port;
  var browser = await playwright.chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });
  var shots = [];
  try {
    var emptyLight = await openStories(browser, origin, "light");
    await installGithub(emptyLight.page, "ok");
    await emptyLight.page.goto(origin + "/audio-flashcards/#stories", { waitUntil: "networkidle" });
    await emptyLight.page.waitForSelector("#st-connect-form");
    assert.strictEqual(await emptyLight.page.locator("#st-connect-form h2").textContent(), "Connect sync");
    assert.strictEqual(
      await emptyLight.page.locator(".st-connect-note").textContent(),
      "The token is stored only in this browser and shared by all your apps on this site."
    );
    assert.strictEqual(await emptyLight.page.locator("#st-connect-token").getAttribute("type"), "password");
    assert.strictEqual(await emptyLight.page.locator("#st-connect-token").getAttribute("autocomplete"), "off");
    assert.ok(await emptyLight.page.locator(".st-connect-save").evaluate(function (el) {
      return el.getBoundingClientRect().height >= 44;
    }));
    assert.strictEqual(await emptyLight.page.evaluate(function () {
      return localStorage.getItem("dong-gh-sync");
    }), null);
    shots.push(await shot(emptyLight.page, "stories-connect-empty-light.png"));

    await emptyLight.page.fill("#st-connect-token", "  " + FAKE_TOKEN + "  ");
    await emptyLight.page.click(".st-connect-save");
    await emptyLight.page.waitForSelector(".st-lesson[data-story-key='example-pause-meeting#1']");
    var saved = await emptyLight.page.evaluate(function () {
      return JSON.parse(localStorage.getItem("dong-gh-sync") || "null");
    });
    assert.deepStrictEqual(saved, { token: FAKE_TOKEN, repo: "Dong-Xuyong/progress-sync" });
    assert.strictEqual(await emptyLight.page.locator("#st-connect-form").count(), 0);
    var bodyText = await emptyLight.page.locator("body").innerText();
    assert.strictEqual(bodyText.indexOf(FAKE_TOKEN), -1);
    shots.push(await shot(emptyLight.page, "stories-connect-loaded-light.png"));
    assert.deepStrictEqual(emptyLight.leaks, []);
    await emptyLight.context.close();

    var emptyDark = await openStories(browser, origin, "dark");
    await installGithub(emptyDark.page, "ok");
    await emptyDark.page.goto(origin + "/audio-flashcards/#stories", { waitUntil: "networkidle" });
    await emptyDark.page.waitForSelector("#st-connect-form");
    assert.ok(await emptyDark.page.evaluate(function () {
      return document.documentElement.classList.contains("dark");
    }));
    shots.push(await shot(emptyDark.page, "stories-connect-empty-dark.png"));
    await emptyDark.page.fill("#st-connect-token", FAKE_TOKEN);
    await emptyDark.page.click(".st-connect-save");
    await emptyDark.page.waitForSelector(".st-lesson[data-story-key='example-pause-meeting#1']");
    shots.push(await shot(emptyDark.page, "stories-connect-loaded-dark.png"));
    assert.deepStrictEqual(emptyDark.leaks, []);
    await emptyDark.context.close();

    var denied = await openStories(browser, origin, "light");
    await installGithub(denied.page, "deny");
    await denied.page.goto(origin + "/audio-flashcards/#stories", { waitUntil: "networkidle" });
    await denied.page.waitForSelector("#st-connect-form");
    await denied.page.fill("#st-connect-token", BAD_TOKEN);
    await denied.page.click(".st-connect-save");
    await denied.page.waitForSelector(".st-connect-error");
    assert.strictEqual(
      await denied.page.locator(".st-connect-error").textContent(),
      "That token can't read progress-sync"
    );
    assert.strictEqual(await denied.page.locator("#st-connect-form").count(), 1);
    assert.strictEqual(await denied.page.locator("#st-connect-token").inputValue(), "");
    var deniedText = await denied.page.locator("body").innerText();
    assert.strictEqual(deniedText.indexOf(BAD_TOKEN), -1);
    assert.deepStrictEqual(denied.leaks, []);
    await denied.context.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log("verify-stories-sync ok");
  shots.forEach(function (file) { console.log(file); });
}

run().catch(function (err) {
  console.error(err);
  process.exit(1);
});
