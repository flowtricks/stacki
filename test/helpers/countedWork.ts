// Work counted, not timed: a number the machine's load cannot change, for a test that says how work grows with its input.
//
// Why: `timeGrowth` (scaleFixtures.ts) compares the machine with itself, and still read 24.3 for work that reads 10 to 16
// (deepPage on a macOS runner, run 52430575436), because a busy machine need not slow both sizes alike.
//
// What is counted: how many times each block of JavaScript ran (V8's precise coverage, exact and the same on every run),
// and how many characters regular expressions and string searches read, which happens inside one call that the first
// count sees as one. What is not: the steps a pattern backtracks (test/shared/properties/siteSettingsBasePath.test.ts
// still times those), and what the engine copies by itself, such as joined text made flat to be read (deepPage.test.js
// counts the bytes that takes).
//
// Load this helper before the code it measures: V8 counts the blocks of code compiled after the counting starts, which is
// when this file loads. Code compiled before reads as one block a call, so a loop in it would look free; a suite that
// measures a known loop of its own subject (`workGrowth` of about 8 for 8 times the input, never 1) would show it.
import { Session, type Profiler } from 'node:inspector';

const session = new Session();
session.connect();
session.post('Profiler.enable', throwIfFailed);
// `detailed` counts the blocks inside a function too, so a loop's body is counted each time round.
session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true }, throwIfFailed);

export interface WorkCount {
  /** Times a block of JavaScript ran. */
  readonly blocks: number;
  /** Characters read by regular expressions and string searches. */
  readonly characters: number;
}

/** Runs `work` once and returns how much it did. The same work gives the same numbers on any machine. */
export function countWork(work: () => void): WorkCount {
  let characters = 0;
  const restore = countScans((count) => {
    characters += count;
  });
  try {
    // Set to zero and left unread: reading the counts is work too, and would be charged to `work`.
    session.post('Profiler.takePreciseCoverage', throwIfFailed);
    work();
    let blocks = 0;
    session.post('Profiler.takePreciseCoverage', (error: unknown, taken: Profiler.TakePreciseCoverageReturnType) => {
      throwIfFailed(error);
      blocks = blocksRun(taken.result);
    });
    if (blocks === 0) {
      throw new Error('Assertion failed: countWork saw no code run');
    }
    return { blocks, characters };
  } finally {
    restore();
  }
}

/** How much more work the `large` input is than the `small` one: about `k` for linear work on `k` times the input. */
export function workGrowth(work: { readonly small: () => void; readonly large: () => void }): number {
  // A first pass fills what is made once and kept, so neither count holds it.
  work.small();
  const small = countWork(work.small);
  const large = countWork(work.large);
  return (large.blocks + large.characters) / (small.blocks + small.characters);
}

// The inspector says "no error" with its own empty value, so an error is known by being one.
function throwIfFailed(error: unknown): void {
  if (error instanceof Error) {
    throw error;
  }
}

function blocksRun(scripts: readonly Profiler.ScriptCoverage[]): number {
  let blocks = 0;
  for (const script of scripts) {
    for (const each of script.functions) {
      for (const range of each.ranges) {
        blocks += range.count;
      }
    }
  }
  return blocks;
}

// The searches that read text inside one call, wrapped while the work runs. Returns the way to take the wrappers off.
function countScans(add: (characters: number) => void): () => void {
  const undo: (() => void)[] = [];
  // `prepare` runs before the call and returns what reads the result after it: a pattern moves its own `lastIndex`.
  const wrap = (owner: object, name: string, prepare: (receiver: unknown, input: readonly unknown[]) => (result: unknown) => number): void => {
    const descriptor = Object.getOwnPropertyDescriptor(owner, name);
    const original: unknown = descriptor?.value;
    if (descriptor === undefined || typeof original !== 'function') {
      throw new Error(`Assertion failed: ${name} is a method`);
    }
    Object.defineProperty(owner, name, {
      ...descriptor,
      value(this: unknown, ...input: readonly unknown[]): unknown {
        const read = prepare(this, input);
        const result: unknown = Reflect.apply(original, this, input);
        add(Math.max(0, read(result)));
        return result;
      },
    });
    undo.push(() => Object.defineProperty(owner, name, descriptor));
  };
  // `test`, `match`, `replace`, `search` and `split` with a pattern all go through `exec` once it is not the engine's own.
  wrap(RegExp.prototype, 'exec', (receiver, [text]) => {
    const pattern = receiver instanceof RegExp ? receiver : undefined;
    const from = pattern?.global === true || pattern?.sticky === true ? pattern.lastIndex : 0;
    const length = String(text).length;
    return (result) => {
      if (Array.isArray(result)) {
        return Number(Reflect.get(result, 'index')) + String(result[0]).length - from;
      }
      // A sticky pattern looks in one place only.
      return pattern?.sticky === true ? 1 : length - from;
    };
  });
  wrap(String.prototype, 'indexOf', (receiver, [, from]) => {
    const start = Number(from ?? 0);
    return (result) => (Number(result) < 0 ? String(receiver).length : Number(result)) - start;
  });
  wrap(String.prototype, 'includes', (receiver, [part, from]) => {
    return (result) => (result === true ? String(part).length : String(receiver).length - Number(from ?? 0));
  });
  for (const name of ['replaceAll', 'split', 'normalize', 'toLowerCase', 'toUpperCase']) {
    wrap(String.prototype, name, (receiver) => () => String(receiver).length);
  }
  return () => {
    for (const each of undo) {
      each();
    }
  };
}
