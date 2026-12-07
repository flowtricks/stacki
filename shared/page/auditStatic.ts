// The audit's static checks: what one file's parse shows, before anything
// renders. One preorder walk visits every element with what the walk knows
// about its place (inside a loop, inside <noscript> or <svg>), and each
// element is checked against the rules that apply to its tag. Facts the file
// cannot hold — the routes that exist, the files under public/ — come in as
// `AuditFacts`, gathered before the walk, so the checks stay pure and every
// finding is a function of the file and the facts.
//
// Most markup checks are the project's own ESLint and Lighthouse CI audits now
// (docs/lint-audits.md, "Built-in checks that moved"); what stays here is what
// no lint rule sees: ids repeated by a loop, a second h1, broken internal links,
// head tags a page leaves out, and Stacki's own style-block conventions.
//
// A static check flags only what the source states. An attribute written as
// an expression or reachable through a spread, and content that is a
// component, an expression or a <slot>, are left to the rendered pass.
import { assert } from '../core/assert';
import {
  AUDIT_LIMITS,
  DESCRIPTION_CHARS_MAX,
  DESCRIPTION_CHARS_MIN,
  auditFinding,
  descriptionLengthCheck,
  AUDIT_TAGS,
  detailText,
  labelText,
  measureText,
  type AuditEdit,
  type AuditFileKind,
  type AuditFinding,
  type AuditFix,
  type AuditNewElement,
} from './auditFindings';
import type { MessageRef } from '../core/i18n/messageReference';
import { attrState, classTokens, lineOf, lineStarts, nodeChildren, nodeProps, openingTag, patchedAttributes, writtenName, type AttrState } from './auditMarkup';
import type { Attr, ImportDecl, PageNode } from './pageNodeTypes';
import { linkTarget, type LinkFacts } from './auditLinks';
export { routeExists } from './auditLinks';

/** One file as the audit reads it. */
export interface AuditFileInput {
  /** Project-relative, `/`-separated. */
  readonly file: string;
  readonly kind: Exclude<AuditFileKind, 'site'>;
  readonly nodes: readonly PageNode[];
  readonly imports: readonly ImportDecl[];
  /** The frontmatter's code, for the props a component destructures (links and traces read them). */
  readonly frontmatter: string;
  /** The text the parse's offsets index, for line numbers; undefined when none. */
  readonly source: string | undefined;
  /** The page's route, for a page; a relative link resolves against it. */
  readonly route: string | undefined;
}

/** What the project holds beyond one file, read before the walk. */
export interface AuditFacts {
  /** Route patterns of the project's pages: `/`, `/blog/[slug]`, `/docs/[...path]`. */
  readonly routes: readonly string[];
  /** Files under public/, by the URL path they serve at (`/images/hero.png`), and their size in bytes. */
  readonly publicFiles: ReadonlyMap<string, number>;
  /** Astro's `trailingSlash`, when the config sets it: the other spelling of a path is a 404. */
  readonly trailingSlash?: string | undefined;
  /** Astro's `base`, when the config sets one: same-site links are served under it. */
  readonly base?: string | undefined;
}

/** What a file's walk learned that site checks need: whether it writes structured data, its head's state. */
export interface AuditFileSummary {
  readonly structuredData: boolean;
  readonly head: boolean;
}

export interface StaticAudit {
  readonly findings: readonly AuditFinding[];
  readonly summary: AuditFileSummary;
}

export { DESCRIPTION_CHARS_MAX, DESCRIPTION_CHARS_MIN } from './auditFindings';

/** One element as the walk reaches it, with what the walk knows of its place. */
interface Visit {
  readonly node: PageNode;
  readonly path: readonly number[];
  readonly insideLoop: boolean;
  /** Inside <noscript>, <template> or <svg>: a <style> there is not the page's stylesheet. */
  readonly insideInert: boolean;
}

