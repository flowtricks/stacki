// Reading what a font file says about itself (fontMetadata.ts) happens in a separate process: a hostile file that
// makes the reader loop, or ask for far more memory than its size, ends only that process. The process is started
// on first use, reads one file at a time, and is stopped (then started again for the next file) when a read takes
// longer than FONT_LIMITS.parseMsMax. Electron runs it as a utility process with its own heap limit
// (electron/handlers/fontHandlers.ts); the tests run the same file under Node.
import { fork } from 'node:child_process';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { readFontMetadata, type MetadataRead } from './fontMetadata';
import { parseReadReply, type ReadRequest } from './fontReadMessages';

/** A read: what the file says, or `timeout` when it was stopped. Damaged files and crashes read as damaged. */
export type FontRead = MetadataRead | { readonly kind: 'timeout' };

export type FontReader = (bytes: Uint8Array) => Promise<FontRead>;

/** The few things used of the separate process, whichever kind runs it. */
export interface ReaderChild {
  readonly post: (message: ReadRequest) => void;
  readonly onMessage: (listener: (message: unknown) => void) => void;
  readonly onExit: (listener: () => void) => void;
  readonly kill: () => void;
}

/** The process's script, beside this file once built. */
export const READER_SCRIPT = path.join(__dirname, 'fontReadProcess.js');

/** Reads in this process: only for tests of other parts, and never for files a person chose. */
export const inProcessFontReader: FontReader = (bytes) => Promise.resolve(readFontMetadata(bytes));

/** The script under Node, with structured cloning so bytes travel as bytes. */
export function nodeReaderChild(): ReaderChild {
  const child = fork(READER_SCRIPT, [], {
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    execArgv: [`--max-old-space-size=${FONT_LIMITS.parseHeapMegabytesMax}`],
  });
  return {
    post: (message) => {
      child.send(message);
    },
    onMessage: (listener) => {
      child.on('message', listener);
    },
    onExit: (listener) => {
      child.once('exit', listener);
    },
    kill: () => {
      child.kill('SIGKILL');
    },
  };
}

/** One read at a time through the separate process, each stopped at the time limit. */
export function processFontReader(limits: { readonly timeoutMs: number }, spawn: () => ReaderChild): FontReader {
  assert(limits.timeoutMs > 0, 'A read has a time limit');
  let child: ReaderChild | undefined;
  let next = 1;
  let queue: Promise<unknown> = Promise.resolve();
  let pending: { readonly id: number; readonly settle: (read: FontRead) => void } | undefined;
  const live = (): ReaderChild => {
    if (child !== undefined) {
      return child;
    }
    const started = spawn();
    child = started;
    started.onMessage((message) => {
      const reply = parseReadReply(message);
      if (reply !== undefined && pending !== undefined && reply.id === pending.id) {
        pending.settle(reply.read);
      }
    });
    started.onExit(() => {
      if (child === started) {
        child = undefined;
      }
      // A crash mid-read is a file that cannot be read safely.
      pending?.settle({ kind: 'damaged' });
    });
    return started;
  };
  const readOne = (bytes: Uint8Array): Promise<FontRead> =>
    new Promise<FontRead>((resolve) => {
      assert(pending === undefined, 'One read at a time');
      const id = next;
      next += 1;
      const running = live();
      const timer = setTimeout(() => {
        settle({ kind: 'timeout' });
        running.kill();
        if (child === running) {
          child = undefined;
        }
      }, limits.timeoutMs);
      const settle = (read: FontRead): void => {
        if (pending?.id !== id) {
          return;
        }
        clearTimeout(timer);
        pending = undefined;
        resolve(read);
      };
      pending = { id, settle };
      running.post({ id, bytes });
    });
  return (bytes) => {
    assert(bytes.length <= FONT_LIMITS.fileBytesMax, 'A font is read only within the upload limit');
    const result = queue.then(() => readOne(bytes));
    queue = result.catch(() => undefined);
    return result;
  };
}
