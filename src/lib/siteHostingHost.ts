// What a host gives the Site settings screen's Hosting rows (shared/properties/siteHosting.ts): the review of a hosting
// change and its write, and the "Add a server adapter" dialog the Page settings dialog uses, drawn by the host
// because the two screens are separate features. A host that cannot change hosting (one that installs no packages)
// says why, and the rows show that reason as their tip instead of a control that would fail.
import type { ReactNode } from 'react';
import type { Result } from '../../shared/core/result';
import type { Described } from '../../shared/properties/i18n/messageRef';
import type { HostingApplied, HostingApplyRequest, HostingChange, HostingFacts, HostingPlan } from '../../shared/properties/siteHosting';

export interface SiteHostingHost {
  /** Why hosting is shown but not changed here; undefined where it can be changed. */
  readonly unavailable: Described | undefined;
  readonly facts: () => Promise<Result<HostingFacts>>;
  readonly plan: (change: HostingChange) => Promise<Result<HostingPlan>>;
  /** Installs, writes and records the one undo step; the host says it is done. */
  readonly apply: (request: HostingApplyRequest) => Promise<Result<HostingApplied>>;
  /**
   * "Add a server adapter", for choosing "Build on each visit" in a site with no adapter: confirming adds the adapter
   * and makes each visit the site's mode as one step; `close` is called either way.
   */
  readonly addServerAdapter: (close: () => void) => ReactNode;
}
