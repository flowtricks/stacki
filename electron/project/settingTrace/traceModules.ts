// The project files a trace reads, as syntax trees: found from an import specifier the way Vite finds a relative
// one (the written path, then the usual extensions, then an index file), read through a bounded port, and parsed
// by TypeScript's parser without running anything. JSON is parsed as JSON text, so its keys have positions too.
// Bare specifiers (packages) and aliases are not followed: what a package exports is not the project's to edit.
import * as path from 'node:path';
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { TraceReason, TraceSpan } from '../../../shared/properties/settingTrace/settingTraceContract';
import { SETTING_TRACE_LIMITS } from '../../../shared/properties/settingTrace/settingTraceLimits';

/** One read of a project file, as a trace sees it. */
export type SourceRead =
  { readonly kind: 'text'; readonly text: string } | { readonly kind: 'missing' } | { readonly kind: 'too-large' } | { readonly kind: 'unreadable' };

/** The host's way to a project's files, project-relative; bounded and confined to the project by the host. */
export interface TraceFiles {
  readonly read: (file: string) => SourceRead;
}

export interface TraceModule {
  /** Project-relative, `/`-separated. */
  readonly file: string;
  readonly text: string;
  readonly source: ts.SourceFile;
  /** The value a JSON file holds; undefined for a script. */
  readonly json: ts.Expression | undefined;
}

const SCRIPT_KINDS: Readonly<Record<string, ts.ScriptKind>> = {
  '.ts': ts.ScriptKind.TS,
  '.mts': ts.ScriptKind.TS,
  '.cts': ts.ScriptKind.TS,
  '.js': ts.ScriptKind.JS,
  '.mjs': ts.ScriptKind.JS,
  '.cjs': ts.ScriptKind.JS,
};

/** The extensions tried after a specifier written without one, in Vite's order for these kinds. */
const GUESSED_EXTENSIONS = ['.ts', '.mts', '.js', '.mjs', '.json'] as const;

/** Whether a file is one a trace may read as code or data. */
export function traceableFile(file: string): boolean {
  const extension = path.posix.extname(file);
  return extension === '.json' || SCRIPT_KINDS[extension] !== undefined;
}

/** A module parsed from its text: a script, or JSON whose one value is its root. Undefined when the text does not parse. */
export function parseModule(file: string, text: string): TraceModule | undefined {
  assert(text.length <= SETTING_TRACE_LIMITS.sourceCharsMax, 'A parsed module is bounded');
  const extension = path.posix.extname(file);
  if (extension === '.json') {
    // JSON.parse decides whether the text is JSON (TypeScript's JSON reader forgives); its reader gives the positions.
    try {
      JSON.parse(text);
    } catch {
      return undefined;
    }
    const json = ts.parseJsonText(file, text);
    const statement = json.statements[0];
    return statement === undefined ? undefined : { file, text, source: json, json: statement.expression };
  }
  const kind = SCRIPT_KINDS[extension];
  assert(kind !== undefined, 'Only a script or JSON is parsed');
  return { file, text, source: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind), json: undefined };
}

/** The lines a node covers, from its first token to its end, 1-based. */
export function spanOf(module: TraceModule, node: ts.Node): TraceSpan {
  const start = node.getStart(module.source);
  const end = Math.max(start, node.getEnd() - 1);
  const line = module.source.getLineAndCharacterOfPosition(start).line + 1;
  const lineLast = module.source.getLineAndCharacterOfPosition(end).line + 1;
  assert(line >= 1, 'A span starts on a line');
  assert(lineLast >= line, 'A span ends on or after its first line');
  return { file: module.file, line, lineLast };
}

/** The project-relative files a specifier may mean, most likely first; undefined when it is not a project path. */
export function candidateFiles(fromFile: string, specifier: string): readonly string[] | undefined {
  let joined: string;
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  } else if (specifier.startsWith('/')) {
    joined = path.posix.normalize(specifier.slice(1));
  } else {
    return undefined;
  }
  if (joined.startsWith('../') || joined === '..' || joined.startsWith('/') || joined === '.' || joined.length === 0) {
    return [];
  }
  const extension = path.posix.extname(joined);
  if (traceableFile(joined)) {
    // TypeScript's own convention: `./consts.js` in a .ts file means `./consts.ts`.
    const twin = extension === '.js' ? `${joined.slice(0, -3)}.ts` : extension === '.mjs' ? `${joined.slice(0, -4)}.mts` : undefined;
    return twin === undefined ? [joined] : [joined, twin];
  }
  return [...GUESSED_EXTENSIONS.map((each) => `${joined}${each}`), ...GUESSED_EXTENSIONS.map((each) => `${joined}/index${each}`)];
}

/** The module a specifier names from `fromFile`, read and parsed, or why it cannot be. */
export function loadModule(files: TraceFiles, fromFile: string, specifier: string): Result<TraceModule, TraceReason> {
  const candidates = candidateFiles(fromFile, specifier);
  if (candidates === undefined) {
    return err('package');
  }
  for (const candidate of candidates) {
    if (candidate.split('/').includes('node_modules')) {
      return err('package');
    }
    const read = files.read(candidate);
    switch (read.kind) {
      case 'missing':
        continue;
      case 'too-large':
        return err('too-large');
      case 'unreadable':
        return err('unreadable');
      case 'text': {
        const module = parseModule(candidate, read.text);
        return module === undefined ? err('unreadable') : ok(module);
      }
      default: {
        const exhaustive: never = read;
        return exhaustive;
      }
    }
  }
  return err('missing-file');
}
