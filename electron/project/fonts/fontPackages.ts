// The font packages a project installs, for Astro's npm provider: read from package.json's dependencies, and, for
// each one installed, the families its stylesheet declares (`@font-face` rules, read as text, never run). A package
// counts as a font package when its name says so (`@fontsource/…`, `@fontsource-variable/…`, a name with "font" or
// "typeface") or its own package.json's keywords do. Paths go through projectPath, so nothing outside the project is
// read and no link is followed. Every dependency, family and rule is read (AGENTS.md rule 11).
import * as fs from 'node:fs';
import { isFamilyName } from '../../../shared/properties/fonts/fontNames';
import { isPackageName } from '../../../shared/properties/fonts/fontProviderRegistry';
import type { FontPackage, PackageFamily, PackageFonts } from '../../../shared/properties/fonts/fontProviderRequests';
import type { FontStyle } from '../../../shared/properties/fonts/fontsContract';
import { projectPath } from '../seo/seoFiles';

const FONT_NAME = /(?:^@fontsource(?:-variable)?\/)|font|typeface/i;
const FONT_KEYWORDS = ['font', 'fonts', 'typeface', 'typefaces', 'webfont', 'webfonts', 'fontsource'];

function isObject(input: unknown): input is object {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function field(input: object, key: string): unknown {
  return Reflect.get(input, key);
}

function readInside(root: string, file: string): string | undefined {
  const absolute = projectPath(root, file);
  if (absolute === undefined) {
    return undefined;
  }
  try {
    return fs.statSync(absolute).isFile() ? fs.readFileSync(absolute, 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

function readJson(root: string, file: string): unknown {
  const text = readInside(root, file);
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Every dependency package.json names, with the version it asks for. */
function dependenciesOf(manifest: unknown): readonly { readonly name: string; readonly version: string | undefined }[] {
  if (!isObject(manifest)) {
    return [];
  }
  const found = new Map<string, string | undefined>();
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const listed = field(manifest, key);
    if (!isObject(listed)) {
      continue;
    }
    for (const [name, version] of Object.entries(listed)) {
      if (isPackageName(name) && !found.has(name)) {
        found.set(name, typeof version === 'string' ? version : undefined);
      }
    }
  }
  return [...found].map(([name, version]) => ({ name, version }));
}

function hasFontKeyword(manifest: unknown): boolean {
  const keywords = isObject(manifest) ? field(manifest, 'keywords') : undefined;
  if (!Array.isArray(keywords)) {
    return false;
  }
  const listed: readonly unknown[] = keywords;
  return listed.some((keyword) => typeof keyword === 'string' && FONT_KEYWORDS.includes(keyword.toLowerCase()));
}

/** The stylesheet a package points at (`style`, else a CSS `main`), else its `index.css`; inside the package only. */
function stylesheetOf(name: string, manifest: unknown): string {
  for (const key of ['style', 'main']) {
    const value = isObject(manifest) ? field(manifest, key) : undefined;
    if (typeof value === 'string' && value.endsWith('.css')) {
      const relative = value.replace(/^\.\//, '');
      if (/^[A-Za-z0-9._/-]+$/.test(relative) && !relative.split('/').includes('..')) {
        return `node_modules/${name}/${relative}`;
      }
    }
  }
  return `node_modules/${name}/index.css`;
}

function weightsOf(value: string): readonly number[] {
  const numbers =
    value
      .match(/\d{1,4}/g)
      ?.slice(0, 2)
      .map(Number) ?? [];
  const low = numbers[0];
  if (low === undefined) {
    return value.includes('bold') ? [700] : [400];
  }
  const high = numbers[1] ?? low;
  const hundreds: number[] = [];
  for (let weight = 100; weight <= 900; weight += 100) {
    if (weight >= low && weight <= high) {
      hundreds.push(weight);
    }
  }
  return hundreds;
}

/** The families a stylesheet's `@font-face` rules declare, with their weights and styles. */
export function familiesOfStylesheet(css: string): readonly PackageFamily[] {
  const found = new Map<string, { weights: Set<number>; styles: Set<FontStyle> }>();
  const rules = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  for (const rule of rules) {
    const family = /font-family\s*:\s*(['"]?)([^;'"}]+)\1\s*[;}]/.exec(rule)?.[2]?.trim();
    if (family === undefined || !isFamilyName(family)) {
      continue;
    }
    let entry = found.get(family);
    if (entry === undefined) {
      entry = { weights: new Set(), styles: new Set() };
      found.set(family, entry);
    }
    for (const weight of weightsOf(/font-weight\s*:\s*([^;}]+)/.exec(rule)?.[1] ?? '400')) {
      entry.weights.add(weight);
    }
    entry.styles.add(/font-style\s*:\s*(italic|oblique)/.test(rule) ? 'italic' : 'normal');
  }
  return [...found].map(([family, entry]) => ({
    family,
    weights: [...entry.weights].sort((first, second) => first - second),
    styles: (['normal', 'italic'] as const).filter((style) => entry.styles.has(style)),
  }));
}

/** The project's font packages, those it installs first, each with the families it ships. */
export function packageFontsOf(root: string): PackageFonts {
  const packages: FontPackage[] = [];
  for (const dependency of dependenciesOf(readJson(root, 'package.json'))) {
    const manifest = readJson(root, `node_modules/${dependency.name}/package.json`);
    const installed = manifest !== undefined;
    if (!FONT_NAME.test(dependency.name) && !hasFontKeyword(manifest)) {
      continue;
    }
    const css = installed ? readInside(root, stylesheetOf(dependency.name, manifest)) : undefined;
    packages.push({ ...dependency, installed, families: css === undefined ? [] : familiesOfStylesheet(css) });
  }
  packages.sort((first, second) => Number(second.installed) - Number(first.installed) || first.name.localeCompare(second.name));
  return { packages };
}
