// Where a project file opens in the code window: a place (1-based line and column), and, when the file names what was
// looked for several times (a package imported in two places), every place, so the window can step between them.
// Used by Settings > Packages' "Used in" rows; the code window centres and bands the line (src/ui/codeLineReveal.ts).
export interface CodeSpot {
  readonly line: number;
  readonly column: number;
}

export interface CodeOpenAt {
  /** 1-based. */
  readonly line: number;
  /** 1-based; the line's text start when absent. */
  readonly column?: number;
  /** Every place in the file, in reading order, the opened one among them; absent or one long when there is no other. */
  readonly spots?: readonly CodeSpot[];
}
