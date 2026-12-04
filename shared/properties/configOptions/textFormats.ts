// The checks a typed text passes before the Config screen writes it into astro.config. Each format is the narrow
// shape the option really takes (a browser target, a folder inside the project, a package name), so a value that
// is anything else (a path out of the project, a line break, a stray quote) is refused before it reaches the file.
// Path-like formats are checked as text only: they never touch the disk, and they never leave the project.
import { localeValue } from '../siteSettings/siteSettingsContract';
import { webAddress } from '../seo/seoValues';
import { CONFIG_OPTIONS_LIMITS } from './configOptionsLimits';

export const TEXT_FORMATS = [
  'plain',
  'projectFolder',
  'browserTarget',
  'cssTarget',
  'host',
  'package',
  'aliasKey',
  'aliasTarget',
  'address',
  'addressPath',
  'locale',
  'cssValue',
  'name',
  'hostPattern',
  'protocol',
  'port',
  'pathPattern',
] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];

// The target names esbuild and Oxc take: `es2020`, `esnext`, or a browser or runtime and its version (`safari15.4`).
const TARGET = /^(?:esnext|es5|es6|es20\d\d|(?:chrome|edge|firefox|safari|ios|opera|node|deno|hermes|rhino|ie)\d{1,3}(?:\.\d{1,3}){0,2})$/;
const HOST = /^\.?(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const PACKAGE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(?:\/[A-Za-z0-9._~@-]+)*$/;
const ALIAS_KEY = /^[A-Za-z0-9_@~#$][A-Za-z0-9_@~#$./-]*$/;
const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
// An image address pattern's parts (Astro's `image.remotePatterns`): a host with an optional `*.` or `**.` before it,
// `http` or `https`, a port number, and a path from `/` that may end in `/*` or `/**`.
const HOST_PATTERN = /^(?:\*\*?\.)?(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const PROTOCOL = /^https?$/;
const PORT = /^(?:[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5])$/;
const PATH_PATTERN = /^\/[A-Za-z0-9._~%/-]*(?:\/\*\*?)?$/;

/** One line of text: not empty, no spaces around it, no control characters, within the bound. */
function line(input: unknown): string {
  if (typeof input !== 'string') {
    throw new Error('Expected text');
  }
  if (input.length === 0 || input.length > CONFIG_OPTIONS_LIMITS.valueCharsMax) {
    throw new Error('A value is short text');
  }
  if (input.trim() !== input) {
    throw new Error('A value has no spaces around it');
  }
  // Line breaks, tabs and other control characters never belong in a setting's value.
  for (const character of input) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) {
      throw new Error('A value is one line of text');
    }
  }
  return input;
}

/** The segments of a relative path, refused when any of them climbs out (`..`) or the path is written as absolute. */
function insideSegments(value: string): readonly string[] {
  if (value.includes('\\') || /^[A-Za-z]:/.test(value) || value.startsWith('~') || /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value)) {
    throw new Error('A path is written with / and stays inside the project');
  }
  const segments = value.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.includes('..')) {
    throw new Error('A path stays inside the project');
  }
  return segments;
}

/** A folder of the project (`./dist`, `node_modules/.astro`): relative, inside, and never the project itself. */
function projectFolder(value: string): string {
  if (value.startsWith('/')) {
    throw new Error('A folder is written relative to the project');
  }
  if (insideSegments(value).length === 0) {
    throw new Error('A folder is inside the project, not the project itself');
  }
  return value;
}

/** Where an alias points: a path from the project root (`/src/lib`), relative (`./src/lib`), or a package. */
function aliasTarget(value: string): string {
  if (value.startsWith('/') || value.startsWith('./')) {
    if (insideSegments(value).length === 0) {
      throw new Error('An alias points inside the project');
    }
    return value;
  }
  if (!PACKAGE.test(value)) {
    throw new Error('An alias points to a project path or a package');
  }
  return value;
}

function matching(pattern: RegExp, value: string, message: string): string {
  if (!pattern.test(value)) {
    throw new Error(message);
  }
  return value;
}

/** `input` as a text of `format`. Throws with a plain reason otherwise. */
export function parseTextValue(format: TextFormat, input: unknown): string {
  const value = line(input);
  switch (format) {
    case 'plain':
      return value;
    case 'projectFolder':
      return projectFolder(value);
    case 'browserTarget':
      return value === 'baseline-widely-available' ? value : matching(TARGET, value, 'A target is a name such as es2020, esnext or safari15.4');
    case 'cssTarget':
      return matching(TARGET, value, 'A CSS target is a name such as esnext, chrome100 or safari15.4');
    case 'host':
      return matching(HOST, value, 'A host is a name such as example.com or .example.com');
    case 'package':
      return matching(PACKAGE, value, 'A package is a name such as react or @scope/name');
    case 'aliasKey':
      if (value.includes('..')) {
        throw new Error('An alias name has no ..');
      }
      return matching(ALIAS_KEY, value, 'An alias name is short, such as @components or ~');
    case 'aliasTarget':
      return aliasTarget(value);
    case 'address':
      return webAddress(value);
    case 'addressPath':
      if (!value.startsWith('/') || insideSegments(value).length === 0) {
        throw new Error('An address path starts with / and names a path');
      }
      return matching(/^\/[A-Za-z0-9._~/-]*$/, value, 'An address path holds letters, numbers, dots, dashes and slashes');
    case 'locale':
      return localeValue(value);
    case 'cssValue':
      return matching(/^[A-Za-z0-9 %.,#()-]+$/, value, 'A style value holds words, numbers and percentages');
    case 'name':
      return matching(NAME, value, 'A name holds letters, numbers, dots and dashes');
    case 'hostPattern':
      return matching(HOST_PATTERN, value, 'A host is a name such as example.com, *.example.com or **.example.com');
    case 'protocol':
      return matching(PROTOCOL, value, 'A protocol is http or https');
    case 'port':
      return matching(PORT, value, 'A port is a number from 1 to 65535');
    case 'pathPattern':
      return matching(PATH_PATTERN, value, 'A path starts with / and may end in /* or /**');
    default: {
      const exhaustive: never = format;
      return exhaustive;
    }
  }
}
