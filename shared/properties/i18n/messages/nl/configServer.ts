// Dutch `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Grootste formulier- of actieverzoek',
  'configServer.actionBodySizeHelp':
    'De meeste gegevens, in bytes, die een formulier of actie naar een op aanvraag gemaakte pagina mag sturen. De standaard is 1 MB.',
  'configServer.allowedDomains': 'Toegestane doorstuurhosts',
  'configServer.allowedDomainsHelp': 'Hosts die een proxy voor je site mag noemen als hij verzoeken doorstuurt. Als code geschreven.',
  'configServer.allowedHosts': 'Toegestane voorbeeldadressen',
  'configServer.allowedHostsHelp': 'Andere namen waarmee het voorbeeld geopend mag worden, zoals mysite.test. Nodig als een tunnel of proxy ernaar doorstuurt.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'Voegt een beleid toe dat browsers vertelt welke scripts en stijlen mogen draaien. Uitgebreide beleidsregels schrijf je als code.',
  'configServer.envSchemaHelp': 'De omgevingsvariabelen die je site verwacht, op naam. Hun typen en waarden blijven in code en .env-bestanden.',
  'configServer.headers': 'Voorbeeldheaders',
  'configServer.headersHelp': 'Extra HTTP-headers die het voorbeeld met elke pagina meestuurt. Als code geschreven.',
  'configServer.islandBodySize': 'Grootste server-island-verzoek',
  'configServer.islandBodySizeHelp': 'De meeste gegevens, in bytes, die een server island mag terugsturen. De standaard is 1 MB.',
  'configServer.open': 'Een browsertab openen',
  'configServer.openHelp': 'Opent je browser als de eigen server van Astro start. Het voorbeeld van Stacki heeft dit niet nodig.',
  'configServer.toolbarPlacement': 'Positie van de werkbalk',
  'configServer.toolbarPlacement.center': 'Onder in het midden',
  'configServer.toolbarPlacement.left': 'Linksonder',
  'configServer.toolbarPlacement.right': 'Rechtsonder',
  'configServer.toolbarPlacementHelp': 'Waar de werkbalk van Astro in het voorbeeld staat.',
  'configServer.validateSecrets': 'Geheimen controleren bij start',
  'configServer.validateSecretsHelp': 'Controleert of geheime variabelen aanwezig zijn als de site start, niet pas als een pagina ze gebruikt.',
} as const satisfies CatalogOf<MessageKey>;
