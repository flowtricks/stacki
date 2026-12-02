// The design-token linter: raw values in CSS that should come from variables.
// It reads declarations only — a property, a colon, a value — and never a
// selector, so a fix can only ever swap a value: the selector, its scoping and
// every other byte stay as written (Stacki never rewrites a person's CSS
// scoping). Values inside `var(…)` (fallbacks included), variable definitions
// (`--x: 1rem`), keywords, the project's allowed raw values and units, and calc()
// whose parts are all variables are left alone. An allowed unit is judged token
// by token: `calc(1em + 2px)` still flags the 2px. Units are matched without case
// (`12PX` is px), quoted strings (`content: "10px"`) are text, not values, and a
// colour function built from a variable (`rgb(var(--r) 0 0)`) is not a raw colour.
import { assert } from '../core/assert';

/** The rules the linter applies; `.stacki/audits.json` supplies them (shared/properties/auditIgnores.ts TokenRules has this shape). */
export interface TokenRules {
  readonly properties: readonly string[];
  readonly colors: boolean;
  readonly px: boolean;
  readonly remOutsideVariables: boolean;
  readonly allowed: readonly string[];
  /** Whether raw widths and heights (SIZE_PROPERTIES) are flagged; off, they are fine as written whatever `properties` and the unit switches say. */
  readonly sizes: boolean;
  /** Units whose raw values are fine as written on every property: `em`, `%`. Compared lower-cased. */
  readonly allowedUnits: readonly string[];
}

/**
 * The width and height properties, physical and logical, with their min and max. A component's size is usually its own
 * (`.slider_marker { width: 0.75rem }`), not a design token, so these are flagged only when the project turns `sizes` on.
 */
export const SIZE_PROPERTIES: ReadonlySet<string> = new Set(
  ['width', 'height', 'inline-size', 'block-size'].flatMap((name) => [name, `min-${name}`, `max-${name}`]),
);

/** Whether `property` is one the rules cover: an exact name, or a `prefix*` pattern. */
export function coveredProperty(rules: Pick<TokenRules, 'properties'>, property: string): boolean {
  const name = property.toLowerCase();
  assert(name.length > 0, 'coveredProperty: a property has a name');
  return rules.properties.some((pattern) => (pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern.toLowerCase()));
}

export type TokenIssueKind = 'token-color' | 'token-value' | 'token-unit';

/** One raw value in one declaration, by its offsets in the text that was linted. */
export interface TokenIssue {
  readonly kind: TokenIssueKind;
  readonly property: string;
  /** The declaration's whole value, as written. */
  readonly value: string;
  /** The raw token: `#121212`, `12px`, `rgb(0 0 0 / 50%)`. */
  readonly token: string;
  readonly offset: number;
  /** The rule's selector (`.button:hover`), or empty for an inline style. */
  readonly selector: string;
}

/** Declarations one text may hold before the linter stops reading it. */
const DECLARATIONS_MAX = 20_000;
const TOKEN_ISSUES_MAX = 2_000;

