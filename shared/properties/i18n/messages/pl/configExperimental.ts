// Polish `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Obszar roboczy Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp': 'Pozwala narzędziom deweloperskim Chrome zapisywać zmiany prosto w plikach projektu podczas podglądu.',
  'configExperimental.clientPrerender': 'Wstępnie renderuj linkowane strony',
  'configExperimental.clientPrerenderHelp':
    'Obsługiwane przeglądarki w pełni ładują z wyprzedzeniem strony pobrane przez prefetch, więc otwierają się natychmiast. Działa z Prefetch.',
  'configExperimental.collectionStorage': 'Pliki magazynu treści',
  'configExperimental.collectionStorage.chunked': 'Podzielone na części',
  'configExperimental.collectionStorage.single': 'Jeden plik',
  'configExperimental.collectionStorageHelp': 'Dzieli bardzo duży magazyn treści na mniejsze pliki, dla hostingów ograniczających rozmiar pliku.',
  'configExperimental.contentIntellisense': 'Podpowiedzi w edytorze treści',
  'configExperimental.contentIntellisenseHelp': 'Edytory kodu podpowiadają pola, gdy piszesz pliki treści, jak Markdown.',
  'configExperimental.incrementalBuild': 'Budowanie przyrostowe',
  'configExperimental.incrementalBuildHelp': 'Pomija strony, których dane i kod nie zmieniły się od ostatniego budowania.',
  'configExperimental.legacyCollections': 'Starsze kolekcje treści',
  'configExperimental.legacyCollectionsHelp': 'Utrzymuje działanie kolekcji treści napisanych dla Astro 4, gdy je przenosisz.',
  'configExperimental.parallelPrerender': 'Budowanie na wielu rdzeniach',
  'configExperimental.parallelPrerenderHelp': 'Buduje strony jednocześnie na wielu rdzeniach procesora. Szybciej dla dużych witryn, ale zużywa więcej pamięci.',
  'configExperimental.redirectPage': 'Własna strona przekierowania',
  'configExperimental.redirectPageHelp': 'Używa Twojego src/pages/3xx.astro dla stron tworzonych przez przekierowania.',
  'configExperimental.svgOptimizer': 'Optymalizator SVG',
  'configExperimental.svgOptimizerHelp': 'Zmniejsza pliki SVG podczas budowania witryny. Zapisywane jako kod.',
} as const satisfies CatalogOf<MessageKey>;
