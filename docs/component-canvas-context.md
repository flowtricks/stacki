# The component canvas draws components as their page does

Open in canvas renders a component once per variant on a generated page, `.stacki/canvas/<id>.astro`
(`src/features/preview/componentCanvas/canvasPage.ts`). Each frame must look exactly like the component does on a real
page, at its natural size. Two things the generated page cannot read from source used to make it look different.

## 1. The page's context

A layout often computes what every component on the page inherits: `<html class:list={[`theme-${theme}`]}>` from a
page prop, `<Font cssVariable="--font-inter" />` (Astro's fonts) and a cascade layer order such as
`@layer base, patterns, components, utilities;` in a `<head>` component. The preview context module
(`electron/previewServer/componentPreviewContext.ts`) reads literal attributes and style blocks only, so the canvas lost
the theme class, the font and, where only the head states it, the layer order: buttons in another colour, another font
and another width.

So the editor asks the frame showing the page the canvas is opened from (`avb:canvas-context`, docs/contracts.md):

- its `<html>` and `<body>` attributes go on the canvas page's after the layout's literal ones (a later attribute wins);
- its inline `<style>` blocks go in the canvas page's `<head>`, after the chrome and before the dev server's
  stylesheets, where the layout's own head puts them.

The answer is bounded (`CANVAS_CONTEXT_LIMITS`) and parsed before use. A frame that does not answer within
`answerMsMax` costs nothing but the context; a canvas page too large with the inline styles is written without them
(and without the SVG definitions). A canvas opened from a canvas keeps the context of the page the first was opened
from, and every rewrite of the page keeps it.

### The root's theme

The canvas root is written with one merged attribute object and one `class` (`canvasRootTheme.ts`). It once spread the
layout's and the page's attributes separately beside its own `class`, so a page whose `<html>` had a class was served
with two or three `class` attributes; an HTML parser keeps the first, and the person's theme class never reached the
root. Classes the person sets on the root replace the page's class and its theme attribute (`data-theme`,
`data-color-scheme`, `data-color-mode`, `data-mode`, `data-bs-theme`); the `<body>` also takes them, dropping a page
body class of the same family (`theme-light` beside `theme-dark`). Theme selectors that then match: `.theme-dark`,
`html.theme-dark`, `:root.theme-dark`, `body.theme-dark`; a page's own `[data-theme]` while nothing is chosen; and
`prefers-color-scheme`, which follows the app's appearance, while nothing is chosen.
`test/renderer/preview/canvasRootSelectorsChromium.test.js` holds each form.

## 1b. Everything else the page gives the component

A Button whose wavy outline came from its page still drew as a plain rectangle on the canvas: the shape was not in
the component, and not in anything the canvas page reaches from source. The canvas loaded the component's own styles,
`src/styles/**` and the shared layouts' literal `is:inline`/`is:global` blocks, and nothing else. What it lost, each
now carried from the live page (`shared/properties/canvasPageAssets.ts`, frame half `electron/preload/frameCanvasPage.ts`,
markup `src/features/preview/componentCanvas/canvasContextMarkup.ts`):

| Source on the page | What broke on the canvas | Now |
|---|---|---|
| A stylesheet only the layout or page imports (`import "./shapes.css"` outside `src/styles`), a layout's scoped `<style>` with `:global(.button)`, a page's `<style is:global>` | The rules were missing | Every dev server style module the page loads is linked by its address, in page order |
| `<link rel="stylesheet">` in the layout's head (a file in `public/`, a font service) | Missing | Linked, same place in the order |
| An SVG `<filter>`, `<clipPath>`, `<mask>`, gradient, pattern, marker or sprite `<symbol>` the layout's markup defines by id, used as `filter: url(#wobble)` | `url(#id)` resolved to nothing: no shape | Copied into a hidden `<svg>` first in the canvas body, without scripts, handlers, `foreignObject` or links out |
| A CSS variable or inherited text property a wrapper sets (`<div style="--button-background: …">`) | Missing | Read from the parent of the selected instance (else the first instance on the page) and set on every frame; while the canvas root has classes of the person's (a theme class), set as the root's weakest defaults instead, so the root's class decides what it sets |
| The project's own module scripts the layout or page runs (a layout `<script>` that animates buttons) | Not run | Run, after the canvas's own script |

