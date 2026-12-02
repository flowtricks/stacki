// What a page gives a component beyond its <html>/<body> attributes and inline styles, read from the live page for the
// component canvas (shared/properties/canvasPageAssets.ts says why each one matters): its stylesheets in order, its SVG
// definitions, its own module scripts, and what the elements around the component's first instance give it by
// inheritance. Each is bounded here as the editor's parser bounds it, so an answer the parser would refuse is never sent.
import {
  CANVAS_ASSET_LIMITS,
  CANVAS_DEFINITION_TAGS,
  CANVAS_INHERITED_PROPERTIES,
  canvasAddress,
  canvasDefinitionSafe,
  canvasModuleId,
  canvasScriptAddress,
  canvasVariableName,
  canvasVariableValue,
  type CanvasSheet,
} from '../../shared/properties/canvasPageAssets';

const FRAME_PAGE_LIMITS = {
  /** Elements a definition's copy walks to clean it; a filter or a clipPath holds a handful. */
  definitionNodesMax: 2_000,
  /** Elements read to find the component's first instance. */
  instanceCandidatesMax: 20_000,
} as const satisfies Record<string, number>;

/** An element Stacki put on the page (its chrome, its context copies), never the page's own. */
export function stackiOwned(element: Element): boolean {
  if (element.id.startsWith('avb-') || element.id.startsWith('stacki-')) {
    return true;
  }
  return Array.from(element.attributes).some((attribute) => attribute.name.startsWith('data-stacki'));
}

/**
 * The page's stylesheets in document order: each dev server style module (a `<style data-vite-dev-id>`), loaded on the
 * canvas from the address the page's own module script names for it, and each `<link rel="stylesheet">`.
 */
export function pageSheets(document: Document): readonly CanvasSheet[] {
  const moduleAddresses = Array.from(document.querySelectorAll('script[type="module"][src]'))
    .map((script) => script.getAttribute('src') ?? '')
    .filter((address) => address.startsWith('/') && !address.startsWith('//'));
  const sheets: CanvasSheet[] = [];
  for (const element of Array.from(document.querySelectorAll('style[data-vite-dev-id], link[rel~="stylesheet"][href]'))) {
    if (sheets.length >= CANVAS_ASSET_LIMITS.sheetsMax) {
      break;
    }
    if (stackiOwned(element)) {
      continue;
    }
    const sheet = element.localName === 'style' ? moduleSheet(element, moduleAddresses) : linkSheet(element, document);
    if (sheet !== undefined) {
      sheets.push(sheet);
    }
  }
  return sheets;
}

function moduleSheet(style: Element, moduleAddresses: readonly string[]): CanvasSheet | undefined {
  const source = style.getAttribute('data-vite-dev-id') ?? '';
  if (!canvasModuleId(source)) {
    return undefined;
  }
  // The page's module script for the same module names it as the dev server serves it (`/src/layouts/shapes.css`);
  // without one, the dev server's address for any file it may serve.
  const named = moduleAddresses.find((address) => source.endsWith(address));
  const href = named ?? `/@fs${source.startsWith('/') ? '' : '/'}${encodeURI(source)}`;
  return canvasAddress(href) ? { href, source } : undefined;
}

function linkSheet(link: Element, document: Document): CanvasSheet | undefined {
  let url: URL;
  try {
    url = new URL(link.getAttribute('href') ?? '', document.baseURI);
  } catch {
    return undefined;
  }
  // The canvas page is served by the same dev server, so the page's own files are named by their path.
  const href = url.origin === location.origin ? url.pathname + url.search : url.href;
  return canvasAddress(href) ? { href } : undefined;
}

/** The page's SVG definitions by id, each copied with everything that could run or load a page left out. */
export function pageDefinitions(document: Document): readonly string[] {
  const definitions: string[] = [];
  let chars = 0;
  for (const element of Array.from(document.querySelectorAll('svg [id]'))) {
    if (definitions.length >= CANVAS_ASSET_LIMITS.definitionsMax) {
      break;
    }
    if (!definitionTag(element) || insideDefinition(element)) {
      continue;
    }
    const markup = cleanDefinition(element);
    if (markup === undefined || chars + markup.length > CANVAS_ASSET_LIMITS.definitionCharsMax) {
      continue;
    }
    chars += markup.length;
    definitions.push(markup);
  }
  return definitions;
}

function definitionTag(element: Element): boolean {
  const name = element.localName.toLowerCase();
  return CANVAS_DEFINITION_TAGS.some((tag) => tag === name);
}

// One definition inside another (a gradient in a pattern) comes with its container. By tag name, not a selector: in an
// HTML document a selector does not match an SVG element's camel-cased name (`clipPath`) reliably.
function insideDefinition(element: Element): boolean {
  let up = element.parentElement;
  for (let depth = 0; up !== null && depth < FRAME_PAGE_LIMITS.definitionNodesMax; depth++) {
    if (definitionTag(up)) {
      return true;
    }
    if (up.localName === 'svg') {
      return false;
    }
    up = up.parentElement;
  }
  return false;
}

