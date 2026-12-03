// What the Redirects screen shows, read from the project in one pass and never run: where this site's
// redirects are kept and their rules, the rules other hosting files hold (read-only), what may be wrong with
// the list, and whether the config's redirects are real redirects or forwarding pages.
//
// Where the list is kept (owner-approved): `_redirects` in the public folder when the site publishes to a host
// that reads it (Cloudflare; Netlify reads the same file) or the file is already there, so those are true
// 301s; otherwise astro.config's `redirects`. Without a hosting adapter Astro builds those as small HTML pages
// that forward visitors (checked with a real build: docs/redirects.md).
import { createHash } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { htaccessRules, netlifyRules, vercelRules, type HostRules } from '../../../shared/properties/redirects/hostRules';
import { checkRedirects, type RedirectProblemCode } from '../../../shared/properties/redirects/redirectChecks';
import { REDIRECT_LIMITS } from '../../../shared/properties/redirects/redirectLimits';
import type { OtherRedirects, RedirectLock, RedirectsState, RedirectsTarget, RedirectView } from '../../../shared/properties/redirects/redirectsContract';
import { isPlainRule, parseRedirectsFile, type RedirectsFile } from '../../../shared/properties/redirects/redirectsFile';
import { settingAt } from '../astroConfig/configPaths';
import { readConfigRedirects, type ConfigRedirects } from '../astroConfig/configRedirects';
import { readProjectFile } from '../seo/seoFiles';
import { readSiteModel, type SiteModel } from '../seo/siteModel';
import { adapterKind, fileHostOf } from './redirectsHosting';
import { adapterOf } from '../siteSettings/siteSettingsState';

const ROUTING_PROBLEMS: ReadonlySet<RedirectProblemCode> = new Set(['loop', 'chain', 'duplicate']);

export type RedirectsSource =
  | { readonly kind: 'file'; readonly file: string; readonly text: string | undefined; readonly parsed: RedirectsFile }
  | { readonly kind: 'config'; readonly file: string; readonly text: string; readonly redirects: ConfigRedirects }
  | { readonly kind: 'none'; readonly file: string | undefined; readonly text: string | undefined };

export interface RedirectsSnapshot {
  readonly root: string;
  readonly model: SiteModel;
  readonly source: RedirectsSource;
  readonly state: RedirectsState;
}

function fileLock(rule: ReturnType<typeof parseRedirectsFile>['lines'][number]): RedirectLock | undefined {
  if (rule.kind !== 'rule') {
    return 'code';
  }
  if (isPlainRule(rule.rule)) {
    return undefined;
  }
  if (!rule.rule.from.startsWith('/')) {
    return 'outside';
  }
  if (rule.rule.force) {
    return 'force';
  }
  if (rule.rule.query.length > 0) {
    return 'query';
  }
  return rule.rule.conditions.length > 0 ? 'conditions' : 'status';
}

function fileViews(parsed: RedirectsFile): readonly RedirectView[] {
  return parsed.lines.flatMap((line, id): RedirectView[] =>
    line.kind === 'rule' ? [{ id, from: line.rule.from, to: line.rule.to, status: line.rule.status, lock: fileLock(line) }] : [],
  );
}

function configViews(redirects: ConfigRedirects): readonly RedirectView[] {
  if (redirects.kind !== 'object') {
    return [];
  }
  return redirects.entries.map((entry, id): RedirectView => {
    if (entry.kind === 'code') {
      return { id, from: entry.from ?? '', to: '', status: undefined, lock: 'code' };
    }
    const status = entry.status ?? 301;
    return { id, from: entry.from, to: entry.to, status: entry.status, lock: status === 301 || status === 302 ? undefined : 'status' };
  });
}

function hostViews(rules: HostRules): readonly RedirectView[] {
  return rules.rules.map((rule, id) => ({ id, from: rule.from, to: rule.to, status: rule.status, lock: undefined }));
}

function readHostFile(root: string, file: string, read: (text: string) => HostRules): HostRules | 'missing' {
  const found = readProjectFile(root, file);
  if (found.kind === 'missing') {
    return 'missing';
  }
  if (found.kind === 'unreadable' || found.text.length > REDIRECT_LIMITS.fileCharsMax) {
    return { rules: [], unreadable: true };
  }
  return read(found.text);
}

function othersOf(root: string, model: SiteModel, source: RedirectsSource): readonly OtherRedirects[] {
  const others: OtherRedirects[] = [];
  if (source.kind !== 'config' && model.configFile !== undefined) {
    const redirects = readConfigRedirects(model.tree);
    if (redirects.kind === 'code' || (redirects.kind === 'object' && redirects.entries.length > 0)) {
      others.push({ source: 'astro-config', file: model.configFile, rules: configViews(redirects), unreadable: redirects.kind === 'code' });
    }
  }
  const hosts: readonly (readonly [OtherRedirects['source'], string, (text: string) => HostRules])[] = [
    ['vercel', 'vercel.json', vercelRules],
    ['netlify', 'netlify.toml', netlifyRules],
    ['htaccess', `${model.publicDirectory}/.htaccess`, htaccessRules],
  ];
  for (const [kind, file, read] of hosts) {
    const rules = readHostFile(root, file, read);
    if (rules !== 'missing' && (rules.unreadable || rules.rules.length > 0)) {
      others.push({ source: kind, file, rules: hostViews(rules), unreadable: rules.unreadable });
    }
  }
  return others.slice(0, REDIRECT_LIMITS.otherSourcesMax);
}

