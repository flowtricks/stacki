// What a `<style>` or `<script>` window holds while its text cannot be saved. A closing tag typed inside the block
// ends the block early, so the file would no longer parse and the save is refused. The window keeps the typed text
// instead, so it can be seen and deleted, and saving resumes as soon as the closing tag is gone.

import { useState } from 'react';
import { assert } from '../../../shared/core/assert';

export type RawBlockTag = 'style' | 'script';

/** Whether `text`, written inside a `<tag>` block, would end the block. By the parser's rule
 * (electron/parse/astroTemplate.ts): the first `</tag` closes it, with or without its `>`. */
export function closesRawBlock(tag: RawBlockTag, text: string): boolean {
  assert(tag.length > 0, 'closesRawBlock: a tag to look for');
  return text.toLowerCase().includes(`</${tag}`);
}

export interface RawBlockWindow {
  /** The block the window edits; undefined for a window on frontmatter or on a file. */
  readonly tag: RawBlockTag | undefined;
  /** Names the block across pages, so text held for one is never shown in another. */
  readonly key: string;
  /** The block's text as the page holds it. */
  readonly saved: string;
}

/** The text the window shows, and the change handler that saves only what the file can hold. */
export function useRawBlockDraft(
  target: RawBlockWindow,
  save: (text: string) => void,
  onHeld: (tag: RawBlockTag) => void,
): { readonly value: string; readonly change: (text: string) => void; readonly drop: () => void } {
  const [held, setHeld] = useState<{ readonly key: string; readonly text: string } | undefined>(undefined);
  const mine = held?.key === target.key ? held : undefined;
  const change = (text: string): void => {
    const { tag, key } = target;
    if (tag === undefined || !closesRawBlock(tag, text)) {
      setHeld(undefined);
      save(text);
      return;
    }
    // Said once, when the text first stops being saved, not on every keystroke after.
    if (mine === undefined) {
      onHeld(tag);
    }
    setHeld({ key, text });
  };
  return { value: mine?.text ?? target.saved, change, drop: () => setHeld(undefined) };
}
