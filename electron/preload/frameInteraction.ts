import { assert } from '../../shared/core/assert';
import { canvasPressStaysClick, pressedCanvasBox } from './frameCanvasPress';
import { isCanvasSitePage, type CanvasInteraction, type CanvasSitePages } from '../../shared/properties/canvasInteraction';

// The canvas pointer in two modes. Both select: hover outlines, click to select,
// double-click to edit text or open a component, the context menu. Interact mode
// differs in one thing only: the page also receives the activation, so a link
// navigates, a button runs its script, a form submits and a field takes focus.

let canvas = location.hash.includes('avb-design');
let mode: CanvasInteraction = 'select';
let gesture: { readonly x: number; readonly y: number; readonly onBox: boolean; dragged: boolean } | undefined;
const DRAG_DISTANCE_PX = 6;
// A link click waits this long for a second click before it navigates, so a
// double-click on the link's words still opens them for editing instead of
// leaving the page. Long enough for a brisk double-click, short enough that a
// single click still feels like following a link.
export const LINK_HOLD_MS = 350;
let heldLink: ReturnType<typeof setTimeout> | undefined;
// The site's pages, once the host has said (useCanvasInteraction). Until then every
// same-origin link counts as one, as it did before the host could say.
let sitePages: CanvasSitePages | undefined;
let replaying = false;
// A replayed click on a link to another page under way (replayLeavingClick), and
// whether it started a navigation: that navigation is the canvas's to make, with the
// design hash, so the guard refuses it and the replay reports it.
let leavingReplay: { navigated: boolean } | undefined;

// The canvas turns the pointer into selection, in either mode.
export function canvasSelects(): boolean {
  return canvas;
}

// The canvas keeps the page from acting on a press: links, submits, focus.
export function canvasInert(): boolean {
  if (canvas) {
    return mode === 'select';
  }
  return false;
}

export function trackCanvas(): void {
  canvas = true;
}

export function setCanvasInteraction(next: CanvasInteraction): void {
  canvas = true;
  mode = next;
  gesture = undefined;
  releaseHeldLink();
  const style = document.getElementById('avb-design-style');
  if (style instanceof HTMLStyleElement) {
    style.textContent = canvasCursorCSS();
    style.disabled = !canvasSelects();
  }
}

// The canvas's cursor. Select mode shows the editor's arrow everywhere. Interact
// mode shows the same arrow, never the I-beam over words: it is still the editor,
// and a page's text is selected and edited as in select mode. What acts on a
// click shows the pointer, so it is plain what will navigate or run: links,
// buttons, <summary>, labels, form controls, and whatever the page itself gives a
// cursor (`cursor: pointer` on a card). Fields typed into keep their I-beam,
// since interact mode lets them take focus and keystrokes.
//
// Interact mode's rules have no specificity (`:where`) and no !important, so a
// cursor the page sets on an element wins over them; the arrow on <html> is
// inherited by everything the page leaves alone, which is where the I-beam came
// from (`cursor: auto` over text).
// Select mode also lets the pointer through embedded documents (a map, a video
// player, a form widget): a pointer over a nested frame belongs to that frame's
// document, so the canvas never heard the hover or the click and nothing could
// be selected there. The frame's element is found again under the pointer by
// the hit test (frameTargets.ts embedAt), so the click selects it.
const DESIGN_CURSOR_CSS = ['*, *::before, *::after { cursor: default !important; }', 'iframe, embed, object { pointer-events: none !important; }'].join('\n');
const INTERACT_CURSOR_CSS = [
  ':where(html) { cursor: default; }',
  ':where(a[href], area[href], button, summary, label, select, [role="button"], [role="link"], [onclick]) { cursor: pointer; }',
  ':where(input:is([type="button" i], [type="submit" i], [type="reset" i], [type="checkbox" i], [type="radio" i], [type="file" i], [type="image" i], [type="color" i], [type="range" i])) { cursor: pointer; }',
  ':where(textarea, input:not([type="button" i], [type="submit" i], [type="reset" i], [type="checkbox" i], [type="radio" i], [type="file" i], [type="image" i], [type="color" i], [type="range" i], [type="hidden" i]), [contenteditable]:not([contenteditable="false" i])) { cursor: text; }',
].join('\n');

