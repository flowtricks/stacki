// English `cmsSheet` strings: the "Google Sheet or CSV link" CMS source (its Add source step, Refresh, the sheet's
// menu, and why a link or a fetch was refused), the source of truth for every key beginning `cmsSheet.`
// (docs/i18n.md). Alphabetical. The other locales hold exactly these keys. None of them names the link itself: a
// link's query can carry a key, and these sentences reach logs and toasts.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'cmsSheet.desktopOnly': 'Sheets are fetched in Stacki Desktop. Open this site there to add or refresh one.',
  'cmsSheet.link.credentials': 'Take the user name and password out of the link. Only public links work here.',
  'cmsSheet.link.empty': 'Paste a link to a Google Sheet or a CSV file.',
  'cmsSheet.link.lookalike': 'That address only looks like Google Sheets. Copy the link from Share in Google Sheets.',
  'cmsSheet.link.notALink': 'That isn’t a complete web address. Check the link and paste it again.',
  'cmsSheet.link.notASheet': 'That’s a Google link, but not to a sheet. Open the sheet and copy its link.',
  'cmsSheet.link.notHttps': 'Only https:// links work here.',
  'cmsSheet.link.privateAddress': 'That link points at this computer or a private network. Only public links work here.',
  'cmsSheet.link.tooLong': 'That link is too long. Copy it again from Share in Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki doesn’t recognise this Google Sheets link. Copy it from Share in Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} hasn’t been fetched on this computer yet. Use Refresh.',
  'cmsSheet.menu.label': 'Sheet options',
  'cmsSheet.menu.openGoogle': 'Open in Google Sheets',
  'cmsSheet.menu.openLink': 'Open link',
  'cmsSheet.menu.replace': 'Replace link…',
  'cmsSheet.notASheet': '{collection} isn’t a sheet source Stacki added.',
  'cmsSheet.problem.movedAway': 'That link sends Stacki to another site, so Stacki doesn’t follow it.',
  'cmsSheet.problem.notFound': 'Google Sheets can’t find this sheet. Check the link.',
  'cmsSheet.problem.notShared': 'This sheet isn’t shared. Set it to ‘Anyone with the link can view’.',
  'cmsSheet.problem.webPage': 'That link opens a web page, not a CSV file.',
  'cmsSheet.refresh.desktopTip': 'Refresh this sheet in Stacki Desktop. Showing the copy saved in your site.',
  'cmsSheet.refresh.staleTag': 'Not updated',
  'cmsSheet.refresh.wait': 'Refreshed a moment ago. Try again in {seconds} s.',
  'cmsSheet.refusal.addresses': 'Some rows in this sheet have no page address, or share one. Fix them in the sheet, then load it again.',
  'cmsSheet.refusal.columnsChanged': 'This sheet’s columns don’t match. Load it again, or use a sheet with the same columns.',
  'cmsSheet.refusal.unreadable': 'This sheet couldn’t be read as a table.',
  'cmsSheet.replace.confirm': 'Replace link',
  'cmsSheet.replace.tip': 'The new link needs the same columns, so your pages keep showing the right values.',
  'cmsSheet.replace.title': 'Replace the link for {collection}',
  'cmsSheet.settings.columnsInSheet': 'This collection’s columns come from the sheet. Change them there, then refresh.',
  'cmsSheet.step.csvLink': 'CSV file on {host}',
  'cmsSheet.step.firstTab': 'First tab',
  'cmsSheet.step.googleSheet': 'Google Sheet',
  'cmsSheet.step.link': 'Link',
  'cmsSheet.step.linkPlaceholder': 'Paste a Google Sheets or CSV link',
  'cmsSheet.step.linkTip':
    'Share the sheet as ‘Anyone with the link can view’, or publish it to the web, then paste its link. Any public CSV link works too. Only public data: no sign-in, no keys.',
  'cmsSheet.step.load': 'Load',
  'cmsSheet.step.loadAgain': 'Load again',
  'cmsSheet.step.publishedSheet': 'Published Google Sheet',
  'cmsSheet.step.snapshot': 'Save a copy in the project',
  'cmsSheet.step.snapshotTip':
    'Keeps the rows in {file}, so your site still builds when the sheet can’t be reached. Stacki updates the copy each time it refreshes.',
  'cmsSheet.step.tab': 'Tab {tab}',
  'cmsSheet.step.tabTip': 'To use another tab, open it in Google Sheets and copy the link again.',
  'cmsSheet.undo.replace': 'Replace sheet link',
} as const satisfies CatalogOf<`cmsSheet.${string}`>;

export type MessageKey = keyof typeof messages;
