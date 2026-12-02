// What a robots.txt or sitemap made by code actually produces, for the editors to show when no file of the
// project holds it. The host finds it one of four ways, best first:
//
//   - `served`: the project's own preview (its dev server, on this computer only) answered with the file;
//   - `preview`: worked out from the project's files and settings without running anything (astro-robots-txt's
//     plain options, or a sitemap integration's pages);
//   - `built`: a build the person asked for, into a temporary folder outside the project;
//   - `last-build`: what the project's output folder holds from an earlier build, offered beside the others
//     and never as the truth, since it is as old as that build.
//
// The text crosses the boundary as the file says it, bounded, and the screens read it with the same parsers
// the editors use for a plain file (robots/robotsDocument.ts, sitemap/sitemapXml.ts).
import { boolean, count, object, optional, text } from '../../core/boundary';
import { assert } from '../../core/assert';
import { SEO_LIMITS } from './seoLimits';
import { parseSeoTarget, type SeoTarget } from './seoContract';

export const GENERATED_ORIGINS = ['served', 'preview', 'built', 'last-build'] as const;
export type GeneratedOrigin = (typeof GENERATED_ORIGINS)[number];

/** Why the best way of finding the result did not give one. Each has its own words on the screens. */
export const GENERATED_PROBLEMS = [
  'stopped',
  'unreachable',
  'not-served',
  'too-large',
  'slow',
  'unreadable',
  'build-failed',
  'build-slow',
  'not-built',
  'cancelled',
  'busy',
] as const;
export type GeneratedProblem = (typeof GENERATED_PROBLEMS)[number];

export interface GeneratedFile {
  /** The path the site serves it at, base included: `/robots.txt`, `/sitemap-0.xml`. */
  readonly path: string;
  readonly text: string;
}

export interface GeneratedResult {
  readonly origin: GeneratedOrigin;
  /** `approximate`: the site's own code changes the file in ways that cannot be worked out without running it. */
  readonly accuracy: 'exact' | 'approximate';
  /** The file, and for a sitemap index the sitemaps it names, in that order. */
  readonly files: readonly GeneratedFile[];
  /** Sitemaps an index named beyond what was read. */
  readonly filesSkipped: number;
  /** When the file was made, in milliseconds since 1970, for a last build's age; undefined when it is now. */
  readonly madeAtMs: number | undefined;
}

/** A page file that makes many pages (`[slug].astro`), and the addresses it makes when they are known. */
export interface GeneratedRoute {
  readonly file: string;
  /** The route as the site serves it, brackets kept: `/vets/[slug]/`. */
  readonly path: string;
  /** The content collection the file reads, when its code names one plainly. */
  readonly collection: string | undefined;
  /** The paths it makes, from the running preview; undefined when unknown. */
  readonly paths: readonly string[] | undefined;
  /** How many pages it makes, when known (from the paths, or the collection's entries). */
  readonly total: number | undefined;
}

export interface GeneratedReply {
  /** The result to show; undefined when none could be found (`problem` says why). */
  readonly result: GeneratedResult | undefined;
  readonly problem: GeneratedProblem | undefined;
  /** What the output folder holds from an earlier build, offered beside `result`. */
  readonly lastBuild: GeneratedResult | undefined;
  /** The project's preview serves this file, so a running preview shows it as it is. */
  readonly served: boolean;
  /** The preview is running now. */
  readonly running: boolean;
  /** A build into a temporary folder can show it (Desktop only). */
  readonly buildable: boolean;
  readonly routes: readonly GeneratedRoute[];
  /** Paths of pages whose own file asks search engines not to index them (a robots meta tag or a `noindex` prop). */
  readonly noindex: readonly string[];
}

export interface GeneratedRequest {
  readonly target: SeoTarget;
}

export const NO_GENERATED: GeneratedReply = {
  result: undefined,
  problem: undefined,
  lastBuild: undefined,
  served: false,
  running: false,
  buildable: false,
  routes: [],
  noindex: [],
};

export function parseGeneratedRequest(input: unknown): GeneratedRequest {
  return object({ target: parseSeoTarget })(input);
}

function oneOf<const T extends readonly string[]>(values: T): (input: unknown) => T[number] {
  return (input) => {
    const found = values.find((value) => value === input);
    if (found === undefined) {
      throw new Error('Unexpected value in a generated reply');
    }
    return found;
  };
}

function bounded<T>(max: number, parse: (input: unknown) => T): (input: unknown) => readonly T[] {
  return (input) => {
    if (!Array.isArray(input)) {
      throw new Error('Expected a list');
    }
    if (input.length > max) {
      throw new Error('A generated reply list is too long');
    }
    return input.map((each: unknown) => parse(each));
  };
}

function servedPath(input: unknown): string {
  const value = text(input);
  if (!value.startsWith('/') || value.length > SEO_LIMITS.pathCharsMax) {
    throw new Error('A served path starts with / and is bounded');
  }
  return value;
}

function fileText(input: unknown): string {
  const value = text(input);
  if (value.length > SEO_LIMITS.fileCharsMax) {
    throw new Error('A generated file is too large');
  }
  return value;
}

function parseFile(input: unknown): GeneratedFile {
  const value = object({ path: servedPath, text: fileText })(input);
  return { path: value.path, text: value.text };
}

export function parseGeneratedResult(input: unknown): GeneratedResult {
  const value = object({
    origin: oneOf(GENERATED_ORIGINS),
    accuracy: oneOf(['exact', 'approximate']),
    files: bounded(SEO_LIMITS.generatedFilesMax, parseFile),
    filesSkipped: count,
    madeAtMs: optional(count),
  })(input);
  const total = value.files.reduce((sum, file) => sum + file.text.length, 0);
  if (total > SEO_LIMITS.generatedCharsMax) {
    throw new Error('A generated result is too large');
  }
  if (value.files.length === 0) {
    throw new Error('A generated result holds at least one file');
  }
  return { origin: value.origin, accuracy: value.accuracy, files: value.files, filesSkipped: value.filesSkipped, madeAtMs: value.madeAtMs };
}

function parseRoute(input: unknown): GeneratedRoute {
  const value = object({
    file: text,
    path: servedPath,
    collection: optional(text),
    paths: optional(bounded(SEO_LIMITS.routePathsMax, servedPath)),
    total: optional(count),
  })(input);
  return { file: value.file, path: value.path, collection: value.collection, paths: value.paths, total: value.total };
}

export function parseGeneratedReply(input: unknown): GeneratedReply {
  const value = object({
    result: optional(parseGeneratedResult),
    problem: optional(oneOf(GENERATED_PROBLEMS)),
    lastBuild: optional(parseGeneratedResult),
    served: boolean,
    running: boolean,
    buildable: boolean,
    routes: bounded(SEO_LIMITS.routesMax, parseRoute),
    noindex: bounded(SEO_LIMITS.pagesMax, servedPath),
  })(input);
  if (value.lastBuild !== undefined) {
    assert(value.lastBuild.origin === 'last-build', 'A last build is labelled as one');
  }
  return {
    result: value.result,
    problem: value.problem,
    lastBuild: value.lastBuild,
    served: value.served,
    running: value.running,
    buildable: value.buildable,
    routes: value.routes,
    noindex: value.noindex,
  };
}
