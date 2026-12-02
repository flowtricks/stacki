// Each source kind's own header controls for its read-only table, registered by the kind's module when the CMS panel
// loads (addSource/registeredSteps.ts), so the table's header (SourceStatus.tsx) names no kind. A leaf module: it
// imports no component, so registering at load time never waits on one that is still loading.
import type { ComponentType } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { CmsSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import type { RefreshTarget } from './sourceRefresh';

/** A kind's own header controls in place of the plain Refresh (each web kind's, web/WebSourceTools.tsx). */
export type SourceTools = ComponentType<{ readonly refresh: RefreshTarget }>;

const kindTools = new Map<CmsSourceKind, SourceTools>();

export function registerSourceTools(kind: CmsSourceKind, tools: SourceTools): void {
  assert(!kindTools.has(kind), `A source kind registers its header controls once: ${kind}`);
  kindTools.set(kind, tools);
}

/** The kind's registered header controls; undefined for a kind that draws the plain Refresh. */
export function sourceToolsOf(kind: CmsSourceKind): SourceTools | undefined {
  return kindTools.get(kind);
}