/** Everything one file's checks share: the input, the facts, and where findings collect. */
interface FileRun {
  readonly input: AuditFileInput;
  readonly facts: AuditFacts;
  readonly lines: readonly number[] | undefined;
  readonly findings: AuditFinding[];
  /** Ids other attributes point at, so renaming a duplicate would break nothing. */
  readonly referenced: ReadonlySet<string>;
  readonly idsSeen: Map<string, number>;
  readonly idsTaken: Set<string>;
  /** Heading levels in document order. */
  readonly levels: number[];
  /** What the walk noted for the site checks. */
  readonly notes: Set<'head' | 'structured-data'>;
}

/** Every static finding in one file. */
export function auditFile(input: AuditFileInput, facts: AuditFacts): StaticAudit {
  assert(input.file.length > 0, 'auditFile: a file has a path');
  assert(!input.file.startsWith('/'), 'auditFile: the path is project-relative');
  const visits = walk(input.nodes);
  const run: FileRun = {
    input,
    facts,
    lines: input.source === undefined ? undefined : lineStarts(input.source),
    findings: [],
    referenced: referencedIds(visits),
    idsSeen: new Map(),
    idsTaken: new Set(stringIds(visits)),
    levels: [],
    notes: new Set(),
  };
  for (const visit of visits) {
    if (run.findings.length >= AUDIT_LIMITS.findingsPerFileMax) {
      break;
    }
    checkElement(run, visit);
  }
  assert(run.findings.length <= AUDIT_LIMITS.findingsPerFileMax + 8, 'auditFile: one file’s findings are bounded');
  return { findings: run.findings, summary: { structuredData: run.notes.has('structured-data'), head: run.notes.has('head') } };
}

// Preorder over the tree, each element with its place. Bounded by the tree's own bound.
function walk(nodes: readonly PageNode[]): readonly Visit[] {
  const visits: Visit[] = [];
  const pending: Visit[] = nodes.map((node, index) => ({ node, path: [index], insideLoop: false, insideInert: false })).reverse();
  for (let visited = 0; pending.length > 0; visited++) {
    assert(visited < AUDIT_LIMITS.elementsPerFileMax, 'walk: a file stays inside the tree bound');
    const visit = pending.pop();
    assert(visit !== undefined, 'walk: the stack holds a visit');
    const node = visit.node;
    if (node.kind === 'element' || node.kind === 'component' || node.kind === 'raw') {
      visits.push(visit);
    }
    const name = node.kind === 'element' ? node.name.toLowerCase() : '';
    const children = nodeChildren(node).map((child, index): Visit => ({
      node: child,
      path: [...visit.path, index],
      insideLoop: visit.insideLoop || node.kind === 'map',
      insideInert: visit.insideInert || INERT_STYLE_PARENTS.has(name),
    }));
    pending.push(...children.reverse());
  }
  return visits;
}

function elementName(node: PageNode): string | undefined {
  return node.kind === 'element' || node.kind === 'raw' ? node.name.toLowerCase() : undefined;
}

// Ids named by references in the same file: `for`, the ARIA id lists, `#fragment` links.
function referencedIds(visits: readonly Visit[]): ReadonlySet<string> {
  const ids = new Set<string>();
  const lists = [
    'for',
    'htmlfor',
    'aria-labelledby',
    'aria-describedby',
    'aria-controls',
    'aria-owns',
    'aria-activedescendant',
    'aria-details',
    'list',
    'form',
  ];
  for (const visit of visits) {
    const props = nodeProps(visit.node);
    for (const name of lists) {
      const state = attrState(props, name);
      if (state.tag === 'value') {
        state.value.split(/\s+/).forEach((id) => ids.add(id));
      }
    }
    const href = attrState(props, 'href');
    if (href.tag === 'value' && href.value.startsWith('#')) {
      ids.add(href.value.slice(1));
    }
  }
  return ids;
}

function stringIds(visits: readonly Visit[]): readonly string[] {
  return visits.flatMap((visit) => {
    const state = attrState(nodeProps(visit.node), 'id');
    return state.tag === 'value' && state.value.length > 0 ? [state.value] : [];
  });
}

