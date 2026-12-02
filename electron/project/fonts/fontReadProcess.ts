// The reading process: reads one font file's tables per message and answers with what it found (fontReader.ts).
// It runs as an Electron utility process in the app and as a Node child in the tests, so it listens on whichever
// channel its parent gave it. A file that breaks the reader is answered "damaged"; one that hangs it is stopped by
// the parent's watchdog.
import { readFontMetadata, type MetadataRead } from './fontMetadata';
import { parseReadRequest, type ReadReply } from './fontReadMessages';

interface ParentPort {
  readonly on: (event: 'message', listener: (event: { readonly data: unknown }) => void) => void;
  readonly postMessage: (message: unknown) => void;
}

function isParentPort(value: unknown): value is ParentPort {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, 'postMessage') === 'function' && typeof Reflect.get(value, 'on') === 'function'
  );
}

function answer(message: unknown): ReadReply | undefined {
  const request = parseReadRequest(message);
  if (request === undefined) {
    return undefined;
  }
  let read: MetadataRead;
  try {
    read = readFontMetadata(request.bytes);
  } catch {
    read = { kind: 'damaged' };
  }
  return { id: request.id, read };
}

const parentPort: unknown = Reflect.get(process, 'parentPort');
if (isParentPort(parentPort)) {
  parentPort.on('message', (event) => {
    const reply = answer(event.data);
    if (reply !== undefined) {
      parentPort.postMessage(reply);
    }
  });
} else {
  process.on('message', (message: unknown) => {
    const reply = answer(message);
    if (reply !== undefined) {
      process.send?.(reply);
    }
  });
}
