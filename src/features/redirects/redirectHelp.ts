// Every control on the Redirects screen and in its windows, with the help a designer gets for it: a "?" tip in plain
// words where the control stands for an idea they may not know (permanent or temporary, patterns, query strings,
// order), or the reason it needs none. Each control carries `data-control` with its name here, and the screen test
// (test/renderer/redirects/redirectsPanel.test.js) refuses one without a name, or a name with help but no "?" drawn.
// A record over the union, so a new control is a compile error until it is placed in one column or the other.
import type { MessageKey } from '../../lib/i18n/localeContext';

export const REDIRECT_CONTROLS = [
  'lead',
  'search',
  'add',
  'menu',
  'code',
  'order',
  'row',
  'row-from',
  'row-to',
  'row-edit',
  'row-remove',
  'row-problem',
  'row-lock',
  'row-temporary',
  'forwarding',
  'look-only',
  'saved-in',
  'empty-add',
  'dialog-from',
  'dialog-from-pick',
  'dialog-query',
  'dialog-to-kind',
  'dialog-page',
  'dialog-to',
  'dialog-status',
  'dialog-issue',
  'dialog-cancel',
  'dialog-save',
  'import-paste',
  'import-row',
  'import-cancel',
  'import-add',
  'test-address',
  'test-code',
  'other-open',
] as const;
export type RedirectControl = (typeof REDIRECT_CONTROLS)[number];

export type RedirectControlHelp =
  /** A "?" beside it explains the idea. */
  | { readonly kind: 'help'; readonly text: MessageKey }
  /** A tip on the control itself carries its words (a problem, a lock, the full address and, for a pattern, what it means). */
  | { readonly kind: 'tip' }
  /** Nothing to explain, and why. */
  | { readonly kind: 'self'; readonly reason: string };

export const REDIRECT_CONTROL_HELP: Readonly<Record<RedirectControl, RedirectControlHelp>> = {
  lead: { kind: 'help', text: 'redirects.leadHelp' },
  search: { kind: 'self', reason: 'A search field: what is typed narrows the list, and its placeholder says so.' },
  add: { kind: 'self', reason: 'The label says what it does; the window it opens explains each field.' },
  menu: { kind: 'self', reason: 'Each row of the menu names its action.' },
  code: { kind: 'self', reason: 'The app-wide {} switch: it shows the list as its file, the same on every settings screen.' },
  order: { kind: 'help', text: 'redirects.orderHelp' },
  row: { kind: 'self', reason: 'A row reads as its old and new address; the arrow between them says which way visitors go.' },
  'row-from': { kind: 'tip' },
  'row-to': { kind: 'tip' },
  'row-edit': { kind: 'self', reason: 'Its tooltip says Edit; the window it opens explains each field.' },
  'row-remove': { kind: 'self', reason: 'Its tooltip says Remove, and the toast after it offers Undo.' },
  'row-problem': { kind: 'tip' },
  'row-lock': { kind: 'tip' },
  'row-temporary': { kind: 'tip' },
  forwarding: { kind: 'tip' },
  'look-only': { kind: 'tip' },
  'saved-in': { kind: 'tip' },
  'empty-add': { kind: 'self', reason: 'The empty state’s one action, under a sentence saying what redirects are for.' },
  'dialog-from': { kind: 'help', text: 'redirects.dialog.fromHelp' },
  'dialog-query': { kind: 'help', text: 'redirects.dialog.queryHelp' },
  'dialog-to-kind': { kind: 'help', text: 'redirects.dialog.toHelp' },
  'dialog-page': { kind: 'self', reason: 'The page chooser: its rows are the site’s pages, searched by name.' },
  'dialog-from-pick': {
    kind: 'self',
    reason: 'A menu of the site\'s pages and folders, or Custom... for any other old address; the From label\'s "?" explains the address.',
  },
  'dialog-to': { kind: 'self', reason: 'Explained by the New address label’s tip just above it.' },
  'dialog-status': { kind: 'help', text: 'redirects.dialog.statusHelp' },
  'dialog-issue': { kind: 'tip' },
  'dialog-cancel': { kind: 'self', reason: 'Closes the window and writes nothing.' },
  'dialog-save': { kind: 'self', reason: 'Writes the redirect; the toast after it offers Undo.' },
  'import-paste': { kind: 'help', text: 'redirects.import.pasteHelp' },
  'import-row': { kind: 'tip' },
  'import-cancel': { kind: 'self', reason: 'Closes the window and writes nothing.' },
  'import-add': { kind: 'self', reason: 'Its label counts what it adds; the toast after it offers Undo.' },
  'test-address': { kind: 'help', text: 'redirects.test.addressHelp' },
  'test-code': { kind: 'help', text: 'redirects.test.codeHelp' },
  'other-open': { kind: 'self', reason: 'Its label says it opens the file as code.' },
};
