// What a site's CSS says about fonts: the families it names, the variables it reads for a font, the
// variables it defines, and its own `@font-face` rules. Stylesheets and `.astro` `<style>` blocks are parsed
// with PostCSS (already a dependency) and never changed here. Sass and Less are not read: their syntax is
// not CSS, so their fonts are not checked.
import postcss, { AtRule } from 'postcss';
import { assert } from '../../../shared/core/assert';
import { ADVANCED_LIMITS } from '../../../shared/properties/fonts/fontAdvanced';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';

export interface CssPlace {
  readonly file: string;
  /** 1-based. */
  readonly line: number;
}

export interface CssFacts {
  /** `var(--x)` read where a font is chosen: `font-family`, or a variable named for fonts. */
  readonly fontVariables: readonly (CssPlace & { readonly variable: string; readonly fallback: boolean; readonly from: string | undefined })[];
  /** Every custom property the CSS defines, with what it holds. */
  readonly definitions: ReadonlyMap<string, string>;
  /** The first family a `font-family` names, when it names one rather than a variable. */
  readonly families: readonly (CssPlace & { readonly family: string })[];
  readonly fontFaces: readonly (CssPlace & {
    readonly family: string;
    readonly sources: readonly string[];
    readonly weight: string | undefined;
    readonly style: string | undefined;
    /** The rule as written, for the code view; cut at the code view's bound. */
    readonly code: string;
  })[];
  /** `@import` of a Google Fonts stylesheet or a Fontsource package. */
  readonly imports: readonly (CssPlace & { readonly url: string; readonly code: string })[];
  /** Every declaration of a custom property named for fonts, where it is and what it holds (fontRoles.ts). */
  readonly fontDeclarations: readonly (CssPlace & { readonly variable: string; readonly value: string; readonly plain: boolean })[];
  /** How many declarations ask for each weight (`font-weight: 700`, `bold`). */
  readonly weights: ReadonlyMap<number, number>;
  /** Declarations asking for italic. */
  readonly italic: number;
}

export interface CssSource {
  readonly file: string;
  readonly css: string;
  /** The line the CSS starts on in its file, for a `<style>` block inside a `.astro` file. */
  readonly lineOffset: number;
  /** Where the CSS starts in its file, in characters. */
  readonly offset: number;
}

/** CSS-wide keywords: they name no font, so a value made of one is never a missing font. */
const CSS_WIDE_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);

const WEIGHT_KEYWORDS: ReadonlyMap<string, number> = new Map([
  ['normal', 400],
  ['bold', 700],
]);

/** A `font-weight` value as a number; undefined for relative or computed ones (`bolder`, `var(--w)`). */
export function weightOf(value: string): number | undefined {
  const trimmed = value.trim().toLowerCase();
  const keyword = WEIGHT_KEYWORDS.get(trimmed);
  if (keyword !== undefined) {
    return keyword;
  }
  const number = /^\d{1,4}$/.test(trimmed) ? Number(trimmed) : undefined;
  return number !== undefined && number >= 1 && number <= 1000 ? number : undefined;
}

