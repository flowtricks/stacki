// Role variables: the CSS custom properties a site uses to say which font a part of it gets (`--primary-family`,
// `--heading-font`), read from its styles, and the one edit the editor owns on them: "Use this font for…", which
// points a role at a configured font by rewriting that declaration's value and nothing else. The value keeps its
// backup list (`var(--font-inter), sans-serif` → `var(--font-dm-sans), sans-serif`). Any other shape — a role
// declared in several places or themes, a value with `calc`, several `var()`s, a comment or `!important` — is
// refused and shown as "Set in code": the editor never rewrites a selector, a scope or the person's other CSS.
import postcss from 'postcss';
import { assert } from '../../../shared/core/assert';
import { isCssVariable } from '../../../shared/properties/fonts/fontNames';
import type { FontRoleView, RolePurpose } from '../../../shared/properties/fonts/fontsContract';
import { styleBlocks, type CssFacts, type CssSource } from './fontCss';

/** A role's purpose from its name, for plain words: "Used for headings, body". */
export function purposeOf(variable: string): RolePurpose {
  const name = variable.toLowerCase();
  if (/mono|code/.test(name)) {
    return 'code';
  }
  if (/display/.test(name)) {
    return 'display';
  }
  if (/head|title|h[1-6]\b|h[1-6]-/.test(name)) {
    return 'heading';
  }
  if (/body|text|primary|base|paragraph|copy|sans|default/.test(name)) {
    return 'body';
  }
  return 'other';
}

/** The new value of a role pointed at `target`; undefined for a shape the editor does not own. */
export function connectedValue(value: string, target: string): string | undefined {
  assert(isCssVariable(target), 'A role points at a CSS variable');
  const trimmed = value.trim();
  const reference = /^var\(\s*(--[A-Za-z0-9_-]+)\s*(,[^()]*)?\)(\s*,[^()]*)?$/.exec(trimmed);
  if (reference !== null) {
    return `var(${target}${reference[2] ?? ''})${reference[3] ?? ''}`;
  }
  // A plain list of families: the first becomes the font, the rest stay as its backups.
  if (/[()!;{}]/.test(trimmed) || trimmed.length === 0) {
    return undefined;
  }
  const parts = trimmed.split(',');
  return [`var(${target})`, ...parts.slice(1)].join(',');
}

/** The configured variable a value reaches through its first `var()`, following other roles; each once, so a cycle ends. */
function targetOf(value: string, definitions: ReadonlyMap<string, string>, configured: ReadonlySet<string>): string | undefined {
  let current: string | undefined = value;
  const followed = new Set<string>();
  while (current !== undefined) {
    const reference: string | undefined = /var\(\s*(--[A-Za-z0-9_-]+)/.exec(current)?.[1];
    if (reference === undefined || followed.has(reference)) {
      return undefined;
    }
    if (configured.has(reference)) {
      return reference;
    }
    followed.add(reference);
    current = definitions.get(reference);
  }
  return undefined;
}

/** The roles a site has: declared font variables other than Astro's own, and font variables read but never declared. */
export function describeRoles(facts: CssFacts, configured: ReadonlySet<string>): readonly FontRoleView[] {
  const byVariable = new Map<string, (typeof facts.fontDeclarations)[number][]>();
  for (const declaration of facts.fontDeclarations) {
    if (!configured.has(declaration.variable)) {
      const known = byVariable.get(declaration.variable);
      if (known === undefined) {
        byVariable.set(declaration.variable, [declaration]);
      } else {
        known.push(declaration);
      }
    }
  }
  const roles: FontRoleView[] = [];
  for (const [variable, declarations] of byVariable) {
    const only = declarations.length === 1 ? declarations[0] : undefined;
    const first = declarations[0];
    assert(first !== undefined, 'A declared role has a declaration');
    roles.push({
      variable,
      purpose: purposeOf(variable),
      file: first.file,
      line: first.line,
      target: targetOf(first.value, facts.definitions, configured),
      editable: only !== undefined && only.plain && connectedValue(only.value, '--font-x') !== undefined,
    });
  }
  const undeclared = new Set<string>();
  for (const use of facts.fontVariables) {
    if (!configured.has(use.variable) && !byVariable.has(use.variable) && !facts.definitions.has(use.variable) && !undeclared.has(use.variable)) {
      undeclared.add(use.variable);
      // Never declared: connecting adds one `:root` rule to the stylesheet that reads it, a plain `.css` file only.
      roles.push({
        variable: use.variable,
        purpose: purposeOf(use.variable),
        file: undefined,
        line: undefined,
        target: undefined,
        editable: use.file.endsWith('.css'),
      });
    }
  }
  return roles;
}

export type RoleEdit = { readonly kind: 'written'; readonly text: string; readonly added: string; readonly removed: string } | { readonly kind: 'refused' };

function sourcesOf(file: string, text: string): readonly CssSource[] {
  return file.endsWith('.astro') ? styleBlocks(file, text) : [{ file, css: text, lineOffset: 0, offset: 0 }];
}

/** Rewrites the one declaration of `role` in this file to point at `target`; refused unless there is exactly one, plain. */
export function connectRole(file: string, text: string, role: string, target: string): RoleEdit {
  assert(isCssVariable(role), 'A role is a CSS variable');
  const found: { readonly start: number; readonly value: string; readonly node: postcss.Declaration }[] = [];
  for (const source of sourcesOf(file, text)) {
    let root: postcss.Root;
    try {
      root = postcss.parse(source.css);
    } catch {
      return { kind: 'refused' };
    }
    root.walkDecls(role, (declaration) => {
      const start = declaration.source?.start?.offset;
      if (start !== undefined) {
        found.push({ start: source.offset + start, value: declaration.value, node: declaration });
      }
    });
  }
  const only = found[0];
  if (only === undefined || found.length !== 1 || only.node.important || only.node.raws.value !== undefined || only.node.parent?.type !== 'rule') {
    return { kind: 'refused' };
  }
  const next = connectedValue(only.value, target);
  const between = only.node.raws.between ?? ':';
  const valueAt = only.start + role.length + between.length;
  if (next === undefined || text.slice(valueAt, valueAt + only.value.length) !== only.value) {
    return { kind: 'refused' };
  }
  const written = text.slice(0, valueAt) + next + text.slice(valueAt + only.value.length);
  return { kind: 'written', text: written, added: `${role}${between}${next};`, removed: `${role}${between}${only.value};` };
}

/** Adds `:root { --role: var(--target); }` at the end of a stylesheet that reads a role nothing declares. */
export function declareRole(text: string, role: string, target: string): RoleEdit {
  assert(isCssVariable(role), 'A role is a CSS variable');
  assert(isCssVariable(target), 'A role points at a CSS variable');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const added = `:root {${eol}  ${role}: var(${target});${eol}}`;
  const lead = text.length === 0 || text.endsWith('\n') ? '' : eol;
  const written = `${text}${lead}${text.length === 0 ? '' : eol}${added}${eol}`;
  try {
    postcss.parse(written);
  } catch {
    return { kind: 'refused' };
  }
  return { kind: 'written', text: written, added, removed: '' };
}
