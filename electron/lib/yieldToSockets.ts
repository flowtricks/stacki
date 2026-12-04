// Lets requests already started (a fetch to the dev server) reach their socket before synchronous
// work runs. Why: Node writes a fetch's request only once the event loop turns, and a page edit's
// reply parses the whole page synchronously right after the write. The dev server's `/__avb/touch`
// started by the write then waited for that parse (measured: the full parse, 75 ms on a large page
// on a fast Mac, docs/perf/edit-latency.md) before the canvas's compile could even begin. Two
// turns of the loop are what a pooled fetch takes to write (one is not enough); they cost well
// under a millisecond.

const TURNS = 2;

export async function yieldToSockets(): Promise<void> {
  for (let turn = 0; turn < TURNS; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