A stylesheet the canvas page also loads itself (the component's, `src/styles`) is the live one, updated by the dev
server as its file changes; the page's linked copy of the same module is switched off through its stylesheet object
(not removed, so the in-place update of a rewritten canvas page still finds every element where the server put it).
Linked stylesheets are fetched afresh with each canvas load, so a canvas reflects an edit to a layout-only stylesheet
on its next load, not live.

### Scripts: what runs on the canvas and what does not

- **Runs:** the component's own `<script>` (as before), inline event handlers in its markup (as before), and the
  project's own module scripts the page runs: a layout's or page's bundled `<script>` (`/src/…?astro&type=script`) and
  the modules they import (GSAP from npm, for example). The page preview already runs these; a module the page and the
  canvas both load runs once.
- **Not run:** `<script is:inline>` blocks, scripts from another origin (a CDN, a tag manager), and scripts under
  `node_modules` named directly. Why: these are where analytics, tag managers, consent banners and third-party embeds
  live, and nothing tells one that styles a button apart from one that reports a page view. A hover effect written as
  an inline script, or set up from a CDN copy of GSAP, therefore does not run on the canvas.
- **Never on the canvas, as on the page in the editor:** a click does not follow a link or submit a form
  (`electron/preload/frameDesign.ts`), so a script run on the canvas cannot navigate it by a press.

### Not covered

- Descendant selectors that need the instance's ancestors (`.cta-band .button`): the frames have no such ancestor.
  Wrapper variables and inherited properties are carried; wrapper classes are not.
- The wrapper of an instance other than the selected (or first) one: a canvas shows one context.
- A canvas opened from a page that has no instance of the component carries no wrapper properties.
- A class on the canvas root outranks the wrapper (`canvasContextMarkup.ts contextVariablesCss`). Why: the wrapper's
  values are frozen at the page's theme, and a value set on a frame beats one the frame inherits from the root, so a
  Button from a light section stayed light under a dark root. With a root class, a wrapper value survives only where
  the site's own rules give the root none.

### The insert palette's cards

A card's picture is rendered by the preview route (`electron/previewServer/componentPreview.ts`), not the canvas, but
it needs the same context, so the route's page reads it the same way: it fetches the page that first uses the
component (else the home page, `previewContextRoute`), copies that page's stylesheets, its SVG definitions (cleaned as
above) and its `<html>`/`<body>` classes, runs the project's own module scripts (`/src/…`, never inline or third-party
ones), waits for them (bounded, `CONTEXT_MS_MAX`) and only then reports.

A card is that page, live, in a frame of the dev server inside the card (`InsertPreview.tsx`, `snapshotProducer.ts`):
hover styles and scripts work as on the page, and the frame's own origin loads its pictures and fonts. Cards on screen
load, three at a time; a card's frame stays while the palette is open, and when its card goes (a search hides it, the
palette closes) it is moved, not reloaded, into a parking place (`previewTiles.ts`, bounded), so it shows again without
loading. The card is painted with the page's `color-scheme` (a frame whose document says another scheme than the frame
element is painted opaque, which drew a black box around a shaped button) and filled with the component's band colour,
else the page's. A card appears once: until its frame answers it is only its background (its stored fill, else the
fill most cards have), then the component fades in; a frame still loading is never shown. The frame's place and scale
come from its first answer and stay while it lives, and it shows only once fitted to its card; the frame's viewport
keeps the 800 px height its page was laid out in (shrinking it to the box re-laid out viewport-sized rules and the card
snapped from large to small as it scrolled in). A card draws the insert recipe: the saved one, else the starter recipes
an insert uses when the project has saved none. The place is kept apart from the stored picture, which the memory budget may drop, and a card that has drawn keeps its last render if its frame goes, so it never turns blank. Text alone is laid out at a 640 px reading width, and a component that renders only <head> content says so quietly instead of failing. A hover (a script that adds a note, a class) never moves or
rescales it, and the page takes no snapshot while the pointer is on it. A root that paints nothing of its own is
measured by what it holds, not by its 1200 px block, so a paragraph or an aside is drawn readable rather than as tiny
text in an empty card. The page also hands over a still snapshot, kept across sessions; it gives the card its
background and place, and is shown only where nothing live comes (no dev server, or the live render failed). It carries the definitions and every picture, font and background as data, since the editor is another origin
than the dev server and Astro's dev server refuses it the files (403). Its pictures are drawn at twice their size on
the card, and the whole is bounded (`INLINE_CHARS_MAX`).

## 2. A route of its own

Canvas pages are asked for at `/__avb/preview?defaults=<id>` and were rendered by the component preview route, which
globs every component for the palette. Astro's dev server gathers a page's CSS by loading everything its route reaches,
so a canvas page carried every component's CSS: an `is:global` rule in an unrelated component restyled the frames, and
on a dev server that had not loaded the components yet the first canvas waited for all of them (about a second on a
190-component fixture, several on large sites).

The component preview plugin now hands those requests to `/__avb/canvas` (`electron/previewServer/canvasRoute.ts`),
whose glob reaches canvas pages only; the address the editor uses is unchanged. Desktop
(`electron/preview/markerConfig.ts`) and Studio (`studio/src/server/integration.ts`) inject the route; its page is one
of `previewSupportFiles()`.

## Opening feels instant

- Nothing covers the canvas pane while the canvas page renders: the page on show stays until the canvas page has
  painted and then swaps in at once (`PreviewFrame.tsx`, docs/ui-loading.md); a failed open says why in a toast.
- Entering and leaving a component canvas navigates the frame instead of patching the page in place: the canvas swaps
  the page's scripts for its chrome, so the patch always ended in a reload after a render spent for nothing
  (`PreviewPane.tsx` `componentCanvasMorphs`). The defaults canvas keeps its patch.

## Checks

- `test/renderer/preview/componentCanvas.test.js`: the context on the page, its order, its bound.
- `test/shared/properties/canvasPageContext.test.ts`: the parser, its bounds and the reply.
- `test/shared/properties/canvasPageAssets.test.ts`: the stylesheet, definition, script and property parsers.
- `test/renderer/preview/canvasPageStylesChromium.test.js`: in Chromium, a button whose shape and fill come from each
  source above computes the same styles on the canvas as on its page, and differs without the context.
- `test/integration/canvasPageStylesFlow.js` (outside the gate): the same through the real app and dev server.
- `test/electron/previewServer/canvasRoute.test.js`: the rewrite and the route's page.
- `test/integration/singleBackFlow.js` (outside the gate): the canvas's Button computes the same font, colours, radius
  and padding as the page's, and the title bar shows one way back at a time.
