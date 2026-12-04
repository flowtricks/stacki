// "Site and URLs" previews what its settings make of a page's address, so a designer sees the effect of the web
// address, the base path, the ending slash and the page files together before saving: `https://example.com/docs/about/`.
// The rule is Astro 7's, the same the review's examples use (electron/project/siteSettings/siteImpact.ts): a page
// address ends with `/` under `always`, or under `ignore` with folder output. Pure, from the dialog's drafted rows.
import { assert } from '../../../shared/core/assert';
import type { ConfigRowModel } from './configModel';

/** The page the preview names: one most sites have. */
export const PREVIEW_PAGE = 'about';

function textOf(rows: ReadonlyMap<string, ConfigRowModel>, id: string, fallback: string): string {
  const view = rows.get(id)?.view;
  return view?.state === 'value' && typeof view.value === 'string' ? view.value : fallback;
}

/** The about page's address as the drafted settings make it; undefined while code decides any of them. */
export function addressPreview(rows: ReadonlyMap<string, ConfigRowModel>): string | undefined {
  const ids = ['site', 'base', 'trailingSlash', 'build.format'];
  if (ids.some((id) => rows.get(id)?.view.state === 'code' || rows.get(id)?.view.state === 'unsupported')) {
    return undefined;
  }
  const site = textOf(rows, 'site', '').replace(/\/+$/, '');
  const base = textOf(rows, 'base', '/').replace(/^\/*/, '/').replace(/\/+$/, '');
  const trailing = textOf(rows, 'trailingSlash', 'ignore');
  const format = textOf(rows, 'build.format', 'directory');
  // File output names the page `about.html`, which never ends with a slash.
  const file = format === 'file';
  const slash = !file && (trailing === 'always' || (trailing === 'ignore' && format === 'directory'));
  const page = file ? `${PREVIEW_PAGE}.html` : PREVIEW_PAGE;
  const address = `${site}${base}/${page}${slash ? '/' : ''}`;
  assert(address.includes(PREVIEW_PAGE), 'The preview names its page');
  assert(!address.includes('//', site.length === 0 ? 0 : site.indexOf('//') + 2), 'The preview has no empty path segment');
  return address;
}

/**
 * The About page's address when "Page addresses" and "Ending slash" pull different ways, for a helper line under
 * "Page addresses": `/about.html` under "Always end with /" (a file name takes no slash), `/about` under "Never end
 * with /" with folders. Undefined when they agree, or code decides either.
 */
export function pageAddressNote(rows: ReadonlyMap<string, ConfigRowModel>): string | undefined {
  if (['trailingSlash', 'build.format'].some((id) => rows.get(id)?.view.state === 'code' || rows.get(id)?.view.state === 'unsupported')) {
    return undefined;
  }
  const trailing = textOf(rows, 'trailingSlash', 'ignore');
  const format = textOf(rows, 'build.format', 'directory');
  if (format === 'file' && trailing === 'always') {
    return `/${PREVIEW_PAGE}.html`;
  }
  if (format === 'directory' && trailing === 'never') {
    return `/${PREVIEW_PAGE}`;
  }
  return undefined;
}
