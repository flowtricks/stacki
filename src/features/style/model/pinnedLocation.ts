// A pinned style location: the stylesheet or `<style>` tag every style write goes to while it
// is pinned, as the person moves between elements, classes and selectors.
//
// Without a pin, "Add custom styles in" follows the selection: the file that already holds the
// selector, else the open file's own tag (selectorHome.ts, newStyleTarget.ts). A pin replaces
// that automatic choice, and only that choice: the rule written is still the picked selector's,
// in the pinned place, and nothing else in the file is touched.
//
// A pin names a place, not a source key. Keys are not stable enough to hold one: a `<style>`
// tag's key carries its tree path, which moves when an element is inserted before it, and the
// same component's global styles are listed as `astro:<file>` while another file is open and as
// the open file's own tag when it is the open file. So a tag is held by its file and its position
// among that file's tags, and resolved back to whichever key stands for it now.
//
// A pin that cannot hold a style for the current selection never sends the write somewhere the
// person did not choose: the resolution says `not-here`, the automatic choice is used, and the
// panel says so on the location button. A pin whose file or tag no longer exists is let go
// (pinnedLocationGone).
//
// Everything here is pure: plain facts in, a decision out.

import { assert } from '../../../../shared/core/assert';

/** A pinned place. `label` is what the panel calls it, captured when it was pinned. */
export type PinnedLocation =
  /** A project stylesheet (`src/styles/global.css`). */
  | { readonly kind: 'stylesheet'; readonly path: string; readonly label: string }
  /** The global styles of a component file that is not the open file (`<style is:global>` in Button.astro). */
  | { readonly kind: 'component'; readonly path: string; readonly label: string }
  /** A `<style>` tag of the file that was open when it was pinned: its 0-based position among that file's tags. */
  | { readonly kind: 'tag'; readonly filePath: string; readonly position: number; readonly scope: TagScope; readonly label: string };

export type TagScope = 'global' | 'scoped';

/** One listed style source, as the decisions read it (EmbedSource, model/webflow.ts). */
export interface PinSourceFact {
  readonly key: string;
  /** Cascade order: a file's tags are listed in document order. */
  readonly order: number;
  readonly origin:
    | { readonly kind: 'file'; readonly path: string }
    | { readonly kind: 'node'; readonly filePath: string | undefined }
    | { readonly kind: 'astro'; readonly path: string };
  /** Present for a `<style>` tag of the open file. */
  readonly tagScope: TagScope | undefined;
}

/** What a pin means for the current selection. */
export type PinResolution =
  | { readonly kind: 'none' }
  /** Writes go to `key`, the source that stands for the pinned place now. */
  | { readonly kind: 'applies'; readonly key: string }
  /** The pin holds, but this selection's writes cannot go there; the automatic choice is used. */
  | { readonly kind: 'not-here'; readonly reason: PinMissReason };

export type PinMissReason =
  /** The pinned place does not reach this selection: a scoped tag of another file, or a place this page does not list. */
  | 'unreachable'
  /** The style context is a query written in another stylesheet: a rule in it goes into that block. */
  | 'query-elsewhere';

/**
 * The place a listed source stands for, to pin it. Undefined for a key that is not a listed
 * source (the virtual "Create <style>" entry, a group heading): there is nothing there to pin yet.
 */
export function pinnedLocationOf(key: string, label: string, sources: readonly PinSourceFact[]): PinnedLocation | undefined {
  const source = sources.find((candidate) => candidate.key === key);
  if (source === undefined) {
    return undefined;
  }
  const origin = source.origin;
  switch (origin.kind) {
    case 'file':
      return { kind: 'stylesheet', path: origin.path, label };
    case 'astro':
      return { kind: 'component', path: origin.path, label };
    case 'node': {
      if (origin.filePath === undefined) {
        return undefined;
      }
      const tags = tagsOf(origin.filePath, sources);
      const position = tags.findIndex((tag) => tag.key === key);
      assert(position >= 0, 'pinnedLocationOf: a tag of the open file is among its tags');
      return { kind: 'tag', filePath: origin.filePath, position, scope: source.tagScope ?? 'scoped', label };
    }
    default: {
      const exhaustive: never = origin;
      return exhaustive;
    }
  }
}

/**
 * Where a pin sends the current selection's writes. `contextSource` is the stylesheet the
 * current query context is listed from, when it is one (StyleContext.source); Base and the
 * breakpoints have none.
 */