// One element against the rules for its tag. The control flow lives here; the
// checks below each look at one concern and add what they find.
function checkElement(run: FileRun, visit: Visit): void {
  const node = visit.node;
  const name = elementName(node);
  if (name === undefined) {
    return; // A component's own checks moved to the project's lint audits (docs/lint-audits.md).
  }
  checkId(run, visit, attrState(nodeProps(node), 'id'));
  switch (name) {
    case 'head':
      checkHead(run, visit);
      return;
    case 'img':
      checkImage(run, visit);
      return;
    case 'a':
      checkLink(run, visit);
      return;
    case 'video':
      checkVideo(run, visit);
      return;
    case 'script':
      noteScript(run, visit);
      return;
    case 'style':
      checkStyleBlock(run, visit);
      return;
    default:
      checkHeading(run, visit, name);
  }
}

function add(
  run: FileRun,
  visit: Visit,
  finding: {
    readonly check: AuditFinding['check'];
    readonly detail: string;
    readonly detailRef?: MessageRef;
    readonly fix?: AuditFix | undefined;
    readonly excerpt?: string;
    readonly measure?: string;
    readonly measureRef?: MessageRef;
  },
): void {
  const node = visit.node;
  const tag = node.kind === 'element' || node.kind === 'component' || node.kind === 'raw' ? node.name : node.kind;
  const start = 'start' in node ? node.start : undefined;
  const line = run.lines === undefined || start === undefined ? undefined : lineOf(run.lines, start);
  run.findings.push(
    auditFinding({
      check: finding.check,
      file: run.input.file,
      fileKind: run.input.kind,
      element: { path: visit.path, tag, line },
      detail: finding.detail,
      ...(finding.detailRef === undefined ? {} : { detailRef: finding.detailRef }),
      source: 'static',
      fix: finding.fix,
      ...(finding.excerpt === undefined ? {} : { excerpt: finding.excerpt }),
      ...(finding.measure === undefined ? {} : { measure: finding.measure }),
      ...(finding.measureRef === undefined ? {} : { measureRef: finding.measureRef }),
    }),
  );
}

/** A fix that patches the visited element's attributes, with its before and after tags. */
function attributeFix(run: FileRun, visit: Visit, label: ReturnType<typeof labelText>, patch: Readonly<Record<string, Attr | undefined>>): AuditFix {
  const node = visit.node;
  assert(node.kind === 'element' || node.kind === 'component' || node.kind === 'raw', 'attributeFix: patches a tag');
  const props = nodeProps(node);
  const edits: readonly AuditEdit[] = [{ tag: 'attributes', path: visit.path, expect: node.name, patch }];
  return {
    ...label,
    before: openingTag(node.name, props),
    after: openingTag(node.name, patchedAttributes(props, patch)),
    file: run.input.file,
    edits,
  };
}

function stringValue(value: string): Attr {
  return { type: 'string', value };
}

// --- Attributes any element can carry ---------------------------------------------------

function checkId(run: FileRun, visit: Visit, id: AttrState): void {
  if (id.tag !== 'value' || id.value.length === 0) {
    return;
  }
  const seen = (run.idsSeen.get(id.value) ?? 0) + 1;
  run.idsSeen.set(id.value, seen);
  if (visit.insideLoop) {
    // One written id, repeated once per item the loop renders.
    add(run, visit, { check: 'duplicate-id', ...detailText('audits.detail.idRepeatsInLoop', { id: id.value }) });
    return;
  }
  if (seen === 1) {
    return;
  }
  if (run.referenced.has(id.value)) {
    add(run, visit, { check: 'duplicate-id', ...detailText('audits.detail.idReferenced', { id: id.value }) });
    return;
  }
  const renamed = freeId(run, id.value, seen);
  const patch = { [writtenName(nodeProps(visit.node), 'id')]: stringValue(renamed) };
  add(run, visit, {
    check: 'duplicate-id',
    detail: `id="${id.value}"`,
    fix: attributeFix(run, visit, labelText('audits.fix.renameTo', { name: renamed }), patch),
  });
}

