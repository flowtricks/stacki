// A preview frame answers the component canvas (shared/properties/canvasPageContext.ts) with what its page gives the
// components on it: <html> and <body> attributes, inline styles, and (frameCanvasPage.ts) its stylesheets, SVG
// definitions, module scripts and wrapper properties. The editor writes it into the canvas page, so a component there
// is drawn in its page's theme, fonts, cascade and shape. Asked by the app's window only (`event.source === window.parent`), and answered only
// on a page served over http.
import {
  CANVAS_CONTEXT_LIMITS,
  CANVAS_CONTEXT_MESSAGE,
  canvasContextAttribute,
  canvasContextClasses,
  canvasContextComponent,
  canvasContextSelection,
  type CanvasPageContext,
} from '../../shared/properties/canvasPageContext';
import { instanceVariables, pageDefinitions, pageScripts, pageSheets, stackiOwned, type CanvasInstanceQuery } from './frameCanvasPage';

export function answerCanvasContext(): void {
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent) {
      return;
    }
    if (location.protocol !== 'http:' && location.protocol !== 'https:') {
      return;
    }
    const data = event.data;
    if (typeof data !== 'object' || data === null || !('type' in data) || data.type !== CANVAS_CONTEXT_MESSAGE.ask) {
      return;
    }
    if (!('id' in data) || typeof data.id !== 'number' || !Number.isSafeInteger(data.id)) {
      return;
    }
    const instance = {
      component: 'component' in data ? canvasContextComponent(data.component) : undefined,
      selection: 'selection' in data ? canvasContextSelection(data.selection) : undefined,
    };
    window.parent.postMessage({ type: CANVAS_CONTEXT_MESSAGE.reply, id: data.id, context: pageContext(document, instance) }, '*');
  });
}

/**
 * The page's own context, read from the live document, bounded as the editor's parser bounds it. `instance` names the
 * component the canvas shows and the selected node, which say whose wrappers give it what (frameCanvasPage.ts).
 */
export function pageContext(document: Document, instance: CanvasInstanceQuery): CanvasPageContext {
  const root = document.documentElement;
  const body = document.body;
  return {
    html: elementAttributes(root),
    body: body === null ? {} : elementAttributes(body),
    inlineStyles: inlineStyles(document),
    sheets: pageSheets(document),
    definitions: pageDefinitions(document),
    scripts: pageScripts(document),
    variables: instanceVariables(document, instance),
  };
}

function elementAttributes(element: Element): Readonly<Record<string, string>> {
  const attributes: Record<string, string> = {};
  let kept = 0;
  for (const attribute of Array.from(element.attributes)) {
    if (kept >= CANVAS_CONTEXT_LIMITS.attributesMax) {
      break;
    }
    if (!canvasContextAttribute(attribute.name) || attribute.value.length > CANVAS_CONTEXT_LIMITS.attributeValueCharsMax) {
      continue;
    }
    attributes[attribute.name] = attribute.name === 'class' ? canvasContextClasses(attribute.value) : attribute.value;
    kept += 1;
  }
  return attributes;
}

// The page's inline styles as it rendered them, in its <head> and its <body> (a component's `<style is:inline>`). Left
// out: the dev server's stylesheets (the canvas loads them by address, pageSheets), Stacki's (an id or attribute of its
// own) and a canvas page's chrome, so a canvas opened from a canvas does not copy its frames' styles; and a style
// inside an SVG definition, which comes with it.
function inlineStyles(document: Document): readonly string[] {
  const styles: string[] = [];
  let chars = 0;
  for (const style of Array.from(document.querySelectorAll('style'))) {
    if (styles.length >= CANVAS_CONTEXT_LIMITS.stylesMax) {
      break;
    }
    if (style.hasAttribute('data-vite-dev-id') || stackiOwned(style) || style.closest('svg') !== null) {
      continue;
    }
    const css = style.textContent ?? '';
    if (css.trim().length === 0 || chars + css.length > CANVAS_CONTEXT_LIMITS.styleCharsMax) {
      continue;
    }
    chars += css.length;
    styles.push(css);
  }
  return styles;
}
