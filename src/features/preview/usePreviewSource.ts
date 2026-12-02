import { useEffect, useRef, useState } from 'react';
import { defaultsPreviewTransition } from '../../../shared/properties/previewRoute';

// Keep the same browsing context across defaults entry/exit. Ordinary navigation
// still changes src; refresh and component scripts retain their existing behavior.
// `morphs` narrows which of those transitions are patched in place: a host passes
// its own rule when a transition is known to swap the page's scripts, which the
// patch would only answer with a reload after a wasted render (Desktop's component
// canvas, PreviewPane.tsx).
export function usePreviewSource(
  url: string | undefined,
  send: (message: unknown) => void,
  morphs: (before: string, after: string) => boolean = defaultsPreviewTransition,
) {
  const previous = useRef(url);
  // `morph` is the decision for the latest change of `url`, taken once, in render: the effect must send the patch
  // exactly when the render kept the frame's address, or the frame both navigates and patches (a host rule that reads
  // app state may answer differently a moment later).
  const [source, setSource] = useState({ requested: url, frameURL: url, morph: false });
  // Resolve native navigation before committing children, so the runtime registers
  // the replacement window rather than sending new-page queries to the old one.
  if (source.requested !== url) {
    const morph = source.requested !== undefined && url !== undefined && morphs(source.requested, url);
    setSource({ requested: url, frameURL: morph ? source.frameURL : url, morph });
  }
  useEffect(() => {
    const before = previous.current;
    previous.current = url;
    if (before === url) {
      return;
    }
    if (before && url && source.requested === url && source.morph) {
      send({ type: 'avb:preview-route', url });
    }
  }, [url, send, source]);
  return {
    url: source.frameURL,
    loaded: () => {
      if (url) {
        send({ type: 'avb:preview-route', url });
      }
    },
  };
}
