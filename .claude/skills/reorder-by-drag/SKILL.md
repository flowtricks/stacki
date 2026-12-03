---
name: reorder-by-drag
description: Stacki's rule for any list or ordering UI. Items are reordered by dragging, never with up or down arrow buttons or Move up / Move down menu entries, and the drop position is always the Navigator's blue insertion line between items, never a border, outline, shadow or fill on an item. Use whenever you build or change a list whose order the person can change.
---

# Reorder by drag

## When to use

Any UI where the person can change the order of items: list fields, CMS fields and options, loop sorts and filters,
font fallbacks, menus, settings rows, layers, sections. Read this before adding a row, a grip, a drag or a keyboard move.

## The rule

- Items move by **dragging**. Never add up or down arrow buttons, chevrons, or "Move up" / "Move down" menu entries.
- Where a dragged item would land is shown by the **shared insertion line** between items: the Navigator's line
  (`src/ui/DropLine.tsx`, styles.css `.drop-indicator`), above or below the item by the pointer's half, and after the
  last item. Never change an item's border, outline, box shadow or background to show a drop.
- The keyboard keeps a way to reorder **without visible arrow buttons**: the shared grip (`src/ui/ReorderGrip.tsx`).
  Focus it, Space or Enter lifts the row, the arrow keys (Home, End) move it, Space, Enter or Escape puts it down, and
  each step is announced to screen readers. Alt+Up / Alt+Down on a focused row is fine too.

Why: one gesture and one line everywhere, so every list reads and behaves alike, and a drop never looks like a
selection or an error state.

## The shared pieces

| Need | Use |
|---|---|
| Pointer drag over a list of rows | `useListReorder` (`src/ui/useListReorder.ts`): spread `rowProps(index)` on each row and add `rowClass(index)` to its class |
| The line | automatic: `rowClass` marks the row `drop-before` / `drop-after` and styles.css draws the line from the `.drop-indicator` rule; or render `<DropGap edge=… />` / `<DropLine />` yourself |
| Keyboard reorder | `<ReorderGrip label index count disabled onMove />` at the row's start |
| The edge for a gap | `dropEdgeOf(index, gap, count)` (`src/ui/DropLine.tsx`) |

## Example

```tsx
const reorder = useListReorder({ count: items.length, onMove: move });
return items.map((item, index) => (
  <div key={item.id} {...reorder.rowProps(index)} className={`my-row ${reorder.rowClass(index)}`}>
    <ReorderGrip label={item.name} index={index} count={items.length} disabled={false} onMove={move} />
    {item.name}
  </div>
));
```

## The guard

`test/renderer/ui/reorderByDrag.test.js` fails on a move-up or move-down control or message, and on any stylesheet
rule that marks a drop target with a border, outline, shadow or fill (only the shared line's rule may draw; a target
that takes an item *into* it is allowlisted there with its reason). Docs: `docs/ui-conventions.md`.
