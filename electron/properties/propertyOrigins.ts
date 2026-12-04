import ts from 'typescript';
import { assert } from '../../shared/core/assert';
import type { PropertyOrigin, PropertySource } from '../../shared/properties/propertyEditing';
import { propertyKey, syntaxNodes } from './propertySyntax';
import type { PropertySyntax } from './propertySyntax';

type Declaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration;
interface Work {
  readonly node: ts.Node;
  readonly owner: string;
}
export interface PropertyOrigins {
  readonly members: ReadonlyMap<string, readonly ts.PropertySignature[]>;
  readonly origin: (name: string, binding: ts.BindingElement | undefined) => PropertyOrigin;
}

// Trace only the prop contract graph: similarly named fields in unrelated objects are not sources.
// Props is authoritative; a widened Astro.props assertion supplies missing fields only.
export function readPropertyOrigins(document: PropertySyntax): PropertyOrigins {
  const declarations = new Map<string, Declaration>();
  for (const statement of document.syntax.statements) {
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
      declarations.set(statement.name.text, statement);
    }
  }
  // The frontmatter's own node count bounds every walk below: a component may declare any number of props.
  const nodes = syntaxNodes(document.syntax);
  const roots = [
    'Props',
    ...nodes
      .filter(ts.isAsExpression)
      .filter((node) => node.expression.getText() === 'Astro.props')
      .map((node) => node.type.getText()),
  ];
  const members = new Map<string, readonly ts.PropertySignature[]>();
  const sources = new Map<string, readonly PropertySource[]>();
  assert(roots.length <= nodes.length + 1, "Property origin roots are Props and the frontmatter's own assertions");
  for (const root of new Set(roots)) {
    const found = readOriginMembers(declarations.get(root), declarations, nodes.length);
    for (const [name, entries] of found) {
      if (!members.has(name)) {
        members.set(
          name,
          entries.map((entry) => entry.member),
        );
        sources.set(
          name,
          entries.map((entry) => originSource(document, entry.member, `${entry.owner}.${name}`, entry.member.type?.getText() ?? 'unknown')),
        );
      }
    }
  }
  assert(members.size <= nodes.length, 'Property origin fields are frontmatter nodes');
  return {
    members,
    origin: (name, binding) => ({
      declarations: sources.get(name) ?? [],
      ...(binding?.initializer
        ? {
            defaultValue: originSource(document, binding, `Astro.props.${name}`, binding.initializer.getText()),
          }
        : {}),
    }),
  };
}

interface OriginMember {
  readonly member: ts.PropertySignature;
  readonly owner: string;
}
/**
 * The members `root` declares, followed through aliases, unions and `extends`. `nodeCount` is the frontmatter's node
 * count: each node is expanded once (`seen`), and each queues at most its children and one declaration it references,
 * so the queue takes at most twice the nodes in, one root aside, and the walk ends there, whatever the file's size.
 */
function readOriginMembers(
  root: Declaration | undefined,
  declarations: ReadonlyMap<string, Declaration>,
  nodeCount: number,
): ReadonlyMap<string, readonly OriginMember[]> {
  const work: Work[] = root ? [{ node: root, owner: root.name.text }] : [];
  const seen = new Set<ts.Node>();
  const members = new Map<string, readonly OriginMember[]>();
  const stepsMax = 2 * nodeCount + 1;
  for (let count = 0; work.length > 0; count++) {
    assert(count < stepsMax, 'Property origin traversal visits each frontmatter node once');
    const item = work.pop();
    assert(item !== undefined, 'A property origin work item exists');
    if (seen.has(item.node)) {
      continue;
    }
    seen.add(item.node);
    if (ts.isPropertySignature(item.node)) {
      const name = propertyKey(item.node.name);
      if (name) {
        const previous = members.get(name) ?? [];
        assert(previous.length < nodeCount, 'Property sources are frontmatter nodes');
        members.set(name, [...previous, { member: item.node, owner: item.owner }]);
      }
    } else {
      for (const child of originChildren(item, declarations).reverse()) {
        work.push(child);
      }
      assert(work.length <= stepsMax, 'Property origin queue holds no more than the frontmatter can queue');
    }
  }
  assert(seen.size <= nodeCount, 'Property origin traversal expands frontmatter nodes only');
  return members;
}

function originChildren(item: Work, declarations: ReadonlyMap<string, Declaration>): Work[] {
  const { node, owner } = item;
  if (ts.isTypeAliasDeclaration(node)) {
    return [{ node: node.type, owner: node.name.text }];
  }
  if (ts.isInterfaceDeclaration(node)) {
    return [
      ...node.members.map((member) => ({ node: member, owner: node.name.text })),
      ...(node.heritageClauses ?? []).flatMap((clause) => clause.types).flatMap((type) => originReference(type.expression.getText(), declarations)),
    ];
  }
  if (ts.isTypeLiteralNode(node)) {
    return node.members.map((member) => ({ node: member, owner }));
  }
  if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) {
    return node.types.map((type) => ({ node: type, owner }));
  }
  if (ts.isParenthesizedTypeNode(node)) {
    return [{ node: node.type, owner }];
  }
  if (ts.isTypeReferenceNode(node)) {
    // Generic transformations can rename or omit fields; do not invent per-field provenance.
    return node.typeArguments ? [] : originReference(node.typeName.getText(), declarations);
  }
  return [];
}

function originReference(name: string, declarations: ReadonlyMap<string, Declaration>): Work[] {
  const declaration = declarations.get(name);
  return declaration ? [{ node: declaration, owner: name }] : [];
}

function originSource(document: PropertySyntax, node: ts.Node, label: string, expression: string): PropertySource {
  const offset = node.getStart(document.syntax);
  assert(offset >= 0, 'Property source offset is nonnegative');
  assert(offset <= document.frontmatter.length, 'Property source offset is inside frontmatter');
  return {
    label,
    expression,
    line: document.syntax.getLineAndCharacterOfPosition(offset).line + document.source.slice(0, document.start).split('\n').length,
  };
}
