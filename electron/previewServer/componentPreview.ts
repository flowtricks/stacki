// Standalone palette previews need sample inputs for guarded text content.
// Authored defaults run inside the component; preview data never evaluates source expressions.
import { parsePropSchema } from '../parse/astroParser';
import { assert } from '../../shared/core/assert';
import { codeLiteral } from '../../shared/core/codeLiteral';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { componentPreviewStylesModule, componentPreviewStyleText } from './componentPreviewStyles';
import { CANVAS_ROUTE_FILE, canvasRouteMiddleware, renderComponentCanvasPage } from './canvasRoute';
import { readPropModel } from '../parse/propModel/readPropModel';
import { previewRendersNoContent, previewRendersOnlyName, SAMPLE_ATTEMPT_LABELS } from '../../shared/properties/previewSnapshot';
import {
  ATTEMPT_LIMITS,
  buildPreviewAttempts,
  previewDependencyFiles,
  previewDependencySources,
  previewKey,
  type AuthoredOrigin,
  type PreviewAttempt,
} from './previewAttempts';
import { previewTypePrelude, readPathAliases, type PreludeFiles } from './previewTypePrelude';
import { PREVIEW_DATE_TAG, PREVIEW_ENTRY_TAG, PREVIEW_IMAGE_TAG } from './previewSampleProps';
import { PAGES_FOLDER, foldersFor, isWithin, type ProjectFolders } from '../../shared/properties/projectFolders';
import {
  componentPreviewContextModule,
  componentPreviewSample,
  readPreviewProjectIndex,
  type PreviewProjectIndex,
  type PreviewSample,
  type PreviewSampleValue,
  type PreviewSlot,
} from './componentPreviewContext';
import {
  componentPreviewRecipe,
  previewModuleSource,
  instanceMarkupNodes,
  instancePreviewRecipe,
  previewDefaultsPath,
  readPreviewDefaults,
  starterPreviewDefaults,
  RECIPE_LIMITS,
  type PreviewRecipe,
  type PreviewRecipeNode,
} from './componentPreviewRecipe';

const PREVIEW_LIMITS = {
  nameCharsMax: 200,
  rootsMax: 8,
} as const;

/**
 * What the route puts in the component's slots. `recipe` is the project's insertion recipe
 * (componentPreviewRecipe.ts): the component and everything nested in it, rendered by the recipe
 * node component, and the component files among them, which the route loads before it renders.
 */
export type ComponentPreviewSlot =
  PreviewSlot | { readonly kind: 'recipe'; readonly node: Extract<PreviewRecipeNode, { readonly component: string }>; readonly files: readonly string[] };

export interface ComponentPreviewInputs {
  readonly props: Readonly<Record<string, PreviewSampleValue>>;
  readonly missing: readonly string[];
  readonly slot: ComponentPreviewSlot;
}

/**
 * The props and slot a preview renders the component with. A recipe wins over everything: the
 * preview shows what inserting the component produces. Without one, a real instance's literal
 * props and plain children win over invented ones.
 */
export function componentPreviewInputs(source: unknown, name: unknown, sample?: PreviewSample, recipe?: PreviewRecipe): ComponentPreviewInputs {
  const text = previewString(source, 'Component source');
  const label = previewString(name, 'Component name');
  assert(label.length <= PREVIEW_LIMITS.nameCharsMax, 'Component name: exceeds length limit');
  const schema = parsePropSchema(text);
  const props: Record<string, PreviewSampleValue> = {};
  for (const field of schema) {
    if (field.name === 'preview' && field.type === 'boolean') {
      // The project's design-mode switch ("keep open in design mode"), set over its default: with
      // it, and the `stacki-designer` class the route puts on <html>, a modal, dropdown or tab set
      // shows what it holds instead of waiting to be opened. Only a preview reads it.
      props[field.name] = true;
      continue;
    }
    // Even false, empty, or expression defaults belong to the component author.
    if (field.default !== undefined || field.defaultExpr) {
      continue;
    }
    if (field.type === 'string') {
      if (/^(heading|title|label|text|description|caption|summary|content)$/i.test(field.name)) {
        props[field.name] = label;
      } else if (field.name === 'id') {
        // A modal or a tab set often renders nothing without an id to be opened by; the preview gives it one.
        props[field.name] = 'stacki-preview-' + label.replace(/[^\w-]/g, '-');
      }
    } else if (field.name === 'render' && field.type === 'boolean') {
      props[field.name] = true;
    } else if (field.type === 'enum' && !field.optional) {
      const option = field.options?.[0];
      if (option !== undefined) {
        props[field.name] = option;
      }
    }
  }
  // A real instance shows the component as the site uses it: its literal props win over
  // invented ones, and its plain children replace the name placeholder in the slot.
  // The project's recipe is what an insert produces, so it wins over both.
  Object.assign(props, recipe === undefined ? (sample?.props ?? {}) : recipe.recipe.props);
  // Imported objects and page-scoped values cannot be invented safely. Do not execute
  // a standalone component when its declared required inputs are unavailable.
  const missing = schema
    .filter((field) => !field.optional)
    .filter((field) => field.default === undefined && !field.defaultExpr)
    .filter((field) => !Object.hasOwn(props, field.name))
    .map((field) => field.name);
  assert(missing.length <= schema.length, 'Missing preview inputs belong to the prop schema');
  return { props, missing, slot: recipe === undefined ? (sample?.slot ?? { kind: 'name' }) : recipeSlot(recipe, props) };
}

function recipeSlot(recipe: PreviewRecipe, props: Readonly<Record<string, PreviewSampleValue>>): ComponentPreviewSlot {
  const content = recipe.recipe.content;
  switch (content.kind) {
    case 'empty':
      return { kind: 'none' };
    case 'text':
      return { kind: 'html', html: escapeHTML(content.text) };
    case 'children':
      // The owner renders with every prop the preview settled on, the recipe's among them.
      return { kind: 'recipe', node: { ...recipe.node, props }, files: recipe.files };
    default: {
      const exhaustive: never = content;
      return exhaustive;
    }
  }
}

