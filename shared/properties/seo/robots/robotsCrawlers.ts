// The crawlers the editor offers by name, each with what it is for. The tokens are the ones each company
// documents for robots.txt (checked December 2026: OpenAI, Anthropic, Perplexity, Google and Apple's own
// pages). Companies add and rename crawlers, so the list is a convenience and never a limit: any other name
// can be added, and groups already in a file are shown whatever they are called.

export const CRAWLER_KINDS = ['search', 'ai-training', 'ai-search'] as const;
export type CrawlerKind = (typeof CRAWLER_KINDS)[number];

export interface Crawler {
  readonly agent: string;
  /** The product a person knows it by. A brand name, the same in every language. */
  readonly name: string;
  readonly kind: CrawlerKind;
}

export const CRAWLERS = [
  { agent: 'Googlebot', name: 'Google', kind: 'search' },
  { agent: 'Bingbot', name: 'Bing', kind: 'search' },
  { agent: 'DuckDuckBot', name: 'DuckDuckGo', kind: 'search' },
  { agent: 'Applebot', name: 'Apple', kind: 'search' },
  { agent: 'GPTBot', name: 'OpenAI GPTBot', kind: 'ai-training' },
  { agent: 'ClaudeBot', name: 'Anthropic ClaudeBot', kind: 'ai-training' },
  { agent: 'Google-Extended', name: 'Google-Extended (Gemini)', kind: 'ai-training' },
  { agent: 'Applebot-Extended', name: 'Applebot-Extended', kind: 'ai-training' },
  { agent: 'CCBot', name: 'Common Crawl', kind: 'ai-training' },
  { agent: 'meta-externalagent', name: 'Meta', kind: 'ai-training' },
  { agent: 'Bytespider', name: 'ByteDance', kind: 'ai-training' },
  { agent: 'OAI-SearchBot', name: 'ChatGPT search', kind: 'ai-search' },
  { agent: 'ChatGPT-User', name: 'ChatGPT visits', kind: 'ai-search' },
  { agent: 'Claude-SearchBot', name: 'Claude search', kind: 'ai-search' },
  { agent: 'Claude-User', name: 'Claude visits', kind: 'ai-search' },
  { agent: 'PerplexityBot', name: 'Perplexity search', kind: 'ai-search' },
  { agent: 'Perplexity-User', name: 'Perplexity visits', kind: 'ai-search' },
] as const satisfies readonly Crawler[];

export function crawlersOf(kind: CrawlerKind): readonly Crawler[] {
  return CRAWLERS.filter((crawler) => crawler.kind === kind);
}

/** The name a person knows a token by, or the token itself. */
export function crawlerLabel(agent: string): string {
  return CRAWLERS.find((crawler) => crawler.agent.toLowerCase() === agent.toLowerCase())?.name ?? agent;
}
