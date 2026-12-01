// The unused-selector analysis: given every stylesheet region, every other
// project text and a way to search installed packages, decide for each
// selector whether anything can still produce the names it requires.
//
// Where a selector can match decides which texts count:
// - A global selector (a stylesheet, `<style is:global>`, `is:inline`) can
//   match any element, so a mention anywhere protects it.
// - A scoped selector matches only elements its own component renders. Another
//   component's static `class="…"` cannot reach them, so those values are left
//   out — that is what finds `.title` dead in Card while Hero still uses its own
//   `.title`. Scripts, data, packages and the file itself still count. A
//   component that computes its classes or spreads attributes takes classes
//   from its callers, so for it every mention counts again.
//
// Then the project-wide facts that can break the proof (taintOf) turn a would-be
// `unused` into `unknown`, naming the file and the reason.
import { createHash } from 'node:crypto';
import { assert } from '../../shared/core/assert';
import { described, englishText, messageRef, type Described, type MessageKey, type MessageRef } from '../../shared/properties/i18n/messageRef';
import { toDigest } from '../../shared/core/brand';
import { keepMatcher, stylesheetLockMatcher, type StyleKeepList } from '../../shared/properties/styleKeepList';
import { BLOCK_ATTRIBUTES } from '../../shared/page/blockAttributes';
import {
  SELECTOR_USAGE_LIMITS,
  selectorEntryId,
  type SelectorEntry,
  type SelectorFileDigest,
  type SelectorNote,
  type SelectorReport,
  type SelectorVerdict,
} from '../../shared/properties/selectorUsage';
import {
  asksAbout,
  assembledPiece,
  emptyHits,
  interestIsEmpty,
  mentionInterest,
  mergeHits,
  remainingInterest,
  scanMentions,
  type MentionHits,
  type MentionInterest,
} from './selectorMentions';
import { linkedSites } from './selectorFlow';
import { cssFileRegion, readRegionRules, type AstroSheet, type RuleSelector, type StyleRegion } from './selectorSheets';

export interface ProjectText {
  readonly rel: string;
  readonly text: string;
}

/** What searching installed packages found, or why it could not finish. */
export type PackageScan =
  | { readonly kind: 'complete'; readonly hits: MentionHits }
  /** Answered from earlier searches only; `unanswered` is what no search has looked for yet. */
  | { readonly kind: 'pending'; readonly hits: MentionHits; readonly unanswered: MentionInterest }
  | { readonly kind: 'incomplete'; readonly reason: string; readonly reasonRef?: MessageRef | undefined };

export interface UsageInput {
  /** Plain stylesheet files, by project-relative path. */
  readonly stylesheets: readonly ProjectText[];
  readonly astro: readonly AstroSheet[];
  /** Every other project text: scripts, data, content, HTML. */
  readonly others: readonly ProjectText[];
  readonly keepList: StyleKeepList;
  /** Project files that could not be read; each makes the proof incomplete. */
  readonly unreadable: readonly SelectorNote[];
}

/** The report plus what a cleanup needs to edit: the rule positions behind each entry. */
export interface UsageAnalysis {
  readonly report: SelectorReport;
  readonly selectors: ReadonlyMap<string, RuleSelector>;
  /** The file text each analysed region came from. */
  readonly sources: ReadonlyMap<string, string>;
}

