import TipAnchor from '../../ui/TipAnchor';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { assert } from '../../../shared/core/assert';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import { fitSnapshot } from '../../../shared/properties/previewSnapshot';
import { tileView, type TileUnavailable } from '../../../shared/properties/previewTile';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../ui/errorNotices';
import type { Translator } from '../../lib/i18n/localeContext';
import { ORIGIN_TOKEN, type PreviewSnapshotStore } from './previewSnapshotStore';
import { hasLiveFrame, setLiveSlot, tileId, useTileState } from './previewTiles';
import { parseComponentPreviewGesture, type ComponentPreviewGesture } from './paletteModel';
import type { HeldSnapshot } from './snapshotPersistence';
import { STILL_PAGE_FRAME } from '../../../shared/properties/canvasScrollbar';

// The picture of a component in the insert grid: the component itself, live, in a frame of the project's dev server
// (the preview route), so a hover style, a script that shapes it and its pictures and fonts work as on the page. A
// card loads its frame when it is on screen, a few at a time, once per opening of the palette; the frame then stays
// for as long as the palette is open, so scrolling away and back reloads nothing. What the frame last showed is kept
// as a still snapshot (previewSnapshotStore.ts), shown while the live frame loads, so a card reopens on its picture.
// A card with nothing yet shows a skeleton of its final size; one known to have nothing says why and offers to try
// again with sample data.

export interface InsertPreviewSource {
  /** Undefined when the component has no file the preview route can address. */
  readonly component: ScanComponent | undefined;
  /** Undefined while the project's dev server is not running. */
  readonly devURL: string | undefined;
  readonly store: PreviewSnapshotStore | undefined;
  /** The project the store belongs to; the card's live frame is registered under it. */
  readonly projectKey: string | undefined;
}

/** The tiles whose picture has been shown once this session: they appear without the fade a first picture gets. */
const shownTiles = new Set<string>();

export function InsertPreviewSurface({
  source,
  icon,
  onGesture,
}: {
  readonly source: InsertPreviewSource;
  readonly icon: ReactNode;
  /** The pointer came into the live component, or clicked it: the card's own hover and insert. */
  readonly onGesture?: ((gesture: ComponentPreviewGesture) => void) | undefined;
}) {
  const { component, store, devURL, projectKey } = source;
  const id = component === undefined ? undefined : tileId(component);
  const state = useTileState(store, id);
  if (component === undefined) {
    return (
      <div className="insert-surface insert-surface-card">
        <PreviewNote icon={icon} reason={{ kind: 'no-file' }} onRetry={undefined} />
      </div>
    );
  }
  assert(id !== undefined, 'A tile with a component has an id');
  const held = store?.snapshot(id);
  if (devURL === undefined && held === undefined) {
    return (
      <div className="insert-surface insert-surface-card">
        <PreviewNote icon={icon} reason={{ kind: 'no-server' }} onRetry={undefined} />
      </div>
    );
  }
  const note =
    state.kind === 'unavailable' ? (
      <PreviewNote icon={icon} reason={state.reason} onRetry={store === undefined ? undefined : () => store.retry(id)} />
    ) : undefined;
  return (
    <div className="insert-surface insert-surface-card">
      <TileStage
        id={id}
        held={held}
        devURL={devURL}
        name={component.name}
        projectKey={projectKey}
        ready={tileView(state) === 'picture'}
        onGesture={onGesture}
      />
      {note}
    </div>
  );
}

/** The empty tile: a shimmer the size of the tile it will become, so nothing moves when the picture arrives. */
function PreviewSkeleton() {
  const translate = useTranslate();
  return <div className="insert-skeleton" role="status" aria-label={translate('palette.preview.loading')} />;
}

/**
 * The card's stage: the slot the live frame is put in (always there while the card is, so the frame survives every
 * render), the still picture under it until the live frame answers, and a skeleton while there is neither. Both are
 * cut to the component's box and fitted into the tile the same way (previewSnapshot.ts fitSnapshot).
 */
