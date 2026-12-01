// What the canvas may offer to type into for a prop of an instance that has
// spreads (src/editor/spread). Typing writes the instance's own attribute, so
// the words on offer must be the ones the instance really shows: a value a
// spread passes only when the file itself says what it is, and nothing where a
// spread may pass something else.

import type { AttributePlacement } from '../../../shared/engine/intent';
import { readSpreads, type SpreadReading } from '../../editor/spread/spreadFields';
import type { ImportDecl } from '../../../shared/page/pageNode';
import type { InstanceNode } from './canvasPropSites';

export type CanvasSpreadProp =
  /** No spread decides what shows: the attribute or the component's default does, as without spreads. */
  | { readonly kind: 'written'; readonly placement: AttributePlacement | undefined }
  /** The spread passes these words, as written in the file. */
  | { readonly kind: 'words'; readonly value: string; readonly placement: AttributePlacement | undefined }
  /** A spread decides, or may, and what shows is not known here: no text is offered. */
  | { readonly kind: 'unknown' };

export interface PageCode {
  readonly frontmatter?: string | undefined;
  readonly imports: readonly ImportDecl[];
}

export function instanceSpreads(instance: InstanceNode, page: PageCode): SpreadReading {
  return readSpreads(instance, () => ({ frontmatter: page.frontmatter ?? '', imports: page.imports }));
}

export function canvasSpreadProp(reading: SpreadReading, prop: string, options: { readonly repeated: boolean }): CanvasSpreadProp {
  const { field, placement } = reading.field(prop);
  switch (field.kind) {
    case 'none':
    case 'overrides':
    case 'adds':
      return { kind: 'written', placement };
    case 'maybe':
      return { kind: 'unknown' };
    case 'filled': {
      const value = field.value;
      const words = value.kind === 'primitive' && !value.varies && typeof value.value === 'string' ? value.value : undefined;
      return words === undefined || options.repeated ? { kind: 'unknown' } : { kind: 'words', value: words, placement };
    }
    default: {
      const exhaustive: never = field;
      return exhaustive;
    }
  }
}
