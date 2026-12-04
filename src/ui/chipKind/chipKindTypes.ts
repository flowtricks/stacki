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
  // Characters of a chip's text the resolver reads. A chip names a path or a short
  // expression; anything longer is drawn as an expression without being read.
  expressionCharsMax: 512,
  // Nested parentheses and ternary branches the expression reader steps into.
  expressionDepthMax: 8,
  // Data tree nodes indexed for one scope: the picker's own node limit.
  scopeNodesMax: 5000,
  // Steps of a path (`a.b[0].c`) the resolver follows.
  pathStepsMax: 32,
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
