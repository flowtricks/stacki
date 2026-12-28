// Heuristic static analysis powering the loop "Data" suggestions: top-level
// frontmatter declarations and imports, ancestor loop variables, and — by
// reading object literals — the keys nested inside them, so `service`
// suggests `service.tags` without executing any code.

import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { toRecord, toArray } from '../../shared/core/record';
import {
  parseDeclarations,
  parseDeclarationTypes,
  type ImportLike,
  mayHoldData,
  NON_DATA_EXT,
  TOOL_MODULE,
  type Destructure,
  parseDestructures,
  looksCallable,
  collectionCallIn,
  referenceCallIn,
} from './dataSource';
import { CODE_MARKER, codeMarker, entrySampleKey, marker, sampleAt, sampleKey, type TreeNode, sampleNode, literalNode, previewFields } from './dataSample';
import { englishText, messageRef, type TypedMessageRef } from '../../shared/properties/i18n/messageRef';
import { queriesInScope, namesInScope, type CollectionReader, type DataContext, type SchemaField, type ShapeMember, autoQueryName } from './dataScope';
import { IMPORTED_FILES_PART } from './dataParts';
import { declaredEntry, withDataFields, withEntryFields, type PickerCollection, type PickerCollections } from './entryFields';
import { isImageType } from './imagePropDefault';
import { derivedProp, imageImports, writtenValue, type WrittenScope } from './writtenValue';
import { loopSourcePath, parseLoopHead } from './loopSource';
import { loopIndexesOfCopy } from './loopSelection';
import type { LoopCopy } from './loopSelection';
import type { ImportedValue } from './importedValues';
import type { TemplateCodeName } from '../../shared/page/templateCodeTypes';
export {
  QUERY_MARK,
  type MarkedQuery,
  markedQueries,
  removeMarkedQuery,
  queriesInScope,
  namesInScope,
  type DataContext,
  type SchemaField,
  type ScopeChip,
  scopeChips,
  autoQueryName,
  collectionsInScope,
  type ImportedCall,
  importedCallsInScope,
  type SanityFetch,
  sanityFetchesInScope,
} from './dataScope';

export { sampleAt, sampleKey, type ReferenceNeed, referencesInScope, sampleKind, samplePreview, type TreeNode } from './dataSample';

export {
  parseDeclarations,
  type DeclarationSpan,
  findDeclaration,
  findImportOf,
  firstObjectIn,
  type ObjectEntry,
  objectEntries,
  type Destructure,
  parseDestructures,
  collectionCallIn,
  referenceCallIn,
} from './dataSource';

/**
 * The names an expression field can offer while it is typed, for the scope it
 * sits in: this file's props, its frontmatter values, the item of any loop
 * around it — the same things the data picker lists, flattened into labels and
 * carrying their preview as the note beside each one.
 *
 * Frontmatter names the tree leaves out (functions, imported components) come
 * after them: the picker can't offer those because they aren't data, but a
 * condition or an expression is free to name any of them.
 */
export function scopeCompletions(context: DataContext = {}): { label: string; detail: string }[] {
  const out: { label: string; detail: string }[] = [];
  const seen = new Set<string>();
  const add = (label: string | undefined, detail: string): void => {
    if (!label || seen.has(label)) {
      return;
    }
    seen.add(label);
    out.push({ label, detail });
  };
  // Every field the tree holds, however deep, in the tree's own order. A stack, so depth never grows the call stack.
  const walk = (roots: readonly TreeNode[]): void => {
    const pending = [...roots].reverse();
    for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
      add(node.path, node.preview ? String(node.preview).slice(0, 40) : (node.section ?? ''));
      for (let index = (node.children?.length ?? 0) - 1; index >= 0; index--) {
        const child = node.children?.[index];
        if (child !== undefined) {
          pending.push(child);
        }
      }
    }
  };
  try {
    walk(dataTree(context));
  } catch {
    /* a half-written frontmatter parses to nothing; the names below still do */
  }
  for (const name of namesInScope(context.frontmatter ?? '', context.imports ?? [])) {
    add(name, 'frontmatter');
  }
  return out;
}

// `const { Content, headings } = await render(post)` — made while the page
// renders, so there is nothing to sample. The shape is Astro's own and fixed,
// and the field names are the point: a table of contents is built out of
// heading.depth and heading.slug. Names and types only; no invented values.
const RENDER_SHAPE: Record<string, readonly { key: string; kind: string }[]> = {
  headings: [
    { key: 'depth', kind: 'number' },
    { key: 'slug', kind: 'text' },
    { key: 'text', kind: 'text' },
  ],
};

function shapeNode(name: string, fields: readonly { key: string; kind: string }[]): TreeNode {
  const item: TreeNode = {
    path: `${name}[0]`,
    key: '0',
    kind: 'object',
    preview: '',
    children: fields.map((field) => ({
      path: `${name}[0].${field.key}`,
      key: field.key,
      kind: field.kind,
      preview: '',
      children: undefined,
    })),
  };
  return { path: name, key: name, kind: 'list', preview: '', children: [item] };
}