export async function analyzeSelectorUsage(input: UsageInput, scanPackages: (interest: MentionInterest) => Promise<PackageScan>): Promise<UsageAnalysis> {
  const notes: SelectorNote[] = [...input.unreadable];
  const sources = new Map<string, string>();
  const regions: StyleRegion[] = [];
  for (const sheet of input.stylesheets) {
    sources.set(sheet.rel, sheet.text);
    regions.push(cssFileRegion(sheet.rel, sheet.text));
  }
  const astroByRel = new Map<string, AstroSheet>();
  for (const sheet of input.astro) {
    astroByRel.set(sheet.rel, sheet);
    if (sheet.unreadable !== undefined) {
      // i18n-ignore: the English diagnostic for logs and old readers; the Selectors panel shows the message reference beside it (electron/properties/selectorUsage.ts notes).
      notes.push({ rel: sheet.rel, message: `Its styles were not checked: ${sheet.unreadable.message}`, messageRef: sheet.unreadable.messageRef });
    }
    regions.push(...sheet.regions);
  }
  const rules = readRules(regions, notes);
  const interest = mentionInterest(new Set(rules.flatMap((rule) => rule.names)));
  const scans = scanProject(input, interest);
  const packages = interestIsEmpty(remainingInterest(interest, scans.foreign))
    ? ({ kind: 'complete', hits: emptyHits() } as const)
    : await scanPackages(remainingInterest(interest, scans.foreign));
  const taint = taintOf(input, packages);
  const keep = keepMatcher(input.keepList);
  const locked = stylesheetLockMatcher(input.keepList);
  const entries: SelectorEntry[] = [];
  const selectors = new Map<string, RuleSelector>();
  // Merged once per scope, not once per selector: a site has thousands of
  // selectors and a handful of scopes.
  const hitsByScope = new Map<string, MentionHits>();
  for (const rule of rules) {
    const sheet = astroByRel.get(rule.region.rel);
    const scopeKey = rule.region.scope === 'global' || sheet?.dynamicClass === true ? '' : rule.region.rel;
    const hits = hitsByScope.get(scopeKey) ?? hitsFor(rule.region, sheet, scans, packages);
    hitsByScope.set(scopeKey, hits);
    const unanswered = packages.kind === 'pending' ? packages.unanswered : undefined;
    const verdict = lockedVerdict(verdictOf(rule, hits, taintFor(rule.region, sheet, taint), unanswered, keep), {
      locked: locked(rule.region.rel),
      names: rule.names,
    });
    const id = selectorEntryId({ rel: rule.region.rel, block: rule.region.block, offset: rule.ruleStart, index: rule.index });
    assert(!selectors.has(id), 'analyzeSelectorUsage: entry ids are unique');
    selectors.set(id, rule);
    entries.push({
      id,
      rel: rule.region.rel,
      line: rule.line,
      selector: rule.text.slice(0, SELECTOR_USAGE_LIMITS.selectorCharsMax),
      scope: rule.region.scope,
      verdict,
    });
  }
  for (const sheet of input.astro) {
    if (sheet.regions.length > 0) {
      sources.set(sheet.rel, sheet.source);
    }
  }
  const files: SelectorFileDigest[] = [...sources].map(([rel, text]) => ({ rel, digest: digestOf(text) }));
  assert(entries.length === selectors.size, 'analyzeSelectorUsage: one entry per selector');
  return { report: { entries, notes: notes.slice(0, SELECTOR_USAGE_LIMITS.notesMax), files }, selectors, sources };
}

export function digestOf(text: string) {
  return toDigest(createHash('sha256').update(text).digest('hex'));
}

interface ProjectScans {
  /** Every mention in the project: what protects a global selector. */
  readonly all: MentionHits;
  /** Mentions that can reach another component's elements. */
  readonly foreign: MentionHits;
  /** Each component's mentions of its own names. */
  readonly own: ReadonlyMap<string, MentionHits>;
}

function scanProject(input: UsageInput, interest: MentionInterest): ProjectScans {
  const all = emptyHits();
  const foreign = emptyHits();
  const own = new Map<string, MentionHits>();
  for (const other of input.others) {
    scanMentions(other.text, interest, foreign);
  }
  mergeHits(all, foreign);
  for (const sheet of input.astro) {
    const hits = emptyHits();
    scanMentions(sheet.ownText, interest, hits);
    own.set(sheet.rel, hits);
    mergeHits(all, hits);
    scanMentions(sheet.foreignText, interest, foreign);
  }
  // Pair assertion: foreign texts are the own texts with values blanked, so
  // they can never mention more.
  assert(foreign.words.size <= all.words.size, 'scanProject: foreign mentions are a subset of all mentions');
  return { all, foreign, own };
}

function hitsFor(region: StyleRegion, sheet: AstroSheet | undefined, scans: ProjectScans, packages: PackageScan): MentionHits {
  const hits = emptyHits();
  if (region.scope === 'global') {
    mergeHits(hits, scans.all);
  } else {
    assert(sheet !== undefined, 'hitsFor: a scoped region belongs to an .astro file');
    if (sheet.dynamicClass) {
      mergeHits(hits, scans.all);
    } else {
      mergeHits(hits, scans.foreign);
      const own = scans.own.get(sheet.rel);
      assert(own !== undefined, 'hitsFor: every .astro file was scanned');
      mergeHits(hits, own);
    }
  }
  if (packages.kind !== 'incomplete') {
    mergeHits(hits, packages.hits);
  }
  return hits;
}

