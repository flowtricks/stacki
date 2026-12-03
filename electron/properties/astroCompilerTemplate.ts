// An Astro template parsed once, with the number of nodes the parser built.
// The Properties panel's template walks (reads, renames, removals, variant
// instances) are bounded by that count, never by a fixed page size: a page is
// user content and may be any size (AGENTS.md rule 11). Positions convert from
// the parser's UTF-8 byte offsets in one pass over the source, so a walk that
// reads many positions stays linear in the page.
//
// The one ceiling left is the compiler's, outside this code: @astrojs/compiler
// 4's synchronous parse copies the source for every node it builds, so its
// WebAssembly heap (2 GiB) runs out at a few thousand nodes on a page of a few
// hundred kilobytes. It then throws, which reads as a syntax refusal here; the
// walks below have no limit of their own.
import { parse } from '@astrojs/compiler/sync';
import type { Node } from '@astrojs/compiler/types';
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';

export interface AstroTemplate {
  readonly root: Node;
  /** Every node beneath and including the root: the bound of any walk over this template. */
  readonly nodeCount: number;
}

/** The template's syntax tree and its node count, or the parser's first error. */
export function parseCountedAstroTemplate(source: string): Result<AstroTemplate> {
  let root: Node;
  try {
    const result = parse(source, { position: true });
    const diagnostic = result.diagnostics.find((entry) => entry.severity === 1);
    if (diagnostic !== undefined) {
      return err({ code: 'syntax', message: diagnostic.text });
    }
    root = result.ast;
  } catch (caught: unknown) {
    return err({ code: 'syntax', message: String(caught) });
  }
  const nodeCount = astroNodeCount(root);
  assert(nodeCount >= 1, 'parseCountedAstroTemplate: the root is counted');
  return ok({ root, nodeCount });
}

/**
 * The nodes beneath and including `root`. The compiler hands its tree over as
 * JSON (`JSON.parse` of the parser's output), and JSON cannot share or cycle
 * an object, so every node is reached once and the walk ends after exactly
 * the nodes it was given.
 */
export function astroNodeCount(root: Node): number {
  const pending: Node[] = [root];
  for (let index = 0; index < pending.length; index += 1) {
    const node = pending[index];
    assert(node !== undefined, 'astroNodeCount: a queued node exists');
    if ('children' in node) {
      // A loop, not `push(...children)`: a root with hundreds of thousands of children overflows the argument limit.
      for (const child of node.children) {
        pending.push(child);
      }
    }
  }
  assert(pending[0] === root, 'astroNodeCount: the walk starts at the root');
  return pending.length;
}

/**
 * The template's children, queued for a walk: a loop, not `push(...children)`,
 * because a spread of hundreds of thousands of children overflows the
 * argument limit. `budget` is the template's node count; a queue that outgrows
 * it would mean a node was reached twice.
 */
export function queueAstroChildren<T>(pending: T[], children: readonly Node[], budget: number, entry: (child: Node) => T): void {
  assert(Number.isSafeInteger(budget), 'queueAstroChildren: the budget is an integer');
  for (const child of children) {
    pending.push(entry(child));
  }
  assert(pending.length <= budget, 'queueAstroChildren: a walk queues no more nodes than the template has');
}

/**
 * Converts the Astro parser's UTF-8 byte offsets into UTF-16 offsets into
 * `source`. Built once per source in one pass; an ASCII source converts by
 * identity, and any other by a binary search over the offsets where a
 * character is wider in UTF-8 than in UTF-16.
 */
