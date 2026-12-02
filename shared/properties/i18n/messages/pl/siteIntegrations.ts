// Polish `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Dodaj do {option}',
  'siteIntegrations.addItemPlaceholder': 'Dodaj…',
  'siteIntegrations.codeHelp': 'Obliczane przez kod, więc Stacki je pokazuje, ale nie zmienia. Otwórz jako kod, aby edytować.',
  'siteIntegrations.done.option': 'Zapisano opcję dodatku.',
  'siteIntegrations.done.remove': 'Dodatek usunięty z astro.config.',
  'siteIntegrations.error.code': 'Ten dodatek jest zapisany w sposób, którego Stacki nie może bezpiecznie zmienić. Zmień go jako kod.',
  'siteIntegrations.error.undo': 'Nie udało się cofnąć tej zmiany dodatku. astro.config mógł się od tego czasu zmienić.',
  'siteIntegrations.invalidNumber': '{option} przyjmuje liczbę.',
  'siteIntegrations.notDirect':
    'Ten dodatek jest dodawany przez kod (za warunkiem lub na liście zbudowanej przez kod), więc jest tu pokazany, a nie zmieniany.',
  'siteIntegrations.option.exclude': 'Pliki do pominięcia',
  'siteIntegrations.option.include': 'Pliki do uwzględnienia',
  'siteIntegrations.option.mdx.gfm': 'Markdown w stylu GitHub',
  'siteIntegrations.option.mdx.optimize': 'Optymalizuj wynik',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Podświetlanie kodu',
  'siteIntegrations.option.preact.compat': 'Zgodność z React',
  'siteIntegrations.option.sitemap.changefreq': 'Częstotliwość zmian',
  'siteIntegrations.option.sitemap.customPages': 'Dodatkowe strony',
  'siteIntegrations.option.sitemap.entryLimit': 'Stron na plik mapy witryny',
  'siteIntegrations.option.sitemap.filter': 'Strony do pominięcia',
  'siteIntegrations.option.sitemap.i18n': 'Języki',
  'siteIntegrations.option.sitemap.lastmod': 'Ostatnia zmiana',
  'siteIntegrations.option.sitemap.priority': 'Priorytet',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Style podstawowe',
  'siteIntegrations.options': 'Opcje',
  'siteIntegrations.remove': 'Usuń {name}',
  'siteIntegrations.removeItem': 'Usuń {item}',
  'siteIntegrations.resolvedHelp': 'Wartość nadana przez astro.config, odczytana z pliku bez jego uruchamiania.',
  'siteIntegrations.undo.option': 'Zmień opcję dodatku',
  'siteIntegrations.undo.remove': 'Usuń dodatek',
} as const satisfies CatalogOf<MessageKey>;
