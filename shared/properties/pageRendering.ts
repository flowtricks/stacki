// How a page is built: once, when the site is built (Astro "prerendered", SSG), or on each visit by a server (SSR).
//
// Astro decides it per page from two places: the page's own `export const prerender = true | false`, and, for a page
// that says nothing, the project's `output` setting (`static`, the default, or `server`). A page can only be built on
// each visit when the project has an adapter, the package that runs the site on a host's server. This module holds
// the contract both hosts share: what a scan says about each page and about the project, which choices the Page
// settings dialog may offer, and which adapter suits a host. Nothing here reads files or runs code.
import { assert } from '../core/assert';
import { record, text } from '../core/boundary';

/** What the scan knows about a page: `unknown` when code decides it (an expression, or a computed `output`). */
export const PAGE_RENDERINGS = ['static', 'server', 'unknown'] as const;
export type PageRendering = (typeof PAGE_RENDERINGS)[number];

/** A mode a person can choose for a page. */
export type RenderingMode = Exclude<PageRendering, 'unknown'>;

/** The project's `output` as the config writes it plainly; `code` when code computes it. */
export type ProjectOutput = 'static' | 'server' | 'code';

/** Whether the config switches on an adapter: `code` when a spread or later code may set one. */
export type ProjectAdapter = 'none' | 'present' | 'code';

export interface ProjectRendering {
  readonly output: ProjectOutput;
  readonly adapter: ProjectAdapter;
}

/** A project with no config builds every page once and has no adapter: Astro's defaults. */
export const DEFAULT_PROJECT_RENDERING: ProjectRendering = { output: 'static', adapter: 'none' };

export function parsePageRendering(input: unknown): PageRendering {
  const value = text(input);
  const found = PAGE_RENDERINGS.find((each) => each === value);
  if (found === undefined) {
    throw new Error('Page rendering: expected static, server or unknown');
  }
  return found;
}

export function parseRenderingMode(input: unknown): RenderingMode {
  const value = parsePageRendering(input);
  if (value === 'unknown') {
    throw new Error('Page rendering: a chosen mode is static or server');
  }
  return value;
}

export function parseProjectRendering(input: unknown): ProjectRendering {
  const value = record(input);
  const output = value['output'];
  const adapter = value['adapter'];
  if (output !== 'static' && output !== 'server' && output !== 'code') {
    throw new Error('Project rendering: output is static, server or code');
  }
  if (adapter !== 'none' && adapter !== 'present' && adapter !== 'code') {
    throw new Error('Project rendering: adapter is none, present or code');
  }
  return { output, adapter };
}

/** The mode a page that says nothing gets; undefined when code decides it. */
export function projectDefaultMode(project: ProjectRendering): RenderingMode | undefined {
  switch (project.output) {
    case 'static':
      return 'static';
    case 'server':
      return 'server';
    case 'code':
      return undefined;
    default: {
      const exhaustive: never = project.output;
      return exhaustive;
    }
  }
}

// Adapters: the package that lets Astro answer a visit on a host's server. One per host Stacki publishes to, and
// Node for anything else. The call is written into astro.config exactly as Astro's own docs write it.

export const RENDERING_ADAPTERS = ['netlify', 'vercel', 'cloudflare', 'node'] as const;
export type RenderingAdapter = (typeof RENDERING_ADAPTERS)[number];

export interface AdapterPackage {
  readonly packageName: string;
  /** The name the config imports it as. */
  readonly binding: string;
  /** What `adapter:` is set to. */
  readonly call: string;
  /** The adapter's own product name, shown in the dropdown. */
  readonly label: string;
}

export const ADAPTER_PACKAGES: Readonly<Record<RenderingAdapter, AdapterPackage>> = {
  netlify: { packageName: '@astrojs/netlify', binding: 'netlify', call: 'netlify()', label: 'Netlify' },
  vercel: { packageName: '@astrojs/vercel', binding: 'vercel', call: 'vercel()', label: 'Vercel' },
  cloudflare: { packageName: '@astrojs/cloudflare', binding: 'cloudflare', call: 'cloudflare()', label: 'Cloudflare' },
  // Standalone: the built site starts its own server, which is what a host without an adapter of its own runs.
  node: { packageName: '@astrojs/node', binding: 'node', call: "node({ mode: 'standalone' })", label: 'Node.js' },
};

