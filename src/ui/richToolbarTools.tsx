// What each rich text tool is: its name, its key, its icon, whether it applies where the caret is, and what pressing it
// does. The row's buttons and the More menu's rows are drawn from the same entry, so a tool reads and acts the same
// wherever it sits.
import type { ReactNode } from 'react';
import type { MessageKey } from '../lib/i18n/localeContext';
import type { FormatState, Mark, RichTextAction } from './richTextCommands';
import type { RichTool } from './richToolbarModel';
import {
  BoldIcon,
  BulletListIcon,
  ClearFormatIcon,
  CodeBlockIcon,
  ComponentToolIcon,
  HtmlBlockIcon,
  FootnoteIcon,
  ImageToolIcon,
  InlineCodeIcon,
  ItalicIcon,
  LinkIcon,
  NumberListIcon,
  QuoteIcon,
  RedoIcon,
  RuleIcon,
  StrikeIcon,
  SubscriptIcon,
  SuperscriptIcon,
  TableToolIcon,
  TaskListIcon,
  UnderlineIcon,
  UndoIcon,
} from './richTextIcons';

/** The platform's modifier as tooltips write it. */
export const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

export interface RichToolSpec {
  readonly label: MessageKey;
  /** The key that does the same, for the tooltip; empty where there is none. */
  readonly keys: string;
  readonly icon: ReactNode;
  /** Whether the tool is on where the caret is; undefined for a tool that only acts (a divider, Undo). */
  readonly pressed: (format: FormatState) => boolean | undefined;
  /** The editor action, or a tool the field carries out itself (its image picker, GFM's table, task list and footnote, its component menu). */
  readonly action: RichTextAction | FieldTool;
}

/** The tools the field carries out itself rather than the editor's command set. */
export type FieldTool = 'image' | 'table' | 'taskList' | 'footnote' | 'component';

const ICON_PX = 14;
const never = (): undefined => undefined;

/** One entry per tool; the record's type makes a tool without an entry a compile error. */
export const RICH_TOOL_SPECS: { readonly [tool in RichTool]: RichToolSpec } = {
  bold: markSpec('bold', 'ui.htmlToolbar.bold', `${MOD}B`, <BoldIcon size={ICON_PX} />),
  italic: markSpec('italic', 'ui.htmlToolbar.italic', `${MOD}I`, <ItalicIcon size={ICON_PX} />),
  underline: markSpec('underline', 'ui.htmlToolbar.underline', `${MOD}U`, <UnderlineIcon size={ICON_PX} />),
  strike: markSpec('strike', 'ui.htmlToolbar.strikethrough', `${MOD}⇧X`, <StrikeIcon size={ICON_PX} />),
  code: markSpec('code', 'ui.htmlToolbar.inlineCode', `${MOD}E`, <InlineCodeIcon size={ICON_PX} />),
  superscript: markSpec('superscript', 'ui.htmlToolbar.superscript', `${MOD}.`, <SuperscriptIcon size={ICON_PX} />),
  subscript: markSpec('subscript', 'ui.htmlToolbar.subscript', `${MOD},`, <SubscriptIcon size={ICON_PX} />),
  link: {
    label: 'ui.htmlToolbar.link',
    keys: `${MOD}K`,
    icon: <LinkIcon size={ICON_PX} />,
    pressed: (format) => format.link !== undefined,
    action: { kind: 'link' },
  },
  image: { label: 'ui.htmlField.image', keys: '', icon: <ImageToolIcon size={ICON_PX} />, pressed: never, action: 'image' },
  table: { label: 'ui.htmlToolbar.table', keys: '', icon: <TableToolIcon size={ICON_PX} />, pressed: never, action: 'table' },
  taskList: { label: 'ui.htmlToolbar.taskList', keys: '- [ ]', icon: <TaskListIcon size={ICON_PX} />, pressed: never, action: 'taskList' },
  footnote: { label: 'ui.htmlToolbar.footnote', keys: '[^1]', icon: <FootnoteIcon size={ICON_PX} />, pressed: never, action: 'footnote' },
  bulletList: {
    label: 'ui.htmlToolbar.bulletedList',
    keys: `${MOD}⇧8`,
    icon: <BulletListIcon size={ICON_PX} />,
    pressed: (format) => format.list === 'ul',
    action: { kind: 'list', list: 'ul' },
  },
  numberList: {
    label: 'ui.htmlToolbar.numberedList',
    keys: `${MOD}⇧7`,
    icon: <NumberListIcon size={ICON_PX} />,
    pressed: (format) => format.list === 'ol',
    action: { kind: 'list', list: 'ol' },
  },
  quote: {
    label: 'ui.htmlToolbar.quote',
    keys: `${MOD}⇧9`,
    icon: <QuoteIcon size={ICON_PX} />,
    pressed: (format) => format.block === 'blockquote',
    action: { kind: 'block', block: 'blockquote' },
  },
  rule: { label: 'ui.htmlToolbar.divider', keys: '---', icon: <RuleIcon size={ICON_PX} />, pressed: never, action: { kind: 'rule' } },
  codeBlock: {
    label: 'ui.htmlToolbar.codeBlock',
    keys: '```',
    icon: <CodeBlockIcon size={ICON_PX} />,
    pressed: (format) => format.block === 'pre',
    action: { kind: 'block', block: 'pre' },
  },
  component: { label: 'ui.richMdx.insert', keys: '', icon: <ComponentToolIcon size={ICON_PX} />, pressed: never, action: 'component' },
  htmlBlock: { label: 'ui.htmlToolbar.htmlBlock', keys: '', icon: <HtmlBlockIcon size={ICON_PX} />, pressed: never, action: { kind: 'htmlBlock' } },
  clear: { label: 'ui.htmlToolbar.clearFormatting', keys: `${MOD}\\`, icon: <ClearFormatIcon size={ICON_PX} />, pressed: never, action: { kind: 'clear' } },
  undo: { label: 'ui.htmlToolbar.undo', keys: `${MOD}Z`, icon: <UndoIcon size={ICON_PX} />, pressed: never, action: { kind: 'history', step: 'undo' } },
  redo: { label: 'ui.htmlToolbar.redo', keys: `${MOD}⇧Z`, icon: <RedoIcon size={ICON_PX} />, pressed: never, action: { kind: 'history', step: 'redo' } },
};

function markSpec(mark: Mark, label: MessageKey, keys: string, icon: ReactNode): RichToolSpec {
  return { label, keys, icon, pressed: (format) => format.marks.has(mark), action: { kind: 'mark', mark } };
}

/** The tool's name where it is drawn: Link reads Edit link while the caret is in one. */
export function richToolLabel(tool: RichTool, format: FormatState): MessageKey {
  if (tool === 'link') {
    return format.link === undefined ? 'ui.htmlToolbar.link' : 'ui.htmlLink.edit';
  }
  return RICH_TOOL_SPECS[tool].label;
}
