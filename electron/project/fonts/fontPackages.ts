// The font packages a project installs, for Astro's npm provider: read from package.json's dependencies, and, for
// each one installed, the families its stylesheet declares (`@font-face` rules, read as text, never run). A package
// counts as a font package when its name says so (`@fontsource/…`, `@fontsource-variable/…`, a name with "font" or
// "typeface") or its own package.json's keywords do. Paths go through projectPath, so nothing outside the project is
// read and no link is followed; everything is bounded (PACKAGE_FONT_LIMITS).
import * as fs from 'node:fs';
import { assert } from '../../../shared/core/assert';
import { isFamilyName } from '../../../shared/properties/fonts/fontNames';
import { isPackageName } from '../../../shared/properties/fonts/fontProviderRegistry';
import { PACKAGE_FONT_LIMITS, type FontPackage, type PackageFamily, type PackageFonts } from '../../../shared/properties/fonts/fontProviderRequests';
import type { FontStyle } from '../../../shared/properties/fonts/fontsContract';
import { projectPath } from '../seo/seoFiles';

const FONT_NAME = /(?:^@fontsource(?:-variable)?\/)|font|typeface/i;
const FONT_KEYWORDS = ['font', 'fonts', 'typeface', 'typefaces', 'webfont', 'webfonts', 'fontsource'];
/** A package's own package.json is small; one larger is not read. */
const MANIFEST_BYTES_MAX = 256 * 1024;

function isObject(input: unknown): input is object {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function field(input: object, key: string): unknown {
  return Reflect.get(input, key);
}

function readBounded(root: string, file: string, bytesMax: number): string | undefined {
  const absolute = projectPath(root, file);
  if (absolute === undefined) {
    return undefined;
  }
  try {
    const stat = fs.statSync(absolute);
    return stat.isFile() && stat.size <= bytesMax ? fs.readFileSync(absolute, 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

function readJson(root: string, file: string): unknown {
  const text = readBounded(root, file, MANIFEST_BYTES_MAX);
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
    for (const [name, version] of Object.entries(listed).slice(0, PACKAGE_FONT_LIMITS.dependenciesMax)) {
      if (isPackageName(name) && !found.has(name) && found.size < PACKAGE_FONT_LIMITS.dependenciesMax) {
        found.set(name, typeof version === 'string' && version.length <= PACKAGE_FONT_LIMITS.versionCharsMax ? version : undefined);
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
  const listed: readonly unknown[] = keywords.slice(0, 64);
  return listed.some((keyword) => typeof keyword === 'string' && FONT_KEYWORDS.includes(keyword.toLowerCase()));
}

/** The stylesheet a package points at (`style`, else a CSS `main`), else its `index.css`; inside the package only. */
function stylesheetOf(name: string, manifest: unknown): string {
  for (const key of ['style', 'main']) {
    const value = isObject(manifest) ? field(manifest, key) : undefined;
    if (typeof value === 'string' && value.endsWith('.css')) {
      const relative = value.replace(/^\.\//, '');
      if (/^[A-Za-z0-9._/-]{1,200}$/.test(relative) && !relative.split('/').includes('..')) {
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
  assert(css.length <= PACKAGE_FONT_LIMITS.stylesheetBytesMax * 4, 'A stylesheet read is bounded');
  const found = new Map<string, { weights: Set<number>; styles: Set<FontStyle> }>();
  const rules = css.match(/@font-face\s*\{[^}]{0,4000}\}/g) ?? [];
  for (const rule of rules.slice(0, 2_000)) {
    const family = /font-family\s*:\s*(['"]?)([^;'"}]{1,100})\1\s*[;}]/.exec(rule)?.[2]?.trim();
    if (family === undefined || !isFamilyName(family)) {
      continue;
    }
    let entry = found.get(family);
    if (entry === undefined) {
      if (found.size >= PACKAGE_FONT_LIMITS.familiesMax) {
        continue;
      }
      entry = { weights: new Set(), styles: new Set() };
      found.set(family, entry);
    }
    for (const weight of weightsOf(/font-weight\s*:\s*([^;}]{1,40})/.exec(rule)?.[1] ?? '400')) {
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
    if (packages.length >= PACKAGE_FONT_LIMITS.packagesMax) {
      break;
    }
    const manifest = readJson(root, `node_modules/${dependency.name}/package.json`);
    const installed = manifest !== undefined;
    if (!FONT_NAME.test(dependency.name) && !hasFontKeyword(manifest)) {
      continue;
    }
    const css = installed ? readBounded(root, stylesheetOf(dependency.name, manifest), PACKAGE_FONT_LIMITS.stylesheetBytesMax) : undefined;
    packages.push({ ...dependency, installed, families: css === undefined ? [] : familiesOfStylesheet(css) });
  }
  packages.sort((first, second) => Number(second.installed) - Number(first.installed) || first.name.localeCompare(second.name));
  assert(packages.length <= PACKAGE_FONT_LIMITS.packagesMax, 'Font packages are bounded');
  return { packages };
}
