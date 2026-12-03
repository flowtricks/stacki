// Polish `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.buildAssets': 'Nazwa folderu zasobów',
  'configSite.buildAssetsHelp': 'Folder, do którego trafiają zbudowane style i skrypty, na przykład _astro. Zmieniaj tylko, jeśli hosting wymaga innej nazwy.',
  'configSite.buildConcurrency': 'Strony budowane naraz',
  'configSite.buildConcurrencyHelp': 'Ile stron budowanych jest równolegle. Zostaw 1, chyba że budowanie jest wolne, a komputer ma zapas pamięci.',
  'configSite.buildRedirects': 'Buduj strony przekierowań',
  'configSite.buildRedirectsHelp':
    'Tworzy małą stronę dla każdego przekierowania podczas budowania witryny. Wyłącz, jeśli hosting sam obsługuje przekierowania.',
  'configSite.cacheDir': 'Folder pamięci podręcznej',
  'configSite.cacheDirHelp': 'Gdzie Astro trzyma pliki między budowaniami, żeby następne było szybsze.',
  'configSite.compressHtml': 'Kompresuj HTML',
  'configSite.compressHtml.jsx': 'Zachowaj spacje między słowami',
  'configSite.compressHtmlHelp': 'Usuwa zbędne spacje z HTML Twoich stron, żeby ładowały się nieco szybciej.',
  'configSite.integrationsHelp': 'Dodatki rozszerzające Astro, na przykład mapa witryny lub React.',
  'configSite.outDir': 'Folder budowania',
  'configSite.outDirHelp': 'Gdzie zapisywana jest zbudowana witryna, na przykład ./dist. To jest publikowane.',
  'configSite.prerenderConflict': 'Gdy dwie strony mają ten sam adres',
  'configSite.prerenderConflict.error': 'Zatrzymaj budowanie',
  'configSite.prerenderConflict.ignore': 'Zignoruj',
  'configSite.prerenderConflict.warn': 'Ostrzeż i kontynuuj',
  'configSite.prerenderConflictHelp': 'Co się dzieje, gdy zbudowana strona i strona tworzona na żądanie mają ten sam adres.',
  'configSite.publicDir': 'Folder publiczny',
  'configSite.publicDirHelp': 'Pliki stąd są kopiowane do witryny bez zmian, na przykład favicon.ico lub robots.txt.',
  'configSite.redirectsHelp': 'Adresy, które kierują odwiedzających na inne strony.',
  'configSite.root': 'Folder projektu',
  'configSite.rootHelp': 'Folder, który Astro traktuje jako projekt. Stacki otwiera projekt z jego własnego folderu.',
  'configSite.scopedStyleStrategy': 'Metoda stylów komponentów',
  'configSite.scopedStyleStrategy.attribute': 'Atrybuty danych',
  'configSite.scopedStyleStrategy.class': 'Nazwy klas',
  'configSite.scopedStyleStrategy.where': 'Selektory o niskim priorytecie',
  'configSite.scopedStyleStrategyHelp': 'Jak Astro ogranicza style komponentu do tego komponentu. Zmieniaj tylko, jeśli style nieoczekiwanie się nadpisują.',
  'configSite.srcDir': 'Folder źródłowy',
  'configSite.srcDirHelp': 'Gdzie są Twoje strony, komponenty i układy, na przykład ./src.',
} as const satisfies CatalogOf<MessageKey>;
