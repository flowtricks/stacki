// Lets requests already started (a fetch to the dev server) reach their socket before synchronous
// work runs. Why: Node writes a fetch's request only once the event loop turns, and a page edit's
// reply parses the whole page synchronously right after the write. The dev server's `/__avb/touch`
// started by the write then waited for that parse (measured: the full parse, 75 ms on a large page
// on a fast Mac, docs/perf/edit-latency.md) before the canvas's compile could even begin.
//
// How many turns a fetch takes to write differs by runtime (measured with a new connection: 2 on
// Node 22, 3 on Node 26, 4 in Electron 44's Node 24), so the yield waits for the write itself, as
// fetch's client (undici) reports it on `node:diagnostics_channel`: a request is unsent from its
// creation until its headers are written, or until it fails or is answered. Each turn costs
// microseconds.
import diagnosticsChannel from 'node:diagnostics_channel';

/**
 * Runaway guard, never reached in practice: ten times the most turns a new connection took to
 * write (4). It only ends the wait for a request that is still connecting (another fetch the
 * process started), whose write would hold the yield for no gain.
 */
const YIELD_TURNS_MAX = 40;

// The fetches started and not yet written. Bounded by the requests in flight in this process: each
// leaves on its write, its failure or its answer.
const unsent = new Set<object>();

diagnosticsChannel.subscribe('undici:request:create', (message) => {
  const request = requestOf(message);
  if (request !== undefined) {
    unsent.add(request);
  }
});
for (const channel of ['undici:client:sendHeaders', 'undici:request:error', 'undici:request:headers']) {
  diagnosticsChannel.subscribe(channel, (message) => {
    const request = requestOf(message);
    if (request !== undefined) {
      unsent.delete(request);
    }
  });
}

// At least one turn, then as many as the unsent requests need: a fetch may announce its request a
// microtask after it was called, so the set is read only once the loop has turned.
export async function yieldToSockets(): Promise<void> {
  for (let turn = 0; turn < YIELD_TURNS_MAX; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    if (unsent.size === 0) {
      return;
    }
  }
}

/** The request an undici channel message is about: an object identity, used only as a set key. */
function requestOf(message: unknown): object | undefined {
  if (typeof message !== 'object' || message === null) {
    return undefined;
  }
  const request: unknown = Reflect.get(message, 'request');
  if (typeof request !== 'object' || request === null) {
    return undefined;
  }
  return request;
}
