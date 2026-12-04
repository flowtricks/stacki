// Whether two parses of a page show the same tree: equal in everything but where in the text each part sits.
//
// Why: a page edit reaches the panels twice: once as the gesture's predicted tree, then as the save's reply, a fresh
// parse of the written file. The reply nearly always shows the same tree, yet every node in it is a new object with
// new source offsets (an edit near the top moves every offset after it), so every panel showing the page rendered it
// again (docs/perf/edit-latency.md, "Panel redraws"). The panels that only show the tree (the Navigator, the Style
// and Settings panels) read no offsets; they keep the tree they have when the reply shows the same one. Anything that
// does read offsets (code ranges, the canvas's text) reads the page state, which always holds the reply.
//
// The comparison walks both trees with an explicit stack, never recursion: a page of any size works (AGENTS.md
// rule 11), and the walk is bounded by the smaller tree, each value visited once.

/** The keys that say where a part sits in the text, not what it is: node and attribute spans, an import's slot. */
const OFFSET_KEYS: ReadonlySet<string> = new Set(['start', 'end', 'attrSpans', 'at', 'bodyStart']);

/** Whether `before` and `after` are equal once their source offsets (OFFSET_KEYS) are left out, at every depth. */
export function sameShownTree(before: unknown, after: unknown): boolean {
  // Every pair pushed is a pair of children of a pair already taken, and a parse is a tree (it came through IPC as
  // JSON, which holds no cycles), so the walk ends after at most one visit per value of `after`.
  const pending: [unknown, unknown][] = [[before, after]];
  for (let pair = pending.pop(); pair !== undefined; pair = pending.pop()) {
    const [left, right] = pair;
    if (left === right) {
      continue;
    }
    if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
      return false;
    }
    if (Array.isArray(left) !== Array.isArray(right)) {
      return false;
    }
    const leftKeys = shownKeys(left);
    const rightKeys = shownKeys(right);
    if (leftKeys.length !== rightKeys.length) {
      return false;
    }
    for (const key of rightKeys) {
      if (!Object.hasOwn(left, key)) {
        return false;
      }
      pending.push([Reflect.get(left, key), Reflect.get(right, key)]);
    }
  }
  return true;
}

function shownKeys(value: object): readonly string[] {
  return Object.keys(value).filter((key) => !OFFSET_KEYS.has(key));
}
