import { useEffect, useState } from 'react';
import { assert } from '../../shared/core/assert';

// "Choose a component" requests, from the Frontmatter manager's Switch component… to the Components panel.
//
// The row that asks sits in the props panel (Desktop) or the page settings (Studio); the panel that answers lives in a
// different branch of the tree, so the request travels through this module, as an asset pick does (assetPick.ts).
// Two parties listen: the app shell, which opens the Components panel and goes back afterwards, and the panel, which
// shows the request and answers it. Only one request is open at a time; a new one replaces the last.

export interface ComponentRequest {
  /** The binding being switched, named in the panel's prompt. */
  readonly name: string;
  /** The project-relative file of the component in use now, marked in the panel. */
  readonly current: string;
  /** The chosen component's project-relative file. */
  readonly onPick: (file: string) => void;
}

/** How a request ended: a pick, the panel's Cancel, or the panel closed under it (the person went elsewhere). */
export type ComponentPickEnd = 'picked' | 'cancelled' | 'left';

export type ComponentPickEvent = { readonly kind: 'open'; readonly request: ComponentRequest } | { readonly kind: 'end'; readonly how: ComponentPickEnd };

type ComponentListener = (event: ComponentPickEvent) => void;

/** The shell and the panel, in each window; a few more for a test. More is a leak. */
const LISTENERS_MAX = 8;

const listeners = new Set<ComponentListener>();
let pending: ComponentRequest | undefined = undefined;

/** Subscribes to requests and their ends. Returns an unsubscribe. */
export function onComponentRequest(listener: ComponentListener): () => void {
  listeners.add(listener);
  assert(listeners.size <= LISTENERS_MAX, 'componentPick: listener bound exceeded');
  return () => {
    listeners.delete(listener);
  };
}

/** Opens the Components panel to choose a component for `request`. */
export function requestComponent(request: ComponentRequest): void {
  assert(request.current.length > 0, 'componentPick: a switch names the component in use');
  pending = request;
  emit({ kind: 'open', request });
}

export function getPendingComponent(): ComponentRequest | undefined {
  return pending;
}

/** Answers the open request with `file` and ends it. Nothing open: nothing to answer. */
export function answerComponentRequest(file: string): void {
  const request = pending;
  if (request === undefined) {
    return;
  }
  assert(file.length > 0, 'componentPick: a pick names a file');
  pending = undefined;
  emit({ kind: 'end', how: 'picked' });
  request.onPick(file);
}

/** Ends the open request without a pick. Nothing open: nothing to end. */
export function endComponentRequest(how: Exclude<ComponentPickEnd, 'picked'>): void {
  if (pending === undefined) {
    return;
  }
  pending = undefined;
  emit({ kind: 'end', how });
}

/** What a pick event does to the host's panel: open Components, go back to `tab`, or stay where the person went. */
export type ComponentPickTab<T> = { readonly kind: 'open' } | { readonly kind: 'restore'; readonly tab: T } | { readonly kind: 'stay' };

/** Desktop's left panel and Studio's sidebar both answer a pick event the same way, through this. */
export function componentPickTab<T>(event: ComponentPickEvent, tabBefore: T): ComponentPickTab<T> {
  switch (event.kind) {
    case 'open':
      assert(event.request.current.length > 0, 'componentPick: a switch names the component in use');
      return { kind: 'open' };
    case 'end':
      switch (event.how) {
        case 'picked':
        case 'cancelled':
          return { kind: 'restore', tab: tabBefore };
        case 'left':
          return { kind: 'stay' };
        default: {
          const exhaustive: never = event.how;
          return exhaustive;
        }
      }
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

/**
 * A host's panel follows pick events: an open request shows `components` and remembers what was showing; a pick or a
 * Cancel shows that again, unless the person has already moved on from `components`. Returns an unsubscribe. Desktop's
 * left panel and Studio's sidebar each call this with their own panel state.
 */
export function followComponentPicks<T>(components: T, setPanel: (update: (current: T) => T) => void): () => void {
  // Boxed, because what was showing may itself be undefined (no panel open), which is not the same as not knowing.
  let before: { readonly panel: T } | undefined = undefined;
  return onComponentRequest((event) => {
    const next = componentPickTab(event, before);
    switch (next.kind) {
      case 'open':
        setPanel((current) => {
          before = { panel: current };
          return components;
        });
        return;
      case 'restore': {
        const remembered = next.tab;
        before = undefined;
        // An end always follows an open, which remembered what was showing.
        assert(remembered !== undefined, 'componentPick: an end follows an open');
        setPanel((current) => (current === components ? remembered.panel : current));
        return;
      }
      case 'stay':
        return;
      default: {
        const exhaustive: never = next;
        return exhaustive;
      }
    }
  });
}

function emit(event: ComponentPickEvent): void {
  for (const listener of [...listeners]) {
    listener(event);
  }
}

/** The name the open request replaces, while one is open; undefined otherwise. Redraws as requests open and end. */
export function usePickedComponentName(): string | undefined {
  const [name, setName] = useState<string | undefined>(() => pending?.name);
  useEffect(() => {
    setName(pending?.name);
    return onComponentRequest((event) => setName(event.kind === 'open' ? event.request.name : undefined));
  }, []);
  return name;
}
