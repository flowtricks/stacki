// Polish `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Zamknij',
  'configSection.cluster.bodyLimits': 'Limity rozmiaru żądań',
  'configSection.cluster.browserTargets': 'Docelowe przeglądarki',
  'configSection.cluster.buildOutput': 'Wynik budowania',
  'configSection.cluster.building': 'Budowanie',
  'configSection.cluster.codeBlocks': 'Bloki kodu',
  'configSection.cluster.dependencies': 'Zależności',
  'configSection.cluster.devServer': 'Serwer deweloperski',
  'configSection.cluster.elsewhere': 'Ustawiane na innych ekranach',
  'configSection.cluster.folders': 'Foldery',
  'configSection.cluster.layoutFit': 'Układ i dopasowanie',
  'configSection.cluster.plugins': 'Wtyczki',
  'configSection.cluster.remoteImages': 'Obrazy zdalne',
  'configSection.done': 'Gotowe',
  'configSection.inSection': 'W sekcji {section}',
  'configSection.more': 'Więcej opcji',
  'configSection.pending': {
    one: '{count} zmiana do sprawdzenia',
    few: '{count} zmiany do sprawdzenia',
    many: '{count} zmian do sprawdzenia',
    other: '{count} zmiany do sprawdzenia',
  },
  'configSection.reset': 'Zresetuj sekcję',
  'configSection.resetHelp': 'Przywraca domyślne wartości Astro dla każdej opcji ustawionej tutaj. Zmianę sprawdzasz przed zapisem.',
  'configSection.summary.code': '{label} ustawione w kodzie',
  'configSection.summary.default': 'Domyślnie',
  'configSection.summary.entries': {
    one: '{label}: {count} wpis',
    few: '{label}: {count} wpisy',
    many: '{label}: {count} wpisów',
    other: '{label}: {count} wpisu',
  },
  'configSection.summary.imageDomains': {
    one: 'Obrazy zdalne z {count} witryny',
    few: 'Obrazy zdalne z {count} witryn',
    many: 'Obrazy zdalne z {count} witryn',
    other: 'Obrazy zdalne z {count} witryny',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} język',
    few: '{count} języki',
    many: '{count} języków',
    other: '{count} języka',
  },
  'configSection.summary.more': '+{count} więcej',
  'configSection.summary.off': '{label} wyłączone',
  'configSection.summary.on': '{label} włączone',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'To więcej zmian, niż mieści jeden zapis. Najpierw naciśnij Gotowe dla części, potem dla reszty.',
} as const satisfies CatalogOf<MessageKey>;
