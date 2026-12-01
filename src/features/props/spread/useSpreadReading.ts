// The spreads of the selected tag, read against the scope the binding picker
// has: the file's code and imports, the loops around the tag, and what the
// canvas last rendered.

import { useMemo } from 'react';
import { readSpreads, type SpreadNode, type SpreadReading, type SpreadScopeInput } from '../../../editor/spread/spreadFields';
import type { RichContext } from '../RichContent';
import type { SourceContext } from '../propBindings';

export function spreadScopeOf(context: RichContext | undefined, source: SourceContext | undefined): SpreadScopeInput {
  if (context !== undefined) {
    // Only a component or a layout offers new props to its picker.
    return { ...context, componentFile: context.newProp !== undefined };
  }
  const imports = source?.imports;
  return {
    ...(typeof source?.frontmatter === 'string' ? { frontmatter: source.frontmatter } : {}),
    ...(Array.isArray(imports) ? { imports } : {}),
  };
}

export function useSpreadReading(node: SpreadNode, context: RichContext | undefined, source: SourceContext | undefined): SpreadReading {
  return useMemo(() => readSpreads(node, () => spreadScopeOf(context, source)), [node, context, source]);
}