// An explicit stylesheet lock is the user's decision to retain its selectors, so a locked stylesheet's
// selectors are all `kept`, whatever their shape or whether the project uses them: the lock is the
// authority, not the proof. A selector that was unused or unknown keeps the names it was missing; one in use
// (or still being checked) is held by the names it requires, and a used one is marked `inUse` so unlocking
// its stylesheet never has to lock it by name. Selectors with no class or id are not listed at all.
function lockedVerdict(verdict: SelectorVerdict, sheet: { readonly locked: boolean; readonly names: readonly string[] }): SelectorVerdict {
  if (!sheet.locked) {
    return verdict;
  }
  switch (verdict.kind) {
    case 'unused':
    case 'unknown':
    case 'checking':
      assert(verdict.names.length > 0, 'lockedVerdict: a protected selector names what is missing');
      return { kind: 'kept', names: verdict.names };
    case 'used':
      assert(sheet.names.length > 0, 'lockedVerdict: a used selector requires names');
      return { kind: 'kept', names: sheet.names, inUse: true };
    case 'kept':
    case 'untracked':
      return verdict;
    default: {
      const exhaustive: never = verdict;
      return exhaustive;
    }
  }
}

function verdictOf(
  rule: RuleSelector,
  hits: MentionHits,
  taint: Weakness | undefined,
  unanswered: MentionInterest | undefined,
  keep: (name: string) => boolean,
): SelectorVerdict {
  if (rule.names.length === 0) {
    return { kind: 'untracked' };
  }
  const absent = rule.names.filter((name) => !hits.words.has(name));
  if (absent.length === 0) {
    return { kind: 'used' };
  }
  if (taint !== undefined) {
    return { kind: 'unknown', names: absent, reason: taint.reason, reasonRef: taint.reasonRef };
  }
  // A name a package search has not answered yet is neither dead nor alive.
  const waiting = unanswered === undefined ? [] : absent.filter((name) => asksAbout(unanswered, name));
  const dead = absent
    .filter((name) => !waiting.includes(name))
    .filter((name) => assembledPiece(name, hits) === undefined)
    .filter((name) => !keep(name));
  if (dead.length > 0) {
    // One dead required name proves the selector matches nothing.
    if (rule.fixed !== undefined) {
      return { kind: 'unknown', names: dead, reason: rule.fixed.message, reasonRef: rule.fixed.messageRef };
    }
    return { kind: 'unused', names: dead };
  }
  if (waiting.length > 0) {
    return { kind: 'checking', names: waiting };
  }
  // A name code assembles (`w--${state}`) is one the code uses, like a name it
  // writes out: in use, so it is neither flagged nor removed.
  if (absent.some((name) => assembledPiece(name, hits) !== undefined)) {
    return { kind: 'used' };
  }
  assert(absent.every(keep), 'verdictOf: an absent name that is not dead or assembled is kept');
  return { kind: 'kept', names: absent };
}

/** Why a proof is weakened. */
interface Weakness {
  readonly reason: string;
  readonly reasonRef?: MessageRef | undefined;
}

interface ProjectTaint {
  /** Breaks every proof: code the scan cannot see may add any class. */
  readonly everything: Weakness | undefined;
  /** Breaks global proofs: HTML whose classes are not on disk. */
  readonly injected: Weakness | undefined;
  /** Breaks proofs for components that compute classes: values that are not on disk. */
  readonly remote: Weakness | undefined;
}

function taintFor(region: StyleRegion, sheet: AstroSheet | undefined, taint: ProjectTaint): Weakness | undefined {
  if (taint.everything !== undefined) {
    return taint.everything;
  }
  if (region.scope === 'global') {
    return taint.injected ?? taint.remote;
  }
  if (sheet?.dynamicClass === true) {
    return taint.remote;
  }
  return undefined;
}

