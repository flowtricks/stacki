// What a host gives the Site settings screen's Add-ons rows (shared/properties/siteIntegrations.ts): the add-ons read
// from astro.config without running it, the review of one edit and its write, and the way to an option's line in the
// code window, banded (src/lib/codeReveal.ts). Absent where the host offers none: the row then shows the add-ons' names and the way to Packages.
import type { Result } from '../../shared/core/result';
import type { CodeReveal } from './codeReveal';
import type { IntegrationApplied, IntegrationApplyRequest, IntegrationEdit, IntegrationPlan, IntegrationsView } from '../../shared/properties/siteIntegrations';

export interface SiteIntegrationsHost {
  readonly read: () => Promise<Result<IntegrationsView>>;
  readonly plan: (edit: IntegrationEdit) => Promise<Result<IntegrationPlan>>;
  /** Writes and records the one undo step; the host says it is done. */
  readonly apply: (request: IntegrationApplyRequest) => Promise<Result<IntegrationApplied>>;
  /** Opens the config in the code window at an add-on's or option's lines; undefined where the role has no code. */
  readonly openFile: ((file: string, at: CodeReveal) => void) | undefined;
}
