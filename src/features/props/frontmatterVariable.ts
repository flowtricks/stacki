// The seam between a data picker's "Edit species in Frontmatter" and the page's
// Frontmatter settings. Two parts, so each side can change without the other:
//
// - The opener: one function the host registers (`registerFrontmatterVariableOpener`)
//   that brings the Frontmatter row up, which `openFrontmatterVariable(name)` calls.
//   Desktop registers one that selects the Frontmatter row in the Navigator.
// - The reveal: the variable the Frontmatter settings should scroll to and
//   highlight (`useFrontmatterReveal`), set by the opener and cleared by the panel
//   once it has shown it (`settleFrontmatterReveal`).
//
// Why a registry and not a prop: the data picker sits several components below
// the shell, inside fields both Desktop and Studio draw, and the Frontmatter
// manager (feat/frontmatter-manager) will replace the panel that reads the reveal.
// A typed module-level seam keeps both ends free of the props in between.

import { useSyncExternalStore } from 'react';
import { assert } from '../../../shared/core/assert';

/** A variable the Frontmatter settings are asked to show; `serial` tells two asks for the same name apart. */
export interface FrontmatterReveal {
  readonly name: string;
  readonly serial: number;
}

/** Brings the Frontmatter settings up for `name`; false when the host cannot (no page open). */
export type FrontmatterVariableOpener = (name: string) => boolean;

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
// Openers registered at once: one per mounted shell, and a test or a second window at most beside it.
const OPENERS_MAX = 4;

const openers: FrontmatterVariableOpener[] = [];
const listeners = new Set<() => void>();
let reveal: FrontmatterReveal | undefined;
let serial = 0;

/** Registers the opener; the latest registered is the one called. Returns the unregister. */
export function registerFrontmatterVariableOpener(opener: FrontmatterVariableOpener): () => void {
  assert(openers.length < OPENERS_MAX, 'registerFrontmatterVariableOpener: openers are unregistered when their host unmounts');
  openers.push(opener);
  return () => {
    const index = openers.lastIndexOf(opener);
    if (index !== -1) {
      openers.splice(index, 1);
    }
  };
}

/** Whether a host can open the Frontmatter settings, so the picker offers the row only where it works. */
export function canOpenFrontmatterVariable(): boolean {
  return openers.length > 0;
}

/** Opens the Frontmatter settings on `name`: the host brings the row up, and the settings are asked to reveal it. */
export function openFrontmatterVariable(name: string): boolean {
  assert(IDENTIFIER.test(name), 'openFrontmatterVariable: a variable name');
  const opener = openers[openers.length - 1];
  if (opener === undefined) {
    return false;
  }
  const opened = opener(name);
  if (opened) {
    serial += 1;
    reveal = { name, serial };
    notify();
  }
  return opened;
}

/** The variable the Frontmatter settings should show now, until they settle it. */
export function useFrontmatterReveal(): FrontmatterReveal | undefined {
  return useSyncExternalStore(subscribe, currentReveal, currentReveal);
}

/** The panel has shown this reveal; a later ask (a newer serial) stays. */
export function settleFrontmatterReveal(shown: FrontmatterReveal): void {
  if (reveal !== undefined && reveal.serial === shown.serial) {
    reveal = undefined;
    notify();
  }
}

function currentReveal(): FrontmatterReveal | undefined {
  return reveal;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}
