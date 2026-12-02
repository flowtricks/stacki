// "Who can visit" as inheritance (owner request, 2026-12-02): every crawler follows a rule from above unless it has
// its own. Everyone is the root; a group (Search engines, AI training, AI search) can set one rule for all its
// crawlers; a crawler follows its group's rule when the group has one, else Everyone's. Only what differs from the
// rule above is drawn as a choice, so a screen of "Same as everyone" menus becomes a quiet list with the exceptions
// standing out.
//
// robots.txt has no group rule of its own: a crawler either names its own group in the file or follows `*`. So this
// reads the rules from the file and never changes what a choice writes (each action is the same `access` edit the
// editor always made, so the file is byte for byte what it was for the same settings):
// - a group whose crawlers all follow `*` inherits from Everyone;
// - a group whose crawlers all have their own answer, with one answer (Allowed or Blocked) held by more of them than
//   any other, has that as its rule: those crawlers inherit from the group, the rest are their own exceptions;
// - any other group (some follow `*`, or a tie) has no rule: its crawlers follow Everyone or show their own answer.
// Pure, so tests read it as data.
import { assert } from '../../../shared/core/assert';
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { AccessChoice } from '../../../shared/properties/seo/robots/robotsEdits';
import { crawlerChoice, type CrawlerChoice } from './robotsModel';

/** What a crawler may do, as a row shows it: all pages, none, or some (path rules). */
export type Effective = Exclude<CrawlerChoice, 'default'>;

/** Where an inheriting row's rule comes from. */
export type RuleSource = 'everyone' | 'group';

/**
 * A row's rule: inherited (shown quietly, with where from), its own (shown plainly, with a fill and a reset), or, for
 * a group whose crawlers disagree with no rule among them, mixed.
 */
export type RowRule =
  | { readonly kind: 'inherit'; readonly from: RuleSource; readonly effective: Effective }
  | { readonly kind: 'own'; readonly choice: Effective }
  | { readonly kind: 'mixed' };

export interface CrawlerRule {
  readonly agent: string;
  readonly rule: RowRule;
}

export interface GroupRules {
  readonly rule: RowRule;
  readonly crawlers: readonly CrawlerRule[];
}

/** One edit a row asks for: the crawlers it names and the access they get, as the editor always wrote it. */
export interface RowAction {
  readonly agents: readonly string[];
  readonly access: AccessChoice;
}

/** Everyone's answer: the `*` group's, else allowed (a file with no `*` group lets every crawler in). */
export function everyoneRule(outline: RobotsOutline): Effective {
  const choice = crawlerChoice(outline, '*');
  assert(choice !== 'default', 'everyoneRule: Everyone is the root and follows no one');
  return choice;
}

// The group's own answer: the one held by more of its crawlers than any other, when every crawler has its own.
function groupChoice(choices: readonly CrawlerChoice[]): 'allow' | 'block' | undefined {
  if (choices.some((choice) => choice === 'default')) {
    return undefined;
  }
  const allowed = choices.filter((choice) => choice === 'allow').length;
  const blocked = choices.filter((choice) => choice === 'block').length;
  const partly = choices.length - allowed - blocked;
  if (allowed > blocked) {
    return allowed > partly ? 'allow' : undefined;
  }
  if (blocked > allowed) {
    return blocked > partly ? 'block' : undefined;
  }
  return undefined;
}

/** The rule of a group and of each of its crawlers. */
export function groupRules(outline: RobotsOutline, agents: readonly string[]): GroupRules {
  assert(agents.length > 0, 'groupRules: a group names some crawlers');
  const everyone = everyoneRule(outline);
  const choices = agents.map((agent) => crawlerChoice(outline, agent));
  const own = groupChoice(choices);
  const crawlers = agents.map((agent, index): CrawlerRule => {
    const choice = choices[index];
    assert(choice !== undefined, 'groupRules: a choice for every crawler');
    if (choice === 'default') {
      return { agent, rule: { kind: 'inherit', from: 'everyone', effective: everyone } };
    }
    if (choice === own) {
      return { agent, rule: { kind: 'inherit', from: 'group', effective: own } };
    }
    return { agent, rule: { kind: 'own', choice } };
  });
  let rule: RowRule = { kind: 'mixed' };
  if (own !== undefined) {
    rule = { kind: 'own', choice: own };
  } else if (choices.every((choice) => choice === 'default')) {
    rule = { kind: 'inherit', from: 'everyone', effective: everyone };
  }
  assert(crawlers.length === agents.length, 'groupRules: one rule per crawler');
  return { rule, crawlers };
}

/** The rule of a crawler outside the listed groups: its own answer, else Everyone's. */
export function loneRule(outline: RobotsOutline, agent: string): RowRule {
  const choice = crawlerChoice(outline, agent);
  return choice === 'default' ? { kind: 'inherit', from: 'everyone', effective: everyoneRule(outline) } : { kind: 'own', choice };
}

/** Whether a row differs from the rule above it, and so is drawn as an exception with a reset. */
export function isOverride(rule: RowRule): boolean {
  return rule.kind === 'own';
}

/** A group's crawlers that differ from the group's rule (or from Everyone's): what makes it worth opening. */
export function exceptionsOf(rules: GroupRules): readonly string[] {
  return rules.crawlers.filter((crawler) => crawler.rule.kind === 'own').map((crawler) => crawler.agent);
}

/** Setting a group's rule: every crawler in it gets that answer, as the group's menu always wrote. */
export function chooseGroup(agents: readonly string[], access: 'allow' | 'block'): RowAction {
  assert(agents.length > 0, 'chooseGroup: a group names some crawlers');
  return { agents, access };
}

/** Resetting a group to Everyone: every crawler in it follows `*` again. */
export function resetGroup(agents: readonly string[]): RowAction {
  assert(agents.length > 0, 'resetGroup: a group names some crawlers');
  return { agents, access: 'default' };
}

/** Setting one crawler's own answer. */
export function chooseCrawler(agent: string, access: 'allow' | 'block'): RowAction {
  assert(agent.length > 0, 'chooseCrawler: a crawler is named');
  return { agents: [agent], access };
}

/**
 * Resetting one crawler to the rule above it: its group's answer when the group has a rule (written as the crawler's
 * own line, the only way robots.txt can say it), else Everyone's (the crawler's own lines go).
 */
export function resetCrawler(agent: string, group: RowRule | undefined): RowAction {
  assert(agent.length > 0, 'resetCrawler: a crawler is named');
  if (group !== undefined && group.kind === 'own') {
    assert(group.choice !== 'partly', 'resetCrawler: a group rule is Allowed or Blocked');
    return { agents: [agent], access: group.choice };
  }
  return { agents: [agent], access: 'default' };
}
