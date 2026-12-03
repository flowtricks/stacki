# UI conventions

Rules for how Stacki's interface looks and behaves that hold in Desktop, Studio and the demo alike. AGENTS.md holds
the code standards; this file holds the interface rules that a machine check backs.

## Reorder by drag

Items are reordered by dragging, never with up or down arrow buttons or "Move up" / "Move down" menu entries, and the
place a dragged item would land is always the Navigator's blue insertion line between items (`src/ui/DropLine.tsx`,
styles.css `.drop-indicator`; `useListReorder` marks the row `drop-before` / `drop-after` and the shared rule draws
it), never a border, outline, shadow or fill on an item. The keyboard keeps reordering without visible arrows through
the shared grip, `src/ui/ReorderGrip.tsx` (Space lifts, arrows move, Space drops, each step announced). Why: one
gesture and one line everywhere, so every list reads alike and a drop never looks like a selection or an error.
`test/renderer/ui/reorderByDrag.test.js` holds it; `.claude/skills/reorder-by-drag/SKILL.md` is the how-to.