/** The canvas cursor stylesheet for the current mode. Desktop and Studio both apply it. */
export function canvasCursorCSS(): string {
  return mode === 'interact' ? INTERACT_CURSOR_CSS : DESIGN_CURSOR_CSS;
}

/** The host's list of the site's pages (`avb:site-pages`). */
export function setCanvasSitePages(next: CanvasSitePages): void {
  sitePages = next;
}

export function canvasDragged(): boolean {
  return gesture?.dragged ?? false;
}

// The held link's own click, replayed for the page: the canvas lets it through
// untouched, and it has already been selected.
export function replayingLinkClick(): boolean {
  return replaying;
}

// Interact mode only, after the click has been selected: a click on a link is
// held back from the page until the double-click window passes. A link to one
// of the site's own pages is then replayed so the page's own handlers (a
// client-side router included) and the browser's navigation see exactly one
// click. Any other link never navigates the canvas (canvasLinkDestination): a
// web link opens in a new browser tab, which Desktop's window-open handler
// turns into the system browser, as it does for every link in the app. The
// second click of a double-click cancels either. Any other click goes straight
// through.
export function holdLinkClick(event: MouseEvent): void {
  assert(!canvasInert(), 'Only interact mode passes clicks to the page');
  assert(!replaying, 'A replayed click is never held again');
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const anchor = target.closest('a[href]');
  if (anchor === null) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  releaseHeldLink();
  if (event.detail > 1) {
    return; // The second click of a double-click: the text editor takes it.
  }
  const init: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    button: event.button,
    clientX: event.clientX,
    clientY: event.clientY,
    screenX: event.screenX,
    screenY: event.screenY,
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    detail: 1,
  };
  const destination = canvasLinkDestination(
    { href: anchor.getAttribute('href') ?? '', target: anchor.getAttribute('target') ?? '', download: anchor.hasAttribute('download') },
    location.href,
    { newContext: event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0, pages: sitePages },
  );
  heldLink = setTimeout(() => {
    heldLink = undefined;
    // Switching back to select mode cancels the held click (setCanvasInteraction).
    assert(!canvasInert(), 'A held link click outlives interact mode');
    switch (destination.kind) {
      case 'page': {
        // A morph may have replaced the words clicked; the link still stands for them.
        const receiver = target.isConnected ? target : anchor;
        const address = canvasPageAddress(anchor.getAttribute('href') ?? '', location.href, sitePages);
        if (address === undefined) {
          // Within the page, or a script: the page's own handlers run it.
          if (receiver.isConnected) {
            replayLinkClick(receiver, init);
          }
          return;
        }
        // Another page of the site. The page's own script hears the click first, as it
        // would in a browser: a card that is a link to its project page and opens that
        // project in a lightbox instead (`preventDefault`) keeps its lightbox. Only a
        // click the page leaves to the browser loads the other page, and the canvas
        // loads it itself (see canvasPageAddress). Astro's <ClientRouter /> is not
        // asked: it takes every link click to swap the page in, which the canvas
        // cannot address.
        if (pageTookLeavingClick(receiver, init)) {
          return;
        }
        location.assign(address);
        return;
      }
      case 'browser': {
        // `noopener`: the site gets no handle on the editor's window.
        window.open(destination.url, '_blank', 'noopener,noreferrer');
        return;
      }
      case 'none': {
        return;
      }
      default: {
        const exhaustive: never = destination;
        return exhaustive;
      }
    }
  }, LINK_HOLD_MS);
}

// The interactive preview, where the page is the visitor's: no selection, no held click, and a link goes where it goes
// on the live site. The page has the first word: its handlers get the browser's own click, untouched and uncancelled, so
// a gallery whose image link opens a dialog (`preventDefault`) keeps the click. Only a click nobody cancelled is the
// preview's to place (takePreviewLink): a link off the site, a path that is none of its pages (a file, a download route)
// and a link asking for another window open in a new tab, since followed in the frame they would show a site that refuses
// to be framed, or a file in place of the page. A link to a page is the browser's to follow, except under the static
// demo's base, where the demo moves it (PreviewPageMove).
//
// Two moments can tell that nobody cancelled a click, and both are used:
// - A listener added to the window for this one click, as it starts, hears it after every handler the page had by then.
//   It opens tabs inside the click, so no browser blocks them.
// - A handler may stop the click on its way (`stopPropagation`) without cancelling it. The browser then follows the
//   link, and the navigation it starts names the link (`sourceElement`): the same rule is applied there, still inside
//   the click. In a browser whose Navigation API does not name it, a stopped click follows its link in the frame, and
//   the demo's host puts back a page that left the base (InteractivePreview.tsx returnUnderBase).
// Cancelling first and asking the page afterwards is not an option: the page would see a cancelled click, and one it
// cancels with `return false` could not be told apart.
//
// Studio's frame client installs this (previewLinks.ts). Desktop's preview needs none of it: its clicks are the
// browser's alone, and main holds the frame to the site once a navigation starts (previewNavigation.ts).
export function installPreviewLinks(): void {
  window.addEventListener('click', watchPreviewClick, true);
  listenForNavigations(placePreviewNavigation);
}

