// The preview's dev server as the person controls it: the status the dot shows, Start, Stop and Restart, the
// restart after a change the server never loads by itself (docs/preview-restart.md), and the way back to the same
// place afterwards. The rules for when an automatic restart happens are the scheduler's
// (src/features/preview/server/restartScheduler.ts); this file feeds it what the app knows and carries its decisions out.
//
// Desktop only: it owns the dev server. Studio's preview is served by Studio's own server and has none of this.
import { useCallback, useEffect, useRef } from 'react';
import { assert } from '../../../shared/core/assert';
import type { DevRestartRequest } from '../../../shared/ipc/devServerControl';
import { onDevExit, onDevRestart, stopProjectPreview } from '../../ipc/appBridge';
import { cleanError } from '../../lib/cleanError';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { canvasTextDraft } from '../../ui/canvasTextDraft';
import { dismissErrorToast, dismissToastKey, reportActionToast, reportErrorToast } from '../../ui/errorNotices';
import { aiState } from '../../features/ai/aiStore';
import { useSupervision } from '../../features/preview/previewSupervisorBus';
import type { PreviewSupervision } from '../../features/preview/previewSupervisor';
import { capturePreviewPlace, rememberPreviewScroll, restorePreviewPlace, type PreviewPlace } from '../../features/preview/server/placeRestore';
import {
  createRestartScheduler,
  type RestartGate,
  type RestartOutcome,
  type RestartScheduler,
  type RestartSchedule,
} from '../../features/preview/server/restartScheduler';
import { adoptServerActions, publishServerOutput, publishServerStatus } from '../../features/preview/server/serverControlBus';
import { onDevProjectChange, restartPreviewServer, serverControlAvailable } from '../../features/preview/server/serverBridge';
import { nextServerStatus, SERVER_STATUS_INITIAL, type ServerStatus, type ServerStatusEvent } from '../../features/preview/server/serverStatus';
import { typingNow, watchTyping } from '../../features/preview/server/typingWatch';
import type { DevStatus } from '../appTypes';
import type { useCoreState } from './appLifecycle';

/** The toast that says the Astro config does not load: one at a time, replaced by the next, gone after a restart. */
const CONFIG_INVALID_TOAST = 'preview-config-invalid';

/** A restart this file asked main for, from its `begun` notice to its reply. */
interface OwnRestart {
  readonly reason: DevRestartRequest['reason'];
  readonly place: PreviewPlace;
  toastId: string | undefined;
  stopRestore: (() => void) | undefined;
}