// `const toc = headings.filter(h => h.depth < 4)` — fewer of the same thing.
// Whatever `headings` turned out to be, `toc` is that too, so the fields under
// one belong under the other.
// The pattern is assembled from two literal pieces only to fit the line width; each piece is a
// complete regular expression on its own, and the joined source is the original pattern.
const KEEPS_SHAPE = new RegExp(
  /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\.\s*/.source + /(filter|slice|sort|reverse|concat|toSorted|toReversed|flat)\s*\(/.source,
  '',
);

// `const featured = portfolio.find(…) ?? portfolio[0]` — ONE of the same thing.
// The picker knew `portfolio` was a list of entries and could open it, and knew
// nothing at all about `featured`: it offered it as a bare value with no fields
// under it, so the one entry the page is actually built around was the one
// thing you couldn't pick a title out of.
const PICKS_ONE = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(?:\.\s*(?:find|at|pop|shift)\s*\(|\[\s*\d+\s*\])/;

function addUnique(list: TreeNode[], node: TreeNode | undefined, seen: Set<string>): void {
  if (!node || seen.has(node.path)) {
    return;
  }
  seen.add(node.path);
  list.push(node);
}

// What a prop's declared type says one of these is made of. A component has
// no entry on the canvas to read real values from, so its own `interface
// Props` is the only description of its data there is — and a loop over
// `times?: ServiceTime[]` offered nothing at all without it.
function shapeChildren(field: SchemaField | undefined, base: string): TreeNode[] | undefined {
  if (!field?.shape?.length) {
    return undefined;
  }
  return shapeNodes(field, base, 1);
}

// The rows of a declared shape, a member that is a list or an object carrying
// the rows of its own (`items[0].children[0].title`), down to the depth a List
// property's item fields nest.
function shapeNodes(owner: Pick<ShapeMember, 'shape' | 'shapeIsList'>, base: string, depth: number): TreeNode[] {
  const shape = owner.shape ?? [];
  assert(depth <= LIMITS.treeDepthMax, 'shapeNodes: the shape nests within the tree bound');
  const fields = (at: string): TreeNode[] =>
    shape.map((member) => {
      const path = `${at}.${member.name}`;
      const nested = member.shape?.length && depth < LIMITS.treeDepthMax ? shapeNodes(member, path, depth + 1) : undefined;
      return {
        path,
        key: member.name,
        kind: nested ? (member.shapeIsList ? 'list' : 'object') : shapeMemberKind(member),
        preview: '',
        children: nested,
      };
    });
  // A list is written the way a sample of one is, so everything downstream —
  // the loop item's fields, the picker's own walk — reads it the same way.
  return owner.shapeIsList === true
    ? [
        {
          path: `${base}[0]`,
          key: '0',
          kind: 'object',
          preview: '',
          children: fields(`${base}[0]`),
        },
      ]
    : fields(base);
}

// What a member is called in the tree: its type, with the files a text member's format says it holds listed as images and a date as one.
function shapeMemberKind(member: ShapeMember): string {
  if (member.type === 'code') {
    return 'value';
  }
  if (member.format === 'image' || member.format === 'video' || member.format === 'file') {
    // i18n-ignore: a kind id that the picker maps to a message with treeKindLabel, not text drawn as it is.
    return 'image url';
  }
  return member.format === 'date' ? 'date' : (member.type ?? 'value');
}

// 1. This file's own props. Real values when the canvas is showing an entry
//    that carries them; the declared type otherwise.
function buildPropNodes(
  destructures: readonly Destructure[],
  schema: readonly SchemaField[],
  values: { readonly sample: unknown; readonly instance: DataContext['propsInstance'] },
  seen: Set<string>,
  collections: PickerCollections,
): TreeNode[] {
  const { sample, instance } = values;
  const props: TreeNode[] = [];
  const sampleRecord = toRecord(sample);
  const known = (name: string): boolean => sampleRecord !== undefined && Object.prototype.hasOwnProperty.call(sample, name);
  const renamed = new Set<string>();
  for (const destructure of destructures) {
    if (!/^Astro\.props\b/.test(destructure.from)) {
      continue;
    }
    // A renamed prop (`paddingTop: propPaddingTop`) is read by its local name,
    // the one the code can use, with the value and type of the prop itself.
    // Its prop name is then taken, so it is not listed again below as if it
    // were a name in scope.
    const prop = destructure.prop;
    if (prop !== destructure.name) {
      renamed.add(prop);
    }
    if (known(prop) && sampleRecord) {
      addUnique(props, withRenamedFrom(entryRows(destructure.name, sampleRecord[prop], collections), prop), seen);
      continue;
    }
    const field = schema.find((field) => field.name === prop);
    const shape = shapeChildren(field, destructure.name);
    const node: TreeNode = {
      path: destructure.name,
      key: destructure.name,
      kind:
        shape && field?.shapeIsList ? 'list' : destructure.kind === 'rest' ? 'rest props' : propTreeKind(field, destructure.name) || destructure.kind || 'prop',
      preview: '',
      children: shape,
    };
    // Rest props are whatever else the instance passes: no one value or default.
    addUnique(
      props,
      destructure.kind === 'rest'
        ? node
        : withRenamedFrom(withForwardedOptions(withPropValue(node, prop, { field, defaultText: destructure.defaultText, instance }), field), prop),
      seen,
    );
  }
  // A prop the file declares but destructures elsewhere (or reads off
  // Astro.props directly) is still a prop of this file.
  for (const field of schema) {
    if (seen.has(field.name) || renamed.has(field.name)) {
      continue;
    }
    addUnique(
      props,
      known(field.name) && sampleRecord
        ? entryRows(field.name, sampleRecord[field.name], collections)
        : withForwardedOptions(
            withPropValue(
              {
                path: field.name,
                key: field.name,
                kind: field.shape && field.shapeIsList ? 'list' : propTreeKind(field, field.name) || 'prop',
                preview: '',
                children: shapeChildren(field, field.name),
              },
              field.name,
              { field, defaultText: undefined, instance },
            ),
            field,
          ),
      seen,
    );
  }
  return props;
}

// A prop read by another name (`imageAlt: alt`) says which prop it is, under its
// name, so the row is not mistaken for a value of the file's own.
function withRenamedFrom(node: TreeNode, prop: string): TreeNode {
  if (prop === node.key) {
    return node;
  }
  return node.detailRef === undefined ? { ...node, detailRef: messageRef('editor.dataTree.fromProp', { name: prop }) } : node;
}

// The words a name ends in that make a prop typed only in code an image: `image`, `heroImage`, `img`.
const IMAGE_PROP_NAME = /(?:^|[a-z0-9_])(?:image|img|photo|picture|poster|thumbnail)$/i;

/**
 * The tree kind a declared prop is listed as: its schema type, except that an
 * image (typed `ImageMetadata`, or typed only in code under an image's name) is
 * an `image`, so its row wears the image icon rather than an unknown one.
 */
function propTreeKind(field: SchemaField | undefined, name: string): string | undefined {
  if (field === undefined) {
    return undefined;
  }
  const typeText = field.typeText ?? '';
  if (typeText.length <= IMAGE_TYPE_TEXT_CHARS_MAX) {
    if (isImageType(typeText)) {
      return 'image';
    }
  }
  if (field.type === 'other') {
    if (IMAGE_PROP_NAME.test(name)) {
      return 'image';
    }
  }
  return field.type;
}

// A declared type longer than this is not a plain `ImageMetadata`.
const IMAGE_TYPE_TEXT_CHARS_MAX = 512;

// The options shown in a row's detail line; a longer list ends in "…".
const DETAIL_OPTIONS_MAX = 6;

// A prop that takes its options from the component it is handed to says so
// under its name, with the options: "From Section: light, dark, brand". Picking
// where a value comes from is easier when the row says what values it holds.
function withForwardedOptions(node: TreeNode, field: SchemaField | undefined): TreeNode {
  const component = field?.forwardedFrom;
  const options = field?.options ?? [];
  if (component === undefined || options.length === 0) {
    return node;
  }
  const shown = options.slice(0, DETAIL_OPTIONS_MAX).join(', ') + (options.length > DETAIL_OPTIONS_MAX ? ', …' : '');
  assert(shown.length > 0, 'withForwardedOptions: a choice lists its options');
  return { ...node, detailRef: messageRef('editor.dataTree.optionsFrom', { component, options: shown }) };
}

// What a prop with no known value shows in the value column. Its default
// (the schema's, else the pattern's literal `= 40`) when it has one. Else,
// edited from an instance that does not pass it, a muted "not set": the
// instance gives it nothing. Else (no instance, or one that passes a value
// this cannot work out) the type word stays, as the kind with no preview.
function withPropValue(
  node: TreeNode,
  prop: string,
  from: { readonly field: SchemaField | undefined; readonly defaultText: string | undefined; readonly instance: DataContext['propsInstance'] },
): TreeNode {
  assert(node.preview === '', 'withPropValue: the prop has no value of its own yet');
  const passed = from.instance?.passed.includes(prop) ?? false;
  if (passed) {
    return node;
  }
  const fieldDefault = from.field?.default;
  if (fieldDefault !== undefined) {
    return { ...node, preview: typeof fieldDefault === 'string' ? JSON.stringify(fieldDefault) : String(fieldDefault) };
  }
  const literal = from.defaultText === undefined ? '' : literalNode(node.path, node.key, from.defaultText, 0).preview;
  if (literal !== '') {
    // Words read as a sampled value does (`"h2"`), whichever quotes the source used.
    const words = /^(['`])([\s\S]*)\1$/.exec(literal);
    return { ...node, preview: words === null ? literal : `"${words[2] ?? ''}"` };
  }
  return from.instance === undefined
    ? node
    : { ...node, note: englishText(messageRef('editor.dataTree.notSet')), noteRef: messageRef('editor.dataTree.notSet') };
}

// A reference followed through the data: `getEntry(post.data.author)` is this
// post's author, so the fields shown are that author's. Undefined when the
// declaration follows no reference the samples resolve.
function referenceNode(name: string, value: string, page: PageData, sample: unknown): TreeNode | undefined {
  const { samples, collections } = page;
  const ref = referenceCallIn(value);
  if (ref === undefined) {
    return undefined;
  }
  const at = sampleAt(sample, ref.path);
  const targetList = toArray(at);
  const target = targetList ? targetList.find((candidate) => toRecord(candidate)?.['collection']) : at;
  const targetRecord = toRecord(target);
  const targetCollection = targetRecord?.['collection'];
  const targetId = targetRecord?.['id'];
  if (typeof targetCollection !== 'string') {
    return undefined;
  }
  const resolved = samples[sampleKey(targetCollection, typeof targetId === 'string' ? targetId : undefined)];
  if (!resolved) {
    return undefined;
  }
  const many = ref.fn === 'getEntries';
  const node = entryRows(name, many ? [resolved] : resolved, collections);
  Object.assign(node, previewFields(messageRef(many ? 'editor.dataTree.collectionEntries' : 'editor.dataTree.collectionEntry', { name: targetCollection })));
  return node;
}

// 2. The frontmatter's own values, and one level of any object literal.
function buildValueNodes(
  decls: ReadonlyMap<string, string>,
  destructures: readonly Destructure[],
  page: PageData,
  sample: unknown,
  seen: Set<string>,
  valueSamples: Record<string, unknown> = {},
): TreeNode[] {
  const { imports, collections } = page;
  const values: TreeNode[] = [];
  // What each constant is read against: the props this instance passes (or their
  // defaults), the file's image imports, and the constants declared before it.
  const scope = writtenScopeOf(destructures, sample, imports);
  for (const [name, value] of decls) {
    if (looksCallable(value)) {
      continue; // getStaticPaths and friends are code, not data
    }
    // What a call to an import returned, as the dev server ran it: a CMS
    // query's real entries, with every field they carry.
    const returned = valueSamples[name];
    if (returned !== undefined && returned !== null) {
      addUnique(values, sampledValueNode(name, value, returned, collections), seen);
      continue;
    }
    // A collection read by name gets the real thing: one entry, sampled, with
    // the query's own shape around it — `getCollection` hands back a list.
    // An object or array written out (`{ campus: await getCollection(…) }`)
    // holds lists; it is not one itself.
    const written = /^[{[]/.test(value.trim());
    const call = written ? undefined : collectionCallIn(value);
    const read = call === undefined ? undefined : collectionCallNode(name, call, page);
    if (read !== undefined) {
      addUnique(values, read, seen);
      continue;
    }
    // A list the loop reader can follow to a collection, however the page
    // reshapes it on the way (a builder export's `queryItems(collections[…])`).
    const listed = value.includes('(') ? (written ? listsHolderNode(name, value, page) : collectionListNode(name, page)) : undefined;
    if (listed !== undefined) {
      addUnique(values, listed, seen);
      continue;
    }
    const referenced = referenceNode(name, value, page, sample);
    if (referenced !== undefined) {
      addUnique(values, referenced, seen);
      continue;
    }
    addUnique(values, writtenNode(name, value, scope), seen);
  }
  for (const destructure of destructures) {
    if (/^Astro\.props\b/.test(destructure.from)) {
      continue;
    }
    // `const { items } = await response.json()`: the render's own value.
    const destructured = valueSamples[destructure.name];
    if (destructured !== undefined && destructured !== null) {
      addUnique(values, entryRows(destructure.name, destructured, collections), seen);
      continue;
    }
    const shape = /\brender\s*\(/.test(destructure.from) ? RENDER_SHAPE[destructure.name] : undefined;
    addUnique(
      values,
      shape
        ? shapeNode(destructure.name, shape)
        : {
            path: destructure.name,
            key: destructure.name,
            kind: destructure.kind || 'value',
            preview: '',
            children: undefined,
          },
      seen,
    );
  }
  addImportNodes(values, decls, { imports, importedValues: page.importedValues, valueSamples }, seen);
  return values;
}

// A value under its name, with what the schema of each entry in it declares beside what was read.
function entryRows(name: string, value: unknown, collections: PickerCollections): TreeNode {
  return withEntryFields(sampleNode(name, name, value, 0), value, collections);
}

// The collection as a query that found nothing in it sees it.
const emptied = (collection: PickerCollection | undefined): PickerCollection | undefined =>
  collection === undefined ? undefined : { ...collection, count: 0 };

// `getCollection("blog")`, `getEntry("blog", id)`: one entry, as it was read or, until one is, as its schema declares it.
// Undefined with neither, so the row says only what the code does.
function collectionCallNode(name: string, call: { readonly fn: string; readonly name: string }, page: PageData): TreeNode | undefined {
  const many = call.fn !== 'getEntry';
  const entry = page.samples[call.name];
  // "blog entries", not "1 item" — the sample is one of them, not all.
  const preview = previewFields(messageRef(many ? 'editor.dataTree.collectionEntries' : 'editor.dataTree.collectionEntry', { name: call.name }));
  if (entry) {
    return { ...entryRows(name, many ? [entry] : entry, page.collections), ...preview };
  }
  const declared = declaredEntry(many ? `${name}[0]` : name, many ? '0' : name, page.collections.get(call.name));
  if (declared === undefined) {
    return undefined;
  }
  return many ? { path: name, key: name, kind: 'list', children: [declared], ...preview } : { ...declared, ...preview };
}

// The row of a query that found nothing: what one of its entries would hold is in the collection's schema.
function withDeclaredEntry(node: TreeNode, collection: PickerCollection | undefined): TreeNode {
  const declared = declaredEntry(`${node.path}[0]`, '0', emptied(collection));
  return { ...node, children: declared === undefined ? undefined : [declared] };
}

// A value the render computed, sampled. One read from a collection by name
// keeps saying which: "stats entries" says where the list comes from, which
// "8 items" does not.
function sampledValueNode(name: string, declaration: string, sampled: unknown, collections: PickerCollections): TreeNode {
  const call = /^[{[]/.test(declaration.trim()) ? undefined : collectionCallIn(declaration);
  const read = entryRows(name, sampled, collections);
  const node = call !== undefined && toArray(sampled)?.length === 0 ? withDeclaredEntry(read, collections.get(call.name)) : read;
  if (call !== undefined) {
    Object.assign(
      node,
      previewFields(messageRef(call.fn === 'getEntry' ? 'editor.dataTree.collectionEntry' : 'editor.dataTree.collectionEntries', { name: call.name })),
    );
  }
  assert(node.path === name, 'A sampled value is named as the page names it');
  return node;
}

// Every import that may hold data, for a value read straight from one: what
// it held on the last render when the dev server has said
// (`import team from '../data/team.json'`), else the literal its module
// declares (`APP_VERSION` from `src/consts.ts`, importedValues.ts), else the
// name alone, marked "imported" with nothing to preview — a package's export
// or a computed value, which the picker can still bind to.
function addImportNodes(
  values: TreeNode[],
  decls: ReadonlyMap<string, string>,
  scope: {
    readonly imports: readonly ImportLike[];
    readonly importedValues: Readonly<Record<string, ImportedValue>>;
    readonly valueSamples: Record<string, unknown>;
  },
  seen: Set<string>,
): void {
  const before = values.length;
  for (const imp of scope.imports) {
    if (imp.name === undefined || imp.typeOnly === true || decls.has(imp.name)) {
      continue;
    }
    const node = importNode(imp.name, imp, scope.importedValues[imp.name], scope.valueSamples[imp.name]);
    if (node !== undefined) {
      assert(node.path === imp.name, 'An import is named as the file names it');
      // Listed under the frontmatter's "Imported files", not among the file's own variables.
      addUnique(values, { ...node, part: IMPORTED_FILES_PART }, seen);
    }
  }
  assert(values.length - before <= scope.imports.length, 'One node per import at most');
}

// A name in constant case (`APP_VERSION`, `MAX_ITEMS`): a value by
// convention, where a capitalised name with no underscore is a component.
const CONSTANT_CASE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

// The node one import gets, or undefined for one that is not data: markup,
// styles, media, Astro's own modules, and a component (a capitalised name)
// whose module did not show it to be a value. `LINKS` is capitalised too, and
// is listed because its module declares it as an object literal.
function importNode(name: string, imp: ImportLike, declared: ImportedValue | undefined, sampled: unknown): TreeNode | undefined {
  const path = imp.path ?? '';
  if (NON_DATA_EXT.test(path) || TOOL_MODULE.test(path)) {
    return undefined;
  }
  if (declared === undefined && !mayHoldData(imp) && !CONSTANT_CASE.test(name)) {
    return undefined;
  }
  // The render's own value wins: it is what the canvas is showing.
  if (sampled !== undefined && sampled !== null) {
    return sampleNode(name, name, sampled, 0);
  }
  // Where it comes from says more than "imported": the module, as the file names it.
  const from = `from ${path}`;
  if (declared === undefined) {
    return {
      path: name,
      key: name,
      kind: 'imported',
      preview: path === '' ? '' : from,
      ...(path === '' ? {} : { previewRef: messageRef('editor.dataTree.from', { path }) }),
      children: undefined,
    };
  }
  switch (declared.kind) {
    case 'function':
      return {
        path: name,
        key: name,
        kind: 'function',
        preview: englishText(functionPreviewRef(path)),
        previewRef: functionPreviewRef(path),
        children: undefined,
        unbindable: englishText(messageRef('editor.dataTree.unbindable', { name })),
        unbindableRef: messageRef('editor.dataTree.unbindable', { name }),
      };
    case 'data':
      return sampleNode(name, name, declared.value, 0);
    case 'literal': {
      const node = literalNode(name, name, declared.text, 0);
      return node.kind === 'value' ? { ...node, kind: 'imported', preview: from, previewRef: messageRef('editor.dataTree.from', { path }) } : node;
    }
    default: {
      const exhaustive: never = declared;
      return exhaustive;
    }
  }
}

// A value that is another value narrowed — `headings.filter(…)` — gets that
// value's fields. Done after everything else is in, so it doesn't matter
// which was declared first. Returns new lists; a value derived from one
// derived earlier sees the fields it was given (the lookup is updated as it
// goes, in declaration order).
function withDerivedShapes(
  decls: ReadonlyMap<string, string>,
  props: readonly TreeNode[],
  values: readonly TreeNode[],
): { readonly props: TreeNode[]; readonly values: TreeNode[] } {
  const byName = new Map<string, TreeNode>();
  // By identity: a prop and a value may share a path.
  const replaced = new Map<TreeNode, TreeNode>();
  for (const node of [...props, ...values]) {
    byName.set(node.path, node);
  }
  for (const [name, value] of decls) {
    const node = byName.get(name);
    if (!node || node.children) {
      continue;
    }
    const shaped = derivedShape(node, String(value).trim(), byName);
    if (shaped !== undefined) {
      byName.set(name, shaped);
      replaced.set(node, shaped);
    }
  }
  const latest = (node: TreeNode): TreeNode => replaced.get(node) ?? node;
  const derived = { props: props.map(latest), values: values.map(latest) };
  assert(derived.props.length === props.length, 'Deriving shapes keeps every prop');
  assert(derived.values.length === values.length, 'Deriving shapes keeps every value');
  return derived;
}

// The fields `node` takes from the value its declaration narrows or picks
// from, or undefined when it reads no known shape.
function derivedShape(node: TreeNode, declaration: string, byName: ReadonlyMap<string, TreeNode>): TreeNode | undefined {
  const name = node.path;
  const match = declaration.match(KEEPS_SHAPE);
  const baseName = match?.[1];
  const base = baseName !== undefined ? byName.get(baseName) : undefined;
  if (base?.children) {
    const children = rebase(base.children, base.path, name);
    return { ...node, kind: base.kind, preview: base.preview, ...(base.previewRef === undefined ? {} : { previewRef: base.previewRef }), children };
  }
  // One OF a list is one of whatever the list holds, so the fields to show
  // are the item's — `featured` opens onto the same fields as `portfolio`'s
  // first entry, because that is what it is.
  const one = declaration.match(PICKS_ONE);
  const oneName = one?.[1];
  const from = oneName !== undefined ? byName.get(oneName) : undefined;
  const item = from?.kind === 'list' && from.children?.length === 1 ? from.children[0] : undefined;
  if (!item?.children) {
    return undefined;
  }
  // "portfolio entries" describes the list; this is one of them.
  const preview = /\bentries$/.test(from?.preview ?? '') ? (from?.preview ?? '').replace(/\bentries$/, 'entry') : item.preview || '';
  // The list's "portfolio entries" reference becomes the singular for one of them; any other preview keeps the item's own.
  const listRef = from?.previewRef;
  const previewRef = listRef?.key === 'editor.dataTree.collectionEntries' ? messageRef('editor.dataTree.collectionEntry', listRef.params) : item.previewRef;
  return {
    ...node,
    kind: item.kind,
    preview,
    ...(item.mayBeMissing === true ? { mayBeMissing: true } : {}),
    ...(previewRef === undefined ? {} : { previewRef }),
    children: rebase(item.children, item.path, name),
  };
}

// 4. Every other collection in the project, whether or not this page reads
//    one. Data anywhere in the site is reachable from here: picking from one
//    of these writes the query that fetches it, and the path is then an
//    ordinary binding like any other.
function buildCollectionNodes(
  collections: readonly PickerCollection[],
  fm: string,
  imports: readonly ImportLike[],
  samples: Record<string, unknown>,
  seen: Set<string>,
): TreeNode[] {
  const out: TreeNode[] = [];
  const queried = queriesInScope(fm);
  const taken = namesInScope(fm, imports);
  for (const collection of collections) {
    if (queried.has(collection.name)) {
      continue; // already read here, so it is above
    }
    const identifier = autoQueryName(collection.name, taken);
    taken.add(identifier);
    const entry = samples[collection.name];
    const children = collectionEntryNodes(identifier, collection, samples);
    const node: TreeNode = { path: identifier, key: collection.name, kind: 'list', preview: '', children };
    Object.assign(
      node,
      previewFields(
        collection.count === undefined ? messageRef('editor.dataTree.collection') : messageRef('editor.dataTree.entryCount', { count: collection.count }),
      ),
    );
    node.section = 'collections';
    // Browsed one entry at a time (DataPicker's pager), across the whole
    // collection: an entry not read yet is asked for when it is stepped to.
    // Without a count there is nothing to step through but what was read.
    const entryCount = collection.count ?? children?.length ?? 0;
    if (entryCount > 1) {
      node.entryCount = entryCount;
    }
    // What picking anything under this node has to write first.
    node.query = { collection: collection.name, name: identifier };
    // Nothing fetched yet: the picker asks for it when this row is opened,
    // rather than the app loading every collection in the project up front.
    node.lazy = !entry;
    if (collection.count === 0 && children === undefined) {
      node.noEntries = true;
    }
    addUnique(out, node, seen);
  }
  return out;
}

// The entries of a project collection the app has read, each at its place in
// the collection: `stats[2]` is the third entry of getCollection('stats'), as
// the query the pick writes will read it. The representative sample — the
// first entry a list would show — stands in for `[0]` until that exact entry
// has been read: they differ only when the first entry is a draft.
function collectionEntryNodes(identifier: string, collection: PickerCollection, samples: Record<string, unknown>): TreeNode[] | undefined {
  const indexes = new Set<number>();
  const prefix = `${collection.name}[`;
  for (const key of Object.keys(samples)) {
    const match = key.startsWith(prefix) ? /^\[(\d+)\]$/.exec(key.slice(collection.name.length)) : undefined;
    const index = match?.[1] === undefined ? undefined : Number(match[1]);
    if (index !== undefined && (collection.count === undefined || index < collection.count)) {
      indexes.add(index);
    }
  }
  if (samples[collection.name] !== undefined) {
    indexes.add(0);
  }
  assert(indexes.size <= LIMITS.treeNodesMax, 'Collection entries exceed the node limit');
  const nodes = [...indexes]
    .sort((left, right) => left - right)
    .map((index) => {
      const entry = samples[entrySampleKey(collection.name, index)] ?? (index === 0 ? samples[collection.name] : undefined);
      const node = sampleNode(`${identifier}[${index}]`, String(index), entry, 1);
      return collection.fields === undefined ? node : withDataFields(node, 'data', collection.fields);
    });
  // Nothing read at the first place: what its schema declares, until an entry is there to read.
  const declared = indexes.has(0) ? undefined : declaredEntry(`${identifier}[0]`, '0', collection);
  if (declared !== undefined) {
    nodes.unshift(declared);
  }
  assert(
    nodes.every((node) => node.path.startsWith(`${identifier}[`)),
    'Collection entries are written under the query name',
  );
  return nodes.length > 0 ? nodes : undefined;
}

// Every field any entry in a list has, each shown with a value from the entry
// being looked at — `at`, which the item's own arrows step — and from whichever
// other entry has it when that one doesn't. A field the first entry left out is
// still a field of the item; a value from another entry is better than a blank
// row; and which entry you are reading is a thing you can move.
function everyField(entries: readonly TreeNode[] | undefined, at = 0): TreeNode[] | undefined {
  const first = entries?.[0];
  if (!first) {
    return undefined;
  }
  const out: TreeNode[] = [];
  const seenKeys = new Set<string>();
  // The entry being read leads, in its own order, so stepping to it shows what
  // it holds rather than what the first one holds.
  const chosen = entries[at];
  const order = chosen !== undefined && at !== 0 ? [chosen, ...entries] : entries;
  for (const entry of order) {
    // Written as a field of the FIRST entry, whatever entry it came from —
    // the whole branch, not just its top: the tree is rebased onto the loop's
    // item name from there, and a path through `[3]` would name one particular
    // service rather than the item.
    const home = entries[at] ?? first;
    const kids = entry === home ? (entry.children ?? []) : (rebase(entry.children, entry.path, home.path) ?? []);
    for (const child of kids) {
      if (seenKeys.has(child.key)) {
        continue;
      }
      seenKeys.add(child.key);
      out.push(child);
    }
  }
  return out.length ? out : undefined;
}

// 3. Loop items, resolved against everything above: an enclosing
//    `posts.map((post) => …)` hands `post` one element of `posts`, so the
//    item shows that element's fields with its values. Resolved outermost
//    first, because an inner loop's list is often a field of an outer item
//    (`item.pastors.map((pastor) => …)`), then listed innermost first.
function buildLoopNodes(
  ancestorHeads: readonly string[],
  props: readonly TreeNode[],
  values: readonly TreeNode[],
  itemIndex: Record<string, number> | undefined,
  selection: LoopCopy | undefined,
  selectedItems: readonly (number | undefined)[] | undefined,
  seen: Set<string>,
): TreeNode[] {
  // The pager's own choices win; what the canvas selection is in fills the rest.
  // Counts come from a first read with only the pager's choices, since an inner
  // list is a field of the outer item and is sized by it.
  const first = resolveLoops(ancestorHeads, props, values, itemIndex);
  // The passes the preview marks are what the canvas says; the copy's place is the guess for a page that marks none.
  const marked = selectedItems !== undefined && selectedItems.length === ancestorHeads.length ? selectedItems : undefined;
  const indexes = marked === undefined ? (selection === undefined ? undefined : loopIndexesOfCopy(selection, first.counts)) : marked;
  const settled = indexes === undefined ? first : resolveLoops(ancestorHeads, props, values, withSelectionIndexes(first.items, indexes, itemIndex));
  const resolved = settled.nodes;
  assert(resolved.length <= ancestorHeads.length, 'One loop item per loop head at most');
  // Innermost first: the loop you are standing in is the one whose item you
  // are most likely reaching for, and an outer loop is further away in every
  // sense.
  const loops: TreeNode[] = [];
  for (const nodes of [...resolved].reverse()) {
    for (const node of nodes) {
      addUnique(loops, node, seen);
    }
  }
  return loops;
}

// The pager's choices, with each loop the selection is in filled in beside them.
function withSelectionIndexes(
  items: readonly (string | undefined)[],
  indexes: readonly (number | undefined)[],
  manual: Record<string, number> | undefined,
): Record<string, number> {
  assert(items.length === indexes.length, 'withSelectionIndexes: one index per loop');
  const merged: Record<string, number> = {};
  for (let position = 0; position < items.length; position++) {
    const name = items[position];
    const index = indexes[position];
    if (name !== undefined && index !== undefined) {
      merged[name] = index;
    }
  }
  return { ...merged, ...manual };
}

interface ResolvedLoops {
  readonly nodes: TreeNode[][];
  /** The item name of each head, or undefined for a head the picker cannot read. */
  readonly items: (string | undefined)[];
  /** How many elements each head's list holds, or undefined when it is not known. */
  readonly counts: (number | undefined)[];
}

function resolveLoops(
  ancestorHeads: readonly string[],
  props: readonly TreeNode[],
  values: readonly TreeNode[],
  itemIndex: Record<string, number> | undefined,
): ResolvedLoops {
  const byPath = new Map<string, TreeNode>();
  const index = (list: readonly TreeNode[], depth: number): void => {
    assert(depth <= LIMITS.treeDepthMax, 'Data tree exceeds depth limit');
    for (const node of list) {
      byPath.set(node.path, node);
      if (node.children) {
        index(node.children, depth + 1);
      }
    }
  };
  index(props, 0);
  index(values, 0);

  const nodes: TreeNode[][] = [];
  const items: (string | undefined)[] = [];
  const counts: (number | undefined)[] = [];
  for (const head of ancestorHeads) {
    const loop = parseLoopHead(String(head));
    if (loop === undefined) {
      // A loop the picker cannot read still repeats its markup: its size is unknown.
      items.push(undefined);
      counts.push(undefined);
      continue;
    }
    const { node: item, count } = loopItemNode(loop.item, loop.source, byPath, itemIndex);
    // The item shadows any outer name it repeats, fields and all.
    for (const path of [...byPath.keys()]) {
      if (path === loop.item || path.startsWith(`${loop.item}.`) || path.startsWith(`${loop.item}[`)) {
        byPath.delete(path);
      }
    }
    index([item], 0);
    const loopNodes = [item];
    if (loop.index !== undefined) {
      loopNodes.push({ path: loop.index, key: loop.index, kind: 'number', preview: '0', children: undefined });
    }
    nodes.push(loopNodes);
    items.push(loop.item);
    counts.push(count);
  }
  assert(items.length === ancestorHeads.length, 'resolveLoops: one item name per head');
  assert(counts.length === ancestorHeads.length, 'resolveLoops: one count per head');
  return { nodes, items, counts };
}

// What a loop hands `item`: one element of the list `source` names, with
// every field any element has. "no sample" when the list is not one the app
// has values for — the item is still offered, with whatever fields are known.
function loopItemNode(
  item: string,
  source: string,
  byPath: ReadonlyMap<string, TreeNode>,
  itemIndex: Record<string, number> | undefined,
): { readonly node: TreeNode; readonly count: number | undefined } {
  const named = loopSourcePath(source);
  const list = named === undefined ? undefined : byPath.get(named.path);
  // A list's elements are its children; so are an object's values, for
  // `Object.values(modules)`.
  const listed = named?.kind === 'values' ? list?.kind === 'object' : list?.kind === 'list';
  const entries = listed ? (list?.children ?? []) : [];
  const first = entries[0];
  // Which entry of the list the item is being read as. One list, one place
  // in it — the arrows on the row move it (see `nav` below).
  const at = Math.min(Math.max(itemIndex?.[item] ?? 0, 0), Math.max(entries.length - 1, 0));
  const shown = entries[at] ?? first;
  const node: TreeNode = {
    path: item,
    key: item,
    kind: first ? first.kind : 'loop item',
    preview: shown ? shown.preview : englishText(emptyLoopPreview(listed && list?.preview === '0 items' ? 'emptyList' : 'noSample')),
    ...(shown === undefined
      ? { previewRef: emptyLoopPreview(listed && list?.preview === '0 items' ? 'emptyList' : 'noSample') }
      : shown.previewRef === undefined
        ? {}
        : { previewRef: shown.previewRef }),
    // What the arrows on this row say, and what they have to step through.
    // Only when there is more than one entry to look at: a list of one, or a
    // shape with no values behind it at all, has nowhere to go.
    ...(entries.length > 1 ? { nav: { index: at, count: entries.length } } : {}),
    // Re-rooted onto the item's name: `posts[0].title` is `post.title` here.
    // Every entry contributes: a field the first one happens not to have — a
    // campus on one service and not another — is still a field of the item,
    // and leaving it out meant typing `service.campus` from memory to reach
    // a value the picker was already holding.
    children: shown ? rebase(everyField(entries, at), shown.path, item) : undefined,
  };
  assert(node.path === item, 'A loop item is named as its loop names it');
  return { node, count: shown === undefined ? undefined : entries.length };
}

/**
 * Everything in scope at the selection that a prop can be bound to, as a tree.
 *
 * context: {frontmatter, imports, ancestorHeads, propsSample, propsSchema}
 *   propsSample — the page's real Astro.props for the entry on the canvas,
 *                 from getStaticPaths (see page:dynamicPaths). Absent for a
 *                 static page or a component, where the shape is all there is.
 *   propsSchema — this file's own `interface Props`, so a component's props
 *                 still say what they are (`overlap` — boolean) without one.
 *   collectionSamples — {blog: <one sampled entry>}, so a page that lists a
 *                 collection shows what one of them holds.
 *
 * Ordered by what you are likeliest to want: this file's props, the item of
 * each enclosing loop, the frontmatter's own values, then imports.
 */
export function dataTree(context: DataContext | undefined): TreeNode[] {
  const fm = context?.frontmatter ?? '';
  const decls = parseDeclarations(fm);
  const destructures = parseDestructures(fm);
  const sample = context?.propsSample;
  const schema = context?.propsSchema ?? [];
  const samples = context?.collectionSamples ?? {};
  const imports = context?.imports ?? [];
  const collections: PickerCollections = new Map(
    (context?.projectCollections ?? context?.collections ?? []).map((collection) => [collection.name, collection]),
  );
  const seen = new Set<string>();

  const derived = withDerivedShapes(
    decls,
    buildPropNodes(destructures, schema, { sample, instance: context?.propsInstance }, seen, collections),
    buildValueNodes(
      decls,
      destructures,
      { frontmatter: fm, imports, samples, collections, reader: context?.collectionReader, importedValues: context?.importedValues ?? {} },
      sample,
      seen,
      context?.valueSamples,
    ),
  );
  const props = derived.props;
  // A frontmatter value written with a type (`const items: Item[] = …`) carries it, as a loop's code names do.
  const types = parseDeclarationTypes(fm);
  const typedValues = derived.values.map((node) => {
    const type = types.get(node.path);
    return type === undefined ? node : { ...node, declaredType: type };
  });
  const values = [...typedValues, ...buildCollectionNodes(context?.collections ?? [], fm, imports, samples, seen)];
  // Data files last: each root already carries its own section and the name
  // the import will read it as; one whose name another root took is left out.
  for (const node of context?.projectSources ?? []) {
    assert(node.importNeed !== undefined, 'A project source carries the import it needs');
    addUnique(values, node, seen);
  }
  const loops = buildLoopNodes(context?.ancestorHeads ?? [], props, values, context?.itemIndex, context?.selectedCopy, context?.selectedItems, seen);
  const declared = buildCodeNodes(context?.ancestorCode ?? [], seen);

  // The loop item leads: inside a loop, it is what the markup is FOR — every
  // field in there is a field of that item. Then this file's props, then
  // everything else it holds. Each root says which of those it is, so the
  // picker can head each group with where its data lives (dataPickerModel.ts).
  // What a loop's own code declares sits right under its item: it is that item's data, worked on.
  const tree = [...inSection(loops, 'loop'), ...inSection(declared, 'code'), ...inSection(props, 'props'), ...inSection(values, 'frontmatter')];
  assert(tree.length === loops.length + declared.length + props.length + values.length, 'Sectioning keeps every root');
  return tree;
}

// 3b. The names a loop's callback declares before its markup: `label` for `const label = item.title.toUpperCase()`.
//     Innermost loop first, as the items are; a name an inner loop declares again hides the outer one. A literal
//     shows its value, anything else what kind of value it is, since its value is only known when it runs.
function buildCodeNodes(names: readonly TemplateCodeName[], seen: Set<string>): TreeNode[] {
  const nodes: TreeNode[] = [];
  for (const entry of [...names].reverse()) {
    const read: TreeNode =
      entry.value === undefined
        ? { path: entry.name, key: entry.name, kind: entry.kind, preview: '', children: undefined }
        : { ...literalNode(entry.name, entry.name, entry.value, 0), kind: entry.kind };
    // The declared type, where one is written, is what the row says it holds when no value shows.
    const node: TreeNode = entry.type === undefined ? read : { ...read, declaredType: entry.type, ...(read.preview === '' ? { note: entry.type } : {}) };
    addUnique(nodes, node, seen);
  }
  assert(nodes.length <= names.length, 'buildCodeNodes: one row per name at most');
  return nodes;
}

// Roots without a section of their own take `section`; a project collection
// keeps 'collections', because it is not this file's data at all.
function inSection(nodes: readonly TreeNode[], section: string): TreeNode[] {
  return nodes.map((node) => (node.section === undefined ? { ...node, section } : node));
}

// `items1`, read through the loop reader to the collection it lists, with one
// sampled entry in the shape the page gives its items: `{ id, fields }` for a
// builder export's reshaped items, the entry itself otherwise.
function collectionListNode(name: string, page: PageData): TreeNode | undefined {
  const listed = page.reader?.listOf(name, page.frontmatter, page.imports);
  if (listed === undefined) {
    return undefined;
  }
  const collection = listed.collection;
  const entry = page.samples[collection];
  if (entry === undefined || entry === null) {
    return undefined;
  }
  const itemPath = listed.itemPath;
  const data = toRecord(entry)?.['data'];
  const id = toRecord(data)?.['_id'] ?? toRecord(entry)?.['id'];
  const item = itemPath[0] === 'fields' ? { id, fields: data } : entry;
  const read = sampleNode(name, name, [item], 0);
  const fields = page.collections.get(collection)?.fields;
  const holder = itemPath[0] === 'fields' ? 'fields' : 'data';
  const node = fields === undefined ? read : { ...read, children: read.children?.map((child) => withDataFields(child, holder, fields)) };
  Object.assign(node, previewFields(messageRef('editor.dataTree.collectionEntries', { name: collection })));
  assert(node.path === name, 'A collection list is named as the page names it');
  return node;
}

// `const collections = { "campus": …, "nav-links": … }`: an object written out
// whose entries are collection lists, each opening to one sampled item.
// Undefined when none of its entries is one.
function listsHolderNode(name: string, value: string, page: PageData): TreeNode | undefined {
  const keys = page.reader?.keysOf(value);
  if (keys === undefined) {
    return undefined;
  }
  const children: TreeNode[] = [];
  for (const key of keys) {
    const path = /^[A-Za-z_$][\w$]*$/.test(key) ? `${name}.${key}` : `${name}[${JSON.stringify(key)}]`;
    const node = collectionListNode(path, page);
    if (node !== undefined) {
      children.push({ ...node, key });
    }
  }
  assert(children.length <= keys.length, 'A holder lists at most one list per key');
  return children.length === 0
    ? undefined
    : {
        path: name,
        key: name,
        kind: 'object',
        preview: englishText(messageRef('editor.dataTree.lists', { count: children.length })),
        previewRef: messageRef('editor.dataTree.lists', { count: children.length }),
        children,
      };
}

// The page's frontmatter, imports and sampled entries, and the loop reader's
// answers about them when the app passes it in.
interface PageData {
  readonly frontmatter: string;
  readonly imports: readonly ImportLike[];
  readonly samples: Record<string, unknown>;
  readonly collections: PickerCollections;
  readonly reader: CollectionReader | undefined;
  readonly importedValues: Readonly<Record<string, ImportedValue>>;
}

// What can be looped over: a list, or a value whose shape the app cannot see
// and which may well be one (an import, a query result, a loop item). Text,
// numbers, dates and objects cannot.
const LOOPABLE = new Set(['list', 'value', 'imported', 'loop item', 'prop', 'rest props']);

export interface PickableNode extends TreeNode {
  pickable: boolean;
}

/**
 * The tree with only the branches that lead somewhere loopable, for the loop
 * editor's Data field. Ancestors are kept so the list can be reached — you
 * navigate through `post` and `post.data` to get to `post.data.tags` — but
 * they are marked unpickable, because looping over an object is not a thing.
 */
export function listsOnly(nodes: readonly TreeNode[] | undefined): PickableNode[] {
  return listsOnlyAt(nodes, 0);
}

function listsOnlyAt(nodes: readonly TreeNode[] | undefined, depth: number): PickableNode[] {
  assert(depth <= LIMITS.treeDepthMax, 'Data tree exceeds depth limit');
  const out: PickableNode[] = [];
  for (const node of nodes ?? []) {
    const children = listsOnlyAt(node.children, depth + 1);
    const pickable = LOOPABLE.has(node.kind);
    if (!pickable && !children.length) {
      continue;
    }
    out.push({ ...node, pickable, children: children.length ? children : undefined });
  }
  return out;
}

// `posts[0].data.title` seen from inside the loop is `post.data.title`.
function rebase(nodes: readonly TreeNode[] | undefined, from: string, to: string, depth = 0): TreeNode[] | undefined {
  assert(depth <= LIMITS.treeDepthMax, 'Data tree exceeds depth limit');
  if (!nodes) {
    return undefined;
  }
  return nodes.map((node) => ({
    ...node,
    path: to + node.path.slice(from.length),
    children: rebase(node.children, from, to, depth + 1),
  }));
}

// The row of a loop item with nothing to show: an empty list says so, a shape with no values says there is no sample.
function emptyLoopPreview(reason: 'emptyList' | 'noSample'): TypedMessageRef {
  return messageRef(reason === 'emptyList' ? 'editor.dataTree.noItems' : 'editor.dataTree.noSample');
}

// An imported function names the module it comes from when the file says which.
function functionPreviewRef(path: string): TypedMessageRef {
  return path === '' ? messageRef('editor.dataTree.function') : messageRef('editor.dataTree.functionFrom', { path });
}

interface DeclarationScope {
  readonly known: Map<string, unknown>;
  readonly images: ReadonlyMap<string, string>;
  /** The props, by the local name the code reads each by, and the prop each is. */
  readonly props: ReadonlyMap<string, string>;
}

// The values a frontmatter constant can be worked out from: each prop the file
// destructures from Astro.props, by its local name, as the instance passes it or
// as its default says; later constants add themselves as they are read.
function writtenScopeOf(destructures: readonly Destructure[], sample: unknown, imports: readonly ImportLike[]): DeclarationScope {
  const record = toRecord(sample);
  const known = new Map<string, unknown>();
  const props = new Map<string, string>();
  const images = imageImports(imports);
  for (const destructure of destructures) {
    if (/^Astro\.props\b/.test(destructure.from)) {
      if (destructure.kind !== 'rest') {
        props.set(destructure.name, destructure.prop);
        known.set(destructure.name, propValueOf(record, destructure, { known, images }));
      }
    }
  }
  assert(props.size <= destructures.length, 'writtenScopeOf: one prop per destructured name at most');
  return { known, images, props };
}

// A destructured prop's value: what the instance passes, else its default, else code nobody can read yet.
function propValueOf(record: Readonly<Record<string, unknown>> | undefined, destructure: Destructure, scope: WrittenScope): unknown {
  if (record !== undefined) {
    if (Object.prototype.hasOwnProperty.call(record, destructure.prop)) {
      return record[destructure.prop];
    }
  }
  if (destructure.defaultText !== undefined) {
    return writtenValue(destructure.defaultText, scope);
  }
  // The instance is known and does not pass it: the prop is undefined. With no instance, nobody can say.
  return record === undefined ? codeMarker(destructure.name) : undefined;
}

/**
 * A frontmatter constant's row. A literal keeps its literal row; anything else is
 * read as far as its scope allows (writtenValue.ts), so `const alt = imageAlt ??
 * "A pet"` shows the alt this instance passes, and code that cannot be read says
 * "set in code" with the code in its tooltip. A constant worked out from a prop
 * says which, under its name.
 */
function writtenNode(name: string, declaration: string, scope: DeclarationScope): TreeNode {
  const value = writtenValue(declaration, scope);
  scope.known.set(name, value);
  const literal = literalNode(name, name, declaration, 0);
  const computed = marker(value) === CODE_MARKER;
  const node = literal.kind === 'value' ? { ...sampleNode(name, name, value, 0), ...(computed ? { code: clipCode(declaration) } : {}) } : literal;
  assert(node.path === name, 'writtenNode: the row is the constant');
  const prop = derivedProp(declaration, scope.props);
  return prop === undefined ? node : { ...node, detailRef: messageRef('editor.dataTree.fromProp', { name: prop }) };
}

// A tooltip holds the code on one line; a longer declaration is clipped.
const DECLARATION_TOOLTIP_CHARS_MAX = 200;
const clipCode = (text: string): string => (text.length > DECLARATION_TOOLTIP_CHARS_MAX ? `${text.slice(0, DECLARATION_TOOLTIP_CHARS_MAX)}…` : text);
