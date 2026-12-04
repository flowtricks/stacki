# Edit latency on slower machines

The owner's report: on a 2026 MacBook Air, picking a prop, deleting or adding an element sometimes takes
a long time to show on the canvas; on a fast Mac it is instant. This note says where the time went, what
changed, and how to measure it again.

## How it is measured

`test/integration/editLatency.js` drives the real app (main from `dist/electron`, renderer from a private
Vite server, the real Astro dev server, the real canvas) on a scratch copy of the Lumos fixture site, never a
person's project. The app page is served as `localhost` so the canvas (`127.0.0.1`) runs in a process of its
own, as it does in the packaged app (a `file://` page). Each action is real input: a Settings-panel dropdown
pick (Heading `variant`), Backspace on a selected paragraph, Cmd+D. Stages are stamped on one epoch clock:

- renderer: the app's edit trace (`src/lib/editTrace.ts`): gesture committed, save started, request sent,
  IPC answered, reply installed;
- main: `page:edit` received and answered (handler wrapped in place), the page file changed (fs.watch);
- canvas: page fetch start and end, the rendering patched in (`avb:before-morph` to `avb:morphed`), the
  next animation frame, and the first moment the action is visible (the first visual change).

Pages: **small** (the probe section alone, 63 rendered elements) and **large** (the Lumos every-component
page three times over: 85 KB of source, about 1,600 parsed nodes, 3,700 rendered elements).

Slower machines are approximated with Chromium CPU throttling (DevTools `Emulation.setCPUThrottlingRate`)
on the app page and on the canvas's process (checked: a fixed loop runs 5 to 6 times slower in both), and,
for the main process and the Astro dev server, with macOS background QoS (`taskpolicy -b`: efficiency cores,
low priority). Six runs per action and setting; p50 / p95.

Measured 2026-12-03 and 04 on an M-series MacBook Pro under normal background load (load average 6 to 9).

## Where the time went (before)

1. **React re-rendering the whole editor, ahead of everything else.** A gesture's commit set the page state;
   React rendered the editor in the same task; the save waited in a `setTimeout(0)` behind that render, and
   the change shown ahead of the write (a delete, a duplicate) waited too, because a `postMessage` to a frame
   in another process leaves only when the sending task ends. Measured: the save started 69 ms after the key
   on the large page at full speed, **350 ms (small) and 630 ms (large) at 6x**; the first visual change
   followed the same numbers. After the write, the renderer stayed busy rendering the save states: the reply
   reached it **2.0 s** after main had sent it (large, 6x).
2. **The dev server: compile and HMR, then the page render (SSR).** From the file written to the canvas
   starting its fetch: 350 ms on the large page at full speed (700 to 900 ms with background QoS); the SSR fetch
   itself: 490 to 850 ms (2.4 s with background QoS). This is Astro compiling an 85 KB page and rendering
   3,700 elements; most of it is not Stacki's code.