// The first `<id>-<n>` no element of the file holds, from the occurrence's own number.
function freeId(run: FileRun, id: string, occurrence: number): string {
  assert(occurrence >= 2, 'freeId: only a repeat is renamed');
  for (let suffix = occurrence; suffix < occurrence + AUDIT_LIMITS.elementsPerFileMax; suffix++) {
    const candidate = `${id}-${suffix}`;
    if (!run.idsTaken.has(candidate)) {
      run.idsTaken.add(candidate);
      return candidate;
    }
  }
  assert(false, 'freeId: a file holds fewer ids than its element bound');
  return id;
}

// --- Document and head --------------------------------------------------------------------

/** What a head holds, as far as the source says: each item present, absent, or decided by a component. */
interface HeadContents {
  readonly opaque: boolean;
  readonly description: PageNode | undefined;
  readonly canonical: boolean;
  readonly social: ReadonlySet<string>;
}

function headContents(head: PageNode): HeadContents {
  let opaque = false;
  let description: PageNode | undefined;
  let canonical = false;
  const social = new Set<string>();
  const pending = [...nodeChildren(head)];
  for (let visited = 0; pending.length > 0; visited++) {
    assert(visited < AUDIT_LIMITS.elementsPerFileMax, 'headContents: a head stays inside the tree bound');
    const node = pending.pop();
    assert(node !== undefined, 'headContents: the stack holds a node');
    if (node.kind === 'component' || node.kind === 'expr' || node.kind === 'function' || (node.kind === 'element' && node.name.toLowerCase() === 'slot')) {
      opaque = true; // A component, expression, function or slot may write any of these.
    }
    pending.push(...nodeChildren(node));
    const name = elementName(node);
    const props = nodeProps(node);
    if (name === 'meta') {
      const key = metaKey(props);
      if (key === 'description') {
        description = node;
      } else if (key !== undefined && /^(og|twitter):/.test(key)) {
        social.add(key);
      }
    } else if (name === 'link') {
      const rel = attrState(props, 'rel');
      canonical = canonical || (rel.tag === 'value' && rel.value.toLowerCase() === 'canonical') || rel.tag === 'dynamic';
    }
  }
  return { opaque, description, canonical, social };
}

// A meta tag's key: its name, or its property for Open Graph.
function metaKey(props: Readonly<Record<string, Attr>> | undefined): string | undefined {
  for (const name of ['name', 'property']) {
    const state = attrState(props, name);
    if (state.tag === 'value') {
      return state.value.toLowerCase();
    }
  }
  return undefined;
}

function checkHead(run: FileRun, visit: Visit): void {
  run.notes.add('head');
  const head = headContents(visit.node);
  checkDescription(run, visit, head);
  if (!head.canonical && !head.opaque) {
    add(run, visit, { check: 'canonical', ...detailText('audits.detail.headNoCanonical', { head: AUDIT_TAGS.head }), fix: canonicalFix(run, visit) });
  }
  const missingSocial = ['og:title', 'og:description', 'og:image', 'twitter:card'].filter((key) => !head.social.has(key));
  if (missingSocial.length > 0 && !head.opaque) {
    add(run, visit, { check: 'social-tags', ...detailText('audits.detail.socialMissing', { tags: missingSocial.join(', ') }) });
  }
}

// A missing or empty description is Lighthouse CI's meta-description audit now (docs/lint-audits.md); its length is still judged here.
function checkDescription(run: FileRun, visit: Visit, head: HeadContents): void {
  if (head.description === undefined) {
    return;
  }
  const content = attrState(nodeProps(head.description), 'content');
  if (content.tag !== 'value') {
    return;
  }
  const length = content.value.trim().length;
  const check = length === 0 ? undefined : descriptionLengthCheck(length);
  if (check !== undefined) {
    add(run, visit, {
      check,
      ...detailText('audits.detail.descriptionLength', { length, min: DESCRIPTION_CHARS_MIN, max: DESCRIPTION_CHARS_MAX }),
      excerpt: content.value.trim(),
      ...measureText('audits.measure.characters', { count: length }),
    });
  }
}

