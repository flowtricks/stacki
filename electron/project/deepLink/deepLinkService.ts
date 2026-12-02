// Every `stacki://` link the app receives, from arrival to the project opening. The flow, and the rule each step holds:
//
//   1. parse (shared/ipc/deepLink.ts): a bad link is a toast, and nothing else happens.
//   2. gate (deepLinkGate.ts): one link at a time, one waiting, a cooldown after Cancel.
//   3. plan (deepLinkPlan.ts): what Open would do, read without writing; an unknown host or a missing folder is a toast.
//   4. offer: the renderer's own confirmation dialog names it (DeepLinkHost.tsx). Main keeps what Open means; the
//      renderer only answers the offer's id.
//   5. answer: Cancel does nothing at all. Open clones (deepLinkClone.ts) or not, and returns the folder's answer as
//      "Open from folder" gives it; the screen opens it the way it opens any folder.
//
// A link never runs, installs or writes anything before the person says Open. What opening a project then does is
// what it always does in Stacki (docs/deep-links.md, "What Open does").
//
// Messages wait while no page listens (a cold start, a reload), as folders do (project/folderOpen.ts): the offer
// up now and the newest notice, no more. Nothing here logs a link: it may carry anything, so the log says only why.
import * as path from 'path';
import { assert } from '../../../shared/core/assert';
import { parseStackiLink, type StackiLink } from '../../../shared/ipc/deepLink';
import type { DeepLinkAnswer, DeepLinkMessage, DeepLinkNotice, DeepLinkOffer, DeepLinkOutcome } from '../../../shared/ipc/deepLinkChannel';
import type { FolderOpenChoice } from '../../../shared/ipc/folderOpen';
import { createDeepLinkGate, type GateNext } from './deepLinkGate';
import { planDeepLink, type DeepLinkPlan, type DeepLinkPlanSystem, type OfferTarget } from './deepLinkPlan';
import { cloneProject, type CloneTransport, type RunGit } from './deepLinkClone';
import { isPathDescendant } from '../../lib/platform';

/** Everything the service reaches outside itself. Main passes the real ones; the tests pass stand-ins and a spy. */
export interface DeepLinkSystem extends DeepLinkPlanSystem {
  readonly now: () => number;
  /** Sends a message to the page; only called while it listens. */
  readonly send: (message: DeepLinkMessage) => void;
  /** A link arrived: bring the window forward, or make one (macOS keeps running without). */
  readonly showWindow: () => void;
  readonly makeFolder: (target: string) => void;
  readonly realpath: (target: string) => string;
  readonly isDirectory: (target: string) => boolean;
  readonly runGit: RunGit;
  readonly transport: CloneTransport;
  readonly environment: () => NodeJS.ProcessEnv;
  readonly log: (message: string) => void;
}

export interface DeepLinkService {
  /** A link from the operating system: `open-url`, a launch argument or a second launch's argument. */
  readonly receive: (raw: string) => void;
  /** The page listens from now on: what waited for it. An offer still up is handed over again (a reload lost its dialog). */
  readonly take: () => readonly DeepLinkMessage[];
  /** The page is going away: hold messages until the next take. */
  readonly hold: () => void;
  readonly answer: (id: string, answer: DeepLinkAnswer) => Promise<DeepLinkOutcome>;
  /** Settles when the work started so far has finished: for tests and for an orderly quit. */
  readonly settled: () => Promise<void>;
}

type Active =
  | { readonly phase: 'planning' }
  | { readonly phase: 'offered'; readonly offer: DeepLinkOffer; readonly target: OfferTarget }
  | { readonly phase: 'opening'; readonly offer: DeepLinkOffer };