function cleanDefinition(element: Element): string | undefined {
  const copy = element.cloneNode(true);
  if (!(copy instanceof Element)) {
    return undefined;
  }
  const nodes = [copy, ...Array.from(copy.querySelectorAll('*'))];
  if (nodes.length > FRAME_PAGE_LIMITS.definitionNodesMax) {
    return undefined;
  }
  for (const node of nodes) {
    if (/^(script|foreignobject|iframe|object|embed|style)$/i.test(node.localName)) {
      node.remove();
      continue;
    }
    for (const attribute of Array.from(node.attributes)) {
      if (definitionAttributeKept(attribute)) {
        continue;
      }
      node.removeAttribute(attribute.name);
    }
  }
  const markup = copy.outerHTML;
  return canvasDefinitionSafe(markup) ? markup : undefined;
}

// Stacki's markers and Astro's scope ids are the page's bookkeeping; a handler or a link out is not a shape.
function definitionAttributeKept(attribute: Attr): boolean {
  const name = attribute.name.toLowerCase();
  if (name.startsWith('on') || name.startsWith('data-avb') || name.startsWith('data-stacki') || name.startsWith('data-astro')) {
    return false;
  }
  if (name === 'href' || name === 'xlink:href') {
    return attribute.value.startsWith('#') || attribute.value.startsWith('data:image/');
  }
  return true;
}

/** The addresses of the project's own module scripts on the page, in document order. */
export function pageScripts(document: Document): readonly string[] {
  const scripts: string[] = [];
  for (const script of Array.from(document.querySelectorAll('script[type="module"][src]'))) {
    if (scripts.length >= CANVAS_ASSET_LIMITS.scriptsMax) {
      break;
    }
    const address = script.getAttribute('src') ?? '';
    // A style module's script only keeps its stylesheet current; the canvas loads the stylesheet itself (pageSheets).
    if (stackiOwned(script) || /\btype=style\b|\.(css|scss|sass|less|styl|pcss)(\?|$)/.test(address)) {
      continue;
    }
    if (canvasScriptAddress(address) && !scripts.includes(address)) {
      scripts.push(address);
    }
  }
  return scripts;
}

/** The component a canvas shows, and the node selected as it opens, when the editor named them. */
export interface CanvasInstanceQuery {
  readonly component: string | undefined;
  readonly selection: string | undefined;
}

/**
 * What the elements around an instance of the component give it by inheritance that the page's <body> does not: custom
 * properties a wrapper sets, and inherited text properties. The instance is the selected node when it is one of the
 * component's (the canvas is usually opened from it), else its first on the page; none when the page has none.
 */
export function instanceVariables(document: Document, query: CanvasInstanceQuery): Readonly<Record<string, string>> {
  const component = query.component;
  const root = component === undefined ? undefined : (selectedInstance(document, component, query.selection) ?? firstInstance(document, component));
  const around = root?.parentElement;
  const body = document.body;
  if (around === null || around === undefined || body === null || around === body || around === document.documentElement) {
    return {};
  }
  const inner = getComputedStyle(around);
  const outer = getComputedStyle(body);
  const names = [...Array.from(inner).filter((name) => name.startsWith('--')), ...CANVAS_INHERITED_PROPERTIES];
  const variables: Record<string, string> = {};
  let kept = 0;
  for (const name of names) {
    if (kept >= CANVAS_ASSET_LIMITS.variablesMax) {
      break;
    }
    const value = inner.getPropertyValue(name).trim();
    if (value === outer.getPropertyValue(name).trim() || !canvasVariableName(name) || !canvasVariableValue(value)) {
      continue;
    }
    variables[name] = value;
    kept += 1;
  }
  return variables;
}

// The selected node's element, when it renders the component: it carries a path in the component's file.
function selectedInstance(document: Document, component: string, selection: string | undefined): Element | undefined {
  if (selection === undefined) {
    return undefined;
  }
  const element = document.querySelector(`[data-avb-p~=${JSON.stringify(selection)}]`);
  if (element === null) {
    return undefined;
  }
  const prefix = `${component}|`;
  return (element.getAttribute('data-avb-p') ?? '').split(' ').some((path) => path.startsWith(prefix)) ? element : undefined;
}

// The first element in document order that carries a path in the component's file (frameRegions.ts PATH_ATTR): an
// ancestor of the same file would come before it, so it is where one of its instances begins.
function firstInstance(document: Document, component: string): Element | undefined {
  const prefix = `${component}|`;
  const candidates = document.querySelectorAll(`[data-avb-p*=${JSON.stringify(prefix)}]`);
  const count = Math.min(candidates.length, FRAME_PAGE_LIMITS.instanceCandidatesMax);
  for (let index = 0; index < count; index++) {
    const element = candidates.item(index);
    const paths = (element.getAttribute('data-avb-p') ?? '').split(' ');
    if (paths.some((path) => path.startsWith(prefix))) {
      return element;
    }
  }
  return undefined;
}
