// The changes the visual robots.txt editor can make, as data. A change names what the person did, never new
// file text, and this module is the only thing that turns it into lines, so a request can write nothing but
// these: the renderer applies it to draw at once, and the host applies it again to the file on disk (and, in
// Studio, that is all a request without code permission can do). Lines are addressed by number against the
// revision the change was made from. Every line the change does not own stays byte for byte.
import { assert } from '../../../core/assert';
import { count, list, record, text } from '../../../core/boundary';
import { err, ok, type Result } from '../../../core/result';
import { SEO_LIMITS } from '../seoLimits';
import { crawlerName, robotsPath, webAddress } from '../seoValues';
import { outlineRobots, readRobotsLine, robotsEnding, type RobotsDocument, type RobotsGroup, type RobotsLine, type RobotsOutline } from './robotsDocument';
import { groupNames } from './robotsAccess';

export const ACCESS_CHOICES = ['allow', 'block', 'default'] as const;
export type AccessChoice = (typeof ACCESS_CHOICES)[number];

export type RobotsEdit =
  /** `block` and `allow` give each crawler its own answer; `default` removes it, so it follows the general rules. */
  | { readonly op: 'access'; readonly agents: readonly string[]; readonly access: AccessChoice }
  | { readonly op: 'add-rule'; readonly group: number; readonly kind: 'allow' | 'disallow'; readonly path: string }
  /** Several rules of one kind at once (pages picked together): one change, one review, one undo. */
  | { readonly op: 'add-rules'; readonly group: number; readonly kind: 'allow' | 'disallow'; readonly paths: readonly string[] }
  | { readonly op: 'set-rule'; readonly line: number; readonly kind: 'allow' | 'disallow'; readonly path: string }
  | { readonly op: 'remove-rule'; readonly line: number }
  | { readonly op: 'remove-group'; readonly group: number }
  | { readonly op: 'add-sitemap'; readonly url: string }
  /** The address a `Sitemap` line names, changed where it stands. */
  | { readonly op: 'set-sitemap'; readonly line: number; readonly url: string }
  | { readonly op: 'remove-sitemap'; readonly line: number };

function ruleKind(input: unknown): 'allow' | 'disallow' {
  if (input === 'allow' || input === 'disallow') {
    return input;
  }
  throw new Error('A rule allows or disallows');
}

export function parseRobotsEdit(input: unknown): RobotsEdit {
  const value = record(input);
  const op = text(value['op']);
  switch (op) {
    case 'access': {
      const agents = list(crawlerName)(value['agents']);
      if (agents.length === 0 || agents.length > SEO_LIMITS.agentsPerEditMax) {
        throw new Error('A change names between one crawler and the limit');
      }
      const access = ACCESS_CHOICES.find((choice) => choice === value['access']);
      if (access === undefined) {
        throw new Error('Unknown access choice');
      }
      return { op, agents, access };
    }
    case 'add-rule':
      return { op, group: count(value['group']), kind: ruleKind(value['kind']), path: robotsPath(value['path']) };
    case 'add-rules': {
      const paths = list(robotsPath)(value['paths']);
      if (paths.length === 0 || paths.length > SEO_LIMITS.rulesPerEditMax) {
        throw new Error('A change adds between one rule and the limit');
      }
      return { op, group: count(value['group']), kind: ruleKind(value['kind']), paths };
    }
    case 'set-rule':
      return { op, line: count(value['line']), kind: ruleKind(value['kind']), path: robotsPath(value['path']) };
    case 'remove-rule':
      return { op, line: count(value['line']) };
    case 'remove-group':
      return { op, group: count(value['group']) };
    case 'add-sitemap':
      return { op, url: webAddress(value['url']) };
    case 'set-sitemap':
      return { op, line: count(value['line']), url: webAddress(value['url']) };
    case 'remove-sitemap':
      return { op, line: count(value['line']) };
    default:
      throw new Error('Unknown robots.txt change');
  }
}

