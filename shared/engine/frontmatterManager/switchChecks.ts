// What a switch to another file could break, read statically before it is written: a component whose props do not
// match what the page passes it, or a module that does not export a name the page imports from it. These are
// warnings the person confirms, not refusals: the scan can be stale and a module can re-export what this reader
// cannot follow. A file this reader cannot read at all says so, and the switch still needs a confirmation.
import { readModuleScope } from '../jsScope';
import { allNodes } from './pageNodes';
import type { PageNode } from '../../page/pageNode';
import type { ImportBinding } from './managerTypes';
import { maskImportAttributes } from './importAttributes';

/** Props a different component would not take, and required props the page does not pass it. */
export interface PropMismatch {
  readonly unknown: readonly string[];
  readonly missing: readonly string[];
}

/** Props every instance of `name` on the page sets, in the order first written. */
export function propsPassed(nodes: readonly PageNode[], name: string): readonly string[] {
  const passed = new Set<string>();
  for (const node of allNodes(nodes)) {
    if (node.kind === 'component' && node.name === name) {
      for (const prop of Object.keys(node.props ?? {})) {
        passed.add(prop);
      }
    }
  }
  return [...passed];
}

/** The mismatch between props the page passes and a component's declared props. Attributes Astro reads itself are not props. */
export function propMismatch(
  passed: readonly string[],
  target: { readonly fields: readonly { readonly name: string; readonly optional: boolean }[]; readonly takesRest: boolean },
): PropMismatch {
  const declared = new Set(target.fields.map((field) => field.name));
  const unknown = target.takesRest ? [] : passed.filter((prop) => !declared.has(prop) && !ASTRO_DIRECTIVE.test(prop) && prop !== 'slot');
  const given = new Set(passed);
  const missing = target.fields.filter((field) => !field.optional && !given.has(field.name)).map((field) => field.name);
  return { unknown, missing };
}

// `client:load`, `set:html`, `transition:name`… are read by Astro, never by the component.
const ASTRO_DIRECTIVE = /^(client|set|is|transition|server|define):/;

/** What a module offers by name, read from its text; undefined when the text cannot be read as one. */
export interface ModuleExports {
  readonly names: ReadonlySet<string>;
  readonly hasDefault: boolean;
}

/** The exports of a script module's text (`.ts`, `.js`…) or a JSON file's top-level keys. */
export function readModuleExports(text: string, kind: 'script' | 'json'): ModuleExports | undefined {
  if (kind === 'json') {
    return jsonExports(text);
  }
  const analysis = readModuleScope(maskImportAttributes(text).text);
  if (!analysis.valid) {
    return undefined;
  }
  const hasDefault = /\bexport\s+default\b/.test(text) || /\bas\s+default\b/.test(text);
  return { names: analysis.exported, hasDefault };
}

function jsonExports(text: string): ModuleExports | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  // Vite gives a JSON file a default export and one named export per top-level key that is a valid name.
  const names =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? Object.keys(parsed).filter((key) => /^[A-Za-z_$][\w$]*$/.test(key)) : [];
  return { names: new Set(names), hasDefault: true };
}

/** The imported names a module would not provide; a namespace import asks for nothing by name. */
export function missingExports(bindings: readonly ImportBinding[], exports: ModuleExports): readonly string[] {
  const missing: string[] = [];
  for (const binding of bindings) {
    if (binding.kind === 'default' && !exports.hasDefault) {
      missing.push('default');
    } else if (binding.kind === 'named' && !exports.names.has(binding.imported)) {
      missing.push(binding.imported);
    }
  }
  return missing;
}
