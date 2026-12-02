// Sending a sitemap change, with a question first when it would leave the homepage or every page out.
import type { SitemapState } from '../../../shared/properties/seo/seoContract';
import type { SitemapEdit } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import type { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { confirmDialog } from '../../ui/ConfirmDialog';
import type { SeoEditor } from '../../ui/seo/useSeoEditor';
import type { ScanPage } from '../../../shared/properties/projectScan';
import type { PageFacts } from './sitemapFacts';
import { pathOf, type PageItem } from './sitemapTree';

export interface SitemapContext {
  readonly host: SeoHost;
  readonly editor: SeoEditor<SitemapState>;
  readonly state: SitemapState;
  /** What the Pages panel knows of each page, and how to show one there; none where the host has no scan. */
  readonly pages: { readonly facts: PageFacts; readonly open: ((page: ScanPage) => void) | undefined };
}

export function sendSitemap(context: SitemapContext, edit: SitemapEdit, shown?: (state: SitemapState) => SitemapState): Promise<boolean> {
  const { host, editor } = context;
  return editor.run((current) => host.change({ target: 'sitemap', revision: current.revision, file: editor.file, dryRun: false, edit }), shown);
}

/** True when the choice may go ahead: `leaving` are the pages it takes out of the list. */
export async function confirmLeavingOut(
  translate: ReturnType<typeof useTranslate>,
  context: { readonly base: string; readonly items: readonly PageItem[] },
  leaving: readonly PageItem[],
): Promise<boolean> {
  if (leaving.length === 0) {
    return true;
  }
  const gone = new Set(leaving.map((page) => page.url));
  const listed = context.items.filter((page) => page.kind === 'page' && page.listed === 'in');
  const everything = listed.every((page) => gone.has(page.url));
  const home = pathOf(context.base);
  if (!everything && !leaving.some((page) => page.path === home)) {
    return true;
  }
  const answer = await confirmDialog({
    title: translate(everything ? 'seo.sitemap.empty.title' : 'seo.sitemap.home.title'),
    body: translate(everything ? 'seo.sitemap.empty.body' : 'seo.sitemap.home.body'),
    confirmLabel: translate('seo.sitemap.leaveOut'),
    cancelLabel: translate('seo.cancel'),
    danger: true,
  });
  return answer === true;
}
