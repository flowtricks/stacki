// What else a page gives the components on it, beyond its <html>/<body> attributes and inline styles
// (canvasPageContext.ts), which the component canvas must carry for a component to look and behave as on its page:
//
// - sheets: every stylesheet the page loads, in page order. A dev server serves a stylesheet the layout or the page
//   imports (`import "./shapes.css"`, a layout's `<style>` with `:global(.button)`, a page's `<style is:global>`) and a
//   `<link rel="stylesheet">` in the layout's head; the canvas page reaches none of them from source.
// - definitions: SVG resources the page's markup defines by id (a `<filter>`, `<clipPath>`, `<mask>`, gradient,
//   pattern, marker or sprite `<symbol>`) that a component's CSS or markup references (`filter: url(#wobble)`); on a
//   page without them the reference resolves to nothing and the shape is lost.
// - scripts: the project's own module scripts the page runs (a layout's `<script>` that animates its buttons).
// - variables: what the elements around the component's first instance give it by inheritance, custom properties a
//   wrapper sets (`--button-background`) and inherited text properties.
//
// Each crosses a window boundary from the preview frame (electron/preload/frameCanvasPage.ts), so its shape and safety
// are checked here before the editor writes it into the canvas page (componentCanvas/canvasContextMarkup.ts). Nothing is
// cut by count or length: a page loads as many stylesheets, and defines as many shapes, as it does.

/** A stylesheet the page loads: where to load it from, and the dev server's module id when it is a module of its. */
export interface CanvasSheet {
  readonly href: string;
  readonly source?: string;
}

/**
 * The inherited text properties the canvas carries from around the first instance, beside every custom property: the
 * ones a wrapper commonly sets and a component sized in `em` or colored with `currentColor` reads.
 */
export const CANVAS_INHERITED_PROPERTIES = [
  'color',
  'font-family',
  'font-feature-settings',
  'font-size',
  'font-style',
  'font-variation-settings',
  'font-weight',
  'letter-spacing',
  'line-height',
  'text-transform',
  'word-spacing',
] as const;

/** The SVG elements a page defines by id for others to reference. */
export const CANVAS_DEFINITION_TAGS = ['clippath', 'filter', 'lineargradient', 'marker', 'mask', 'pattern', 'radialgradient', 'symbol'] as const;

/** An address the canvas page may load: a path on its own dev server, or an http(s) URL. Never `//host`, never script. */
export function canvasAddress(value: string): boolean {
  if (value.length === 0) {
    return false;
  }
  if (/[\s"'<>\\`{}]/.test(value)) {
    return false;
  }
  if (value.startsWith('/')) {
    return !value.startsWith('//');
  }
  return /^https?:\/\/[^/]/.test(value);
}

/** A dev server module id: an absolute path (POSIX, or a Windows drive) with an optional plain query. */
export function canvasModuleId(value: string): boolean {
  if (value.length === 0) {
    return false;
  }
  // Paths hold spaces, brackets (`[slug].astro`) and parentheses; never a quote, an angle bracket or a line break.
  if (!/^(\/|[A-Za-z]:\/)[^\t\n\r"'<>\\`{}]*$/.test(value)) {
    return false;
  }
  const path = value.split('?', 1)[0] ?? '';
  return !path.split('/').includes('..');
}

/** A project module script's address: a path on the dev server, under the project's sources, never Vite's own. */
export function canvasScriptAddress(value: string): boolean {
  if (!canvasAddress(value) || !value.startsWith('/')) {
    return false;
  }
  if (value.startsWith('/@vite/') || value.startsWith('/@id/') || value.startsWith('/__avb') || value.includes('/node_modules/')) {
    return false;
  }
  const path = value.split('?', 1)[0] ?? '';
  if (path.split('/').includes('..')) {
    return false;
  }
  return value.startsWith('/src/') || value.startsWith('/@fs/');
}

/** Markup that may hold SVG definitions: no element that runs or embeds, no handler, no script address. */
export function canvasDefinitionSafe(markup: string): boolean {
  if (/<\s*\/?\s*(script|foreignobject|iframe|object|embed|style)\b/i.test(markup)) {
    return false;
  }
  if (/\son[a-z]+\s*=/i.test(markup)) {
    return false;
  }
  return !/javascript:|<!\[CDATA\[|<\/svg/i.test(markup);
}

/** A property the canvas may set on its frames: a custom property, or one of the inherited text properties. */
export function canvasVariableName(name: string): boolean {
  if (/^--[A-Za-z0-9_-]+$/.test(name)) {
    return true;
  }
  return CANVAS_INHERITED_PROPERTIES.some((property) => property === name);
}

/** A value that stays one declaration: it cannot end the rule, the declaration or the style element. */
export function canvasVariableValue(value: string): boolean {
  if (value.length === 0) {
    return false;
  }
  return !/[;{}<>\\]|!important/i.test(value);
}

export function parseCanvasSheets(input: unknown): readonly CanvasSheet[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  const items: readonly unknown[] = input;
  const sheets: CanvasSheet[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null || !('href' in item)) {
      return undefined;
    }
    const href: unknown = item.href;
    if (typeof href !== 'string' || !canvasAddress(href)) {
      return undefined;
    }
    const source: unknown = 'source' in item ? item.source : undefined;
    if (source === undefined) {
      sheets.push({ href });
    } else if (typeof source === 'string' && canvasModuleId(source)) {
      sheets.push({ href, source });
    } else {
      return undefined;
    }
  }
  return sheets;
}

export function parseCanvasDefinitions(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  const definitions: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string' || !canvasDefinitionSafe(item)) {
      return undefined;
    }
    definitions.push(item);
  }
  return definitions;
}

export function parseCanvasScripts(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  const scripts: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string' || !canvasScriptAddress(item)) {
      return undefined;
    }
    scripts.push(item);
  }
  return scripts;
}

export function parseCanvasVariables(input: unknown): Readonly<Record<string, string>> | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  const entries = Object.entries(input);
  const variables: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (typeof value !== 'string' || !canvasVariableName(name) || !canvasVariableValue(value)) {
      return undefined;
    }
    variables[name] = value;
  }
  return variables;
}