function sourceOf(root: string, model: SiteModel): { readonly source: RedirectsSource; readonly target: RedirectsTarget } {
  const file = `${model.publicDirectory}/_redirects`;
  const found = readProjectFile(root, file);
  const host = fileHostOf(model);
  if (found.kind === 'unreadable' || (found.kind === 'text' && found.text.length > REDIRECT_LIMITS.fileCharsMax)) {
    return { source: { kind: 'none', file, text: undefined }, target: { kind: 'none', file, block: 'file-unreadable' } };
  }
  if (found.kind === 'text' || host !== undefined) {
    const text = found.kind === 'text' ? found.text : undefined;
    const parsed = parseRedirectsFile(text ?? '');
    const target: RedirectsTarget = parsed.truncated
      ? { kind: 'none', file, block: 'too-many' }
      : { kind: 'file', file, host: found.kind === 'text' ? 'existing' : (host ?? 'existing') };
    return { source: { kind: 'file', file, text, parsed }, target };
  }
  const config = model.configFile;
  if (config === undefined) {
    return { source: { kind: 'none', file: undefined, text: undefined }, target: { kind: 'none', file: undefined, block: 'config-missing' } };
  }
  if (model.configText === undefined || model.tree === undefined) {
    return { source: { kind: 'none', file: config, text: model.configText }, target: { kind: 'none', file: config, block: 'config-unreadable' } };
  }
  const redirects = readConfigRedirects(model.tree);
  if (model.tree.options === undefined || redirects.kind === 'code') {
    return { source: { kind: 'none', file: config, text: model.configText }, target: { kind: 'none', file: config, block: 'config-code' } };
  }
  if (redirects.kind === 'object' && redirects.truncated) {
    return { source: { kind: 'none', file: config, text: model.configText }, target: { kind: 'none', file: config, block: 'too-many' } };
  }
  const written = adapterOf(model.tree);
  const adapter = written.kind === 'value' ? adapterKind(written.value) : written.kind === 'code' ? 'other' : 'none';
  return { source: { kind: 'config', file: config, text: model.configText, redirects }, target: { kind: 'config', file: config, adapter } };
}

function trailingSlashOf(model: SiteModel): 'always' | 'never' | 'ignore' {
  const setting = settingAt(model.tree, ['trailingSlash']);
  return setting.kind === 'value' && (setting.value === 'always' || setting.value === 'never') ? setting.value : 'ignore';
}

function revisionOf(model: SiteModel, source: RedirectsSource): Digest {
  const hash = createHash('sha256');
  hash.update(`${source.kind}\0${source.file ?? ''}\0${source.text ?? '\u0000missing'}\0${model.configText ?? ''}`);
  return toDigest(hash.digest('hex'));
}

export function readRedirects(root: string): RedirectsSnapshot {
  const model = readSiteModel(root);
  const { source, target } = sourceOf(root, model);
  const rules = source.kind === 'file' ? fileViews(source.parsed) : source.kind === 'config' ? configViews(source.redirects) : [];
  // `_redirects` paths are the host's, with the base path; config keys are routes, without it.
  const pages = model.pages
    .filter((page) => page.kind === 'page')
    .map((page) => (source.kind === 'config' && model.base !== '/' && page.path.startsWith(model.base) ? page.path.slice(model.base.length) || '/' : page.path))
    .slice(0, REDIRECT_LIMITS.pagesMax);
  const routes = model.pages
    .filter((page) => page.kind === 'dynamic')
    .map((page) => (source.kind === 'config' && model.base !== '/' && page.path.startsWith(model.base) ? page.path.slice(model.base.length) || '/' : page.path))
    .slice(0, REDIRECT_LIMITS.routesMax);
  const trailingSlash = trailingSlashOf(model);
  const checked = rules.filter((rule) => rule.lock !== 'code' && rule.to.length > 0);
  const problems = checkRedirects(checked, { pages, routes, trailingSlash, winner: source.kind === 'file' ? 'first' : 'last' }).flatMap(
    (problem) => {
      const rule = checked[problem.index];
      assert(rule !== undefined, 'A problem names a checked rule');
      // A rule kept as written (a rewrite, conditions, another status) still takes part in loops and duplicates,
      // but its own address checks are for the host's rules to decide.
      if (rule.lock !== undefined && !ROUTING_PROBLEMS.has(problem.code)) {
        return [];
      }
      // Reported by the rule's place in the full list.
      return [{ ...problem, index: rules.indexOf(rule) }];
    },
  );
  const state: RedirectsState = {
    revision: revisionOf(model, source),
    target,
    rules,
    truncated: source.kind === 'config' && source.redirects.kind === 'object' && source.redirects.truncated,
    problems,
    others: othersOf(root, model, source),
    pages,
    routes,
    trailingSlash,
    forwarding: target.kind === 'config' && (target.adapter === 'none' || target.adapter === 'other'),
  };
  return { root, model, source, state };
}
