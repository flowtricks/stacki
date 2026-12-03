// Astro renders components on the server, so Vite cannot hot-swap one: any
// edit ends in "reload the document". A reload restarts every CSS animation,
// rewinds every video, drops scroll position and closes whatever was open —
// in an editor, that is the state you were looking at when you made the edit.
// The dev plugin catches that reload and sends a message here instead.
//
// What arrives is a NEW server rendering of the page. The obvious thing is to
// diff it against the live DOM, and that is wrong: the live DOM is not the
// server's to command. A slider has cloned its slides, a menu has set
// aria-expanded, an analytics tag has appended an iframe. Diffing against the
// live DOM treats all of that as content the server deleted, and removes it.
//
// So the diff is between the server's PREVIOUS rendering and its new one, and
// only that difference is applied to the live page. Anything the client did
// appears in neither rendering, so nothing here has an opinion about it, and
// it survives untouched. Three trees, and the live one is only ever written
// where the other two disagree.

// This module is the client's entry: fetching renderings, update() and the
// two ways the news arrives. It and the modules it imports reach the browser
// as one module's text: main reads the bundle (scripts/build/bundleClients.ts)
// and hands it to the dev plugin as virtual:avb-morph, which has no folder for
// an import to resolve against.

import { stripTemplateMarkers, asDocument, inertNoscripts } from './morphNodes';
import { parsePreviewRoute } from '../../shared/properties/previewRoute';
import { dismissErrorOverlay, previewHost, stripAnchors, stripPreviewInstrumentation, syncAnchors, syncStamps } from './morphAnchors';
import { patchAttrs, patchChildren } from './morphPatch';
import { addedScripts, describeScriptChange, noteScripts, runScripts, noteStyles, loadStyles, refreshDevStyles } from './morphAssets';
import { createVariantPreview } from './morphVariant';

declare global {
  // Vite's import.meta.hot; only .on is used here, so only .on is declared.
  interface ImportMeta {
    readonly hot?: {
      readonly on: (event: string, handler: () => void) => void;
    };
  }
}

interface FetchedDocument {
  readonly withAnchors: Document;
  readonly clean: Document;
}

const host = previewHost(location.hash);
if (host === 'browser') {
  stripPreviewInstrumentation(document);
}

// Desktop's prop hover preview (morphVariant.ts): a rendering of the page with
// one prop changed is painted like any other, and cancel pulls the real one.
// Made before fetchDocument can run: the page's first pull, at load, asks it for
// headers, and a const declared below that pull would not exist yet.
const variantPreview = createVariantPreview({ paint: paintRendering, restore: () => void update(), supersede: () => activePull?.abort() });

// The dev server answered with an error (a file mid-edit does not compile): not a rendering to patch in, and not a
// reason to reload. The page on show stays as it is, with its intro played and its scroll kept; the app's own
// check names the error, and the next good rendering patches as always.
class HeldRendering extends Error {
  constructor(readonly status: number) {
    super('dev server answered ' + status);
  }
}

function fetchDocument(initialHTML?: string, signal?: AbortSignal): Promise<FetchedDocument> {
  const rendering =
    initialHTML === undefined
      ? // A hover preview on show stays on show through a pull (morphVariant.ts).
        fetch(location.href, { cache: 'no-store', headers: variantPreview.headers(), ...(signal ? { signal } : {}) }).then((response) => {
          // Studio edits authored 404 pages too. Reject transport/server failures,
          // but retain Astro's intentional 404 status for an HTML page rendering.
          const html404 = response.status === 404 && response.headers.get('content-type')?.includes('text/html');
          if (!response.ok && !html404) {
            throw new HeldRendering(response.status);
          }
          return response.text();
        })
      : Promise.resolve(initialHTML);
  return rendering.then((html) => {
    const withAnchors = new DOMParser().parseFromString(html, 'text/html');
    // Before anything reads the tree: the canvas parsed <noscript> as text, and
    // every comparison and insertion below must see it the same way.
    inertNoscripts(withAnchors);
    withAnchors.getElementById('studio-render-baseline')?.remove();
    stripTemplateMarkers(withAnchors);
    const clone = withAnchors.cloneNode(true);
    // A cloned document is a Document; the guard is the types' only honest
    // way to say nodeType 9 without an assertion.
    if (!asDocument(clone)) {
      throw new Error('cloned rendering is not a document');
    }
    const clean = clone;
    stripAnchors(clean);
    return { withAnchors, clean };
  });
}

// The server's own rendering of this page, captured before any client code can
// alter it. The live DOM is not a substitute: a script that appends during
// parse has already run by the time this module does, and mistaking its work
// for server output would delete it on the first patch.
// Studio adaptation: use the initial response, even if edits arrive before this
// module loads. Never use an already-mutated live DOM as the server baseline.
function initialRendering(): string | undefined {
  const element = document.getElementById('studio-render-baseline');
  if (!element) {
    return undefined;
  }
  const value: unknown = JSON.parse(element.textContent || 'null');
  element.remove();
  return typeof value === 'string' ? value : undefined;
}
let previousDocument: Document | undefined = undefined;
const ready =
  host === 'stacki'
    ? fetchDocument(initialRendering()).then(
        (fetched) => {
          previousDocument = fetched.clean;
          noteStyles(fetched.clean);
          noteScripts(fetched.clean);
        },
        () => {
          previousDocument = undefined;
        },
      )
    : Promise.resolve();

