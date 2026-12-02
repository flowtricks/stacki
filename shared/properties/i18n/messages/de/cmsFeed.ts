// German `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'Beitrags-ID',
  'cmsFeed.idFrom.link': 'Beitragslink',
  'cmsFeed.idFrom.title': 'Beitragstitel',
  'cmsFeed.menu.open': 'Feed im Browser öffnen',
  'cmsFeed.menu.replace': 'Link ersetzen…',
  'cmsFeed.notFeedSource': '{collection} ist keine Feed-Quelle.',
  'cmsFeed.pageWithoutFeed': 'Diese Seite nennt keinen Feed. Füge stattdessen die Adresse des Feeds selbst ein.',
  'cmsFeed.problem.badCharacter': 'Dieser Feed enthält ein Zeichen, das in einem Feed nicht erlaubt ist (Zeile {line}, Spalte {column}).',
  'cmsFeed.problem.declarations': 'Dieser Feed legt eigene Entitäten fest. Stacki liest sie aus Sicherheitsgründen nicht.',
  'cmsFeed.problem.malformed': 'Dieser Feed hat einen Fehler im Markup (Zeile {line}, Spalte {column}).',
  'cmsFeed.problem.notFeed': 'Dieser Link öffnet eine Datei, aber keinen RSS- oder Atom-Feed.',
  'cmsFeed.problem.notUtf8': 'Dieser Feed ist kein gültiger UTF-8-Text.',
  'cmsFeed.problem.otherEncoding': 'Dieser Feed ist nicht als UTF-8-Text gespeichert. Bitte den Betreiber, ihn als UTF-8 zu veröffentlichen.',
  'cmsFeed.problem.tooBig': 'Dieser Feed ist so aufgebaut, dass er zu groß ist, um sicher gelesen zu werden (Zeile {line}, Spalte {column}).',
  'cmsFeed.problem.tooLarge': 'Dieser Feed ist größer als 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Dieser Feed enthält mehr als 1.000 Beiträge.',
  'cmsFeed.refresh.done': {
    one: 'Feed aktualisiert: {count} Beitrag.',
    other: 'Feed aktualisiert: {count} Beiträge.',
  },
  'cmsFeed.remove.tip': 'Die gespeicherte Kopie der Beiträge wird mitentfernt. Mit „Rückgängig“ kommt alles zurück.',
  'cmsFeed.replace.action': 'Ersetzen',
  'cmsFeed.replace.title': 'Feed-Link ersetzen',
  'cmsFeed.step.address': 'Feed- oder Website-Adresse',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Feed', // same
  'cmsFeed.step.chooseTip': 'Diese Website bietet {count} Feeds an. Wähle einen aus.',
  'cmsFeed.step.find': 'Feed finden',
  'cmsFeed.step.idFrom': 'Seitenadressen aus',
  'cmsFeed.step.itemsMax': 'Beiträge behalten',
  'cmsFeed.step.itemsMaxTip': 'Die neuesten Beiträge, bis zu 200.',
  'cmsFeed.step.plainTextTip': 'Beiträge werden als reiner Text gespeichert, ihre Formatierung entfällt.',
  'cmsFeed.step.postCount': {
    one: '{count} Beitrag',
    other: '{count} Beiträge',
  },
  'cmsFeed.step.preview': 'Erste Beiträge von {title}',
  'cmsFeed.step.snapshot': 'Kopie in der Website speichern',
  'cmsFeed.step.snapshotTip': 'Ist der Feed beim Erstellen der Website nicht erreichbar, wird diese gespeicherte Kopie verwendet.',
  'cmsFeed.step.suggested': 'Vorgeschlagen',
  'cmsFeed.undo.replace': 'Feed-Link ersetzen',
} as const satisfies CatalogOf<MessageKey>;
