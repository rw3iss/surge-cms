# Page transitions

An optional animation that the **public site** plays when a visitor moves from one
page to another. It is off by default.

**Where:** Admin → Settings → **Appearance** → **Page Transitions**. Set the options,
try them in the **Preview** box, then click **Save Appearance**.

## Options

| Option | Values | Notes |
|---|---|---|
| Animate page changes | on / off | Off by default. |
| Effect | Fade, Blur, Slide, Zoom, Wipe | Blur = the pages fade through a blur. Wipe = the new page is revealed from an edge. |
| Direction | Left, Right, Up, Down | Slide and Wipe only. Left = the new page arrives from the right. |
| Duration | 100–2000 ms (API: up to 3000) | The whole transition. |
| Blur amount | 1–40 px | Blur only. |
| Distance | 5–100 % of the screen | Slide only. 100% = a full push. |
| Zoom amount | 1–30 % | Zoom only. |
| Fade while moving | on / off | Slide, Zoom, Wipe. |
| Easing | presets or a custom CSS easing | Keyword, `cubic-bezier(…)`, `steps(…)` or `linear(…)`. |
| Style | Overlap / Out, then in | Overlap: both pages animate at the same time. Out, then in: the old page leaves, then the new page arrives, each for half the duration. |
| Animate | Page content / Whole page | Page content: only the area between the header and footer animates. |
| Reverse on Back | on / off | Browser Back plays the direction backward. |

Stored in `site_appearance.pageTransition` (`AppearanceSettings.pageTransition`,
`PageTransitionSettings` in `@sitesurge/types`). The API normalizes the values on save.

## Example: blur between pages

Admin: Effect **Blur**, Blur amount **12 px**, Duration **450 ms**, Easing **Ease in-out**,
Style **Overlap**, Animate **Page content**, switch **on**, Save.

MCP (`update_appearance` merges a partial `pageTransition`):

```json
{ "pageTransition": { "enabled": true, "effect": "blur", "blur": 12, "durationMs": 450,
  "easing": "ease-in-out", "mode": "overlap", "scope": "content" } }
```

HTTP: `PUT /api/v1/settings/appearance` replaces the WHOLE appearance object. Read it
with `GET /api/v1/settings/appearance` first, set `pageTransition`, and send it all back.

## How it works

- **One definition:** `packages/shared/src/utils/pageTransition.ts`. It holds the
  defaults, `normalizePageTransition()`, the keyframes, `pageTransitionCss()` (the
  stylesheet) and `pageTransitionTarget()` (which navigations animate). The admin
  preview runs the same CSS.
- **Public site:** `packages/cms/src/components/layout/pageTransitions.ts`, mounted once
  by `Layout`. It injects the stylesheet (`<style id="site-page-transition-css">`) and,
  in a router `useBeforeLeave`, holds each navigation, starts the animation, lets the
  navigation through and waits until the new route is on screen.
  - **Overlap** uses the **View Transitions API** (`document.startViewTransition`):
    Chrome/Edge 111+, Safari 18+, Firefox 144+. For "Page content", `<main>` gets
    `view-transition-name: ss-page` during the transition, so the header and footer
    do not move. The page is held for at most 1.5 s while the next page loads.
  - **Out, then in** is also the fallback when the browser has no View Transitions.
    `<main>` gets `.ss-pt-leave` (exit), then the route changes, then `.ss-pt-enter`
    (enter).
- **Never animated:**
  - a change on the same path (`#hash`, `?query`, trailing slash);
  - links into `/admin`;
  - the first page load (the page is server-rendered);
  - visitors with **reduced motion** set on their device;
  - a second click while a transition runs: the first one finishes at once.
