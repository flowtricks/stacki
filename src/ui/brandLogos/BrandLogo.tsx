// A 20px rounded tile holding a brand mark (an <img> of the vendored path, decorative: the name is beside it) or, for
// a product with no mark, a Central icon; both on the one dark tile (src/ui/logoTile.ts), so rows align either way.
// Every screen that draws a brand mark draws it here; each screen keeps its own mapping from what it lists to a look
// (src/features/robots/crawlerLogos.ts, src/features/packages/packageLogoTable.ts).
import type { ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { logoFillOf } from '../logoTile';
import { BRAND_LOGO_PATHS } from './brandLogoPaths';
import { BRAND_LOGO_GRADIENTS, BRAND_LOGO_VIEW_BOX_DEFAULT, BRAND_LOGO_VIEW_BOXES, BRAND_LOGOS, type BrandSlug } from './brandLogoTable';
import './brandLogo.css';

/** What a tile shows: a brand's mark, or a Central icon where there is none (`name` is its `data-logo`). */
export type BrandLook = { readonly kind: 'mark'; readonly slug: BrandSlug } | { readonly kind: 'icon'; readonly icon: ReactNode; readonly name: string };

const URLS = new Map<BrandSlug, string>();

/** A view box is four plain numbers, square: a mark is drawn into a square tile. */
const VIEW_BOX = /^-?[0-9.]+ -?[0-9.]+ ([0-9.]+) ([0-9.]+)$/;

/**
 * A mark's image address, made once per mark: one title-less path in the colour the tile rule picks (logoTile.ts), or,
 * for a gradient mark, in its gradient with each stop in the colour the same rule picks for it.
 */
export function brandLogoUrl(slug: BrandSlug): string {
  const known = URLS.get(slug);
  if (known !== undefined) {
    return known;
  }
  const path = BRAND_LOGO_PATHS[slug];
  assert(path.length > 0, 'brandLogoUrl: a mark has a path');
  assert(/^[-0-9.,a-zA-Z ]+$/.test(path), 'brandLogoUrl: a path is path data only');
  const box = BRAND_LOGO_VIEW_BOXES[slug] ?? BRAND_LOGO_VIEW_BOX_DEFAULT;
  const sides = VIEW_BOX.exec(box);
  assert(sides !== null, 'brandLogoUrl: a view box is four numbers');
  assert(sides[1] === sides[2], 'brandLogoUrl: a view box is square');
  const gradient = BRAND_LOGO_GRADIENTS[slug];
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" fill="#${logoFillOf(BRAND_LOGOS[slug].hex)}"><path d="${path}"/></svg>`;
  if (gradient !== undefined) {
    const [start, end] = gradient.stops;
    assert([gradient.x1, gradient.y1, gradient.x2, gradient.y2].every(Number.isFinite), 'brandLogoUrl: a gradient has finite ends');
    // The id lives only inside this image's own document, so two marks never share it.
    svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" ` +
      `x1="${gradient.x1}" y1="${gradient.y1}" x2="${gradient.x2}" y2="${gradient.y2}">` +
      `<stop offset="0" stop-color="#${logoFillOf(start)}"/><stop offset="1" stop-color="#${logoFillOf(end)}"/></linearGradient></defs>` +
      `<path fill="url(#g)" d="${path}"/></svg>`;
  }
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  URLS.set(slug, url);
  return url;
}

export function BrandLogo({ look }: { readonly look: BrandLook }) {
  switch (look.kind) {
    case 'mark':
      return (
        <span className="brand-logo" data-logo={look.slug} aria-hidden="true">
          <img src={brandLogoUrl(look.slug)} alt="" width={13} height={13} draggable={false} />
        </span>
      );
    case 'icon':
      return (
        <span className="brand-logo" data-logo={look.name} aria-hidden="true">
          {look.icon}
        </span>
      );
    default: {
      const exhaustive: never = look;
      return exhaustive;
    }
  }
}
