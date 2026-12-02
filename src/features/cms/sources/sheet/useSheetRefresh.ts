// A sheet source's Refresh state, seeded from the host's status (when its rows were last fetched, whether the last
// attempt failed, whether this app fetches at all) and moved by each Refresh: running, then fresh or stale. Every
// outcome speaks once, as a toast; the Refresh button's tooltip and the quiet stale tag carry the lasting state.
// The host refuses a second fetch within 30 s with its own sentence (sheetSourceService.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { SheetStatus } from '../../../../../shared/properties/cmsSources/sheet/sheetSourceContract';
import { refreshSheet, sheetStatus } from '../../../../ipc/sheetSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import { reportActionToast, reportErrorToast } from '../../../../ui/errorNotices';
import type { RefreshState, SourceRefreshControl } from '../useSourceRefresh';

export interface SheetRefreshControl extends SourceRefreshControl {
  /** The host's status, once read; undefined while it is read (the controls then show their idle state). */
  readonly status: SheetStatus | undefined;
}

/** The state a status seeds: stale when the last attempt failed, else idle with its last fetch. */
export function refreshStateOf(status: SheetStatus | undefined): RefreshState {
  if (status === undefined) {
    return { kind: 'idle', fetchedAtMs: undefined };
  }
  return status.failedAtMs === undefined ? { kind: 'idle', fetchedAtMs: status.fetchedAtMs } : { kind: 'stale', fetchedAtMs: status.fetchedAtMs };
}

export function useSheetRefresh(target: { readonly projectPath: string; readonly collection: string }): SheetRefreshControl {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [status, setStatus] = useState<SheetStatus | undefined>(undefined);
  const [state, setState] = useState<RefreshState>({ kind: 'idle', fetchedAtMs: undefined });
  // A second click while one runs is ignored: one request per source at a time.
  const running = useRef(false);
  const readStatus = useCallback(() => {
    void sheetStatus(target.projectPath, target.collection).then((result) => {
      if (!result.ok) {
        // No status (a config being edited): the controls stay as they are; Refresh itself will say why.
        return;
      }
      setStatus(result.value);
      if (!running.current) {
        setState(refreshStateOf(result.value));
      }
    });
  }, [target.projectPath, target.collection]);
  useEffect(readStatus, [readStatus]);
  const run = () => {
    if (running.current) {
      return;
    }
    running.current = true;
    const fetchedAtMs = state.fetchedAtMs;
    setState({ kind: 'running', fetchedAtMs });
    void refreshSheet(target.projectPath, target.collection).then((result) => {
      running.current = false;
      if (result.ok) {
        assert(Number.isSafeInteger(result.value.fetchedAtMs), 'A refresh reports when it fetched');
        setState({ kind: 'idle', fetchedAtMs: result.value.fetchedAtMs });
        reportActionToast(translate('cmsSources.refresh.done'), 'success', []);
      } else {
        reportErrorToast(translateDescribed(result));
      }
      // The host's status decides what stays: a refusal before any fetch (the 30 s wait) leaves the rows fresh.
      readStatus();
    });
  };
  return { state, run, status };
}
