// Where a project file opens in the code window: a line, or the lines of something written over several (a setting,
// key through value). 1-based and inclusive. The window scrolls to it and bands it briefly (src/ui/codeRevealFlash.ts).
export interface CodeReveal {
  readonly line: number;
  /** The last line revealed; `line` alone when absent. */
  readonly lineLast?: number;
}
