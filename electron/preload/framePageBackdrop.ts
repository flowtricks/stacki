// The frame's half of the page backdrop (shared/properties/pageBackdrop.ts), shared by Desktop's preload and Studio's
// preview client: tells the app whether the page paints its whole canvas itself. It only reads the page; nothing is
// added to it, so the style panel and the color probe see what the page sets and no more.

import { assert } from '../../shared/core/assert';
import { pageBackdropMessage } from '../../shared/properties/pageBackdrop';

let post: ((message: unknown) => void) | undefined = undefined;
let scheduled = false;
let loaded = false;
let lastCovered: boolean | undefined = undefined;

/** Starts reporting through `send`: once the page is parsed, then whenever the answer changes. Once per frame. */
export function installPageBackdropReport(send: (message: unknown) => void): void {
  if (post !== undefined) {
    return;
  }
  post = send;
  // Before the page is even parsed: the app hears a frame's load event and its messages in either order, and gives a
  // frame that has said nothing by then a white backdrop, which flashed on a dark page whose answer came second.
  post(pageBackdropMessage({ covered: 'unknown' }));
  // At once, not on the next animation frame: the app swaps a new page in as soon as it is mapped, right after this.
  document.addEventListener('readystatechange', () => {
    observePage();
    report();
  });
  // Captured, so a stylesheet's own `load` or `error`, which do not bubble, count too.
  document.addEventListener('load', report, true);
  document.addEventListener('error', schedule, true);
  window.addEventListener('load', () => {
    loaded = true;
    report();
  });
  // What can change a page's background: its breakpoint, its theme, a patch, an edit the app shows ahead (each arrives
  // as a message, some written through the CSSOM where no observer sees them), and the end of a fade between two colors.
  window.addEventListener('resize', schedule);
  window.addEventListener('message', schedule);
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', schedule);
  document.addEventListener('avb:morphed', schedule);
  document.addEventListener('transitionend', scheduleForRoot);
  document.addEventListener('animationend', scheduleForRoot);
  if (document.readyState !== 'loading') {
    loaded = document.readyState === 'complete';
    observePage();
    report();
  }
  assert(post === send, 'installPageBackdropReport: reports go to the sender');
}

let observer: MutationObserver | undefined = undefined;

// The attributes a theme hangs on (<html>, <body>) and the style sheets in <head>, once the page has them.
function observePage(): void {
  if (observer !== undefined || document.body === null) {
    return;
  }
  observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { attributes: true });
  observer.observe(document.body, { attributes: true });
  if (document.head !== null) {
    observer.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true });
  }
}

function scheduleForRoot(event: Event): void {
  if (event.target === document.documentElement || event.target === document.body) {
    schedule();
  }
}

function schedule(): void {
  if (scheduled) {
    return;
  }
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    report();
  });
}

function report(): void {
  // Loaded and still unknown is a document with no <body> (an SVG file): it is given white, like any page without a
  // background, because the app leaves the answer to this script.
  const covered = pageCoversCanvas() ?? (loaded ? false : undefined);
  if (covered === undefined || covered === lastCovered) {
    return;
  }
  lastCovered = covered;
  post?.(pageBackdropMessage({ covered }));
}

/**
 * Whether the page paints its whole canvas, as the browser works it out: a dark `color-scheme` paints the browser's own
 * dark canvas, otherwise <html>'s background covers it, or <body>'s when <html> has none. Undefined while that is not
 * known yet: a style sheet still on its way may bring the background, and white shown until then would flash.
 */
export function pageCoversCanvas(): boolean | undefined {
  const root = document.documentElement;
  const body = document.body;
  if (root === null || body === null) {
    return undefined;
  }
  if (!loaded && sheetsPending()) {
    return undefined;
  }
  const rootStyle = getComputedStyle(root);
  if (paintsDarkCanvas(rootStyle.colorScheme)) {
    return true;
  }
  const painter = hasBackground(rootStyle) ? rootStyle : getComputedStyle(body);
  if (alphaOf(painter.backgroundColor) === 1) {
    return true;
  }
  return isOpaqueGradient(painter);
}

function sheetsPending(): boolean {
  return Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')).some((link) => link.sheet === null && !link.disabled);
}

function paintsDarkCanvas(computed: string): boolean {
  // `<meta name="color-scheme">` is the page's scheme when no style sets one, and the computed value does not say so.
  const meta = document.querySelector('meta[name="color-scheme" i]')?.getAttribute('content') ?? '';
  const scheme = computed === 'normal' || computed === '' ? meta.toLowerCase() : computed;
  const names = scheme.split(/[\s,]+/);
  if (!names.includes('dark')) {
    return false;
  }
  return names.includes('light') ? window.matchMedia('(prefers-color-scheme: dark)').matches : true;
}

function hasBackground(style: CSSStyleDeclaration): boolean {
  return alphaOf(style.backgroundColor) > 0 || (style.backgroundImage !== 'none' && style.backgroundImage !== '');
}

/** The alpha of a computed color: `rgb(…)`, `rgba(r, g, b, a)`, or a modern color with `/ a`. */
function alphaOf(color: string): number {
  if (color === '' || color === 'transparent') {
    return 0;
  }
  const written = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.e-]+)\)$/.exec(color) ?? /\/\s*([\d.e-]+|none)\s*\)$/.exec(color);
  if (written === null) {
    return 1;
  }
  const alpha = Number(written[1]);
  return Number.isFinite(alpha) ? alpha : 0;
}

// One gradient with no see-through color, tiled over the canvas. A picture may have holes, so it never counts.
function isOpaqueGradient(style: CSSStyleDeclaration): boolean {
  if (!/^(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(style.backgroundImage)) {
    return false;
  }
  return style.backgroundRepeat === 'repeat' && !/rgba\(|transparent|\/|url\(/.test(style.backgroundImage);
}
