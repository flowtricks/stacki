// The one indentation setting every CodeMirror editor in Stacki and Studio shares.
// A tab per level, shown as wide as the project's formatter says (two columns otherwise), and the Tab key puts a tab at the
// caret (with a selection it indents the selected lines, and Shift-Tab always
// outdents). Each setting is stated here rather than left to CodeMirror's or the
// react-codemirror basic setup's defaults, which could change between versions.

import { indentLess, indentMore, insertTab } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { CODE_INDENT_UNIT } from '../../shared/core/indent';
import { currentCodeTabWidth } from './codeFormat/codeTabWidth';
import type { CodeIndentStyle } from './codeIndentStyle';

// The path-only decision lives in codeIndentStyle.ts, which imports nothing; it is re-exported so existing callers keep this import.
export { codeIndentStyleFor, type CodeIndentStyle } from './codeIndentStyle';

/**
 * Tab width and indent unit: what shows, and what auto-indent inserts. The width is the open project's formatter's where
 * its config says (docs/formatting.md), read when the editor is made.
 */
export function codeIndentSettings(style: CodeIndentStyle = 'tabs'): readonly Extension[] {
  const width = currentCodeTabWidth();
  return [EditorState.tabSize.of(width), indentUnit.of(style === 'spaces' ? ' '.repeat(width) : CODE_INDENT_UNIT)];
}

/** The settings plus the Tab key, for an editor where Tab belongs to the code. */
export function codeIndentExtensions(style: CodeIndentStyle = 'tabs'): readonly Extension[] {
  const tabKey = style === 'spaces' ? { key: 'Tab', run: indentMore, shift: indentLess } : { key: 'Tab', run: insertTab, shift: indentLess };
  return [...codeIndentSettings(style), Prec.high(keymap.of([tabKey]))];
}
