// English `configServer` strings: the Config screen's words for the "Server and preview", "Security" and
// "Environment variables" options (shared/properties/configOptions/curatedServer.ts). Alphabetical.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'configServer.actionBodySize': 'Largest form or action request',
  'configServer.actionBodySizeHelp': 'The most data, in bytes, a form or action may send to a page made on request. The default is 1 MB.',
  'configServer.allowedDomains': 'Allowed forwarding hosts',
  'configServer.allowedDomainsHelp': 'Hosts a proxy in front of your site may name when it forwards requests. Written as code.',
  'configServer.allowedHosts': 'Allowed preview addresses',
  'configServer.allowedHostsHelp': 'Other names the preview may be opened by, like mysite.test. Needed when a tunnel or proxy forwards to it.',
  'configServer.csp': 'Content Security Policy',
  'configServer.cspHelp': 'Adds a policy that tells browsers which scripts and styles may run. Detailed policies are written as code.',
  'configServer.envSchemaHelp': 'The environment variables your site expects, by name. Their types and values stay in code and .env files.',
  'configServer.headers': 'Preview headers',
  'configServer.headersHelp': 'Extra HTTP headers the preview sends with each page. Written as code.',
  'configServer.islandBodySize': 'Largest server island request',
  'configServer.islandBodySizeHelp': 'The most data, in bytes, a server island may send back. The default is 1 MB.',
  'configServer.open': 'Open a browser tab',
  'configServer.openHelp': 'Opens your browser when Astro’s own server starts. Stacki’s preview doesn’t need it.',
  'configServer.toolbarPlacement': 'Toolbar position',
  'configServer.toolbarPlacement.center': 'Bottom center',
  'configServer.toolbarPlacement.left': 'Bottom left',
  'configServer.toolbarPlacement.right': 'Bottom right',
  'configServer.toolbarPlacementHelp': 'Where Astro’s toolbar sits in the preview.',
  'configServer.validateSecrets': 'Check secrets on start',
  'configServer.validateSecretsHelp': 'Checks that secret variables are present when the site starts, not only when a page uses them.',
} as const satisfies CatalogOf<`configServer.${string}`>;

export type MessageKey = keyof typeof messages;
