// German `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Größte Formular- oder Action-Anfrage',
  'configServer.actionBodySizeHelp':
    'Die meisten Daten in Bytes, die ein Formular oder eine Action an eine auf Anfrage erzeugte Seite senden darf. Standard ist 1 MB.',
  'configServer.allowedDomains': 'Erlaubte Weiterleitungs-Hosts',
  'configServer.allowedDomainsHelp': 'Hosts, die ein Proxy vor deiner Site beim Weiterleiten von Anfragen nennen darf. Als Code geschrieben.',
  'configServer.allowedHosts': 'Erlaubte Vorschau-Adressen',
  'configServer.allowedHostsHelp':
    'Weitere Namen, unter denen die Vorschau geöffnet werden darf, etwa mysite.test. Nötig, wenn ein Tunnel oder Proxy dorthin weiterleitet.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp':
    'Fügt eine Richtlinie hinzu, die Browsern sagt, welche Skripte und Styles laufen dürfen. Detaillierte Richtlinien werden als Code geschrieben.',
  'configServer.envSchemaHelp': 'Die Umgebungsvariablen, die deine Site erwartet, nach Namen. Ihre Typen und Werte bleiben im Code und in .env-Dateien.',
  'configServer.headers': 'Vorschau-Header',
  'configServer.headersHelp': 'Zusätzliche HTTP-Header, die die Vorschau mit jeder Seite sendet. Als Code geschrieben.',
  'configServer.islandBodySize': 'Größte Server-Island-Anfrage',
  'configServer.islandBodySizeHelp': 'Die meisten Daten in Bytes, die eine Server-Island zurücksenden darf. Standard ist 1 MB.',
  'configServer.open': 'Browser-Tab öffnen',
  'configServer.openHelp': 'Öffnet deinen Browser, wenn der eigene Server von Astro startet. Die Vorschau von Stacki braucht das nicht.',
  'configServer.toolbarPlacement': 'Position der Toolbar',
  'configServer.toolbarPlacement.center': 'Unten mittig',
  'configServer.toolbarPlacement.left': 'Unten links',
  'configServer.toolbarPlacement.right': 'Unten rechts',
  'configServer.toolbarPlacementHelp': 'Wo die Toolbar von Astro in der Vorschau sitzt.',
  'configServer.validateSecrets': 'Secrets beim Start prüfen',
  'configServer.validateSecretsHelp': 'Prüft, ob geheime Variablen beim Start der Site vorhanden sind, nicht erst, wenn eine Seite sie nutzt.',
} as const satisfies CatalogOf<MessageKey>;