// CSS units and function names are case-insensitive (`12PX`, `RGB()`), so both patterns are too.
const COLOR_RE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)/gi;
const NUMBER_RE = /(?<![\w#.-])-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|vh|vw|vmin|vmax|ch|ex|pt|svh|dvh|lvh|cqw|cqh)?(?![\w.%])/gi;

/** Every raw value in `text` (a stylesheet, a style block's inside, or an inline style's value) the rules flag. */
export function lintCss(text: string, settings: TokenRules): readonly TokenIssue[] {
  assert(text.length <= 10_000_000, 'lintCss: the text is inside the source bound');
  // `clean` is what a finding shows (comments blanked); `scan` also blanks every quoted string, so a `;`, a brace or a unit
  // inside `content: "a;b 10px"` is text, never a declaration or a value. Both keep the original offsets.
  const clean = blankComments(text);
  const scan = blankStrings(clean);
  const issues: TokenIssue[] = [];
  const declaration = /([A-Za-z-][\w-]*)\s*:\s*([^;{}]+?)\s*(?=;|}|$)/g;
  let count = 0;
  for (const match of scan.matchAll(declaration)) {
    count += 1;
    if (count > DECLARATIONS_MAX || issues.length >= TOKEN_ISSUES_MAX) {
      break;
    }
    const property = match[1] ?? '';
    const scanned = match[2] ?? '';
    const valueOffset = (match.index ?? 0) + match[0].indexOf(scanned, property.length);
    if (property.startsWith('--') || !looksLikeDeclaration(scan, match.index ?? 0)) {
      continue; // A variable definition is where raw values belong; anything else is a selector's colon.
    }
    const value = clean.slice(valueOffset, valueOffset + scanned.length);
    assert(value.length === scanned.length, 'lintCss: the shown value and the scanned one line up');
    issues.push(...declarationIssues({ property, value, scanned, valueOffset, selector: selectorAt(clean, match.index ?? 0) }, settings));
  }
  assert(issues.length <= TOKEN_ISSUES_MAX + 64, 'lintCss: issues are bounded');
  return issues;
}

// A declaration starts a statement: after `{`, `;`, the `}` of a nested rule before it (`.a { &:hover { … } padding: 2em }`) or
// the start of the text, not inside a selector. A selector after `}` never reaches here: the pattern needs its value to end at
// `;` or `}`, and a selector ends at `{`.
function looksLikeDeclaration(text: string, at: number): boolean {
  const before = text.slice(Math.max(0, at - 200), at).replace(/\s+$/, '');
  return before.length === 0 || before.endsWith('{') || before.endsWith(';') || before.endsWith('}');
}

function declarationIssues(
  declaration: {
    readonly property: string;
    /** As written, comments blanked: what the finding shows and a fix rewrites. */
    readonly value: string;
    /** The same with quoted strings blanked too: what is searched for raw values. */
    readonly scanned: string;
    readonly valueOffset: number;
    readonly selector: string;
  },
  settings: TokenRules,
): readonly TokenIssue[] {
  const { property, value, scanned, valueOffset, selector } = declaration;
  if (settings.allowed.includes(value.trim().toLowerCase())) {
    return [];
  }
  const urlFree = blankUrls(scanned);
  const outside = blankVariables(urlFree);
  const issues: TokenIssue[] = [];
  const taken: [number, number][] = [];
  const push = (kind: TokenIssueKind, token: string, at: number): void => {
    if (taken.some(([start, end]) => at < end && at + token.length > start)) {
      return;
    }
    taken.push([at, at + token.length]);
    issues.push({ kind, property, value, token, offset: valueOffset + at, selector });
  };
  if (settings.colors) {
    // Matched before variables are blanked, so `rgb(var(--r) 0 0)`, which holds a variable, is never cut down to a bogus
    // `rgb(   0 0)`; a colour that is itself inside a var() (a fallback, `var(--c, #fff)`) is blanked in `outside` and skipped.
    for (const match of urlFree.matchAll(COLOR_RE)) {
      const at = match.index ?? 0;
      if (outside.slice(at, at + match[0].length) === match[0]) {
        push('token-color', value.slice(at, at + match[0].length), at);
      }
    }
  }
  const size = SIZE_PROPERTIES.has(property.toLowerCase());
  if (size && !settings.sizes) {
    return issues.sort((left, right) => left.offset - right.offset); // Widths and heights are fine as written unless the project tracks them.
  }
  // A tracked size needs a variable whatever its unit, as a covered property does.
  const covered = size || coveredProperty(settings, property);
  for (const match of outside.matchAll(NUMBER_RE)) {
    const token = match[0];
    const at = match.index ?? 0;
    if (Number.parseFloat(token) === 0 || settings.allowed.includes(token.toLowerCase()) || insideCalculationFactor(outside, at, token)) {
      continue;
    }
    if (alwaysFine(token)) {
      continue; // 1 and 1px are hairlines and unit factors (`border-width: 1px`, `flex: 1`, `opacity: 1`), never a token.
    }
    if (allowedUnit(settings, token)) {
      continue; // The project writes this unit as is: `padding-inline-end: 3em` is fine.
    }
    const unit = token.toLowerCase();
    if (covered) {
      push('token-value', token, at);
    } else if (settings.px && unit.endsWith('px')) {
      push('token-unit', token, at);
    } else if (settings.remOutsideVariables && unit.endsWith('rem')) {
      push('token-unit', token, at);
    }
  }
  return issues.sort((left, right) => left.offset - right.offset);
}

// The raw numbers no project wants a variable for, whatever its settings: zero in any unit is skipped above, and here one,
// unitless or in px. Compared by value, so `1.0` and `01` are one too; `1.5px`, `10px` and `-1px` are not.
function alwaysFine(token: string): boolean {
  const unit = token.replace(/^-?(?:\d+\.?\d*|\.\d+)/, '').toLowerCase();
  if (Number.parseFloat(token) === 1) {
    return unit === '' || unit === 'px';
  }
  return false;
}

// Whether the token's unit is one the project allows as written. A unitless number has no unit to allow.
function allowedUnit(settings: Pick<TokenRules, 'allowedUnits'>, token: string): boolean {
  const unit = token.replace(/^-?(?:\d+\.?\d*|\.\d+)/, '').toLowerCase();
  assert(unit.length < token.length, 'allowedUnit: a token starts with its number');
  return unit.length > 0 && settings.allowedUnits.includes(unit);
}

// A unitless factor inside calc() (`calc(var(--x) * 2)`) scales a variable; it is not a raw size.
function insideCalculationFactor(value: string, at: number, token: string): boolean {
  if (/[a-z%]$/i.test(token)) {
    return false;
  }
  // The functions open at `at`, innermost last: inside calc() however deep its parentheses go.
  const open: string[] = [];
  const before = value.slice(0, at);
  for (let index = 0; index < before.length; index++) {
    const char = before[index];
    if (char === '(') {
      open.push(/([a-z-]*)$/i.exec(before.slice(0, index))?.[1]?.toLowerCase() ?? '');
    } else if (char === ')') {
      open.pop();
    }
  }
  return open.includes('calc');
}

/** The selector of the rule a declaration at `at` sits in: the text before its nearest enclosing `{`. */
export function selectorAt(text: string, at: number): string {
  assert(at >= 0, 'selectorAt: an offset');
  let depth = 0;
  for (let index = at - 1; index >= 0; index--) {
    const char = text[index];
    if (char === '}') {
      depth += 1;
    } else if (char === '{') {
      if (depth === 0) {
        const start = Math.max(text.lastIndexOf('}', index - 1), text.lastIndexOf('{', index - 1), text.lastIndexOf(';', index - 1)) + 1;
        return text.slice(start, index).replace(/\s+/g, ' ').trim();
      }
      depth -= 1;
    }
  }
  return '';
}

/** `text` with every comment blanked, so offsets still index the original. */
export function blankComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => ' '.repeat(comment.length));
}