// Why the page reloaded instead of patching. There is no size at which it does:
// the patch scales with the page (morphPatch.ts), so these are the only two.
type ReloadReason = 'scripts-changed' | 'patch-failed';

// A reload is honest: the app hears why before the page goes, so the canvas
// shows that it lost its running state on purpose, not by accident.
//
// A reload also leaves one line in the dev server's log (stdout, so the preview's own log shows it):
// every reload replays the page's intro and drops its state, and a report of "it reloads" needs the
// reason to be diagnosed. A keepalive fetch to the page's own dev server, because it must outlive the page that sends it
// (Studio ships this file and its no-tracking scan forbids the beacon API; the request never leaves the dev server).
const RELOAD_DETAIL_CHARS_MAX = 240;
function logToDevServer(line: string): void {
  try {
    fetch('/__avb/reload?r=' + encodeURIComponent(line.slice(0, RELOAD_DETAIL_CHARS_MAX)), { cache: 'no-store', keepalive: true }).catch(() => undefined);
  } catch {
    /* the log line is a courtesy */
  }
}
function reloadFor(reason: ReloadReason, detail: string): void {
  try {
    window.parent.postMessage({ type: 'avb:preview-reload', reason }, '*');
  } catch {
    /* no parent to tell */
  }
  logToDevServer('reloaded instead of patching (' + reason + ': ' + detail + ')');
  location.reload();
}

let busy = false;
let again = false;
let pushedHTML: string | undefined;
let pushReady = false;
let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
let activePull: AbortController | undefined;
let renderDeadline: number | undefined;

function clearFallback(): void {
  clearTimeout(fallbackTimer);
  fallbackTimer = undefined;
  renderDeadline = undefined;
}

// The hosted preview receives Astro renders on its existing socket. Keep the
// pull path for old servers, disconnected sockets and failed pushed renders.
function requestUpdate(): void {
  if (!pushReady) {
    clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
    void update();
  } else if (!fallbackTimer) {
    fallbackTimer = setTimeout(() => {
      fallbackTimer = undefined;
      void update();
    }, 1500);
  }
}
document.addEventListener('studio:render-push', (event) => {
  pushReady = event instanceof CustomEvent && event.detail === true;
  if (!pushReady && fallbackTimer !== undefined) {
    clearFallback();
    void update();
  }
});
document.addEventListener('studio:render-pending', () => {
  if (!pushReady || renderDeadline !== undefined) {
    return;
  }
  // Only an acknowledged server render earns this grace period. Its fetch has a
  // 15-second deadline; leave room for delivery without multiplying SSR work for
  // every collaborator. Repeated pending events cannot extend the watchdog.
  renderDeadline = performance.now() + 20_000;
  clearTimeout(fallbackTimer);
  fallbackTimer = setTimeout(() => {
    clearFallback();
    void update();
  }, 20_000);
});
function paintRendering(html: string): void {
  clearFallback();
  pushedHTML = html;
  // A structural edit can start a WAN refresh before its socket render arrives.
  // Cancel that redundant pull so completed HTML never waits behind the network.
  activePull?.abort();
  void update();
}
document.addEventListener('studio:render-html', (event) => {
  if (!(event instanceof CustomEvent) || typeof event.detail !== 'string' || event.detail.length > 4_000_000) {
    return;
  }
  paintRendering(event.detail);
});
document.addEventListener('studio:render-fallback', () => {
  clearFallback();
  void update();
});
document.dispatchEvent(new window.Event('studio:render-listening'));

// It calls itself only once the last patch has settled (see the end), so the
// stack never grows: that is event re-entry, bounded by `busy`, not recursion.
// eslint-disable-next-line stacki/bounded-recursion -- Event re-entry after settling.
async function update(): Promise<void> {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  let pull: AbortController | undefined;
  try {
    await ready;
    if (!previousDocument) {
      throw new Error('no baseline rendering to compare against');
    }
    const html = pushedHTML;
    pushedHTML = undefined;
    if (html !== undefined) {
      again = false;
    }
    const renderingURL = location.href;
    pull = html === undefined ? new AbortController() : undefined;
    activePull = pull;
    const next = await fetchDocument(html, pull?.signal);
    // A newer push arrived while a fallback fetch was in flight.
    if (pushedHTML === undefined && location.href === renderingURL) {
      applyRendering(next);
    } else {
      again = true;
    }
  } catch (error: unknown) {
    if (error instanceof HeldRendering && error.status >= 500 && previousDocument !== undefined) {
      logToDevServer('kept the page (the rendering failed: ' + error.message + ')');
    } else if (pull?.signal.aborted) {
      // Our own cancellation is supersession, not a failed preview. The next
      // pass consumes the newest push or fetches the newly selected route.
      again = true;
    } else {
      // Whatever went wrong, the page must still end up showing what the file
      // says. Falling back to the reload this replaced is always safe.
      // The original called console.warn, which no browser implements — the
      // throw it caused skipped the reload line below, which is the whole point
      // of the catch. Log and reload.
      console.error('[stacki] could not patch the page, reloading:', error);
      reloadFor('patch-failed', error instanceof Error ? error.message : String(error));
      return;
    }
  } finally {
    activePull = undefined;
    busy = false;
  }
  if (again) {
    again = false;
    // Not a nested call: this runs after the last patch has settled and returns
    // at its first await. update() reports its own failures and reloads.
    void update();
  }
}

