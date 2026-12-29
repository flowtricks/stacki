// "Open earlier session": the Claude Code sessions of this project that no chat holds, started in a terminal, an
// editor or the Claude app, newest first, a page at a time. Picking one opens it as a new chat holding the session's
// whole conversation, and the chat continues that session (electron/handlers/ai/agentHost.ts `importSession`).
//
// Claude only: its adapter lists and loads sessions; Codex's would need the same two methods, and the agent is one
// constant here so adding it is a choice of agent, not a new dialog. A session still open elsewhere would be written
// from two places at once, so the intro asks the person to close it there first: the adapter does not say which are.
//
// The list is read when the dialog opens and is not kept: a session started meanwhile shows the next time.
//
// A session keeps the model it was started with, and the person's own Claude Code continues it: one older than this
// adapter expects refuses a newer model on the first message. While it is out of date the dialog says so once, as a
// warning toast whose action is the model menu's update (runCliUpdate): owner rule, a dialog never adds a notice
// line. The rows stay open, since older sessions still continue.
import { useEffect, useState } from 'react';
import type { ExternalSession } from '../../../../shared/ipc/aiChat';
import type { AgentId } from '../../../../shared/properties/ai/agentIds';
import { useFormat, useTranslate } from '../../../lib/i18n/useTranslate';
import { EmptyState } from '../../../ui/EmptyState';
import { reportActionToast } from '../../../ui/errorNotices';
import { HistoryIcon, WarningTriangleIcon } from '../../../ui/Icons';
import { LoaderDots } from '../../../ui/LoaderDots';
import Popup from '../../../ui/Popup';
import { Skeleton, SkeletonRows } from '../../../ui/Skeleton';
import { importSession, listExternalSessions, useAiState } from '../aiStore';
import { cliName } from '../composer/composerSettings';
import { runCliUpdate, useCliUpdate } from '../composer/useCliUpdate';
import { ageLabel } from '../sessions/sessionsModel';
import { useChatWords } from '../useChatWords';
import './earlierSessions.css';

/** The agent whose sessions are offered. */
const EARLIER_SESSIONS_AGENT: AgentId = 'claude';

/** The out-of-date toast's key: opening the dialog again replaces the toast instead of stacking a second one. */
const CLI_OUTDATED_TOAST_KEY = 'ai.earlier.cliOutdated';

/** Skeleton rows while the first page is read. */
const LOADING_ROWS = 5;

type Listing =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | {
      readonly kind: 'ready';
      readonly sessions: readonly ExternalSession[];
      readonly nextCursor: string | undefined;
      readonly more: 'idle' | 'loading';
    };

export function EarlierSessionsDialog({ onClose }: { readonly onClose: () => void }) {
  const translate = useTranslate();
  const [listing, setListing] = useState<Listing>({ kind: 'loading' });
  // The session being opened: every row waits for it, since a second import at once would only race the first.
  const [opening, setOpening] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useCliOutdatedToast();
  useEffect(() => {
    let current = true;
    void listExternalSessions(EARLIER_SESSIONS_AGENT, undefined).then((page) => {
      if (current) {
        setListing(page === undefined ? { kind: 'failed' } : { kind: 'ready', sessions: page.sessions, nextCursor: page.nextCursor, more: 'idle' });
      }
    });
    return () => {
      current = false;
    };
  }, [attempt]);
  const loadMore = (cursor: string): void => {
    setListing((before) => (before.kind === 'ready' ? { ...before, more: 'loading' } : before));
    void listExternalSessions(EARLIER_SESSIONS_AGENT, cursor).then((page) => {
      setListing((before) => {
        if (before.kind !== 'ready') {
          return before;
        }
        if (page === undefined) {
          return { ...before, more: 'idle' };
        }
        // A session that moved to the top while paging would show twice: the first sighting stays.
        const known = new Set(before.sessions.map((session) => session.sessionId));
        // Every page the person asks for is kept: the rows are bounded by the pages the agent sent, each of at most
        // sessionListPageMax rows (acpWire.ts), and grow only with a click on "Load more".
        const sessions = [...before.sessions, ...page.sessions.filter((session) => !known.has(session.sessionId))];
        return { kind: 'ready', sessions, nextCursor: page.nextCursor, more: 'idle' };
      });
    });
  };
  return (
    <Popup className="modal ai-external-sessions" labelledBy="ai-external-sessions-title" onClose={onClose}>
      {({ close }) => {
        const open = (session: ExternalSession): void => {
          setOpening(session.sessionId);
          void importSession(EARLIER_SESSIONS_AGENT, session).then((chat) => {
            setOpening(undefined);
            if (chat !== undefined) {
              close();
            }
          });
        };
        return (
          <div className="ai-external-sessions-body">
            <h2 id="ai-external-sessions-title">{translate('ai.earlier.title')}</h2>
            <p className="ai-external-sessions-intro">{translate('ai.earlier.intro')}</p>
            <Rows listing={listing} opening={opening} onOpen={open} onMore={loadMore} onRetry={() => setAttempt((count) => count + 1)} />
            <div className="ai-external-sessions-actions">
              <button type="button" onClick={close}>
                {translate('ui.close')}
              </button>
            </div>
          </div>
        );
      }}
    </Popup>
  );
}

