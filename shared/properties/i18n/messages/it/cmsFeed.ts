// Italian `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'ID del post',
  'cmsFeed.idFrom.link': 'Link del post',
  'cmsFeed.idFrom.title': 'Titolo del post',
  'cmsFeed.menu.open': 'Apri il feed nel browser',
  'cmsFeed.menu.replace': 'Sostituisci link…',
  'cmsFeed.notFeedSource': '{collection} non è un’origine feed.',
  'cmsFeed.pageWithoutFeed': 'Quella pagina non indica un feed. Incolla invece l’indirizzo del feed stesso.',
  'cmsFeed.problem.badCharacter': 'Questo feed contiene un carattere non consentito in un feed (riga {line}, colonna {column}).',
  'cmsFeed.problem.declarations': 'Questo feed dichiara entità proprie, che Stacki non legge per sicurezza.',
  'cmsFeed.problem.malformed': 'Questo feed ha un errore nel markup (riga {line}, colonna {column}).',
  'cmsFeed.problem.notFeed': 'Quel link apre un file, ma non un feed RSS o Atom.',
  'cmsFeed.problem.notUtf8': 'Questo feed non è un testo UTF-8 valido.',
  'cmsFeed.problem.otherEncoding': 'Questo feed non è salvato come testo UTF-8. Chiedi al proprietario di pubblicarlo in UTF-8.',
  'cmsFeed.problem.tooBig': 'Questo feed ha una struttura troppo grande per essere letta in sicurezza (riga {line}, colonna {column}).',
  'cmsFeed.problem.tooLarge': 'Questo feed è più grande di 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Questo feed ha più di 1.000 post.',
  'cmsFeed.refresh.done': {
    one: 'Feed aggiornato: {count} post.',
    other: 'Feed aggiornato: {count} post.',
  },
  'cmsFeed.remove.tip': 'Viene eliminata anche la copia salvata dei post. Annulla ripristina tutto.',
  'cmsFeed.replace.action': 'Sostituisci',
  'cmsFeed.replace.title': 'Sostituisci il link del feed',
  'cmsFeed.step.address': 'Indirizzo del feed o del sito web',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Feed', // same
  'cmsFeed.step.chooseTip': 'Questo sito web offre {count} feed. Sceglierne uno.',
  'cmsFeed.step.find': 'Trova feed',
  'cmsFeed.step.idFrom': 'Indirizzi delle pagine da',
  'cmsFeed.step.itemsMax': 'Post da conservare',
  'cmsFeed.step.itemsMaxTip': 'I post più recenti, fino a 200.',
  'cmsFeed.step.plainTextTip': 'I post vengono conservati come testo semplice: la loro formattazione viene tralasciata.',
  'cmsFeed.step.postCount': {
    one: '{count} post',
    other: '{count} post',
  },
  'cmsFeed.step.preview': 'Primi post di {title}',
  'cmsFeed.step.snapshot': 'Salva una copia nel sito',
  'cmsFeed.step.snapshotTip': 'Se il feed non è raggiungibile durante la creazione del sito, viene usata questa copia salvata.',
  'cmsFeed.step.suggested': 'Suggerito',
  'cmsFeed.undo.replace': 'Sostituisci link del feed',
} as const satisfies CatalogOf<MessageKey>;
