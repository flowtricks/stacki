// The kinds a purple chip can show, the limits its resolver keeps, and the value
// it hands back. Kept apart from the resolver so the expression reader
// (chipExpression.ts) and the resolver (chipKind.ts) share them without
// importing each other.

export const CHIP_KINDS = [
  'image',
  'component',
  'text',
  'markup',
  'link',
  'number',
  'boolean',
  'list',
  'object',
  'entry',
  'date',
  'function',
  'expression',
  'empty',
  'unknown',
] as const;
export type ChipKind = (typeof CHIP_KINDS)[number];

export const CHIP_KIND_LIMITS = {
  // Nested parentheses and ternary branches the expression reader recurses into. It only picks an icon: a deeper
  // expression is drawn with the neutral code icon, and nothing of it is dropped.
  expressionDepthMax: 64,
} as const;

/** A chip's value as the resolver knows it: the kind, and what a tooltip can say about it. */
export interface ChipValue {
  readonly kind: ChipKind;
  /** Items in a list or fields in an object, when they are known. */
  readonly count?: number | undefined;
  /** The file an image comes from (`inline-1.webp`), or a component's name. */
  readonly detail?: string | undefined;
  /** The module an imported image is read from (`../assets/hero.webp`), so its picture can be found. */
  readonly source?: string | undefined;
}
