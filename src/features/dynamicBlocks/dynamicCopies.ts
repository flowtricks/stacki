// What the editor does with main's answer about dynamic tags (shared/page/dynamicComponents.ts): find the tag at a
// tree path, the copy a canvas click names, and the props a copy passes as the attributes the Settings panel edits,
// and back.

import { assert } from '../../../shared/core/assert';
import type { Data } from '../../../shared/core/boundary';
import { copyAtOccurrence, type DynamicComponentsReply, type DynamicCopy, type DynamicTag } from '../../../shared/page/dynamicComponents';
import type { Attr } from '../../../shared/page/pageNode';
import type { Result } from '../../../shared/core/result';

/** Main's answer by tree path (`0.0.0`), as the editor's tree index numbers nodes. */
export type DynamicTagIndex = ReadonlyMap<string, DynamicTag>;

export const NO_DYNAMIC_TAGS: DynamicTagIndex = new Map();

export function indexDynamicTags(reply: DynamicComponentsReply): DynamicTagIndex {
  const index = new Map(reply.tags.map((tag) => [tag.path, tag]));
  assert(index.size <= reply.tags.length, 'indexDynamicTags: one entry per tag');
  return index;
}

/** The copy a selection names: the copy the canvas or a row picked, or the first one drawn when none was picked. */
export function selectedCopy(tag: DynamicTag, occurrence: number | undefined): { readonly copy: DynamicCopy; readonly occurrence: number } | undefined {
  const at = occurrence ?? 0;
  const copy = copyAtOccurrence(tag, at);
  return copy === undefined ? undefined : { copy, occurrence: at };
}

/** The props a copy passes, as the attributes a component instance would carry them. */
export function copyAttrs(copy: DynamicCopy): Readonly<Record<string, Attr>> {
  const attrs: Record<string, Attr> = {};
  for (const prop of copy.props) {
    attrs[prop.name] =
      typeof prop.value === 'string' ? { type: 'string', value: prop.value } : { type: 'expr', value: JSON.stringify(prop.value) ?? 'undefined' };
  }
  return attrs;
}

/** The props a copy passes, as plain values: what the component is rendering with. */
export function copyValues(copy: DynamicCopy): Readonly<Record<string, Data>> {
  return Object.fromEntries(copy.props.map((prop) => [prop.name, prop.value]));
}

/** Why a field's value cannot be written to a data file: code is not data. */
export type DataRefusal = 'code';

/**
 * The data a field's value writes to the data file: text as text, a written value (`3`, `true`, `["a"]`) as what it
 * reads as, and nothing to remove the field. Anything else (`{title.toUpperCase()}`) is code, which a JSON file cannot hold.
 */
export function dataOfAttr(attr: Attr | undefined): Result<Data, DataRefusal> {
  if (attr === undefined) {
    return { ok: true, value: undefined };
  }
  switch (attr.type) {
    case 'string':
      return { ok: true, value: attr.value };
    case 'bare':
      return { ok: true, value: true };
    case 'expr':
      return jsonOf(attr.value);
    case 'spread':
      return { ok: false, error: 'code' };
    default: {
      const exhaustive: never = attr;
      return exhaustive;
    }
  }
}

function jsonOf(text: string): Result<Data, DataRefusal> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'code' };
  }
  if (parsed === null || typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean') {
    return { ok: true, value: parsed };
  }
  // A list or an object written as JSON: kept as the data it says, read back through JSON so it is plain data.
  const plain: unknown = JSON.parse(JSON.stringify(parsed));
  return isData(plain) ? { ok: true, value: plain } : { ok: false, error: 'code' };
}

function isData(value: unknown): value is Data {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true;
  }
  // JSON.parse gives only plain lists and objects of the kinds above.
  return typeof value === 'object';
}

/** A component's root as the canvas names it: `src/components/Heading.astro|0`, and which copy. */
export interface DrawnRoot {
  readonly path: string;
  readonly occurrence: number;
}

/** A drawn component with its project file and name. */
export interface DrawnComponent extends DrawnRoot {
  readonly file: string;
  readonly name: string;
}

/** The component picked at run time under a click, and the selected instance's own component when it is one. */
export interface RuntimePick {
  readonly host: DrawnComponent | undefined;
  readonly target: DrawnComponent;
}

/**
 * Which component a click inside the selection landed on that no source tag names: a block renderer picks it at run
 * time (`<Component {...props} />` from CMS data), so the file that draws it does not import it. `roots` are the
 * components around the point, outermost first. Walking in, each one its renderer does not import was handed to it as
 * data, and the innermost of those is the answer; the first one a renderer does import is that component's own
 * markup, and nothing past it is offered. A component that renders itself only passes the walk on.
 * Undefined when every component there is written in the source, which a double click already opens.
 */
export async function runtimePick(selection: {
  /** The open file's project path and source: it holds the selected tag. */
  readonly file: string;
  readonly source: string;
  /** The selected tag's name as written; undefined when the selection is not a tag (a loop, a condition). */
  readonly tag: string | undefined;
  readonly roots: readonly DrawnRoot[];
  readonly sourceOf: (file: string) => Promise<string | undefined>;
}): Promise<RuntimePick | undefined> {
  const drawn = selection.roots.flatMap((root) => {
    const bar = root.path.lastIndexOf('|');
    const file = root.path.slice(0, Math.max(0, bar));
    const name = (file.split('/').pop() ?? '').replace(/\.astro$/i, '');
    return name === '' ? [] : [{ ...root, file, name }];
  });
  const openImports = astroImports(selection.source);
  // An imported tag is its own component first: the walk starts inside it.
  const imported = selection.tag === undefined ? undefined : openImports.get(selection.tag);
  const host = imported === undefined ? undefined : drawn[0];
  if (imported !== undefined && host?.name !== imported) {
    return undefined;
  }
  const rendererFile = host?.file ?? selection.file;
  const rendererSource = host === undefined ? selection.source : await selection.sourceOf(host.file);
  if (rendererSource === undefined) {
    return undefined;
  }
  const rendererImports = astroImports(rendererSource);
  let imports = rendererImports;
  let target: DrawnComponent | undefined;
  for (const component of host === undefined ? drawn : drawn.slice(1)) {
    if (component.file === rendererFile) {
      imports = rendererImports;
      continue;
    }
    if ([...imports.values()].includes(component.name)) {
      break;
    }
    target = component;
    const source = await selection.sourceOf(component.file);
    if (source === undefined) {
      break;
    }
    imports = astroImports(source);
  }
  return target === undefined ? undefined : { host, target };
}

// The `.astro` files a source imports: the tag each is bound to, and the file's name. Type imports name no component.
function astroImports(source: string): ReadonlyMap<string, string> {
  const imports = new Map<string, string>();
  for (const match of source.matchAll(/^\s*import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)\.astro['"]/gm)) {
    const [, tag, specifier] = match;
    if (tag !== undefined && specifier !== undefined) {
      imports.set(tag, specifier.split('/').pop() ?? specifier);
    }
  }
  return imports;
}
