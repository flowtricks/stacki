// The Site settings screen's Hosting rows: the site's hosting mode (astro.config `output`) and its server adapter,
// changed after a review, never in place. A change is planned from disk (the config's text before and after, the
// package it installs or may remove, and the pages it affects) and written as one undo step only when the person
// confirms it. Astro 7 semantics: `output: 'static'` (the default, so Stacki writes it by taking `output` out)
// builds every page once unless a page says `prerender = false`; `output: 'server'` builds every page on each visit
// unless a page says `prerender = true`; either way a page built on each visit needs an adapter.
//
// The adapters and their packages are the page-rendering ones (pageRendering.ts); nothing here reads files.
import { assert } from '../core/assert';
import { boolean, count, digest, list, optional, record, text } from '../core/boundary';
import type { Digest } from '../core/brand';
import {
  ADAPTER_PACKAGE_NAMES,
  ADAPTER_PACKAGES,
  parseRenderingAdapter,
  RENDERING_ADAPTERS,
  parseRenderingMode,
  type RenderingAdapter,
  type RenderingMode,
} from './pageRendering';

export const SITE_HOSTING_LIMITS = {
  /** Only astro.config changes: the package files are the installer's (packageInstaller.ts), never listed here. */
  filesMax: 1,
  /** One side of the config; larger configs are refused before planning (ASTRO_CONFIG_LIMITS). */
  textCharsMax: 1_000_000,
  /** Pages a review names in each impact line; the rest are counted. */
  pagesNamedMax: 6,
  pageNameCharsMax: 300,
} as const satisfies Record<string, number>;

/**
 * What the person chose. `mode`: the hosting mode, with the adapter the site already has (or none, for "once").
 * `adapter`: add one, or switch to another; `server` also makes "each visit" the site's mode (choosing
 * "Build on each visit" in a site with no adapter). `no-adapter`: take the adapter out.
 */
export type HostingChange =
  | { readonly kind: 'mode'; readonly mode: RenderingMode }
  | { readonly kind: 'adapter'; readonly adapter: RenderingAdapter; readonly then: 'keep-mode' | 'server' }
  | { readonly kind: 'no-adapter' };

export interface HostingPlanFile {
  /** Project-relative and `/`-separated. */
  readonly file: string;
  readonly before: string;
  readonly after: string;
}

/** Page names (`blog/[slug].astro`), a few of them, and how many more. */
export interface PageList {
  readonly names: readonly string[];
  readonly more: number;
}

export interface HostingImpact {
  /** Pages that say `prerender = false`: built on each visit whatever the mode, so they need an adapter. */
  readonly serverPages: PageList;
  /** Pages that say nothing and so change how they are built with the mode. */
  readonly followPages: PageList;
  /** Pages with `[name]` and no `getStaticPaths` that the change would build once: the build fails until they list addresses. */
  readonly needsPaths: PageList;
}

export interface HostingPlan {
  readonly change: HostingChange;
  /** The config's digest before: the write is refused when the file changed since this review. */
  readonly revision: Digest;
  /** The adapter the change chose, for a change that adds or switches one. */
  readonly adapter: RenderingAdapter | undefined;
  /** True when that adapter is the one for the host the site publishes to. */
  readonly fromHost: boolean;
  /** The package installed before the config is written. */
  readonly install: string | undefined;
  /** The package the adapter came from, which the person may also remove (kept by default). */
  readonly removable: string | undefined;
  /** The site's mode after the change. */
  readonly mode: RenderingMode;
  readonly files: readonly HostingPlanFile[];
  readonly impact: HostingImpact;
}

export interface HostingApplyRequest {
  readonly change: HostingChange;
  /** The digest the review showed. */
  readonly revision: Digest;
  /** Also uninstall `removable`. Only a change that takes an adapter out or switches it may say so. */
  readonly removePackage: boolean;
}

/** What the screen needs before anything is planned: the adapter for the host the site publishes to, if known. */
export interface HostingFacts {
  readonly hostAdapter: RenderingAdapter | undefined;
}

export interface HostingApplied {
  /** The undo token (page:revertSettings): the config's edit, undone as one step. */
  readonly undo: string;
  /** False when `removePackage` was asked but the package could not be removed (the config was still written). */
  readonly packageRemoved: boolean;
}

/** The adapter a package is, when it is one Stacki can install and write. */
export function adapterOfPackage(packageName: string): RenderingAdapter | undefined {
  return RENDERING_ADAPTERS.find((adapter) => ADAPTER_PACKAGES[adapter].packageName === packageName);
}

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

