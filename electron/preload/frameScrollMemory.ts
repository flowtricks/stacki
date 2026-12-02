// Where the page was scrolled, kept across the error page that replaced it (docs/canvas-recovery.md).
//
// A page that stops compiling is answered with the dev server's error screen; when the mistake is fixed the canvas
// loads the real page again as a new document, and a new document starts at the top. The person was looking at the
// middle of a long page when the edit went wrong, and is put back at its top when it comes right. So a healthy design
// frame remembers its scroll per route, and the next healthy document of the route restores it, but only when an error
// screen stood between the two: an ordinary reload, or coming back to a page later, starts where it always did.
//
// The error screen is recognised by its status (the navigation entry's `responseStatus`), the one thing the dev server
// does not change between Astro and Vite versions. It stores nothing of its own scroll, only that it was shown.
// Storage is the frame's own origin's session storage, which every document of the route in this window shares; a
// storage that throws (blocked, full, private mode) means nothing is remembered and nothing breaks.
export const SCROLL_MEMORY_LIMITS = {
  /** Animation frames spent putting the page back: the page may not be tall enough yet while images and fonts load. */
  restoreFramesMax: 60,
  /** The longest a restore waits for the frame to be shown at all, from its first try. */
  restoreWaitMsMax: 10_000,
  /** CSS pixels the page may be off the remembered position and still count as restored. */
  restoreTolerancePx: 2,
  /** Characters of the route kept in a storage key. */
  routeCharsMax: 512,
} as const satisfies Record<string, number>;

const SCROLL_PREFIX = 'avb:scroll:';
const ERROR_SHOWN_PREFIX = 'avb:error-shown:';
// The component canvas (useDesktopComponentCanvas.ts) replaces the page with its own document and, on Close canvas,
// loads the page again as a new one. As the canvas opens, the page sets its route and scroll aside (one slot: a canvas
// opened from a canvas keeps the first page's); as it closes back to the page, the canvas document turns that into a
// restore for the page's next document. A canvas left another way (the Pages panel) never asks, so a later visit
// starts at the top as always.
const RETURN_STASH_KEY = 'avb:return-stash';
const RESTORE_PREFIX = 'avb:restore:';
export const SCROLL_RETURN_MESSAGE = { stash: 'avb:scroll-stash', restore: 'avb:scroll-return' } as const;

interface RememberedScroll {
  readonly x: number;
  readonly y: number;
}

/** Starts remembering this frame's scroll, and restores it when an error screen was shown for this route just before. */
export function rememberScrollAcrossRecovery(): void {
  if (!location.hash.includes('avb-design')) {
    return;
  }
  const route = location.pathname.slice(0, SCROLL_MEMORY_LIMITS.routeCharsMax);
  answerScrollReturn(route);
  if (documentFailed()) {
    // The error screen keeps its own scroll to itself: it would overwrite the page's.
    store(ERROR_SHOWN_PREFIX + route, '1');
    return;
  }
  const remembered = takeReturnScroll(route) ?? takeRememberedScroll(route);
  let queued = false;
  window.addEventListener(
    'scroll',
    () => {
      if (queued) {
        return;
      }
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        store(SCROLL_PREFIX + route, JSON.stringify({ x: window.scrollX, y: window.scrollY }));
      });
    },
    { passive: true },
  );
  if (remembered !== undefined) {
    restoreScroll(remembered);
  }
}

// The editor's word as a canvas opens over this page (stash) or closes back to the page it came from (restore).
function answerScrollReturn(route: string): void {
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent) {
      return;
    }
    const data = event.data;
    if (typeof data !== 'object' || data === null || !('type' in data)) {
      return;
    }
    if (data.type === SCROLL_RETURN_MESSAGE.stash) {
      store(RETURN_STASH_KEY, JSON.stringify({ route, x: window.scrollX, y: window.scrollY }));
    } else if (data.type === SCROLL_RETURN_MESSAGE.restore) {
      const stashed = load(RETURN_STASH_KEY);
      remove(RETURN_STASH_KEY);
      const parsed = stashed === undefined ? undefined : parseScroll(stashed);
      const stashedRoute = stashed === undefined ? undefined : routeOf(stashed);
      if (parsed !== undefined && stashedRoute !== undefined) {
        store(RESTORE_PREFIX + stashedRoute, JSON.stringify(parsed));
        restoreAfterPatch(stashedRoute);
      }
    }
  });
}