export type RobotsEditFailure = 'stale';

const NAMES = { agent: 'User-agent', allow: 'Allow', disallow: 'Disallow', sitemap: 'Sitemap' } as const;

// The spelling the file already uses for a directive (`user-agent`, `User-Agent`), so new lines match it.
function spelled(document: RobotsDocument, field: keyof typeof NAMES): string {
  const wanted = field === 'agent' ? 'user-agent' : field;
  const found = document.lines.find((line) => line.field === wanted);
  const written = found === undefined ? undefined : /^\s*([A-Za-z-]+)\s*:/.exec(found.raw)?.[1];
  return written ?? NAMES[field];
}

function made(raw: string, end: string): RobotsLine {
  return readRobotsLine(raw, end);
}

// A directive rewritten keeps its indentation, spelling, spacing and trailing comment.
function rewritten(line: RobotsLine, name: string, value: string): RobotsLine {
  const match = /^(\s*)[A-Za-z0-9_-]+(\s*:[ \t]*)([^#]*?)([ \t]*)(#.*)?$/.exec(line.raw);
  assert(match !== null, 'A rewritten line is a directive');
  const [, indent = '', colon = ': ', old = '', gap = '', comment = ''] = match;
  const separator = old.length === 0 && !/[ \t]$/.test(colon) ? `${colon} ` : colon;
  const spacing = comment.length > 0 && gap.length === 0 ? ' ' : gap;
  return made(`${indent}${name}${separator}${value}${spacing}${comment}`, line.end);
}

// Inserts lines at `index`, giving the line before an ending when the file had none there.
function inserted(document: RobotsDocument, index: number, texts: readonly string[]): RobotsDocument {
  assert(index >= 0, 'An insertion is inside the file');
  assert(index <= document.lines.length, 'An insertion is inside the file');
  const end = robotsEnding(document);
  const before = document.lines.slice(0, index);
  const last = before.at(-1);
  const closed = last !== undefined && last.end === '' ? [...before.slice(0, -1), { ...last, end }] : before;
  const added = texts.map((raw) => made(raw, end));
  return { ...document, lines: [...closed, ...added, ...document.lines.slice(index)] };
}

function without(document: RobotsDocument, removed: ReadonlySet<number>): RobotsDocument {
  assert(removed.size <= document.lines.length, 'No more lines go than the file has');
  return { ...document, lines: document.lines.filter((_line, index) => !removed.has(index)) };
}

// The last line a group owns: its last rule, other directive or crawler name.
function groupEnd(group: RobotsGroup): number {
  assert(group.agents.length > 0, 'Every group names a crawler');
  return Math.max(...group.agents.map((entry) => entry.line), ...group.rules.map((rule) => rule.line), ...group.others.map((other) => other.line));
}

// Every line of a group: its directives, and the comments between them that are about nothing else.
function groupLines(group: RobotsGroup): readonly number[] {
  return [...group.agents, ...group.rules, ...group.others].map((entry) => entry.line);
}

// Removing whole lines can leave two blank lines together, or one at the top; only blanks next to the removal go.
function tidied(document: RobotsDocument, removed: ReadonlySet<number>): RobotsDocument {
  assert(
    [...removed].every((line) => line >= 0),
    'Removed lines are lines of the file',
  );
  const gone = new Set(removed);
  const blank = (index: number): boolean => document.lines[index]?.raw.trim() === '';
  const first = Math.min(...removed);
  const last = Math.max(...removed);
  if (removed.size > 0 && blank(last + 1) && (first === 0 || blank(first - 1))) {
    gone.add(last + 1);
  } else if (removed.size > 0 && last === document.lines.length - 1 && blank(first - 1)) {
    gone.add(first - 1);
  }
  return without(document, gone);
}

function appendGroup(document: RobotsDocument, agents: readonly string[], rules: readonly string[]): RobotsDocument {
  assert(agents.length > 0, 'A new group names a crawler');
  const outline = outlineRobots(document);
  const last = outline.groups.at(-1);
  // After the last group, ahead of any closing sitemap lines.
  const at = last === undefined ? document.lines.length : groupEnd(last) + 1;
  const lines = [...agents.map((agent) => `${spelled(document, 'agent')}: ${agent}`), ...rules];
  const previous = document.lines[at - 1];
  const next = document.lines[at];
  const lead = previous !== undefined && previous.raw.trim() !== '' ? [''] : [];
  const trail = next !== undefined && next.raw.trim() !== '' ? [''] : [];
  return inserted(document, at, [...lead, ...lines, ...trail]);
}

// Takes `agent` out of every group naming it. A group left with no crawler goes, with its rules.
function removeAgent(document: RobotsDocument, agent: string): RobotsDocument {
  assert(agent.length > 0, 'A removed crawler is named');
  const outline = outlineRobots(document);
  const removed = new Set<number>();
  for (const group of outline.groups) {
    if (groupNames(group, agent)) {
      const named = group.agents.filter((entry) => entry.name.toLowerCase() === agent.toLowerCase());
      const lines = named.length === group.agents.length ? groupLines(group) : named.map((entry) => entry.line);
      for (const line of lines) {
        removed.add(line);
      }
    }
  }
  return removed.size === 0 ? document : tidied(document, removed);
}

// A group only `agents` use is rewritten where it stands, so its place, comments and other directives stay.
function replaceRules(document: RobotsDocument, group: RobotsGroup, rule: string): RobotsDocument {
  assert(/^[A-Za-z-]+: \/$/.test(rule), 'A whole-site rule is one directive');
  const [first, ...rest] = group.rules;
  if (first === undefined) {
    return inserted(document, Math.max(...group.agents.map((entry) => entry.line)) + 1, [rule]);
  }
  const line = document.lines[first.line];
  assert(line !== undefined, 'A rule is a line of the file');
  const [name = '', value = ''] = rule.split(': ');
  const changed = { ...document, lines: document.lines.map((each, index) => (index === first.line ? rewritten(line, name, value) : each)) };
  return without(changed, new Set(rest.map((each) => each.line)));
}

function setAccess(document: RobotsDocument, agents: readonly string[], access: AccessChoice): RobotsDocument {
  assert(agents.length > 0, 'An access change names a crawler');
  if (access === 'default') {
    return agents.reduce(removeAgent, document);
  }
  const kind = access === 'block' ? 'disallow' : 'allow';
  const rule = `${spelled(document, kind)}: /`;
  const wanted = new Set(agents.map((agent) => agent.toLowerCase()));
  const outline = outlineRobots(document);
  const touching = outline.groups.filter((group) => group.agents.some((entry) => wanted.has(entry.name.toLowerCase())));
  const [only] = touching;
  const exclusive =
    only !== undefined && touching.length === 1 && only.agents.every((entry) => wanted.has(entry.name.toLowerCase())) && only.agents.length === wanted.size;
  if (exclusive) {
    return replaceRules(document, only, rule);
  }
  // Otherwise each named crawler leaves the groups it shares and gets one group together.
  return appendGroup(agents.reduce(removeAgent, document), agents, [rule]);
}

function ruleLine(outline: RobotsOutline, line: number): boolean {
  assert(Number.isSafeInteger(line), 'A line is addressed by number');
  return outline.groups.some((group) => group.rules.some((rule) => rule.line === line));
}

function replaced(document: RobotsDocument, index: number, next: RobotsLine): RobotsDocument {
  return { ...document, lines: document.lines.map((line, each) => (each === index ? next : line)) };
}

// New rules go after the group's last line, each path once, none the group already has with the same kind; a
// change that adds nothing new leaves the file as it is.
function addRules(
  document: RobotsDocument,
  outline: RobotsOutline,
  edit: Extract<RobotsEdit, { readonly op: 'add-rules' }>,
): Result<RobotsDocument, RobotsEditFailure> {
  assert(edit.paths.length > 0, 'addRules: a change adds a rule');
  assert(edit.paths.length <= SEO_LIMITS.rulesPerEditMax, 'addRules: a change adds no more rules than the limit');
  const group = outline.groups[edit.group];
  if (group === undefined && edit.group !== outline.groups.length) {
    return err('stale');
  }
  const had = new Set((group?.rules ?? []).filter((rule) => rule.kind === edit.kind).map((rule) => rule.path));
  const fresh = [...new Set(edit.paths)].filter((path) => !had.has(path));
  if (fresh.length === 0) {
    return ok(document);
  }
  const lines = fresh.map((path) => `${spelled(document, edit.kind)}: ${path}`);
  // The index after the last group starts a general group, as one rule does.
  return ok(group === undefined ? appendGroup(document, ['*'], lines) : inserted(document, groupEnd(group) + 1, lines));
}

/** The document after `edit`. `stale`: the change names a line or group the file does not have. */
export function applyRobotsEdit(document: RobotsDocument, edit: RobotsEdit): Result<RobotsDocument, RobotsEditFailure> {
  const outline = outlineRobots(document);
  switch (edit.op) {
    case 'access':
      return ok(setAccess(document, edit.agents, edit.access));
    case 'add-rule': {
      const group = outline.groups[edit.group];
      // The index after the last group starts a general group, for a file with no rules for everyone yet.
      if (edit.group === outline.groups.length) {
        return ok(appendGroup(document, ['*'], [`${spelled(document, edit.kind)}: ${edit.path}`]));
      }
      if (group === undefined) {
        return err('stale');
      }
      return ok(inserted(document, groupEnd(group) + 1, [`${spelled(document, edit.kind)}: ${edit.path}`]));
    }
    case 'add-rules':
      return addRules(document, outline, edit);
    case 'set-rule': {
      const line = document.lines[edit.line];
      return line !== undefined && ruleLine(outline, edit.line)
        ? ok(replaced(document, edit.line, rewritten(line, spelled(document, edit.kind), edit.path)))
        : err('stale');
    }
    case 'remove-rule':
      return ruleLine(outline, edit.line) ? ok(without(document, new Set([edit.line]))) : err('stale');
    case 'remove-group': {
      const group = outline.groups[edit.group];
      return group === undefined ? err('stale') : ok(tidied(document, new Set(groupLines(group))));
    }
    case 'add-sitemap': {
      if (outline.sitemaps.some((entry) => entry.url === edit.url)) {
        return ok(document);
      }
      const line = `${spelled(document, 'sitemap')}: ${edit.url}`;
      const lastSitemap = outline.sitemaps.at(-1);
      if (lastSitemap !== undefined) {
        return ok(inserted(document, lastSitemap.line + 1, [line]));
      }
      const last = document.lines.at(-1);
      return ok(inserted(document, document.lines.length, last !== undefined && last.raw.trim() !== '' ? ['', line] : [line]));
    }
    case 'set-sitemap': {
      const line = document.lines[edit.line];
      return line !== undefined && outline.sitemaps.some((entry) => entry.line === edit.line)
        ? ok(replaced(document, edit.line, rewritten(line, spelled(document, 'sitemap'), edit.url)))
        : err('stale');
    }
    case 'remove-sitemap':
      return outline.sitemaps.some((entry) => entry.line === edit.line) ? ok(tidied(document, new Set([edit.line]))) : err('stale');
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

/** A new site's robots.txt: everyone may crawl, and the sitemap is named when its address is known. */
export function starterRobots(sitemapUrl: string | undefined): string {
  const sitemap = sitemapUrl === undefined ? '' : `\nSitemap: ${webAddress(sitemapUrl)}\n`;
  return `User-agent: *\nAllow: /\n${sitemap}`;
}
