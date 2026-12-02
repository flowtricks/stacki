// The `redirects` object of an astro.config, read entry by entry and edited one entry at a time through
// configPaths.ts. Astro takes a string (`'/old': '/new'`, a 301) or `{ status, destination }`. An entry whose
// key or value is code, or an object with a spread, is shown read-only and never rewritten; the entries around
// it stay editable only when no spread can override them.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { REDIRECT_LIMITS } from '../../../shared/properties/redirects/redirectLimits';
import { effectiveProperty, hasSpread, literalOf, propertyName, type ConfigTree, type Literal } from './configAst';
import { innermost, setAt, type PathEdit } from './configPaths';

export type ConfigRedirect =
  | { readonly kind: 'plain'; readonly from: string; readonly to: string; readonly status: number | undefined; readonly form: 'text' | 'object' }
  | { readonly kind: 'code'; readonly from: string | undefined };

export type ConfigRedirects =
  | { readonly kind: 'unset' }
  | { readonly kind: 'code' }
  | { readonly kind: 'object'; readonly entries: readonly ConfigRedirect[]; readonly truncated: boolean };

function isRecord(value: Literal | undefined): value is { readonly [key: string]: Literal } {
  return typeof value === 'object' && !Array.isArray(value);
}

function entryOf(property: ts.ObjectLiteralElementLike): ConfigRedirect {
  const from = propertyName(property);
  if (from === undefined || !ts.isPropertyAssignment(property)) {
    return { kind: 'code', from };
  }
  const value = literalOf(property.initializer)?.value;
  if (typeof value === 'string') {
    return { kind: 'plain', from, to: value, status: undefined, form: 'text' };
  }
  if (isRecord(value)) {
    const destination = value['destination'];
    const status = value['status'];
    const known = Object.keys(value).every((key) => key === 'destination' || key === 'status');
    if (known && typeof destination === 'string' && typeof status === 'number') {
      return { kind: 'plain', from, to: destination, status, form: 'object' };
    }
  }
  return { kind: 'code', from };
}

/** What the config says about redirects. */
export function readConfigRedirects(tree: ConfigTree | undefined): ConfigRedirects {
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return { kind: 'code' };
  }
  const found = effectiveProperty(tree, options, 'redirects');
  if (found.kind !== 'property') {
    return { kind: found.kind };
  }
  const object = ts.isPropertyAssignment(found.property) ? innermost(found.property.initializer) : undefined;
  if (object === undefined || !ts.isObjectLiteralExpression(object) || hasSpread(object)) {
    return { kind: 'code' };
  }
  const properties = object.properties.slice(0, REDIRECT_LIMITS.rulesMax);
  const entries = properties.map(entryOf);
  // A key written twice: Astro sees only the last one, so the earlier one is not what it does.
  const seen = new Set<string>();
  const effective = [...entries]
    .reverse()
    .map((entry): ConfigRedirect => {
      if (entry.kind === 'plain' && seen.has(entry.from)) {
        return { kind: 'code', from: entry.from };
      }
      if (entry.from !== undefined) {
        seen.add(entry.from);
      }
      return entry;
    })
    .reverse();
  assert(effective.length === entries.length, 'Every entry keeps its place');
  return { kind: 'object', entries: effective, truncated: object.properties.length > properties.length };
}

/** An entry's value in the shape it was written in: a plain string for a 301 unless it was an object. */
export function redirectValue(to: string, status: number, form: 'text' | 'object'): Literal {
  assert(Number.isSafeInteger(status), 'A status is a whole number');
  if (status === 301 && form === 'text') {
    return to;
  }
  return { status, destination: to };
}

/** Sets or removes one redirect, by its old address. */
export function setConfigRedirect(text: string, from: string, value: Literal | undefined): PathEdit {
  assert(from.length > 0, 'A redirect has an old address');
  assert(from.length <= REDIRECT_LIMITS.addressCharsMax, 'An old address is bounded');
  return setAt(text, ['redirects', from], value);
}