export function parseRenderingAdapter(input: unknown): RenderingAdapter {
  const value = text(input);
  const found = RENDERING_ADAPTERS.find((each) => each === value);
  if (found === undefined) {
    throw new Error('Rendering adapter: unknown adapter');
  }
  return found;
}

// The hosts Stacki publishes to (publishConfig.ts's providers) and the adapter each one runs.
const HOST_ADAPTERS: ReadonlyMap<string, RenderingAdapter> = new Map([
  ['netlify', 'netlify'],
  ['vercel', 'vercel'],
  ['cloudflare', 'cloudflare'],
  ['cloudflare-workers', 'cloudflare'],
]);

/** The adapter for the host the project publishes to; undefined when no host is known. */
export function adapterForHost(provider: string | undefined): RenderingAdapter | undefined {
  return provider === undefined ? undefined : HOST_ADAPTERS.get(provider);
}

/** Every adapter package the editor may install: the installer refuses any other name. */
export const ADAPTER_PACKAGE_NAMES: readonly string[] = RENDERING_ADAPTERS.map((each) => ADAPTER_PACKAGES[each].packageName);

// What the dialog offers for a page. Each mode is a choice the person can make, or a reason it cannot be made here.

export type ModeChoice =
  | { readonly kind: 'ready' }
  /** Choosing it first offers to add an adapter (only the server mode, only when the project has none). */
  | { readonly kind: 'needs-adapter' }
  | { readonly kind: 'refused'; readonly reason: RenderingRefusal };

export type RenderingRefusal =
  /** The page sets its mode with code, so the editor cannot read or change it with certainty. */
  | 'code'
  /** A Markdown page takes the project's mode: it has no place to say its own. */
  | 'not-astro'
  /** A page with `[name]` in its address needs a list of its addresses before it can be built once. */
  | 'needs-paths'
  /** The config sets its adapter with code, so the editor cannot tell whether one is there. */
  | 'adapter-code';

export interface PageRenderingChoices {
  readonly current: PageRendering;
  readonly static: ModeChoice;
  readonly server: ModeChoice;
}

export interface PageRenderingFacts {
  readonly name: string;
  readonly rendering: PageRendering;
  /** Whether the page's code has a `getStaticPaths` (needed when a dynamic page is built once). */
  readonly hasStaticPaths: boolean;
}

const READY: ModeChoice = { kind: 'ready' };

/** Which of the two modes the dialog offers for a page, and why one is not. */
export function renderingChoices(page: PageRenderingFacts, project: ProjectRendering): PageRenderingChoices {
  assert(page.name.length > 0, 'A page is named');
  if (!page.name.toLowerCase().endsWith('.astro')) {
    const refused: ModeChoice = { kind: 'refused', reason: 'not-astro' };
    return { current: page.rendering, static: refused, server: refused };
  }
  if (page.rendering === 'unknown') {
    const refused: ModeChoice = { kind: 'refused', reason: 'code' };
    return { current: page.rendering, static: refused, server: refused };
  }
  const dynamic = page.name.includes('[');
  let staticChoice = READY;
  if (dynamic) {
    if (!page.hasStaticPaths) {
      staticChoice = { kind: 'refused', reason: 'needs-paths' };
    }
  }
  let serverChoice = READY;
  switch (project.adapter) {
    case 'present':
      break;
    case 'none':
      serverChoice = { kind: 'needs-adapter' };
      break;
    case 'code':
      serverChoice = { kind: 'refused', reason: 'adapter-code' };
      break;
    default: {
      const exhaustive: never = project.adapter;
      return exhaustive;
    }
  }
  // The mode a page already has is always shown as chosen, never refused: refusing it would read as "this page is broken".
  return {
    current: page.rendering,
    static: page.rendering === 'static' ? READY : staticChoice,
    server: page.rendering === 'server' ? READY : serverChoice,
  };
}
