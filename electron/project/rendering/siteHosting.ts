// The Site settings screen's Hosting changes, planned from disk and never written here: the config's text before and
// after, the adapter package to install first (or the one the person may also remove), the site's mode after, and the
// pages the change affects. Desktop writes the planned text through the page settings store, so Undo is the same
// `page:revertSettings` the Page settings dialog's rendering steps use (../../handlers/siteHostingHandlers.ts).
//
// Astro 7: a page that says `prerender = false` is built on each visit whatever the mode, and only works with an
// adapter; a page that says nothing follows the mode; a page with `[name]` built once needs `getStaticPaths`.
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { described, type MessageKey } from '../../../shared/properties/i18n/messageRef';
import { ADAPTER_PACKAGES, type RenderingAdapter, type RenderingMode } from '../../../shared/properties/pageRendering';
import { SITE_HOSTING_LIMITS, type HostingChange, type HostingImpact, type HostingPlan, type PageList } from '../../../shared/properties/siteHosting';
import { readConfigTree } from '../astroConfig/configAst';
import { readSiteModel } from '../seo/siteModel';
import { projectText, textDigest } from '../seo/seoFiles';
import { removeAdapter, setOutput, switchAdapter, writtenAdapter } from './hostingConfig';
import { hasStaticPaths, readPrerender } from './pagePrerender';
import { addAdapter, readProjectRendering } from './renderingConfig';
import { readRenderingConfig } from './renderingSteps';

export const SITE_HOSTING_SCAN_LIMITS = {
  /** Page files read for a review's impact; a larger site is described by its first ones. */
  pagesReadMax: 2_000,
} as const satisfies Record<string, number>;

function refused(key: MessageKey, code: string, params?: Readonly<Record<string, string>>): Result<never> {
  return err({ code, ...described(key, params) });
}

interface Planned {
  readonly after: string;
  readonly adapter: RenderingAdapter | undefined;
  readonly install: string | undefined;
  readonly removable: string | undefined;
}

/** The review of `change`; `hostAdapter` is the adapter for the host the site publishes to, when known. */
export function planHosting(root: string, change: HostingChange, hostAdapter: RenderingAdapter | undefined): Result<HostingPlan> {
  assert(path.isAbsolute(root), 'A hosting change is planned under an absolute project root');
  const config = readRenderingConfig(root);
  if (config === undefined) {
    return refused('siteHosting.error.noConfig', 'no-config');
  }
  const before = readProjectRendering(config.text);
  if (before.output === 'code') {
    return refused('siteHosting.error.configCode', 'config-code', { file: config.file });
  }
  const planned = plannedText(config.text, change, config.file);
  if (!planned.ok) {
    return planned;
  }
  const { after, adapter, install, removable } = planned.value;
  if (after === config.text) {
    return refused('siteHosting.error.unchanged', 'unchanged');
  }
  const next = readProjectRendering(after);
  assert(next.output !== 'code', 'A planned config says its mode plainly');
  assert(next.output === 'static' || next.adapter === 'present', 'A site built on each visit keeps an adapter');
  const mode: RenderingMode = next.output;
  return ok({
    change,
    revision: textDigest(config.text),
    adapter,
    fromHost: adapter !== undefined && adapter === hostAdapter,
    install,
    removable,
    mode,
    files: [{ file: config.file, before: config.text, after }],
    impact: hostingImpact(root, before.output, mode, change),
  });
}

