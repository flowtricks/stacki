// A preview frame answers the component canvas (shared/properties/canvasPageContext.ts) with what its page's layout
// gave <html>, <body> and <head>: the editor writes it into the canvas page, so a component there is drawn in its
// page's theme, fonts and cascade. Asked by the app's window only (`event.source === window.parent`), and answered only
// on a page served over http.
import {
  CANVAS_CONTEXT_LIMITS,
  CANVAS_CONTEXT_MESSAGE,
  canvasContextAttribute,
  canvasContextClasses,
  type CanvasPageContext,
} from '../../shared/properties/canvasPageContext';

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
    window.parent.postMessage({ type: CANVAS_CONTEXT_MESSAGE.reply, id: data.id, context: pageContext(document) }, '*');
  });
}

/** The page's own context, read from the live document, bounded as the editor's parser bounds it. */
export function pageContext(document: Document): CanvasPageContext {
  const root = document.documentElement;
  const body = document.body;
  return {
    html: elementAttributes(root),
    body: body === null ? {} : elementAttributes(body),
    headStyles: headStyles(document),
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

// The page's inline <head> styles as its layout rendered them. Left out: the dev server's stylesheets (the canvas page
// loads the project's own), Stacki's (an id or attribute of its own) and a canvas page's chrome, so a canvas opened
// from a canvas does not copy its frames' styles.
function headStyles(document: Document): readonly string[] {
  const styles: string[] = [];
  let chars = 0;
  for (const style of Array.from(document.head.querySelectorAll('style'))) {
    if (styles.length >= CANVAS_CONTEXT_LIMITS.stylesMax) {
      break;
    }
    if (style.hasAttribute('data-vite-dev-id') || style.id.startsWith('avb-') || style.id.startsWith('stacki-')) {
      continue;
    }
    if (Array.from(style.attributes).some((attribute) => attribute.name.startsWith('data-stacki'))) {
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