/** How a host that serves the pages under a base follows a link written from the site root (studio staticHot.ts). */
export interface PreviewPageMove {
  /** Whether the host follows this page link itself. */
  readonly moves: (link: Element) => boolean;
  readonly move: (link: Element) => void;
}

let pageMove: PreviewPageMove | undefined;

export function setPreviewPageMove(next: PreviewPageMove): void {
  pageMove = next;
}

// Which window the click itself asks for: `new` with a modifier held.
type LinkOpening = 'same' | 'new';

function watchPreviewClick(event: MouseEvent): void {
  if (canvas) {
    return; // A canvas frame's clicks are the canvas's.
  }
  const link = event.target instanceof Element ? (event.target.closest('a[href]') ?? undefined) : undefined;
  if (link === undefined) {
    return;
  }
  const opening = event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0 ? 'new' : 'same';
  const giveBack = lendLinkAttributes(link, opening);
  const last = (heard: Event): void => {
    if (heard !== event) {
      return; // A click the page made from inside this one (`link.click()`) has its own listener.
    }
    if (event.defaultPrevented) {
      return; // The page took it.
    }
    if (takePreviewLink(link, opening)) {
      event.preventDefault();
    }
  };
  window.addEventListener('click', last, false);
  // The next task: the click and what the browser does with it are over, whether or not it reached the window.
  setTimeout(() => {
    window.removeEventListener('click', last, false);
    giveBack();
  }, 0);
}

function placePreviewNavigation(event: Event): void {
  if (canvas) {
    return;
  }
  if (!event.cancelable) {
    return;
  }
  const source: unknown = Reflect.get(event, 'sourceElement');
  if (!(source instanceof Element)) {
    return; // A script, the host or the history navigated, not a link.
  }
  if (source.matches('a[href]')) {
    // A click asking for another window never navigates this one.
    if (takePreviewLink(source, 'same')) {
      event.preventDefault();
    }
  }
}

// Places a link the page left alone; false when it is the browser's own business (a page, a fragment, `mailto:`).
function takePreviewLink(link: Element, opening: LinkOpening): boolean {
  assert(!canvas, 'Only the interactive preview places links for the visitor');
  const destination = previewDestination(link, opening);
  switch (destination.kind) {
    case 'browser': {
      openPreviewTab(destination.url);
      return true;
    }
    case 'page': {
      if (pageMove?.moves(link) === true) {
        pageMove.move(link);
        return true;
      }
      return false;
    }
    case 'none': {
      return false;
    }
    default: {
      const exhaustive: never = destination;
      return exhaustive;
    }
  }
}

function previewDestination(link: Element, opening: LinkOpening): CanvasLinkDestination {
  return canvasLinkDestination(
    { href: link.getAttribute('href') ?? '', target: link.getAttribute('target') ?? '', download: link.hasAttribute('download') },
    location.href,
    { newContext: opening === 'new', pages: sitePages },
  );
}

