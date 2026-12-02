// Which mark each crawler row starts with (owner request, 2026-12-02): the company's brand mark where simple-icons
// has one (src/ui/brandLogos/), else a Central icon in the same tile so rows align. Pure, so tests read it as data.
// Bing and OpenAI are the owner's own files; Common Crawl has no mark anywhere we may use (resources/brandLogos/NOTICE.md).
import { assert } from '../../../shared/core/assert';
import { CRAWLERS, type CrawlerKind } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { BrandSlug } from '../../ui/brandLogos/brandLogoTable';

/** The Central icons a crawler without a mark falls back to. */
export const CRAWLER_FALLBACK_ICONS = ['search', 'robot', 'globe'] as const;
export type CrawlerFallbackIcon = (typeof CRAWLER_FALLBACK_ICONS)[number];

export type CrawlerLook = { readonly kind: 'mark'; readonly slug: BrandSlug } | { readonly kind: 'icon'; readonly icon: CrawlerFallbackIcon };

type ListedAgent = (typeof CRAWLERS)[number]['agent'];

/** Every listed crawler, by its robots.txt token. A record over the list, so a new crawler is a compile error here. */
export const CRAWLER_LOOKS: Readonly<Record<ListedAgent, CrawlerLook>> = {
  Googlebot: { kind: 'mark', slug: 'google' },
  Bingbot: { kind: 'mark', slug: 'bing' },
  DuckDuckBot: { kind: 'mark', slug: 'duckduckgo' },
  Applebot: { kind: 'mark', slug: 'apple' },
  GPTBot: { kind: 'mark', slug: 'openai' },
  ClaudeBot: { kind: 'mark', slug: 'anthropic' },
  'Google-Extended': { kind: 'mark', slug: 'googlegemini' },
  'Applebot-Extended': { kind: 'mark', slug: 'apple' },
  CCBot: { kind: 'icon', icon: 'globe' },
  'meta-externalagent': { kind: 'mark', slug: 'meta' },
  Bytespider: { kind: 'mark', slug: 'bytedance' },
  'OAI-SearchBot': { kind: 'mark', slug: 'openai' },
  'ChatGPT-User': { kind: 'mark', slug: 'openai' },
  'Claude-SearchBot': { kind: 'mark', slug: 'claude' },
  'Claude-User': { kind: 'mark', slug: 'claude' },
  PerplexityBot: { kind: 'mark', slug: 'perplexity' },
  'Perplexity-User': { kind: 'mark', slug: 'perplexity' },
};

/** The look of a crawler row: its listed mark or icon, or the robot for a crawler the list does not know. */
export function crawlerLook(agent: string): CrawlerLook {
  assert(agent.length > 0, 'crawlerLook: a crawler has a name');
  const listed = CRAWLERS.find((crawler) => crawler.agent.toLowerCase() === agent.toLowerCase());
  return listed === undefined ? { kind: 'icon', icon: 'robot' } : CRAWLER_LOOKS[listed.agent];
}

/** The Central icon at the head of each kind's row. */
export const KIND_ICONS: Readonly<Record<CrawlerKind | 'everyone', 'globe' | 'search' | 'brain' | 'searchIntelligence'>> = {
  everyone: 'globe',
  search: 'search',
  'ai-training': 'brain',
  'ai-search': 'searchIntelligence',
};
