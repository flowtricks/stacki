// Adding a variable: a new `const` with an empty value of the kind chosen and a name nothing on the page uses yet,
// after the last top-level declaration, else after the imports, else first in the frontmatter.
import { assert } from '../../core/assert';
import { takenNames, uniqueName } from './bindingNames';
import { lineBreakOf, wholeLines } from './textChanges';
import type { FrontmatterInventory, ManagerPlan } from './managerTypes';

export const NEW_VARIABLE_KINDS = ['text', 'number', 'switch', 'list', 'object'] as const;
export type NewVariableKind = (typeof NEW_VARIABLE_KINDS)[number];

const STARTS: Readonly<Record<NewVariableKind, { readonly name: string; readonly value: (quote: string) => string }>> = {
  text: { name: 'newText', value: (quote) => `${quote}${quote}` },
  number: { name: 'newNumber', value: () => '0' },
  switch: { name: 'newSwitch', value: () => 'false' },
  list: { name: 'newList', value: () => '[]' },
  object: { name: 'newObject', value: () => '{}' },
};

/** The new declaration's name and the change that writes it. */
export function planAddVariable(source: string, inventory: FrontmatterInventory, kind: NewVariableKind): ManagerPlan & { readonly name?: string } {
  const frontmatter = inventory.frontmatter;
  assert(frontmatter !== undefined, 'A variable is added to a page with frontmatter');
  if (!inventory.valid) {
    return { ok: false, problem: { code: 'frontmatter-invalid' } };
  }
  const start = STARTS[kind];
  const name = uniqueName(start.name, takenNames(inventory));
  const quote = inventory.imports.some((entry) => entry.quote === "'") && !inventory.imports.some((entry) => entry.quote === '"') ? "'" : '"';
  const semicolon =
    inventory.statements.length === 0 || inventory.statements.some((statement) => source.slice(statement.span.from, statement.span.to).trimEnd().endsWith(';'))
      ? ';'
      : '';
  const line = `const ${name} = ${start.value(quote)}${semicolon}`;
  const breakText = lineBreakOf(source);
  const declarations = inventory.statements.filter((statement) => statement.kind === 'declaration');
  const anchor = declarations[declarations.length - 1]?.span ?? inventory.imports[inventory.imports.length - 1]?.statement;
  if (anchor === undefined) {
    const lineBreak = source.indexOf('\n', frontmatter.from - 1);
    const at = lineBreak === -1 || lineBreak >= frontmatter.to ? frontmatter.from : lineBreak + 1;
    return { ok: true, name, changes: [{ from: at, to: at, text: `${line}${breakText}` }] };
  }
  const after = wholeLines(source, anchor);
  const endsLine = source.slice(0, after.to).endsWith('\n');
  // A declaration after the imports is set apart by a blank line, as pages write them.
  const gap = declarations.length === 0 ? breakText : '';
  const text = endsLine ? `${gap}${line}${breakText}` : `${breakText}${gap}${line}`;
  return { ok: true, name, changes: [{ from: after.to, to: after.to, text }] };
}
