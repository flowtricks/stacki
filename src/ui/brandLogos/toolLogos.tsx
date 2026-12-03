// The marks of the tools a project is created and run with: its package manager and its code formatter, drawn on the
// app's one brand tile (BrandLogo.tsx) like every other brand mark, so the wizard's two fields and Settings read alike.
// "No formatter" has no brand, so it is Central's `block` icon on the same tile (docs/formatting.md, "Logos").
import { centralIcon } from '../central/CentralIcon';
import { block as centralBlock } from '../central/centralGeometry';
import { assert } from '../../../shared/core/assert';
import { FORMATTERS, type FormatterId } from '../../../shared/properties/formatting/formatterRegistry';
import type { PackageManager } from '../../../shared/properties/packageManager';
import { BrandLogo } from './BrandLogo';
import { isBrandSlug, type BrandSlug } from './brandLogoTable';

const BlockIcon = centralIcon(centralBlock, 12);

/** A formatter's mark; `none` is the "No formatter" icon. */
export function FormatterLogo({ formatter }: { readonly formatter: FormatterId | 'none' }) {
  if (formatter === 'none') {
    return <BrandLogo look={{ kind: 'icon', icon: <BlockIcon size={12} />, name: 'none' }} />;
  }
  return <BrandLogo look={{ kind: 'mark', slug: formatterSlug(formatter) }} />;
}

export function PackageManagerLogo({ manager }: { readonly manager: PackageManager }) {
  return <BrandLogo look={{ kind: 'mark', slug: manager }} />;
}

/** The registry's logo as a vendored mark; brandLogos.test holds every registry entry to one. */
export function formatterSlug(formatter: FormatterId): BrandSlug {
  const logo = FORMATTERS[formatter].logo;
  assert(isBrandSlug(logo), 'formatterSlug: every formatter names a vendored mark');
  return logo;
}
