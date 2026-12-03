// Polish `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Dodaj obsługę Astro do Prettier',
  'formatting.astro.added': 'Prettier formatuje teraz pliki .astro.',
  'formatting.astro.adding': 'Dodawanie obsługi Astro do Prettier…',
  'formatting.astro.copy': 'Kopiuj wiersze',
  'formatting.astro.failed': 'Stacki nie mógł dodać obsługi Astro do Prettier.',
  'formatting.astro.failedDetail': 'Stacki nie mógł dodać obsługi Astro do Prettier: {detail}',
  'formatting.astro.manualBody':
    'Ta konfiguracja Prettier jest napisana jako kod, więc Stacki zostawia ją tobie. Dodaj do niej te wiersze, a potem sformatuj ponownie.',
  'formatting.astro.manualTitle': 'Dodaj te wiersze do {file}',
  'formatting.choice.none': 'Brak formatera',
  'formatting.choice.notInstalled': 'Niezainstalowany w tym projekcie',
  'formatting.choice.project': 'Z tego projektu',
  'formatting.choice.projectDetected': 'Z tego projektu ({formatter})',
  'formatting.choice.projectNothing': 'Z tego projektu (nie znaleziono)',
  'formatting.create.label': 'Formater',
  'formatting.formatterFallback': 'Formater',
  'formatting.reason.astroSupport': 'Prettier potrzebuje wtyczki Astro, aby formatować pliki .astro.',
  'formatting.reason.notInstalled': '{formatter} nie jest zainstalowany w tym projekcie. Zainstaluj go i spróbuj ponownie.',
  'formatting.reason.other': 'Ten projekt formatuje za pomocą {formatter}, którego Stacki jeszcze nie potrafi uruchomić.',
  'formatting.reason.setting': 'Formatowanie jest wyłączone dla tego projektu w Ustawienia > Ustawienia edytora.',
  'formatting.settings.formatter.info': 'Formatuje kod za pomocą formatera zainstalowanego w tym projekcie, według jego własnych ustawień. Skrót: {shortcut}.',
  'formatting.settings.formatter.label': 'Formater',
  'formatting.settings.saveFailed': 'Stacki nie mógł zapisać ustawienia formatera.',
  'formatting.settings.unreadable': 'Nie udało się odczytać ustawienia formatera projektu, więc używane są wartości domyślne. Zmiana tutaj je zastąpi.',
} as const satisfies CatalogOf<MessageKey>;