function escapeHTML(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function componentPreviewPath(paths: readonly string[], requestedPath: unknown, requestedName: unknown): string | undefined {
  // This pure function is also emitted into the Astro page. Keep its bounds and
  // checks self-contained so edge adapters need neither Node nor CommonJS.
  if (paths.length > 50000) {
    throw new Error('Preview file count exceeds limit');
  }
  if (typeof requestedPath !== 'string' || typeof requestedName !== 'string') {
    throw new Error('Component path and name: expected string');
  }
  if (requestedPath.length > 4096 || requestedName.length > 200) {
    throw new Error('Component path or name: exceeds length limit');
  }
  const selected = requestedPath;
  const name = requestedName;
  if (selected) {
    const key = '/' + selected.replace(/^\/+/, '');
    // Only a file the route's own globs loaded can match: those name the configured
    // component and layout folders (.stacki/folders.json), so src/ is the outer bound.
    if (/^\/(src|node_modules)\/.+\.astro$/.test(key)) {
      return paths.find((candidate) => candidate === key);
    }
    return undefined;
  }
  if (/^[A-Za-z][\w-]*$/.test(name)) {
    return paths.find((candidate) => candidate.endsWith('/' + name + '.astro'));
  }
  return undefined;
}

/**
 * How the route lays the component out. `popup` fits a fixed 1200 px stage into the hover card,
 * centred and scaled to its height. `page` gives the stage the width of the frame, anchored top
 * left at scale 1 and cut off at the bottom, so the host can scale the whole frame instead. `snapshot` lays
 * the stage out as `popup` does but never scales it, and hands the host the rendered markup to keep.
 */
export type ComponentPreviewLayout = 'popup' | 'page' | 'snapshot';

export function componentPreviewLayout(requested: unknown): ComponentPreviewLayout {
  // Emitted into the Astro page like componentPreviewPath: self-contained, no outside names.
  // Anything but the exact word keeps the popup layout the route always had.
  return requested === 'page' ? 'page' : requested === 'snapshot' ? 'snapshot' : 'popup';
}

export function componentPreviewPlugin(projectDirectories: readonly string[], packages: (root: string) => readonly PackagePreviewSource[] = () => []) {
  assert(projectDirectories.length > 0, 'Preview plugin requires a project root');
  assert(projectDirectories.length <= PREVIEW_LIMITS.rootsMax, 'Preview root count exceeds limit');
  const roots = projectDirectories.map((directory) => path.resolve(directory));
  const root = roots[0];
  assert(root !== undefined, 'Preview plugin requires a project root');
  // Rendering the route loads every component's preview inputs once. They share one read
  // of the project, which any .astro change discards.
  let index: PreviewProjectIndex | undefined;
  const projectIndex = (): PreviewProjectIndex => {
    index ??= readPreviewProjectIndex(root);
    return index;
  };
  // The starter recipes over the project's components, read again with the index (after any component edit).
  let starters: { readonly index: PreviewProjectIndex; readonly config: ReturnType<typeof starterPreviewDefaults> } | undefined;
  const starterRecipes = (): ReturnType<typeof starterPreviewDefaults> => {
    const current = projectIndex();
    if (starters === undefined || starters.index !== current) {
      starters = { index: current, config: starterPreviewDefaults(root, projectComponentFiles(current)) };
    }
    return starters.config;
  };
  // What the key of every snapshot depends on besides the component: the project's styles and page context.
  // Read once, and again after any style or component file changes.
  let stylesText: string | undefined;
  const projectStyles = (): string => {
    stylesText ??= componentPreviewStyleText(root) + '\n' + componentPreviewContextModule(root, projectIndex()).code;
    return stylesText;
  };
  const files: PreludeFiles = { read: readTextFile };
  let aliases: ReturnType<typeof readPathAliases> | undefined;
  let aliasesRead = false;
  const pathAliases = () => {
    if (!aliasesRead) {
      aliases = readPathAliases(root, files);
      aliasesRead = true;
    }
    return aliases;
  };
  return {
    name: 'avb-component-preview',
    enforce: 'pre' as const,
    resolveId(id: string): string | undefined {
      return PREVIEW_VIRTUAL_MODULES.includes(id) ? '\0' + id : undefined;
    },
    // A canvas page asked for at the preview route renders on the canvas route (canvasRoute.ts).
    configureServer(server: { readonly middlewares: { readonly use: (handler: typeof canvasRouteMiddleware) => void } }): void {
      server.middlewares.use(canvasRouteMiddleware);
    },
    watchChange(id: string): void {
      if (id.endsWith('.astro')) {
        index = undefined;
      }
      if (/\.(astro|css|scss)$/.test(id)) {
        stylesText = undefined;
      }
      if (id.endsWith('tsconfig.json')) {
        aliasesRead = false;
      }
    },
    load(this: unknown, id: string): string | undefined {
      if (id === '\0virtual:stacki-component-preview-context') {
        const context = componentPreviewContextModule(root, projectIndex());
        for (const file of context.watchFiles) {
          addWatchFile(this, file);
        }
        return context.code;
      }
      if (id === '\0virtual:stacki-package-components') {
        const root = roots[0];
        assert(root !== undefined, 'Package preview requires a project root');
        return packagePreviewModule(packages(root), root);
      }
      if (id === '\0virtual:stacki-component-preview-styles') {
        const root = roots[0];
        assert(root !== undefined, 'Preview styles require a project root');
        return componentPreviewStylesModule(root);
      }
      const separator = id.indexOf('?');
      if (separator < 0) {
        return undefined;
      }
      const query = new URLSearchParams(id.slice(separator + 1));
      if (!query.has('raw') || !query.has('stacki-preview-props')) {
        return undefined;
      }
      const file = path.resolve(id.slice(0, separator));
      // Only the route's globs ask for these, and they name the configured component and
      // layout folders (renderComponentPreviewPage), all under src/ and never in its pages.
      const relative = roots
        .map((candidate) => path.relative(candidate, file).split(path.sep).join('/'))
        .find((candidate) => /^src\/.+\.astro$/.test(candidate) && !isWithin(PAGES_FOLDER, candidate));
      assert(relative !== undefined, 'Preview metadata must belong to a project component or layout');
      const source = fs.readFileSync(file, 'utf8');
      const name = path.basename(file, '.astro');
      // Saving a recipe changes what the preview should show, even before the file exists.
      addWatchFile(this, previewDefaultsPath(root));
      // The recipes an insert writes: the project's saved ones, else the starters every new project gets.
      const config = readPreviewDefaults(root) ?? starterRecipes();
      const recipe = componentPreviewRecipe(root, relative, config);
      let authored: AuthoredPreview | undefined;
      // The page the card takes its layout's styles and scripts from: the first that uses the component.
      const found = componentPreviewSample(projectIndex(), relative);
      const context = previewContextRoute(found?.host);
      if (recipe !== undefined) {
        // The owner is this module's own file; the components it nests are watched here.
        for (const file of recipe.files.filter((candidate) => candidate !== relative)) {
          addWatchFile(this, path.join(root, file));
        }
        authored = { origin: 'recipe', inputs: componentPreviewInputs(source, name, undefined, recipe) };
      } else {
        if (found !== undefined) {
          // Editing the sampled instance changes what the preview should show.
          addWatchFile(this, path.join(root, found.host));
          // Children with components or named slots render through the recipe node component, as the page has them.
          const instance = instanceRecipe(projectIndex(), relative, found.host, found.sample);
          authored = { origin: 'instance', inputs: componentPreviewInputs(source, name, instance === undefined ? found.sample : undefined, instance) };
        }
      }
      const data = previewModuleData(root, file, relative, source, name, authored, projectStyles(), pathAliases(), files);
      // The files whose edit reloads a card's live frame: the component and what it imports, nothing else.
      const watch = [file, ...previewDependencyFiles(file, source, pathAliases(), files)];
      return previewModuleSource({ ...data, context, watch }, recipe?.code);
    },
  };
}

/** The project's components a starter recipe may name: every .astro file under src outside its pages. */
function projectComponentFiles(index: PreviewProjectIndex): readonly string[] {
  return index.others.map((file) => file.relative);
}

/**
 * The address of the page a card takes its context from (`src/pages/clinics.astro` is `/clinics`, an `index` its
 * folder). A page with a parameter in its path, or none at all, gives the home page: every page shares its layout.
 */
export function previewContextRoute(host: string | undefined): string {
  if (host === undefined || !host.startsWith(PAGES_FOLDER + '/')) {
    return '/';
  }
  const route = host.slice(PAGES_FOLDER.length).replace(/\.(astro|mdx?)$/i, '');
  if (/[[\]]/.test(route) || !/^[\w/.-]+$/.test(route)) {
    return '/';
  }
  const address = route === '/index' ? '/' : route.endsWith('/index') ? route.slice(0, -'/index'.length) : route;
  assert(address.startsWith('/'), 'A context route is a path on the dev server');
  assert(!address.startsWith('//'), 'A context route never names another host');
  return address;
}

function instanceRecipe(index: PreviewProjectIndex, relative: string, host: string, sample: PreviewSample): PreviewRecipe | undefined {
  if (sample.markup === undefined) {
    return undefined;
  }
  const file = [...index.pages, ...index.others].find((candidate) => candidate.relative === host);
  assert(file !== undefined, 'Preview instance: the sampled host is in the index');
  const markup = instanceMarkupNodes(sample.markup, file.imports);
  return markup === undefined ? undefined : instancePreviewRecipe(relative, sample.props, markup);
}

function readTextFile(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

/** The inputs the project itself gives a preview, and whether they are its insertion recipe or a real instance. */
export interface AuthoredPreview {
  readonly origin: AuthoredOrigin;
  readonly inputs: ComponentPreviewInputs;
}

/** Everything the route needs to draw one component: its attempts in order, and the key of the result. */
export interface ComponentPreviewModule {
  readonly key: string;
  readonly attempts: readonly PreviewAttempt<ComponentPreviewSlot>[];
  /** Why there is nothing to draw, when there are no attempts. */
  readonly missing: readonly string[];
}

export function previewModuleData(
  root: string,
  file: string,
  relative: string,
  source: string,
  name: string,
  authored: AuthoredPreview | undefined,
  styles: string,
  aliases: ReturnType<typeof readPathAliases>,
  files: PreludeFiles,
): ComponentPreviewModule {
  assert(path.isAbsolute(file), 'A preview module is built for an absolute file');
  const prelude = previewTypePrelude(file, source, aliases, files);
  const model = readPropModel(source, prelude);
  const base = componentPreviewInputs(source, name);
  const attempts = buildPreviewAttempts<ComponentPreviewSlot>({
    source,
    name,
    model,
    authored: authored === undefined ? undefined : { origin: authored.origin, props: authored.inputs.props, slot: authored.inputs.slot },
    baseProps: base.props,
  });
  const dependencies = previewDependencySources(file, source, aliases, files);
  const key = previewKey({ source, dependencies, styles, attempts });
  assert(attempts.length > 0, 'A preview module has an attempt: ' + relative + ' under ' + root);
  return { key, attempts, missing: [] };
}

/**
 * Keeps the dev server from reloading a card for an edit that is not its component's: a full reload the server sends
 * names the file that triggered it, and only one this page watches (meta avb-watch) gets through. Style updates
 * still apply in place. Runs before the dev server's client, which opens its socket with the `vite-hmr` protocol.
 */
export const HMR_FILTER_SCRIPT = `(function () {
  var Native = window.WebSocket;
  if (!Native) return;
  var watched = [];
  try {
    var meta = document.querySelector('meta[name="avb-watch"]');
    watched = JSON.parse((meta && meta.getAttribute('content')) || '[]');
  } catch (e) { watched = []; }
  function wanted(data) {
    var message;
    try { message = JSON.parse(data); } catch (e) { return true; }
    if (!message || message.type !== 'full-reload') return true;
    return typeof message.triggeredBy === 'string' && watched.indexOf(message.triggeredBy) >= 0;
  }
  function Filtered(url, protocols) {
    var socket = protocols === undefined ? new Native(url) : new Native(url, protocols);
    if (String(protocols).indexOf('vite-hmr') < 0) return socket;
    var add = socket.addEventListener.bind(socket);
    socket.addEventListener = function (type, listener, options) {
      if (type !== 'message') return add(type, listener, options);
      return add(type, function (event) { if (wanted(event.data)) listener.call(socket, event); }, options);
    };
    return socket;
  }
  Filtered.prototype = Native.prototype;
  Filtered.CONNECTING = Native.CONNECTING;
  Filtered.OPEN = Native.OPEN;
  Filtered.CLOSING = Native.CLOSING;
  Filtered.CLOSED = Native.CLOSED;
  window.WebSocket = Filtered;
})();`;

const PREVIEW_VIRTUAL_MODULES: readonly string[] = [
  'virtual:stacki-component-preview-context',
  'virtual:stacki-component-preview-styles',
  'virtual:stacki-package-components',
];

/**
 * Registers a file whose edits must reload a virtual module. Vite passes its plugin
 * context as `this`; tests call `load` on the plugin object, which has no watcher.
 */
function addWatchFile(context: unknown, file: string): void {
  assert(path.isAbsolute(file), 'Watched preview files are absolute');
  if (typeof context !== 'object' || context === null || !('addWatchFile' in context)) {
    return;
  }
  const watch = context.addWatchFile;
  assert(typeof watch === 'function', 'A plugin context addWatchFile is a function');
  Reflect.apply(watch, context, [file]);
}

/** The recipe node component, written beside the route's page: the page imports it by this name. */
export const PREVIEW_RECIPE_FILE = 'stacki-preview-recipe.astro';

/** The guard and attempt components, written beside the route's page: the page imports the attempt by this name. */
export const PREVIEW_ATTEMPT_FILE = 'stacki-preview-attempt.astro';
export const PREVIEW_GUARD_FILE = 'stacki-preview-guard.astro';

/** Every generated file the route imports from beside its page, by file name. */
export function previewSupportFiles(): Readonly<Record<string, string>> {
  return {
    [PREVIEW_RECIPE_FILE]: renderComponentPreviewRecipe(),
    [PREVIEW_ATTEMPT_FILE]: renderComponentPreviewAttempt(),
    [PREVIEW_GUARD_FILE]: renderComponentPreviewGuard(),
    // The canvas route's page (canvasRoute.ts): each host injects it at /__avb/canvas from beside the preview route's.
    [CANVAS_ROUTE_FILE]: renderComponentCanvasPage(),
  };
}

export function renderComponentPreviewGuard(): string {
  return PREVIEW_GUARD.replace('__STACKI_ONLY_NAME__', () => previewRendersOnlyName.toString() + '\n' + previewRendersNoContent.toString());
}

export function renderComponentPreviewAttempt(): string {
  // One slot position per possible named slot; Astro needs each one written out in the template.
  const positions = Array.from(
    { length: ATTEMPT_LIMITS.namedSlotsMax },
    (_, index) => `<Fragment slot={namedName(${index})} set:html={namedHtml(${index})} />`,
  );
  return PREVIEW_ATTEMPT.replace('__STACKI_PREVIEW_RECIPE__', PREVIEW_RECIPE_FILE)
    .replace('__STACKI_DATE_TAG__', PREVIEW_DATE_TAG)
    .replace('__STACKI_ENTRY_TAG__', PREVIEW_ENTRY_TAG)
    .replace('__STACKI_IMAGE_TAG__', PREVIEW_IMAGE_TAG)
    .replace('__STACKI_PREVIEW_GUARD__', PREVIEW_GUARD_FILE)
    .replace('__STACKI_NAMED_POSITIONS__', () => positions.join('\n      '));
}

export function renderComponentPreviewRecipe(): string {
  // One slot position per possible group; Astro needs each one written out in the template.
  const positions = Array.from(
    { length: RECIPE_LIMITS.slotsMax },
    (_, index) => `<Fragment slot={slotName(${index})}>{slotNodes(${index}).map((child) => <Astro.self node={child} modules={modules} />)}</Fragment>`,
  );
  return PREVIEW_RECIPE_NODE.replace('__STACKI_SLOT_POSITIONS__', () => positions.join('\n      '));
}

/**
 * The preview route's page. Its globs name the project's component and layout folders
 * (`.stacki/folders.json`, read when the dev server starts), so a configured folder
 * previews like `src/components` does. Without a configuration the page is what it always was.
 */
export function renderComponentPreviewPage(config?: ProjectFolders): string {
  // previewFolders asserts each folder is a plain path, so it sits inside single quotes as it is.
  const globs = previewFolders(config).map((folder) => `'/${folder}/**/*.astro'`);
  // An empty glob list would be a Vite error; a pattern no file matches previews nothing instead.
  const list = '[' + (globs.length === 0 ? ["'/src/__stacki_no_components__/*.astro'"] : globs).join(', ') + ']';
  return PREVIEW_PAGE.replace('__STACKI_PREVIEW_PATH__', () => componentPreviewPath.toString() + '\n' + componentPreviewLayout.toString())
    .replace('__STACKI_PREVIEW_ATTEMPT__', PREVIEW_ATTEMPT_FILE)
    .replace('__STACKI_SAMPLE_LABELS__', () => JSON.stringify(SAMPLE_ATTEMPT_LABELS))
    .replace('__STACKI_HMR_FILTER__', () => JSON.stringify(HMR_FILTER_SCRIPT))
    .replaceAll('__STACKI_PREVIEW_GLOBS__', () => list);
}

/** The folders the preview route loads components from: the component folders, then the layout ones. */
function previewFolders(config: ProjectFolders | undefined): readonly string[] {
  const folders = [...foldersFor('components', config), ...foldersFor('layouts', config)];
  // The parser restricts these to src/; each becomes a glob literal in generated code.
  for (const folder of folders) {
    assert(/^src\/[A-Za-z0-9_. /-]+$/.test(folder), 'previewFolders: a component folder is a plain path under src/');
  }
  return folders;
}

interface PackagePreviewSource {
  readonly file: string;
  readonly importPath: string;
  readonly source: string;
}

function packagePreviewModule(sources: readonly PackagePreviewSource[], root: string): string {
  assert(sources.length <= 10000, 'Package previews are bounded');
  const files: PreludeFiles = { read: readTextFile };
  const entries = sources.map(({ file, importPath, source }) => {
    const inputs = previewModuleData(root, path.resolve(root, file), file, source, path.basename(file, '.astro'), undefined, '', undefined, files);
    // Each value is placed in a generated module, so each is a literal that cannot end the code around it.
    return { key: codeLiteral('/' + file), specifier: codeLiteral(importPath), inputs: codeLiteral(inputs) };
  });
  return (
    'export const packageModules = {' +
    entries.map((entry) => `${entry.key}: () => import(${entry.specifier})`).join(',') +
    '};\n' +
    'export const packageInputs = {' +
    entries.map((entry) => `${entry.key}: async () => (${entry.inputs})`).join(',') +
    '};'
  );
}

// A source is any length: a component's size is the component's own business.
function previewString(input: unknown, label: string): string {
  assert(typeof input === 'string', label + ': expected string');
  return input;
}

const PREVIEW_PAGE = `---
// Generated by Stacki (dev preview only) — do not edit.
// Styles and the default slot retain the project's appearance. Site-wide inline
// styles sit at the start of the body, after the project's stylesheets, where the
// pages' own global components put them. The stage uses
// desktop layout dimensions before fitting its rendered bounds into the card.
// On-demand so Astro.url keeps its query string (prerendered pages get
// their searchParams stripped, even in dev).
export const prerender = false;
__STACKI_PREVIEW_PATH__
import 'virtual:stacki-component-preview-styles';
import { contextStyles, htmlAttributes, bodyAttributes } from 'virtual:stacki-component-preview-context';
import { packageModules, packageInputs } from 'virtual:stacki-package-components';
import Attempt from './__STACKI_PREVIEW_ATTEMPT__';
const mods = {
  ...import.meta.glob(__STACKI_PREVIEW_GLOBS__), ...packageModules,
};
// A canvas page (\`?defaults=<id>\`) never reaches this page: the plugin's middleware hands it to the canvas route
// (canvasRoute.ts), whose styles are the canvas page's own rather than every component's.
const inputs = { ...import.meta.glob(__STACKI_PREVIEW_GLOBS__, {
  query: '?raw&stacki-preview-props', import: 'default',
}), ...packageInputs };
const selected = componentPreviewPath(
  Object.keys(mods), Astro.url.searchParams.get('p') || '', Astro.url.searchParams.get('c') || '',
);
const layout = componentPreviewLayout(Astro.url.searchParams.get('layout'));
const name = selected ? selected.split('/').pop().replace(/\\.astro$/, '') : '';
let C = null;
let attempts = [];
let missing = [];
let key = '';
// The page whose styles, SVG definitions and scripts the component is drawn with: one that uses it, else the home page.
let context = '';
// The files whose edit reloads this page (the component and its imports), as the dev server names them.
let watch = [];
// The components a recipe nests inside an attempt, loaded before rendering: the node component renders synchronously.
const recipeModules = {};
// A snapshot request that names the key the host already holds gets a page that only confirms it, without
// rendering the component or loading its styles' worth of markup.
const known = Astro.url.searchParams.get('known') || '';
let unchanged = false;
const HMR_FILTER = __STACKI_HMR_FILTER__;
if (selected) {
  ({ attempts, missing, key, context, watch = [] } = await inputs[selected]());
  // "Try with sample data": skip the project's own recipe, defaults and instance, and draw from the component's types.
  if (Astro.url.searchParams.get('attempts') === 'sample') {
    const sampled = attempts.filter((attempt) => __STACKI_SAMPLE_LABELS__.includes(attempt.label));
    if (sampled.length > 0) attempts = sampled;
  }
  unchanged = layout === 'snapshot' && known !== '' && known === key;
  if (attempts.length > 0 && !unchanged) {
    C = (await mods[selected]()).default;
    for (const attempt of attempts) {
      if (attempt.slot.kind !== 'recipe') continue;
      for (const file of attempt.slot.files.slice(0, 256)) {
        // The owner is already loaded as C; the components it nests load here.
        const load = '/' + file === selected ? null : mods['/' + file];
        if ('/' + file === selected) recipeModules[file] = C;
        else if (load && !recipeModules[file]) recipeModules[file] = (await load()).default;
      }
    }
  }
}
---
<html {...htmlAttributes} class={[htmlAttributes.class, 'stacki-designer'].filter(Boolean).join(' ')}>
  <head>
    <meta charset="utf-8" />
    <meta name="avb-layout" content={layout} />
    <meta name="avb-key" content={key} />
    <meta name="avb-context" content={context} />
    <meta name="avb-watch" content={JSON.stringify(watch)} />
    {/* Before the dev server's client: a card's frame stays open while the palette is, so it reloads for an edit of
        its own component or what that imports, never for an edit elsewhere or the dev server re-bundling. */}
    <script is:inline set:html={HMR_FILTER}></script>
    <meta name="avb-unchanged" content={unchanged ? '1' : ''} />
    {/* Inline: the stage's own rules, kept as written. A processed style is scoped and served as a CSS module of
        this generated page, which Astro cannot find when the project root is reached through a symlink. */}
    <style is:inline>
      /* Keep authored backgrounds paired with the project's text colors. */
      html, body { margin: 0; height: 100%; overflow: hidden; }
      #avb-stage {
        position: absolute;
        top: 0;
        left: 0;
        width: 1200px;
        transform-origin: 0 0;
        visibility: hidden;
      }
      #avb-empty {
        position: absolute;
        inset: 0;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        text-align: center;
        font: 12px/1.5 -apple-system, system-ui, sans-serif;
        color: #8a8a8a;
      }
      body.avb-is-empty #avb-empty { display: flex; }
    </style>
  </head>
  <body {...bodyAttributes}>
    {contextStyles.map((css) => <style is:inline set:html={css}></style>)}
    <div id="avb-stage">{C ? <Attempt component={C} attempts={attempts} index={0} name={name} modules={recipeModules} /> : null}</div>
    <div id="avb-empty">{missing.length > 0
      ? 'Preview needs data for: ' + missing.join(', ') + '. Open an instance on a page.'
      : 'The component rendered nothing.'}</div>
    <script is:inline>
      (function () {
        var stage = document.getElementById('avb-stage');
        var PAD = 12;
        // Fixed/sticky descendants are out of flow: untransformed they anchor
        // to the iframe viewport (so they measure small), then re-anchor to
        // the transformed stage and spill past the card. Pin them into flow
        // with an inline style, which outranks any stylesheet rule.
        function unfix() {
          var all = stage.querySelectorAll('*');
          for (var i = -1; i < all.length; i++) {
            var el = i < 0 ? stage.firstElementChild : all[i];
            if (!el) continue;
            var p = getComputedStyle(el).position;
            if (p === 'fixed' || p === 'sticky') el.style.position = 'relative';
          }
        }
        // The component's box: the union of the stage's roots. A root that paints nothing of its own (no fill, edge
        // or shadow) is as big as what it holds, not as its block: a paragraph or an aside laid out at the stage's
        // 1200 px would otherwise be fitted to a card as a sliver of tiny text in an empty box.
        var PAINTED_TAGS = /^(img|svg|video|canvas|iframe|picture|input|textarea|select|button|hr|object|embed)$/;
        // A runaway guard far above any component's size; past it the root's own block is the box, as it was.
        var CONTENT_NODES_MAX = 50000;
        function paints(el, style) {
          if (PAINTED_TAGS.test(el.localName)) return true;
          if (opaque(style.backgroundColor) || style.backgroundImage !== 'none') return true;
          if (style.boxShadow !== 'none') return true;
          if (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) return true;
          var sides = ['Top', 'Right', 'Bottom', 'Left'];
          for (var i = 0; i < sides.length; i++) {
            if (style['border' + sides[i] + 'Style'] !== 'none' && parseFloat(style['border' + sides[i] + 'Width']) > 0) return true;
          }
          return false;
        }
        function contentRect(root) {
          var l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
          var add = function (q) {
            if (!q.width && !q.height) return;
            l = Math.min(l, q.left); t = Math.min(t, q.top);
            r = Math.max(r, q.right); b = Math.max(b, q.bottom);
          };
          var painted = false;
          var range = document.createRange();
          var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
          var seen = 0;
          for (var node = walker.nextNode(); node; node = walker.nextNode()) {
            seen++;
            if (seen > CONTENT_NODES_MAX) return null;
            if (node.nodeType === 3) {
              if (!node.data.trim()) continue;
              range.selectNodeContents(node);
              add(range.getBoundingClientRect());
              continue;
            }
            var style = getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            if (paints(node, style)) {
              painted = true;
              add(node.getBoundingClientRect());
            }
          }
          return isFinite(l) ? { left: l, top: t, right: r, bottom: b, painted: painted } : null;
        }
        function bbox(el) {
          var l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
          var textOnly = true;
          for (var i = 0; i < el.children.length; i++) {
            var child = el.children[i];
            var q = child.getBoundingClientRect();
            if (!q.width && !q.height) continue;
            var own = paints(child, getComputedStyle(child)) ? null : contentRect(child);
            if (!own || own.painted) textOnly = false;
            var rect = own || q;
            l = Math.min(l, rect.left); t = Math.min(t, rect.top);
            r = Math.max(r, rect.right); b = Math.max(b, rect.bottom);
          }
          return isFinite(l) ? { l: l, t: t, w: r - l, h: b - t, textOnly: textOnly } : null;
        }
        // Text alone (a paragraph, rich text) is laid out at a reading width, not across the 1200 px stage: a line that
        // long is fitted to a card so small that it cannot be read.
        var READING_WIDTH = 640;
        var scheduled = false;
        var lastStatus = '';
        var lastBox = null;
        var captures = 0;
        var captureTimer = 0;
        var capturedBox = null;
        // CSS the stage can use: every rule whose selector matches something on the page, with the dynamic
        // pseudo-classes and pseudo-elements stripped before matching so :hover and ::before rules stay.
        var DYNAMIC = /::?(?:hover|focus-visible|focus-within|focus|active|visited|target|link|any-link|before|after|first-line|first-letter|placeholder|selection|marker|backdrop|file-selector-button|-[a-z-]+)(?:\\([^)]*\\))?/g;
        function selectorUsed(text) {
          var parts = text.split(',');
          for (var i = 0; i < parts.length; i++) {
            var q = parts[i].replace(DYNAMIC, '').trim();
            if (q === '' || /[>+~]$/.test(q)) q += '*';
            try {
              if (document.querySelector(q)) return true;
            } catch (e) {
              return true;
            }
          }
          return false;
        }
        function walkRules(rules, depth, budget, keyframes) {
          var out = '';
          for (var i = 0; i < rules.length && budget.left > 0; i++) {
            var r = rules[i];
            budget.left--;
            if (r.type === 1) {
              if (selectorUsed(r.selectorText)) out += r.cssText + '\\n';
            } else if (r.type === 7) {
              keyframes.push({ name: r.name, text: r.cssText });
            } else if (r.cssRules && depth < 8) {
              var inner = walkRules(r.cssRules, depth + 1, budget, keyframes);
              if (inner) out += r.cssText.slice(0, r.cssText.indexOf('{')) + '{' + inner + '}\\n';
            } else {
              out += r.cssText + '\\n';
            }
          }
          return out;
        }
        function usedCSS() {
          var css = '';
          var links = '';
          var keyframes = [];
          var budget = { left: 60000 };
          for (var i = 0; i < document.styleSheets.length; i++) {
            var sheet = document.styleSheets[i];
            var rules = null;
            try { rules = sheet.cssRules; } catch (e) { rules = null; }
            if (rules) css += walkRules(rules, 0, budget, keyframes);
            else if (sheet.href) links += '<link rel="stylesheet" href="' + sheet.href.replace(/"/g, '&quot;') + '">';
          }
          for (var k = 0; k < keyframes.length; k++) {
            if (css.indexOf(keyframes[k].name) >= 0) css += keyframes[k].text + '\\n';
          }
          return { css: css, links: links };
        }
        function attrText(el) {
          var text = '';
          for (var i = 0; i < el.attributes.length; i++) {
            var a = el.attributes[i];
            if (/^on/i.test(a.name)) continue;
            text += ' ' + a.name + '="' + a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"';
          }
          return text;
        }

        // The page the component lives on gives it more than its own styles: a layout's stylesheets, SVG definitions
        // (a clipPath or filter used by id) and the layout's own scripts (one that shapes every button). The canvas
        // carries them from the live page (docs/component-canvas-context.md); a card reads the same from the page that
        // uses the component (else the home page), injects them, waits for the scripts (bounded) and only then captures.
        var CONTEXT_MS_MAX = 4000;
        var DEFINITION_TAGS = ['filter', 'clippath', 'mask', 'lineargradient', 'radialgradient', 'pattern', 'marker', 'symbol'];
        var contextReady = false;
        function contextDone() {
          if (contextReady) return;
          contextReady = true;
          refit();
        }
        function cleanDefinition(node) {
          var all = [node].concat(Array.prototype.slice.call(node.querySelectorAll('*')));
          for (var i = 0; i < all.length && i < 2000; i++) {
            var el = all[i];
            if (/^(script|foreignobject|iframe|object|embed|style)$/i.test(el.localName)) { el.remove(); continue; }
            for (var n = el.attributes.length - 1; n >= 0; n--) {
              var a = el.attributes[n];
              var name = a.name.toLowerCase();
              var linked = (name === 'href' || name === 'xlink:href') && !(a.value.charAt(0) === '#' || a.value.indexOf('data:image/') === 0);
              if (name.indexOf('on') === 0 || linked) el.removeAttribute(a.name);
            }
          }
          return node;
        }
        function injectContext(html) {
          var page = new DOMParser().parseFromString(html, 'text/html');
          var head = document.head;
          var anchor = head.querySelector('style, link[rel~="stylesheet"]');
          var styles = page.querySelectorAll('style, link[rel~="stylesheet"][href]');
          for (var i = 0; i < styles.length && i < 512; i++) {
            var source = styles[i];
            if (/^(avb-|stacki-)/.test(source.id || '')) continue;
            var copy;
            if (source.localName === 'style') {
              copy = document.createElement('style');
              copy.textContent = source.textContent;
            } else {
              copy = document.createElement('link');
              copy.rel = 'stylesheet';
              copy.href = new URL(source.getAttribute('href'), location.href).href;
            }
            copy.setAttribute('data-avb-context', '');
            // Before the route's own styles: the page's come first on the page too, and the component's own win ties.
            head.insertBefore(copy, anchor);
          }
          var holder = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          holder.setAttribute('id', 'avb-defs');
          holder.setAttribute('aria-hidden', 'true');
          holder.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
          var definitions = page.querySelectorAll('svg [id]');
          for (var d = 0; d < definitions.length && d < 512; d++) {
            var definition = definitions[d];
            if (DEFINITION_TAGS.indexOf(definition.localName.toLowerCase()) < 0) continue;
            if (document.getElementById(definition.id)) continue;
            holder.appendChild(cleanDefinition(document.importNode(definition, true)));
          }
          if (holder.childNodes.length > 0) document.body.insertBefore(holder, document.body.firstChild);
          var classes = [[page.documentElement, document.documentElement], [page.body, document.body]];
          for (var c = 0; c < classes.length; c++) {
            if (classes[c][0]) {
              for (var t = 0; t < classes[c][0].classList.length && t < 64; t++) classes[c][1].classList.add(classes[c][0].classList[t]);
            }
          }
          // The project's own module scripts only (a layout's bundled <script>, served from /src/): inline and
          // third-party scripts are where analytics and tag managers live, as on the canvas.
          var present = {};
          var own = document.querySelectorAll('script[src]');
          for (var o = 0; o < own.length; o++) present[own[o].getAttribute('src')] = true;
          var scripts = page.querySelectorAll('script[type="module"][src]');
          var waiting = 0;
          for (var s = 0; s < scripts.length && s < 64; s++) {
            var address = scripts[s].getAttribute('src') || '';
            if (!/^\\/src\\//.test(address) || /type=style|\\.(css|scss|sass|less|styl|pcss)(\\?|$)/.test(address) || present[address]) continue;
            present[address] = true;
            var script = document.createElement('script');
            script.type = 'module';
            script.src = address;
            script.setAttribute('data-avb-context', '');
            waiting++;
            script.onload = script.onerror = function () {
              waiting--;
              // A script's work after it loads (a frame, a timer) gets a moment before the capture.
              if (waiting === 0) setTimeout(contextDone, 150);
            };
            document.body.appendChild(script);
          }
          if (waiting === 0) contextDone();
        }
        function loadContext() {
          var meta = document.querySelector('meta[name="avb-context"]');
          var route = meta ? meta.getAttribute('content') : '';
          if (!route || route.charAt(0) !== '/' || route.charAt(1) === '/') { contextDone(); return; }
          setTimeout(contextDone, CONTEXT_MS_MAX);
          // A site that ends every address with a slash answers the bare one with an error: then the slashed one. An
          // error page is still the site's layout (a component used only on the 404 page), so it is kept if nothing
          // better answers.
          var read = function (address) {
            return fetch(address, { credentials: 'same-origin' }).then(function (response) {
              return response.text().then(function (html) { return { ok: response.ok, html: html }; });
            });
          };
          read(route)
            .then(function (first) {
              if (first.ok || route.charAt(route.length - 1) === '/') return first.html;
              return read(route + '/').then(function (second) { return second.ok ? second.html : first.html; });
            })
            .then(function (html) { if (html && !contextReady) injectContext(html); else contextDone(); })
            .catch(contextDone);
        }
        // Pictures load eagerly and are decoded before a capture (bounded): a lazy image below the frame's fold, or one
        // still decoding, would be captured as nothing.
        var IMAGES_MS_MAX = 3000;
        function whenImagesReady(done) {
          var images = stage.querySelectorAll('img');
          var pending = [];
          for (var i = 0; i < images.length && i < 512; i++) {
            if (images[i].getAttribute('loading') === 'lazy') images[i].setAttribute('loading', 'eager');
            if (!images[i].complete) pending.push(images[i]);
          }
          if (pending.length === 0) { done(); return; }
          var finished = false;
          function finish() { if (!finished) { finished = true; done(); } }
          setTimeout(finish, IMAGES_MS_MAX);
          Promise.all(pending.map(function (image) {
            return new Promise(function (resolve) {
              image.addEventListener('load', resolve, { once: true });
              image.addEventListener('error', resolve, { once: true });
            });
          })).then(finish);
        }
        // A picture is shown inside the editor, whose policy refuses a <base>: every address in it is made absolute.
        function absoluteURL(value) {
          try { return new URL(value, location.href).href; } catch (e) { return value; }
        }
        function absoluteSrcset(value) {
          return value.split(',').map(function (candidate) {
            var parts = candidate.trim().split(/\\s+/);
            if (parts[0]) parts[0] = absoluteURL(parts[0]);
            return parts.join(' ');
          }).join(', ');
        }
        function absoluteCSS(text) {
          return text.replace(/url\\(\\s*(['"]?)([^'")]+)\\1\\s*\\)/g, function (whole, quote, address) {
            if (/^(data:|#)/i.test(address)) return whole;
            var absolute = absoluteURL(address);
            // The browser writes a reference into this page (url(#wave), a clipPath or filter by id) as this page's
            // address and the id; in the picture it is the id alone, so it finds the definition the picture carries.
            var hash = absolute.indexOf('#');
            if (hash > 0 && absolute.slice(0, hash) === location.href.split('#')[0]) return 'url("' + absolute.slice(hash) + '")';
            return 'url("' + absolute + '")';
          });
        }
        function absoluteAddresses(root) {
          var all = root.querySelectorAll('[src], [srcset], [poster], [style], image[href], use[href]');
          for (var i = 0; i < all.length && i < 20000; i++) {
            var el = all[i];
            if (el.hasAttribute('src')) el.setAttribute('src', absoluteURL(el.getAttribute('src')));
            if (el.hasAttribute('srcset')) el.setAttribute('srcset', absoluteSrcset(el.getAttribute('srcset')));
            if (el.hasAttribute('poster')) el.setAttribute('poster', absoluteURL(el.getAttribute('poster')));
            if (el.hasAttribute('style')) el.setAttribute('style', absoluteCSS(el.getAttribute('style')));
            var href = el.getAttribute('href');
            if ((el.localName === 'image' || el.localName === 'use') && href && href.charAt(0) !== '#') el.setAttribute('href', absoluteURL(href));
          }
        }

        // A picture is shown by the editor, another origin than the dev server, and Astro's dev server refuses a
        // subresource asked for by another origin (its Sec-Fetch check answers 403): every image, font and background a
        // tile named by address came out broken. So the capture carries them as data, read here where the dev server
        // is this page's own origin. Bounded: an image is drawn at most IMAGE_SIDE_MAX pixels on its long side, a file
        // past INLINE_ITEM_CHARS_MAX keeps its address, and all of it together stops at INLINE_CHARS_MAX.
        var IMAGE_SIDE_MAX = 1200;
        var INLINE_CHARS_MAX = 1500000;
        var INLINE_ITEM_CHARS_MAX = 600000;
        var INLINE_MS_MAX = 3000;
        function sameOrigin(address) {
          try { return new URL(address, location.href).origin === location.origin; } catch (e) { return false; }
        }
        function imageData(image) {
          try {
            var width = image.naturalWidth;
            var height = image.naturalHeight;
            if (!width || !height) return '';
            // Twice the size it is drawn at is sharp in any tile; never past its own pixels or the bound.
            var drawn = Math.max(image.clientWidth, image.clientHeight) * 2;
            var side = Math.min(IMAGE_SIDE_MAX, drawn > 0 ? drawn : IMAGE_SIDE_MAX);
            var scale = Math.min(1, side / Math.max(width, height));
            var canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
            // WebP keeps transparency and stays small.
            return canvas.toDataURL('image/webp', 0.85);
          } catch (e) {
            return '';
          }
        }
        function fileData(address) {
          if (!sameOrigin(address)) return Promise.resolve('');
          return fetch(address, { credentials: 'same-origin' })
            .then(function (response) { return response.ok ? response.blob() : null; })
            .then(function (blob) {
              if (!blob || blob.size * 1.4 > INLINE_ITEM_CHARS_MAX) return '';
              return new Promise(function (resolve) {
                var reader = new FileReader();
                reader.onload = function () { resolve(String(reader.result)); };
                reader.onerror = function () { resolve(''); };
                reader.readAsDataURL(blob);
              });
            })
            .catch(function () { return ''; });
        }
        // Each <img> of the copy becomes its live twin's pixels; every url() in the styles becomes its file's data.
        function inlineResources(clone, liveImages, cssText) {
          var budget = { left: INLINE_CHARS_MAX };
          var images = clone.querySelectorAll('img');
          for (var i = 0; i < images.length && i < liveImages.length && i < 512; i++) {
            var data = imageData(liveImages[i]);
            if (!data || data.length > budget.left) continue;
            budget.left -= data.length;
            images[i].setAttribute('src', data);
            images[i].removeAttribute('srcset');
            images[i].removeAttribute('sizes');
            var picture = images[i].parentElement;
            if (picture && picture.localName === 'picture') {
              var sources = picture.querySelectorAll('source');
              for (var k = 0; k < sources.length; k++) sources[k].remove();
            }
          }
          var styled = clone.querySelectorAll('[style]');
          var addresses = [];
          var found = function (text) {
            text.replace(/url\\("([^"]+)"\\)/g, function (whole, address) {
              // A reference by id (#wave) is a definition the picture carries, not a file.
              if (/^(#|data:)/.test(address)) return whole;
              if (addresses.indexOf(address) < 0 && sameOrigin(address) && addresses.length < 256) addresses.push(address);
              return whole;
            });
          };
          found(cssText);
          for (var j = 0; j < styled.length; j++) found(styled[j].getAttribute('style'));
          var replaced = {};
          var work = Promise.all(addresses.map(function (address) {
            return fileData(address).then(function (data) {
              if (data && data.length <= budget.left) {
                budget.left -= data.length;
                replaced[address] = data;
              }
            });
          }));
          var late = new Promise(function (resolve) { setTimeout(resolve, INLINE_MS_MAX); });
          return Promise.race([work, late]).then(function () {
            var swap = function (text) {
              return text.replace(/url\\("([^"]+)"\\)/g, function (whole, address) {
                return replaced[address] ? 'url("' + replaced[address] + '")' : whole;
              });
            };
            for (var m = 0; m < styled.length; m++) styled[m].setAttribute('style', swap(styled[m].getAttribute('style')));
            return swap(cssText);
          });
        }

        // How the card around the component is painted: the component's own background when its root has one (a
        // section's colour then fills the card, not a box on it), else the page's, else nothing; and the page's
        // color-scheme, which the card's frame must share or the browser paints the frame opaque.
        function opaque(color) {
          return color && color !== 'transparent' && !/^rgba\\([^)]*,\\s*0\\)$/.test(color);
        }
        function cardPaint() {
          var root = null;
          for (var i = 0; i < stage.children.length; i++) {
            var child = stage.children[i];
            if (child.id === 'avb-attempt' || child.id === 'avb-error' || child.hidden) continue;
            root = child;
            break;
          }
          // Only a root as wide as the page is a band whose colour the card extends: a button's own fill stays the
          // button's, and the page's colour is around it, as on the page.
          var band = root && root.getBoundingClientRect().width >= stage.getBoundingClientRect().width * 0.9 ? root : null;
          var candidates = [band, document.body, document.documentElement];
          var fill = 'transparent';
          for (var c = 0; c < candidates.length; c++) {
            if (!candidates[c]) continue;
            var color = getComputedStyle(candidates[c]).backgroundColor;
            if (opaque(color)) { fill = color; break; }
          }
          var scheme = getComputedStyle(document.documentElement).colorScheme || 'normal';
          return { fill: fill, scheme: scheme };
        }
        // The stage as a standalone document with no script: what the host shows in a tile without the dev
        // server. The origin is a token the host replaces, since the dev server's port changes between runs.
        function capture() {
          captureTimer = 0;
          whenImagesReady(captureNow);
        }
        function captureNow() {
          var box = lastBox;
          if (!box || captures >= 3 || inside) return;
          captures++;
          capturedBox = box;
          var clone = stage.cloneNode(true);
          var liveImages = stage.querySelectorAll('img');
          var drop = clone.querySelectorAll('script,noscript,iframe,link');
          for (var i = 0; i < drop.length; i++) drop[i].remove();
          var all = clone.querySelectorAll('*');
          for (var j = 0; j < all.length; j++) {
            var el = all[j];
            for (var n = el.attributes.length - 1; n >= 0; n--) {
              if (/^on/i.test(el.attributes[n].name)) el.removeAttribute(el.attributes[n].name);
            }
            if (el.hasAttribute('loading')) el.removeAttribute('loading');
          }
          absoluteAddresses(clone);
          var defs = document.getElementById('avb-defs');
          var defsMarkup = defs ? defs.outerHTML : '';
          var used = usedCSS();
          var keyMeta = document.querySelector('meta[name="avb-key"]');
          var marker = document.getElementById('avb-attempt');
          var origin = location.origin;
          var label = marker ? marker.getAttribute('data-label') : 'authored';
          var paint = cardPaint();
          inlineResources(clone, liveImages, absoluteCSS(used.css)).then(function (css) {
            var doc = '<!doctype html><html' + attrText(document.documentElement) + '><head><meta charset="utf-8"><base href="' + origin + '/">' + used.links +
              '<style>' + css.replace(/<\\/style/gi, '<\\\\/style') + '</style><style>html,body{margin:0!important;height:auto!important;overflow:hidden!important;background:transparent!important}</style></head><body' +
              attrText(document.body) + '>' + defsMarkup + '<div id="avb-stage" style="position:absolute;visibility:visible;width:' + (stage.style.width || '1200px') + ';left:0;top:0">' +
              clone.innerHTML + '</div></body></html>';
            doc = doc.split(origin).join('__AVB_ORIGIN__');
            window.parent.postMessage({
              type: 'avb:component-preview-snapshot',
              key: keyMeta ? keyMeta.getAttribute('content') : '',
              html: doc,
              box: { left: box.l, top: box.t, width: Math.ceil(box.w), height: Math.ceil(box.h) },
              attempt: label,
              paint: paint
            }, '*');
          });
        }
        // Wait for the page to settle (load, fonts, a steady box), then capture; again if it changes later, three times at most.
        function scheduleCapture() {
          if (captures >= 3) return;
          // A hover is not the component at rest: what the pointer changes (a hover script, a class) is never kept.
          if (inside) return;
          if (document.readyState !== 'complete') return;
          if (!contextReady) return;
          if (capturedBox && Math.abs(capturedBox.w - lastBox.w) < 2 && Math.abs(capturedBox.h - lastBox.h) < 2) return;
          if (captureTimer) clearTimeout(captureTimer);
          captureTimer = setTimeout(capture, 150);
        }
        function reportStatus(status, reason) {
          if (status === lastStatus) return;
          lastStatus = status;
          var message = { type: 'avb:component-preview', status: status };
          if (reason) message.reason = reason;
          window.parent.postMessage(message, '*');
        }
        // A preview shows what a component holds: a closed <dialog> or <details> would measure as
        // nothing, so the stage opens them (non-modally: the frame is a picture, not a page to trap).
        function reveal() {
          var closed = stage.querySelectorAll('dialog:not([open]), details:not([open])');
          for (var i = 0; i < closed.length && i < 256; i++) closed[i].setAttribute('open', '');
        }
        // Whether the stage holds elements, all of them of the kind that goes in <head>.
        var HEAD_TAGS = /^(meta|link|title|base|script|style|noscript|template)$/;
        function headOnly() {
          var all = stage.querySelectorAll('*');
          var found = 0;
          for (var i = 0; i < all.length; i++) {
            var el = all[i];
            if (el.id === 'avb-attempt' || el.id === 'avb-error' || el.id === 'avb-empty') continue;
            if (!HEAD_TAGS.test(el.localName)) return false;
            found++;
          }
          return found > 0;
        }
        function snapshotMode() {
          var layoutMeta = document.querySelector('meta[name="avb-layout"]');
          return layoutMeta ? layoutMeta.getAttribute('content') === 'snapshot' : false;
        }
        function fit() {
          scheduled = false;
          var layoutMeta = document.querySelector('meta[name="avb-layout"]');
          var mode = layoutMeta ? layoutMeta.getAttribute('content') : '';
          var page = mode === 'page';
          var snap = mode === 'snapshot';
          // Measure at the width it will be shown at: the frame's in the page layout, else the CSS 1200 px.
          stage.style.width = page ? window.innerWidth + 'px' : '';
          stage.style.transform = 'none';
          reveal();
          unfix();
          var box = bbox(stage);
          if (snapshotMode() && box && box.textOnly && box.w > READING_WIDTH) {
            stage.style.width = READING_WIDTH + 'px';
            box = bbox(stage);
          }
          if (!box || box.w < 1 || box.h < 1) {
            // Before the page has loaded its styles and pictures, an empty stage is not an answer yet: load fits again.
            if (document.readyState !== 'complete') return;
            document.body.classList.add('avb-is-empty');
            stage.style.visibility = 'hidden';
            var note = document.getElementById('avb-empty');
            var failure = document.getElementById('avb-error');
            // A throw says what threw; a component that renders only what belongs in <head> (meta, links, a title)
            // has nothing to draw and is not a failure; the rest say why nothing showed.
            reportStatus('empty', failure ? failure.getAttribute('data-message') : headOnly() ? 'Head only: the component adds to <head>.' : note && note.textContent ? note.textContent.trim() : 'The component rendered nothing.');
            return;
          }
          document.body.classList.remove('avb-is-empty');
          if (page) {
            // The page layout: top left, unscaled, cut off at the bottom.
            stage.style.visibility = 'visible';
            reportStatus('ready');
            return;
          }
          if (snap) {
            // Unscaled at the stage's own width: the host fits the snapshot to its tile.
            stage.style.visibility = 'visible';
            reportStatus('ready');
            lastBox = box;
            scheduleCapture();
            return;
          }
          var aw = window.innerWidth - PAD * 2;
          var ah = window.innerHeight - PAD * 2;
          var s = Math.min(1, aw / box.w, ah / box.h);
          var tx = PAD + (aw - box.w * s) / 2 - box.l * s;
          var ty = PAD + (ah - box.h * s) / 2 - box.t * s;
          stage.style.transform =
            'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')';
          stage.style.visibility = 'visible';
          reportStatus('ready');
        }
        // A frame the browser does not paint (off screen, or in a window behind others) gets no animation frames:
        // the timer fits it anyway, so a snapshot never waits on a paint that does not come.
        function refit() {
          if (scheduled) return;
          scheduled = true;
          requestAnimationFrame(function () { if (scheduled) fit(); });
          setTimeout(function () { if (scheduled) fit(); }, 100);
        }
        var unchangedMeta = document.querySelector('meta[name="avb-unchanged"]');
        if (unchangedMeta && unchangedMeta.getAttribute('content') === '1') {
          var heldKey = document.querySelector('meta[name="avb-key"]');
          window.parent.postMessage({ type: 'avb:component-preview-unchanged', key: heldKey ? heldKey.getAttribute('content') : '' }, '*');
          return;
        }
        fit();
        loadContext();
        // The page is a live picture: the pointer reaches it, so :hover, hover-driven scripts and
        // focus-visible styles answer as on the real page, but it never acts. Presses, clicks, drags,
        // context menus and submits stop here, before the component's own handlers, so a link or a
        // form cannot navigate and nothing inside takes focus. The host learns of the pointer coming
        // in and of a click, and treats them as its own (the insert palette's card highlights and inserts).
        function gesture(name) {
          window.parent.postMessage({ type: 'avb:component-preview-gesture', gesture: name }, '*');
        }
        var inside = false;
        function arrive() {
          if (inside) return;
          inside = true;
          if (captureTimer) clearTimeout(captureTimer);
          captureTimer = 0;
          gesture('pointer');
        }
        window.addEventListener('mouseover', arrive, true);
        window.addEventListener('mousemove', arrive, true);
        document.addEventListener('mouseout', function (event) {
          if (!event.relatedTarget) inside = false;
        }, true);
        function refuse(event) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        ['pointerdown', 'mousedown', 'mouseup', 'pointerup', 'auxclick', 'dblclick', 'contextmenu', 'dragstart', 'submit', 'touchstart'].forEach(function (name) {
          window.addEventListener(name, refuse, { capture: true, passive: false });
        });
        window.addEventListener('click', function (event) {
          refuse(event);
          if (event.button === 0) gesture('click');
        }, true);
        // In dev, Vite injects component CSS asynchronously and images decode
        // later — both change the layout after the first fit, which would
        // leave the stage unscaled and spilling past the card. Re-fit on any
        // size change, on late <style>/<link> injection, and on media load.
        window.addEventListener('load', refit);
        window.addEventListener('resize', refit);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
        if (window.ResizeObserver) {
          var ro = new ResizeObserver(refit);
          ro.observe(stage);
          for (var i = 0; i < stage.children.length; i++) ro.observe(stage.children[i]);
        }
        new MutationObserver(refit).observe(document.head, { childList: true, subtree: true });
        new MutationObserver(refit).observe(stage, { childList: true, subtree: true });
        document.addEventListener('load', refit, true); // images/iframes
        [60, 200, 600, 1200].forEach(function (ms) { setTimeout(refit, ms); });
      })();
    </script>
  </body>
</html>
`;

// One node of a component's insertion recipe, rendered as the insert would write it: a literal is
// text, an element is that tag, a component is the project's own (loaded by the page into
// `modules`). Nested nodes render through `Astro.self`; the recipe resolver bounds the depth, and
// a child of a component goes to the slot its `slot` prop names.
const PREVIEW_RECIPE_NODE = `---
// Generated by Stacki (dev preview only) — do not edit.
const { node, modules } = Astro.props;
const { slot: _slot, ...props } = node && node.props ? node.props : {};
const content = node && node.content ? node.content : { kind: 'empty' };
const groups = content.kind === 'children' ? content.children : [];
const children = groups;
// A component's children come grouped by slot; an unused position gets a name no component declares.
const slotName = (index) => (groups[index] ? groups[index].name : 'stacki-unused-' + index);
const slotNodes = (index) => (groups[index] ? groups[index].children : []);
const Component = node && typeof node.component === 'string' ? modules[node.component] : undefined;
const Tag = node && typeof node.element === 'string' ? node.element : undefined;
---
{node && typeof node.literal === 'string' ? node.literal
  : Component ? (content.kind === 'text' ? <Component {...props}>{content.text}</Component>
    : content.kind === 'children' ? <Component {...props}>
      __STACKI_SLOT_POSITIONS__
    </Component>
    : <Component {...props} />)
  : Tag ? (content.kind === 'text' ? <Tag {...props}>{content.text}</Tag>
    : content.kind === 'children' ? <Tag {...props}>{children.map((child) => <Astro.self node={child} modules={modules} />)}</Tag>
    : <Tag {...props} />)
  : null}
`;

// Renders its default slot inside a try, so a component that throws is a reason and not a blank page. When the
// attempt fails (it threw, or drew nothing but the component's own name) and a later attempt exists, that one
// is drawn instead (the `fallback` slot, rendered only here); the last attempt is kept whatever it drew.
const PREVIEW_GUARD = `---
// Generated by Stacki (dev preview only) — do not edit.
__STACKI_ONLY_NAME__
const { name, label, last } = Astro.props;
let html = '';
let failure = '';
try {
  html = await Astro.slots.render('default');
  if (!last && previewRendersOnlyName(html, name)) failure = 'It drew only its own name.';
  else if (!last && previewRendersNoContent(html)) failure = 'It drew nothing.';
} catch (error) {
  failure = 'Threw: ' + String(error && error.message ? error.message : error).slice(0, 300);
}
const useFallback = failure !== '' && !last;
const fallbackHtml = useFallback ? await Astro.slots.render('fallback') : '';
---
{useFallback ? <Fragment set:html={fallbackHtml} /> : <Fragment set:html={html} />}
{failure !== '' && last ? <div id="avb-error" hidden data-message={failure}></div> : null}
{failure === '' ? <div id="avb-attempt" hidden data-label={label}></div> : null}
`;

// One attempt: the component with one set of props and slot content, inside a guard whose fallback is the next attempt.
const PREVIEW_ATTEMPT = `---
// Generated by Stacki (dev preview only) — do not edit.
import Guard from './__STACKI_PREVIEW_GUARD__';
import RecipeNode from './__STACKI_PREVIEW_RECIPE__';
const { component: C, attempts, index, name, modules } = Astro.props;
const attempt = attempts[index];
const next = index + 1 < attempts.length;
const slot = attempt.slot;
// Samples JSON cannot carry arrive tagged and become real values here: a date becomes a Date, and an entry of a
// content collection becomes the project's own entry at that index (the entries the prop's "Choose a…" dropdown lists),
// or the sample stand-in when the collection has none. The depth is the sample's own bound.
const collections = new Map();
const entriesOf = async (collection) => {
  if (!collections.has(collection)) {
    let entries = [];
    try {
      const content = await import('astro:content');
      entries = (await content.getCollection(collection)) ?? [];
    } catch {
      entries = [];
    }
    collections.set(collection, Array.isArray(entries) ? entries : []);
  }
  return collections.get(collection);
};
// A list of entries holds each of the collection's entries once: a collection of two gives a list of two, not of three
// that repeats the first. A single entry past the end wraps instead.
const PAST_END = Symbol('past the end');
// A picture of the project's own for a prop that wants an imported image: the first raster file under src/, sorted, so
// every card picks the same one. Only that one file is loaded.
const pictures = import.meta.glob('/src/**/*.{jpg,jpeg,png,webp,avif}', { import: 'default' });
let picture;
const projectPicture = async () => {
  if (picture === undefined) {
    const first = Object.keys(pictures).sort()[0];
    try {
      picture = first ? await pictures[first]() : null;
    } catch {
      picture = null;
    }
  }
  return picture ?? undefined;
};
const revive = async (value, depth, inList = false) => {
  if (depth > 8 || typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    const items = await Promise.all(value.map((item) => revive(item, depth + 1, true)));
    return items.filter((item) => item !== PAST_END);
  }
  const only = Object.keys(value).length === 1;
  const date = value['__STACKI_DATE_TAG__'];
  if (only && typeof date === 'string') return new Date(date);
  const image = value['__STACKI_IMAGE_TAG__'];
  if (only && typeof image === 'object' && image !== null) {
    const picture = await projectPicture();
    return picture ?? revive(image.fallback, depth + 1);
  }
  const entry = value['__STACKI_ENTRY_TAG__'];
  if (only && typeof entry === 'object' && entry !== null && typeof entry.collection === 'string') {
    const entries = await entriesOf(entry.collection);
    const at = Number.isSafeInteger(entry.index) && entry.index >= 0 ? entry.index : 0;
    if (entries.length === 0) return revive(entry.fallback, depth + 1);
    if (inList && at >= entries.length) return PAST_END;
    return entries[at % entries.length];
  }
  const pairs = await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await revive(item, depth + 1)]));
  return Object.fromEntries(pairs);
};
const props = await revive(attempt.props, 0);
const named = slot.kind === 'sample' ? slot.named : [];
const namedName = (position) => (named[position] ? named[position].name : 'stacki-unused-' + position);
const namedHtml = (position) => (named[position] ? named[position].html : '');
---
<Guard name={name} label={attempt.label} last={!next}>
  {slot.kind === 'recipe' ? <RecipeNode node={{ ...slot.node, props }} modules={modules} />
    : slot.kind === 'html' ? <C {...props}><Fragment set:html={slot.html} /></C>
    : slot.kind === 'sample' ? <C {...props}><Fragment set:html={slot.html} />
      __STACKI_NAMED_POSITIONS__
    </C>
    : slot.kind === 'none' ? <C {...props} />
    : <C {...props}>{name}</C>}
  <Fragment slot="fallback">{next ? <Astro.self component={C} attempts={attempts} index={index + 1} name={name} modules={modules} /> : null}</Fragment>
</Guard>
`;
