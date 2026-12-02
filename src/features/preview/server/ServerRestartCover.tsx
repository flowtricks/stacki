// Placeholder shapes over the canvas while a restart the app asked for runs, and until the page is back (the same
// skeleton the preview cover draws while the supervisor restarts a server, PreviewCover.tsx). Never a spinner or a
// line of text: the shapes stand where the page will be. It goes when a canvas frame loads after the restart, or after
// `returnMsMax` in any case, so it can never sit over a preview that is there.
import { useEffect, useRef } from 'react';
import { Skeleton, SkeletonRows } from '../../../ui/Skeleton';
import { serverCoverReturned, useServerControl } from './serverControlBus';

export const SERVER_COVER_LIMITS = {
  /** The longest the cover waits for the page to come back once the server answers. */
  returnMsMax: 10_000,
} as const satisfies Record<string, number>;

export function ServerRestartCover() {
  const { cover } = useServerControl();
  const element = useRef<HTMLDivElement>(null);
  const kind = cover.kind;
  useEffect(() => {
    if (kind !== 'returning') {
      return undefined;
    }
    const holder = element.current?.parentElement;
    const loaded = (event: Event): void => {
      if (event.target instanceof HTMLIFrameElement) {
        serverCoverReturned();
      }
    };
    holder?.addEventListener('load', loaded, true);
    const timer = setTimeout(serverCoverReturned, SERVER_COVER_LIMITS.returnMsMax);
    return () => {
      holder?.removeEventListener('load', loaded, true);
      clearTimeout(timer);
    };
  }, [kind]);
  if (kind === 'none') {
    return undefined;
  }
  return (
    <div ref={element} className="preview-cover" data-preview-cover="server-restart" aria-busy="true">
      <div className="preview-cover-skeleton">
        <Skeleton height="40%" radius="10px" />
        <SkeletonRows count={5} />
      </div>
    </div>
  );
}
