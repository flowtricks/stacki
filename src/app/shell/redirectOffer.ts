// After a page is renamed or deleted in Page settings, a small offer to add a redirect from its old address, so
// links from other sites, bookmarks and search results keep landing somewhere. It is a toast with one action,
// never a step in the way: ignoring it changes nothing. The action opens Settings > Redirects with the addresses
// filled in (src/lib/redirectDraft.ts), where the person reviews and saves it like any other redirect.
// A rename always offers (outside links still use the old address); a deletion offers only when links point at the
// page. Dynamic routes (`[slug]`) are left alone: one redirect cannot stand for all their addresses.
import type { PageSettingsApplied, PageSettingsRequest } from '../../../shared/properties/pageSettings';
import { pageURLPath } from '../../../shared/properties/pageRename';
import type { Translator } from '../../lib/i18n/localeContext';
import { offerRedirectDraft, type RedirectDraft } from '../../lib/redirectDraft';
import { requestSettingsSection } from '../../lib/settingsSections';
import { reportActionToast } from '../../ui/errorNotices';

/** The redirect a finished page change suggests, or undefined when it suggests none. */
export function redirectFor(request: PageSettingsRequest, applied: Pick<PageSettingsApplied, 'summary'>): RedirectDraft | undefined {
  switch (request.kind) {
    case 'rename': {
      const from = pageURLPath(request.from);
      const to = pageURLPath(request.to);
      return from === to || from.includes('[') || to.includes('[') ? undefined : { from, to };
    }
    case 'remove': {
      const from = pageURLPath(request.page);
      return applied.summary.links === 0 || from.includes('[') || from === '/' ? undefined : { from, to: undefined };
    }
    case 'home':
    case 'duplicate':
      return undefined;
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

export function offerRedirect(draft: RedirectDraft, translate: Translator, openRedirects: () => void): void {
  const message =
    draft.to === undefined
      ? translate('redirects.offer.deleted', { from: draft.from })
      : translate('redirects.offer.renamed', { from: draft.from, to: draft.to });
  reportActionToast(message, 'info', [
    {
      label: translate('redirects.offer.action'),
      run: () => {
        offerRedirectDraft(draft);
        requestSettingsSection('redirects');
        openRedirects();
      },
    },
  ]);
}
