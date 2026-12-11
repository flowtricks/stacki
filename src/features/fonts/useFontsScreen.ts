// The Fonts screen's life: the project's description, read at once and again when files may have changed, and
// the setups made from it. What was last read is kept, so the screen draws instantly on the next visit and
// corrects itself. Each written setup hands the app one undo step. Failures are toasts.
import type { GrowingSlice } from '../../ui/growingSlice';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FontsChanged, FontsResult, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { reportErrorToast } from '../../ui/errorNotices';
import { FONT_ERROR_KEYS } from './fontsText';

const CACHE_MAX = 16;
const remembered = new Map<string, FontsState>();

function remember(key: string, state: FontsState): void {
  remembered.delete(key);
  remembered.set(key, state);
  for (const oldest of remembered.keys()) {
    if (remembered.size <= CACHE_MAX) {
      break;
    }
    remembered.delete(oldest);
  }
}

/** The element that scrolls around `element`, else the page's own root. */
function scrollBoxOf(element: HTMLElement): HTMLElement {
  let current = element;
  while (current.parentElement !== null) {
    const overflow = getComputedStyle(current).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') {
      return current;
    }
    current = current.parentElement;
  }
  return current;
}

/**
 * A growing slice's `rootRef` for a list that does not scroll by itself (the screen and the dialogs scroll
 * around it): put it on the list, and the element that scrolls it is the one watched.
 */
export function useScrollBoxRef(rootRef: GrowingSlice['rootRef']): GrowingSlice['rootRef'] {
  return useCallback<GrowingSlice['rootRef']>((element) => rootRef(element === null ? element : scrollBoxOf(element)), [rootRef]);
}

export type FontsLoad = { readonly kind: 'loading' } | { readonly kind: 'failed' } | { readonly kind: 'ready'; readonly state: FontsState };

export interface FontsScreen {
  readonly load: FontsLoad;
  readonly reload: () => void;
  /** Sends a change; true when something was written and joined the app's undo. */
  readonly run: (send: (state: FontsState) => Promise<FontsResult<FontsChanged>>) => Promise<boolean>;
}

export function useFontsScreen(host: FontsHost): FontsScreen {
  const translate = useTranslate();
  const [load, setLoad] = useState<FontsLoad>(() => {
    const cached = remembered.get(host.project);
    return cached === undefined ? { kind: 'loading' } : { kind: 'ready', state: cached };
  });
  const latest = useRef<FontsState | undefined>(load.kind === 'ready' ? load.state : undefined);
  const ticket = useRef(0);
  const hostRef = useRef(host);
  hostRef.current = host;

  const settle = useCallback((state: FontsState): void => {
    latest.current = state;
    remember(hostRef.current.project, state);
    setLoad({ kind: 'ready', state });
  }, []);

  const reload = useCallback((): void => {
    ticket.current += 1;
    const mine = ticket.current;
    hostRef.current.read().then(
      (result) => {
        if (mine !== ticket.current) {
          return;
        }
        if (result.ok) {
          settle(result.value);
        } else if (latest.current === undefined) {
          reportErrorToast(translate(FONT_ERROR_KEYS[result.error.code]));
          setLoad({ kind: 'failed' });
        }
      },
      (failure: unknown) => {
        console.warn('Reading the project fonts failed.', failure);
        if (mine === ticket.current && latest.current === undefined) {
          setLoad({ kind: 'failed' });
        }
      },
    );
  }, [settle, translate]);

  useEffect(() => {
    reload();
    const stop = hostRef.current.watch(reload);
    return () => {
      ticket.current += 1;
      stop();
    };
  }, [reload]);

  const accept = useCallback(
    (result: FontsResult<FontsChanged>): FontsChanged | undefined => {
      ticket.current += 1;
      if (!result.ok) {
        reportErrorToast(translate(FONT_ERROR_KEYS[result.error.code]));
        reload();
        return undefined;
      }
      settle(result.value.state);
      return result.value;
    },
    [reload, settle, translate],
  );

  const run = useCallback(
    async (send: (state: FontsState) => Promise<FontsResult<FontsChanged>>): Promise<boolean> => {
      const state = latest.current;
      if (state === undefined) {
        return false;
      }
      try {
        const changed = accept(await send(state));
        const token = changed?.undo;
        if (token === undefined) {
          return false;
        }
        const step = async (direction: 'undo' | 'redo'): Promise<void> => {
          accept(await hostRef.current.revert({ token, direction }));
        };
        hostRef.current.record({ label: translate('fonts.undo.label'), undo: () => step('undo'), redo: () => step('redo') });
        return true;
      } catch (failure: unknown) {
        console.warn('A font change could not be sent.', failure);
        reportErrorToast(translate('fonts.error.filesystem'));
        reload();
        return false;
      }
    },
    [accept, reload, translate],
  );

  return { load, reload, run };
}
