import type { ComponentType, ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import type { IconProps } from '../../ui/IconBase';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowsShow,
  block,
  close,
  columnsThreeWide,
  crop,
  cursorClick,
  downsize,
  eyeOff,
  gridBox,
  kanbanView,
  layoutGridTwo,
  minimize,
  mouseScrollDown,
  placeholder,
  sectionRows,
  spacer,
  square,
  squarePlaceholder,
} from '../../ui/central/centralGeometry';

// One icon per value for the keyword properties whose Style panel control named its values in words
// (display's bar, pointer-events' bar, object-fit's list, overflow's Auto, outline-style's None). The panel's menu rows, the bar's segments where they draw an
// icon, and the code editor's value chip all read this table, so a value is drawn the same wherever
// it appears and `display: none` never looks like `display: flex`. Every glyph is a Central v1.35
// drawing (docs/central-icons.md); the Figma set of each is noted in centralGeometry.tsx.
//
// The inline display values have no "inline" drawing in Central, so each borrows a glyph that differs
// from its block-level sibling: inline-flex is columns in one box where flex is free-standing columns,
// inline-grid is the four-cell grid where grid is the nine-cell one, inline-block is one plain box. The
// tooltip names each value in words, so the glyph only has to be told apart, never read alone.

type Glyph = ComponentType<IconProps & { readonly title?: string }>;

interface KeywordIcon {
  readonly glyph: Glyph;
  readonly nameKey: MessageKey;
}

const BlockGlyph = centralIcon(sectionRows);
const FlexGlyph = centralIcon(kanbanView);
const GridGlyph = centralIcon(gridBox);
const InlineGlyph = centralIcon(spacer);
const InlineBlockGlyph = centralIcon(square);
const InlineFlexGlyph = centralIcon(columnsThreeWide);
const InlineGridGlyph = centralIcon(layoutGridTwo);
const HiddenGlyph = centralIcon(eyeOff);
const ContentsGlyph = centralIcon(placeholder);
const ClickableGlyph = centralIcon(cursorClick);
const PassThroughGlyph = centralIcon(block);
const StretchGlyph = centralIcon(arrowsShow);
const FitInsideGlyph = centralIcon(minimize);
const CoverGlyph = centralIcon(crop);
const OriginalSizeGlyph = centralIcon(squarePlaceholder);
const ShrinkGlyph = centralIcon(downsize);
const ScrollWhenNeededGlyph = centralIcon(mouseScrollDown);
const NoOutlineGlyph = centralIcon(close);

/** The icon of each `display` keyword the panel offers. */
export const DISPLAY_ICONS = {
  block: { glyph: BlockGlyph, nameKey: 'style.keywordIcons.displayBlock' },
  flex: { glyph: FlexGlyph, nameKey: 'style.keywordIcons.displayFlex' },
  grid: { glyph: GridGlyph, nameKey: 'style.keywordIcons.displayGrid' },
  'inline-block': { glyph: InlineBlockGlyph, nameKey: 'style.keywordIcons.displayInlineBlock' },
  'inline-flex': { glyph: InlineFlexGlyph, nameKey: 'style.keywordIcons.displayInlineFlex' },
  'inline-grid': { glyph: InlineGridGlyph, nameKey: 'style.keywordIcons.displayInlineGrid' },
  inline: { glyph: InlineGlyph, nameKey: 'style.keywordIcons.displayInline' },
  none: { glyph: HiddenGlyph, nameKey: 'style.keywordIcons.displayNone' },
  contents: { glyph: ContentsGlyph, nameKey: 'style.keywordIcons.displayContents' },
} as const satisfies Record<string, KeywordIcon>;

/** The icon of each `pointer-events` keyword the panel offers. */
export const POINTER_EVENTS_ICONS = {
  auto: { glyph: ClickableGlyph, nameKey: 'style.keywordIcons.pointerEventsAuto' },
  none: { glyph: PassThroughGlyph, nameKey: 'style.keywordIcons.pointerEventsNone' },
} as const satisfies Record<string, KeywordIcon>;

/** The icon of each `object-fit` keyword the panel offers. */
export const OBJECT_FIT_ICONS = {
  fill: { glyph: StretchGlyph, nameKey: 'style.keywordIcons.objectFitFill' },
  contain: { glyph: FitInsideGlyph, nameKey: 'style.keywordIcons.objectFitContain' },
  cover: { glyph: CoverGlyph, nameKey: 'style.keywordIcons.objectFitCover' },
  none: { glyph: OriginalSizeGlyph, nameKey: 'style.keywordIcons.objectFitNone' },
  'scale-down': { glyph: ShrinkGlyph, nameKey: 'style.keywordIcons.objectFitScaleDown' },
} as const satisfies Record<string, KeywordIcon>;

// overflow's other values (visible, hidden, clip, scroll) keep the bar's own icons in SizeSection.tsx;
// only Auto was a word, so only Auto is drawn here. overflow-x and overflow-y offer the same values.
/** The icon of `overflow: auto`, the one overflow keyword the panel's bar named in words. */
export const OVERFLOW_ICONS = {
  auto: { glyph: ScrollWhenNeededGlyph, nameKey: 'style.keywordIcons.overflowAuto' },
} as const satisfies Record<string, KeywordIcon>;

// outline-style's line styles are drawn as lines (EffectsKit.tsx); None was a typed cross.
/** The icon of `outline-style: none`. */
export const OUTLINE_STYLE_ICONS = {
  none: { glyph: NoOutlineGlyph, nameKey: 'style.keywordIcons.outlineStyleNone' },
} as const satisfies Record<string, KeywordIcon>;

/** Every property this table draws, and its values' icons. */
export const KEYWORD_ICONS: Readonly<Record<string, Readonly<Record<string, KeywordIcon>>>> = {
  display: DISPLAY_ICONS,
  'pointer-events': POINTER_EVENTS_ICONS,
  'object-fit': OBJECT_FIT_ICONS,
  overflow: OVERFLOW_ICONS,
  'overflow-x': OVERFLOW_ICONS,
  'overflow-y': OVERFLOW_ICONS,
  'outline-style': OUTLINE_STYLE_ICONS,
};

function iconOf(property: string, value: string): KeywordIcon | undefined {
  const table = KEYWORD_ICONS[property];
  if (table === undefined) {
    return undefined;
  }
  const lower = value.trim().toLowerCase();
  // An own property only: a value spelt like an Object method is no keyword.
  return Object.hasOwn(table, lower) ? table[lower] : undefined;
}

/** The drawing for `value` of `property`, or undefined for a value this table does not draw. */
export function keywordIcon(property: string, value: string): ReactNode {
  const icon = iconOf(property, value);
  if (icon === undefined) {
    return undefined;
  }
  const Glyph = icon.glyph;
  return <Glyph />;
}

/** The value's name in plain words ("Hidden" for display: none), or undefined when the table has none. */
export function keywordValueName(property: string, value: string, translate: Translator): string | undefined {
  const icon = iconOf(property, value);
  if (icon === undefined) {
    return undefined;
  }
  const name = translate(icon.nameKey);
  assert(name.length > 0, 'keywordValueName: a value has a name');
  return name;
}
