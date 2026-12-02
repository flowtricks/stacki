// Whether this person has seen the one-time notice before Stacki first asks the npm registry (updates and search) or
// npm's security service, on any project: remembered per person in this app's local storage, as the Fonts screen
// remembers its Fontsource notice (src/features/fonts/fontsMemory.ts). The host still keeps its own per-project
// record, which the screen sets quietly once the person has seen the notice; a project file can never give either.
import type { OnlineCheck } from '../../../shared/properties/packages/packagesContract';

const KEYS: Readonly<Record<OnlineCheck, string>> = {
  updates: 'stacki.packages.registryNotice',
  security: 'stacki.packages.securityNotice',
};

export function hasSeenRegistryNotice(check: OnlineCheck): boolean {
  try {
    return window.localStorage.getItem(KEYS[check]) === 'yes';
  } catch {
    return false; // Storage is blocked: the notice is shown again, which is the safe side.
  }
}

export function rememberRegistryNotice(check: OnlineCheck): void {
  try {
    window.localStorage.setItem(KEYS[check], 'yes');
  } catch {
    // Storage is blocked: the notice is shown again next time.
  }
}
