# UI rules awaiting the owner's approval for AGENTS.md

AGENTS.md changes only with a human's approval. Each entry is the exact addition proposed, ready to paste once
approved; until then the rule lives in `docs/ui-conventions.md` and its guard test.

## Reorder by drag

Proposed: a new section after "Scroll containers" in AGENTS.md, one line:

```md
## Reordering

Items are reordered by dragging, never with up or down buttons, and the drop is shown by the shared insertion line (`src/ui/DropLine.tsx`), never an item's border or fill; keyboard reordering goes through `src/ui/ReorderGrip.tsx`. `test/renderer/ui/reorderByDrag.test.js` rejects the rest (docs/ui-conventions.md).
```
