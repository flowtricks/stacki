import { useEffect, useRef, useState } from 'react';
import { useTranslate, useTranslateDescribed } from '../../../vendor/stacki/src/lib/i18n/useTranslate';
import { parseOptionalMessageRef, type MessageRef } from '../../../vendor/stacki/shared/core/i18n/messageReference';
import { request } from '../project/projectClient';
import { record, string } from '../../shared/validation';
import { SyncCheckSchedule, SYNC_CHECK_LIMITS } from './syncCheckSchedule';

/**
 * `canFollow`: whether this person may take GitHub's new commits in now (`publish` or `publish:review`,
 * the permissions the server admits to /studio/api/sync). Everyone else gets them before their next publish or review,
 * without being asked.
 * `canCheck`: whether the server answers this person's check at all (`panel:history`, `publish` or `publish:review`,
 * serverAccess.ts). A role with none of them never checks, so it is never shown the refusal as an error.
 */
export function SyncNotice({
  refresh,
  report,
  canFollow,
  canCheck,
}: {
  readonly refresh: () => void;
  readonly report: (problem: unknown) => void;
  readonly canFollow: boolean;
  readonly canCheck: boolean;
}) {
  const translateDescribed = useTranslateDescribed();
  const callback = useRef(refresh);
  callback.current = refresh;
  const [conflict, setConflict] = useState<{ sha: string; files: string[] }>();
  const [ahead, setAhead] = useState<{ readonly kind: 'behind' } | { readonly kind: 'overlap'; readonly files: readonly string[] }>();
  const [busy, setBusy] = useState(false);
  const last = useRef('');
  const lastFailure = useRef('');
  function failed(problem: unknown, messageRef?: MessageRef) {
    const message = problem instanceof Error ? problem.message : String(problem);
    if (message !== lastFailure.current) {
      lastFailure.current = message;
      // The server's English text is the identity of a repeat; the person sees it in their language when it sent a reference.
      report(translateDescribed({ message, messageRef }));
    }
  }
  async function sync(side?: 'draft' | 'github' | 'follow') {
    setBusy(true);
    try {
      const body = side === 'follow' ? { follow: true } : side && conflict ? { side, sha: conflict.sha } : undefined;
      const value = record(
        await request('/studio/api/sync', {
          method: 'POST',
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      if (value['kind'] === 'behind') {
        lastFailure.current = '';
        // A poll never overwrites the files a follow just reported.
        setAhead((current) => (current?.kind === 'overlap' ? current : { kind: 'behind' }));
      } else if (value['kind'] === 'overlap') {
        const files = value['files'];
        if (!Array.isArray(files)) {
          throw new Error('Invalid overlapping files');
        }
        setAhead({ kind: 'overlap', files: files.map((file) => string(file)) });
      } else if (value['kind'] === 'idle') {
        setAhead(undefined);
      } else if (value['kind'] === 'conflict') {
        lastFailure.current = '';
        const files = value['files'];
        if (!Array.isArray(files)) {
          throw new Error('Invalid sync conflicts');
        }
        setConflict({ sha: string(value['sha']), files: files.map((file) => string(file)) });
      } else if (value['kind'] === 'failed') {
        failed(string(value['message']), parseOptionalMessageRef(value['messageRef']));
      } else if (value['kind'] === 'synced') {
        lastFailure.current = '';
        setConflict(undefined);
        setAhead(undefined);
        const sha = string(value['sha']);
        if (last.current !== sha) {
          last.current = sha;
          callback.current();
        }
      }
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  }
  const poll = useRef(sync);
  poll.current = sync;
  useSyncPolling(poll, canCheck);
  if (conflict) {
    return <SyncConflict conflict={conflict} busy={busy} sync={sync} />;
  }
  if (ahead && canFollow) {
    return <SyncAhead ahead={ahead} busy={busy} follow={() => void sync('follow')} />;
  }
  return null;
}

function SyncAhead({
  ahead,
  busy,
  follow,
}: {
  readonly ahead: { readonly kind: 'behind' } | { readonly kind: 'overlap'; readonly files: readonly string[] };
  readonly busy: boolean;
  readonly follow: () => void;
}) {
  const translate = useTranslate();
  if (ahead.kind === 'overlap') {
    return (
      <div className="sync-notice" role="status">
        <p>{translate('git.sync.followOverlap')}</p>
        {ahead.files.map((file) => (
          <code key={file}>{file}</code>
        ))}
      </div>
    );
  }
  return (
    <div className="sync-notice" role="status">
      <p>{translate('git.sync.behind')}</p>
      <div className="node-actions">
        <button disabled={busy} onClick={follow}>
          {translate('git.sync.follow')}
        </button>
      </div>
    </div>
  );
}

function SyncConflict({
  conflict,
  busy,
  sync,
}: {
  readonly conflict: { readonly files: readonly string[] };
  readonly busy: boolean;
  readonly sync: (side: 'draft' | 'github' | 'follow') => Promise<void>;
}) {
  const translate = useTranslate();
  return (
    <div className="sync-notice" role="status">
      <p>{translate('git.sync.conflict')}</p>
      {conflict.files.map((file) => (
        <code key={file}>{file}</code>
      ))}
      <div className="node-actions">
        <button disabled={busy} onClick={() => void sync('draft')}>
          {translate('git.sync.keepDraft')}
        </button>
        <button disabled={busy} onClick={() => void sync('github')}>
          {translate('git.sync.useGitHub')}
        </button>
      </div>
    </div>
  );
}

function useSyncPolling(poll: React.MutableRefObject<() => Promise<void>>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const schedule = new SyncCheckSchedule({ nowMs: () => Date.now(), hidden: () => document.hidden }, () => poll.current());
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await schedule.tick();
      if (!stopped) {
        timer = setTimeout(() => {
          void tick();
        }, SYNC_CHECK_LIMITS.intervalMs);
      }
    };
    // Coming back to the editor asks at once: a push made while the person was away shows without waiting for the timer.
    const resumed = () => {
      void schedule.resumed();
    };
    document.addEventListener('visibilitychange', resumed);
    window.addEventListener('focus', resumed);
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resumed);
      window.removeEventListener('focus', resumed);
    };
  }, [poll, enabled]);
}
