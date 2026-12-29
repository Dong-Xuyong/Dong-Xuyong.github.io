// Renders the home with today-check data. The missing sheet, the daily-goal
// Go banner, and the Pendentes deadline list stay off. The Mandarin tile count stays.
var assert = require("assert");

function makeEl(tag) {
  var node = {
    tagName: String(tag || "div").toUpperCase(),
    nodeType: 1,
    id: "",
    className: "",
    hidden: false,
    title: "",
    href: "",
    children: [],
    attrs: {},
    _text: "",
    appendChild: function (child) {
      this.children.push(child);
      return child;
    },
    setAttribute: function (name, value) {
      this.attrs[name] = String(value);
    },
    getAttribute: function (name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    removeAttribute: function (name) {
      delete this.attrs[name];
    },
    addEventListener: function () {},
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
  };
  node.classList = {
    toggle: function (name, force) {
      var parts = node.className.split(/\s+/).filter(Boolean);
      var has = parts.indexOf(name) !== -1;
      var on = force === undefined ? !has : !!force;
      if (on && !has) parts.push(name);
      if (!on) parts = parts.filter(function (part) { return part !== name; });
      node.className = parts.join(" ");
      return on;
    },
    add: function (name) { node.classList.toggle(name, true); },
    remove: function (name) { node.classList.toggle(name, false); },
  };
  Object.defineProperty(node, "textContent", {
    get: function () {
      if (this.children.length) {
        return this.children.map(function (child) {
          return child.textContent || "";
        }).join("");
      }
      return this._text;
    },
    set: function (value) {
      this._text = value == null ? "" : String(value);
      this.children = [];
    },
  });
  return node;
}

function lisbonToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function mount() {
  var ids = ["greet-hello", "today-date", "journal-card", "journal-line", "today-weather"];
  var byId = {};
  var mandarinCount = makeEl("span");
  var mandarinTile = makeEl("a");
  var extraTiles = [];
  function addTile(key, fallback) {
    var count = makeEl("span");
    var tile = makeEl("a");
    count.className = "tile-count";
    count.textContent = fallback;
    tile.setAttribute("data-tile", key);
    tile.appendChild(count);
    tile.querySelector = function (sel) {
      return sel === ".tile-count" ? count : null;
    };
    extraTiles.push(tile);
    return tile;
  }
  ids.forEach(function (id) {
    var node = makeEl("div");
    node.id = id;
    byId[id] = node;
  });
  mandarinCount.className = "tile-count";
  mandarinCount.textContent = "Cards";
  mandarinTile.setAttribute("data-tile", "mandarin");
  mandarinTile.appendChild(mandarinCount);
  mandarinTile.querySelector = function (sel) {
    return sel === ".tile-count" ? mandarinCount : null;
  };
  byId.mandarinTile = mandarinTile;
  byId.placesTile = addTile("places", "New places");
  byId.lifeAdminTile = addTile("life-admin", "Renewals & docs");
  byId.booksTile = addTile("books", "Books & notes");
  byId.thesisTile = addTile("thesis-sprint", "MEGSI sprints");
  byId.closetTile = addTile("closet", "Outfits");
  global.document = {
    readyState: "complete",
    getElementById: function (id) { return byId[id] || null; },
    createElement: function (tag) { return makeEl(tag); },
    createTextNode: function (text) { return { nodeType: 3, textContent: String(text), children: [] }; },
    querySelector: function () { return null; },
    querySelectorAll: function (sel) {
      return sel === "[data-tile]" ? [mandarinTile].concat(extraTiles) : [];
    },
    addEventListener: function () {},
  };
  global.localStorage = {
    getItem: function () { return null; },
    setItem: function () {},
  };
  global.fetch = function () {
    return Promise.resolve({
      ok: false,
      json: function () { return Promise.resolve(null); },
    });
  };
  global.GhSync = {
    readConfig: function () {
      return { token: "test-token", repo: "Dong-Xuyong/progress-sync" };
    },
    fetchJson: function (cfg, appId) {
      var today = lisbonToday();
      var files = {
        "crew-log": {
          jobs: [{ title: "File the harbour form", due: "2020-01-01", status: "open" }],
        },
        journal: { entries: {} },
        nutrition: { days: {} },
        streetlifting: { sessions: {} },
        "wiki-flashcards": { cards: { a: { due: today, reps: 1, st: "learning" } } },
        "chinese-library": { srs: { a: { due: today } } },
        piano: { sessions: {} },
        "referee-games": { games: [] },
        career: { jobs: [] },
        notes: { notes: [{ id: "hoje", updatedAt: today + "T08:00:00Z", markdown: "- [ ] Gym" }] },
        interview: { stories: [], drills: [] },
        skills: { skills: [{ level: 2, status: "ok" }] },
        compass: { better: [] },
        people: { people: [] },
        places: { places: [{ id: "p1", visitedOn: today }] },
        "life-admin": { items: [{ id: "due", dueDate: today, status: "open", recurrence: "none" }] },
        books: { yearlyGoal: 12, books: [{ id: "b1", status: "reading" }] },
        "thesis-sprint": {
          chapters: [{ id: "ch_intro", status: "done", wordCount: 2000, wordTarget: 2000, tasks: [] }],
          sprints: [{ id: "s1" }],
        },
        mirror: { days: {} },
      };
      return Promise.resolve(Object.prototype.hasOwnProperty.call(files, appId) ? files[appId] : null);
    },
  };
  delete require.cache[require.resolve("./hub.js")];
  require("./hub.js");
  return byId;
}

function flush() {
  return new Promise(function (resolve) { setTimeout(resolve, 30); });
}

mount();
flush().then(function () {
  var Hub = require("./hub.js");
  var tiles = document.querySelectorAll("[data-tile]");
  var mandarinTile = tiles[0];
  var placesTile = tiles[1];
  var lifeAdminTile = tiles[2];
  var booksTile = tiles[3];
  var thesisTile = tiles[4];
  var closetTile = tiles[5];
  var greetHello = document.getElementById("greet-hello");
  var todayDate = document.getElementById("today-date");
  var journalLine = document.getElementById("journal-line");

  assert.strictEqual(document.getElementById("alerts"), null);
  assert.strictEqual(document.getElementById("bundle"), null);
  assert.strictEqual(document.getElementById("missions"), null);
  assert.ok(greetHello.textContent.indexOf("Good ") === 0, greetHello.textContent);
  assert.ok(todayDate.textContent.length > 0, todayDate.textContent);
  assert.strictEqual(journalLine.textContent, "Journal · write today");
  assert.strictEqual(document.getElementById("focus"), null);
  assert.ok(mandarinTile.textContent.indexOf("left") !== -1, mandarinTile.textContent);
  assert.strictEqual(mandarinTile.children[0].getAttribute("data-count-state"), "active");
  assert.notStrictEqual(mandarinTile.textContent, "Open");
  assert.notStrictEqual(mandarinTile.textContent, "—");
  assert.strictEqual(placesTile.children[0].textContent, "1 this year");
  assert.strictEqual(lifeAdminTile.children[0].textContent, "1 due soon");
  assert.strictEqual(booksTile.children[0].textContent, "1 reading");
  assert.strictEqual(thesisTile.children[0].textContent, "100% done");
  assert.strictEqual(closetTile.children[0].textContent, "Outfits");
  assert.strictEqual(closetTile.children[0].getAttribute("data-count-state"), "muted");
  [placesTile, lifeAdminTile, booksTile, thesisTile, closetTile].forEach(function (tile) {
    assert.notStrictEqual(tile.children[0].textContent, "Open");
    assert.notStrictEqual(tile.children[0].textContent, "open");
    assert.notStrictEqual(tile.children[0].textContent, "—");
    assert.ok(tile.children[0].textContent);
  });
  assert.strictEqual(Hub.missionHeadline, undefined);
  console.log("hub.render.test.js: ok");
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
