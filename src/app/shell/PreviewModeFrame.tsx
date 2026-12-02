// Preview mode's frame (AppShell PreviewModeView). A supervised reload (previewSupervisor.ts) needs a new document, but
// the page last drawn stays on show until that document has loaded and then swaps out at once: the frame is never
// blank, and never covered by a placeholder, between the two (docs/ui-loading.md). The canvas's own frames do the same
// in PreviewFrame.tsx; this one has no design preload to say it is ready, so its load event says so.
import { useState, type Ref } from 'react';
import { assert } from '../../../shared/core/assert';

/** At most two documents at once: the one on show and its replacement. */
const PREVIEW_MODE_FRAMES_MAX = 2;

interface FrameDocument {
  /** The supervisor's reload count the document was loaded for (previewSupervisorBus.ts `reloads`). */
  readonly reloads: number;
  readonly source: string;
}

export function PreviewModeFrame({
  reloads,
  source,
  title,
  frameRef,
}: {
  readonly reloads: number;
  readonly source: string;
  readonly title: string;
  readonly frameRef: Ref<HTMLIFrameElement>;
}) {
  assert(Number.isSafeInteger(reloads), 'The reload count is a whole number');
  assert(reloads >= 0, 'The reload count never goes below zero');
  const [shown, setShown] = useState<FrameDocument>({ reloads, source });
  // Only a reload is a new document; a new address for the same one navigates it in place, as before.
  const retained = shown.reloads === reloads ? undefined : shown;
  const documents: readonly FrameDocument[] = retained === undefined ? [{ reloads, source }] : [retained, { reloads, source }];
  assert(documents.length <= PREVIEW_MODE_FRAMES_MAX, 'Preview mode holds the page on show and its replacement only');
  return (
    <>
      {documents.map((document) => {
        const current = document.reloads === reloads;
        return (
          <iframe
            key={document.reloads}
            ref={current ? frameRef : undefined}
            src={document.source}
            title={title}
            aria-hidden={current ? undefined : true}
            tabIndex={current ? undefined : -1}
            data-preview-mode-frame={current ? 'current' : 'previous'}
            style={{ visibility: current && retained !== undefined ? 'hidden' : 'visible', pointerEvents: current ? undefined : 'none' }}
            onLoad={() => {
              if (current) {
                setShown({ reloads: document.reloads, source: document.source });
              }
            }}
          />
        );
      })}
    </>
  );
}
