// The Packages screen's life: the description (drawn at once from what was last read for this project, then
// corrected), the online check the person allowed, and the one background run at a time — followed by asking the
// host for its status on a bounded schedule, with a status toast that can cancel it and say how it ended. A kept
// change joins the app's undo; undo and redo are runs of their own. Failures are toasts.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { JobOutcome, JobStatus, OnlineCheck, PackageJob, PackagesStartRequest, PackagesState } from '../../../shared/properties/packages/packagesContract';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import { dismissErrorToast, reportActionToast, reportErrorToast } from '../../ui/errorNotices';
import { ScreenCache, type ScreenLoad } from '../../ui/settingsSource/useHostScreen';
import { FAILURE_KEYS, JOB_KEYS, PACKAGES_ERROR_KEYS } from './packagesText';

const CACHE = new ScreenCache<PackagesState>();
/** How often a run's status is asked for while it is out, and for how long at most: a run's own bounds (install,
 * test build, putting back, the second build) add up to under 45 minutes, so following stops well after any run. */
const FOLLOW_LIMITS = {
  pollMs: 700,
  pollDepthMax: Math.ceil((50 * 60_000) / 700),
} as const satisfies Record<string, number>;
/** Runs whose end was already announced, so a screen opened again does not announce it twice. */
const ANNOUNCED = new Set<string>();
const ANNOUNCED_MAX = 64;
/** Projects whose run is being followed: one follower each, which outlives the screen so the run's end is said. */
const FOLLOWING = new Set<string>();

export interface PackagesScreen {
  readonly load: ScreenLoad<PackagesState>;
  readonly reload: () => void;
  readonly job: JobStatus | undefined;
  /** An online check is out. */
  readonly checking: boolean;
  readonly setConsent: (check: OnlineCheck, allow: boolean) => Promise<PackagesState | undefined>;
  readonly checkOnline: () => Promise<void>;
  /** Starts a run; true when it started. */
  readonly start: (request: PackagesStartRequest) => Promise<boolean>;
  readonly cancel: () => void;
  readonly outputOpen: boolean;
  readonly setOutputOpen: (open: boolean) => void;
}

