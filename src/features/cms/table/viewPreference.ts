// Whether a collection shows as its list beside one item's fields, or as a
// table of every item. The choice is the viewer's own, kept in this browser
// (Desktop's window, or the device Studio runs on), so a client on a phone
// and a designer at a desk each keep theirs; it is not a project setting and
// has no Settings entry. Every view open at once follows one choice.
import { useSyncExternalStore } from 'react';
import { assert } from '../../../../shared/core/assert';

export type CmsItemsView = 'list' | 'table';

const STORAGE_KEY = 'stacki:cms-items-view';
// The panel's views and any open table subscribe; more is a leak.
const LISTENERS_MAX = 64;
const listeners = new Set<() => void>();
let current: CmsItemsView | undefined;

export function readItemsView(stored: unknown): CmsItemsView {
  return stored === 'table' ? 'table' : 'list';
}

function snapshot(): CmsItemsView {
  if (current === undefined) {
    current = readItemsView(storedText());
  }
  return current;
}

function storedText(): string | undefined {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? undefined;
  } catch {
    // Blocked storage (a private window): the list, until the person chooses.
    return undefined;
  }
}

export function setItemsView(view: CmsItemsView): void {
  current = view;
  try {
    localStorage.setItem(STORAGE_KEY, view);
  } catch {
    // Blocked storage: the choice lasts while the window is open.
  }
  for (const listener of listeners) {
    listener();
  }
  assert(snapshot() === view, 'setItemsView: the choice is current at once');
}

function subscribe(listener: () => void): () => void {
  assert(listeners.size < LISTENERS_MAX, 'useItemsView: listeners are bounded');
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useItemsView(): CmsItemsView {
  return useSyncExternalStore(subscribe, snapshot, () => 'list');
}
