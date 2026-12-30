# Canvas selection and outlines

**A new feature must not change anything in this list.** Each rule has a row in
`test/helpers/canvasSelectionRows.js`. The rows run in the real app on a real Astro dev server, with real mouse
input, and compare every outline and name chip on the canvas:

```
env -u ELECTRON_RUN_AS_NODE npm test -- electron/app/canvasSelection
```

`STACKI_SELECTION_ROWS=<id,id>` with `node test/electron/app/canvasSelection.test.js` runs single rows (build first).
The table needs macOS and Studio's packages (`npm --prefix studio ci`); elsewhere it reports itself skipped.

## Behaviours that must hold

| Behaviour | Row |
|---|---|
| With words selected in a component, one click on a sibling selects it, below or above | `sibling-below-and-above` |
| What a hover outlines, a click selects | `hovered-sibling-is-what-a-click-selects` |
| The blank part of a text's box is the text | `blank-space-inside-the-text-box` |
| A click on the component's own body selects the component alone | `component-body-drops-the-words` |
| Selecting something else forgets the words; coming back does not restore them | `leaving-the-component-forgets-the-words` |
| A press that drifts a few pixels is a click, and the outlines settle as after any click | `press-that-drifts-still-selects` |
| A double click edits; one click on a sibling ends the edit and selects it | `double-click-edits-and-a-click-moves-to-the-sibling` |
| The same click holds while the edit is saved, and after Undo | `sibling-after-typing-in-the-heading` |
| Literal props printed with `set:html` on a line of their own (Lumos Heading, Paragraph) select and edit | `literal-props-in-a-composed-card` |
| The same, with a save in between | `composed-card-sibling-after-typing` |
| Words that spill below a tight or fixed-height box can be clicked where they are drawn | `words-spilling-below-their-box` |
| Lines clipped away by `overflow: hidden` cannot be clicked | `clipped-away-lines-are-not-words` |
| Where two boxes overlap, the words on top are the ones named | `overlapping-boxes-give-the-words-on-top` |
| A stretched link over a card does not take the click or the double click from its words | `words-under-a-stretched-link` |
| Words a component writes itself select the component | `words-the-component-writes-select-the-component` |
| A component's outermost element selects the component, never its words | `outermost-element-selects-the-component` |
| Elements the page puts in a slot are the page's own nodes (blue) | `slot-elements-are-the-pages-own-nodes` |
| A component inside another component behaves like one on the page | `nested-inside-another-component` |
| In a loop, only the selected copy is marked, and a click picks in the copy clicked | `loop-copies-pick-in-the-copy-clicked` |
| With one loop copy selected, the pointer on another copy's words hovers that copy's component, editable or read only; a click there still picks the words | `loop-copy-not-selected-hovers-as-its-card` |
| In a loop, the sibling click holds through a save | `loop-sibling-after-typing` |
| Markup a function in the template returns (a Code block) selects and edits like any markup; its code is not written | `markup-a-function-draws-selects-and-edits` |
| Read-only text selects with one click, like editable text | `read-only-text-selects-with-one-click` |
| A double click on read-only text says why and writes nothing | `read-only-double-click-explains-and-writes-nothing` |
| A read-only sibling holds through a save | `read-only-sibling-after-typing` |
| Selecting in the Navigator leaves the words; the canvas picks again afterwards | `navigator-then-canvas` |

Related rules keep their own suites: closed-component colors and states (`docs/canvas-closed-component-text.md`),
bare words beside tags and covered elements (`test/electron/preload/canvasClickCorpus.test.js`), drag and drop
(`test/electron/preload/canvasDragChromium.test.js`), loop outlines (`test/renderer/preview/outlines.test.js`),
caret placement (`test/renderer/preview/canvasTextCaretCornerChromium.test.js`).
A loop's or a Code block's Code row in the Navigator selects that code, which has no box on the canvas, so the canvas
draws no outline for it; a canvas click afterwards selects as ever, the markup a Code block returns included
(`test/electron/app/templateCodeNavigator.test.js`). Which function shapes are Code blocks, and which stay one Code
row, is in `docs/template-code.md`.

## Who decides what a click selects

| Decision | Owner |
|---|---|
| Which source node is under the pointer | `electron/preload/frameTargets.ts` (`nodeAt`) |
| Which words a point names when several hold it | `electron/preload/frameTextPick.ts` (`preferredWords`) |
| Which words stay selected after the click | `electron/preload/frameTextPick.ts` (`pickAfterClick`, `pickAfterRedraw`) |
| Finding words on the page and drawing their marks | `electron/preload/frameTextMarks.ts`, `frameTextMatch.ts` |
| Which page node the app selects | `src/features/preview/previewSelection.ts` |

**The rule for selected words: only the person moves them.** A click, typing in other words, or selecting something
else forgets them. A redraw that cannot find them does not. While an edit is saved the app sends an empty text catalog
and, for a moment, an empty selection.

If your feature rebuilds the text catalog, patches or reloads the page, or adds a pointer listener or an overlay over
the canvas: add a row here for the click it could affect.

## What is not covered

- Markup inside a function the template calls that is not returned where the function stands (built in a
  declaration, pushed in a loop, returned by a callback that is not called there): the expression is one Code row, and
  a click on that markup selects the element around it.
- Text a component prints through its own code (a ternary or a value computed inside the component, a `{...spread}` of
  props on the instance) is not offered as words. A click selects the component.
- A full reload of the canvas frame starts with no words selected.
- Interact mode, the Client role (it uses the same canvas; what it may edit is decided by the role suites), touch, and
  Windows or Linux pointer input.

## Cleanup still to do

- `frameTextMarks.ts` still both finds words and draws them. Finding (`markedUnder`, `reachedUnder`,
  `refusedUnder`, `wordsToPick`) could move to a file of its own.
- The frame and the app hear the same click separately and can disagree for a moment. The longer fix is one message
  carrying both the node and the words.
- Several `click` listeners in the preload (words, word editing, node selection, Design mode) depend on the order they
  are installed (`preload.ts`).
