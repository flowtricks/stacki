// Each scanned page's rendering, read from the source text the scan already holds, so the Pages panel can mark the
// pages built on each visit without another read. Desktop's scan and Studio's project scan both call this.
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { ProjectRendering } from '../../../shared/properties/pageRendering';
import type { ScanPage } from '../../../shared/properties/projectScan';
import { hasStaticPaths, pageRenderingOf } from './pagePrerender';

/**
 * The pages with `rendering` (and, for a page with `[name]` in its address, `staticPaths`) added. A Markdown page
 * takes the project's mode; a page whose text is not among `sources` is left as it was.
 */
export function withPageRendering(
  pages: readonly ScanPage[],
  sources: readonly { readonly file: string; readonly text: string }[],
  project: ProjectRendering,
): readonly ScanPage[] {
  const textOf = new Map(sources.map(({ file, text }) => [path.resolve(file), text]));
  assert(textOf.size <= sources.length, 'Page rendering: sources are indexed once each');
  const out = pages.map((page): ScanPage => {
    if (!page.path.toLowerCase().endsWith('.astro')) {
      return { ...page, rendering: pageRenderingOf('', project) };
    }
    const text = textOf.get(path.resolve(page.path));
    if (text === undefined) {
      return page;
    }
    const rendering = pageRenderingOf(text, project);
    return page.name.includes('[') ? { ...page, rendering, staticPaths: hasStaticPaths(text) } : { ...page, rendering };
  });
  assert(out.length === pages.length, 'Page rendering: every page is kept');
  return out;
}