export function astroOffsetConverter(source: string): (byteOffset: number) => number {
  const sourceBytes = Buffer.byteLength(source);
  if (sourceBytes === source.length) {
    return (byteOffset) => {
      assert(byteOffset >= 0, 'astroOffset: the position is not negative');
      assert(byteOffset <= sourceBytes, 'astroOffset: the position is in bounds');
      return byteOffset;
    };
  }
  // At index i: where the i-th character wider in UTF-8 than in UTF-16 starts, in bytes and in units, and its two widths.
  const wideBytes: number[] = [];
  const wideUnits: number[] = [];
  const wideByteWidths: number[] = [];
  const wideUnitWidths: number[] = [];
  let bytes = 0;
  for (let unit = 0; unit < source.length; unit += 1) {
    const width = utf8Width(source, unit, source.charCodeAt(unit));
    if (width.bytes > width.units) {
      wideBytes.push(bytes);
      wideUnits.push(unit);
      wideByteWidths.push(width.bytes);
      wideUnitWidths.push(width.units);
    }
    bytes += width.bytes;
    unit += width.units - 1;
  }
  assert(bytes === sourceBytes, 'astroOffsetConverter: the UTF-8 length matches the buffer');
  return (byteOffset) => {
    assert(byteOffset >= 0, 'astroOffset: the position is not negative');
    assert(byteOffset <= sourceBytes, 'astroOffset: the position is in bounds');
    const before = lastAtOrBefore(wideBytes, byteOffset);
    if (before < 0) {
      return byteOffset;
    }
    const start = wideBytes[before];
    const unit = wideUnits[before];
    const byteWidth = wideByteWidths[before];
    const unitWidth = wideUnitWidths[before];
    assert(start !== undefined, 'astroOffset: a wide character has a byte offset');
    assert(unit !== undefined, 'astroOffset: a wide character has a unit offset');
    assert(byteWidth !== undefined, 'astroOffset: a wide character has a byte width');
    assert(unitWidth !== undefined, 'astroOffset: a wide character has a unit width');
    const into = byteOffset - start;
    if (into === 0) {
      return unit;
    }
    // Buffer#toString decodes a character cut short as one replacement character, one unit.
    return into < byteWidth ? unit + 1 : unit + unitWidth + (into - byteWidth);
  };
}

// The UTF-8 byte width of the character at `unit`, and its UTF-16 unit count.
function utf8Width(source: string, unit: number, code: number): { readonly bytes: number; readonly units: number } {
  if (code < 0x80) {
    return { bytes: 1, units: 1 };
  }
  if (code < 0x800) {
    return { bytes: 2, units: 1 };
  }
  if (code >= 0xd800 && code <= 0xdbff) {
    const next = source.charCodeAt(unit + 1);
    if (next >= 0xdc00 && next <= 0xdfff) {
      return { bytes: 4, units: 2 };
    }
  }
  // A lone surrogate encodes as U+FFFD, three bytes, as Buffer.byteLength counts it.
  return { bytes: 3, units: 1 };
}

// The index of the last entry at or below `value` in an ascending list, or -1.
function lastAtOrBefore(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  // Binary search: the range halves each step, so it ends within log2(length) + 1 steps.
  for (let steps = 0; low < high; steps += 1) {
    assert(steps <= 64, 'lastAtOrBefore: a binary search halves its range');
    const middle = low + Math.floor((high - low) / 2);
    const entry = sorted[middle];
    assert(entry !== undefined, 'lastAtOrBefore: the middle is in range');
    if (entry <= value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low - 1;
}

// The converter for the source read last: a walk converts many positions of one source in a row, so one entry is
// the whole cache, and a new source replaces it instead of growing a store.
let lastConverter: { readonly source: string; readonly convert: (byteOffset: number) => number } | undefined;

/** `byteOffset`, a UTF-8 offset into `source` from the Astro parser, as a UTF-16 offset into `source`. */
export function astroSourceOffset(source: string, byteOffset: number): number {
  if (lastConverter?.source !== source) {
    lastConverter = { source, convert: astroOffsetConverter(source) };
  }
  const offset = lastConverter.convert(byteOffset);
  assert(offset <= source.length, 'astroSourceOffset: the offset is inside the source');
  assert(offset <= byteOffset, 'astroSourceOffset: a UTF-16 offset is never past its UTF-8 offset');
  return offset;
}

// The line starts of the source read last, for the same reason as the converter above: one entry is the whole cache.
let lastLines: { readonly source: string; readonly starts: readonly number[] } | undefined;

/** The 1-based line holding a UTF-16 offset into `source`: a binary search over line starts found in one pass. */
export function sourceLineAt(source: string, position: number): number {
  assert(position >= 0, 'A line is asked for inside the source');
  assert(position <= source.length, 'A line is asked for inside the source');
  if (lastLines?.source !== source) {
    const starts = [0];
    for (let index = source.indexOf('\n'); index >= 0; index = source.indexOf('\n', index + 1)) {
      starts.push(index + 1);
    }
    lastLines = { source, starts };
  }
  // A newline at `position` itself still ends the line before it: only starts at or before `position` count.
  const line = lastAtOrBefore(lastLines.starts, position) + 1;
  assert(line >= 1, 'sourceLineAt: lines are 1-based');
  assert(line <= lastLines.starts.length, 'sourceLineAt: the line exists');
  return line;
}
