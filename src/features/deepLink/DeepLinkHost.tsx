// The screen's side of a `stacki://` link (main's side: electron/project/deepLink/deepLinkService.ts). Main sends an
// offer (what Open would do) or a notice (a toast). The offer waits until the window is free (no working cover, no
// other dialog) and then is asked about in the app's own dialog (DeepLinkDialog.tsx). Open's answer is the folder's
// answer as "Open from folder" gives it, routed exactly as a dropped folder is (FolderDropHost.tsx).
//
// The welcome screen and the project window each mount one host. Messages are listened to once for the life of the
// page, as folders are, so one that arrives while one screen gives way to the other waits instead of being lost.
import { useEffect, useRef, useState } from 'react';
import { windowHeld } from '../../ui/busyLock';
import { reportActionToast } from '../../ui/errorNotices';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { DeepLinkMessage, DeepLinkOffer, DeepLinkOutcome } from '../../../shared/ipc/deepLinkChannel';
import type { FolderOpenChoice } from '../../../shared/ipc/folderOpen';
import { answerDeepLink, subscribeDeepLinks, takeDeepLinks } from './deepLinkBridge';
import { DeepLinkDialog } from './DeepLinkDialog';
import { failureKey, noticeToast, type ToastKind } from './deepLinkWords';
import { rememberLandingPage } from './landingPage';

/** How often a waiting offer looks again for a free window, and for how long (ten minutes) before it shows anyway. */
const FREE_WINDOW_POLL_MS = 250;
const FREE_WINDOW_POLLS_MAX = 2400;
/** Messages kept while no screen listens. */
const INBOX_MAX = 4;

export interface DeepLinkRoutes {
  /** What a folder's answer does on this screen (useFolderChoiceRoute). */
  readonly route: (choice: FolderOpenChoice) => void;
  readonly showToast: (message: string, kind: ToastKind) => void;
  /** The existing GitHub sign-in, where this screen has one (the project window); absent, the toast only says what to do. */
  readonly signIn?: (() => void) | undefined;
}

export function DeepLinkHost(routes: DeepLinkRoutes) {
  const translate = useTranslate();
  const [offer, setOffer] = useState<DeepLinkOffer | undefined>(undefined);
  const [shown, setShown] = useState(false);
  const [opening, setOpening] = useState(false);
  const latest = useRef({ routes, translate });
  latest.current = { routes, translate };

  useEffect(
    () =>
      listenForDeepLinks((message) => {
        if (message.kind === 'notice') {
          const toast = noticeToast(message.notice, latest.current.translate);
          latest.current.routes.showToast(toast.message, toast.kind);
          return;
        }
        // A newer offer replaces one on screen: main holds only the newest, and answers the old id as stale.
        setOffer(message.offer);
        setShown(false);
      }),
    [],
  );

  // The dialog waits for a free window: never over a working cover or another dialog.
  useEffect(() => {
    if (offer === undefined || shown) {
      return undefined;
    }
    let polls = 0;
    const look = (): boolean => {
      polls += 1;
      if (windowFree() || polls >= FREE_WINDOW_POLLS_MAX) {
        setShown(true);
        return true;
      }
      return false;
    };
    if (look()) {
      return undefined;
    }
    const timer = setInterval(() => {
      if (look()) {
        clearInterval(timer);
      }
    }, FREE_WINDOW_POLL_MS);
    return () => clearInterval(timer);
  }, [offer, shown]);

  if (offer === undefined || !shown) {
    return undefined;
  }
  const close = (): void => {
    setOffer(undefined);
    setShown(false);
  };
  return (
    <DeepLinkDialog
      offer={offer}
      opening={opening}
      onCancel={() => {
        close();
        void answerDeepLink(offer.id, 'cancel');
      }}
      onOpen={() => {
        setOpening(true);
        void answerDeepLink(offer.id, 'open').then((result) => {
          setOpening(false);
          close();
          if (result.ok) {
            followOutcome(result.value, latest.current.routes, latest.current.translate);
          } else {
            latest.current.routes.showToast(latest.current.translate('deepLink.failure.downloadFailed'), 'error');
          }
        });
      }}
    />
  );
}

function followOutcome(outcome: DeepLinkOutcome, routes: DeepLinkRoutes, translate: ReturnType<typeof useTranslate>): void {
  switch (outcome.kind) {
    case 'canceled':
    case 'stale':
      return;
    case 'failed': {
      const message = translate(failureKey(outcome.reason));
      const signIn = routes.signIn;
      if (outcome.reason === 'signInNeeded' && signIn !== undefined) {
        reportActionToast(message, 'error', [{ label: translate('deepLink.failure.signIn'), run: signIn }]);
      } else {
        routes.showToast(message, 'error');
      }
      return;
    }
    case 'opened':
      if (outcome.page !== undefined && outcome.choice.kind === 'astro') {
        rememberLandingPage(outcome.choice.projectPath, outcome.page);
      }
      routes.route(outcome.choice);
      return;
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

function windowFree(): boolean {
  if (windowHeld()) {
    return false;
  }
  return document.querySelector('dialog[open]') === null;
}

// ---------------------------------------------------------------------------
// The inbox: messages main hands over, listened to once for the life of the page.
// ---------------------------------------------------------------------------

let inboxStarted = false;
let inboxHandler: ((message: DeepLinkMessage) => void) | undefined;
let inboxWaiting: readonly DeepLinkMessage[] = [];

function listenForDeepLinks(handler: (message: DeepLinkMessage) => void): () => void {
  inboxHandler = handler;
  if (!inboxStarted) {
    inboxStarted = true;
    // Listen first, then take what waited: main sends a message itself only after the take.
    subscribeDeepLinks(receive);
    takeDeepLinks().then(
      (result) => {
        if (result.ok) {
          result.value.forEach(receive);
        } else {
          console.warn('[deep-link] the waiting links could not be read:', result.error);
        }
      },
      (error: unknown) => console.error('[deep-link] the waiting links could not be read:', error),
    );
  }
  const waiting = inboxWaiting;
  inboxWaiting = [];
  waiting.forEach(handler);
  return () => {
    if (inboxHandler === handler) {
      inboxHandler = undefined;
    }
  };
}

function receive(message: DeepLinkMessage): void {
  if (inboxHandler !== undefined) {
    inboxHandler(message);
    return;
  }
  inboxWaiting = [...inboxWaiting, message].slice(-INBOX_MAX);
}
