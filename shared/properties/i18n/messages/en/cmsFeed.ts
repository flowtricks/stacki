// English `cmsFeed` strings: the RSS or Atom feed source (src/features/cms/sources/feed/, electron/content/sources/feed/),
// the source of truth for every key beginning `cmsFeed.` (docs/i18n.md). Alphabetical.
// Each key is a stable dotted name; the other locales hold exactly these keys, checked by the compiler and the parity test.
// None of them names a feed's full address: addresses can carry keys, and these sentences reach logs and toasts.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'cmsFeed.desktopOnly': 'Feeds are fetched in Stacki Desktop. Here you see the posts it saved last.',
  'cmsFeed.format.atom': 'Atom',
  'cmsFeed.format.rdf': 'RSS 1.0',
  'cmsFeed.format.rss': 'RSS',
  'cmsFeed.idFrom.guid': 'Post ID',
  'cmsFeed.idFrom.link': 'Post link',
  'cmsFeed.idFrom.title': 'Post title',
  'cmsFeed.menu.label': 'Feed options',
  'cmsFeed.menu.open': 'Open feed in browser',
  'cmsFeed.menu.remove': 'Remove source',
  'cmsFeed.menu.replace': 'Replace link…',
  'cmsFeed.notFeedSource': '{collection} isn’t a feed source.',
  'cmsFeed.pageWithoutFeed': 'That page doesn’t name a feed. Paste the feed’s own address instead.',
  'cmsFeed.problem.badCharacter': 'This feed has a character that isn’t allowed in a feed (line {line}, column {column}).',
  'cmsFeed.problem.declarations': 'This feed declares its own entities, which Stacki doesn’t read for safety.',
  'cmsFeed.problem.malformed': 'This feed has a mistake in its markup (line {line}, column {column}).',
  'cmsFeed.problem.notFeed': 'That link opens a file, but not an RSS or Atom feed.',
  'cmsFeed.problem.notUtf8': 'This feed isn’t valid UTF-8 text.',
  'cmsFeed.problem.otherEncoding': 'This feed isn’t saved as UTF-8 text. Ask its owner to publish it as UTF-8.',
  'cmsFeed.problem.tooBig': 'This feed is built in a way that is too large to read safely (line {line}, column {column}).',
  'cmsFeed.problem.tooLarge': 'This feed is larger than 5 MB.',
  'cmsFeed.problem.tooManyItems': 'This feed has more than 1,000 posts.',
  'cmsFeed.refresh.done': {
    one: 'Feed updated: {count} post.',
    other: 'Feed updated: {count} posts.',
  },
  'cmsFeed.refresh.tooSoon': 'This feed was just updated. Try again in {seconds} seconds.',
  'cmsFeed.remove.tip': 'The saved copy of the posts goes too. Undo brings everything back.',
  'cmsFeed.replace.action': 'Replace',
  'cmsFeed.replace.title': 'Replace feed link',
  'cmsFeed.step.address': 'Feed or website address',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml',
  'cmsFeed.step.chooseFeed': 'Feed',
  'cmsFeed.step.chooseTip': 'This website offers {count} feeds. Choose one.',
  'cmsFeed.step.find': 'Find feed',
  'cmsFeed.step.idFrom': 'Page addresses from',
  'cmsFeed.step.itemsMax': 'Posts to keep',
  'cmsFeed.step.itemsMaxTip': 'The newest posts, up to 200.',
  'cmsFeed.step.plainTextTip': 'Posts are kept as plain text: their formatting is left out.',
  'cmsFeed.step.postCount': {
    one: '{count} post',
    other: '{count} posts',
  },
  'cmsFeed.step.preview': 'First posts of {title}',
  'cmsFeed.step.snapshot': 'Save a copy in the site',
  'cmsFeed.step.snapshotTip': 'If the feed can’t be reached when the site builds, this saved copy is used.',
  'cmsFeed.step.suggested': 'Suggested',
  'cmsFeed.undo.replace': 'Replace feed link',
} as const satisfies CatalogOf<`cmsFeed.${string}`>;

export type MessageKey = keyof typeof messages;
