// One source's Refresh state: idle (with when its rows were last fetched, if ever), running, or stale after a
// failed attempt. Every outcome speaks once, as a toast; the button's tooltip carries the lasting state.
import { useRef, useState } from 'react';
import { assert } from '../../../../shared/core/assert';
import { useFormat, useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import { reportActionToast, reportErrorToast } from '../../../ui/errorNotices';
import { relativeTime } from '../remoteTime';
import { refreshSource, type RefreshOutcome, type RefreshTarget, type SourceRefresher } from './sourceRefresh';

export type RefreshState =
  | { readonly kind: 'idle'; readonly fetchedAtMs: number | undefined }
  | { readonly kind: 'running'; readonly fetchedAtMs: number | undefined }
  | { readonly kind: 'stale'; readonly fetchedAtMs: number | undefined };

export interface SourceRefreshControl {
  readonly state: RefreshState;
  readonly run: () => void;
}

export function useSourceRefresh(target: RefreshTarget, refresher: SourceRefresher = refreshSource): SourceRefreshControl {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const format = useFormat();
  // The rows' own fetch time and staleness, when the listing knows them (a web source), are the first state.
  const [state, setState] = useState<RefreshState>({ kind: target.web?.stale === true ? 'stale' : 'idle', fetchedAtMs: target.web?.fetchedAtMs });
  // A second click while one runs is ignored: one request per source at a time (bounded work).
  const running = useRef(false);
  const run = () => {
    if (running.current) {
      return;
    }
    running.current = true;
    const fetchedAtMs = state.fetchedAtMs;
    setState({ kind: 'running', fetchedAtMs });
    const attempt = refresher(target).catch((): RefreshOutcome => ({ kind: 'failed', problem: 'unreachable' }));
    void attempt.then((outcome) => {
      running.current = false;
      switch (outcome.kind) {
        case 'nothing-to-refresh':
          setState({ kind: 'idle', fetchedAtMs });
          reportActionToast(translate('cmsSources.refresh.nothing'), 'info', []);
          return;
        case 'refreshed':
          assert(Number.isFinite(outcome.fetchedAtMs), 'A refresh reports when it fetched');
          setState({ kind: 'idle', fetchedAtMs: outcome.fetchedAtMs });
          reportActionToast(translate('cmsSources.refresh.done'), 'success', []);
          return;
        case 'failed': {
          setState({ kind: 'stale', fetchedAtMs });
          const time = fetchedAtMs === undefined ? undefined : relativeTime(new Date(fetchedAtMs).toISOString(), Date.now(), { translate, format });
          const said = time === undefined ? translate('cmsSources.refresh.failed') : translate('cmsSources.refresh.stale', { time });
          // The host's reason first (the feed answered 503, the address moved), then that the old rows stay.
          reportErrorToast(outcome.reason === undefined ? said : `${translateDescribed(outcome.reason)} ${said}`);
          return;
        }
        default: {
          const exhaustive: never = outcome;
          return exhaustive;
        }
      }
    });
  };
  return { state, run };
}
