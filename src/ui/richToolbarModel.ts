// The pure half of the rich text toolbar (HtmlToolbar.tsx): which tools there are, the order they give up their place
// on the row in, how many fit, and how the rest are grouped in the More menu.
//
// Why a priority order and not a fixed short list: the same toolbar sits in a 260px list item dialog and a full width
// CMS editor. A narrow field keeps the essentials on its one row (Bold, Italic, Link) and a wide one shows more of
// them, but every tool is always either on the row or in the More menu, never neither and never both.
//
// Kept apart from the component so the arithmetic and the partition are tested without a browser.
import { assert } from '../../shared/core/assert';
import type { RichFeature } from './richTextFormat';

/** Every tool, most wanted first: the row keeps a prefix of this order and the More menu holds the rest. */
export const RICH_TOOLS = [
  'bold',
  'italic',
  'link',
  // Only where the field holds images (HtmlField `images`).
  'image',
  // Only in a Markdown body with GFM, which Astro turns on by default (HtmlField `markdown`).
  'table',
  // Only on a touch screen, where there is no ⌘Z (coarsePointer.ts); a keyboard's shortcuts do these everywhere else.
  'undo',
  'redo',
  'bulletList',
  'numberList',
  'taskList',
  'underline',
  'strike',
  'quote',
  'code',
  'superscript',
  'subscript',
  'footnote',
  'rule',
  // Only where the body is Markdown (HtmlField `body`): a fenced block with a language, and a raw HTML block where
  // the format holds HTML (richTextFormat.ts).
  'codeBlock',
  'htmlBlock',
  // Only where the body is MDX: inserts a project component and imports it.
  'component',
  'clear',
] as const;
export type RichTool = (typeof RICH_TOOLS)[number];

/** The More menu's groups, in the order a reader expects them; a group with no hidden tool is left out. */
export const RICH_TOOL_SECTIONS: readonly (readonly RichTool[])[] = [
  ['bold', 'italic', 'underline', 'strike', 'code', 'superscript', 'subscript'],
  ['link', 'image', 'table', 'footnote'],
  ['bulletList', 'numberList', 'taskList', 'quote', 'rule', 'codeBlock', 'htmlBlock', 'component'],
  ['clear'],
  ['undo', 'redo'],
];

/** GFM's tools: tables, task lists and footnotes, offered where the body reads GFM (MarkdownField.tsx). */
export const GFM_TOOLS: ReadonlySet<RichTool> = new Set(['table', 'taskList', 'footnote']);

/** The tools that write HTML into the body, which a format without HTML (Markdoc) cannot hold. */
const HTML_TOOLS: ReadonlySet<RichTool> = new Set(['underline', 'superscript', 'subscript', 'htmlBlock']);

/**
 * The tools this field offers: images only where it holds them, history only where no keyboard does it, and for a
 * Markdown body (`features`, richTextFormat.ts) the blocks its format can hold. A field with no `features` is an HTML
 * field: it has no Markdown block tools, and every inline mark is HTML it holds.
 */
export function richToolsFor(options: {
  readonly image: boolean;
  readonly history: boolean;
  readonly features?: ReadonlySet<RichFeature> | undefined;
  readonly gfm?: boolean;
}): readonly RichTool[] {
  const { features } = options;
  const tools = RICH_TOOLS.filter((tool) => {
    if (tool === 'image') {
      return options.image;
    }
    if (GFM_TOOLS.has(tool)) {
      return options.gfm === true;
    }
    if (tool === 'undo' || tool === 'redo') {
      return options.history;
    }
    if (tool === 'codeBlock') {
      return features?.has('codeBlock') === true;
    }
    if (tool === 'component') {
      return features?.has('component') === true;
    }
    if (features !== undefined && HTML_TOOLS.has(tool)) {
      return features.has('html');
    }
    return tool !== 'htmlBlock';
  });
  assert(tools.length > 0, 'richToolsFor: the toolbar has tools');
  assert(tools.length <= RICH_TOOLS.length, 'richToolsFor: no tool is offered twice');
  return tools;
}

export interface FitInput {
  /** How many tools there are to place. */
  readonly toolCount: number;
  /** One tool button's width; the More button is the same size. */
  readonly toolPx: number;
  /** The gap the row puts before each button. */
  readonly gapPx: number;
  /** The row's width left after the text style dropdown. */
  readonly roomPx: number;
}

/**
 * How many tools stay on the row. All of them when they fit with no More button; otherwise as many as fit beside the
 * More button, which then holds the rest. Never a negative count and never more than there are.
 */
export function fitCount(input: FitInput): number {
  assert(Number.isSafeInteger(input.toolCount), 'fitCount: a whole number of tools');
  assert(input.toolCount >= 0, 'fitCount: no negative tool count');
  assert(input.toolCount <= RICH_TOOLS.length, 'fitCount: at most every tool');
  assert(input.toolPx > 0, 'fitCount: a tool has a width');
  assert(input.gapPx >= 0, 'fitCount: no negative gap');
  const stepPx = input.toolPx + input.gapPx;
  // Half a pixel of slack: layout widths are fractional, and a row that fits by a rounding must not lose a tool.
  const roomPx = input.roomPx + 0.5;
  if (input.toolCount * stepPx <= roomPx) {
    return input.toolCount;
  }
  const beside = Math.floor((roomPx - stepPx) / stepPx);
  const count = Math.min(Math.max(beside, 0), input.toolCount - 1);
  assert(count < input.toolCount, 'fitCount: a row that overflows hides at least one tool');
  assert(count * stepPx + stepPx <= Math.max(roomPx, stepPx), 'fitCount: the kept tools and the More button fit');
  return count;
}

export interface ToolSplit {
  readonly inline: readonly RichTool[];
  /** The More menu's rows, grouped (RICH_TOOL_SECTIONS); empty when everything is on the row. */
  readonly sections: readonly (readonly RichTool[])[];
}

/** The first `count` tools on the row, the rest in the More menu's groups. */
export function splitTools(tools: readonly RichTool[], count: number): ToolSplit {
  assert(Number.isSafeInteger(count), 'splitTools: a whole number kept');
  assert(count >= 0, 'splitTools: no negative count');
  assert(count <= tools.length, 'splitTools: no more kept than there are');
  const inline = tools.slice(0, count);
  const hidden = new Set(tools.slice(count));
  const sections = RICH_TOOL_SECTIONS.map((section) => section.filter((tool) => hidden.has(tool))).filter((section) => section.length > 0);
  const shown = sections.reduce((total, section) => total + section.length, 0);
  // Every tool is in exactly one place: a section list that missed one would lose it from the toolbar entirely.
  assert(shown === hidden.size, 'splitTools: every hidden tool is in the More menu');
  assert(inline.length + shown === tools.length, 'splitTools: every tool is on the row or in the menu');
  return { inline, sections };
}
