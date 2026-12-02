// Polish `cmsSheet` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.desktopOnly': 'Arkusze są pobierane w Stacki Desktop. Otwórz tam tę stronę, aby dodać lub odświeżyć arkusz.',
  'cmsSheet.link.credentials': 'Usuń nazwę użytkownika i hasło z linku. Działają tu tylko linki publiczne.',
  'cmsSheet.link.empty': 'Wklej link do Google Sheet lub pliku CSV.',
  'cmsSheet.link.lookalike': 'Ten adres tylko wygląda jak Google Sheets. Skopiuj link z opcji Udostępnij w Google Sheets.',
  'cmsSheet.link.notALink': 'To nie jest kompletny adres internetowy. Sprawdź link i wklej go ponownie.',
  'cmsSheet.link.notASheet': 'To link Google, ale nie do arkusza. Otwórz arkusz i skopiuj jego link.',
  'cmsSheet.link.notHttps': 'Działają tu tylko linki zaczynające się od https://.',
  'cmsSheet.link.privateAddress': 'Ten link prowadzi do tego komputera lub do sieci prywatnej. Działają tu tylko linki publiczne.',
  'cmsSheet.link.tooLong': 'Ten link jest za długi. Skopiuj go ponownie z opcji Udostępnij w Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki nie rozpoznaje tego linku do Google Sheets. Skopiuj go z opcji Udostępnij w Google Sheets.',
  'cmsSheet.listing.notFetched': 'Kolekcja {collection} nie została jeszcze pobrana na tym komputerze. Użyj Odśwież.',
  'cmsSheet.menu.label': 'Opcje arkusza',
  'cmsSheet.menu.openGoogle': 'Otwórz w Google Sheets',
  'cmsSheet.menu.openLink': 'Otwórz link',
  'cmsSheet.menu.replace': 'Zmień link…',
  'cmsSheet.notASheet': '{collection} nie jest źródłem arkusza dodanym przez Stacki.',
  'cmsSheet.problem.movedAway': 'Ten link kieruje Stacki na inną stronę, więc Stacki za nim nie podąża.',
  'cmsSheet.problem.notFound': 'Google Sheets nie może znaleźć tego arkusza. Sprawdź link.',
  'cmsSheet.problem.notShared': 'Ten arkusz nie jest udostępniony. Ustaw dostęp „Każda osoba mająca link”.',
  'cmsSheet.problem.webPage': 'Ten link otwiera stronę internetową, a nie plik CSV.',
  'cmsSheet.refresh.desktopTip': 'Odśwież ten arkusz w Stacki Desktop. Widać kopię zapisaną w Twojej stronie.',
  'cmsSheet.refresh.staleTag': 'Nieaktualne',
  'cmsSheet.refresh.wait': 'Odświeżono przed chwilą. Spróbuj ponownie za {seconds} s.',
  'cmsSheet.refusal.addresses': 'Niektóre wiersze w tym arkuszu nie mają adresu strony albo go powtarzają. Popraw je w arkuszu i wczytaj go ponownie.',
  'cmsSheet.refusal.columnsChanged': 'Kolumny tego arkusza nie pasują. Wczytaj go ponownie albo użyj arkusza z tymi samymi kolumnami.',
  'cmsSheet.refusal.unreadable': 'Nie udało się odczytać tego arkusza jako tabeli.',
  'cmsSheet.replace.confirm': 'Zmień link',
  'cmsSheet.replace.tip': 'Nowy link musi mieć te same kolumny, aby Twoje strony nadal pokazywały właściwe wartości.',
  'cmsSheet.replace.title': 'Zmień link kolekcji {collection}',
  'cmsSheet.settings.columnsInSheet': 'Kolumny tej kolekcji pochodzą z arkusza. Zmień je tam, a potem odśwież.',
  'cmsSheet.step.csvLink': 'Plik CSV na {host}',
  'cmsSheet.step.firstTab': 'Pierwsza karta',
  'cmsSheet.step.googleSheet': 'Google Sheet', // same
  'cmsSheet.step.link': 'Link', // same
  'cmsSheet.step.linkPlaceholder': 'Wklej link do Google Sheets lub CSV',
  'cmsSheet.step.linkTip':
    'Udostępnij arkusz z dostępem „Każda osoba mająca link” albo opublikuj go w internecie, a potem wklej jego link. Działa też każdy publiczny link do CSV. Tylko dane publiczne: bez logowania, bez kluczy.',
  'cmsSheet.step.load': 'Wczytaj',
  'cmsSheet.step.loadAgain': 'Wczytaj ponownie',
  'cmsSheet.step.publishedSheet': 'Opublikowany Google Sheet',
  'cmsSheet.step.snapshot': 'Zapisz kopię w projekcie',
  'cmsSheet.step.snapshotTip':
    'Trzyma wiersze w pliku {file}, więc Twoja strona nadal się zbuduje, gdy arkusz będzie niedostępny. Stacki aktualizuje kopię przy każdym odświeżeniu.',
  'cmsSheet.step.tab': 'Karta {tab}',
  'cmsSheet.step.tabTip': 'Aby użyć innej karty, otwórz ją w Google Sheets i ponownie skopiuj link.',
  'cmsSheet.undo.replace': 'Zmień link arkusza',
} as const satisfies CatalogOf<MessageKey>;
