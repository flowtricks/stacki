// What code makes of robots.txt or the sitemap, kept current: read when the editor opens on a file made by code,
// again when the project's files change, when the preview starts, stops or restarts, and on Refresh. The last
// reply is kept per project, so the view draws at once on a later visit and corrects itself. A failure is a
// toast once; what was shown stays. A build runs one at a time, with a toast that says so and can cancel it.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SeoTarget } from '../../../shared/properties/seo/seoContract';
import type { GeneratedProblem, GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { dismissErrorToast, reportActionToast, reportErrorToast } from '../errorNotices';

const CACHE_MAX = 16;
const remembered = new Map<string, GeneratedReply>();

function remember(key: string, reply: GeneratedReply): void {
  remembered.delete(key);
  remembered.set(key, reply);
  for (const oldest of remembered.keys()) {
    if (remembered.size <= CACHE_MAX) {
      break;
    }
    remembered.delete(oldest);
  }
}

/** The words for each problem; `stopped` is drawn on the screen, `cancelled` needs none. */
export const GENERATED_PROBLEM_KEYS: Readonly<Record<GeneratedProblem, MessageKey | undefined>> = {
  stopped: undefined,
  cancelled: undefined,
  unreachable: 'seo.generated.problem.unreachable',
  'not-served': 'seo.generated.problem.notServed',
  'too-large': 'seo.generated.problem.tooLarge',
  slow: 'seo.generated.problem.slow',
  unreadable: 'seo.generated.problem.unreadable',
  'build-failed': 'seo.generated.problem.buildFailed',
  'build-slow': 'seo.generated.problem.buildSlow',
  'not-built': 'seo.generated.problem.notBuilt',
  busy: 'seo.error.busy',
};

export type GeneratedLoad = { readonly kind: 'loading' } | { readonly kind: 'ready'; readonly reply: GeneratedReply };

export interface GeneratedView {
  readonly load: GeneratedLoad;
  /** A read or a build is on its way: the view keeps what it shows and marks it busy. */
  readonly refreshing: boolean;
  readonly building: boolean;
  readonly refresh: () => void;
  /** Undefined where the host cannot build. */
  readonly build: (() => void) | undefined;
}

export function useGenerated(host: SeoHost, target: SeoTarget, options: { readonly madeByCode: boolean }): GeneratedView {
  const enabled = options.madeByCode;
  const translate = useTranslate();
  const key = `${host.project}\0${target}`;
  const [load, setLoad] = useState<GeneratedLoad>(() => {
    const cached = remembered.get(key);
    return cached === undefined ? { kind: 'loading' } : { kind: 'ready', reply: cached };
  });
  const [refreshing, setRefreshing] = useState(false);
  const [building, setBuilding] = useState(false);
  const ticket = useRef(0);
  const hostRef = useRef(host);
  hostRef.current = host;
  const translateRef = useRef(translate);
  translateRef.current = translate;

  // The problem last said, so a read after every save does not repeat the same toast.
  const said = useRef<GeneratedProblem | undefined>(undefined);
  const settle = useCallback(
    (reply: GeneratedReply, asked: 'read' | 'build'): void => {
      remember(key, reply);
      setLoad({ kind: 'ready', reply });
      const words = reply.problem === undefined ? undefined : GENERATED_PROBLEM_KEYS[reply.problem];
      const fresh = asked === 'build' || reply.problem !== said.current;
      said.current = reply.problem;
      if (words !== undefined && fresh) {
        reportErrorToast(translateRef.current(words));
      }
    },
    [key],
  );

  const refresh = useCallback((): void => {
    ticket.current += 1;
    const mine = ticket.current;
    setRefreshing(true);
    hostRef.current.generated({ target }).then(
      (reply) => {
        if (mine === ticket.current) {
          setRefreshing(false);
          settle(reply, 'read');
        }
      },
      (failure: unknown) => {
        console.warn('Reading what code makes failed.', failure);
        if (mine === ticket.current) {
          setRefreshing(false);
          reportErrorToast(translateRef.current('seo.generated.problem.unreachable'));
          setLoad((current) => (current.kind === 'loading' ? { kind: 'ready', reply: { ...EMPTY_REPLY } } : current));
        }
      },
    );
  }, [target, settle]);

  const previewKey = host.preview?.key;
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    refresh();
    const stop = hostRef.current.watch(refresh);
    return () => {
      ticket.current += 1;
      stop();
    };
  }, [enabled, refresh, previewKey]);

  const runBuild = useCallback((): void => {
    const start = hostRef.current.build;
    if (start === undefined || building) {
      return;
    }
    ticket.current += 1;
    const mine = ticket.current;
    setBuilding(true);
    const cancel = hostRef.current.cancelBuild;
    const toast = reportActionToast(
      translateRef.current('seo.generated.building'),
      'info',
      cancel === undefined ? [] : [{ label: translateRef.current('seo.cancel'), run: () => void cancel() }],
    );
    start({ target })
      .then(
        (reply) => {
          if (mine === ticket.current) {
            settle(reply, 'build');
          }
        },
        (failure: unknown) => {
          console.warn('The build could not run.', failure);
          reportErrorToast(translateRef.current('seo.generated.problem.buildFailed'));
        },
      )
      .finally(() => {
        setBuilding(false);
        if (toast !== undefined) {
          dismissErrorToast(toast);
        }
      });
  }, [building, settle, target]);

  return { load, refreshing, building, refresh, build: host.build === undefined ? undefined : runBuild };
}

const EMPTY_REPLY: GeneratedReply = {
  result: undefined,
  problem: undefined,
  lastBuild: undefined,
  served: false,
  running: false,
  buildable: false,
  routes: [],
  noindex: [],
};
