// The life of a Settings screen that describes a project through a host and changes it one step at a time (Site
// settings, Redirects): the description, read at once and again when files may have changed elsewhere, and the
// changes made from it. What was last read is kept per project, so the screen draws instantly on the next visit
// and corrects itself. Each written change hands the app one undo step. Failures are toasts.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Result } from '../../../shared/core/result';
import { reportErrorToast } from '../errorNotices';

const CACHE_MAX = 16;

export interface ScreenUndo {
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

export interface ScreenHost<S, E> {
  /** Names the project, for what is remembered between visits. */
  readonly project: string;
  readonly read: () => Promise<Result<S, E>>;
  readonly revert: (request: {
    readonly token: string;
    readonly direction: 'undo' | 'redo';
  }) => Promise<Result<{ readonly state: S; readonly undo: string | undefined }, E>>;
  readonly record: (step: ScreenUndo) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
}

export type ScreenLoad<S> = { readonly kind: 'loading' } | { readonly kind: 'failed' } | { readonly kind: 'ready'; readonly state: S };

export interface HostScreen<S, E> {
  readonly load: ScreenLoad<S>;
  readonly reload: () => void;
  /** Sends a change; true when something was written and joined the app's undo. */
  readonly run: (send: (state: S) => Promise<Result<{ readonly state: S; readonly undo: string | undefined }, E>>) => Promise<boolean>;
}

export interface HostScreenWords<S, E> {
  /** What was last read, per project: the screen's own bounded store (`screenCache`). */
  readonly cache: ScreenCache<S>;
  readonly errorText: (error: E) => string;
  readonly undoLabel: string;
  /** Said when a request could not be sent at all. */
  readonly failedText: string;
}

/** What a screen last read for each project, the oldest dropped past a bound. */
export class ScreenCache<S> {
  private readonly states = new Map<string, S>();

  get(project: string): S | undefined {
    return this.states.get(project);
  }

  set(project: string, state: S): void {
    this.states.delete(project);
    this.states.set(project, state);
    for (const oldest of this.states.keys()) {
      if (this.states.size <= CACHE_MAX) {
        break;
      }
      this.states.delete(oldest);
    }
  }
}

export function useHostScreen<S, E>(host: ScreenHost<S, E>, words: HostScreenWords<S, E>): HostScreen<S, E> {
  const [load, setLoad] = useState<ScreenLoad<S>>(() => {
    const cached = words.cache.get(host.project);
    return cached === undefined ? { kind: 'loading' } : { kind: 'ready', state: cached };
  });
  const latest = useRef<S | undefined>(load.kind === 'ready' ? load.state : undefined);
  const ticket = useRef(0);
  const hostRef = useRef(host);
  hostRef.current = host;
  const wordsRef = useRef(words);
  wordsRef.current = words;

  const settle = useCallback((state: S): void => {
    latest.current = state;
    wordsRef.current.cache.set(hostRef.current.project, state);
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
          reportErrorToast(wordsRef.current.errorText(result.error));
          setLoad({ kind: 'failed' });
        }
      },
      (failure: unknown) => {
        console.warn('Reading the project failed.', failure);
        if (mine === ticket.current && latest.current === undefined) {
          setLoad({ kind: 'failed' });
        }
      },
    );
  }, [settle]);

  useEffect(() => {
    reload();
    const stop = hostRef.current.watch(reload);
    return () => {
      ticket.current += 1;
      stop();
    };
  }, [reload]);

  const accept = useCallback(
    (result: Result<{ readonly state: S; readonly undo: string | undefined }, E>): string | undefined | false => {
      ticket.current += 1;
      if (!result.ok) {
        reportErrorToast(wordsRef.current.errorText(result.error));
        reload();
        return false;
      }
      settle(result.value.state);
      return result.value.undo;
    },
    [reload, settle],
  );

  const run = useCallback(
    async (send: (state: S) => Promise<Result<{ readonly state: S; readonly undo: string | undefined }, E>>): Promise<boolean> => {
      const state = latest.current;
      if (state === undefined) {
        return false;
      }
      try {
        const token = accept(await send(state));
        if (token === false) {
          return false;
        }
        if (token === undefined) {
          // Nothing needed writing: the change is already what the file says.
          return true;
        }
        const step = async (direction: 'undo' | 'redo'): Promise<void> => {
          accept(await hostRef.current.revert({ token, direction }));
        };
        hostRef.current.record({ label: wordsRef.current.undoLabel, undo: () => step('undo'), redo: () => step('redo') });
        return true;
      } catch (failure: unknown) {
        console.warn('A change could not be sent.', failure);
        reportErrorToast(wordsRef.current.failedText);
        reload();
        return false;
      }
    },
    [accept, reload],
  );

  return { load, reload, run };
}
