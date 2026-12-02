// Turkish `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Kapat',
  'configSection.cluster.bodyLimits': 'İstek boyutu sınırları',
  'configSection.cluster.browserTargets': 'Tarayıcı hedefleri',
  'configSection.cluster.buildOutput': 'Derleme çıktısı',
  'configSection.cluster.building': 'Derleme',
  'configSection.cluster.codeBlocks': 'Kod blokları',
  'configSection.cluster.dependencies': 'Bağımlılıklar',
  'configSection.cluster.devServer': 'Geliştirme sunucusu',
  'configSection.cluster.elsewhere': 'Diğer ekranlarda ayarlanır',
  'configSection.cluster.folders': 'Klasörler',
  'configSection.cluster.layoutFit': 'Yerleşim ve sığdırma',
  'configSection.cluster.plugins': 'Eklentiler',
  'configSection.cluster.remoteImages': 'Uzak görseller',
  'configSection.done': 'Bitti',
  'configSection.inSection': '{section} içinde',
  'configSection.more': 'Diğer seçenekler',
  'configSection.pending': {
    one: '{count} değişiklik gözden geçirilecek',
    other: '{count} değişiklik gözden geçirilecek',
  },
  'configSection.reset': 'Bölümü sıfırla',
  'configSection.resetHelp': 'Burada ayarlanan her seçeneği Astro’nun varsayılanına döndürür. Değişikliği kaydedilmeden önce gözden geçirirsin.',
  'configSection.summary.code': '{label} kodda ayarlı',
  'configSection.summary.default': 'Varsayılan',
  'configSection.summary.entries': {
    one: '{label}: {count} girdi',
    other: '{label}: {count} girdi',
  },
  'configSection.summary.imageDomains': {
    one: '{count} siteden uzak görseller',
    other: '{count} siteden uzak görseller',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} dil',
    other: '{count} dil',
  },
  'configSection.summary.more': '+{count} daha',
  'configSection.summary.off': '{label} kapalı',
  'configSection.summary.on': '{label} açık',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'Bu, tek bir kayda sığandan daha fazla değişiklik. Önce bir kısmı için Bitti’ye bas, sonra kalanı için.',
} as const satisfies CatalogOf<MessageKey>;
