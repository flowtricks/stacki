// Dutch `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'Bericht-ID',
  'cmsFeed.idFrom.link': 'Berichtlink',
  'cmsFeed.idFrom.title': 'Berichttitel',
  'cmsFeed.menu.open': 'Feed in browser openen',
  'cmsFeed.menu.replace': 'Link vervangen…',
  'cmsFeed.notFeedSource': '{collection} is geen feedbron.',
  'cmsFeed.pageWithoutFeed': 'Die pagina noemt geen feed. Plak in plaats daarvan het eigen adres van de feed.',
  'cmsFeed.problem.badCharacter': 'Deze feed bevat een teken dat in een feed niet is toegestaan (regel {line}, kolom {column}).',
  'cmsFeed.problem.declarations': 'Deze feed declareert eigen entiteiten, die Stacki voor de veiligheid niet leest.',
  'cmsFeed.problem.malformed': 'Deze feed bevat een fout in de opmaak (regel {line}, kolom {column}).',
  'cmsFeed.problem.notFeed': 'Die link opent een bestand, maar geen RSS- of Atom-feed.',
  'cmsFeed.problem.notUtf8': 'Deze feed is geen geldige UTF-8-tekst.',
  'cmsFeed.problem.otherEncoding': 'Deze feed is niet opgeslagen als UTF-8-tekst. Vraag de eigenaar om hem als UTF-8 te publiceren.',
  'cmsFeed.problem.tooBig': 'Deze feed is zo opgebouwd dat hij te groot is om veilig te lezen (regel {line}, kolom {column}).',
  'cmsFeed.problem.tooLarge': 'Deze feed is groter dan 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Deze feed heeft meer dan 1.000 berichten.',
  'cmsFeed.refresh.done': {
    one: 'Feed bijgewerkt: {count} bericht.',
    other: 'Feed bijgewerkt: {count} berichten.',
  },
  'cmsFeed.remove.tip': 'De opgeslagen kopie van de berichten gaat ook weg. Met Ongedaan maken komt alles terug.',
  'cmsFeed.replace.action': 'Vervangen',
  'cmsFeed.replace.title': 'Feedlink vervangen',
  'cmsFeed.step.address': 'Feed- of websiteadres',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Feed', // same
  'cmsFeed.step.chooseTip': 'Deze website biedt {count} feeds aan. Kies er een.',
  'cmsFeed.step.find': 'Feed zoeken',
  'cmsFeed.step.idFrom': 'Pagina-adressen uit',
  'cmsFeed.step.itemsMax': 'Te bewaren berichten',
  'cmsFeed.step.itemsMaxTip': 'De nieuwste berichten, tot 200.',
  'cmsFeed.step.plainTextTip': 'Berichten worden als platte tekst bewaard: de opmaak blijft weg.',
  'cmsFeed.step.postCount': {
    one: '{count} bericht',
    other: '{count} berichten',
  },
  'cmsFeed.step.preview': 'Eerste berichten van {title}',
  'cmsFeed.step.snapshot': 'Kopie bewaren in de site',
  'cmsFeed.step.snapshotTip': 'Als de feed niet bereikbaar is wanneer de site wordt gebouwd, wordt deze bewaarde kopie gebruikt.',
  'cmsFeed.step.suggested': 'Voorgesteld',
  'cmsFeed.undo.replace': 'Feedlink vervangen',
} as const satisfies CatalogOf<MessageKey>;
