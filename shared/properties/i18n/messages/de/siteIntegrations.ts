// German `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Zu {option} hinzufügen',
  'siteIntegrations.addItemPlaceholder': 'Hinzufügen…',
  'siteIntegrations.codeHelp': 'Wird vom Code berechnet, deshalb zeigt Stacki es nur an und ändert es nicht. Öffne es als Code, um es zu bearbeiten.',
  'siteIntegrations.done.option': 'Erweiterungsoption gespeichert.',
  'siteIntegrations.done.remove': 'Erweiterung aus astro.config entfernt.',
  'siteIntegrations.error.code': 'Diese Erweiterung ist so geschrieben, dass Stacki sie nicht sicher ändern kann. Ändere sie im Code.',
  'siteIntegrations.error.undo':
    'Diese Änderung an der Erweiterung konnte nicht rückgängig gemacht werden. Möglicherweise hat sich astro.config seitdem geändert.',
  'siteIntegrations.invalidNumber': '{option} erwartet eine Zahl.',
  'siteIntegrations.notDirect':
    'Diese Erweiterung wird per Code hinzugefügt (hinter einer Bedingung oder in einer per Code erzeugten Liste), deshalb wird sie hier nur angezeigt und nicht geändert.',
  'siteIntegrations.option.exclude': 'Auszuschließende Dateien',
  'siteIntegrations.option.include': 'Einzuschließende Dateien',
  'siteIntegrations.option.mdx.gfm': 'Markdown im GitHub-Stil',
  'siteIntegrations.option.mdx.optimize': 'Ausgabe optimieren',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Code-Hervorhebung',
  'siteIntegrations.option.preact.compat': 'React-Kompatibilität',
  'siteIntegrations.option.sitemap.changefreq': 'Änderungshäufigkeit',
  'siteIntegrations.option.sitemap.customPages': 'Zusätzliche Seiten',
  'siteIntegrations.option.sitemap.entryLimit': 'Seiten pro Sitemap-Datei',
  'siteIntegrations.option.sitemap.filter': 'Auszuschließende Seiten',
  'siteIntegrations.option.sitemap.i18n': 'Sprachen',
  'siteIntegrations.option.sitemap.lastmod': 'Zuletzt geändert',
  'siteIntegrations.option.sitemap.priority': 'Priorität',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Basis-Stile',
  'siteIntegrations.options': 'Optionen',
  'siteIntegrations.remove': '{name} entfernen',
  'siteIntegrations.removeItem': '{item} entfernen',
  'siteIntegrations.resolvedHelp': 'Der Wert, den astro.config liefert, aus der Datei gelesen, ohne sie auszuführen.',
  'siteIntegrations.undo.option': 'Erweiterungsoption ändern',
  'siteIntegrations.undo.remove': 'Erweiterung entfernen',
} as const satisfies CatalogOf<MessageKey>;