const SET_HTML = /\bset:html\b/;
const REMOTE_CHANNEL = /\bXMLHttpRequest\b|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\bcreateClient\s*\(/;
const FETCH = /\bfetch\s*\(\s*/g;

// Data from outside the project. A fetch of the site's own path (`/search.json`,
// `./data.json`) returns what the project itself serves, which is already read;
// any other fetch — a URL, or a value — may not be.
function loadsRemoteData(text: string): boolean {
  if (REMOTE_CHANNEL.test(text)) {
    return true;
  }
  FETCH.lastIndex = 0;
  for (let match = FETCH.exec(text); match !== null; match = FETCH.exec(text)) {
    const argument = text.slice(match.index + match[0].length, match.index + match[0].length + 4);
    if (!/^['"`](?:\/(?!\/)|\.\.?\/)/.test(argument)) {
      return true;
    }
  }
  return false;
}

// Only code that can run can insert HTML, load data or add classes: prose that
// mentions `innerHTML` and type declarations that mention `fetch` do neither.
// Astro serves HTML only from public/ (src/pages renders its own); an HTML file
// elsewhere — an old site export kept for reference — never runs. Every file
// still counts as a mention; this only decides which can weaken a proof.
const RUNNABLE = /\.(?:astro|[cm]?[jt]sx?|vue|svelte|mdx)$/i;

// The site is rendered by src/, served from public/ and configured by root
// files (astro.config.mjs). A worker/ or scripts/ folder beside it is deployed
// or run on its own and cannot put classes into the site's pages.
const SITE_PREFIXES = ['src/', 'public/', 'styles/'];

function runnable(text: ProjectText): boolean {
  if (!text.rel.includes('/')) {
    // A root file: configuration, which can load integrations.
  } else if (!SITE_PREFIXES.some((prefix) => text.rel.startsWith(prefix))) {
    return false;
  }
  if (/\.d\.[cm]?ts$/i.test(text.rel)) {
    return false;
  }
  if (/\.html?$/i.test(text.rel)) {
    return text.rel.startsWith('public/');
  }
  return RUNNABLE.test(text.rel);
}

function taintOf(input: UsageInput, packages: PackageScan): ProjectTaint {
  const texts: ProjectText[] = [...input.others.filter(runnable), ...input.astro.map((sheet) => ({ rel: sheet.rel, text: sheet.ownText }))];
  // Every weakness at once, so settling one does not just reveal the next.
  const weaknesses: Weakness[] = [];
  if (input.unreadable.length > 0) {
    const first = input.unreadable[0];
    assert(first !== undefined, 'taintOf: the list is not empty');
    const unreadable = described('selectors.reason.unreadable', { file: first.rel });
    weaknesses.push({ reason: unreadable.message, reasonRef: unreadable.messageRef });
  }
  if (packages.kind === 'incomplete') {
    weaknesses.push({ reason: packages.reason, reasonRef: packages.reasonRef });
  }
  // Classes a script adds at runtime are not tracked: a script's own class
  // names count as mentions (so their rules stay), and nothing a script does
  // — remote or local — weakens a verdict. Outside data matters only where it
  // reaches a template, through set:html or a computed class (selectorFlow.ts).
  const flowTexts = flowParts(input);
  const remotes = flowTexts.filter((text) => loadsRemoteData(text.text)).map((text) => text.rel);
  // A package loader's entries reach every page through `astro:content`, not
  // through an import of the config, so it is linked to every site.
  const loader = firstRemoteLoader(texts);
  const flowTo = (sites: readonly string[]): { readonly from: string; readonly to: string } | undefined => {
    const first = sites[0];
    if (loader !== undefined && first !== undefined) {
      return { from: loader, to: first };
    }
    return linkedSites(flowTexts, remotes, sites);
  };
  const injectFlow = flowTo(input.astro.filter((sheet) => SET_HTML.test(serverText(sheet.ownText))).map((sheet) => sheet.rel));
  const computedFlow = flowTo(input.astro.filter((sheet) => sheet.dynamicClass).map((sheet) => sheet.rel));
  // Inserted HTML built from props and content in the project's own files has
  // its classes in those files, which are already read. Only HTML that can
  // come from outside the project hides classes.
  return {
    everything: combined(weaknesses),
    injected: injectFlow === undefined ? undefined : weakness(described('selectors.reason.injectedHtml', { to: injectFlow.to, from: injectFlow.from })),
    remote: computedFlow === undefined ? undefined : weakness(described('selectors.reason.computedClasses', { to: computedFlow.to, from: computedFlow.from })),
  };
}

// Content collections whose loader comes from a package (a Notion or Sanity
// loader, say) fill pages with data that is not in the project files. Astro's
// own loaders read files, which the check reads too.
const CONTENT_CONFIG = /(?:^|\/)content\.config\.[cm]?[jt]s$|^src\/content\/config\.[cm]?[jt]s$/;
const LOCAL_LOADERS = new Set(['astro/loaders', 'astro/zod', 'zod']);

function firstRemoteLoader(texts: readonly ProjectText[]): string | undefined {
  for (const text of texts) {
    if (!CONTENT_CONFIG.test(text.rel)) {
      continue;
    }
    // Import statements only: a schema field named "from" is not an import.
    for (const match of text.text.matchAll(/^\s*import\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/gm)) {
      const specifier = match[1] ?? match[2] ?? '';
      const bare = !specifier.startsWith('.') && !specifier.startsWith('/');
      if (bare && !specifier.startsWith('astro:') && !LOCAL_LOADERS.has(specifier)) {
        return text.rel;
      }
    }
  }
  return undefined;
}

function weakness(reason: Described): Weakness {
  return { reason: reason.message, reasonRef: reason.messageRef };
}

// The packages weaknesses that can accompany an unreadable file, each with the sentence that names both.
const WITH_UNREADABLE_FILE: Readonly<Record<string, MessageKey>> = {
  'selectors.reason.packagesMissing': 'selectors.reason.unreadableAndPackagesMissing',
  'selectors.reason.packageFile': 'selectors.reason.unreadableAndPackageFile',
  'selectors.reason.packagesUnreadable': 'selectors.reason.unreadableAndPackagesUnreadable',
  'selectors.reason.packagesDeep': 'selectors.reason.unreadableAndPackagesDeep',
  'selectors.reason.packagesMany': 'selectors.reason.unreadableAndPackagesMany',
};

function combined(weaknesses: readonly Weakness[]): Weakness | undefined {
  const first = weaknesses[0];
  if (first === undefined) {
    return undefined;
  }
  const second = weaknesses[1];
  if (second === undefined) {
    return first;
  }
  // Only an unreadable file and the package search can weaken a proof together, so the pair has a fixed sentence per case.
  assert(weaknesses.length === 2, 'combined: an unreadable file and the package search are the only weaknesses');
  const joined = second.reasonRef === undefined ? undefined : WITH_UNREADABLE_FILE[second.reasonRef.key];
  if (first.reasonRef === undefined || joined === undefined) {
    return { reason: weaknesses.map((item) => item.reason).join('; and ') };
  }
  const reasonRef = messageRef(joined, { ...first.reasonRef.params, ...second.reasonRef?.params });
  return { reason: englishText(reasonRef), reasonRef };
}

// For data flow a component is its frontmatter and template, which run on the
// server and pass props down through imports. Its <script> runs in the browser
// and never reaches a template, so script bodies are left out.
const SCRIPT_BLOCK = new RegExp(`(<script\\b${BLOCK_ATTRIBUTES})([\\s\\S]*?)(<\\/script\\s*>)`, 'gi');

function serverText(text: string): string {
  return text.replace(SCRIPT_BLOCK, (_match, open: string, body: string, close: string) => open + body.replace(/[^\n]/g, ' ') + close);
}

function flowParts(input: UsageInput): readonly ProjectText[] {
  return [...input.others.filter(runnable), ...input.astro.map((sheet) => ({ rel: sheet.rel, text: serverText(sheet.ownText) }))];
}

function readRules(regions: readonly StyleRegion[], notes: SelectorNote[]): RuleSelector[] {
  const rules: RuleSelector[] = [];
  for (const region of regions) {
    const read = readRegionRules(region);
    if (read.kind === 'unreadable') {
      // i18n-ignore: the English diagnostic for logs and old readers; the Selectors panel shows the message reference beside it (electron/properties/selectorUsage.ts notes).
      notes.push({ rel: region.rel, message: `Its styles were not checked: ${read.reason.message}`, messageRef: read.reason.messageRef });
      continue;
    }
    if (rules.length + read.selectors.length > SELECTOR_USAGE_LIMITS.entriesMax) {
      const tooMany = described('selectors.problem.tooManySelectors');
      // i18n-ignore: the English diagnostic for logs and old readers; the Selectors panel shows the message reference beside it (electron/properties/selectorUsage.ts notes).
      notes.push({ rel: region.rel, message: `Its styles were not checked: ${tooMany.message}`, messageRef: tooMany.messageRef });
      continue;
    }
    rules.push(...read.selectors);
  }
  return rules;
}