const VARIABLE = /var\(\s*(--[A-Za-z0-9_-]+)\s*(,)?/g;
const FONT_NAMED = /font|family|typeface/i;

function unquoted(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

/** The first family a `font-family` value names; undefined for a keyword, an expression or nothing. */
export function firstFamily(value: string): string | undefined {
  const first = unquoted(value.split(',')[0] ?? '');
  if (first.length === 0 || first.length > FONT_LIMITS.nameCharsMax || /[()]/.test(first)) {
    return undefined;
  }
  return CSS_WIDE_KEYWORDS.has(first.toLowerCase()) ? undefined : first;
}

/** The `<style>` blocks of a `.astro` file, each with the line it starts on. */
export function styleBlocks(file: string, text: string): readonly CssSource[] {
  const blocks: CssSource[] = [];
  const pattern = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  for (let match = pattern.exec(text); match !== null && blocks.length < 64; match = pattern.exec(text)) {
    const start = match.index + match[0].indexOf('>') + 1;
    blocks.push({ file, css: match[1] ?? '', lineOffset: text.slice(0, start).split('\n').length - 1, offset: start });
  }
  return blocks;
}

/** Code shown in the code view: as written, cut at the view's bound so a huge rule cannot flood the screen. */
export function codeOf(written: string): string {
  const code = written.trim().slice(0, ADVANCED_LIMITS.entryCodeCharsMax);
  assert(code.length <= ADVANCED_LIMITS.entryCodeCharsMax, 'Shown code is bounded');
  return code;
}

export function readCssFacts(sources: readonly CssSource[]): CssFacts {
  const fontVariables: (CssPlace & { variable: string; fallback: boolean; from: string | undefined })[] = [];
  const definitions = new Map<string, string>();
  const families: (CssPlace & { family: string })[] = [];
  const fontFaces: (CssPlace & { family: string; sources: readonly string[]; weight: string | undefined; style: string | undefined; code: string })[] = [];
  const imports: (CssPlace & { url: string; code: string })[] = [];
  const fontDeclarations: (CssPlace & { variable: string; value: string; plain: boolean })[] = [];
  const weights = new Map<number, number>();
  let italic = 0;
  const full = (): boolean => fontVariables.length + families.length + fontFaces.length >= FONT_LIMITS.usesMax;
  for (const source of sources) {
    let root: postcss.Root;
    try {
      root = postcss.parse(source.css);
    } catch {
      continue;
    }
    const place = (node: postcss.Node): CssPlace => ({ file: source.file, line: (node.source?.start?.line ?? 1) + source.lineOffset });
    root.walkAtRules((rule) => {
      const name = rule.name.toLowerCase();
      if (name === 'import' && /fonts\.googleapis\.com|@fontsource/i.test(rule.params) && !full()) {
        imports.push({ ...place(rule), url: unquoted(rule.params.replace(/^url\(|\)$/g, '')), code: codeOf(`${rule.toString()};`) });
      }
      if (name !== 'font-face' || full()) {
        return;
      }
      let family: string | undefined;
      let weight: string | undefined;
      let style: string | undefined;
      const urls: string[] = [];
      rule.walkDecls((declaration) => {
        const property = declaration.prop.toLowerCase();
        if (property === 'font-weight') {
          weight = declaration.value.trim().toLowerCase();
        } else if (property === 'font-style') {
          style = declaration.value.trim().toLowerCase();
        } else if (property === 'font-family') {
          family = firstFamily(declaration.value);
        } else if (property === 'src') {
          for (const url of declaration.value.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
            urls.push(url[1] ?? '');
          }
        }
      });
      if (family !== undefined) {
        fontFaces.push({ ...place(rule), family, sources: urls.slice(0, FONT_LIMITS.facesMax), weight, style, code: codeOf(rule.toString()) });
      }
    });
    root.walkDecls((declaration) => {
      if (full()) {
        return;
      }
      if (declaration.parent instanceof AtRule && declaration.parent.name.toLowerCase() === 'font-face') {
        return;
      }
      const property = declaration.prop;
      const custom = property.startsWith('--');
      if (custom && !definitions.has(property)) {
        definitions.set(property, declaration.value.trim());
      }
      const lower = property.toLowerCase();
      if (lower === 'font-weight') {
        const weight = weightOf(declaration.value);
        if (weight !== undefined) {
          weights.set(weight, (weights.get(weight) ?? 0) + 1);
        }
      } else if (lower === 'font-style' && /^(italic|oblique)\b/i.test(declaration.value.trim())) {
        italic += 1;
      }
      if (custom && FONT_NAMED.test(property) && fontDeclarations.length < FONT_LIMITS.usesMax) {
        // Plain: written as it reads, with no comment, `!important` or hack inside the value the editor would lose.
        const plain = !declaration.important && declaration.raws.value === undefined && declaration.parent?.type === 'rule';
        fontDeclarations.push({ ...place(declaration), variable: property, value: declaration.value.trim(), plain });
      }
      const forFont = lower === 'font-family' || (custom && FONT_NAMED.test(property));
      if (!forFont) {
        return;
      }
      let named = false;
      for (const match of declaration.value.matchAll(VARIABLE)) {
        named = true;
        fontVariables.push({ ...place(declaration), variable: match[1] ?? '', fallback: match[2] !== undefined, from: custom ? property : undefined });
      }
      const family = named ? undefined : firstFamily(declaration.value);
      if (family !== undefined) {
        families.push({ ...place(declaration), family });
      }
    });
  }
  assert(
    fontVariables.every((each) => each.variable.startsWith('--')),
    'A read variable is a custom property',
  );
  return { fontVariables, definitions, families, fontFaces, imports, fontDeclarations, weights, italic };
}

/**
 * The variables that point at `variable`, directly or through others (`--primary-family: var(--font-inter)`):
 * the roles the font plays. Followed at most a few steps, since a longer chain is a cycle.
 */
export function rolesOf(variable: string, facts: Pick<CssFacts, 'fontVariables'>): readonly string[] {
  const roles: string[] = [];
  let frontier = [variable];
  for (let depth = 0; depth < 6 && frontier.length > 0; depth += 1) {
    const next = facts.fontVariables
      .filter((use) => use.from !== undefined && frontier.includes(use.variable) && use.from !== variable && !roles.includes(use.from))
      .map((use) => use.from ?? '');
    const fresh = [...new Set(next)];
    roles.push(...fresh);
    frontier = fresh;
  }
  assert(!roles.includes(variable), 'A font is not its own role');
  return roles;
}