/**
 * `text` with the inside of every quoted string blanked (the quotes kept), so offsets still index the original. A string ends at
 * its closing quote, an escape skipping the next character, or, unterminated, at the end of its line, as CSS ends a bad string.
 */
export function blankStrings(text: string): string {
  const out = text.replace(/(["'])((?:\\.|(?!\1)[^\\\n])*)(\1?)/g, (_quoted: string, quote: string, inner: string, close: string) => {
    return `${quote}${' '.repeat(inner.length)}${close}`;
  });
  assert(out.length === text.length, 'blankStrings: offsets are kept');
  return out;
}

// A url() names a file or an element (`url(#add)`): nothing inside it is a colour or a size. Offsets are kept.
function blankUrls(value: string): string {
  const out = value.replace(/\burl\(\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)"']*)\s*\)/gi, (url) => ' '.repeat(url.length));
  assert(out.length === value.length, 'blankUrls: offsets are kept');
  return out;
}

/** `value` with every `var(…)`, nested parentheses and all, blanked, so offsets still index the original. */
export function blankVariables(value: string): string {
  let out = value;
  for (let start = out.indexOf('var('); start !== -1; start = out.indexOf('var(', start + 1)) {
    let depth = 0;
    let end = start + 3;
    for (; end < out.length; end++) {
      const char = out[end];
      if (char === '(') {
        depth += 1;
      } else if (char === ')') {
        depth -= 1;
        if (depth === 0) {
          break;
        }
      }
    }
    out = `${out.slice(0, start)}${' '.repeat(end + 1 - start)}${out.slice(end + 1)}`;
  }
  assert(out.length === value.length, 'blankVariables: offsets are kept');
  return out;
}

/** The variables whose value is exactly `token`, compared without case or extra spaces. */
export function variablesFor(token: string, variables: ReadonlyMap<string, string>): readonly string[] {
  const wanted = normalized(token);
  const found = [...variables].filter(([, value]) => normalized(value) === wanted).map(([name]) => name);
  assert(found.length <= variables.size, 'variablesFor: a subset');
  return found.sort();
}

function normalized(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export const TOKEN_GROUPS = ['colour', 'spacing', 'radius', 'type', 'size', 'unit'] as const;
export type TokenGroup = (typeof TOKEN_GROUPS)[number];

/** What kind of value an issue is, for the review's filters and the row's breakdown. */
export function tokenGroup(issue: Pick<TokenIssue, 'kind' | 'property'>): TokenGroup {
  if (issue.kind === 'token-color') {
    return 'colour';
  }
  if (issue.kind === 'token-unit') {
    return 'unit';
  }
  const property = issue.property.toLowerCase();
  if (property.includes('radius')) {
    return 'radius';
  }
  if (/^(font|line-height|letter-spacing)/.test(property)) {
    return 'type';
  }
  return /^(padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left)/.test(property) ? 'spacing' : 'size';
}

/** Rules whose custom properties are the project's design tokens: the root, the document and theme scopes. */
const TOKEN_SCOPE = /^(?::root|html|:host|body|\[data-theme[^\]]*\]|\.theme[\w-]*|:root\s*\[[^\]]*\]|:root\.[\w-]+)$/i;

/**
 * The project's design tokens, from the variable reader's files (`css:variables`): custom properties
 * declared in a stylesheet (not a component's style block) in a root or theme rule. A private name
 * (`--_size`) or one a component rule defines for itself is never offered as a replacement.
 */
export function tokenVariables(files: unknown): ReadonlyMap<string, string> {
  const tokens = new Map<string, string>();
  const list = Array.isArray(files) ? files : [];
  for (const file of list.slice(0, 500)) {
    const rel: unknown = typeof file === 'object' && file !== null ? Reflect.get(file, 'rel') : undefined;
    const rules: unknown = typeof file === 'object' && file !== null ? Reflect.get(file, 'declarations') : undefined;
    if (typeof rel !== 'string' || !rel.endsWith('.css') || !Array.isArray(rules)) {
      continue;
    }
    for (const rule of rules.slice(0, 5_000)) {
      collectRule(rule, tokens);
    }
  }
  assert(tokens.size <= 100_000, 'tokenVariables: bounded');
  return tokens;
}

function collectRule(rule: unknown, tokens: Map<string, string>): void {
  if (typeof rule !== 'object' || rule === null) {
    return;
  }
  const selector: unknown = Reflect.get(rule, 'selector');
  const entries: unknown = Reflect.get(rule, 'entries');
  if (typeof selector !== 'string' || !Array.isArray(entries)) {
    return;
  }
  const scopes = selector.split(',').map((part) => part.trim());
  if (!scopes.every((scope) => TOKEN_SCOPE.test(scope))) {
    return;
  }
  for (const entry of entries.slice(0, 5_000)) {
    if (typeof entry !== 'object' || entry === null || Reflect.get(entry, 'kind') !== 'var') {
      continue;
    }
    const name: unknown = Reflect.get(entry, 'name');
    const value: unknown = Reflect.get(entry, 'value');
    if (typeof name === 'string' && typeof value === 'string') {
      const full = name.startsWith('--') ? name : `--${name}`;
      if (!full.startsWith('--_') && !tokens.has(full)) {
        tokens.set(full, value);
      }
    }
  }
}
