# Shell kit (`/ui/`)

One stylesheet, served from the hub origin, that gives every app the hub's look: the fixed portrait background with a soft dark overlay, translucent blurred cards, Encode Sans, the dong-ui colours, and one header whose title links back to the hub. Live demo: <https://dong-xuyong.github.io/ui/demo.html>.

Light and dark follow the hub: `html.dark` (set by `dong-ui/theme.js`) or `[data-theme="dark"]` on `<html>`. With neither, `prefers-color-scheme` decides. Every rule is wrapped in `:where()`, so it has zero specificity and an app's own CSS always wins. Adopting the kit never needs `!important`.

## 1. Head

Load the kit after `dong-ui/theme.css` and before the app's own stylesheet:

```html
<link href="https://fonts.googleapis.com/css2?family=Encode+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="dong-ui/theme.css" />
<link rel="stylesheet" href="/ui/shell.css?v=3" />
<link rel="stylesheet" href="styles.css" />
```

Apps without a vendored `dong-ui/` can use the hub's copy: `/dong-ui/theme.css` and `/dong-ui/theme.js`.

## 2. Body and header

Add `class="dx"` to `<body>`; that turns on the background (`body.dx::before`) and overlay (`body.dx::after`). The header is the first element inside `<body>`. Replace any existing app header, banner, or hero with this:

```html
<header class="dx-header">
  <h1 class="dx-title"><a class="dx-title-link" href="https://dong-xuyong.github.io/" aria-label="Back to apps hub">App title</a></h1>
  <div class="dx-actions">
    <button type="button" data-dong-theme-toggle aria-label="Toggle color theme"></button>
  </div>
</header>
```

The title text is the link back to the hub: at least 44px tall, no underline, the header colour, and a visible focus ring. `.dx-actions` is optional; put sync or menu buttons there too. Keep the app's existing element ids (for example `id="topbar"`) on the `<header>` if its JS uses them. `.dx-home` (the house icon) is still styled, so a page that has not moved the link onto the title keeps working. `?v=3` adds `.dx-title-link`. Older copies still style `.dx-home` and `a.dx-title`.

## 3. Suite tabs (apps in a suite)

Put directly after the header. `.suite-nav` (Career, Health, Study) gets the same style, so existing markup works unchanged.

```html
<nav class="dx-tabs" aria-label="Career sections">
  <a class="dx-tab" href="/career/" aria-current="page">Pipeline</a>
  <a class="dx-tab" href="/job-hunt/">Shortlist</a>
</nav>
```

## Classes

| Class | Use |
| --- | --- |
| `dx-header`, `dx-title`, `dx-title-link`, `dx-actions` | Sticky glass header. `dx-title-link` is the title text linking back to the hub. |
| `dx-home` | House-icon home button. Still styled so unmigrated pages keep working. |
| `dx` (on `<body>`) | Background art and overlay |
| `dx-tabs`, `dx-tab` | Pill tab bar; active tab has `aria-current="page"` or `aria-selected="true"` |
| `dx-card` | Translucent blurred card |
| `dx-btn`, `dx-btn--ghost` | Primary and secondary buttons, 44px tall |
| `dx-muted` | Secondary text |
| `dx-on-bg` | White shadowed text placed straight on the art |
| `dx-main` | Optional centred column, `min(720px, 100% - 24px)` |

## Variables

Map the app's own styles onto these instead of hard-coding colours:

| Variable | Meaning |
| --- | --- |
| `--dx-font` | Encode Sans stack |
| `--dx-bg` | Page colour under the art |
| `--dx-text`, `--dx-muted` | Text, secondary text |
| `--dx-card` | Card fill (94% opaque) |
| `--dx-accent` | Accent for links, active tabs, primary buttons |
| `--dx-radius` | 16px cards |

Extras: `--dx-card-solid`, `--dx-border`, `--dx-accent-fg` (text on accent), `--dx-accent-soft` (accent tint), `--dx-radius-sm` (10px), `--dx-blur`, `--dx-shadow`, `--dx-gap`, `--dx-overlay`.

Example: `.my-panel { background: var(--dx-card); border-radius: var(--dx-radius); }`.

## Rules for apps

- Don't set `body::before` or `body::after` on `body.dx`; the kit uses them for the background.
- Remove the app's own page background, banner image, and hero art. Opaque backgrounds on `html`, `body`, `main`, or app wrappers hide the art, so make them transparent.
- Keep body text on cards or the header. Text straight on the art needs `dx-on-bg`.
- Text colours are AA (4.5:1) on `--dx-card` and `--dx-header` in both themes. Check any app colour you keep against `--dx-card-solid`.
- Bump `?v=` only when the kit changes in a breaking way; this README will say so.
