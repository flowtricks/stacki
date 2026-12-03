// What the Variables section knows about a variable whose value is code (`const services = await getServices();`):
// the expression as written, and the imported name it calls, if any (for Go to file). Pure: the inventory and the page's text in, plain values out.
import { assert } from '../../../../shared/core/assert';
import type { ManagedImport, ManagedVariable } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';

/** An imported name the expression calls: `getServices` from `@/lib/services`. */
export interface ImportedCall {
  readonly spec: string;
  readonly local: string;
  /** The export it reads: `default`, `*`, or the exported name. */
  readonly imported: string;
}

/** The expression a code variable holds, as written; undefined for `let x;`. */
export function codeExpressionOf(variable: ManagedVariable, source: string): string | undefined {
  assert(variable.value.kind === 'code', 'codeExpressionOf: the variable is code');
  if (variable.valueSpan === undefined) {
    return undefined;
  }
  assert(variable.valueSpan.from <= variable.valueSpan.to, 'codeExpressionOf: the value span runs forward');
  assert(variable.valueSpan.to <= source.length, 'codeExpressionOf: the value span is inside the page');
  return source.slice(variable.valueSpan.from, variable.valueSpan.to);
}

/**
 * The imported name the expression calls, directly or through a member (`getServices()`, `api.list()`), from a file
 * of the project: a package or one of Astro's modules has no file here to go to, and a type-only import is not a
 * value. Undefined when the expression calls nothing imported.
 */
export function importedCallOf(expression: string | undefined, imports: readonly ManagedImport[]): ImportedCall | undefined {
  assert(imports.length <= FRONTMATTER_MANAGER_LIMITS.importsMax, 'importedCallOf: the imports are bounded');
  if (expression === undefined || expression.length > FRONTMATTER_MANAGER_LIMITS.frontmatterCharsMax) {
    return undefined;
  }
  for (const entry of imports) {
    if (entry.typeOnly || entry.group === 'package' || entry.group === 'astro') {
      continue;
    }
    for (const binding of entry.bindings) {
      if (!binding.typeOnly && callsName(expression, binding.local)) {
        return { spec: entry.spec, local: binding.local, imported: binding.imported };
      }
    }
  }
  return undefined;
}

// `name(` or `name.member(` as a whole name: not `other.name(`, not `renamed(`.
function callsName(expression: string, name: string): boolean {
  assert(/^[\w$]+$/.test(name), 'callsName: an import binds a plain name');
  const escaped = name.replace(/\$/g, '\\$');
  return new RegExp(`(^|[^\\w$.])${escaped}\\s*(?:\\??\\.\\s*[\\w$]+\\s*)*\\??\\.?\\(`).test(expression);
}
