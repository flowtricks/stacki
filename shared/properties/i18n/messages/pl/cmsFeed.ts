// Polish `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'ID wpisu',
  'cmsFeed.idFrom.link': 'Link wpisu',
  'cmsFeed.idFrom.title': 'Tytuł wpisu',
  'cmsFeed.menu.open': 'Otwórz kanał w przeglądarce',
  'cmsFeed.menu.replace': 'Zmień link…',
  'cmsFeed.notFeedSource': '{collection} nie jest źródłem kanału.',
  'cmsFeed.pageWithoutFeed': 'Ta strona nie wskazuje kanału. Wklej zamiast tego własny adres kanału.',
  'cmsFeed.problem.badCharacter': 'Ten kanał zawiera znak, który nie jest w nim dozwolony (wiersz {line}, kolumna {column}).',
  'cmsFeed.problem.declarations': 'Ten kanał deklaruje własne encje, których Stacki ze względów bezpieczeństwa nie odczytuje.',
  'cmsFeed.problem.malformed': 'Ten kanał ma błąd w zapisie (wiersz {line}, kolumna {column}).',
  'cmsFeed.problem.notFeed': 'Ten link otwiera plik, ale nie kanał RSS ani Atom.',
  'cmsFeed.problem.notUtf8': 'Ten kanał nie jest poprawnym tekstem UTF-8.',
  'cmsFeed.problem.otherEncoding': 'Ten kanał nie jest zapisany jako tekst UTF-8. Poproś jego właściciela o publikację w UTF-8.',
  'cmsFeed.problem.tooBig': 'Ten kanał jest zbudowany tak, że jest zbyt duży, by go bezpiecznie odczytać (wiersz {line}, kolumna {column}).',
  'cmsFeed.problem.tooLarge': 'Ten kanał jest większy niż 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Ten kanał ma ponad 1000 wpisów.',
  'cmsFeed.refresh.done': {
    one: 'Kanał zaktualizowany: {count} wpis.',
    few: 'Kanał zaktualizowany: {count} wpisy.',
    many: 'Kanał zaktualizowany: {count} wpisów.',
    other: 'Kanał zaktualizowany: {count} wpisu.',
  },
  'cmsFeed.remove.tip': 'Zapisana kopia wpisów też zniknie. Cofnięcie przywraca wszystko.',
  'cmsFeed.replace.action': 'Zmień',
  'cmsFeed.replace.title': 'Zmień link kanału',
  'cmsFeed.step.address': 'Adres kanału lub witryny',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Kanał',
  'cmsFeed.step.chooseTip': 'Liczba kanałów w tej witrynie: {count}. Wybierz jeden.',
  'cmsFeed.step.find': 'Znajdź kanał',
  'cmsFeed.step.idFrom': 'Adresy stron z',
  'cmsFeed.step.itemsMax': 'Wpisy do zachowania',
  'cmsFeed.step.itemsMaxTip': 'Najnowsze wpisy, do 200.',
  'cmsFeed.step.plainTextTip': 'Wpisy są zachowywane jako zwykły tekst: bez formatowania.',
  'cmsFeed.step.postCount': {
    one: '{count} wpis',
    few: '{count} wpisy',
    many: '{count} wpisów',
    other: '{count} wpisu',
  },
  'cmsFeed.step.preview': 'Pierwsze wpisy: {title}',
  'cmsFeed.step.snapshot': 'Zapisz kopię w witrynie',
  'cmsFeed.step.snapshotTip': 'Jeśli kanał jest niedostępny podczas budowania witryny, zostanie użyta ta zapisana kopia.',
  'cmsFeed.step.suggested': 'Sugerowane',
  'cmsFeed.undo.replace': 'Zmień link kanału',
} as const satisfies CatalogOf<MessageKey>;
