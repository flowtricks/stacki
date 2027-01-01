import { useEffect } from 'react';
import type { KeyPress } from '../../../shared/properties/keyPress';
import { siblingStepOfPress } from '../../editor/siblingShortcuts';
import { wrapTagOfPress } from '../../editor/wrapShortcuts';
import type { useDefaultsCanvas } from './useDefaultsCanvas';

// The owned root is the editing boundary, not an instance that can be removed, duplicated or wrapped.
// Capture before the ordinary editor shortcuts; text fields keep their normal editing keys.
export function useDefaultsKeyboard(
  canvas: ReturnType<typeof useDefaultsCanvas>,
  selection: { readonly selected: string | undefined; readonly root: string | undefined },
): void {
  useEffect(() => {
    if (canvas.state.kind === 'idle') {
      return;
    }
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      if (document.querySelector('[role="dialog"], dialog[open], [role="menu"], [role="listbox"]')) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        void canvas.run('done');
        return;
      }
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable=true], .cm-editor')) {
        return;
      }
      if (selection.root === undefined || selection.selected !== selection.root) {
        return;
      }
      if (isRootStructureKey(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [canvas, selection]);
}

/**
 * Whether a key would take the root out of its place: Delete or Backspace removes it, ⌘D duplicates it, ⌘X cuts it,
 * ⌘⌥G / ⌘⌥A wrap it in a new element (src/editor/wrapShortcuts.ts) and ⌘[ / ⌘] move it. The element menu refuses each of these on
 * the root (ElementContextMenu.tsx), so the keys must too.
 */
export function isRootStructureKey(press: KeyPress): boolean {
  if (press.key === 'Delete' || press.key === 'Backspace') {
    return true;
  }
  // Before the letter test below: macOS Option types "©" and "å", so a wrap chord is named by its physical key.
  if (wrapTagOfPress(press) !== undefined) {
    return true;
  }
  if (siblingStepOfPress(press) !== undefined) {
    return true;
  }
  return (press.metaKey || press.ctrlKey) && ['d', 'x'].includes(press.key.toLowerCase());
}
