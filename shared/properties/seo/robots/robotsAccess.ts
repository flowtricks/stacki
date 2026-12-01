// What a robots.txt means for one crawler, as Google documents it: the crawler follows the groups that name
// it (several with one name are read as one), and only when none does, the `*` groups. Within them the longest
// matching path wins, and Allow wins a tie. Paths are matched from the start, with `*` for any run of
// characters and a closing `$` for the end of the address.
import { assert } from '../../../core/assert';
import { outlineRobots, type RobotsDocument, type RobotsGroup, type RobotsOutline, type RobotsRule } from './robotsDocument';
import { crawlersOf } from './robotsCrawlers';

export function groupNames(group: RobotsGroup, agent: string): boolean {
  const wanted = agent.toLowerCase();
  return group.agents.some((entry) => entry.name.toLowerCase() === wanted);
}

/** The groups a crawler follows: its own, else the general ones. */
export function groupsFor(outline: RobotsOutline, agent: string): readonly RobotsGroup[] {
  assert(agent.length > 0, 'A crawler is named');
  const own = outline.groups.filter((group) => groupNames(group, agent));
  return own.length > 0 ? own : outline.groups.filter((group) => groupNames(group, '*'));
}

// A linear wildcard match: a regular expression built from a file's own text could take exponential time.
export function pathMatches(pattern: string, path: string): boolean {
  assert(path.startsWith('/'), 'A matched path starts with a slash');
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  const [first = '', ...rest] = parts;
  if (!path.startsWith(first)) {
    return false;
  }
  let from = first.length;
  for (const [index, part] of rest.entries()) {
    if (anchored && index === rest.length - 1) {
      return path.length - part.length >= from && path.endsWith(part);
    }
    const found = path.indexOf(part, from);
    if (found < 0) {
      return false;
    }
    from = found + part.length;
  }
  return !anchored || from === path.length;
}

export function mayCrawl(rules: readonly RobotsRule[], path: string): boolean {
  assert(path.startsWith('/'), 'A crawled path starts with a slash');
  let best: { readonly length: number; readonly allow: boolean } | undefined;
  for (const rule of rules) {
    // An empty value states no rule: `Disallow:` is the customary way to allow everything.
    if (rule.path.length > 0 && pathMatches(rule.path, path)) {
      const allow = rule.kind === 'allow';
      if (best === undefined || rule.path.length > best.length || (rule.path.length === best.length && allow)) {
        best = { length: rule.path.length, allow };
      }
    }
  }
  return best?.allow ?? true;
}

/** `blocked`: the whole site; `partly`: some paths; `open`: no path is disallowed. */
export type CrawlerAccess = 'open' | 'partly' | 'blocked';

export function accessOf(outline: RobotsOutline, agent: string, home = '/'): CrawlerAccess {
  assert(home.startsWith('/'), 'A homepage path starts with a slash');
  const rules = groupsFor(outline, agent).flatMap((group) => group.rules);
  const disallowed = rules.filter((rule) => rule.kind === 'disallow' && rule.path.length > 0);
  if (disallowed.length === 0) {
    return 'open';
  }
  const everything = disallowed.some((rule) => rule.path === '/' || rule.path === '/*' || rule.path === '*');
  const exceptions = rules.some((rule) => rule.kind === 'allow' && rule.path.length > 0 && rule.path !== '/');
  return everything && !exceptions && !mayCrawl(rules, home) ? 'blocked' : 'partly';
}

/** The search engines whose crawlers are kept off the whole site. */
export function blockedSearchEngines(document: RobotsDocument): readonly string[] {
  const outline = outlineRobots(document);
  return crawlersOf('search')
    .filter((crawler) => accessOf(outline, crawler.agent) === 'blocked')
    .map((crawler) => crawler.name);
}

/** Search engines `next` shuts out that `previous` let in: what a change should be confirmed for. */
export function newlyBlockedSearchEngines(previous: RobotsDocument, next: RobotsDocument): readonly string[] {
  const before = new Set(blockedSearchEngines(previous));
  return blockedSearchEngines(next).filter((name) => !before.has(name));
}
