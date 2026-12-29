// The Packages screen's life: the description (drawn at once from what was last read for this project, then
// corrected), the online check the person allowed, and the one background run at a time — followed by asking the
// host for its status on a bounded schedule, with a status toast that can cancel it and say how it ended. A kept
// change joins the app's undo; undo and redo are runs of their own. Failures are toasts. A run that ends in the
// question whether to keep a change on a site that was already broken is asked on the screen (KeepBrokenDialog.tsx).
import { useCallback, useEffect, useRef, useState } from 'react';
import { packageManagerLabel } from '../../../shared/properties/packageManager';
import type { JobOutcome, JobStatus, OnlineCheck, PackageJob, PackagesStartRequest, PackagesState } from '../../../shared/properties/packages/packagesContract';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import { dismissErrorToast, reportActionToast, reportErrorToast } from '../../ui/errorNotices';
import { ScreenCache, type ScreenLoad } from '../../ui/settingsSource/useHostScreen';
import type { KeepQuestion } from './KeepBrokenDialog';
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
  /** The open question whether to keep a change on a site that was already broken; undefined when there is none. */
  readonly question: KeepQuestion | undefined;
  /** Answers it with no: the change stays put back. */
  readonly undoBroken: () => Promise<void>;
  readonly outputOpen: boolean;
  readonly setOutputOpen: (open: boolean) => void;
  /** The computer is offline, or the last online check could not reach the registry. */
  readonly offline: boolean;
}

interface AnnounceActions {
  /** Undoes a kept change; undefined when it cannot be undone. */
  readonly undo: (() => Promise<void>) | undefined;
  /** The screen is open, so a question is asked there and needs no toast. */
  readonly asked: boolean;
  /** Opens the run's output. */
  readonly output: () => void;
  /** The project's package manager by name, for the command that finishes putting things back. */
  readonly manager: string;
}

/** What could not be put back: the files that differ, or, when they all read as before, the installed packages. */
function recoveryFiles(files: readonly string[]): string {
  return files.length > 0 ? files.join(', ') : 'node_modules';
}

/** Says how a run ended, as a toast: a kept change offers Undo; a failure offers its output. Never a paragraph. */
function announce(translate: Translator, job: Extract<PackageJob, { readonly state: 'finished' }>, outcome: JobOutcome, actions: AnnounceActions): void {
  const subject = translate(JOB_KEYS[job.kind], { name: job.name, count: job.count });
  const output = { label: translate('packages.output.show'), run: () => Promise.resolve(actions.output()) };
  switch (outcome.kind) {
    case 'kept': {
      const undo = actions.undo;
      reportActionToast(
        translate(outcome.build === 'passed' ? 'packages.done.kept' : 'packages.done.keptBroken', { subject }),
        'success',
        undo === undefined ? [] : [{ label: translate('packages.done.undo'), run: undo }],
      );
      return;
    }
    case 'reverted':
      reportActionToast(translate('packages.done.reverted', { subject }), 'success', []);
      return;
    case 'restored': {
      const reason = translate(FAILURE_KEYS[outcome.reason]);
      const before = outcome.buildBefore === 'failed' ? ` ${translate('packages.done.brokenBefore')}` : '';
      const untested = outcome.untested === undefined ? '' : ` ${translate('packages.failure.untested', { ...outcome.untested })}`;
      reportErrorToast(translate('packages.done.restored', { subject, reason }) + before + untested, [output]);
      return;
    }
    case 'broken-before':
      if (!actions.asked) {
        reportActionToast(translate('packages.broken.waiting', { subject }), 'info', []);
      }
      return;
    case 'recovery':
      reportErrorToast(translate('packages.done.recovery', { subject, files: recoveryFiles(outcome.files), manager: actions.manager }), [output]);
      return;
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

function questionOf(status: JobStatus | undefined): KeepQuestion | undefined {
  const job = status?.job;
  if (status === undefined || job?.state !== 'finished' || job.outcome.kind !== 'broken-before') {
    return undefined;
  }
  return { job, outcome: job.outcome, builds: status.failedBuilds };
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
  const [unreachable, setUnreachable] = useState(false);
  // Unknown counts as online: only a browser that says it is offline is (Node has a navigator with no onLine).
  const [online, setOnline] = useState(() => navigator.onLine !== false);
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
        const outcome = current.outcome;
        let undo: (() => Promise<void>) | undefined;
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
          undo = () => revert('undo');
          const label =
            current.count === 1 ? translate('packages.undo.label', { name: current.name }) : translate('packages.job.updateMany', { count: current.count });
          hostRef.current.record({ label, undo: () => revert('undo'), redo: () => revert('redo') });
        }
        announce(translate, current, outcome, {
          undo,
          asked: mounted.current,
          output: () => setOutputOpen(true),
          manager: packageManagerLabel(CACHE.get(project)?.manager.manager ?? 'npm'),
        });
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
        setUnreachable(false);
        settle(result.value);
      } else {
        // Offline is said where the checks are ("Keep things up to date"); any other failure is a toast.
        setUnreachable(result.error.code === 'offline');
        if (result.error.code !== 'offline') {
          reportErrorToast(translate(PACKAGES_ERROR_KEYS[result.error.code]));
        }
      }
    } catch (failure: unknown) {
      console.warn('Checking online failed.', failure);
      setUnreachable(true);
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

  const undoBroken = useCallback(async (): Promise<void> => {
    const answered = await hostRef.current.cancel();
    if (!answered.ok) {
      reportErrorToast(translate(PACKAGES_ERROR_KEYS[answered.error.code]));
    }
    follow(); // The host now says the change was put back, which closes the question.
  }, [follow, translate]);

  // The browser's own word on the connection, kept current, so "Keep things up to date" can say it is offline.
  useEffect(() => {
    const update = (): void => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return {
    question: questionOf(job),
    undoBroken,
    load,
    reload,
    job,
    checking,
    setConsent,
    checkOnline,
    start,
    cancel,
    outputOpen,
    setOutputOpen,
    offline: !online || unreachable,
  };
}
