// What the inline rich text field's keys and bubble tools do (InlineHtmlField.tsx), apart from the DOM so the rules are
// tested on their own: every tool is one of the full editor's own actions (richTextCommands.ts), and every key that
// would make a block in the full editor (a heading, a list, a quote, a rule) does nothing here.
import { assert } from '../../shared/core/assert';
import { shortcutAction, type RichTextAction } from './richTextCommands';

/** The tools the bubble offers: the marks valid in every inline host, a link, and clearing them. */
export type InlineTool = 'bold' | 'italic' | 'link' | 'underline' | 'strike' | 'code' | 'superscript' | 'subscript' | 'clear';

/** A key press, as much of it as the field reads. */
export interface InlineKeyPress {
  readonly key: string;
  readonly code: string;
  /** ⌘ on a Mac, Ctrl elsewhere. */
  readonly mod: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}

/** What a key does: break the line, nothing, the browser's own (typing, ⌘B, ⌘I, ⌘U, ⌘Z), or a tool. */
export type InlineKeyAction = 'break' | 'ignore' | 'browser' | InlineTool;

/** What a tool does: one of the full editor's own actions, so a mark is made the same way in both. */
export function toolAction(tool: InlineTool): Exclude<RichTextAction, { readonly kind: 'block' | 'list' | 'rule' | 'htmlBlock' | 'history' }> {
  switch (tool) {
    case 'link':
      return { kind: 'link' };
    case 'clear':
      return { kind: 'clear' };
    case 'bold':
    case 'italic':
    case 'underline':
    case 'strike':
    case 'code':
    case 'superscript':
    case 'subscript':
      return { kind: 'mark', mark: tool };
    default: {
      const exhaustive: never = tool;
      return exhaustive;
    }
  }
}

/**
 * What a key does in the field. Enter starts nothing; ⇧Enter breaks the line; the marks' shortcuts (⌘B, ⌘I, ⌘U are
 * the browser's own) and ⌘K act; a shortcut that would make a block (a heading, a list, a quote) is swallowed.
 */
export function inlineKeyAction(press: InlineKeyPress): InlineKeyAction {
  assert(press.key.length > 0, 'inlineKeyAction: a key press names its key');
  if (press.key === 'Enter') {
    return press.shift && !press.mod && !press.alt ? 'break' : 'ignore';
  }
  const action = shortcutAction(press);
  if (action === undefined) {
    return 'browser';
  }
  switch (action.kind) {
    case 'mark':
      return action.mark;
    case 'link':
      return 'link';
    case 'clear':
      return 'clear';
    case 'history':
      return 'browser';
    case 'block':
    case 'list':
    case 'rule':
    case 'htmlBlock':
      return 'ignore';
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}
