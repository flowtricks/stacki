// Pointing an import at another file: only its source string changes, in the quote it was written with, so every
// binding name and every use stays valid. The family check (an asset for an asset, a component for a component)
// is the host's picker's and is asserted again here, because the binding's uses were written for that kind.
import { assert } from '../../core/assert';
import { bareSpec, isAssetFile, isComponentFile, sameFamily } from './importGroup';
import type { FrontmatterInventory, ManagerPlan } from './managerTypes';

/** Specifiers longer than this are not paths a picker produces. */
const SPEC_CHARS_MAX = 1024;

/** Rewrites import `order`'s source to `spec`. */
export function planSwitchSource(inventory: FrontmatterInventory, order: number, spec: string): ManagerPlan {
  const entry = inventory.imports[order];
  if (entry === undefined) {
    return { ok: false, problem: { code: 'not-found' } };
  }
  assert(entry.order === order, 'An import is listed at its own order');
  if (spec === entry.spec) {
    return { ok: false, problem: { code: 'same-source' } };
  }
  if (spec === '' || spec.length > SPEC_CHARS_MAX || /["'\n\r\\]/.test(spec)) {
    return { ok: false, problem: { code: 'not-an-asset', path: spec } };
  }
  if (entry.group === 'asset' && !isAssetFile(spec)) {
    return { ok: false, problem: { code: 'not-an-asset', path: spec } };
  }
  if (entry.group === 'component' && !isComponentFile(bareSpec(spec))) {
    return { ok: false, problem: { code: 'not-an-asset', path: spec } };
  }
  if (entry.group !== 'package' && entry.group !== 'astro' && !sameFamily(entry.spec, bareSpec(spec))) {
    return { ok: false, problem: { code: 'not-an-asset', path: spec } };
  }
  return { ok: true, changes: [{ from: entry.specSpan.from, to: entry.specSpan.to, text: `${entry.quote}${spec}${entry.quote}` }] };
}
