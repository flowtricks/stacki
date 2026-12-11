// A font file that is not set up yet, drawn in itself on its "not set up" row: the host reads the project file
// in the separate reading process (with its watchdog and format check) and hands back checked bytes;
// the row makes a `FontFace` from memory under a private name (fontFaces.ts), never from a project URL or a
// remote stylesheet. Lazy: a row asks only once it scrolls into view, and a few reads run at once while the rest
// wait their turn, so every file is drawn however many there are. On a failure the row keeps the plain "Aa" with
// the reason in its tip (no toast). Recent results are kept per file and description, so redrawing rarely asks again.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { assert } from '../../../shared/core/assert';
import type { FontsHost } from '../../lib/fontsHost';
import { previewFamily } from './fontFaces';
import type { SampleState } from './useFontSample';

export const FILE_SAMPLE_LIMITS = {
  /** Reads waiting on the host at once. */
  concurrentMax: 2,
  /** Results kept between draws, oldest forgotten first. */
  settledMax: 120,
} as const satisfies Record<string, number>;

const settled = new Map<string, SampleState>();
const waiting: (() => void)[] = [];
let running = 0;

function remember(key: string, state: SampleState): void {
  settled.set(key, state);
  for (const oldest of settled.keys()) {
    if (settled.size <= FILE_SAMPLE_LIMITS.settledMax) {
      break;
    }
    settled.delete(oldest);
  }
}

function next(): void {
  assert(running >= 0, 'Running reads never go below zero');
  for (let step = 0; step < FILE_SAMPLE_LIMITS.concurrentMax && running < FILE_SAMPLE_LIMITS.concurrentMax; step += 1) {
    const start = waiting.shift();
    if (start === undefined) {
      return;
    }
    running += 1;
    start();
  }
  assert(running <= FILE_SAMPLE_LIMITS.concurrentMax, 'Reads at once are bounded');
}

async function read(host: FontsHost, file: string, key: string): Promise<SampleState> {
  const result = await host.fileSample({ file });
  if (!result.ok) {
    return { kind: 'missing', reason: 'unreadable' };
  }
  if (result.value.kind === 'missing') {
    return result.value;
  }
  const faces = result.value.faces;
  // The slot is the file, not its revision: a newer read replaces the face the older one registered.
  const family = await previewFamily(key, faces, `${host.project}\0file\0${file}`);
  return family === undefined ? { kind: 'missing', reason: 'unreadable' } : { kind: 'ready', family, weights: faces.map((face) => face.weight) };
}

/** Queues one file's read; resolves with its state. */
function queue(host: FontsHost, file: string, key: string): Promise<SampleState> {
  return new Promise((resolve) => {
    waiting.push(() => {
      read(host, file, key)
        .catch((failure: unknown) => {
          console.warn('A font file could not be previewed.', failure);
          const missing: SampleState = { kind: 'missing', reason: 'unreadable' };
          return missing;
        })
        .then((state) => {
          running -= 1;
          remember(key, state);
          resolve(state);
          next();
        }, resolve);
    });
    next();
  });
}

/** Whether an element has come into view once; true at once where IntersectionObserver is missing. */
function useSeen(target: RefObject<Element>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = target.current;
    if (seen || element === null) {
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen, target]);
  return seen;
}

/** Each file's state, in the order given; every file loads under its own private name, so weights show apart. */
export function useFileSamples(host: FontsHost, files: readonly string[], revision: string, target: RefObject<Element>): readonly SampleState[] {
  const seen = useSeen(target);
  const keys = files.map((file) => `${host.project}\0file\0${file}\0${revision}`);
  const [states, setStates] = useState<readonly SampleState[]>(() => keys.map((key) => settled.get(key) ?? { kind: 'loading' }));
  const joined = keys.join('\n');
  const latest = useRef(joined);
  latest.current = joined;
  useEffect(() => {
    if (!seen) {
      return;
    }
    const wanted = joined.split('\n');
    setStates(wanted.map((key) => settled.get(key) ?? { kind: 'loading' }));
    wanted.forEach((key, index) => {
      const file = files[index];
      if (file === undefined || settled.has(key)) {
        return;
      }
      void queue(host, file, key).then((state) => {
        if (latest.current === joined) {
          setStates((current) => current.map((each, at) => (at === index ? state : each)));
        }
      });
    });
    // `files` is `joined` read back; listing both would ask twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `files` is `joined` read back.
  }, [seen, joined, host]);
  return states;
}
