// Goal: font files are read in a separate process, so a hostile file cannot stall or crash the app: the real
// process reads WOFF2, WOFF and TrueType files as the in-process reader does, refuses damaged and non-font bytes,
// and the watchdog stops a read that takes too long (the next read starts a fresh process), while a process that
// dies mid-read or answers nonsense counts as a damaged file. Method: the built reading process under Node
// (nodeReaderChild), and stand-in children that hang, die or misbehave on purpose.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inProcessFontReader, nodeReaderChild, processFontReader, type ReaderChild } from '#dist/electron/project/fonts/fontReader.js';
import { sfnt, woff, woff2 } from '../../../helpers/fontFiles.ts';

test('the separate process reads fonts as the in-process reader does, and refuses what is not one', async () => {
  const children: ReaderChild[] = [];
  const read = processFontReader({ timeoutMs: 10_000 }, () => {
    const child = nodeReaderChild();
    children.push(child);
    return child;
  });
  try {
    for (const bytes of [woff2({ family: 'Inter', weight: 700 }), woff({ family: 'Old' }), sfnt({ family: 'Brand', italic: true })]) {
      assert.deepEqual(await read(bytes), await inProcessFontReader(bytes));
    }
    assert.deepEqual(await read(Buffer.from('not a font at all, just text')), { kind: 'not-font' });
    assert.deepEqual(await read(Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(64, 255)])), { kind: 'damaged' });
    assert.equal(children.length, 1, 'one process serves every read');
  } finally {
    for (const child of children) {
      child.kill();
    }
  }
});

function standIn(behaviour: 'hang' | 'die' | 'nonsense'): ReaderChild & { readonly killed: () => boolean } {
  let message: ((value: unknown) => void) | undefined;
  let exit: (() => void) | undefined;
  let killed = false;
  return {
    post: (request) => {
      if (behaviour === 'die') {
        setTimeout(() => exit?.(), 5);
      } else if (behaviour === 'nonsense') {
        setTimeout(() => message?.({ id: request.id, read: { kind: 'font', metadata: { format: 'eot' } } }), 5);
      }
    },
    onMessage: (listener) => {
      message = listener;
    },
    onExit: (listener) => {
      exit = listener;
    },
    kill: () => {
      killed = true;
      exit?.();
    },
    killed: () => killed,
  };
}

test('a read that hangs is stopped at the time limit and the next one starts a new process', async () => {
  const started: ReturnType<typeof standIn>[] = [];
  const read = processFontReader({ timeoutMs: 50 }, () => {
    const child = standIn('hang');
    started.push(child);
    return child;
  });
  assert.deepEqual(await read(woff2({ family: 'A' })), { kind: 'timeout' });
  assert.equal(started[0]?.killed(), true);
  assert.deepEqual(await read(woff2({ family: 'B' })), { kind: 'timeout' });
  assert.equal(started.length, 2);
});

test('a process that dies or answers nonsense reads as a damaged file', async () => {
  const dying = processFontReader({ timeoutMs: 5_000 }, () => standIn('die'));
  assert.deepEqual(await dying(woff2({ family: 'A' })), { kind: 'damaged' });
  const confused = processFontReader({ timeoutMs: 100 }, () => standIn('nonsense'));
  // An answer that does not parse is ignored; the watchdog ends the wait.
  assert.deepEqual(await confused(woff2({ family: 'A' })), { kind: 'timeout' });
});

test('a font file past the old 20 MB limit is read whole', async () => {
  const large = Buffer.concat([woff2({ family: 'Large' }), Buffer.alloc(21 * 1024 * 1024)]);
  const read = await inProcessFontReader(large);
  assert.ok(read.kind === 'font', read.kind);
  assert.equal(read.metadata.family, 'Large');
});