// Two attributes a link carries for the length of its click, for what neither moment above can undo:
// - `target="_blank"` in place of `_top`, `_parent` or a named window. A stopped click would send the editor itself away,
//   or open a window that holds a handle on it, and that navigation is not this frame's to hear.
// - `data-astro-reload`, Astro's own word for "leave this link to the browser", on a page with <ClientRouter />. The
//   router cancels every same-origin click to swap a page in; for a file, or a page the demo keeps under its base, it
//   would load the wrong address in the frame, and its cancelling is not the site handling the click.
// Returns what puts the link back.
function lendLinkAttributes(link: Element, opening: LinkOpening): () => void {
  const destination = previewDestination(link, opening);
  const lent: (() => void)[] = []; // At most the two below.
  if (destination.kind === 'browser') {
    if (!['', '_self', '_blank'].includes((link.getAttribute('target') ?? '').trim().toLowerCase())) {
      lent.push(lendAttribute(link, 'target', '_blank'));
    }
  }
  if (clientRouted()) {
    const placed = destination.kind === 'browser' || (destination.kind === 'page' && pageMove?.moves(link) === true);
    if (placed && !link.hasAttribute('data-astro-reload')) {
      lent.push(lendAttribute(link, 'data-astro-reload', ''));
    }
  }
  return () => {
    for (const giveBack of lent) {
      giveBack();
    }
  };
}

function lendAttribute(link: Element, name: string, value: string): () => void {
  const own = link.getAttribute(name) ?? undefined;
  assert(own !== value, 'lendAttribute: the link does not already carry the value');
  link.setAttribute(name, value);
  return () => {
    if (link.getAttribute(name) !== value) {
      return; // The page's own handler set it since.
    }
    if (own === undefined) {
      link.removeAttribute(name);
    } else {
      link.setAttribute(name, own);
    }
  };
}

function openPreviewTab(url: string): void {
  assert(!canvas, 'Only the interactive preview opens its links for the visitor');
  // `noopener`: the site gets no handle on the editor's window.
  window.open(url, '_blank', 'noopener,noreferrer');
}

// A link within the page (`#pricing`, `href="#"` opening a menu) or a
// `javascript:` link: the page's own handlers and the browser see one click.
function replayLinkClick(receiver: Element, init: MouseEventInit): void {
  replaying = true;
  try {
    receiver.dispatchEvent(new MouseEvent('click', init));
  } finally {
    replaying = false;
  }
}

// The page's own answer to a held click on a link to another page: true when its
// script took the click (replayLeavingClick), so the canvas stays where it is.
function pageTookLeavingClick(receiver: Element, init: MouseEventInit): boolean {
  if (!receiver.isConnected) {
    return false;
  }
  if (clientRouted()) {
    return false;
  }
  return replayLeavingClick(receiver, init) === 'taken';
}

// Whether the page swaps pages in itself with Astro's <ClientRouter />, which marks
// the documents it routes with this meta.
function clientRouted(): boolean {
  return document.querySelector('meta[name="astro-view-transitions-enabled"]') !== null;
}

// A link to another page of the site, replayed for the page's own handlers: `taken`
// when one of them cancelled it (the page opened a lightbox, a modal, a menu),
// `left` when the page left it to the browser. The browser never follows the
// replayed click itself: its own address drops the design hash, so the caller loads
// the page instead. Two stops, since a page handler may stop the click's propagation
// before it reaches the window: the last listener on the window cancels the click,
// and the navigation guard cancels the navigation such a click would still start
// (guardCanvasNavigationEvent).
function replayLeavingClick(receiver: Element, init: MouseEventInit): 'taken' | 'left' {
  assert(!replaying, 'replayLeavingClick: one replay at a time');
  assert(leavingReplay === undefined, 'replayLeavingClick: no leaving replay is under way');
  const click = new MouseEvent('click', init);
  const replay = { navigated: false };
  let seenByWindow: { readonly cancelled: boolean } | undefined;
  const last = (event: Event): void => {
    if (event === click) {
      seenByWindow = { cancelled: event.defaultPrevented };
      event.preventDefault();
    }
  };
  window.addEventListener('click', last, false);
  replaying = true;
  leavingReplay = replay;
  try {
    receiver.dispatchEvent(click);
  } finally {
    replaying = false;
    leavingReplay = undefined;
    window.removeEventListener('click', last, false);
  }
  if (replay.navigated) {
    return 'left'; // The browser, or the page's own handler, went to follow it.
  }
  const cancelled = seenByWindow === undefined ? click.defaultPrevented : seenByWindow.cancelled;
  return cancelled ? 'taken' : 'left';
}

const DESIGN_HASH = '#avb-design';

