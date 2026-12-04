// What each setting in the robots.txt panel explains (owner request, 2026-12-03): every concept a designer could
// trip on carries a "?" right of its label with one or two plain sentences, and a setting that needs none says why
// here instead. Each element the panel draws for a setting is marked `data-robots-setting="<id>"`, and
// robotsEditorChromium.test.js checks that every marked element shows its help or is listed as self-explanatory,
// so a new row cannot ship without one or the other.
import type { MessageKey } from '../../lib/i18n/localeContext';

export type RobotsHelp = { readonly kind: 'help'; readonly key: MessageKey } | { readonly kind: 'self'; readonly reason: string };

export const ROBOTS_HELP = {
  summary: { kind: 'help', key: 'seo.robots.summaryHelp' },
  presets: {
    kind: 'self',
    reason: 'The "Who can visit" heading beside it carries one tip that explains the presets too, so the head shows one "?", not two.',
  },
  who: { kind: 'help', key: 'seo.robots.whoHelp' },
  everyone: { kind: 'help', key: 'seo.robots.everyoneHelp' },
  search: { kind: 'help', key: 'seo.robots.searchHelp' },
  'ai-training': { kind: 'help', key: 'seo.robots.aiTrainingHelp' },
  'ai-search': { kind: 'help', key: 'seo.robots.aiSearchHelp' },
  crawler: { kind: 'help', key: 'seo.robots.crawlerHelp' },
  other: { kind: 'help', key: 'seo.robots.otherHelp' },
  'block-other': { kind: 'help', key: 'seo.robots.blockOtherHelp' },
  rules: { kind: 'help', key: 'seo.robots.rulesHelp' },
  'rule-kind': {
    kind: 'self',
    reason: 'Its Block or Allow menu says what each choice does under it, and the section title explains rules; a control that shows its value carries no tip.',
  },
  'rule-group': { kind: 'self', reason: 'It names the crawlers the rules below it are for; the section title explains rules.' },
  sitemap: { kind: 'help', key: 'seo.robots.sitemapHelp' },
  preview: { kind: 'self', reason: 'A button that shows the file this panel writes, with nothing to set.' },
} as const satisfies Readonly<Record<string, RobotsHelp>>;

export type RobotsSetting = keyof typeof ROBOTS_HELP;
