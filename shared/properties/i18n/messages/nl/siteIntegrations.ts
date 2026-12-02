// Dutch `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Toevoegen aan {option}',
  'siteIntegrations.addItemPlaceholder': 'Toevoegen…',
  'siteIntegrations.codeHelp': 'Door code berekend, dus Stacki toont het maar wijzigt het niet. Open het als code om het te bewerken.',
  'siteIntegrations.done.option': 'Add-on-optie opgeslagen.',
  'siteIntegrations.done.remove': 'Add-on uit astro.config gehaald.',
  'siteIntegrations.error.code': 'Deze add-on is geschreven op een manier die Stacki niet veilig kan wijzigen. Wijzig hem als code.',
  'siteIntegrations.error.undo': 'Die add-onwijziging kon niet ongedaan worden gemaakt. astro.config is sindsdien mogelijk veranderd.',
  'siteIntegrations.invalidNumber': '{option} verwacht een getal.',
  'siteIntegrations.notDirect':
    'Deze add-on wordt door code toegevoegd (achter een voorwaarde, of in een lijst die door code is gebouwd), dus hij wordt hier getoond, niet gewijzigd.',
  'siteIntegrations.option.exclude': 'Bestanden om weg te laten',
  'siteIntegrations.option.include': 'Bestanden om op te nemen',
  'siteIntegrations.option.mdx.gfm': 'Markdown in GitHub-stijl',
  'siteIntegrations.option.mdx.optimize': 'Uitvoer optimaliseren',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Codemarkering',
  'siteIntegrations.option.preact.compat': 'React-compatibiliteit',
  'siteIntegrations.option.sitemap.changefreq': 'Wijzigingsfrequentie',
  'siteIntegrations.option.sitemap.customPages': 'Extra pagina’s',
  'siteIntegrations.option.sitemap.entryLimit': 'Pagina’s per sitemapbestand',
  'siteIntegrations.option.sitemap.filter': 'Pagina’s om weg te laten',
  'siteIntegrations.option.sitemap.i18n': 'Talen',
  'siteIntegrations.option.sitemap.lastmod': 'Laatst gewijzigd',
  'siteIntegrations.option.sitemap.priority': 'Prioriteit',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Basisstijlen',
  'siteIntegrations.options': 'Opties',
  'siteIntegrations.remove': '{name} verwijderen',
  'siteIntegrations.removeItem': '{item} verwijderen',
  'siteIntegrations.resolvedHelp': 'De waarde die astro.config eraan geeft, uit het bestand gelezen zonder het uit te voeren.',
  'siteIntegrations.undo.option': 'Add-on-optie wijzigen',
  'siteIntegrations.undo.remove': 'Add-on verwijderen',
} as const satisfies CatalogOf<MessageKey>;
