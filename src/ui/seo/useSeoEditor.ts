// One editor's life: the project's description, read at once and again when the files may have changed, and
// the changes made to it. What was last read is kept, so the editor draws instantly on the next visit and
// corrects itself. Changes are sent one at a time, each against the revision the one before left, and each
// written change hands the app an undo step. Failures are toasts.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SeoChanged, SeoResult, SeoState, SeoTarget } from '../../../shared/properties/seo/seoContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SeoRefusal, type SeoHost } from '../../lib/seoHost';
import { reportErrorToast } from '../errorNotices';
import { SEO_ERROR_KEYS } from './seoText';

const CACHE_MAX = 16;
const remembered = new Map<string, SeoState>();

function remember(key: string, state: SeoState): void {
  remembered.delete(key);
  remembered.set(key, state);
  for (const oldest of remembered.keys()) {
    if (remembered.size <= CACHE_MAX) {
      break;
    }
    remembered.delete(oldest);
  }
}

export type SeoLoad<State> =
  { readonly kind: 'loading' } | { readonly kind: 'failed'; readonly reason: string | undefined } | { readonly kind: 'ready'; readonly state: State };

export interface SeoEditor<State extends SeoState> {
  readonly load: SeoLoad<State>;
  /** A change is being written; controls that cannot queue wait for it. */
  readonly busy: boolean;
  /** Which of several static sitemaps is shown. */
  readonly file: string | undefined;
  readonly choose: (file: string | undefined) => void;
  readonly reload: () => void;
  /**
   * Sends one change, made from the newest state. `shown` draws its result at once, before the host answers.
   * False when there was nothing to write or it was refused (a toast says why).
   */
  readonly run: (send: (state: State) => Promise<SeoResult<SeoChanged>>, shown?: (state: State) => State) => Promise<boolean>;
}

export function useSeoEditor<T extends SeoTarget>(host: SeoHost, target: T): SeoEditor<Extract<SeoState, { target: T }>> {
  type State = Extract<SeoState, { target: T }>;
  const translate = useTranslate();
  const key = `${host.project}\0${target}`;
  const matches = useCallback((state: SeoState): state is State => state.target === target, [target]);
  const [load, setLoad] = useState<SeoLoad<State>>(() => {
    const cached = remembered.get(key);
    return cached !== undefined && matches(cached) ? { kind: 'ready', state: cached } : { kind: 'loading' };
  });
  const [file, setFile] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState(0);
  const latest = useRef<State | undefined>(load.kind === 'ready' ? load.state : undefined);
  const ticket = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const hostRef = useRef(host);
  hostRef.current = host;
  const fileRef = useRef(file);
  fileRef.current = file;

  const settle = useCallback(
    (state: State): void => {
      latest.current = state;
      remember(key, state);
      setLoad({ kind: 'ready', state });
    },
    [key],
  );
  const reload = useCallback((): void => {
    ticket.current += 1;
    const mine = ticket.current;
    hostRef.current.read({ target, file: fileRef.current }).then(
      (state) => {
        if (mine === ticket.current && matches(state)) {
          settle(state);
        }
      },
      (failure: unknown) => {
        console.warn('Reading the project failed.', failure);
        if (mine === ticket.current && latest.current === undefined) {
          setLoad({ kind: 'failed', reason: failure instanceof SeoRefusal ? failure.message : undefined });
        }
      },
    );
  }, [target, matches, settle]);
  useEffect(() => {
    reload();
    const stop = hostRef.current.watch(reload);
    return () => {
      ticket.current += 1;
      stop();
    };
  }, [reload, file]);

  // A reply to a change or an undo replaces what is shown, and outdates any read still on its way.
  const accept = useCallback(
    (result: SeoResult<SeoChanged>): SeoChanged | undefined => {
      ticket.current += 1;
      if (!result.ok) {
        reportErrorToast(translate(SEO_ERROR_KEYS[result.error.code]));
        reload();
        return undefined;
      }
      if (matches(result.value.state)) {
        settle(result.value.state);
      }
      return result.value;
    },
    [translate, reload, matches, settle],
  );

  const record = useCallback(
    (token: string): void => {
      const step = async (direction: 'undo' | 'redo'): Promise<void> => {
        accept(await hostRef.current.revert({ token, direction }));
        // Undo may have been asked for from elsewhere in the app, with another file showing.
        reload();
      };
      hostRef.current.record({
        label: translate(target === 'robots' ? 'seo.undo.robots' : 'seo.undo.sitemap'),
        undo: () => step('undo'),
        redo: () => step('redo'),
      });
    },
    [accept, reload, target, translate],
  );

  const run = useCallback(
    (send: (state: State) => Promise<SeoResult<SeoChanged>>, shown?: (state: State) => State): Promise<boolean> => {
      const before = latest.current;
      if (before === undefined) {
        return Promise.resolve(false);
      }
      if (shown !== undefined) {
        setLoad({ kind: 'ready', state: shown(before) });
      }
      setPending((value) => value + 1);
      const work = async (): Promise<boolean> => {
        try {
          const state = latest.current ?? before;
          const changed = accept(await send(state));
          if (changed?.undo === undefined) {
            return false;
          }
          record(changed.undo);
          return true;
        } catch (failure: unknown) {
          console.warn('A change could not be sent.', failure);
          reportErrorToast(translate('seo.error.filesystem'));
          reload();
          return false;
        } finally {
          setPending((value) => value - 1);
        }
      };
      const next = queue.current.then(work, work);
      queue.current = next;
      return next;
    },
    [accept, record, reload, translate],
  );

  const choose = useCallback((next: string | undefined) => setFile(next), []);
  return { load, busy: pending > 0, file, choose, reload, run };
}
