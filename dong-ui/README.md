# dong-ui

Canonical shared design system for Dong's Hub and GitHub Pages apps.

## Files

- `theme.css` — Warm-cream light (`#f6f4ef` / `#ffffff`) and obsidian dark (`#141414` / `#1f1f1f`) HSL & hex tokens, optional `--app-accent`, `"Encode Sans"` typography with `tabular-nums` metrics, and shared primitives (`.dong-topbar.nav-glass`, clickable `.dong-topbar__title` Hub links, `.ui-card`, `.ui-chip` / `.ui-pill`, `.ui-btn` / `.ui-btn-ghost`, `.dong-theme-toggle`)
- `theme.js` — Reads and applies `localStorage` key `dong-ui-theme` across all same-origin apps with system fallback, `<meta name="theme-color">` sync, and cross-tab `storage` sync. Never auto-injects a toggle button; the light/dark switch lives only in the Hub (`index.html`).

## Drop-in

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Encode+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="/dong-ui/theme.css?v=7" />
<link rel="stylesheet" href="styles.css" />
<script src="/dong-ui/theme.js?v=7"></script>
```

The theme toggle (`<button type="button" data-dong-theme-toggle aria-label="Toggle color theme"></button>`) belongs only in the Hub (`index.html`). Sub-apps omit the toggle and automatically inherit the Hub's saved light/dark theme via `dong-ui/theme.js`.

## Sub-app header

Sub-apps use `.dong-topbar.nav-glass`. The app title is the link back to the Hub — do not add a separate `← Hub` button.

```html
<header class="dong-topbar nav-glass">
  <h1 class="dong-topbar__title"><a href="/" aria-label="Back to Hub" title="Back to Hub">App title</a></h1>
  <div class="dong-topbar__actions">
    <!-- app controls -->
  </div>
</header>
```

The title link inherits the header typography and color, has no underline, a subtle hover opacity, and a comfortable tap target. `.dong-topbar__back` remains available for in-app back controls (for example Music's song-detail `← Back`).

## API

```js
DongUI.initTheme({ toggleEl });
DongUI.setTheme("light" | "dark" | "system");
DongUI.toggleTheme();
DongUI.getTheme(); // "light" | "dark"
```

Canonical source: `Second Brain/shared/dong-ui/`.
