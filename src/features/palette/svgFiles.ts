// The project's own SVG files as components. Importing a `.svg` gives a component that writes the file's <svg> into the
// page (`import Logo from '../assets/logo.svg'`, then `<Logo />`), which is what lets `currentColor` take the page's
// text color; an <img> of the same file is a picture the page's CSS cannot reach. Astro has done this for every project
// since 5.7.0 (its changelog, "SVG components are no longer experimental"); before that the import is an image's
// metadata, and a tag made of it fails the render. Pure: the lists and names only, shared by Desktop and Studio.
import { assert } from '../../../shared/core/assert';
import { parseAstroVersion } from '../../../shared/properties/cmsSources/astroSupport';

/** What people call an SVG besides its file name: the words `<svg>` itself answers to. */
export const SVG_SEARCH_WORDS = 'svg icon vector';

const SVG_COMPONENTS_SINCE = { major: 5, minor: 7 } as const;

/**
 * Whether the project's installed Astro turns an imported SVG into a component. A version that cannot be read says no:
 * a missing offer costs a search, a wrong one breaks the page it is inserted in.
 */
export function svgFilesAreComponents(version: unknown): boolean {
  const installed = parseAstroVersion(version);
  if (installed === undefined) {
    return false;
  }
  if (installed.major === SVG_COMPONENTS_SINCE.major) {
    return installed.minor >= SVG_COMPONENTS_SINCE.minor;
  }
  return installed.major > SVG_COMPONENTS_SINCE.major;
}

// What a page can import as a component: under src/ (a file of public/ is copied, never imported), spelled `.svg` in
// lower case (the only spelling Astro's asset plugin turns into a component), and with no character Vite reads as the
// start of a query or a hash.
const IMPORTABLE_SVG = /^src\/[^?#]*\.svg$/;

/** The SVG files among project-relative `paths` that a page can import as components, in the order given. */
export function importableSvgFiles(paths: readonly string[]): readonly string[] {
  return paths.filter((path) => IMPORTABLE_SVG.test(path));
}

/** A file's name, and its folder under src/ (empty for a file right in src/). */
export function svgFileParts(file: string): { readonly name: string; readonly folder: string } {
  assert(file.startsWith('src/'), 'svgFileParts: an importable file is under src/');
  const segments = file.split('/').slice(1);
  const name = segments.pop();
  assert(name !== undefined, 'svgFileParts: a file has a name');
  return { name, folder: segments.join('/') };
}

// Names an import must not take: Astro reads some as its own, and an import named like one of
// JavaScript's globals hides it from the page's code. An icon called `map.svg`, imported as `Map`, would break
// `new Map()` in that frontmatter.
const RESERVED_NAMES: ReadonlySet<string> = new Set([
  ...['Astro', 'Component', 'Content', 'Fragment', 'Image', 'Picture', 'Props'],
  ...['Array', 'ArrayBuffer', 'Atomics', 'BigInt', 'Boolean', 'DataView', 'Date', 'Error', 'Function', 'Infinity', 'Intl', 'Iterator', 'JSON', 'Map', 'Math'],
  ...['NaN', 'Number', 'Object', 'Promise', 'Proxy', 'Reflect', 'RegExp', 'Set', 'String', 'Symbol', 'Temporal', 'WeakMap', 'WeakRef', 'WeakSet'],
  ...['Blob', 'Buffer', 'Event', 'File', 'FormData', 'Headers', 'Request', 'Response', 'URL'],
]);

// Long enough to read, and far under the longest tag name the editor takes (LIMITS.tagNameCharsMax).
const NAME_CHARS_MAX = 60;

/**
 * The component name an SVG file is imported under: its file name in PascalCase (`arrow-left.svg` is `ArrowLeft`),
 * `Svg` put before a name that cannot start one (`404.svg` is `Svg404`) and after one that is taken (`Logo` beside a
 * Logo component is `LogoSvg`, then `LogoSvg2`). Astro reads a tag as a component only when it starts with a capital.
 */
export function svgComponentName(file: string, taken: ReadonlySet<string>): string {
  const words = svgFileParts(file)
    .name.replace(/\.svg$/, '')
    // Letters keep their base (`café` is `cafe`) and other scripts go: a tag name stays in the letters Astro reads.
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '');
  const joined = words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
    .slice(0, NAME_CHARS_MAX);
  const base = /^[A-Z]/.test(joined) ? joined : `Svg${joined}`;
  const free = (name: string): boolean => !taken.has(name) && !RESERVED_NAMES.has(name);
  if (free(base)) {
    return base;
  }
  const marked = `${base}Svg`;
  if (free(marked)) {
    return marked;
  }
  // With N taken names, one of N + 1 numbered candidates is free.
  for (let suffix = 2; suffix <= taken.size + 2; suffix += 1) {
    const candidate = `${marked}${suffix}`;
    if (free(candidate)) {
      return candidate;
    }
  }
  throw new Error('svgComponentName: a free name is found');
}
