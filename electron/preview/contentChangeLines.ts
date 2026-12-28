// Reads the dev server's "content changed" lines (shared/ipc/devContentChange.ts) out of its output, which arrives in
// chunks that can end anywhere, inside a line too.
import { assert } from '../../shared/core/assert';
import { CONTENT_CHANGE_LINE, parseDevContentChange, type DevContentChange } from '../../shared/ipc/devContentChange';

// What is kept of an unfinished line: the line looked for, its time and room to spare. Other lines can be any length,
// and only their end is held while they are unfinished.
const PARTIAL_LINE_CHARS_MAX = 256;

/** A reader for one stream: give it each chunk, and it says each change, once. */
export function createContentChangeReader(changed: (change: DevContentChange) => void): (chunk: string) => void {
  let partial = '';
  return (chunk) => {
    const lines = (partial + chunk).split('\n');
    partial = (lines.pop() ?? '').slice(-PARTIAL_LINE_CHARS_MAX);
    assert(partial.length <= PARTIAL_LINE_CHARS_MAX, 'The unfinished line held is bounded');
    for (const line of lines) {
      const change = contentChangeOf(line.trim());
      if (change !== undefined) {
        changed(change);
      }
    }
  };
}

// The project's own code prints on the same stream, so a line that only resembles one is passed over.
function contentChangeOf(line: string): DevContentChange | undefined {
  if (!line.startsWith(CONTENT_CHANGE_LINE)) {
    return undefined;
  }
  const time = line.slice(CONTENT_CHANGE_LINE.length).trim();
  return /^[1-9]\d{0,15}$/.test(time) && Number.isSafeInteger(Number(time)) ? parseDevContentChange({ atMs: Number(time) }) : undefined;
}
