// What a host (Desktop or Studio) gives the Page settings dialog's Rendering section: the project's rendering as its
// scan read it, and the writes it can make. Host-agnostic, like the dialog: a host that cannot add an adapter says
// why, and the dialog shows that reason instead of a button that would fail.
import type { ReactNode } from 'react';
import type { Result } from '../../../../shared/core/result';
import type { AdapterPlan, AdapterPlanFile } from '../../../../shared/properties/adapterPlan';
import type { ProjectRendering, RenderingAdapter, RenderingMode } from '../../../../shared/properties/pageRendering';
import type { Described } from '../../../../shared/properties/i18n/messageRef';

export interface PageRenderingHost {
  readonly project: ProjectRendering;
  /** Writes the page's mode as one undo step; the host rescans and says it is done. */
  readonly set: (mode: RenderingMode) => Promise<Result<void>>;
  /**
   * The adapter review for `adapter`, or for the site's host when undefined. Undefined where the host cannot add a
   * package (`adapterUnavailable` says why).
   */
  readonly planAdapter: ((adapter: RenderingAdapter | undefined) => Promise<Result<AdapterPlan>>) | undefined;
  /** Installs the adapter, then writes the reviewed files and the page's mode as one undo step. */
  readonly addAdapter: (adapter: RenderingAdapter) => Promise<Result<void>>;
  readonly adapterUnavailable: Described | undefined;
  /** One reviewed file as a highlighted diff: the host draws it with the diff its other reviews use. */
  readonly drawDiff: (file: AdapterPlanFile) => ReactNode;
}