export function resolvePinnedLocation(
  pin: PinnedLocation | undefined,
  input: { readonly sources: readonly PinSourceFact[]; readonly contextSource: string | undefined },
): PinResolution {
  if (pin === undefined) {
    return { kind: 'none' };
  }
  const key = pinnedSourceKey(pin, input.sources);
  if (key === undefined) {
    return { kind: 'not-here', reason: 'unreachable' };
  }
  // A query listed from a stylesheet is that stylesheet's block (editorModel.ts placedQueryTarget):
  // a rule for it goes there, so the pin cannot take it unless it is that stylesheet.
  if (input.contextSource !== undefined) {
    if (input.contextSource !== key) {
      return { kind: 'not-here', reason: 'query-elsewhere' };
    }
  }
  return { kind: 'applies', key };
}

/** The source the writes go to: the pinned one when the pin applies, else the automatic choice. */
export function pinnedWriteSource(resolution: PinResolution, automaticKey: string): string {
  switch (resolution.kind) {
    case 'applies':
      return resolution.key;
    case 'none':
    case 'not-here':
      return automaticKey;
    default: {
      const exhaustive: never = resolution;
      return exhaustive;
    }
  }
}

/** What exists in the project now, to tell a pin whose place is gone. */
export interface PinInventory {
  /** Every stylesheet of the project (style:listFiles); empty until the first list lands. */
  readonly stylesheetPaths: readonly string[];
  /** Every component file holding `<style is:global>` (style:listAstroStyles); empty until the first list lands. */
  readonly componentPaths: readonly string[];
  /** The open file and its `<style>` tags, read from the open file's model. */
  readonly openFile: { readonly path: string; readonly tagScopes: readonly TagScope[] } | undefined;
}

/**
 * Whether the pinned place no longer exists: its file was deleted or renamed away, or its tag was
 * removed. Only what can be seen is judged: a list that has not landed yet says nothing, and a
 * tag is judged only while its file is open, where its tags are read from the model itself.
 */
export function pinnedLocationGone(pin: PinnedLocation, inventory: PinInventory): boolean {
  switch (pin.kind) {
    case 'stylesheet':
      return listedAndMissing(inventory.stylesheetPaths, pin.path);
    case 'component': {
      const open = inventory.openFile;
      if (open !== undefined) {
        if (open.path === pin.path) {
          // Open, its global styles are its own `<style is:global>` tags.
          return !open.tagScopes.includes('global');
        }
      }
      return listedAndMissing(inventory.componentPaths, pin.path);
    }
    case 'tag': {
      const open = inventory.openFile;
      if (open === undefined) {
        return false;
      }
      if (open.path === pin.filePath) {
        return pin.position >= open.tagScopes.length;
      }
      return false;
    }
    default: {
      const exhaustive: never = pin;
      return exhaustive;
    }
  }
}

/** Whether two pins name the same place (the label is what it is called, not what it is). */
export function samePinnedLocation(left: PinnedLocation | undefined, right: PinnedLocation | undefined): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  switch (left.kind) {
    case 'stylesheet':
    case 'component':
      return right.kind === left.kind && right.path === left.path;
    case 'tag':
      return right.kind === 'tag' && right.filePath === left.filePath && right.position === left.position;
    default: {
      const exhaustive: never = left;
      return exhaustive;
    }
  }
}

// The key that stands for a pinned place among the listed sources, if one does.
function pinnedSourceKey(pin: PinnedLocation, sources: readonly PinSourceFact[]): string | undefined {
  switch (pin.kind) {
    case 'stylesheet':
      return sources.find((source) => source.origin.kind === 'file' && source.origin.path === pin.path)?.key;
    case 'component': {
      const listed = sources.find((source) => source.origin.kind === 'astro' && source.origin.path === pin.path);
      if (listed !== undefined) {
        return listed.key;
      }
      // The component is the open file: its global styles are its first `<style is:global>` tag.
      return tagsOf(pin.path, sources).find((tag) => tag.tagScope === 'global')?.key;
    }
    case 'tag': {
      const tags = tagsOf(pin.filePath, sources);
      if (tags.length > 0) {
        return tags[pin.position]?.key;
      }
      // Its file is not open. A global tag still styles every page that renders the file, and is
      // listed as that file's global styles; a scoped one styles its own file's markup only.
      if (pin.scope === 'global') {
        return sources.find((source) => source.origin.kind === 'astro' && source.origin.path === pin.filePath)?.key;
      }
      return undefined;
    }
    default: {
      const exhaustive: never = pin;
      return exhaustive;
    }
  }
}

// A file's `<style>` tags among the sources, in document order.
function tagsOf(filePath: string, sources: readonly PinSourceFact[]): PinSourceFact[] {
  return sources.filter((source) => source.origin.kind === 'node' && source.origin.filePath === filePath).sort((left, right) => left.order - right.order);
}

function listedAndMissing(paths: readonly string[], path: string): boolean {
  if (paths.length === 0) {
    return false;
  }
  return !paths.includes(path);
}