function canonicalFix(run: FileRun, visit: Visit): AuditFix {
  // The page's own address on the configured site, or on whatever origin serves it when no `site` is set.
  const href: Attr = { type: 'expr', value: 'new URL(Astro.url.pathname, Astro.site ?? Astro.url)' };
  const element: AuditNewElement = { name: 'link', props: { rel: stringValue('canonical'), href }, content: undefined };
  return {
    ...labelText('audits.fix.addCanonical'),
    before: '<head> … </head>',
    after: `<head> … ${openingTag('link', element.props, { selfClosing: true })} </head>`,
    file: run.input.file,
    edits: [{ tag: 'append-child', path: visit.path, expect: 'head', element }],
  };
}

function noteScript(run: FileRun, visit: Visit): void {
  const type = attrState(nodeProps(visit.node), 'type');
  if (type.tag === 'value' && type.value.toLowerCase() === 'application/ld+json') {
    run.notes.add('structured-data');
  }
}

// --- Images ---------------------------------------------------------------------------------

/** Whether the author marked an image decorative: a presentational role, aria-hidden, or a decorative flag or class. */
export function markedDecorative(props: Readonly<Record<string, Attr>> | undefined): boolean {
  const role = attrState(props, 'role');
  if (role.tag === 'value' && (role.value === 'presentation' || role.value === 'none')) {
    return true;
  }
  const hidden = attrState(props, 'aria-hidden');
  if (hidden.tag === 'value' && hidden.value === 'true') {
    return true;
  }
  if (attrState(props, 'data-decorative').tag === 'value') {
    return true;
  }
  return classTokens(props).some((token) => token === 'decorative' || token === 'is-decorative');
}

// A missing alt is ESLint's alt-text and Lighthouse's image-alt now (docs/lint-audits.md); an image the author marked
// decorative that still has alt text has no lint rule, so it stays here.
function checkImage(run: FileRun, visit: Visit): void {
  const props = nodeProps(visit.node);
  const alt = attrState(props, 'alt');
  if (alt.tag !== 'value' || alt.value.length === 0 || !markedDecorative(props)) {
    return;
  }
  const patch = { [writtenName(props, 'alt')]: stringValue('') };
  add(run, visit, { check: 'img-decorative', detail: `alt="${alt.value}"`, fix: attributeFix(run, visit, labelText('audits.fix.setAltEmpty'), patch) });
}

// --- Links ---------------------------------------------------------------------------------------

function checkLink(run: FileRun, visit: Visit): void {
  const props = nodeProps(visit.node);
  const href = attrState(props, 'href');
  if (href.tag === 'absent') {
    return; // A placeholder anchor, not a link.
  }
  if (href.tag !== 'value') {
    return;
  }
  checkInternalLink(run, visit, href.value);
  checkOpener(run, visit, props, href.value);
}

// A literal href on a page or a component's own link. A relative one is judged only on a page, whose route it resolves against.
function checkInternalLink(run: FileRun, visit: Visit, href: string): void {
  const facts: LinkFacts = {
    routes: run.facts.routes,
    publicFiles: run.facts.publicFiles,
    trailingSlash: run.facts.trailingSlash,
    base: run.facts.base,
  };
  const target = linkTarget(href, facts, run.input.kind === 'page' ? run.input.route : undefined);
  if (target.tag === 'missing') {
    add(run, visit, { check: 'link-broken', detail: `href="${href}"` });
  }
}

function checkOpener(run: FileRun, visit: Visit, props: Readonly<Record<string, Attr>> | undefined, href: string): void {
  const target = attrState(props, 'target');
  if (target.tag !== 'value' || target.value !== '_blank' || !/^https?:\/\//i.test(href)) {
    return;
  }
  const rel = attrState(props, 'rel');
  if (rel.tag === 'dynamic') {
    return;
  }
  const tokens = rel.tag === 'value' ? rel.value.split(/\s+/).filter((token) => token.length > 0) : [];
  if (tokens.includes('noopener') || tokens.includes('noreferrer')) {
    return; // Either cuts window.opener.
  }
  const patch = { [writtenName(props, 'rel')]: stringValue([...tokens, 'noopener'].join(' ')) };
  add(run, visit, { check: 'link-noopener', detail: `href="${href}"`, fix: attributeFix(run, visit, labelText('audits.fix.addNoopener'), patch) });
}

