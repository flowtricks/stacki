// Polish `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Pokaż jego czcionki',
  'fontOrigins.adobe.notFound': 'Adobe Fonts nie ma opublikowanego projektu internetowego o tym ID. Sprawdź ID i opublikuj projekt na fonts.adobe.com.',
  'fontOrigins.adobe.project': 'ID projektu internetowego',
  'fontOrigins.adobe.projectHelp':
    'Na fonts.adobe.com otwórz Moje Adobe Fonts, a potem Projekty internetowe. ID to krótki kod widoczny przy twoim projekcie. Nie jest hasłem: pokazuje je każda strona, która używa projektu. Stacki nigdy nie prosi o twoje hasło do Adobe.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki nie potrafi odczytać tego dostawcy, więc zostawia go bez zmian. Zmień to w kodzie.',
  'fontOrigins.draft.package': 'Wybierz pakiet, z którego pochodzi czcionka.',
  'fontOrigins.draft.project': 'Wpisz ID swojego projektu internetowego Adobe Fonts.',
  'fontOrigins.freeCommercial': 'Bezpłatna do użytku komercyjnego',
  'fontOrigins.fromProvider': 'Z {provider}',
  'fontOrigins.package.add': 'Dodaj pakiet…',
  'fontOrigins.package.choose': 'Wybierz pakiet',
  'fontOrigins.package.chooseFamily': 'Wybierz czcionkę',
  'fontOrigins.package.family': 'Czcionka',
  'fontOrigins.package.familyHelp': 'Czcionki zadeklarowane w arkuszu stylów pakietu.',
  'fontOrigins.package.none': 'W tym projekcie nie ma jeszcze pakietów czcionek.',
  'fontOrigins.package.notInstalled': 'W package.json, jeszcze nie zainstalowany',
  'fontOrigins.package.package': 'Pakiet',
  'fontOrigins.package.packageHelp':
    'Pakiety czcionek wymienione przez twój projekt w package.json. Podczas budowania strony Astro odczytuje pliki czcionki z pakietu.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Może nie być obsługiwane',
  'fontOrigins.support.missing': '{name} nie ma w tej czcionce, więc nie ma żadnego efektu.',
  'fontOrigins.support.remove': 'Usuń {name}',
  'fontOrigins.support.unknown': 'Nie udało się sprawdzić, co obsługuje ta czcionka.',
} as const satisfies CatalogOf<MessageKey>;