// The canvas may close to its page in the same document, patched in place (morphClient.ts) rather than loaded anew:
// then the page is back when the patch lands, and its scroll is put back there. Once, and only for the page's route.
function restoreAfterPatch(route: string): void {
  document.addEventListener(
    'avb:morphed',
    () => {
      if (location.pathname.slice(0, SCROLL_MEMORY_LIMITS.routeCharsMax) !== route) {
        return;
      }
      const remembered = takeReturnScroll(route);
      if (remembered !== undefined) {
        restoreScroll(remembered);
      }
    },
    { once: true },
  );
}

// The scroll the canvas set aside for this route as it closed back to it; spent either way.
function takeReturnScroll(route: string): RememberedScroll | undefined {
  const saved = load(RESTORE_PREFIX + route);
  if (saved === undefined) {
    return undefined;
  }
  remove(RESTORE_PREFIX + route);
  return parseScroll(saved);
}

function routeOf(text: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || !('route' in parsed) || typeof parsed.route !== 'string') {
      return undefined;
    }
    return parsed.route.length <= SCROLL_MEMORY_LIMITS.routeCharsMax ? parsed.route : undefined;
  } catch {
    return undefined;
  }
}

function documentFailed(): boolean {
  const entry = performance.getEntriesByType('navigation')[0];
  if (entry === undefined || !('responseStatus' in entry)) {
    return false;
  }
  const status = entry.responseStatus;
  return typeof status === 'number' && status >= 500;
}

// The scroll the last healthy document left, when an error screen was shown since; the flag is spent either way.
function takeRememberedScroll(route: string): RememberedScroll | undefined {
  const shown = load(ERROR_SHOWN_PREFIX + route);
  if (shown === undefined) {
    return undefined;
  }
  remove(ERROR_SHOWN_PREFIX + route);
  const saved = load(SCROLL_PREFIX + route);
  return saved === undefined ? undefined : parseScroll(saved);
}

function parseScroll(saved: string): RememberedScroll | undefined {
  try {
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== 'object' || parsed === null || !('x' in parsed) || !('y' in parsed)) {
      return undefined;
    }
    const { x, y } = parsed;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
      return undefined;
    }
    return { x: Math.max(0, x), y: Math.max(0, y) };
  } catch {
    return undefined;
  }
}

// Puts the page back, a frame at a time, and holds it there for restoreFramesMax frames: the page may not be tall enough
// yet while images and fonts load, and the page's own patch or the editor's first reports can move it once more just
// after. A target past the page's end is held at the end. A wheel, touch, key or press from the person ends it.
function restoreScroll(target: RememberedScroll): void {
  let frames = 0;
  let ended = false;
  const end = (): void => {
    ended = true;
  };
  for (const name of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    window.addEventListener(name, end, { once: true, passive: true });
  }
  const started = performance.now();
  const step = (): void => {
    if (ended || performance.now() - started > SCROLL_MEMORY_LIMITS.restoreWaitMsMax) {
      return;
    }
    // A frame the canvas has not shown yet (it is swapped in once loaded) has no viewport to scroll: wait for one, and
    // count only the frames that could scroll.
    if (window.innerHeight === 0) {
      requestAnimationFrame(step);
      return;
    }
    frames += 1;
    if (frames > SCROLL_MEMORY_LIMITS.restoreFramesMax) {
      return;
    }
    const scroller = document.scrollingElement ?? document.documentElement;
    const top = Math.min(target.y, Math.max(0, scroller.scrollHeight - window.innerHeight));
    if (Math.abs(window.scrollY - top) > SCROLL_MEMORY_LIMITS.restoreTolerancePx) {
      window.scrollTo({ left: target.x, top, behavior: 'instant' });
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function store(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Nothing is remembered; the page still works.
  }
}

function load(key: string): string | undefined {
  try {
    return sessionStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

function remove(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing to forget.
  }
}