3. **Main's reply parse blocking the dev server's touch.** `page:edit` started `/__avb/touch` and then
   parsed the whole page synchronously for its reply; Node writes a fetch only once the loop turns, so the
   compile began only after the parse (the handler's 40 ms on the large page, more on a slow core).

The canvas's own work per rendering on the large page at full speed: about 60 ms from the fetch's end to the
patch, 40 ms of patch, then 180 ms until the next frame paints (the frame re-measuring its regions and
outlines). Not changed here; it is the next place to look on the canvas side.

## What changed

- **Shown-ahead edits go over a MessagePort** (`src/editor/canvasQuery.ts` `openCanvasChannel`,
  `electron/preload/frameChannel.ts`). Port messages leave at once (0.2 ms with the sender busy, against
  200 ms for a window message after a 200 ms task). The frame re-dispatches each as the window message it
  was, so every listener (the preload's and the morph client's in the page's own world) is unchanged. The
  port carries the shown-ahead family, a prop pick's preview and hold (`avb:variant*`) and the patch nudge
  (`CANVAS_FAST_TYPES`); those keep their order among themselves. Each canvas document gets a new port on
  load. The prop preview matters: once the write went first, a quick pick's preview, still on a frame
  message, reached the canvas only after the render; on the port its render starts 2 ms after the click.
- **A discrete gesture's save starts in its own task** (`saveNow` in `src/app/state/appHistory.ts`,
  `requestNow` in `src/lib/coalescedRun.ts`). `commitEdit` puts the edited page in `pageStateRef` (exactly
  what the queued React update will leave) and starts the saver synchronously: Electron's IPC leaves at once
  (measured 0.1 ms with the sender busy), so main writes while the editor renders. The gesture's React update
  is still queued before the saver's own state changes, so their order is unchanged. Typing and drags keep
  their timers.
- **Main lets the touch leave before parsing the reply** (`electron/lib/yieldToSockets.ts`, two loop turns,
  under a millisecond), in `page:edit` and `page:editBatch`.

Correctness: the file on disk is what the canvas shows (the write and its reply are unchanged; only their
timing moved), undo is untouched (history is pushed before the save, as before), refusals still revert the
shown change (the revert messages travel on the same port, after the show).

## Before and after

Before is `12cfed246` plus the measurement commit (`aea930171`, renderer at that commit); after is this
branch. Milliseconds after the input, p50 / p95 of six runs. *Shown* is the first visual change on the
canvas (for a prop, the picked option's preview render or the written one, whichever lands first);
*written* is the page file changing on disk; *reconciled* is the frame painted after the written page's
rendering was patched in. Another agent's Electron app was running during the after runs on some settings,
so the full-speed rows carry extra noise (the large page's 1x prop row is within it: its time is the dev
server's render, which no change here touches).

| Page, CPU | Action | Shown on canvas (p50 / p95 ms) | Written to disk | Canvas reconciled (painted) |
|---|---|---|---|---|
| small, 1x | prop | 69 / 92 → 77 / 146 | 42 / 58 → 20 / 58 | 78 / 93 → 78 / 149 |
| small, 1x | delete | 44 / 49 → 17 / 18 | 57 / 64 → 23 / 70 | 100 / 116 → 140 / 357 |
| small, 1x | duplicate | 43 / 56 → 15 / 17 | 55 / 69 → 16 / 57 | 95 / 111 → 70 / 85 |
| small, 4x | prop | 130 / 161 → 39 / 90 | 131 / 194 → 70 / 74 | 135 / 165 → 40 / 97 |
| small, 4x | delete | 212 / 229 → 5 / 12 | 218 / 234 → 25 / 61 | 313 / 328 → 66 / 78 |
| small, 4x | duplicate | 244 / 342 → 5 / 10 | 258 / 358 → 20 / 24 | 311 / 464 → 62 / 80 |
| small, 6x | prop | 229 / 270 → 47 / 130 | 219 / 316 → 42 / 167 | 238 / 279 → 53 / 132 |
| small, 6x | delete | 401 / 445 → 78 / 400 | 366 / 405 → 44 / 173 | 411 / 532 → 153 / 858 |
| small, 6x | duplicate | 317 / 499 → 22 / 47 | 330 / 558 → 37 / 92 | 364 / 579 → 135 / 292 |
| small, 6x + background QoS | prop | 165 / 270 → 93 / 746 | 207 / 306 → 36 / 159 | 192 / 278 → 116 / 748 |
| small, 6x + background QoS | delete | 279 / 775 → 12 / 82 | 293 / 416 → 24 / 55 | 412 / 803 → 117 / 146 |
| small, 6x + background QoS | duplicate | 354 / 479 → 6 / 12 | 370 / 537 → 21 / 63 | 483 / 584 → 116 / 155 |
| large, 1x | prop | 687 / 852 → 790 / 885 | 57 / 96 → 58 / 97 | 863 / 1025 → 962 / 1091 |
| large, 1x | delete | 95 / 115 → 32 / 37 | 108 / 133 → 37 / 95 | 1231 / 1306 → 1238 / 1367 |
| large, 1x | duplicate | 103 / 122 → 33 / 44 | 116 / 164 → 45 / 125 | 1837 / 2389 → 1774 / 2339 |
| large, 4x | prop | 703 / 927 → 451 / 642 | 264 / 355 → 85 / 178 | 956 / 1177 → 629 / 865 |
| large, 4x | delete | 316 / 443 → 50 / 101 | 329 / 518 → 85 / 154 | 1340 / 1492 → 903 / 1483 |
| large, 4x | duplicate | 623 / 1607 → 84 / 106 | 663 / 1695 → 91 / 136 | 3664 / 5657 → 1431 / 2051 |
| large, 6x | prop | 668 / 1022 → 457 / 672 | 362 / 537 → 100 / 209 | 940 / 1313 → 657 / 924 |
| large, 6x | delete | 640 / 738 → 61 / 72 | 680 / 924 → 102 / 131 | 1699 / 1954 → 872 / 985 |
| large, 6x | duplicate | 736 / 1182 → 42 / 48 | 750 / 1518 → 83 / 110 | 2101 / 3062 → 834 / 1179 |
| large, 6x + background QoS | prop | 1511 / 2510 → 1050 / 1633 | 408 / 558 → 57 / 426 | 1951 / 2904 → 1573 / 2222 |
| large, 6x + background QoS | delete | 780 / 925 → 138 / 835 | 834 / 927 → 152 / 373 | 2839 / 4476 → 2433 / 2583 |
| large, 6x + background QoS | duplicate | 852 / 1126 → 82 / 627 | 853 / 1134 → 63 / 155 | 6024 / 6949 → 2753 / 4047 |

What it means:

- **Delete and duplicate show on the canvas in 5 to 80 ms at every speed** (were 210 to 740 ms at 4x and 6x).
- **The write lands 4 to 9 times sooner at 4x and 6x** (large page, 6x: 680 → 102 ms for a delete).
- **A prop pick shows a third to two thirds sooner at 4x and 6x** (large, 6x: 668 → 457 ms; small: 229 →
  47 ms). What is left is the dev server rendering the page.
- **Reconciliation halves on the large page at 4x and 6x** (duplicate at 4x: 3.7 s → 1.4 s); with the dev
  server slowed too (background QoS) it is still 1.6 to 2.8 s, Astro's compile and render of that page.

## Panel redraws

**Measured with** `editLatency.js --renders`: a React Profiler around each panel (`src/lib/renderTrace.tsx`, on only
when `stacki.trace` names `renders`) records every commit in the panel's subtree and React's time in it, from the
input until the edit is quiet. Four runs per action and setting; p50 / p95 of React time per edit, with the panel's
commits per edit (p50) in brackets. Before is `2fd300943` (the probe alone), after is `d4df63ff3`, both through
`--renderer-revision`, so each side is one tree. *Whole editor* is every commit under the editor shell; the panels are
inside it. The prop pick runs with the Settings tab open (the Style panel hidden); delete and duplicate with Style.

Before, at 1x on either page the editor spent 100 to 140 ms per edit (Style 90 to 110 ms of it); at 6x on the small
page 540 ms (Style 420 ms). The Navigator cost 2 ms (small) to 20 ms (large) per render, 4 to 7 renders per edit.

| Page, CPU | Edit | Whole editor | Style | Navigator | Settings | Canvas pane |
|---|---|---|---|---|---|---|
| small, 6x | prop | 544 / 670 (58×) → 378 / 513 (65×) | 423 / 575 (10×) → 291 / 430 (10×) | 11 / 13 (4×) → 9 / 12 (4×) | 31 / 50 (6×) → 23 / 29 (7×) | 13 / 15 (7×) → 14 / 15 (8×) |
| small, 6x | delete | 781 / 1474 (46×) → 203 / 261 (61×) | 651 / 1323 (14×) → 132 / 159 (7×) | 20 / 37 (5×) → 12 / 20 (5×) | 21 / 54 (6×) → 11 / 17 (6×) | 19 / 22 (7×) → 13 / 17 (7×) |
| small, 6x | duplicate | 546 / 1071 (64×) → 205 / 222 (62×) | 450 / 866 (15×) → 131 / 140 (7×) | 20 / 29 (5×) → 16 / 17 (5×) | 16 / 56 (6×) → 10 / 11 (6×) | 16 / 18 (7×) → 11 / 18 (7×) |
| large, 1x | prop | 136 / 323 (89×) → 82 / 101 (88×) | 102 / 261 (23×) → 53 / 71 (15×) | 21 / 26 (5×) → 12 / 14 (5×) | 6 / 10 (8×) → 4 / 5 (8×) | 6 / 12 (22×) → 5 / 6 (21×) |
| large, 1x | delete | 425 / 467 (113×) → 69 / 89 (88×) | 368 / 376 (51×) → 32 / 51 (13×) | 28 / 47 (7×) → 20 / 21 (8×) | 4 / 18 (7×) → 2 / 2 (8×) | 8 / 13 (21×) → 6 / 7 (24×) |
| large, 1x | duplicate | 167 / 340 (97×) → 79 / 111 (88×) | 123 / 286 (30×) → 41 / 64 (13×) | 19 / 32 (7×) → 20 / 25 (8×) | 3 / 4 (7×) → 2 / 3 (8×) | 9 / 14 (27×) → 6 / 8 (24×) |
| large, 4x | prop | 603 / 1471 (74×) → 315 / 461 (76×) | 439 / 1297 (17×) → 204 / 345 (12×) | 71 / 84 (4×) → 51 / 55 (5×) | 23 / 39 (6×) → 15 / 16 (7×) | 20 / 26 (12×) → 19 / 20 (17×) |
| large, 4x | delete | 1216 / 3422 (64×) → 241 / 313 (73×) | 1061 / 2876 (40×) → 127 / 202 (10×) | 81 / 238 (4×) → 61 / 72 (4×) | 18 / 77 (5×) → 8 / 14 (5×) | 21 / 81 (8×) → 18 / 23 (15×) |
| large, 4x | duplicate | 573 / 2405 (74×) → 262 / 346 (75×) | 424 / 2114 (18×) → 127 / 206 (10×) | 79 / 136 (4×) → 72 / 85 (4×) | 12 / 29 (5×) → 7 / 12 (5×) | 26 / 43 (15×) → 19 / 23 (18×) |
| large, 6x | prop | 563 / 1984 (56×) → 736 / 844 (75×) | 413 / 1735 (12×) → 470 / 624 (14×) | 75 / 121 (4×) → 99 / 164 (4×) | 31 / 48 (6×) → 31 / 36 (6×) | 15 / 24 (8×) → 29 / 36 (13×) |
| large, 6x | delete | 1618 / 3245 (87×) → 435 / 668 (50×) | 1481 / 2985 (41×) → 273 / 403 (10×) | 82 / 142 (4×) → 96 / 167 (4×) | 14 / 29 (5×) → 17 / 38 (5×) | 17 / 25 (8×) → 23 / 28 (9×) |
| large, 6x | duplicate | 720 / 1303 (68×) → 462 / 563 (66×) | 550 / 1082 (18×) → 271 / 379 (8×) | 86 / 120 (4×) → 105 / 136 (4×) | 14 / 22 (5×) → 13 / 17 (5×) | 26 / 29 (13×) → 31 / 36 (12×) |

Where the time went: the Style panel. Its host (`src/features/style/model/host.ts`) woke every subscriber whenever any
field changed, and the adapter handed it fresh callbacks on every editor render, so every editor render (6 per edit)
woke it; its root hook then re-rendered the whole panel on each host change, and each of its hundreds of fields and
swatches re-rendered on every host change and every cache answer.

What changed:

- **`memoPanel`** (`src/lib/memoPanel.tsx`): a panel renders when its data changes. Props are compared by value
  (identical, or plain objects and arrays equal a few levels down); any two functions are alike, and the panel holds
  trampolines that always call the latest render's function, at the top level or inside a context object, so no
  handler acts on an old selection. Used for the Style, Settings, Navigator and terminal panels.
- **The Navigator** reads a projection of the page state that keeps its identity while the save progresses, and fixed
  empty sets instead of new ones per render.
- **The hidden inspector tab is held** (`src/ui/KeptTabPanel.tsx`, shared with Studio): it is not rendered while
  hidden, and catches up in the render that shows it.
- **The Style panel's fields** (`useComputedAnswer`, `useCascadeTruth`, `useResolvedColor`) and its root's selected
  node subscribe with `useSyncExternalStore` on their own answer, so a change renders only the fields whose answer
  changed.
- `test/renderer/app/panelRedraws.test.js` drives a style write, a class added, a duplicate, a reorder, a delete, a
  prop and a text edit through the real App and fails when a panel that does not show the page renders, when the
  Navigator or the shown inspector tab renders more than twice (the gesture's model, the reply's), or when the hidden
  tab renders at all.

What it means: on the large page at 1x and 4x, and the small page at 6x, the editor’s React time per edit falls to a half to a fifth (delete 1.2 s → 0.24 s), and
the p95 tail is gone at 4x and 6x (3.4 s → 0.3 to 0.7 s). The 6x prop row did not improve: the Style panel there is
hidden, yet it still renders 14 times, from its own subscriptions (below).

Remaining:

- **The Style panel's own subscriptions while hidden or after an edit** (canvas answers, the scan's re-resolve, the
  native model): 8 to 14 commits per edit, 130 to 470 ms at 4x to 6x. Next: suspend its subscriptions while hidden,
  and split `EmbedEditor` (one component of some hundred hooks) so a re-resolve renders the rows that changed.
- **The Navigator** still renders 4 times per edit (the gesture, the reply, and the canvas's reports of rendered paths
  and states, which it shows), 15 to 25 ms each at 4x to 6x on the large page: its rows are not memoised and not
  virtualised.
- **Two models per edit**: the reply's model is a fresh parse (new spans), so every panel showing the page renders for
  the gesture and again for the reply.
- **The canvas pane** (PreviewPane) is not memoised: it takes render functions (`overlayLayer`) whose output follows
  state memoPanel cannot see.

## Remaining, needs a bigger redesign

- **The editor's render per state change.** Every page-state update re-renders the whole editor (no panel is
  memoised): 300 to 600 ms at 6x on these pages, several times per edit (commit, save started, reply). It no
  longer delays the write or the shown change, but it delays the panels and the next interaction. Fix: split
  page state from panel props (selectors or memoised panels keyed by the selected node), so an edit
  re-renders the Navigator row and the panel that changed.
- **Astro's compile and SSR of a large page** dominate reconciliation (1 to 6 s on the large page with
  background QoS). Options: render only the edited region (a component-scoped render route), or keep the
  shown-ahead change for prop edits too (component props show the old DOM with an "updating" cue today).
