// Package names and what package.json says about where a package comes from. A name reaches a command line (`npm
// install <name>@<version>`) and a registry address, so it is checked against npm's own rules here, once, at the
// boundary: lowercase, URL-safe, at most 214 characters, optionally scoped, never starting with a dot, a dash or an
// underscore. A name that could be read as an option (`--registry=…`) or a path (`../x`) can never pass.
import { PACKAGES_LIMITS } from './packagesLimits';
import { parseRange, parseVersion } from './semver';

const NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;

/** A package name npm would accept for a new package; throws otherwise. */
export function packageName(input: unknown): string {
  if (typeof input !== 'string') {
    throw new Error('A package name is text');
  }
  if (input.length === 0 || input.length > PACKAGES_LIMITS.nameCharsMax) {
    throw new Error('A package name is 1 to 214 characters');
  }
  if (!NAME.test(input)) {
    throw new Error('A package name is lowercase letters, digits and . _ ~ -, optionally under a @scope/');
  }
  if (input === 'node_modules' || input === 'favicon.ico') {
    throw new Error('Not a package name');
  }
  return input;
}

/** The name, or undefined when it is not one (a name read from a file is checked, never trusted). */
export function packageNameOf(input: unknown): string | undefined {
  try {
    return packageName(input);
  } catch {
    return undefined;
  }
}

/** An exact published version to install (`7.4.13`, `8.0.0-beta.2`); a range or a tag is refused. */
export function exactVersion(input: unknown): string {
  if (typeof input !== 'string' || input.length > PACKAGES_LIMITS.specCharsMax) {
    throw new Error('A version is short text');
  }
  if (parseVersion(input) === undefined || !/^\d/.test(input) || input.includes('+')) {
    throw new Error('A version is an exact number such as 7.4.13');
  }
  return input;
}

/** Where package.json says a package comes from. Only `registry` packages are ever sent to a public service. */
export const PACKAGE_SOURCES = ['registry', 'alias', 'local', 'git', 'workspace', 'link', 'other'] as const;
export type PackageSource = (typeof PACKAGE_SOURCES)[number];

/** Reads a package.json version entry. A plain range (`^7`, `1.2.3`, `*`) or a tag (`latest`) is the registry. */
export function sourceOfSpec(spec: string): PackageSource {
  if (spec.startsWith('npm:')) {
    return 'alias';
  }
  if (spec.startsWith('workspace:')) {
    return 'workspace';
  }
  if (spec.startsWith('file:') || spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/') || spec.startsWith('~/')) {
    return 'local';
  }
  if (spec.startsWith('link:') || spec.startsWith('portal:')) {
    return 'link';
  }
  if (/^(?:git\+|git:|github:|gitlab:|bitbucket:|https?:)/.test(spec) || /^[\w.-]+\/[\w.-]+(?:#.*)?$/.test(spec)) {
    return 'git';
  }
  if (spec === '' || spec === '*' || spec === 'latest' || parseRange(spec) !== undefined) {
    return 'registry';
  }
  // A dist-tag (`next`, `beta`) is also the registry's.
  return /^[a-z][a-z0-9._-]*$/i.test(spec) ? 'registry' : 'other';
}

/**
 * The package an import specifier names: `astro:content` and `node:fs` name none, `@scope/pkg/sub` names
 * `@scope/pkg`, a relative or absolute path names none.
 */
export function packageOfSpecifier(specifier: string): string | undefined {
  if (specifier.length === 0 || specifier.length > PACKAGES_LIMITS.specCharsMax) {
    return undefined;
  }
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.includes(':') || specifier.startsWith('~') || specifier.startsWith('#')) {
    return undefined;
  }
  const parts = specifier.split('/');
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  return packageNameOf(name);
}