export function parseHostingChange(input: unknown): HostingChange {
  const value = record(input);
  switch (value['kind']) {
    case 'mode':
      return { kind: 'mode', mode: parseRenderingMode(value['mode']) };
    case 'adapter': {
      const then = value['then'];
      if (then !== 'keep-mode' && then !== 'server') {
        throw new Error('Hosting change: an adapter keeps the mode or makes it each visit');
      }
      return { kind: 'adapter', adapter: parseRenderingAdapter(value['adapter']), then };
    }
    case 'no-adapter':
      return { kind: 'no-adapter' };
    default:
      throw new Error('Hosting change: mode, adapter or no-adapter');
  }
}

export function parseHostingApplyRequest(input: unknown): HostingApplyRequest {
  const value = record(input);
  const change = parseHostingChange(value['change']);
  const removePackage = boolean(value['removePackage']);
  if (removePackage && change.kind === 'mode') {
    throw new Error('Hosting change: a mode change removes no package');
  }
  return { change, revision: digest(value['revision']), removePackage };
}

export function parseHostingFacts(input: unknown): HostingFacts {
  const value = record(input);
  return { hostAdapter: optional(parseRenderingAdapter)(value['hostAdapter']) };
}

export function parseHostingApplied(input: unknown): HostingApplied {
  const value = record(input);
  const undo = text(value['undo']);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(undo)) {
    throw new Error('Hosting applied: an undo token');
  }
  return { undo, packageRemoved: boolean(value['packageRemoved']) };
}

function adapterPackage(input: unknown): string {
  const name = text(input);
  if (!ADAPTER_PACKAGE_NAMES.includes(name)) {
    throw new Error('Hosting plan: a package is one of the adapters');
  }
  return name;
}

function parsePlanFile(input: unknown): HostingPlanFile {
  const value = record(input);
  const file = text(value['file']);
  if (file.length === 0 || file.startsWith('/') || file.includes('\\') || file.split('/').includes('..')) {
    throw new Error('Hosting plan: a file is project-relative and /-separated');
  }
  const before = text(value['before']);
  const after = text(value['after']);
  if (before.length > SITE_HOSTING_LIMITS.textCharsMax || after.length > SITE_HOSTING_LIMITS.textCharsMax) {
    throw new Error('Hosting plan: a file exceeds the review limit');
  }
  if (before === after) {
    throw new Error('Hosting plan: a listed file changes');
  }
  return { file, before, after };
}

function parsePageList(input: unknown): PageList {
  const value = record(input);
  const names = list(text)(value['names']);
  if (names.length > SITE_HOSTING_LIMITS.pagesNamedMax) {
    throw new Error('Hosting plan: a few pages are named');
  }
  if (names.some((name) => name.length === 0 || name.length > SITE_HOSTING_LIMITS.pageNameCharsMax)) {
    throw new Error('Hosting plan: a page name is short text');
  }
  return { names, more: count(value['more']) };
}

export function parseHostingPlan(input: unknown): HostingPlan {
  const value = record(input);
  const change = parseHostingChange(value['change']);
  const adapter = optional(parseRenderingAdapter)(value['adapter']);
  const install = optional(adapterPackage)(value['install']);
  const removable = optional(adapterPackage)(value['removable']);
  if (install !== undefined && (adapter === undefined || ADAPTER_PACKAGES[adapter].packageName !== install)) {
    throw new Error('Hosting plan: the package installed is the chosen adapter’s');
  }
  if (change.kind === 'mode' && (install !== undefined || removable !== undefined)) {
    throw new Error('Hosting plan: a mode change installs and removes nothing');
  }
  const files = list(parsePlanFile)(value['files']);
  if (files.length === 0 || files.length > SITE_HOSTING_LIMITS.filesMax) {
    throw new Error('Hosting plan: the config changes');
  }
  assert(files.length <= SITE_HOSTING_LIMITS.filesMax, 'Hosting plan: bounded files');
  const impact = record(value['impact']);
  return {
    change,
    revision: digest(value['revision']),
    adapter,
    fromHost: boolean(value['fromHost']),
    install,
    removable,
    mode: parseRenderingMode(value['mode']),
    files,
    impact: {
      serverPages: parsePageList(impact['serverPages']),
      followPages: parsePageList(impact['followPages']),
      needsPaths: parsePageList(impact['needsPaths']),
    },
  };
}
