// What a site's CSS says about fonts: the families it names, the variables it reads for a font, the
// variables it defines, and its own `@font-face` rules. Stylesheets and `.astro` `<style>` blocks are parsed
// with PostCSS (already a dependency) and never changed here. Sass and Less are not read: their syntax is
// not CSS, so their fonts are not checked.
import postcss, { AtRule } from 'postcss';
import { assert } from '../../../shared/core/assert';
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
  readonly fontFaces: readonly (CssPlace & { readonly family: string; readonly sources: readonly string[] })[];
  /** `@import` of a Google Fonts stylesheet or a Fontsource package. */
  readonly imports: readonly (CssPlace & { readonly url: string })[];
}

export interface CssSource {
  readonly file: string;
  readonly css: string;
  /** The line the CSS starts on in its file, for a `<style>` block inside a `.astro` file. */
  readonly lineOffset: number;
}

const VARIABLE = /var\(\s*(--[A-Za-z0-9_-]+)\s*(,)?/g;
const FONT_NAMED = /font|family|typeface/i;

function unquoted(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

function firstFamily(value: string): string | undefined {
  const first = unquoted(value.split(',')[0] ?? '');
  return first.length === 0 || first.length > FONT_LIMITS.nameCharsMax || /[()]/.test(first) ? undefined : first;
}

/** The `<style>` blocks of a `.astro` file, each with the line it starts on. */
export function styleBlocks(file: string, text: string): readonly CssSource[] {
  const blocks: CssSource[] = [];
  const pattern = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  for (let match = pattern.exec(text); match !== null && blocks.length < 64; match = pattern.exec(text)) {
    const start = match.index + match[0].indexOf('>') + 1;
    blocks.push({ file, css: match[1] ?? '', lineOffset: text.slice(0, start).split('\n').length - 1 });
  }
  return blocks;
}

export function readCssFacts(sources: readonly CssSource[]): CssFacts {
  const fontVariables: (CssPlace & { variable: string; fallback: boolean; from: string | undefined })[] = [];
  const definitions = new Map<string, string>();
  const families: (CssPlace & { family: string })[] = [];
  const fontFaces: (CssPlace & { family: string; sources: readonly string[] })[] = [];
  const imports: (CssPlace & { url: string })[] = [];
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
        imports.push({ ...place(rule), url: unquoted(rule.params.replace(/^url\(|\)$/g, '')) });
      }
      if (name !== 'font-face' || full()) {
        return;
      }
      let family: string | undefined;
      const urls: string[] = [];
      rule.walkDecls((declaration) => {
        const property = declaration.prop.toLowerCase();
        if (property === 'font-family') {
          family = firstFamily(declaration.value);
        } else if (property === 'src') {
          for (const url of declaration.value.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
            urls.push(url[1] ?? '');
          }
        }
      });
      if (family !== undefined) {
        fontFaces.push({ ...place(rule), family, sources: urls.slice(0, FONT_LIMITS.facesMax) });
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
      const forFont = property.toLowerCase() === 'font-family' || (custom && FONT_NAMED.test(property));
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
  return { fontVariables, definitions, families, fontFaces, imports };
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
