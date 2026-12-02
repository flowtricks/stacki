// A 20px rounded tile holding a brand mark (an <img> of the vendored path, decorative: the name is beside it) or,
// for a product simple-icons has no mark for, a Central icon on the theme's quiet fill, so rows align either way.
import type { ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { BRAND_LOGO_PATHS } from './brandLogoPaths';
import { BRAND_LOGOS, type BrandSlug } from './brandLogoTable';
import './brandLogo.css';

/** What a tile shows: a brand's mark, or a Central icon where there is none. */
export type BrandLook = { readonly kind: 'mark'; readonly slug: BrandSlug } | { readonly kind: 'icon'; readonly icon: ReactNode; readonly name: string };

const URLS = new Map<BrandSlug, string>();

/** A mark's image address, made once per mark: one title-less path in its brand colour, as the vendored file has it. */
export function brandLogoUrl(slug: BrandSlug): string {
  const known = URLS.get(slug);
  if (known !== undefined) {
    return known;
  }
  const path = BRAND_LOGO_PATHS[slug];
  assert(path.length > 0, 'brandLogoUrl: a mark has a path');
  assert(/^[-0-9.,a-zA-Z ]+$/.test(path), 'brandLogoUrl: a path is path data only');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#${BRAND_LOGOS[slug].hex}"><path d="${path}"/></svg>`;
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  URLS.set(slug, url);
  return url;
}

export function BrandLogo({ look }: { readonly look: BrandLook }) {
  switch (look.kind) {
    case 'mark':
      return (
        <span className="brand-logo" data-tile={BRAND_LOGOS[look.slug].tile} data-logo={look.slug} aria-hidden="true">
          <img src={brandLogoUrl(look.slug)} alt="" width={13} height={13} draggable={false} />
        </span>
      );
    case 'icon':
      return (
        <span className="brand-logo" data-tile="theme" data-logo={look.name} aria-hidden="true">
          {look.icon}
        </span>
      );
    default: {
      const exhaustive: never = look;
      return exhaustive;
    }
  }
}
