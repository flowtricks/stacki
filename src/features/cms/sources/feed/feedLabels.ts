// The feed step's words for choices: where page addresses come from, and each feed format's name.
import type { FeedFormat, FeedIdSource } from '../../../../../shared/properties/dataSources/feed/feedRead';
import { FEED_ID_SOURCES } from '../../../../../shared/properties/dataSources/feed/feedRead';
import type { Translator } from '../../../../lib/i18n/localeContext';
import type { DropdownOption } from '../../../../ui/Dropdown';

export function idSourceOptions(suggested: FeedIdSource | undefined, translate: Translator): DropdownOption<FeedIdSource>[] {
  return FEED_ID_SOURCES.map((source) => ({
    value: source,
    label: idSourceLabel(source, translate),
    ...(source === suggested ? { hint: translate('cmsFeed.step.suggested') } : {}),
  }));
}

export function idSourceLabel(source: FeedIdSource, translate: Translator): string {
  switch (source) {
    case 'link':
      return translate('cmsFeed.idFrom.link');
    case 'guid':
      return translate('cmsFeed.idFrom.guid');
    case 'title':
      return translate('cmsFeed.idFrom.title');
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}

export function formatLabel(format: FeedFormat, translate: Translator): string {
  switch (format) {
    case 'rss':
      return translate('cmsFeed.format.rss');
    case 'rdf':
      return translate('cmsFeed.format.rdf');
    case 'atom':
      return translate('cmsFeed.format.atom');
    default: {
      const exhaustive: never = format;
      return exhaustive;
    }
  }
}
