// The shapes the Frontmatter manager reads a page into (readInventory.ts) and the problems its edits can meet.
// Every offset is the file's own UTF-16 offset, so an edit is stated against the bytes the page's edits are.
import type { RenameProblem } from '../variableRename';

/** A range of the file: `from` included, `to` excluded. */
export interface Span {
  readonly from: number;
  readonly to: number;
}

/** What an import brings in, read from its source path: which section lists it and which icon it wears. */
export type ImportGroup = 'asset' | 'component' | 'code' | 'data' | 'content' | 'style' | 'package' | 'astro';

/** The section of the Settings panel an import is listed in. */
export type ImportSection = 'assets' | 'components' | 'files';

export type ImportBindingKind = 'default' | 'namespace' | 'named';

/** One name an import binds: `arrow` in `import arrow from`, `c` in `import { b as c }`. */
export interface ImportBinding {
  readonly local: string;
  readonly kind: ImportBindingKind;
  /** The export it reads: `default`, `*`, or the exported name. */
  readonly imported: string;
  readonly typeOnly: boolean;
}

/** One import statement of the frontmatter. */
export interface ManagedImport {
  /** Its place among the frontmatter's imports, from 0. */
  readonly order: number;
  readonly group: ImportGroup;
  readonly spec: string;
  /** The source string, quotes included. */
  readonly specSpan: Span;
  readonly quote: '"' | "'";
  readonly bindings: readonly ImportBinding[];
  /** `import type …`: erased at build, so nothing on the page reads it at run time. */
  readonly typeOnly: boolean;
  /** The import attributes as written (`with { type: "json" }`), or undefined. */
  readonly attributes: string | undefined;
  /** The statement with the comment directly above it. */
  readonly statement: Span;
  readonly text: string;
}

/** A value written as data: what the Variables section shows as controls. Each part keeps where it is written. */
export type StaticValue =
  | { readonly kind: 'string'; readonly value: string; readonly quote: '"' | "'" | '`'; readonly span: Span }
  | { readonly kind: 'number'; readonly value: number; readonly span: Span }
  | { readonly kind: 'boolean'; readonly value: boolean; readonly span: Span }
  | { readonly kind: 'null'; readonly span: Span }
  /** A record's field that reads another top-level name or an import: `icon: featureFocus`. Only in a list of records. */
  | { readonly kind: 'reference'; readonly name: string; readonly span: Span }
  /** A record's field written as code, kept exactly as written: `text: lorem.replace("a", "b")`. Only in a list of records. */
  | { readonly kind: 'expression'; readonly text: string; readonly span: Span }
  | {
      readonly kind: 'array';
      readonly items: readonly StaticValue[];
      readonly span: Span;
      /** An item per line, as `[\n  "a",\n  "b",\n]` is written. */
      readonly multiline: boolean;
      readonly trailingComma: boolean;
    }
  | {
      readonly kind: 'object';
      readonly fields: readonly StaticField[];
      readonly span: Span;
      readonly multiline: boolean;
      readonly trailingComma: boolean;
    };

export interface StaticField {
  readonly key: string;
  /** How the key is written: a bare name, or quoted. */
  readonly keyQuote: '"' | "'" | undefined;
  /** The field as written, from its key to the end of its value. */
  readonly span: Span;
  readonly value: StaticValue;
}

/** Why a variable's value is not shown as data: it is code, and only the code editor writes it. */
export type CodeReason = 'call' | 'await' | 'spread' | 'template' | 'expression' | 'deep' | 'large' | 'none' | 'destructured' | 'shared';

export type VariableValue = { readonly kind: 'data'; readonly value: StaticValue } | { readonly kind: 'code'; readonly reason: CodeReason };

/** One top-level `const`, `let` or `var` declarator. */
export interface ManagedVariable {
  readonly name: string;
  readonly keyword: 'const' | 'let' | 'var';
  /** The whole declaration with the comment above it; for `const a = 1, b = 2` the shared declaration. */
  readonly statement: Span;
  readonly text: string;
  /** The initializer as written, or undefined for `let x;`. */
  readonly valueSpan: Span | undefined;
  readonly value: VariableValue;
  /** Whether other declarators share its declaration, which then moves and goes only as a whole. */
  readonly shared: boolean;
}

/** One top-level statement, in order, with what it declares and what it reads while the frontmatter runs. */
export interface TopStatement {
  readonly kind: 'import' | 'declaration' | 'function' | 'other';
  readonly span: Span;
  readonly declares: readonly string[];
  /** Top-level names read where the statement runs, not inside a function it defines. */
  readonly reads: readonly string[];
}

/** One place a name is read or a component is drawn. */
export interface Usage {
  readonly name: string;
  readonly span: Span;
  /** 1-based line in the file. */
  readonly line: number;
  readonly place: 'frontmatter' | 'template';
  readonly form: 'read' | 'tag';
  /** The component node a tag opens, for a tag. */
  readonly nodeId: string | undefined;
  readonly excerpt: string;
}

/** Everything the manager shows about one page. */
export interface FrontmatterInventory {
  /** The frontmatter's code between its fences; undefined for a page without one. */
  readonly frontmatter: Span | undefined;
  /** False when the frontmatter does not parse: the sections are read-only and say so. */
  readonly valid: boolean;
  readonly imports: readonly ManagedImport[];
  readonly variables: readonly ManagedVariable[];
  readonly statements: readonly TopStatement[];
  /** Imports and variables past the bounds, listed in the code only. */
  readonly importsOmitted: number;
  readonly variablesOmitted: number;
  /** Where each top-level name is used, the declaration itself left out; at most usagesListedMax each. */
  readonly usages: ReadonlyMap<string, readonly Usage[]>;
  /** How many times each name is used, exact. */
  readonly usageCounts: ReadonlyMap<string, number>;
  /** Components drawn inside code the template keeps as code, where no tag can be placed. */
  readonly codeTags: ReadonlySet<string>;
}

/** Why an edit is refused. The editor words each code; nothing is written. */
export type ManagerProblem =
  | { readonly code: 'invalid-name'; readonly name: string }
  | { readonly code: 'reserved-word'; readonly name: string }
  | { readonly code: 'name-taken'; readonly name: string }
  | { readonly code: 'tag-name-case'; readonly name: string }
  | { readonly code: 'rename-refused'; readonly problem: RenameProblem }
  | { readonly code: 'frontmatter-invalid' }
  | { readonly code: 'not-found' }
  | { readonly code: 'uses-in-code'; readonly name: string; readonly lines: readonly number[] }
  /** `reader` reads `read` while the frontmatter runs, so `read` must stay above it. */
  | { readonly code: 'order-dependency'; readonly reader: string; readonly read: string }
  | { readonly code: 'shared-declaration'; readonly name: string }
  | { readonly code: 'not-data'; readonly name: string }
  | { readonly code: 'not-an-asset'; readonly path: string }
  | { readonly code: 'same-source' }
  | { readonly code: 'guard-frontmatter' }
  | { readonly code: 'guard-dangling'; readonly name: string }
  | { readonly code: 'guard-fence' }
  | { readonly code: 'no-change' };

export type ManagerPlan = { readonly ok: true; readonly changes: readonly TextChange[] } | { readonly ok: false; readonly problem: ManagerProblem };

/** Bytes to change, in the file's UTF-16 offsets. */
export interface TextChange {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}
