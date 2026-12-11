// The requests and replies "Add a font" exchanges with its host for the providers beyond Fontsource: which catalog to
// download (Bunny Fonts, Fontshare, an Adobe Fonts web project), and the font packages the project installs for the
// npm provider. Each arrives `unknown` and is parsed here before either side uses it. The packages are the project's
// own, so their lists have no most (AGENTS.md rule 11).
import { assert } from '../../core/assert';
import { FONT_STYLES, type FontStyle } from './fontsContract';
import { isFamilyName } from './fontNames';
import { isAdobeProjectId, isPackageName, NETWORK_CATALOGS, type NetworkCatalog } from './fontProviderRegistry';

/** Which list to download: one of the shared lists, or one Adobe Fonts web project's. */
export type CatalogRequest = { readonly catalog: Exclude<NetworkCatalog, 'adobe-kit'> } | { readonly catalog: 'adobe-kit'; readonly project: string };

/** A family a package's stylesheet declares, with the weights and styles its `@font-face` rules give. */
export interface PackageFamily {
  readonly family: string;
  /** Ascending hundreds; empty when the rules give none Stacki can choose. */
  readonly weights: readonly number[];
  readonly styles: readonly FontStyle[];
}

/** A font package of the project: listed in package.json; `installed` once node_modules holds it. */
export interface FontPackage {
  readonly name: string;
  /** As package.json asks for it. */
  readonly version: string | undefined;
  readonly installed: boolean;
  /** Empty when it is not installed, or its stylesheet names no family. */
  readonly families: readonly PackageFamily[];
}

export interface PackageFonts {
  readonly packages: readonly FontPackage[];
}

function isObject(input: unknown): input is object {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function field(input: object, key: string): unknown {
  return Reflect.get(input, key);
}

export function parseCatalogRequest(input: unknown): CatalogRequest {
  // A caller from before the other providers asks for nothing: Fontsource's list.
  if (input === undefined) {
    return { catalog: 'fontsource' };
  }
  if (!isObject(input)) {
    throw new Error('A catalog request is an object');
  }
  const catalog = NETWORK_CATALOGS.find((each) => each === field(input, 'catalog'));
  if (catalog === undefined) {
    throw new Error('A catalog request names a known list');
  }
  if (catalog !== 'adobe-kit') {
    return { catalog };
  }
  const project = field(input, 'project');
  if (typeof project !== 'string' || !isAdobeProjectId(project)) {
    throw new Error('An Adobe Fonts project ID is short lowercase letters and digits');
  }
  return { catalog, project };
}

function parsePackageFamily(input: unknown): PackageFamily {
  if (!isObject(input)) {
    throw new Error('A package family is an object');
  }
  const family = field(input, 'family');
  const weights = field(input, 'weights');
  const styles = field(input, 'styles');
  if (typeof family !== 'string' || !isFamilyName(family)) {
    throw new Error('A package family has a name');
  }
  if (!Array.isArray(weights) || !Array.isArray(styles)) {
    throw new Error('A package family has weights and styles');
  }
  const listedWeights: readonly unknown[] = weights;
  const listedStyles: readonly unknown[] = styles;
  const hundreds = listedWeights.map((weight) => {
    if (typeof weight !== 'number' || !Number.isSafeInteger(weight) || weight < 100 || weight > 900 || weight % 100 !== 0) {
      throw new Error('A package weight is a hundred from 100 to 900');
    }
    return weight;
  });
  const known = listedStyles.map((style) => {
    const found = FONT_STYLES.find((each) => each === style);
    if (found === undefined) {
      throw new Error('A package style is normal or italic');
    }
    return found;
  });
  return { family, weights: hundreds, styles: known };
}

function parseFontPackage(input: unknown): FontPackage {
  if (!isObject(input)) {
    throw new Error('A font package is an object');
  }
  const name = field(input, 'name');
  const version = field(input, 'version');
  const installed = field(input, 'installed');
  const families = field(input, 'families');
  if (typeof name !== 'string' || !isPackageName(name) || typeof installed !== 'boolean') {
    throw new Error('A font package has a name');
  }
  if (version !== undefined && typeof version !== 'string') {
    throw new Error('A package version is text');
  }
  if (!Array.isArray(families)) {
    throw new Error('A package lists its families');
  }
  const listed: readonly unknown[] = families;
  return { name, version, installed, families: listed.map(parsePackageFamily) };
}

export function parsePackageFonts(input: unknown): PackageFonts {
  if (!isObject(input)) {
    throw new Error('Package fonts are an object');
  }
  const packages = field(input, 'packages');
  if (!Array.isArray(packages)) {
    throw new Error('Font packages are a list');
  }
  const listed: readonly unknown[] = packages;
  const parsed = listed.map(parseFontPackage);
  assert(parsed.length === listed.length, 'Every package is read');
  return { packages: parsed };
}
