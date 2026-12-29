// The question "Your site was already broken before this change. Keep it anyway?" while it is open. It is asked only
// after everything has been put back, so an open question never leaves a site half changed: closing the window, quitting
// or switching to another project needs no clean-up, and the change is simply not made. What is kept here is what it
// takes to make the change again. It lives in memory only; after a restart the site is as it was, with no question.
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import type { PlannedChange } from './packageChange';
import type { InstallerContext, Snapshot } from './packageInstaller';

export interface KeepOffer {
  readonly token: string;
  readonly planned: PlannedChange;
  /** The package files as they were put back: the change is made again only while they still read so. */
  readonly before: Snapshot;
  readonly installer: Omit<InstallerContext, 'onLog'>;
}

/** Projects with an open question, the oldest dropped past it; as many as PackageJobs keeps finished runs for. */
const OFFERS_MAX = 16;

export class KeepOffers {
  private readonly offers = new Map<string, KeepOffer>();

  /** Opens the question for a project, in place of an earlier one. */
  open(offer: Omit<KeepOffer, 'token'>): string {
    const token = randomUUID();
    const { root } = offer.installer;
    this.offers.delete(root);
    this.offers.set(root, { ...offer, token });
    for (const oldest of this.offers.keys()) {
      if (this.offers.size <= OFFERS_MAX) {
        break;
      }
      this.offers.delete(oldest);
    }
    assert(this.offers.get(root)?.token === token, 'The newest question stays open');
    return token;
  }

  get(root: string): KeepOffer | undefined {
    return this.offers.get(root);
  }

  close(root: string): void {
    this.offers.delete(root);
  }
}