// The config's text after `change`, and what it installs or frees. Every refusal says why in the person's language.
function plannedText(text: string, change: HostingChange, file: string): Result<Planned> {
  const project = readProjectRendering(text);
  const configCode = (): Result<never> => refused('siteHosting.error.configCode', 'config-code', { file });
  if (project.adapter === 'code') {
    return refused('pages.rendering.adapterCode', 'adapter-code');
  }
  const tree = readConfigTree(text);
  const current = tree === undefined ? undefined : writtenAdapter(tree);
  if (project.adapter === 'present' && current === undefined && change.kind !== 'mode') {
    // An adapter Stacki does not install (or written another way): switching or removing it is left to code.
    return refused('siteHosting.error.adapterOther', 'adapter-other');
  }
  switch (change.kind) {
    case 'mode': {
      if (change.mode === 'server' && project.adapter === 'none') {
        return refused('pages.rendering.error.needsAdapter', 'needs-adapter');
      }
      const after = setOutput(text, change.mode);
      return after === undefined ? configCode() : ok({ after, adapter: undefined, install: undefined, removable: undefined });
    }
    case 'adapter': {
      const packageName = ADAPTER_PACKAGES[change.adapter].packageName;
      const same = current?.adapter === change.adapter;
      const withAdapter = same ? text : current === undefined ? addAdapter(text, ADAPTER_PACKAGES[change.adapter]) : switchAdapter(text, change.adapter);
      const after = withAdapter === undefined || change.then === 'keep-mode' ? withAdapter : setOutput(withAdapter, 'server');
      if (after === undefined) {
        return configCode();
      }
      const removable = current === undefined || same ? undefined : ADAPTER_PACKAGES[current.adapter].packageName;
      return ok({ after, adapter: change.adapter, install: same ? undefined : packageName, removable });
    }
    case 'no-adapter': {
      if (current === undefined) {
        return refused('siteHosting.error.unchanged', 'unchanged');
      }
      const removed = removeAdapter(text);
      // A site built on each visit cannot run without its adapter: it is built once again, and the review says so.
      const after = removed === undefined || project.output !== 'server' ? removed : setOutput(removed, 'static');
      return after === undefined
        ? configCode()
        : ok({ after, adapter: undefined, install: undefined, removable: ADAPTER_PACKAGES[current.adapter].packageName });
    }
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
}

interface PageFacts {
  readonly name: string;
  readonly prerender: 'static' | 'server' | 'follows' | 'code';
  readonly needsPaths: boolean;
}

function pageList(names: readonly string[]): PageList {
  const named = names.slice(0, SITE_HOSTING_LIMITS.pagesNamedMax).map((name) => name.slice(0, SITE_HOSTING_LIMITS.pageNameCharsMax));
  return { names: named, more: names.length - named.length };
}

const NO_PAGES: PageList = { names: [], more: 0 };

// The site's .astro pages and what each says about how it is built, read as text (never run).
function pageFacts(root: string): readonly PageFacts[] {
  const model = readSiteModel(root);
  const folder = `${model.sourceDirectory}/pages/`;
  const facts: PageFacts[] = [];
  for (const file of model.pageFiles.slice(0, SITE_HOSTING_SCAN_LIMITS.pagesReadMax)) {
    if (!file.startsWith(folder) || !file.toLowerCase().endsWith('.astro')) {
      continue;
    }
    const text = projectText(root, file);
    if (text === undefined) {
      continue;
    }
    const name = file.slice(folder.length);
    const exported = readPrerender(text);
    const prerender = exported.kind === 'literal' ? (exported.value ? 'static' : 'server') : exported.kind === 'none' ? 'follows' : 'code';
    facts.push({ name, prerender, needsPaths: name.includes('[') && !hasStaticPaths(text) });
  }
  assert(facts.length <= SITE_HOSTING_SCAN_LIMITS.pagesReadMax, 'A review reads a bounded number of pages');
  return facts;
}

/** What the change does to the pages: only a change of mode, or taking the adapter out, affects any. */
function hostingImpact(root: string, before: RenderingMode, after: RenderingMode, change: HostingChange): HostingImpact {
  const modeChanges = before !== after;
  const adapterGoes = change.kind === 'no-adapter';
  if (!modeChanges && !adapterGoes) {
    return { serverPages: NO_PAGES, followPages: NO_PAGES, needsPaths: NO_PAGES };
  }
  const pages = pageFacts(root);
  const followers = pages.filter((page) => page.prerender === 'follows');
  // Pages that stay on each visit matter when the site moves to "once" (they keep needing the adapter) or loses it.
  const stayServer = after === 'static' || adapterGoes;
  return {
    serverPages: stayServer ? pageList(pages.filter((page) => page.prerender === 'server').map((page) => page.name)) : NO_PAGES,
    followPages: modeChanges ? pageList(followers.map((page) => page.name)) : NO_PAGES,
    needsPaths: modeChanges && after === 'static' ? pageList(followers.filter((page) => page.needsPaths).map((page) => page.name)) : NO_PAGES,
  };
}
