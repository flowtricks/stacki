// English `safeFetch` strings: why Stacki could not fetch a link (shared/properties/safeFetch/fetchProblem.ts), the
// source of truth for every key beginning `safeFetch.` (docs/i18n.md). Alphabetical.
// Each key is a stable dotted name; the other locales hold exactly these keys, checked by the compiler and the parity test.
// None of them names the link: links can carry keys, and these sentences reach logs and toasts.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'safeFetch.badAddress': 'That isn’t a complete web address. Check the link and paste it again.',
  'safeFetch.badContentType.other': 'That link didn’t return the kind of data Stacki expected.',
  'safeFetch.badContentType.webPage': 'That link opens a web page, not a data file.',
  'safeFetch.badHeader': 'A key for this link has characters that can’t be sent. Check its value in Settings.',
  'safeFetch.badRedirect': 'That link sends Stacki somewhere it won’t follow. Use the final address instead.',
  'safeFetch.badResponse': 'That website sent a reply Stacki couldn’t read.',
  'safeFetch.blockedAddress': 'That link points to this computer or a private network, so Stacki won’t open it.',
  'safeFetch.blockedPort': 'Stacki only opens links on the standard secure port, or on a port above 1023.',
  'safeFetch.blockedScheme': 'Stacki only opens secure links that start with https://.',
  'safeFetch.busy': 'Stacki is fetching a lot at once. Try again in a moment.',
  'safeFetch.connectFailure': 'Couldn’t reach that website. Check the link, and that this computer is online.',
  'safeFetch.credentialsInAddress': 'Remove the user name and password from the link. Send a key as a header instead.',
  'safeFetch.dnsFailure': 'Stacki couldn’t find that website. Check the link for typos.',
  'safeFetch.httpStatus': 'That website answered with an error ({status}).',
  'safeFetch.rateLimited': 'Stacki asked that website too often. Try again in a moment.',
  'safeFetch.timeout': 'That website didn’t answer within {seconds} seconds.',
  'safeFetch.tlsFailure': 'That website’s security certificate couldn’t be checked, so Stacki didn’t open it.',
  'safeFetch.tooLarge': 'That reply is larger than {size}, which is more than Stacki reads.',
  'safeFetch.tooManyRedirects': 'That link redirects too many times.',
} as const satisfies CatalogOf<`safeFetch.${string}`>;

export type MessageKey = keyof typeof messages;