export function createDeepLinkService(system: DeepLinkSystem): DeepLinkService {
  const gate = createDeepLinkGate<StackiLink>();
  let listening = false;
  let active: Active | undefined;
  let heldNotice: DeepLinkNotice | undefined;
  let work: Promise<void> = Promise.resolve();

  const deliver = (message: DeepLinkMessage): void => {
    if (listening) {
      system.send(message);
      return;
    }
    if (message.kind === 'notice') {
      // Only the newest notice waits: a page that fired many bad links gets one toast, not a stack.
      heldNotice = message.notice;
    }
    // An offer waits in `active` and is handed over by `take`.
  };
  const notify = (notice: DeepLinkNotice): void => {
    system.log(`[deep-link] ${notice.kind}${notice.kind === 'rejected' ? `: ${notice.reason}` : ''}`);
    deliver({ kind: 'notice', notice });
  };

  const start = (link: StackiLink): void => {
    active = { phase: 'planning' };
    work = work.then(async () => {
      const unreadable: DeepLinkPlan = { kind: 'notice', notice: { kind: 'notProject' } };
      const plan = await planDeepLink(link, system).catch((error: unknown) => {
        system.log(`[deep-link] the link could not be looked into: ${error instanceof Error ? error.name : 'unknown'}`);
        return unreadable;
      });
      if (plan.kind === 'notice') {
        notify(plan.notice);
        finish('done');
        return;
      }
      active = { phase: 'offered', offer: plan.offer, target: plan.target };
      gate.offered(system.now());
      system.showWindow();
      deliver({ kind: 'offer', offer: plan.offer });
    });
  };

  const finish = (how: 'canceled' | 'done'): void => {
    active = undefined;
    const next: GateNext<StackiLink> = gate.finish(how, system.now());
    switch (next.kind) {
      case 'none':
        return;
      case 'cooldown':
        notify({ kind: 'cooldown' });
        return;
      case 'start':
        start(next.link);
        return;
      default: {
        const exhaustive: never = next;
        return exhaustive;
      }
    }
  };

  // Open does exactly what the offer described: the target was made with it, in the same plan.
  const open = async (target: OfferTarget): Promise<DeepLinkOutcome> => {
    switch (target.kind) {
      case 'open':
        return opened(await system.folderChoice(target.projectPath), target.page);
      case 'download':
        return download(target, system);
      default: {
        const exhaustive: never = target;
        return exhaustive;
      }
    }
  };

  return {
    receive: (raw) => {
      const parsed = parseStackiLink(raw);
      if (!parsed.ok) {
        notify({ kind: 'rejected', reason: parsed.error });
        system.showWindow();
        return;
      }
      const arrival = gate.arrive(canonicalKey(parsed.value), parsed.value, system.now());
      switch (arrival.kind) {
        case 'start':
          // An offer left up too long was let go of by the gate; the page drops its dialog when the new one comes.
          start(parsed.value);
          return;
        case 'wait':
          notify(arrival.replaced ? { kind: 'replaced' } : { kind: 'queued' });
          return;
        case 'cooldown':
          notify({ kind: 'cooldown' });
          return;
        default: {
          const exhaustive: never = arrival;
          return exhaustive;
        }
      }
    },
    take: () => {
      listening = true;
      const messages: DeepLinkMessage[] = [];
      if (active?.phase === 'offered') {
        messages.push({ kind: 'offer', offer: active.offer });
      }
      if (heldNotice !== undefined) {
        messages.push({ kind: 'notice', notice: heldNotice });
        heldNotice = undefined;
      }
      assert(messages.length <= 2, 'DeepLinkService.take: one offer and one notice at most');
      return messages;
    },
    hold: () => {
      listening = false;
    },
    answer: async (id, answer) => {
      if (active?.phase !== 'offered' || active.offer.id !== id) {
        return { kind: 'stale' };
      }
      const { offer, target } = active;
      if (answer === 'cancel') {
        // Cancel does nothing: no process, no folder, no file. The cooldown is all it leaves behind.
        finish('canceled');
        return { kind: 'canceled' };
      }
      assert(answer === 'open', 'DeepLinkService.answer: open or cancel');
      active = { phase: 'opening', offer };
      try {
        return await open(target);
      } finally {
        finish('done');
      }
    },
    settled: async () => {
      // A plan may start another plan as it finishes; each turn of this loop waits for the work queued so far.
      for (let round = 0; round < 8; round++) {
        const current = work;
        await current;
        if (current === work) {
          return;
        }
      }
    },
  };
}

async function download(target: Extract<OfferTarget, { readonly kind: 'download' }>, system: DeepLinkSystem): Promise<DeepLinkOutcome> {
  assert(path.isAbsolute(target.destination), 'download: an absolute destination');
  const root = path.dirname(target.destination);
  // The default projects folder is made only now, after Open; the project's own folder is made by the clone.
  system.makeFolder(root);
  if (system.exists(target.destination)) {
    return { kind: 'failed', reason: 'destinationTaken' };
  }
  const failure = await cloneProject(
    { destination: target.destination, remote: target.remote, branch: target.branch, transport: system.transport, environment: system.environment() },
    system.runGit,
  );
  if (failure !== undefined) {
    return { kind: 'failed', reason: failure };
  }
  const clone = system.realpath(target.destination);
  let projectPath = clone;
  if (target.subfolder !== undefined) {
    const wanted = path.join(clone, ...target.subfolder.split('/'));
    if (!system.exists(wanted)) {
      return { kind: 'failed', reason: 'subfolderMissing' };
    }
    // A link inside the repository could point anywhere on the disk: the folder that opens is inside the download.
    const real = system.realpath(wanted);
    if (!isPathDescendant(clone, real)) {
      return { kind: 'failed', reason: 'subfolderMissing' };
    }
    if (!system.isDirectory(real)) {
      return { kind: 'failed', reason: 'subfolderMissing' };
    }
    projectPath = real;
  }
  return opened(await system.folderChoice(projectPath), target.page);
}

function opened(choice: FolderOpenChoice, page: OfferTarget['page']): DeepLinkOutcome {
  if (choice.kind === 'rejected') {
    return { kind: 'failed', reason: 'notProject' };
  }
  return page === undefined ? { kind: 'opened', choice } : { kind: 'opened', choice, page };
}

// The same link written two ways (parameters in another order, other escaping) is one link for the cooldown.
function canonicalKey(link: StackiLink): string {
  const key = JSON.stringify(link);
  assert(key.length > 2, 'canonicalKey: a key with content');
  return key;
}
