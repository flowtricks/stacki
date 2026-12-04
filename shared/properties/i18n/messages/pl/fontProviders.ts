// Polish `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Pokaż jego czcionki',
  'fontProviders.adobe.notFound': 'Adobe Fonts nie ma opublikowanego projektu internetowego o tym ID. Sprawdź ID i opublikuj projekt na fonts.adobe.com.',
  'fontProviders.adobe.project': 'ID projektu internetowego',
  'fontProviders.adobe.projectHelp':
    'Na fonts.adobe.com otwórz Moje Adobe Fonts, a potem Projekty internetowe. ID to krótki kod widoczny przy twoim projekcie. Nie jest hasłem: pokazuje je każda strona, która używa projektu. Stacki nigdy nie prosi o twoje hasło do Adobe.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki nie potrafi odczytać tego dostawcy, więc zostawia go bez zmian. Zmień to w kodzie.',
  'fontProviders.draft.package': 'Wybierz pakiet, z którego pochodzi czcionka.',
  'fontProviders.draft.project': 'Wpisz ID swojego projektu internetowego Adobe Fonts.',
  'fontProviders.freeCommercial': 'Bezpłatna do użytku komercyjnego',
  'fontProviders.fromProvider': 'Z {provider}',
  'fontProviders.package.add': 'Dodaj pakiet…',
  'fontProviders.package.choose': 'Wybierz pakiet',
  'fontProviders.package.chooseFamily': 'Wybierz czcionkę',
  'fontProviders.package.family': 'Czcionka',
  'fontProviders.package.familyHelp': 'Czcionki zadeklarowane w arkuszu stylów pakietu.',
  'fontProviders.package.none': 'W tym projekcie nie ma jeszcze pakietów czcionek.',
  'fontProviders.package.notInstalled': 'W package.json, jeszcze nie zainstalowany',
  'fontProviders.package.package': 'Pakiet',
  'fontProviders.package.packageHelp':
    'Pakiety czcionek wymienione przez twój projekt w package.json. Podczas budowania strony Astro odczytuje pliki czcionki z pakietu.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Może nie być obsługiwane',
  'fontProviders.support.missing': '{name} nie ma w tej czcionce, więc nie ma żadnego efektu.',
  'fontProviders.support.remove': 'Usuń {name}',
  'fontProviders.support.unknown': 'Nie udało się sprawdzić, co obsługuje ta czcionka.',
} as const satisfies CatalogOf<MessageKey>;