function applyRendering(next: FetchedDocument): void {
  if (!previousDocument) {
    throw new Error('no baseline rendering to compare against');
  }
  const added = addedScripts(previousDocument, next.clean);
  if (added === undefined) {
    reloadFor('scripts-changed', describeScriptChange(previousDocument, next.clean));
    return;
  }
  const liveRoot = document.documentElement;
  const previousRoot = previousDocument.documentElement;
  const nextRoot = next.clean.documentElement;
  if (!liveRoot || !previousRoot || !nextRoot) {
    throw new Error('missing <html> in one of the renderings');
  }
  // The patch assumes the live page is the previous rendering plus what the page's
  // own scripts did. A reorder the canvas showed before this rendering arrived
  // (electron/preload/frameMove.ts) is taken back here, in this task, and shown again
  // after it when this is still a rendering of the old file: nothing paints between.
  document.dispatchEvent(new CustomEvent('avb:before-morph', { detail: next.withAnchors }));
  patchAttrs(liveRoot, previousRoot, nextRoot);
  // The <body>'s own attributes too, not only its children: a class a re-render moves onto it (a layout's theme, the
  // component canvas's chosen theme, canvasRootTheme.ts) otherwise stayed as the first load drew it until a reload.
  // Diffed against the previous rendering, so what the page's own scripts set on it stays.
  patchAttrs(document.body, previousDocument.body, next.clean.body);
  patchChildren(document.head, previousDocument.head, next.clean.head);
  patchChildren(document.body, previousDocument.body, next.clean.body);
  const renderedBefore = previousDocument;
  previousDocument = next.clean;
  // After the patch, so a component that has just appeared is styled by the
  // time anything measures it — and running by the time anything clicks it.
  loadStyles(next.clean);
  refreshDevStyles(renderedBefore, next.clean);
  runScripts(added);
  const liveBody = document.body;
  const serverBody = next.withAnchors.body;
  if (!liveBody || !serverBody) {
    throw new Error('missing <body> in one of the renderings');
  }
  syncAnchors(liveBody, serverBody);
  syncStamps(document, next.withAnchors);
  dismissErrorOverlay(liveBody);
  document.dispatchEvent(new CustomEvent('avb:after-patch', { detail: next.withAnchors }));
  document.dispatchEvent(new CustomEvent('avb:morphed', { detail: next.withAnchors }));
}

// Two ways the news arrives, because one of them is not reliable enough on its
// own. HMR is the fast path: the dev server saw the file change and said so.
// But that message rides a WebSocket the page opened when it loaded, and a
// socket has ways of going quiet — a dev server restarted under a canvas that
// stayed open, a laptop that slept, a reconnect that landed on something else
// listening on the same port. Nothing tells the page it has stopped hearing;
// it simply never updates again, and the only way to see an edit is to press
// refresh.
//
// The app watches the file system itself, for its own reasons, so it knows
// about every change either way — and it can say so straight to this frame.
// Patching twice for one edit costs a fetch and a diff that finds nothing.
if (import.meta.hot) {
  import.meta.hot.on('avb:page-changed', () => {
    variantPreview.forget();
    if (host === 'stacki') {
      // update() reports its own failures and reloads; nothing is left to catch.
      requestUpdate();
    } else {
      // The dev plugin turns Astro's broadcast full reload into this event for every
      // client. A normal browser wants Astro's normal behavior, not Stacki's DOM patch.
      location.reload();
    }
  });
}
window.addEventListener('message', (event: MessageEvent) => {
  if (host === 'browser') {
    return;
  }
  const data: unknown = event.data;
  if (event.source === window.parent) {
    if (variantPreview.receive(data)) {
      return;
    }
    const route = parsePreviewRoute(data, location.href);
    if (route && route !== location.pathname + location.search + location.hash) {
      // Reset queued renders before changing subscriptions so an old response cannot
      // repaint the previous mode after the source has changed.
      pushedHTML = undefined;
      clearFallback();
      activePull?.abort();
      history.replaceState(history.state, '', route);
      document.dispatchEvent(new Event('avb:preview-route'));
      void update();
      return;
    }
  }
  if (typeof data === 'object' && data !== null && 'type' in data && data['type'] === 'avb:patch-now') {
    // A connected Studio already renders accepted writes. Starting a second
    // render here competes for container CPU; Desktop still pulls immediately.
    requestUpdate();
  }
});