function announce(translate: Translator, job: Extract<PackageJob, { readonly state: 'finished' }>, outcome: JobOutcome): void {
  const subject = translate(JOB_KEYS[job.kind], { name: job.name, count: job.count });
  switch (outcome.kind) {
    case 'kept':
      reportActionToast(translate('packages.done.kept', { subject }), 'success', []);
      return;
    case 'reverted':
      reportActionToast(translate('packages.done.reverted', { subject }), 'success', []);
      return;
    case 'restored': {
      const reason = translate(FAILURE_KEYS[outcome.reason]);
      const before = outcome.buildBefore === 'failed' ? ` ${translate('packages.done.brokenBefore')}` : '';
      reportErrorToast(translate('packages.done.restored', { subject, reason }) + before);
      return;
    }
    case 'recovery':
      reportErrorToast(translate('packages.done.recovery', { subject, files: outcome.files.join(', ') }));
      return;
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

export function usePackages(host: PackagesHost): PackagesScreen {
  const translate = useTranslate();
  const [load, setLoad] = useState<ScreenLoad<PackagesState>>(() => {
    const cached = CACHE.get(host.project);
    return cached === undefined ? { kind: 'loading' } : { kind: 'ready', state: cached };
  });
  const [job, setJob] = useState<JobStatus | undefined>(undefined);
  const [checking, setChecking] = useState(false);
  const [outputOpen, setOutputOpen] = useState(false);
  const hostRef = useRef(host);
  hostRef.current = host;
  const ticket = useRef(0);
  const toast = useRef<string | undefined>(undefined);
  const hasState = useRef(load.kind === 'ready');
  const mounted = useRef(true);

  const settle = useCallback((state: PackagesState): void => {
    CACHE.set(hostRef.current.project, state);
    hasState.current = true;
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
        } else if (!hasState.current) {
          reportErrorToast(translate(PACKAGES_ERROR_KEYS[result.error.code]));
          setLoad({ kind: 'failed' });
        }
      },
      (failure: unknown) => {
        console.warn('Reading the packages failed.', failure);
        if (mine === ticket.current && !hasState.current) {
          setLoad({ kind: 'failed' });
        }
      },
    );
  }, [settle, translate]);

  const cancel = useCallback((): void => {
    void hostRef.current.cancel();
  }, []);

  // Follows the run: asks for its status while it is out, and once it ends says how, refreshes the list and hands
  // the app an undo step for a kept change.
  const follow = useCallback((): void => {
    const project = hostRef.current.project;
    if (FOLLOWING.has(project)) {
      return;
    }
    FOLLOWING.add(project);
    const step = async (pollDepth: number): Promise<void> => {
      if (pollDepth > FOLLOW_LIMITS.pollDepthMax) {
        FOLLOWING.delete(project);
        return;
      }
      const status = await hostRef.current.job();
      if (!status.ok) {
        FOLLOWING.delete(project);
        return;
      }
      if (mounted.current) {
        setJob(status.value);
      }
      const current = status.value.job;
      if (current === undefined) {
        FOLLOWING.delete(project);
        return;
      }
      if (current.state === 'running') {
        if (toast.current === undefined) {
          toast.current = reportActionToast(
            translate('packages.running', { subject: translate(JOB_KEYS[current.kind], { name: current.name, count: current.count }) }),
            'info',
            [
              { label: translate('packages.cancel'), run: () => hostRef.current.cancel().then(() => undefined) },
              { label: translate('packages.output.show'), run: () => setOutputOpen(true) },
            ],
          );
        }
        setTimeout(() => void step(pollDepth + 1), FOLLOW_LIMITS.pollMs);
        return;
      }
      FOLLOWING.delete(project);
      if (toast.current !== undefined) {
        dismissErrorToast(toast.current);
        toast.current = undefined;
      }
      if (!ANNOUNCED.has(current.id)) {
        ANNOUNCED.add(current.id);
        if (ANNOUNCED.size > ANNOUNCED_MAX) {
          ANNOUNCED.clear();
        }
        announce(translate, current, current.outcome);
        const outcome = current.outcome;
        if (outcome.kind === 'kept' && outcome.undo !== undefined) {
          const token = outcome.undo;
          const revert = async (direction: 'undo' | 'redo'): Promise<void> => {
            const started = await hostRef.current.start({ kind: 'revert', token, direction });
            if (!started.ok) {
              reportErrorToast(translate(PACKAGES_ERROR_KEYS[started.error.code]));
              return;
            }
            if (!FOLLOWING.has(project)) {
              FOLLOWING.add(project);
              step(0).catch(() => FOLLOWING.delete(project));
            }
          };
          hostRef.current.record({ label: translate('packages.undo.label', { name: current.name }), undo: () => revert('undo'), redo: () => revert('redo') });
        }
        reload();
      }
    };
    step(0).catch((failure: unknown) => {
      FOLLOWING.delete(project);
      console.warn('Following a package run failed.', failure);
    });
  }, [reload, translate]);

  useEffect(() => {
    mounted.current = true;
    reload();
    follow();
    const stop = hostRef.current.watch(reload);
    return () => {
      mounted.current = false;
      ticket.current += 1;
      stop();
      // The run goes on in the background; its toast stays until it ends or is dismissed.
    };
  }, [follow, reload]);

  const setConsent = useCallback(
    async (check: OnlineCheck, allow: boolean): Promise<PackagesState | undefined> => {
      const result = await hostRef.current.consent({ check, allow });
      if (!result.ok) {
        reportErrorToast(translate(PACKAGES_ERROR_KEYS[result.error.code]));
        return undefined;
      }
      settle(result.value);
      return result.value;
    },
    [settle, translate],
  );

  const checkOnline = useCallback(async (): Promise<void> => {
    setChecking(true);
    try {
      const result = await hostRef.current.check();
      if (result.ok) {
        settle(result.value);
      } else {
        reportErrorToast(translate(PACKAGES_ERROR_KEYS[result.error.code]));
      }
    } catch (failure: unknown) {
      console.warn('Checking online failed.', failure);
      reportErrorToast(translate('packages.error.offline'));
    } finally {
      setChecking(false);
    }
  }, [settle, translate]);

  const start = useCallback(
    async (request: PackagesStartRequest): Promise<boolean> => {
      const started = await hostRef.current.start(request);
      if (!started.ok) {
        reportErrorToast(translate(PACKAGES_ERROR_KEYS[started.error.code]));
        reload();
        return false;
      }
      follow();
      return true;
    },
    [follow, reload, translate],
  );

  return { load, reload, job, checking, setConsent, checkOnline, start, cancel, outputOpen, setOutputOpen };
}