/**
 * Says once per opening, as a warning toast, that the person's Claude Code is too old for today's models, with the
 * update as its action; nothing while it is current. A version that arrives after the dialog opened says it then.
 */
function useCliOutdatedToast(): void {
  const translate = useTranslate();
  const version = useCliUpdate(useAiState(), EARLIER_SESSIONS_AGENT)?.version;
  useEffect(() => {
    if (version === undefined) {
      return;
    }
    reportActionToast(
      translate('ai.earlier.cliOutdated', { version }),
      'warning',
      [{ label: translate('ai.composer.cli.update', { agent: cliName(EARLIER_SESSIONS_AGENT) }), run: () => runCliUpdate(EARLIER_SESSIONS_AGENT, translate) }],
      { key: CLI_OUTDATED_TOAST_KEY },
    );
  }, [version, translate]);
}

interface RowsProps {
  readonly listing: Listing;
  readonly opening: string | undefined;
  readonly onOpen: (session: ExternalSession) => void;
  readonly onMore: (cursor: string) => void;
  readonly onRetry: () => void;
}

function Rows({ listing, opening, onOpen, onMore, onRetry }: RowsProps) {
  const translate = useTranslate();
  const words = useChatWords();
  const { formatDate } = useFormat();
  switch (listing.kind) {
    case 'loading':
      // The rows' own shape while the first page is read, so nothing jumps when it arrives.
      return (
        <div className="ai-external-sessions-list" aria-busy="true">
          <SkeletonRows count={LOADING_ROWS} row={() => <Skeleton height="30px" radius="6px" />} />
        </div>
      );
    case 'failed':
      // The reason is the panel's error toast; here only the way to try again.
      return (
        <EmptyState
          icon={<WarningTriangleIcon size={20} />}
          title={translate('ai.earlier.loadFailed')}
          action={
            <button type="button" onClick={onRetry}>
              {translate('ai.common.tryAgain')}
            </button>
          }
        />
      );
    case 'ready': {
      if (listing.sessions.length === 0 && listing.nextCursor === undefined) {
        return <EmptyState icon={<HistoryIcon size={20} />} title={translate('ai.earlier.empty')} />;
      }
      const now = Date.now();
      const cursor = listing.nextCursor;
      return (
        <ul className="ai-external-sessions-list">
          {listing.sessions.map((session) => (
            <li key={session.sessionId}>
              <button type="button" className="ai-external-sessions-row" disabled={opening !== undefined} onClick={() => onOpen(session)}>
                <span className="ai-external-sessions-name">{session.title ?? translate('ai.earlier.untitled')}</span>
                <span className="ai-external-sessions-age">
                  {opening === session.sessionId ? (
                    <LoaderDots label={translate('ai.earlier.opening')} />
                  ) : session.updatedAt === undefined ? undefined : (
                    ageLabel(session.updatedAt, now, { ...words, formatDate })
                  )}
                </span>
              </button>
            </li>
          ))}
          {cursor !== undefined && (
            <li>
              <button type="button" className="ai-external-sessions-more" disabled={listing.more === 'loading'} onClick={() => onMore(cursor)}>
                {listing.more === 'loading' ? <LoaderDots label={translate('ai.earlier.loadingMore')} /> : translate('ai.earlier.loadMore')}
              </button>
            </li>
          )}
        </ul>
      );
    }
    default: {
      const exhaustive: never = listing;
      return exhaustive;
    }
  }
}
