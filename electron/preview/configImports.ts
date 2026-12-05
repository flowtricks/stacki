// The project's Astro config and the local files it loads: what a running dev server never reads again by itself.
//
// Why the imported files count: Node keeps every module it has loaded, so a helper the config imports
// (`import { fonts } from './config/fonts.mjs'`) keeps its old content in a server that only re-reads its config.
// Desktop restarts the preview as a new process when any of these files changes (restartWatcher.ts); Studio asks
// Astro to watch them (studio/src/server/integration.ts). Both read the same list from here.
//
// The imports are read from the text, not by loading the config: loading would run the project's code in this
// process. What is found is every relative specifier the file names in an `import`, an `export … from`, an
// `import()`, a `require()` or a `new URL('./…', import.meta.url)`, resolved the way Node and Vite resolve them, then
// the same for each script found, once per file. A package (`astro/config`, `@fontsource/inter`) is not followed:
// an install restarts the preview through the lockfile. A false find (a specifier inside a string) only watches one
// more file; a miss is a file named by a computed path, which no reading of the text can see.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';

/** The names Astro 7 looks for, in the order it looks (astro/dist/core/config/config.js): the first that exists is loaded. */
export const ASTRO_CONFIG_SEARCH = ['astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'astro.config.mts'] as const;

/** Extensions tried after a specifier that names none, in Vite's order, data last. */
const RESOLVED_EXTENSIONS: readonly string[] = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.cjs', '.cts', '.json'];
/** What a TypeScript project writes for its own `.ts` files: `./fonts.js` names `./fonts.ts` when only that exists. */
const SCRIPT_COUNTERPARTS: Readonly<Record<string, readonly string[]>> = {
  '.js': ['.ts', '.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
  '.jsx': ['.tsx'],
};
/** Files whose own imports are followed. JSON and other data are watched, never read for imports. */
const SCRIPT_EXTENSIONS: readonly string[] = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.cjs', '.cts'];
const PACKAGES_FOLDER = 'node_modules';

/** The config Astro loads for the project: the first of its names that is a file, or undefined when there is none. */
export function astroConfigFile(projectPath: string): string | undefined {
  assert(path.isAbsolute(projectPath), 'astroConfigFile: the project folder is absolute');
  for (const name of ASTRO_CONFIG_SEARCH) {
    const file = path.join(projectPath, name);
    if (isFile(file)) {
      return file;
    }
  }
  return undefined;
}

/**
 * Every local file `configFile` loads, directly or through another local file: absolute paths, each once, the config
 * itself not among them. Files inside a node_modules folder are packages, and are left out.
 */
export function configImportFiles(configFile: string): readonly string[] {
  assert(path.isAbsolute(configFile), 'configImportFiles: the config is an absolute path');
  const seen = new Set<string>([path.resolve(configFile)]);
  const queue: string[] = [path.resolve(configFile)];
  // Bounded by the files on disk: a file joins the queue only the first time it is seen, so the walk ends after
  // each reachable file was read once, however the files import each other (cycles included).
  for (let index = 0; index < queue.length; index++) {
    const file = queue[index];
    assert(file !== undefined, 'configImportFiles: the index is inside the queue');
    if (!SCRIPT_EXTENSIONS.includes(path.extname(file).toLowerCase())) {
      continue;
    }
    const text = readText(file);
    if (text === undefined) {
      continue;
    }
    for (const specifier of localSpecifiers(text)) {
      const target = resolveLocalImport(file, specifier);
      if (target === undefined) {
        continue;
      }
      if (seen.has(target)) {
        continue;
      }
      seen.add(target);
      queue.push(target);
    }
  }
  assert(queue.length === seen.size, 'configImportFiles: each file was queued once');
  return queue.slice(1);
}

/**
 * The relative specifiers `source` loads, in order of appearance, each once, without a query or hash (`./data.json?raw`
 * names `./data.json`). Comments are skipped, so a commented-out import is not one.
 */
export function localSpecifiers(source: string): readonly string[] {
  const code = withoutComments(source);
  const found: string[] = [];
  for (const pattern of SPECIFIER_PATTERNS) {
    for (const match of code.matchAll(pattern)) {
      const specifier = match[2];
      if (specifier === undefined) {
        continue;
      }
      const bare = specifier.replace(/[?#].*$/, '');
      if (bare.length > 0 && !found.includes(bare)) {
        found.push(bare);
      }
    }
  }
  return found;
}

// A relative specifier: `./` or `../`, then anything up to the closing quote. Each pattern captures the quote (1) and
// the specifier (2).
const RELATIVE = String.raw`(\.{1,2}\/[^'"\n]*)`;
const SPECIFIER_PATTERNS: readonly RegExp[] = [
  // `import x from './a'`, `import { a } from "./a"`, `export * from './a'`, `export { a } from './a'`.
  new RegExp(String.raw`\bfrom\s*(['"])${RELATIVE}\1`, 'g'),
  // `import './a'`: a module loaded for what it does.
  new RegExp(String.raw`\bimport\s*(['"])${RELATIVE}\1`, 'g'),
  // `import('./a')`, `require('./a')`.
  new RegExp(String.raw`\b(?:import|require)\s*\(\s*(['"])${RELATIVE}\1\s*[,)]`, 'g'),
  // `new URL('./a.json', import.meta.url)`: a file the config reads itself.
  new RegExp(String.raw`\bnew\s+URL\s*\(\s*(['"])${RELATIVE}\1\s*,\s*import\.meta\.url`, 'g'),
];

/** The file `specifier` names from `fromFile`, resolved as Node and Vite do; undefined when none exists or it is a package's. */
export function resolveLocalImport(fromFile: string, specifier: string): string | undefined {
  assert(specifier.startsWith('.'), 'resolveLocalImport: a relative specifier');
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const candidate of candidatesOf(base)) {
    if (!isFile(candidate)) {
      continue;
    }
    if (insidePackages(candidate)) {
      return undefined;
    }
    return candidate;
  }
  return undefined;
}

// The paths a specifier may name, in the order they are tried: itself, its TypeScript counterpart, itself with each
// extension, then the folder's index file.
function candidatesOf(base: string): readonly string[] {
  const candidates = [base];
  const extension = path.extname(base).toLowerCase();
  const counterparts = SCRIPT_COUNTERPARTS[extension];
  if (counterparts !== undefined) {
    const stem = base.slice(0, base.length - extension.length);
    for (const counterpart of counterparts) {
      candidates.push(stem + counterpart);
    }
  }
  for (const added of RESOLVED_EXTENSIONS) {
    candidates.push(base + added);
  }
  for (const added of RESOLVED_EXTENSIONS) {
    candidates.push(path.join(base, `index${added}`));
  }
  return candidates;
}

function insidePackages(file: string): boolean {
  return file.split(path.sep).includes(PACKAGES_FOLDER);
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

// The file's text, or undefined when it cannot be read (gone since it was found, unreadable): it is then still watched.
function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

type ScanState = 'code' | 'line-comment' | 'block-comment' | 'quoted';

const QUOTES: readonly string[] = ["'", '"', '`'];

// The comment that `character` followed by `next` opens, if any.
function commentOpenedBy(character: string, next: string): 'line-comment' | 'block-comment' | undefined {
  if (character !== '/') {
    return undefined;
  }
  if (next === '/') {
    return 'line-comment';
  }
  if (next === '*') {
    return 'block-comment';
  }
  return undefined;
}

// The source with its comments blanked and everything else kept, strings and template text included: a `//` inside a
// string (a URL) is not a comment. Blanked, not removed, so the text around a comment does not join into one word.
// A regular expression literal holding a quote or `//` can mislead it; the cost is one file watched or missed.
function withoutComments(source: string): string {
  let state: ScanState = 'code';
  let quote = '';
  let result = '';
  // One step per character; an escape takes two.
  for (let index = 0; index < source.length; index++) {
    const character = source.charAt(index);
    const next = source.charAt(index + 1);
    switch (state) {
      case 'code': {
        const opened = commentOpenedBy(character, next);
        if (opened === undefined) {
          if (QUOTES.includes(character)) {
            state = 'quoted';
            quote = character;
          }
          result += character;
        } else {
          state = opened;
          result += ' ';
          // Past the opener's second character, so `/*/` does not close the comment it opens.
          index++;
        }
        break;
      }
      case 'line-comment': {
        if (character === '\n') {
          state = 'code';
          result += character;
        }
        break;
      }
      case 'block-comment': {
        if (character === '*') {
          if (next === '/') {
            state = 'code';
            index++;
          }
        }
        break;
      }
      case 'quoted': {
        result += character;
        if (character === '\\') {
          result += next;
          index++;
        } else if (character === quote) {
          state = 'code';
        } else if (character === '\n') {
          // A line ends a quoted string, never a template.
          if (quote !== '`') {
            state = 'code';
          }
        }
        break;
      }
      default: {
        const unreachable: never = state;
        return unreachable;
      }
    }
  }
  return result;
}
