// Italian `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Aggiungi a {option}',
  'siteIntegrations.addItemPlaceholder': 'Aggiungi…',
  'siteIntegrations.codeHelp': 'Calcolato dal codice, quindi Stacki lo mostra ma non lo cambia. Aprilo come codice per modificarlo.',
  'siteIntegrations.done.option': 'Opzione del componente aggiuntivo salvata.',
  'siteIntegrations.done.remove': 'Componente aggiuntivo rimosso da astro.config.',
  'siteIntegrations.error.code': 'Questo componente aggiuntivo è scritto in un modo che Stacki non può cambiare in sicurezza. Cambialo come codice.',
  'siteIntegrations.error.undo': 'Non è stato possibile annullare quella modifica al componente aggiuntivo. astro.config potrebbe essere cambiato da allora.',
  'siteIntegrations.invalidNumber': '{option} accetta un numero.',
  'siteIntegrations.notDirect':
    'Questo componente aggiuntivo è aggiunto dal codice (dietro una condizione, o in un elenco creato dal codice), quindi è mostrato qui, non modificato.',
  'siteIntegrations.option.exclude': 'File da escludere',
  'siteIntegrations.option.include': 'File da includere',
  'siteIntegrations.option.mdx.gfm': 'Markdown in stile GitHub',
  'siteIntegrations.option.mdx.optimize': 'Ottimizza l’output',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Evidenziazione del codice',
  'siteIntegrations.option.preact.compat': 'Compatibilità con React',
  'siteIntegrations.option.sitemap.changefreq': 'Frequenza di modifica',
  'siteIntegrations.option.sitemap.customPages': 'Pagine extra',
  'siteIntegrations.option.sitemap.entryLimit': 'Pagine per file sitemap',
  'siteIntegrations.option.sitemap.filter': 'Pagine da escludere',
  'siteIntegrations.option.sitemap.i18n': 'Lingue',
  'siteIntegrations.option.sitemap.lastmod': 'Ultima modifica',
  'siteIntegrations.option.sitemap.priority': 'Priorità',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Stili di base',
  'siteIntegrations.options': 'Opzioni',
  'siteIntegrations.remove': 'Rimuovi {name}',
  'siteIntegrations.removeItem': 'Rimuovi {item}',
  'siteIntegrations.resolvedHelp': 'Il valore che gli dà astro.config, letto dal file senza eseguirlo.',
  'siteIntegrations.undo.option': 'Cambia opzione del componente aggiuntivo',
  'siteIntegrations.undo.remove': 'Rimuovi componente aggiuntivo',
} as const satisfies CatalogOf<MessageKey>;
