// The page files that make many pages (`[slug].astro`), with what can be told about them without a build: the
// content collection their code names plainly, how many entries it has, and — while the project's preview runs —
// the exact paths, from the preview's own `/__avb/paths` route (electron/preview/markerConfig.ts), which runs the
// page's getStaticPaths the way the canvas's data picker already does. Nothing here runs project code itself.
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import type { GeneratedRoute } from '../../../shared/properties/seo/seoGenerated';
import { fillRoute } from '../../../shared/properties/seo/sitemap/sitemapRoutes';
import { toArray, toRecord } from '../../../shared/core/record';
import { projectText, walkProject } from './seoFiles';
import { readPreviewText, type PreviewAsk } from './previewText';
import type { SiteModel } from './siteModel';

const COLLECTION_CALL = /\bget(?:Collection|Entries|Entry)\(\s*['"`]([\w-]{1,64})['"`]/;
const ENTRY_FILE = /\.(?:md|mdx|mdoc|markdown|json|ya?ml|toml)$/i;

/** The collection a page file reads, when its code names one in a plain string. */
export function collectionOf(source: string): string | undefined {
  return COLLECTION_CALL.exec(source)?.[1];
}

// Entries of a collection kept as files in the usual folder; undefined when there is no such folder.
function collectionSize(model: SiteModel, name: string): number | undefined {
  for (const folder of [`${model.sourceDirectory}/content/${name}`, `${model.sourceDirectory}/data/${name}`]) {
    const walk = walkProject(model.root, folder);
    const entries = walk.files.filter((file) => ENTRY_FILE.test(file) && !file.split('/').some((part) => part.startsWith('_')));
    if (entries.length > 0) {
      return Math.min(entries.length, SEO_LIMITS.collectionEntriesMax);
    }
  }
  return undefined;
}

/** The paths one page file makes, as the running preview lists them; undefined when it cannot say. */
export async function previewPaths(
  origin: string,
  route: { readonly file: string; readonly path: string },
  ask: PreviewAsk,
): Promise<readonly string[] | undefined> {
  const answer = await readPreviewText(origin, `/__avb/paths?p=${encodeURIComponent(route.file)}`, ask);
  if (answer.kind !== 'text') {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(answer.text);
  } catch {
    return undefined;
  }
  const body = toRecord(parsed);
  const entries = toArray(body?.['entries']);
  if (body === undefined || entries === undefined || typeof body['error'] === 'string') {
    return undefined;
  }
  const paths = new Set<string>();
  for (const entry of entries.slice(0, SEO_LIMITS.routePathsMax)) {
    const params = toRecord(toRecord(entry)?.['params']);
    const filled = params === undefined ? undefined : fillRoute(route.path, params);
    if (filled !== undefined) {
      paths.add(filled);
    }
  }
  return [...paths];
}

export async function readRoutes(
  model: SiteModel,
  preview: { readonly origin: string; readonly ask: PreviewAsk } | undefined,
): Promise<readonly GeneratedRoute[]> {
  const dynamic = model.pages.filter((page) => page.kind === 'dynamic').slice(0, SEO_LIMITS.routesMax);
  const routes: GeneratedRoute[] = [];
  for (const page of dynamic) {
    const source = projectText(model.root, page.file) ?? '';
    const collection = collectionOf(source);
    const paths = preview === undefined ? undefined : await previewPaths(preview.origin, page, preview.ask);
    const total = paths?.length ?? (collection === undefined ? undefined : collectionSize(model, collection));
    routes.push({ file: page.file, path: page.path, collection, paths, total });
  }
  return routes;
}

// A robots meta tag with noindex, a `noindex` attribute on a tag (a layout's prop), or `noindex: true` in frontmatter.
const NOINDEX = [
  /<meta[^>]*name\s*=\s*["']robots["'][^>]*content\s*=\s*["'][^"']*noindex/i,
  /<[A-Za-z][\w.-]*\s[^>]*?\bnoindex(?:\s*=\s*(?:\{\s*true\s*\}|["']true["']))?(?=[\s/>])/,
  /^noindex:\s*true\s*$/m,
] as const;

/** Paths of static pages whose own file asks search engines not to index them. A layout that decides it is not seen. */
export function noindexPages(model: SiteModel): readonly string[] {
  return model.pages
    .filter((page) => {
      if (page.kind !== 'page') {
        return false;
      }
      const source = projectText(model.root, page.file) ?? '';
      return NOINDEX.some((pattern) => pattern.test(source));
    })
    .map((page) => page.path);
}
