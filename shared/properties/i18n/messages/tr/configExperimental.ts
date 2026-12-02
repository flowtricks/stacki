// Turkish `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools çalışma alanı',
  'configExperimental.chromeDevtoolsHelp':
    'Önizleme sırasında Chrome’un geliştirici araçlarının düzenlemeleri doğrudan proje dosyalarınıza kaydetmesine izin verir.',
  'configExperimental.clientPrerender': 'Bağlantılı sayfaları önceden işle',
  'configExperimental.clientPrerenderHelp':
    'Desteklenen tarayıcılar önceden yüklenen sayfaları baştan tamamen yükler, böylece anında açılır. Önceden yükleme ile çalışır.',
  'configExperimental.collectionStorage': 'İçerik deposu dosyaları',
  'configExperimental.collectionStorage.chunked': 'Parçalara bölünmüş',
  'configExperimental.collectionStorage.single': 'Tek dosya',
  'configExperimental.collectionStorageHelp': 'Çok büyük bir içerik deposunu, dosya boyutunu sınırlayan barındırıcılar için daha küçük dosyalara böler.',
  'configExperimental.contentIntellisense': 'İçerik düzenleyici ipuçları',
  'configExperimental.contentIntellisenseHelp': 'Markdown gibi içerik dosyaları yazarken kod düzenleyiciler alanlar önerir.',
  'configExperimental.incrementalBuild': 'Artımlı derlemeler',
  'configExperimental.incrementalBuildHelp': 'Verisi ve kodu son derlemeden beri değişmemiş sayfaları atlar.',
  'configExperimental.legacyCollections': 'Eski içerik koleksiyonları',
  'configExperimental.legacyCollectionsHelp': 'Astro 4 için yazılmış içerik koleksiyonlarını siz taşırken çalışır halde tutar.',
  'configExperimental.parallelPrerender': 'Birden çok çekirdekte derle',
  'configExperimental.parallelPrerenderHelp':
    'Sayfaları aynı anda birden çok CPU çekirdeğinde derler. Büyük siteler için daha hızlıdır ama daha çok bellek kullanır.',
  'configExperimental.redirectPage': 'Özel yönlendirme sayfası',
  'configExperimental.redirectPageHelp': 'Yönlendirmelerin oluşturduğu sayfalar için kendi src/pages/3xx.astro dosyanızı kullanır.',
  'configExperimental.svgOptimizer': 'SVG iyileştirici',
  'configExperimental.svgOptimizerHelp': 'Site derlenirken SVG dosyalarını küçültür. Kod olarak yazılır.',
} as const satisfies CatalogOf<MessageKey>;
