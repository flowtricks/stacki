// Every bound the CMS table holds (AGENTS.md §10), in one place. The table
// draws only the rows on screen, so a collection of any length costs the same
// per frame; these bound what one action may touch and what one read may cost.

export const TABLE_LIMITS = {
  /** Columns one table shows; a collection with more fields keeps the rest in the item editor. */
  columnsMax: 64,
  /** Rows drawn below and above the screen, so a fast scroll never shows a gap. */
  overscanRows: 8,
  /** Rows drawn at once, whatever the screen's height: a tall display still draws a bounded number. */
  drawnRowsMax: 160,
  /** Cells one paste may write: a whole sheet pasted by mistake fails fast instead of freezing. */
  pasteCellsMax: 20_000,
  /** Characters read from the clipboard. */
  clipboardCharsMax: 4_000_000,
  /** Lines one pasted block may hold (rows of a spreadsheet). */
  pasteLinesMax: 5_000,
  /** Cells one copy may read. */
  copyCellsMax: 200_000,
  /** Narrowest and widest a column is drawn or resized to. */
  widthPxMin: 72,
  widthPxMax: 800,
  /** Row height with a mouse, and with a finger (44px targets plus room). */
  rowHeightPx: 36,
  rowHeightTouchPx: 48,
  /** A view's medium and tall rows (Airtable's row heights); tall rows wrap long text over several lines. */
  rowHeightMediumPx: 60,
  rowHeightTallPx: 100,
  /** Items a source that reads them one by one reads for a view that sorts or filters by field values. */
  readsForViewMax: 500,
  /** Cells one double click on a column's edge measures to fit the column: the drawn ones, at most. */
  fitCellsMax: 400,
  /** Reads of whole items in flight at once, for a source that reads them one by one. */
  readsInFlightMax: 4,
  /** Items one source reads ahead of the screen before waiting for a scroll. */
  readsQueuedMax: 160,
  /** Writes one bulk action may queue for a source that saves item by item. */
  writesQueuedMax: 2_000,
  /** Characters a cell's preview keeps; the rest is the editor's. */
  previewCharsMax: 160,
  /** Characters of markup a cell reads to draw its formatting: tags take room the words do not, so more than the words. */
  previewSourceCharsMax: 2_000,
  /** Chips a list cell shows before it says how many more. */
  previewChipsMax: 3,
} as const satisfies Record<string, number>;
