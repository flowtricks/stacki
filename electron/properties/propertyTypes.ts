import ts from 'typescript';
import { assert } from '../../shared/core/assert';
import { described, type Described } from '../../shared/properties/i18n/messageRef';
import { syntaxNodes } from '../parse/astroSyntax';
import { literalOptions } from '../../shared/properties/propertyOptions';

interface TypeWork {
  readonly node: ts.TypeNode;
  readonly aliases: readonly string[];
}

// Resolve local option aliases for visual controls without rewriting their declarations.
// Imported, generic, and recursive types retain their authored expression.
export function createPropertyTypeReader(document: ts.SourceFile): (type: ts.TypeNode) => string {
  const aliases = new Map<string, ts.TypeAliasDeclaration>();
  const duplicates = new Set<string>();
  for (const statement of document.statements) {
    if (ts.isTypeAliasDeclaration(statement)) {
      if (aliases.has(statement.name.text)) {
        duplicates.add(statement.name.text);
      }
      aliases.set(statement.name.text, statement);
    }
  }
  // Counted once per file: the bound of every resolution below, however many props and options the file declares.
  const nodeCount = syntaxNodes(document).length;
  return (type) => readPropertyType(type, { aliases, duplicates, nodeCount });
}

interface TypeScope {
  readonly aliases: ReadonlyMap<string, ts.TypeAliasDeclaration>;
  readonly duplicates: ReadonlySet<string>;
  /** The file's syntax nodes: a resolution that reuses no alias visits each at most once. */
  readonly nodeCount: number;
}

/**
 * The type as its literal options joined, or its authored text. Each step visits one type node of the file. An alias
 * reached twice on one path is a cycle and keeps the authored text; an alias reused across a union's members can
 * multiply the steps, so a resolution that needs more steps than the file has nodes keeps the authored text too,
 * a bound taken from the file, never a fixed option count.
 */
function readPropertyType(type: ts.TypeNode, scope: TypeScope): string {
  assert(scope.nodeCount >= 1, 'readPropertyType: the file has nodes');
  const work: TypeWork[] = [{ node: type, aliases: [] }];
  const values: string[] = [];
  for (let count = 0; work.length > 0; count++) {
    if (count >= scope.nodeCount) {
      return type.getText();
    }
    const item = work.pop();
    assert(item !== undefined, 'A pending type node exists');
    const children = expandPropertyType(item, scope.aliases, scope.duplicates);
    if (children === undefined) {
      return type.getText();
    }
    if (children.length === 0) {
      values.push(item.node.getText());
    } else {
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const child = children[index];
        assert(child !== undefined, 'readPropertyType: a child type exists');
        work.push(child);
      }
    }
  }
  assert(values.length <= scope.nodeCount, 'readPropertyType: each option is a node of the file');
  return values.join(' | ');
}

function expandPropertyType(
  item: TypeWork,
  aliases: ReadonlyMap<string, ts.TypeAliasDeclaration>,
  duplicates: ReadonlySet<string>,
): readonly TypeWork[] | undefined {
  const node = item.node;
  if (ts.isParenthesizedTypeNode(node)) {
    return [{ ...item, node: node.type }];
  }
  if (ts.isUnionTypeNode(node)) {
    return node.types.map((child) => ({ ...item, node: child }));
  }
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    const name = node.typeName.text;
    const alias = aliases.get(name);
    if (!alias || alias.typeParameters || node.typeArguments || duplicates.has(name)) {
      return undefined;
    }
    // A path holds each alias once, so it is no longer than the file's aliases.
    if (item.aliases.includes(name)) {
      return undefined;
    }
    assert(item.aliases.length < aliases.size, 'expandPropertyType: a path reuses no alias');
    return [{ node: alias.type, aliases: [...item.aliases, name] }];
  }
  if (ts.isLiteralTypeNode(node)) {
    return [];
  }
  const primitives = [ts.SyntaxKind.StringKeyword, ts.SyntaxKind.NumberKeyword, ts.SyntaxKind.BooleanKeyword];
  return primitives.includes(node.kind) ? [] : undefined;
}

/**
 * A member typed by a same-file alias of literal options (`theme?: Theme` with
 * `type Theme = "light" | "dark"`): the alias body is where its options are
 * written, so an options edit keeps the alias rather than inlining it. `uses`
 * counts every type reference to the alias in the file; above one, or when the
 * alias is exported, an edit changes other declarations too and the panel
 * says so.
 */
export interface OptionAlias {
  readonly declaration: ts.TypeAliasDeclaration;
  readonly uses: number;
  readonly exported: boolean;
}

export function optionAliasOf(document: ts.SourceFile, member: ts.PropertySignature): OptionAlias | undefined {
  const type = member.type;
  if (type === undefined || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName) || type.typeArguments !== undefined) {
    return undefined;
  }
  const name = type.typeName.text;
  const declarations = document.statements.filter(
    (statement) => (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) && statement.name.text === name,
  );
  const declaration = declarations[0];
  if (declarations.length !== 1 || declaration === undefined || !ts.isTypeAliasDeclaration(declaration)) {
    return undefined;
  }
  if (declaration.typeParameters !== undefined || literalOptions(declaration.type.getText()) === undefined) {
    return undefined;
  }
  const uses = typeReferenceCounts(document).get(name) ?? 0;
  assert(uses >= 1, 'The member itself references its alias');
  const exported = declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false;
  return { declaration, uses, exported };
}

/** What the panel says about editing an alias's options, when the edit reaches beyond this prop. */
export function optionAliasWarning(alias: OptionAlias): Described | undefined {
  const name = alias.declaration.name.text;
  if (alias.exported) {
    return described('props.contract.aliasExported', { name });
  }
  if (alias.uses > 1) {
    return described('props.contract.aliasUsed', { name, uses: alias.uses });
  }
  return undefined;
}

// Type references by name, counted in one walk per file: the panel asks for every option prop of a component, and a
// walk per prop would make a large component quadratic. A parsed file never changes, so its counts never go stale.
const referenceCounts = new WeakMap<ts.SourceFile, ReadonlyMap<string, number>>();

function typeReferenceCounts(document: ts.SourceFile): ReadonlyMap<string, number> {
  const cached = referenceCounts.get(document);
  if (cached !== undefined) {
    return cached;
  }
  const counts = new Map<string, number>();
  const nodes = syntaxNodes(document);
  for (const node of nodes) {
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      counts.set(node.typeName.text, (counts.get(node.typeName.text) ?? 0) + 1);
    }
  }
  assert(counts.size <= nodes.length, 'typeReferenceCounts: each name is counted from a node');
  referenceCounts.set(document, counts);
  return counts;
}