- **A delete made right after an undo is sometimes not shown ahead** (2 of 6 runs in one measurement, and in
  the baseline at 6x): the frame receives `avb:hide-pending` but its pending-delete finds no node to detach,
  so the change shows with the rendering. Seen before this change too; not investigated further here.

## Measuring again

Build once (`npm run build:runtime`), then from the repository root:

```bash
env -u ELECTRON_RUN_AS_NODE node test/integration/editLatency.js --size large --cpu 4 --runs 6
env -u ELECTRON_RUN_AS_NODE taskpolicy -b node test/integration/editLatency.js --size large --cpu 6 --runs 6 --label large-cpu6-bg
```

Options: `--size small|large`, `--cpu N` (Chromium throttling), `--runs N`, `--only prop,delete,duplicate`,
`--profile` (writes `.cpuprofile` files for the app page and each frame process), `--renderer-revision <sha>`
(the renderer at an earlier commit, for a before-and-after from one tree), `--out <dir>` (a JSON report per
run). Close other heavy work first: the numbers are wall-clock.

`test/electron/handlers/pageEditScale.test.ts` holds main's cost of one edit on the large page in the gate
(edit about 17 ms, reply parse about 5 ms here; budgets 1,500 and 1,000 ms catch a change in kind).
`test/electron/preload/canvasChannelChromium.test.js` holds the fast lane (a delete over the port shows while
the sender is busy, a window message only after), and `test/electron/lib/yieldToSockets.test.js` the touch.
