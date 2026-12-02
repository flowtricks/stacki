// The Studio scan's last step over component schemas, as Desktop's
// (electron/properties/scanForwarding.ts): a prop a component hands straight to
// another takes that one's type (shared/properties/propForwarding.ts). The
// links name each child by its import specifier; they are turned into project
// files here and left out of what the client receives.

import path from 'node:path';
import { assert } from '../../../vendor/stacki/shared/core/assert';
import { PROP_FORWARD_LIMITS, resolveForwardedSchemas, type PropForwards } from '../../../vendor/stacki/shared/properties/propForwarding';
import type { PropForwardsRead } from '../../../vendor/stacki/electron/parse/propModel/propForwards';
import type { SchemaField } from '../../../vendor/stacki/electron/parse/astroParserTypes';
import { propFieldOf, schemaFieldOf } from '../../../vendor/stacki/electron/parse/schemaFieldForm';

interface ScannedComponent {
  readonly file: string;
  readonly name: string;
  readonly fields: SchemaField[];
  readonly forwards: PropForwardsRead;
}

/** Each component with its forwarded props typed and its links left out. */
export function withForwardedTypes<T extends ScannedComponent>(components: readonly T[]): Omit<T, 'forwards'>[] {
  const inputs = components.map((component) => ({
    file: component.file,
    name: component.name,
    schema: component.fields.map(propFieldOf),
    forwards: forwardsByFile(component.file, component.forwards),
  }));
  const resolved = resolveForwardedSchemas(inputs);
  return components.map(({ forwards, ...component }, index) => {
    const typed = resolved.get(component.file);
    // A schema forwarding did not touch goes on exactly as the reader made it.
    const fields = typed === undefined || typed === inputs[index]?.schema ? component.fields : typed.flatMap((field) => schemaFieldOf(field) ?? []);
    assert(fields.length >= component.fields.length, 'withForwardedTypes: no field is dropped');
    assert(forwards.links.length <= PROP_FORWARD_LIMITS.linksMax, 'withForwardedTypes: links are bounded by their reader');
    return { ...component, fields };
  });
}

// The links with each child named by its project file: relative to the
// component, or `@/` for src/. A specifier that leaves the project gives none.
function forwardsByFile(file: string, read: PropForwardsRead): PropForwards | undefined {
  if (read.links.length === 0 && read.inherits.length === 0) {
    return undefined;
  }
  const fileOf = (specifier: string): string | undefined => {
    const target = specifier.startsWith('@/') ? `src/${specifier.slice(2)}` : path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    return target.startsWith('..') || target.startsWith('/') ? undefined : target;
  };
  const links = read.links.flatMap((link) => {
    const target = fileOf(link.specifier);
    return target === undefined ? [] : [{ prop: link.prop, file: target, target: link.target }];
  });
  const inherits = read.inherits.flatMap((inheritance) => {
    const target = fileOf(inheritance.specifier);
    return target === undefined ? [] : [{ file: target, names: inheritance.names }];
  });
  return { vague: read.vague, links, inherits };
}