// The address a same-origin page link loads in the canvas: the link's page with
// the design hash, loaded in full. Left to the browser, the link's own URL drops the
// hash, and a page loaded without it is a plain visitor's page: the morph client
// strips every marker (morphAnchors.ts), so nothing on it could be selected. Left
// to the page, a client-side router (Astro's <ClientRouter />) fetches the page and
// swaps it in, and the swapped-in page is no rendering the canvas can address
// either. So the canvas loads the page itself, once the page's own handlers have
// left the click alone (holdLinkClick); under the router they never see it.
//
// Under a base (the static demo serves its pages at /demo/site/), a link written
// from the site root (`/features`) moves under it, at the folder its baked
// `index.html` is served from (`/demo/site/features/`).
//
// Undefined for a link within the page itself (`#pricing`), which the browser
// scrolls to without loading anything, and for one that is not a page of this site.
export function canvasPageAddress(href: string, frameURL: string, pages?: CanvasSitePages): string | undefined {
  assert(URL.canParse(frameURL), 'canvasPageAddress: the frame has a URL');
  if (!URL.canParse(href, frameURL)) {
    return undefined;
  }
  const destination = new URL(href, frameURL);
  const current = new URL(frameURL);
  if (destination.origin !== current.origin) {
    return undefined; // A `javascript:` link runs its script and goes nowhere.
  }
  destination.pathname = canvasBasePath(destination.pathname, pages?.base ?? '');
  if (destination.pathname === current.pathname) {
    if (destination.search === current.search) {
      // A fragment, empty or not (`href="#"` opening a menu): the same document.
      if (destination.href.includes('#')) {
        return undefined;
      }
    }
  }
  destination.hash = DESIGN_HASH;
  return destination.href;
}

// A root path moved under the base; a path already under it, or no base, is kept.
function canvasBasePath(pathname: string, base: string): string {
  if (base === '') {
    return pathname;
  }
  if (pathname === base || pathname.startsWith(`${base}/`)) {
    return pathname;
  }
  const last = pathname.split('/').at(-1) ?? '';
  const folder = pathname.endsWith('/') || last.includes('.') ? pathname : `${pathname}/`;
  return `${base}${folder}`;
}

/** Where a followed link goes from the canvas. Only `page` ever navigates the frame. */
export type CanvasLinkDestination = { readonly kind: 'page' } | { readonly kind: 'browser'; readonly url: string } | { readonly kind: 'none' };

const SCRIPT_PROTOCOL = 'javascript:';

// Pure, so each kind of link is pinned without a page. A link may navigate the
// canvas only when it stays in this frame and on the frame's own origin: the
// project's dev server, or the static demo's site. Another origin would show a
// site that refuses to be framed under the editor's outlines; `_top`/`_parent`
// would navigate the editor itself; `_blank`, a named window or a modifier
// asked for a new one. Those open in the browser when they are web links. Any
// other scheme (mailto:, tel:, an app's own) does nothing, the rule Desktop's
// window-open handler keeps (windowSecurity.ts isBrowserLink). A same-origin
// path that is not a project page still navigates; the host takes the frame
// back to the page it was on (useCanvasInteraction).
export function canvasLinkDestination(
  link: { readonly href: string; readonly target: string; readonly download: boolean },
  frameURL: string,
  options: { readonly newContext: boolean; readonly pages: CanvasSitePages | undefined },
): CanvasLinkDestination {
  assert(URL.canParse(frameURL), 'canvasLinkDestination: the frame has a URL');
  if (!URL.canParse(link.href, frameURL)) {
    return { kind: 'none' };
  }
  const destination = new URL(link.href, frameURL);
  if (destination.protocol === SCRIPT_PROTOCOL) {
    return { kind: 'page' }; // Runs the page's script; it navigates nothing.
  }
  // A data: or vbscript: link could put a document of the link's own making in the canvas: it does nothing.
  if (destination.protocol === 'data:') {
    return { kind: 'none' };
  }
  if (destination.protocol === 'vbscript:') {
    return { kind: 'none' };
  }
  const web = destination.protocol === 'http:' || destination.protocol === 'https:';
  if (web) {
    const sameFrame = !options.newContext && ['', '_self'].includes(link.target.trim().toLowerCase());
    if (sameFrame) {
      if (destination.origin === new URL(frameURL).origin) {
        if (canvasLinkStays(destination, new URL(frameURL), link, options.pages)) {
          return { kind: 'page' };
        }
      }
    }
    return { kind: 'browser', url: destination.href };
  }
  return { kind: 'none' };
}

