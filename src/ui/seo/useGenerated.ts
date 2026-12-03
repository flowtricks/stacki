// What code makes of robots.txt or the sitemap, kept current: read when the editor opens on a file made by code,
// again when the project's files change, when the preview starts, stops or restarts, and on Refresh. The last
// reply is kept per project, so the view draws at once on a later visit and corrects itself. A failure is a
// toast once; what was shown stays. A build runs one at a time, with a toast that says so and can cancel it.
//
// A build's own result is kept after it lands: a later read (a saved file, the window coming back, Refresh) asks
// the host again, and the host knows only the preview and the output folder, so without this the list a person
// just built would vanish under them. It stays shown until something better (the preview's live answer) arrives
// or another build replaces it, stamped with when it was made, and it is out of date once the project's
// fingerprint (what the editor read: its revision and its pages) differs from the one taken when the build began.
import { useCallback, useEffect, useRef, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import type { SeoTarget } from '../../../shared/properties/seo/seoContract';
import type { GeneratedProblem, GeneratedReply, GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { dismissErrorToast, reportActionToast, reportErrorToast } from '../errorNotices';

const CACHE_MAX = 16;

/** A build's result as it landed, and the project's fingerprint when that build began. */
interface KeptBuild {
  readonly result: GeneratedResult;
  readonly fingerprint: string;
}

interface Remembered {
  readonly reply: GeneratedReply;
  readonly built: KeptBuild | undefined;
}

const remembered = new Map<string, Remembered>();

function remember(key: string, entry: Remembered): void {
  remembered.delete(key);
  remembered.set(key, entry);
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

/** Whether the build shown is still what the project would build. */
export type BuildFreshness = 'current' | 'stale';

export interface GeneratedView {
  readonly load: GeneratedLoad;
  /** A read or a build is on its way: the view keeps what it shows and marks it busy. */
  readonly refreshing: boolean;
  readonly building: boolean;
  /** A build made here is kept and shown; undefined until one lands. */
  readonly built: BuildFreshness | undefined;
  readonly refresh: () => void;
  /** Undefined where the host cannot build. */
  readonly build: (() => void) | undefined;
  /** What the last build said when it failed, for a tip beside the build button; undefined after one that worked. */
  readonly failure: string | undefined;
}

/**
 * A read's reply with a kept build in place of anything short of the live answer: a build is the real file, the
 * preview's worked-out version and an empty result are not. Pure, for its test.
 */
export function withKeptBuild(reply: GeneratedReply, built: GeneratedResult | undefined): GeneratedReply {
  if (built === undefined) {
    return reply;
  }
  assert(built.origin === 'built', 'Only a build made here is kept');
  if (reply.result?.origin === 'served') {
    return reply;
  }
  return { ...reply, result: built };
}

/** A build stamped with when it landed, when the host did not say. */
export function stampedBuild(result: GeneratedResult, nowMs: number): GeneratedResult {
  assert(result.origin === 'built', 'Only a build is stamped');
  assert(Number.isFinite(nowMs), 'A stamp is a time');
  return result.madeAtMs === undefined ? { ...result, madeAtMs: nowMs } : result;
}

export function useGenerated(host: SeoHost, target: SeoTarget, options: { readonly madeByCode: boolean; readonly fingerprint: string }): GeneratedView {
  const enabled = options.madeByCode;
  const translate = useTranslate();
  const key = `${host.project}\0${target}`;
  const [load, setLoad] = useState<GeneratedLoad>(() => {
    const cached = remembered.get(key);
    return cached === undefined ? { kind: 'loading' } : { kind: 'ready', reply: cached.reply };
  });
  const [kept, setKept] = useState<KeptBuild | undefined>(() => remembered.get(key)?.built);
  const keptRef = useRef(kept);
  keptRef.current = kept;
  const fingerprintRef = useRef(options.fingerprint);
  fingerprintRef.current = options.fingerprint;
  const [refreshing, setRefreshing] = useState(false);
  const [building, setBuilding] = useState(false);
  const [buildFailure, setFailure] = useState<string | undefined>(undefined);
  const ticket = useRef(0);
  const hostRef = useRef(host);
  hostRef.current = host;
  const translateRef = useRef(translate);
  translateRef.current = translate;

  // The problem last said, so a read after every save does not repeat the same toast.
  const said = useRef<GeneratedProblem | undefined>(undefined);
  const settle = useCallback(
    (answer: GeneratedReply, asked: 'read' | 'build', builtFrom: string | undefined): void => {
      // A build that made the file replaces the kept one; a read or a failed build keeps it.
      const landed = asked === 'build' && answer.result?.origin === 'built' && builtFrom !== undefined;
      const built = landed ? { result: stampedBuild(answer.result, Date.now()), fingerprint: builtFrom } : keptRef.current;
      const reply = withKeptBuild(answer, built?.result);
      remember(key, { reply, built });
      keptRef.current = built;
      setKept(built);
      setLoad({ kind: 'ready', reply });
      const problem = answer.problem;
      const words = problem === undefined ? undefined : GENERATED_PROBLEM_KEYS[problem];
      const fresh = asked === 'build' || problem !== said.current;
      said.current = problem;
      if (asked === 'build') {
        setFailure(words === undefined || landed ? undefined : translateRef.current(words));
      }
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
          settle(reply, 'read', undefined);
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
    const builtFrom = fingerprintRef.current;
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
            settle(reply, 'build', builtFrom);
          }
        },
        (failure: unknown) => {
          console.warn('The build could not run.', failure);
          const words = translateRef.current('seo.generated.problem.buildFailed');
          setFailure(failure instanceof Error && failure.message !== '' ? `${words} ${failure.message}` : words);
          reportErrorToast(words);
        },
      )
      .finally(() => {
        setBuilding(false);
        if (toast !== undefined) {
          dismissErrorToast(toast);
        }
      });
  }, [building, settle, target]);

  const built: BuildFreshness | undefined = kept === undefined ? undefined : kept.fingerprint === options.fingerprint ? 'current' : 'stale';
  return { load, refreshing, building, built, refresh, build: host.build === undefined ? undefined : runBuild, failure: buildFailure };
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
