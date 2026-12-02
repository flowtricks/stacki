// Where a project file opens in the code window, the one model every "open at a place" caller uses: Settings trace
// rows and "Open as code", Config rows, audit findings, Settings > Packages' "Used in" rows. A line, or the lines of
// something written over several (a setting, key through value), 1-based and inclusive; the column the cursor goes to
// (an import's specifier); and, when the file names what was looked for several times (a package imported in two
// places), every place, so the window can step between them ("1 of 3", CodeSpotStepper.tsx). The window centres the
// line and bands it briefly (src/ui/codeRevealFlash.ts).
export interface CodeSpot {
  /** 1-based. */
  readonly line: number;
  /** 1-based. */
  readonly column: number;
}

export interface CodeReveal {
  /** 1-based. */
  readonly line: number;
  /** The last line revealed; `line` alone when absent. */
  readonly lineLast?: number;
  /** 1-based on `line`; the line's text start when absent. */
  readonly column?: number;
  /** Every place in the file, in reading order, the opened one among them; absent or one long when there is no other. */
  readonly spots?: readonly CodeSpot[];
}
