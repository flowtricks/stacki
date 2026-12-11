// A configured font drawn in itself: its faces asked of the host (fontFaces.ts), once per font and description.
// While they load the card draws a skeleton tile; a font that cannot be drawn shows a neutral "Aa" and why.
import { useEffect, useState } from 'react';
import type { SampleMissing } from '../../../shared/properties/fonts/fontChanges';
import type { FontsHost } from '../../lib/fontsHost';
import { previewFamily } from './fontFaces';

export type SampleState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly family: string; readonly weights: readonly string[] }
  | { readonly kind: 'missing'; readonly reason: SampleMissing };

const settled = new Map<string, SampleState>();
const SETTLED_MAX = 64;

export function useFontSample(host: FontsHost, font: { readonly cssVariable: string; readonly revision: string; readonly online: boolean }): SampleState {
  const { cssVariable, revision, online } = font;
  const key = `${host.project}\0${cssVariable}\0${revision}\0${String(online)}`;
  const [state, setState] = useState<SampleState>(() => settled.get(key) ?? { kind: 'loading' });
  useEffect(() => {
    const known = settled.get(key);
    if (known !== undefined) {
      setState(known);
      return;
    }
    let live = true;
    const finish = (next: SampleState): void => {
      settled.set(key, next);
      for (const oldest of settled.keys()) {
        if (settled.size <= SETTLED_MAX) {
          break;
        }
        settled.delete(oldest);
      }
      if (live) {
        setState(next);
      }
    };
    setState({ kind: 'loading' });
    host.sample({ cssVariable, online }).then(
      async (result) => {
        if (!result.ok) {
          finish({ kind: 'missing', reason: 'unreadable' });
          return;
        }
        if (result.value.kind === 'missing') {
          finish(result.value);
          return;
        }
        const faces = result.value.faces;
        // The slot is the font, not its revision: a newer read replaces the faces the older one registered.
        const family = await previewFamily(key, faces, `${host.project}\0${cssVariable}`);
        finish(family === undefined ? { kind: 'missing', reason: 'unreadable' } : { kind: 'ready', family, weights: faces.map((face) => face.weight) });
      },
      (failure: unknown) => {
        console.warn('A font sample could not be read.', failure);
        finish({ kind: 'missing', reason: 'unreadable' });
      },
    );
    return () => {
      live = false;
    };
  }, [host, key, cssVariable, online]);
  return state;
}