// A same-origin, same-frame link the canvas follows itself. Once the host has
// listed the site's pages, a path that is none of them (a download route the
// site's server answers, a file, an API) opens in the browser instead, as it
// would on the live site, and so does a link marked `download`. A link within
// the page (`#pricing`) always stays.
function canvasLinkStays(destination: URL, frame: URL, link: { readonly download: boolean }, pages: CanvasSitePages | undefined): boolean {
  if (destination.pathname === frame.pathname) {
    if (destination.search === frame.search) {
      return true; // Within the page: a scroll, never a download.
    }
  }
  if (link.download) {
    return false;
  }
  if (pages === undefined) {
    return true;
  }
  return isCanvasSitePage(destination.pathname, pages);
}

// The canvas never leaves its origin on its own either: a page script setting
// `location.href`, or a form posting to another site, is cancelled before it
// starts wherever the browser has the Navigation API. Desktop's main process
// refuses the same navigations for every browser (previewNavigation.ts), and
// Studio's host takes back a frame that left anyway (useCanvasInteraction).
// Back and forward are left alone: they are the browser's, and not cancelable.
export function guardCanvasNavigation(): void {
  listenForNavigations(guardCanvasNavigationEvent);
}

// Every navigation of this frame, before it starts, wherever the browser has the Navigation API.
function listenForNavigations(listener: (event: Event) => void): void {
  const navigation: unknown = Reflect.get(window, 'navigation');
  if (typeof navigation !== 'object' || navigation === null) {
    return;
  }
  const listen: unknown = Reflect.get(navigation, 'addEventListener');
  if (typeof listen !== 'function') {
    return;
  }
  Reflect.apply(listen, navigation, ['navigate', listener]);
}

function guardCanvasNavigationEvent(event: Event): void {
  if (!canvas) {
    return;
  }
  if (!event.cancelable) {
    return;
  }
  const destination: unknown = Reflect.get(event, 'destination');
  const url: unknown = typeof destination === 'object' && destination !== null ? Reflect.get(destination, 'url') : undefined;
  if (typeof url !== 'string') {
    return;
  }
  if (leavingReplay !== undefined) {
    if (canvasLeavesDocument(url, location.href)) {
      // The replayed link click went to leave the page (replayLeavingClick): the canvas
      // loads that page itself, with the design hash, once the replay is over. A
      // fragment the page's own lightbox sets (`#project-2`) is the page's business.
      leavingReplay.navigated = true;
      event.preventDefault();
      return;
    }
  }
  if (canvasLeavesOrigin(url, location.href)) {
    event.preventDefault();
  }
}

// Whether a navigation to `url` loads another document: anything but a new fragment.
export function canvasLeavesDocument(url: string, frameURL: string): boolean {
  assert(URL.canParse(frameURL), 'canvasLeavesDocument: the frame has a URL');
  if (!URL.canParse(url, frameURL)) {
    return true;
  }
  const destination = new URL(url, frameURL);
  const current = new URL(frameURL);
  destination.hash = '';
  current.hash = '';
  return destination.href !== current.href;
}

// Whether a navigation to `url` takes the frame off its own origin. A URL that
// does not parse is refused too: nothing the canvas can show.
export function canvasLeavesOrigin(url: string, frameURL: string): boolean {
  assert(URL.canParse(frameURL), 'canvasLeavesOrigin: the frame has a URL');
  if (URL.canParse(url, frameURL)) {
    return new URL(url, frameURL).origin !== new URL(frameURL).origin;
  }
  return true;
}

function releaseHeldLink(): void {
  if (heldLink !== undefined) {
    clearTimeout(heldLink);
    heldLink = undefined;
  }
}

export function trackCanvasGesture(): void {
  // Observe, never cancel, pointer events: slider libraries must receive their drag stream.
  window.addEventListener(
    'pointerdown',
    (event) => {
      gesture = event.button === 0 ? { x: event.clientX, y: event.clientY, onBox: pressedCanvasBox(event.target), dragged: false } : undefined;
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (event) => {
      if (gesture && !canvasPressStaysClick(gesture, document.documentElement)) {
        if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= DRAG_DISTANCE_PX) {
          gesture.dragged = true;
        }
      }
    },
    true,
  );
  window.addEventListener(
    'pointercancel',
    () => {
      gesture = undefined;
    },
    true,
  );
}
