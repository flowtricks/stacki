// The one mapping from a page's rendering mode to its icon. Every place that shows SSG or SSR (the Page settings
// Rendering field, Settings > Hosting, the Pages panel and Studio's page list, the Sitemap's page tree) draws its
// icon through here, so the two modes look the same everywhere and a change of icon is one edit.
//
// Why these two: a page built once (SSG) is a static file on the host, so it keeps the page/file outline every page
// row already uses. A page built on each visit (SSR) is made the moment a visitor asks for it, so it takes Central's
// "zap" bolt (variant 6523:55358): on demand, live. Central's "server" outline was used before, but at 12px its two
// stacked bays read as a window or a card, not as "made for each visitor".
import type { ReactNode } from 'react';
import type { RenderingMode } from '../../shared/properties/pageRendering';
import { assert } from '../../shared/core/assert';
import { BuildOnVisitIcon, FileIcon } from './Icons';

/**
 * The mode a page's icon shows. Anything that is not exactly "server" (a page built once, a mode set in code that
 * Stacki cannot read, an absent or malformed value) draws the static page icon: building once is Astro's default,
 * and a page never claims to be built on each visit unless the scan says so.
 */
export function renderingModeLook(mode: unknown): RenderingMode {
  return mode === 'server' ? 'server' : 'static';
}

/** The icon of a rendering mode at a size in pixels (rounded up to Central's sizes by the icon itself). */
export function renderingModeIcon(mode: unknown, size: number): ReactNode {
  assert(Number.isFinite(size), 'Rendering icon size is finite');
  assert(size > 0, 'Rendering icon size is positive');
  const look = renderingModeLook(mode);
  switch (look) {
    case 'static':
      return <FileIcon size={size} />;
    case 'server':
      return <BuildOnVisitIcon size={size} />;
    default: {
      const exhaustive: never = look;
      return exhaustive;
    }
  }
}
