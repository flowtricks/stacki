// The mutable tree is the existing editor protocol. Keep its mutation local to
// parser construction and chunk resolution until the planned intent conversion.
// Kind-specific payloads remain a union so serializers cannot invent a node.
import type { Attr, AttrSpan, CondGuard } from '../../shared/page/pageNode';
import type { FrontmatterModel } from '../../shared/page/frontmatterSource';
import type { CodeKind, ComputedDefault, PropFieldUsage, PropItemKind, PropShapeField, PropValueType } from '../../shared/properties/propSchema';
import type { SchemaFieldType } from '../../shared/properties/propModelSchema';

interface NodeMetadata {
  id?: string;
  source?: string | undefined;
  blankBefore?: number;
  blankAfter?: number;
  start?: number;
  end?: number;
  mdSource?: string;
  props?: Record<string, Attr> | undefined;
  attrOrder?: readonly string[] | undefined;
  attrSource?: string;
  attrSpans?: readonly AttrSpan[];
}

type NodeFields =
  | {
      kind: 'component' | 'element';
      name: string;
      children: ParserNode[] | undefined;
      shorthand?: boolean;
      tightClose?: boolean;
      openVoid?: boolean;
      closeSource?: string;
      dynamicTag?: boolean;
      astroAsset?: boolean;
      chunkFile?: string;
      chunkAggregate?: boolean;
    }
  | { kind: 'text' | 'expr' | 'raw-line'; value: string }
  /** `script`: a JavaScript comment beside a branch's markup, written bare (shared CommentNode.script). */
  | { kind: 'comment'; value: string; jsx?: boolean; script?: 'block' | 'line' }
  | { kind: 'raw'; name: string; inner: string }
  | {
      kind: 'map';
      head: string;
      children: ParserNode[];
      headSource?: string;
      body?: readonly string[];
      bodyParts?: readonly string[];
      bare?: boolean;
      /** The body's `<>` / `<Fragment>` wrapper, unwrapped into children (shared MapNode.fragment). */
      fragment?: '<>' | 'Fragment';
      /** Array steps after the loop call that leave each item as it renders (shared MapNode.tail). */
      tail?: string | undefined;
    }
  | { kind: 'function'; parts: readonly string[]; children: ParserNode[] }
  | { kind: 'cond'; op: '?' | '&&'; test: string; children: ParserNode[]; guard?: CondGuard }
  | { kind: 'branch'; name: 'then' | 'else'; children: ParserNode[] }
  | { kind: 'chunk-group'; name: string; chunkFile: string; children: ParserNode[] };

type UnionKeys<T> = T extends object ? keyof T : never;
// Missing fields are readable as undefined but cannot be assigned. This keeps
// legacy feature probes honest without accepting mixed node payloads.
type CompleteVariant<T, Keys extends PropertyKey> = T extends object ? T & { [Key in Exclude<Keys, keyof T>]?: never } : never;

export type ParserNode = NodeMetadata & CompleteVariant<NodeFields, UnionKeys<NodeFields>>;
export type MapNode = Extract<ParserNode, { kind: 'map' }>;
export type FunctionNode = Extract<ParserNode, { kind: 'function' }>;
export type CondNode = Extract<ParserNode, { kind: 'cond' }>;
export type BranchNode = Extract<ParserNode, { kind: 'branch' }>;
export type ValueNode = Extract<ParserNode, { value: string }>;

export interface ParseBail {
  readonly what: string;
  readonly near: string;
}
export type ParsedTemplate =
  | { readonly clean: true; readonly nodes: ParserNode[]; readonly trailingBlank: number }
  | { readonly clean: false; readonly nodes: ParserNode[]; readonly trailingBlank?: never };

export interface ParserPageModel extends FrontmatterModel {
  readonly hadFrontmatter: boolean;
  readonly trailingBlank: number;
  readonly eol: '\n' | '\r\n';
  readonly nodes: ParserNode[];
  readonly bodyStart?: number;
}
export type ParsedPage =
  { readonly editable: true; readonly model: ParserPageModel } | { readonly editable: false; readonly reason: string; readonly bail: ParseBail | undefined };

export interface NumberRules {
  min?: number;
  max?: number;
  step?: number;
  minExclusive?: boolean;
  maxExclusive?: boolean;
}
export interface DefaultRule {
  readonly prop: string;
  readonly is: string;
  readonly then: string;
  readonly otherwise: string;
}
export interface UnionBranch {
  readonly forbids: readonly string[];
  readonly pins: Readonly<Record<string, readonly string[]>>;
  readonly defaults: Readonly<Record<string, string | number>>;
  readonly rules: Readonly<Record<string, DefaultRule>>;
  readonly docs: Readonly<Record<string, string>>;
}
export interface PropUnion {
  readonly names: readonly string[];
  readonly branches: readonly UnionBranch[];
}
// What a value set in code is: an object (edited as its fields when they are
// simple), a function (an action, never typed into a field) or a type that says
// nothing a field could fill in (`any`, `unknown`, a promise). Lists carry none.
export type { CodeKind } from '../../shared/properties/propSchema';
export interface SchemaField extends NumberRules {
  readonly name: string;
  type: SchemaFieldType;
  optional: boolean;
  default: string | number | boolean | undefined;
  defaultExpr?: boolean;
  // The project file an expression default imports ("src/assets/hero.webp").
  readonly defaultAsset?: string;
  // A default computed from other props (`label ?? named[variant]`), weighed per instance.
  readonly computedDefault?: ComputedDefault;
  hint?: string;
  readonly options?: readonly string[] | undefined;
  readonly numeric?: boolean | undefined;
  readonly expressionOptions?: readonly string[] | undefined;
  codeKind?: CodeKind | undefined;
  // The declared type as written, for the code row and the "Expects" line; only on props whose value is code.
  typeText?: string | undefined;
  // A collection's entry, a Date or an imported picture, which a control of its own writes as code.
  readonly valueType?: PropValueType;
  readonly doc?: string | undefined;
  readonly shape?: readonly PropShapeField[];
  readonly shapeIsList?: boolean;
  readonly itemKind?: PropItemKind;
  readonly unions?: readonly PropUnion[] | undefined;
  // The `@deprecated` notice, and whether the component reads the prop (shared/properties/propSchema.ts).
  readonly deprecated?: string;
  readonly usage?: PropFieldUsage;
  // The component this prop is handed to and takes its type from (shared/properties/propForwarding.ts).
  readonly forwardedFrom?: string;
}

export type RenderTag = { readonly tag: string; readonly prop?: string } | { readonly prop: string } | { readonly options: readonly string[] };

export type SourceLocation = { readonly file: string } | { readonly file: string; readonly startLine: number; readonly endLine: number };
