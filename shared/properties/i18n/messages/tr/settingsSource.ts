// Turkish `settingsSource` strings (the code view shared by Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': '{file} kodu',
  'settingsSource.readOnly': 'Salt okunur',
  'settingsSource.readOnlyHelp': 'Stacki bu dosyayı şu anda güvenle kaydedemiyor, bu yüzden okumak için gösteriliyor.',
  'settingsSource.revert': 'Değişiklikleri at',
  'settingsSource.review.added': 'Eklenen satırlar',
  'settingsSource.review.creates': '{file} dosyasını oluşturur',
  'settingsSource.review.edits': '{file}, {line}. satırdan itibaren',
  'settingsSource.review.more': { one: '{count} satır daha', other: '{count} satır daha' },
  'settingsSource.review.removed': 'Silinen satırlar',
  'settingsSource.review.same': 'Hiçbir şeyin değişmesi gerekmiyor: dosya zaten bunu söylüyor.',
  'settingsSource.save': 'Kaydet',
} as const satisfies CatalogOf<MessageKey>;
