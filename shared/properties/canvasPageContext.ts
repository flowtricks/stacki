// What the page a component canvas was opened from gives every component on it, which the canvas page cannot read
// from source: the <html> and <body> attributes the layout computed (a theme class from a layout prop,
// `class:list={[`theme-${theme}`]}`), and the inline styles the layout's <head> rendered (a cascade layer order
// statement, the @font-face rules of Astro's <Font>). Without them a component on the canvas is drawn in another
// theme, another font and another cascade than on its page (docs/component-canvas-context.md).
//
// The preview frame's preload reads them from the live page (electron/preload/frameCanvasContext.ts) and answers the
// editor's question; the editor writes them into the canvas page (canvasPage.ts). The answer crosses a window
// boundary, so it is parsed here, bounded, before anything trusts it.
import { assert } from '../core/assert';

export const CANVAS_CONTEXT_MESSAGE = {
  /** The editor asks the preview frame for its page's context: `{ type, id }`. */
  ask: 'avb:canvas-context',
  /** The frame answers: `{ type, id, context }`. */
  reply: 'avb:canvas-context-reply',
} as const;

export const CANVAS_CONTEXT_LIMITS = {
  /** Attributes kept per element: a layout sets a handful. */
  attributesMax: 32,
  attributeNameCharsMax: 64,
  attributeValueCharsMax: 2048,
  /** Inline <style> blocks kept from the page's <head>. */
  stylesMax: 32,
  /** Their CSS together: the canvas page holds it as text and is itself bounded (DEFAULT_LIMITS.sourceCharsMax). */
  styleCharsMax: 96 * 1024,
  /** How long the editor waits for the frame's answer before opening the canvas without it. */
  answerMsMax: 400,
} as const satisfies Record<string, number>;

export interface CanvasPageContext {
  /** The page's <html> attributes, Stacki's own left out. */
  readonly html: Readonly<Record<string, string>>;
  readonly body: Readonly<Record<string, string>>;
  /** The CSS of the page's inline <head> styles, in document order; the dev server's own stylesheets left out. */
  readonly headStyles: readonly string[];
}

export const EMPTY_CANVAS_CONTEXT: CanvasPageContext = { html: {}, body: {}, headStyles: [] };

/** Attribute names the canvas may carry over: plain ones, never an event handler and never Stacki's own markers. */
export function canvasContextAttribute(name: string): boolean {
  if (name.length === 0 || name.length > CANVAS_CONTEXT_LIMITS.attributeNameCharsMax) {
    return false;
  }
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    return false;
  }
  if (name.startsWith('on')) {
    return false;
  }
  if (name.startsWith('data-avb') || name.startsWith('data-stacki') || name.startsWith('data-astro')) {
    return false;
  }
  return name === 'class' || name === 'style' || name === 'lang' || name === 'dir' || name.startsWith('data-');
}

/** A class list without the classes Stacki puts on the page's root itself. */
export function canvasContextClasses(value: string): string {
  return value
    .split(/\s+/)
    .filter((name) => name.length > 0 && name !== 'stacki-designer')
    .join(' ');
}

/** The frame's answer, or undefined when it is not one: a page's context is a nicety, never a reason to fail. */
export function parseCanvasPageContext(input: unknown): CanvasPageContext | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const html = 'html' in input ? attributesOf(input.html) : undefined;
  const body = 'body' in input ? attributesOf(input.body) : undefined;
  const headStyles = 'headStyles' in input ? stylesOf(input.headStyles) : undefined;
  if (html === undefined || body === undefined || headStyles === undefined) {
    return undefined;
  }
  return { html, body, headStyles };
}

/** The reply to question `id`, parsed; undefined for any other message. */
export function parseCanvasContextReply(input: unknown, id: number): CanvasPageContext | undefined {
  assert(Number.isSafeInteger(id), 'A context question has a whole-number id');
  if (typeof input !== 'object' || input === null || !('type' in input) || input.type !== CANVAS_CONTEXT_MESSAGE.reply) {
    return undefined;
  }
  if (!('id' in input) || input.id !== id || !('context' in input)) {
    return undefined;
  }
  return parseCanvasPageContext(input.context);
}

function attributesOf(input: unknown): Readonly<Record<string, string>> | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  const entries = Object.entries(input);
  if (entries.length > CANVAS_CONTEXT_LIMITS.attributesMax) {
    return undefined;
  }
  const attributes: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (typeof value !== 'string' || value.length > CANVAS_CONTEXT_LIMITS.attributeValueCharsMax) {
      return undefined;
    }
    if (canvasContextAttribute(name)) {
      attributes[name] = name === 'class' ? canvasContextClasses(value) : value;
    }
  }
  return attributes;
}

function stylesOf(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input) || input.length > CANVAS_CONTEXT_LIMITS.stylesMax) {
    return undefined;
  }
  const styles: string[] = [];
  let chars = 0;
  for (const item of input) {
    if (typeof item !== 'string') {
      return undefined;
    }
    chars += item.length;
    if (chars > CANVAS_CONTEXT_LIMITS.styleCharsMax) {
      return undefined;
    }
    if (item.trim().length > 0) {
      styles.push(item);
    }
  }
  return styles;
}