function TileStage({
  id,
  held,
  devURL,
  name,
  projectKey,
  ready,
  onGesture,
}: {
  readonly id: string;
  readonly held: HeldSnapshot | undefined;
  readonly devURL: string | undefined;
  readonly name: string;
  readonly projectKey: string | undefined;
  readonly ready: boolean;
  readonly onGesture: ((gesture: ComponentPreviewGesture) => void) | undefined;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  const [loaded, setLoaded] = useState(shownTiles.has(id));
  useLayoutEffect(() => {
    const element = slot.current;
    if (projectKey === undefined || element === null) {
      return;
    }
    setLiveSlot(projectKey, id, element);
    return () => setLiveSlot(projectKey, id, undefined);
  }, [projectKey, id]);
  useLiveGestures(slot, onGesture);
  // Live once the store has its answer and the frame is still in the slot (an empty answer removes it).
  const live = ready && projectKey !== undefined && hasLiveFrame(projectKey, id);
  const box = held?.box;
  const fit = size === undefined || box === undefined ? undefined : fitSnapshot(box, size);
  const origin = devURL === undefined ? '' : new URL(devURL).origin;
  const scheme = held?.paint.scheme ?? 'normal';
  const placed =
    fit === undefined || box === undefined
      ? { width: 1200, height: 800, transform: 'none', colorScheme: scheme }
      : {
          width: 1200,
          height: box.top + box.height,
          transform: `translate(${-box.left * fit.scale}px, ${-box.top * fit.scale}px) scale(${fit.scale})`,
          // A frame whose document says another color-scheme than the frame element is painted opaque by the
          // browser: a dark site's button drew over a black box. The frame takes the page's scheme.
          colorScheme: scheme,
        };
  const clip =
    fit === undefined || box === undefined
      ? { left: 0, top: 0, width: '100%', height: '100%' }
      : { left: fit.x, top: fit.y, width: box.width * fit.scale, height: box.height * fit.scale };
  return (
    <div
      ref={ref}
      className="insert-snapshot"
      data-loaded={loaded || live}
      data-live={live}
      // The component's own band colour, else its page's, fills the whole card; an unpainted card keeps the stage grey.
      style={held === undefined || held.paint.fill === 'transparent' ? undefined : { background: held.paint.fill }}
    >
      <div className="insert-snapshot-clip" style={clip}>
        {held !== undefined && !live && fit !== undefined && (
          <iframe
            className="insert-snapshot-frame"
            title={`${name} preview`}
            tabIndex={-1}
            aria-hidden
            // No scripts: a snapshot is a picture. Its pictures and fonts are carried in it as data.
            sandbox="allow-same-origin"
            {...STILL_PAGE_FRAME}
            srcDoc={held.html.split(ORIGIN_TOKEN).join(origin)}
            style={placed}
            onLoad={() => {
              shownTiles.add(id);
              setLoaded(true);
            }}
          />
        )}
        <div ref={slot} className="insert-live" style={placed} />
      </div>
      {!loaded && !live && <PreviewSkeleton />}
    </div>
  );
}

/** Delivers the pointer gestures of the live frame in `slot` (none without `onGesture`), and ignores every other window. */
function useLiveGestures(slot: RefObject<HTMLElement>, onGesture: ((gesture: ComponentPreviewGesture) => void) | undefined): void {
  useEffect(() => {
    if (onGesture === undefined) {
      return;
    }
    const receive = (event: MessageEvent<unknown>): void => {
      const frame = slot.current?.querySelector('iframe');
      if (frame === undefined || frame === null || event.source !== frame.contentWindow) {
        return;
      }
      const gesture = parseComponentPreviewGesture(event.data);
      if (gesture !== undefined) {
        onGesture(gesture);
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [slot, onGesture]);
}

function useElementSize(ref: RefObject<HTMLElement>): { readonly width: number; readonly height: number } | undefined {
  const [size, setSize] = useState<{ readonly width: number; readonly height: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const measure = (width: number, height: number): void => {
      if (width > 0 && height > 0) {
        setSize((current) => (current !== undefined && current.width === width && current.height === height ? current : { width, height }));
      }
    };
    measure(element.clientWidth, element.clientHeight);
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries.at(-1)?.contentRect;
      // A tile is 16:10 whatever its width, so the width alone is enough to know its height.
      measure(rect?.width ?? element.clientWidth, rect?.height || (rect === undefined ? element.clientHeight : Math.round(rect.width * 0.625)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** The sentence a tile's tooltip gives for why it has no picture. */
export function unavailableText(reason: TileUnavailable, translate: Translator): string {
  switch (reason.kind) {
    case 'no-server':
      return translate('palette.preview.noServer');
    case 'no-file':
      return translate('palette.preview.noFile');
    case 'needs-props':
      return translate('palette.preview.needsProps', { names: reason.names.join(', ') });
    case 'threw':
      return translate('palette.preview.threw', { message: reason.message });
    case 'client-only':
      return translate('palette.preview.clientOnly');
    case 'rendered-nothing':
      return translate('palette.preview.rendered');
    case 'timeout':
      return translate('palette.preview.timeout');
    case 'too-large':
      return translate('palette.preview.tooLarge');
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

/**
 * The words on a tile with no picture. A component that was tried and failed says so with its reason ("Couldn't
 * render: …"), clamped to the tile and whole in the tooltip; with no server or no file nothing was tried.
 */
export function noteText(reason: TileUnavailable, explained: string, translate: Translator): string {
  switch (reason.kind) {
    case 'no-server':
    case 'no-file':
      return translate('palette.preview.unavailable');
    case 'threw':
      return translate('palette.preview.couldNotRender', { reason: reason.message });
    case 'needs-props':
    case 'client-only':
    case 'rendered-nothing':
    case 'timeout':
    case 'too-large':
      return translate('palette.preview.couldNotRender', { reason: explained });
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

function PreviewNote({
  icon,
  reason,
  onRetry,
}: {
  readonly icon: ReactNode;
  readonly reason: TileUnavailable;
  readonly onRetry: (() => Promise<TileUnavailable | undefined>) | undefined;
}) {
  const translate = useTranslate();
  const text = unavailableText(reason, translate);
  assert(text.length > 0, 'An empty preview says why');
  // The reason is the tile's tooltip (hover and focus): the tile stays one short line, and the cause is a pointer away.
  return (
    <TipAnchor text={text}>
      <div className="insert-surface-note">
        <span className="insert-surface-note-icon">{icon}</span>
        <span className="insert-surface-note-text">{noteText(reason, text, translate)}</span>
        {onRetry !== undefined && (
          <button
            type="button"
            className="insert-surface-retry"
            // A click on the retry is not a click on the card: it must not insert the component.
            onClick={(event) => {
              event.stopPropagation();
              // A retry that fails again says why in a toast: the button never seems to do nothing.
              void onRetry().then((failed) => {
                if (failed !== undefined) {
                  reportErrorToast(unavailableText(failed, translate));
                }
              });
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            {translate('palette.preview.retry')}
          </button>
        )}
      </div>
    </TipAnchor>
  );
}

/**
 * Tells `report` whether the element at `ref` is inside `root`'s scrollport, with a screen of margin either
 * side so a tile just below the fold counts as visible and is rendered first. Where there is no
 * IntersectionObserver nothing is reported visible; the tiles then render in grid order.
 */
export function useReportVisibility(
  ref: RefObject<HTMLElement>,
  root: RefObject<HTMLElement>,
  key: string,
  report: (key: string, visible: boolean) => void,
): void {
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries.at(-1);
        if (latest !== undefined) {
          report(key, latest.isIntersecting);
        }
      },
      { root: root.current, rootMargin: '200px 0px', threshold: 0 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      report(key, false);
    };
  }, [ref, root, key, report]);
}