export function usePreviewServer(
  coreState: ReturnType<typeof useCoreState>,
  toasts: { readonly showToast: (message: string, kind?: 'info' | 'success' | 'warning' | 'error') => void },
  startPreview: (projectPath: string) => Promise<void>,
): void {
  const { devStatus, devLog, devLogRef, project, setDevStatus, setDevUrl } = coreState;
  const { showToast } = toasts;
  const translate = useTranslate();
  const translateRef = useRef(translate);
  translateRef.current = translate;
  const supervision = useSupervision().state;
  const live = useRef({ devStatus, supervision });
  live.current = { devStatus, supervision };
  const projectPath = project?.path;
  const statusRef = useRef<ServerStatus>(SERVER_STATUS_INITIAL);
  const stopAskedRef = useRef(false);
  const ownRef = useRef<OwnRestart | undefined>(undefined);
  const schedulerRef = useRef<RestartScheduler | undefined>(undefined);

  const apply = useCallback((event: ServerStatusEvent): void => {
    statusRef.current = nextServerStatus(statusRef.current, event);
    publishServerStatus(statusRef.current);
  }, []);

  useDevStatusEvents(devStatus, stopAskedRef, apply);
  useSupervisionEvents(supervision, devStatus, apply);
  // A server that ended without being asked: shown as stopped by itself, whatever brings it back next.
  useEffect(() => (typeof window.avb.onDevExit === 'function' ? onDevExit(() => apply({ type: 'exited' })) : undefined), [apply]);
  useEffect(() => devLog.subscribe(() => publishServerOutput({ hasOutput: devLog.get().trim().length > 0 })), [devLog]);

  const runRestart = useCallback(async (request: DevRestartRequest): Promise<RestartOutcome> => {
    if (ownRef.current !== undefined) {
      return 'busy';
    }
    ownRef.current = { reason: request.reason, place: capturePreviewPlace(), toastId: undefined, stopRestore: undefined };
    try {
      const reply = await restartPreviewServer(request);
      if (reply.ok) {
        if (reply.value.kind === 'restarted') {
          dismissToastKey(CONFIG_INVALID_TOAST);
        }
        return reply.value.kind;
      }
      const failure = reply.error;
      switch (failure.kind) {
        case 'busy': {
          return 'busy';
        }
        case 'no-server':
        case 'external': {
          return 'refused';
        }
        case 'failed': {
          return 'failed';
        }
        case 'config-invalid': {
          // The server was kept, so the canvas still shows the last page that worked; the toast says why, in Astro's
          // words, and goes when a restart succeeds.
          reportActionToast(translateRef.current('preview.server.configInvalid', { message: failure.message }), 'error', [], { key: CONFIG_INVALID_TOAST });
          return 'config-invalid';
        }
        default: {
          const unreachable: never = failure;
          return unreachable;
        }
      }
    } finally {
      const own = ownRef.current;
      ownRef.current = undefined;
      if (own?.toastId !== undefined) {
        dismissErrorToast(own.toastId);
      }
    }
  }, []);

  useOwnRestartNotices(ownRef, translateRef, apply);

  useEffect(() => {
    if (projectPath === undefined || !serverControlAvailable()) {
      return undefined;
    }
    watchTyping();
    rememberPreviewScroll();
    let promptId: string | undefined;
    const askRestart = async (): Promise<void> => {
      const state = live.current.devStatus;
      if (state === 'off') {
        await startPreview(projectPath);
        schedulerRef.current?.restarted();
        return;
      }
      const outcome = await runRestart({ projectPath, reason: 'asked' });
      reportAskedOutcome(outcome, translateRef.current, (message) => showToast(message, 'error'));
      if (outcome === 'restarted') {
        schedulerRef.current?.restarted();
      }
    };
    const scheduler = createRestartScheduler({
      gate: () => restartGate({ devStatus: live.current.devStatus, supervision: live.current.supervision, restartRunning: ownRef.current !== undefined }),
      restart: (changedAtMs) => runRestart({ projectPath, reason: 'auto', changedAtMs }),
      onChange: (schedule: RestartSchedule) => {
        if (schedule.kind === 'prompt') {
          promptId ??= reportActionToast(translateRef.current('preview.server.restartNeeded'), 'warning', [
            { label: translateRef.current('preview.server.restart'), run: askRestart },
          ]);
          return;
        }
        if (promptId !== undefined) {
          dismissErrorToast(promptId);
          promptId = undefined;
        }
      },
    });
    schedulerRef.current = scheduler;
    const offChange = onDevProjectChange((change) => scheduler.notify(change));
    const offMenu = window.avb.onMenu('restartPreview', () => void askRestart());
    const release = adoptServerActions({
      start: () => void startPreview(projectPath),
      stop: () => {
        stopAskedRef.current = true;
        apply({ type: 'stop-asked' });
        setDevStatus('off');
        setDevUrl(undefined);
        stopProjectPreview().catch((error: unknown) => showToast(translateRef.current('preview.server.stopFailed', { message: cleanError(error) }), 'error'));
      },
      restart: () => void askRestart(),
      showOutput: () => {
        const log = devLogRef.current.trim();
        if (log.length === 0) {
          showToast(translateRef.current('preview.server.noOutput'));
          return;
        }
        reportErrorToast(log);
      },
    });
    return () => {
      offChange();
      offMenu();
      release();
      scheduler.stop();
      schedulerRef.current = undefined;
      if (promptId !== undefined) {
        dismissErrorToast(promptId);
      }
    };
  }, [apply, devLogRef, projectPath, runRestart, setDevStatus, setDevUrl, showToast, startPreview]);
}

