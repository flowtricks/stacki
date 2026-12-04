// The icon for each kind a chip can show, and the one place it is chosen. The
// prop field's type icon (FieldTypeIcon.tsx), the data picker's row icons
// (DataPicker.tsx) and the chips all read this table, so a list is the same
// icon in the field label, the picker and the chip. Every icon is a Central one
// (docs/central-icons.md).
//
// Chips are drawn by several editors that own their DOM (a contenteditable, a
// CodeMirror widget), and their text is the expression they hold, so the icon
// cannot be an element inside them. It is a `::before` mask instead: the icon's
// own markup, rendered once from these components into a stylesheet, painted in
// the chip's colour. Nothing is added to the chip's text or children.

import type { ComponentType } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { assert } from '../../../shared/core/assert';
import type { IconProps } from '../IconBase';
import {
  BracesIcon,
  CalendarIcon,
  CmsIcon,
  CodeIcon,
  ElementComponentIcon,
  ElementImageIcon,
  ElementLinkIcon,
  FieldNumberIcon,
  FieldSwitchIcon,
  ValueFunctionIcon,
  ValueListIcon,
  ValueTextIcon,
  ValueUnknownIcon,
} from '../Icons';
import { CHIP_PICTURE_ATTRIBUTE, CHIP_PICTURE_PROPERTY } from './chipPictureNames';
import { CHIP_KINDS, type ChipKind } from './chipKindTypes';

export type ChipIconComponent = ComponentType<IconProps>;

export const CHIP_KIND_ICONS: Readonly<Record<ChipKind, ChipIconComponent>> = {
  image: ElementImageIcon,
  component: ElementComponentIcon,
  text: ValueTextIcon, // Quotation marks: what a string is written between.
  markup: CodeIcon, // The code tag: HTML or SVG written into the page with set:html, not words.
  link: ElementLinkIcon,
  number: FieldNumberIcon,
  boolean: FieldSwitchIcon,
  list: ValueListIcon, // Square brackets, unlike the object's braces at 12px and 16px.
  object: BracesIcon,
  entry: CmsIcon,
  date: CalendarIcon,
  function: ValueFunctionIcon,
  expression: CodeIcon,
  empty: ValueUnknownIcon,
  unknown: ValueUnknownIcon,
};

/** The chip icon's box: the 12px Central size, whose 1.5px drawing matches the 11px chip text. */
export const CHIP_ICON_PX = 12;

/** The attribute a chip's kind is written to, and the one its spoken kind name is. */
export const CHIP_KIND_ATTRIBUTE = 'data-value-kind';
export const CHIP_KIND_LABEL_ATTRIBUTE = 'data-value-kind-label';

/** One kind's icon as the markup its component draws at the chip size. */
export function chipIconMarkup(kind: ChipKind): string {
  const markup = renderToStaticMarkup(createElement(CHIP_KIND_ICONS[kind], { size: CHIP_ICON_PX }));
  assert(markup.startsWith('<svg'), 'chipIconMarkup: an icon draws an svg');
  return markup;
}

// The markup as a CSS image. A mask reads only the drawing's alpha, so its colour does not matter.
function maskURL(markup: string): string {
  const withNamespace = markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return `url("data:image/svg+xml,${encodeURIComponent(withNamespace)}")`;
}

/**
 * The stylesheet that draws every chip's icon. Every `.expr-chip` reserves the
 * same box from its first frame (the neutral icon), so a kind that arrives later
 * only swaps the drawing and nothing moves. The kind name is the icon's
 * alternative text, so a screen reader hears "Image inline1".
 */
export function chipIconStyleSheet(): string {
  const rules = [
    `.expr-chip { --chip-kind-icon: ${maskURL(chipIconMarkup('unknown'))}; }`,
    `.expr-chip::before {
  content: '' / attr(${CHIP_KIND_LABEL_ATTRIBUTE});
  display: inline-block;
  width: ${CHIP_ICON_PX}px;
  height: ${CHIP_ICON_PX}px;
  margin-inline-end: 3px;
  vertical-align: -2px;
  background-color: currentColor;
  -webkit-mask: var(--chip-kind-icon) center / ${CHIP_ICON_PX}px ${CHIP_ICON_PX}px no-repeat;
  mask: var(--chip-kind-icon) center / ${CHIP_ICON_PX}px ${CHIP_ICON_PX}px no-repeat;
  pointer-events: none;
  user-select: none;
}`,
  ];
  // An image import's picture, once loaded (chipPictures.ts), is drawn in the icon's box instead of the mask.
  rules.push(`.expr-chip[${CHIP_PICTURE_ATTRIBUTE}]::before {
  background: var(${CHIP_PICTURE_PROPERTY}) center / cover no-repeat;
  -webkit-mask: none;
  mask: none;
  border-radius: 3px;
}`);
  for (const kind of CHIP_KINDS) {
    rules.push(`.expr-chip[${CHIP_KIND_ATTRIBUTE}="${kind}"] { --chip-kind-icon: ${maskURL(chipIconMarkup(kind))}; }`);
  }
  assert(rules.length === CHIP_KINDS.length + 3, 'chipIconStyleSheet: one rule per kind');
  return rules.join('\n');
}

const STYLE_ID = 'stacki-chip-kind-icons';

/** Puts the chip icon stylesheet into `document` once. */
export function installChipIconStyles(document: Document): void {
  if (document.getElementById(STYLE_ID) !== null) {
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = chipIconStyleSheet();
  document.head.append(style);
  assert(document.getElementById(STYLE_ID) === style, 'installChipIconStyles: the sheet is in the document');
}
