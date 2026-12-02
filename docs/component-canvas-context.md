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
- its inline `<head>` styles go in the canvas page's `<head>`, after the chrome and before the dev server's stylesheets,
  where the layout's own head puts them.

The answer is bounded (`CANVAS_CONTEXT_LIMITS`) and parsed before use. A frame that does not answer within
`answerMsMax` costs nothing but the context; a canvas page too large with the styles is written without them. A canvas
opened from a canvas keeps the context of the page the first was opened from, and every rewrite of the page keeps it.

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

- The canvas pane shows frame-shaped placeholders from the menu press until the canvas page's chrome says `ready`
  (`ComponentCanvasCover.tsx`), bounded at 20 seconds; a failed open takes them away and says why in a toast.
- Entering and leaving a component canvas navigates the frame instead of patching the page in place: the canvas swaps
  the page's scripts for its chrome, so the patch always ended in a reload after a render spent for nothing
  (`PreviewPane.tsx` `componentCanvasMorphs`). The defaults canvas keeps its patch.

## Checks

- `test/renderer/preview/componentCanvas.test.js`: the context on the page, its order, its bound.
- `test/shared/properties/canvasPageContext.test.ts`: the parser, its bounds and the reply.
- `test/electron/previewServer/canvasRoute.test.js`: the rewrite and the route's page.
- `test/integration/singleBackFlow.js` (outside the gate): the canvas's Button computes the same font, colours, radius
  and padding as the page's, and the title bar shows one way back at a time.
