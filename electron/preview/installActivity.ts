// Stacki's own package installs, told to the app while they run (`dev:projectChange` with `install`), so the
// preview is never restarted halfway through one: the install's files land over minutes, and a server started in
// the middle loads half of them. Installs Stacki did not start are seen through node_modules (restartWatcher.ts).
//
// Module state, because main has one app window and every install path (the project's first install, the sitemap
// setup, the EmDash setup) reaches here without a host to hand. Main names the listener once, at startup.
import { assert } from '../../shared/core/assert';
import type { DevProjectChange } from '../../shared/ipc/devServerControl';

export const INSTALL_ACTIVITY_LIMITS = {
  /** Installs at once: each is a package manager run, and the app never starts more than a couple. */
  runningMax: 8,
} as const satisfies Record<string, number>;

type Listener = (change: DevProjectChange) => void;

let listener: Listener = () => undefined;
let running = 0;

/** Where install notices go: main's `send`, set once the window exists. */
export function setInstallActivityListener(next: Listener): void {
  listener = next;
}

/** The installs running now. */
export function installsRunning(): number {
  return running;
}

/** Runs `work`, a package install, with the app told it began and, whatever happens, that it ended. */
export async function trackInstall<T>(work: () => Promise<T>): Promise<T> {
  assert(running < INSTALL_ACTIVITY_LIMITS.runningMax, 'trackInstall: installs at once are bounded');
  running += 1;
  listener({ kind: 'install', state: 'begun' });
  try {
    return await work();
  } finally {
    running -= 1;
    assert(running >= 0, 'trackInstall: every end follows its beginning');
    listener({ kind: 'install', state: 'ended' });
  }
}