// --- Media and headings ------------------------------------------------------------------------

/** A video's autoplay detail: which of muted and controls it lacks, as one sentence with its reference. */
function autoplayText(missing: readonly string[]): ReturnType<typeof detailText> {
  assert(missing.length > 0, 'autoplayText: something is missing');
  assert(missing.length <= 2, 'autoplayText: muted and controls at most');
  return detailText(missing.length === 1 ? 'audits.detail.autoplayWithoutOne' : 'audits.detail.autoplayWithoutTwo', {
    first: missing[0] ?? '',
    second: missing[1] ?? '',
  });
}

function checkVideo(run: FileRun, visit: Visit): void {
  const props = nodeProps(visit.node);
  const autoplay = attrState(props, 'autoplay');
  if (autoplay.tag !== 'value' || autoplay.value === 'false') {
    return;
  }
  const patch: Record<string, Attr> = {};
  if (attrState(props, 'muted').tag === 'absent') {
    patch['muted'] = { type: 'bare' };
  }
  if (attrState(props, 'controls').tag === 'absent') {
    patch['controls'] = { type: 'bare' };
  }
  const missing = Object.keys(patch);
  if (missing.length === 0) {
    return;
  }
  add(run, visit, {
    check: 'video-autoplay',
    ...autoplayText(missing),
    fix: attributeFix(
      run,
      visit,
      labelText(missing.length === 1 ? 'audits.fix.addOne' : 'audits.fix.addTwo', { first: missing[0] ?? '', second: missing[1] ?? '' }),
      patch,
    ),
  });
}

function checkHeading(run: FileRun, visit: Visit, name: string): void {
  const match = /^h([1-6])$/.exec(name);
  if (match === null) {
    return;
  }
  const level = Number.parseInt(match[1] ?? '1', 10);
  assert(level >= 1, 'checkHeading: a heading level is at least 1');
  assert(level <= 6, 'checkHeading: a heading level is at most 6');
  run.levels.push(level);
  if (level === 1 && run.levels.filter((written) => written === 1).length === 2) {
    add(run, visit, { check: 'h1-count', ...detailText('audits.detail.secondH1', { h1: AUDIT_TAGS.h1 }) });
  }
}

// --- Style blocks --------------------------------------------------------------------------------

/** Elements whose <style> children are not the file's stylesheet. */
const INERT_STYLE_PARENTS: ReadonlySet<string> = new Set(['noscript', 'template', 'svg']);

// A `<style>` in an .astro file: scoped (flagged, never rewritten: the person sets is:global
// themselves), or global without a layer. Its raw values are Stylelint's to judge now (docs/lint-audits.md).
function checkStyleBlock(run: FileRun, visit: Visit): void {
  const node = visit.node;
  if (node.kind !== 'raw' || !run.input.file.endsWith('.astro')) {
    return;
  }
  // is:inline is global too: Astro leaves it unscoped. Either is the project's own choice.
  const global = attrState(node.props, 'is:global').tag !== 'absent' || attrState(node.props, 'is:inline').tag !== 'absent';
  if (visit.insideInert) {
    // A <style> in <noscript>, <template> or an <svg> is that element's own, not a stylesheet to scope or layer.
  } else if (!global) {
    add(run, visit, { check: 'style-global', ...detailText('audits.detail.styleNotGlobal', { style: AUDIT_TAGS.style }) });
  } else if (!/@layer\b/.test(node.inner) && node.inner.trim().length > 0) {
    add(run, visit, { check: 'style-layer', ...detailText('audits.detail.styleNoLayer', { styleGlobal: AUDIT_TAGS.styleGlobal }) });
  }
}
