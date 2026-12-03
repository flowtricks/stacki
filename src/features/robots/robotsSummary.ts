// The robots.txt panel's two shortcuts, worked out from the file's lines (owner request, 2026-12-03): the one-line
// summary at the top ("Open to Search engines and AI search. Closed to AI training.") and the presets that set many
// crawlers at once (Open to everyone, Block AI training, Private). A designer makes two or three decisions here, so
// the panel leads with them and leaves crawler-by-crawler detail to the rows below.
//
// A preset is one `access` edit, the same change a row's menu sends, so it is one review, one undo, and the confirm
// the editor already asks before a change shuts a search engine out or takes written path rules with it. Pure, so
// tests read it as data.
import { assert } from '../../../shared/core/assert';
import { CRAWLER_KINDS, crawlersOf, type CrawlerKind } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { everyoneRule, type RowAction } from './robotsInheritance';
import { crawlerChoice } from './robotsModel';

/** What a kind of crawler may read, as the summary says it. */
export type KindOpenness = 'open' | 'partly' | 'closed';

export interface KindSummary {
  readonly kind: CrawlerKind;
  readonly openness: KindOpenness;
}

/** Each listed kind of crawler and how open the file is to it, in the order the panel lists them. */
export function summarize(outline: RobotsOutline): readonly KindSummary[] {
  const everyone = everyoneRule(outline);
  const summaries = CRAWLER_KINDS.map((kind): KindSummary => {
    // What each crawler of the kind may read, its own rule or Everyone's: the kind is open or closed only when every
    // one of them is, whichever rule says so.
    const answers = new Set(
      crawlersOf(kind).map((crawler) => {
        const choice = crawlerChoice(outline, crawler.agent);
        return opennessOf(choice === 'default' ? everyone : choice);
      }),
    );
    assert(answers.size > 0, 'summarize: a kind names some crawlers');
    const [only] = answers;
    return { kind, openness: answers.size === 1 && only !== undefined ? only : 'partly' };
  });
  assert(summaries.length === CRAWLER_KINDS.length, 'summarize: one line per kind');
  return summaries;
}

function opennessOf(effective: 'allow' | 'block' | 'partly'): KindOpenness {
  if (effective === 'allow') {
    return 'open';
  }
  return effective === 'block' ? 'closed' : 'partly';
}

export const ROBOTS_PRESETS = ['open', 'block-training', 'private'] as const;
export type RobotsPreset = (typeof ROBOTS_PRESETS)[number];

/**
 * The one change a preset sends. Open and Private set Everyone and every crawler the file names on its own (so no
 * earlier exception survives the choice); Block AI training blocks the AI training crawlers and leaves the rest.
 */
export function presetAction(preset: RobotsPreset, outline: RobotsOutline): RowAction {
  switch (preset) {
    case 'open':
      return { agents: everyoneAndNamed(outline), access: 'allow' };
    case 'private':
      return { agents: everyoneAndNamed(outline), access: 'block' };
    case 'block-training': {
      const agents = crawlersOf('ai-training').map((crawler) => crawler.agent);
      assert(agents.length > 0, 'presetAction: AI training names some crawlers');
      return { agents, access: 'block' };
    }
    default: {
      const exhaustive: never = preset;
      return exhaustive;
    }
  }
}

// `*` first, then each crawler the file gives a group of its own, once each whatever its case, within the limit one
// change may name (the host refuses more).
function everyoneAndNamed(outline: RobotsOutline): readonly string[] {
  const seen = new Set<string>(['*']);
  const agents: string[] = ['*'];
  for (const group of outline.groups) {
    for (const agent of group.agents) {
      const key = agent.name.toLowerCase();
      if (agent.name !== '' && !seen.has(key) && agents.length < SEO_LIMITS.agentsPerEditMax) {
        seen.add(key);
        agents.push(agent.name);
      }
    }
  }
  assert(agents[0] === '*', 'everyoneAndNamed: Everyone leads');
  assert(agents.length <= SEO_LIMITS.agentsPerEditMax, 'everyoneAndNamed: within the limit one change may name');
  return agents;
}
