import path from 'node:path';
import { aliasMap } from '../../../vendor/stacki/electron/content/cmsRefs';
import { resolvePageTitles, scanPageTitleSource } from '../../../vendor/stacki/electron/properties/pageTitles';
import { hasStaticPaths, pageRenderingOf } from '../../../vendor/stacki/electron/project/rendering/pagePrerender';
import type { PageRendering, ProjectRendering } from '../../../vendor/stacki/shared/properties/pageRendering';
import { batchedRead } from '../../shared/batchedRead';
import { readScanSource } from './projectServer';

interface PageSummary {
  readonly title: ReturnType<typeof scanPageTitleSource>;
  readonly rendering: PageRendering;
  readonly staticPaths: boolean;
}

// Each page's display title and how it is built (shared/properties/pageRendering.ts), as Desktop's scan reads them.
export async function projectPageTitles(root: string, files: readonly string[], rendering: ProjectRendering) {
  // Parse one bounded batch at a time and retain only summaries, not all project source bytes.
  const summaries = await batchedRead(
    files.filter((file) => file.endsWith('.astro')),
    async (file) => {
      const text = await readScanSource(root, file);
      const summary: PageSummary = { title: scanPageTitleSource(text), rendering: pageRenderingOf(text, rendering), staticPaths: hasStaticPaths(text) };
      return [path.resolve(root, file), summary] as const;
    },
  );
  const sources = new Map(summaries);
  const pages = files
    .filter((file) => /^src\/pages\/.+\.astro$/.test(file))
    .map((file) => ({
      path: path.resolve(root, file),
      name: file.slice('src/pages/'.length),
      route:
        '/' +
        file
          .slice('src/pages/'.length)
          .replace(/\.astro$/, '')
          .replace(/(^|\/)index$/, ''),
    }));
  return resolvePageTitles(pages, aliasMap(root), (file) => sources.get(file)?.title).map((page) => {
    const summary = sources.get(page.path);
    const built = summary === undefined ? {} : { rendering: summary.rendering, ...(page.name.includes('[') ? { staticPaths: summary.staticPaths } : {}) };
    return { ...page, ...built, path: path.relative(root, page.path).split(path.sep).join('/') };
  });
}