// The app's own start and stop, as status events. Off after a Stop is the person's; off after a start is a failure;
// off otherwise is a server that ended.
function useDevStatusEvents(devStatus: DevStatus, stopAskedRef: { current: boolean }, apply: (event: ServerStatusEvent) => void): void {
  useEffect(() => {
    switch (devStatus) {
      case 'starting': {
        stopAskedRef.current = false;
        apply({ type: 'start-begun', atMs: Date.now() });
        return;
      }
      case 'on': {
        apply({ type: 'ready' });
        return;
      }
      case 'off': {
        apply(stopAskedRef.current ? { type: 'stop-asked' } : { type: 'exited' });
        return;
      }
      default: {
        const unreachable: never = devStatus;
        return unreachable;
      }
    }
  }, [apply, devStatus, stopAskedRef]);
}

// The supervisor restarting a server that stopped answering, or giving up on it.
function useSupervisionEvents(supervision: PreviewSupervision, devStatus: DevStatus, apply: (event: ServerStatusEvent) => void): void {
  const kind = supervision.kind;
  useEffect(() => {
    switch (kind) {
      case 'ok': {
        if (devStatus === 'on') {
          apply({ type: 'ready' });
        }
        return;
      }
      case 'restarting': {
        apply({ type: 'restart-begun', atMs: Date.now() });
        return;
      }
      case 'stopped': {
        apply({ type: 'exited' });
        return;
      }
      default: {
        const unreachable: never = kind;
        return unreachable;
      }
    }
  }, [apply, devStatus, kind]);
}

// Main's restart notices: every restart shows in the status; one of this file's own also shows the quiet toast (an
// automatic one) and puts the page back where it was. Nothing covers the canvas meanwhile: the page last drawn stays on
// show until the restarted server's page has painted (PreviewFrame.tsx, docs/ui-loading.md).
function useOwnRestartNotices(
  ownRef: { readonly current: OwnRestart | undefined },
  translateRef: { readonly current: ReturnType<typeof useTranslate> },
  apply: (event: ServerStatusEvent) => void,
): void {
  useEffect(() => {
    if (typeof window.avb.onDevRestart !== 'function') {
      return undefined;
    }
    return onDevRestart((notice) => {
      const own = ownRef.current;
      if (notice.kind === 'begun') {
        apply({ type: 'restart-begun', atMs: Date.now() });
        if (own?.reason === 'auto') {
          own.toastId = reportActionToast(translateRef.current('preview.server.restarting'), 'info', []);
        }
        return;
      }
      apply(notice.url === undefined ? { type: 'start-failed' } : { type: 'ready' });
      if (own !== undefined && notice.url !== undefined) {
        assert(own.stopRestore === undefined, 'One restart puts the page back once');
        own.stopRestore = restorePreviewPlace(own.place);
      }
    });
  }, [apply, ownRef, translateRef]);
}

/** What holds an automatic restart back now (restartScheduler.ts, rule 3). */
export function restartGate({
  devStatus,
  supervision,
  restartRunning,
}: {
  readonly devStatus: DevStatus;
  readonly supervision: PreviewSupervision;
  readonly restartRunning: boolean;
}): RestartGate {
  if (devStatus === 'off') {
    return 'no-preview';
  }
  if (supervision.kind === 'stopped') {
    return 'no-preview';
  }
  if (devStatus === 'starting') {
    return 'starting';
  }
  if (supervision.kind === 'restarting') {
    return 'starting';
  }
  if (restartRunning) {
    return 'busy';
  }
  if (typingNow(Date.now())) {
    return 'typing';
  }
  if (canvasTextDraft.get() !== undefined) {
    return 'typing';
  }
  if ([...aiState().views.values()].some((view) => view.running !== undefined)) {
    return 'ai-turn';
  }
  return undefined;
}

// A restart the person asked for that did not happen says why, as a toast; one that happened says nothing more.
function reportAskedOutcome(outcome: RestartOutcome, translate: ReturnType<typeof useTranslate>, report: (message: string) => void): void {
  switch (outcome) {
    case 'restarted':
    case 'current':
    case 'config-invalid': {
      // A config that does not load has its own toast already (runRestart).
      return;
    }
    case 'busy': {
      report(translate('preview.server.busy'));
      return;
    }
    case 'refused': {
      report(translate('preview.server.external'));
      return;
    }
    case 'failed': {
      // The stopped screen takes it from here, with the output and its own Restart.
      report(translate('preview.server.restartFailed'));
      return;
    }
    default: {
      const unreachable: never = outcome;
      return unreachable;
    }
  }
}
