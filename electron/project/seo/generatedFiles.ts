// Gathers a generated file from wherever it is read — the running preview, a temporary build, the output
// folder — the same way for each: robots.txt is one file; a sitemap is its first file, and when that is an
// index, the sitemaps it names, read in order up to `generatedFilesMax` files and `generatedCharsMax`
// characters. Each sitemap is read with the editors' own parser (sitemap/sitemapXml.ts), so a reply that is
// not a sitemap is refused here rather than shown as one.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { GeneratedFile, GeneratedProblem } from '../../../shared/properties/seo/seoGenerated';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { parseSitemapFile } from '../../../shared/properties/seo/sitemap/sitemapXml';
import { projectPath } from './seoFiles';
import { builtPlaces } from './siteModel';
import { readPreviewText, type PreviewAsk } from './previewText';

export type FileAnswer = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'problem'; readonly problem: GeneratedProblem };

/** Reads one served path (base included) from one place. */
export type ServedReader = (servedPath: string) => Promise<FileAnswer>;

export type Gathered =
  | { readonly kind: 'files'; readonly files: readonly GeneratedFile[]; readonly skipped: number }
  | { readonly kind: 'problem'; readonly problem: GeneratedProblem };

export async function gatherRobots(first: string, read: ServedReader): Promise<Gathered> {
  const answer = await read(first);
  if (answer.kind === 'problem') {
    return answer;
  }
  // A preview's error page or a route that answers HTML is not robots.txt.
  if (/^\s*<(?:!doctype|html)/i.test(answer.text)) {
    return { kind: 'problem', problem: 'unreadable' };
  }
  return { kind: 'files', files: [{ path: first, text: answer.text }], skipped: 0 };
}

function childPath(location: string): string | undefined {
  try {
    const url = new URL(location, 'http://site.invalid');
    return url.pathname.length <= SEO_LIMITS.pathCharsMax ? url.pathname : undefined;
  } catch {
    return undefined;
  }
}

export async function gatherSitemap(first: string, read: ServedReader): Promise<Gathered> {
  const files: GeneratedFile[] = [];
  const queue: string[] = [first];
  const seen = new Set<string>();
  let characters = 0;
  let skipped = 0;
  for (let index = 0; index < queue.length; index += 1) {
    const next = queue[index];
    assert(next !== undefined, 'The gathering reads inside its queue');
    if (seen.has(next)) {
      continue;
    }
    seen.add(next);
    if (files.length >= SEO_LIMITS.generatedFilesMax) {
      skipped += 1;
      continue;
    }
    const answer = await read(next);
    if (answer.kind === 'problem') {
      // The first file is the sitemap; a child that cannot be read is counted as left out.
      if (files.length === 0) {
        return answer;
      }
      skipped += 1;
      continue;
    }
    if (characters + answer.text.length > SEO_LIMITS.generatedCharsMax) {
      skipped += 1;
      continue;
    }
    let parsed;
    try {
      parsed = parseSitemapFile(answer.text);
    } catch {
      if (files.length === 0) {
        return { kind: 'problem', problem: 'unreadable' };
      }
      skipped += 1;
      continue;
    }
    characters += answer.text.length;
    files.push({ path: next, text: answer.text });
    if (parsed.kind === 'sitemapindex') {
      queue.push(...parsed.entries.flatMap((entry) => childPath(entry.url) ?? []));
    }
  }
  assert(files.length <= SEO_LIMITS.generatedFilesMax, 'A result holds a bounded number of files');
  return { kind: 'files', files, skipped };
}

/** Reads from the project's running preview. */
export function previewReader(origin: string, ask: PreviewAsk): ServedReader {
  return async (servedPath) => {
    const answer = await readPreviewText(origin, servedPath, ask);
    switch (answer.kind) {
      case 'text':
        return { kind: 'text', text: answer.text };
      case 'missing':
        return { kind: 'problem', problem: 'not-served' };
      case 'too-large':
        return { kind: 'problem', problem: 'too-large' };
      case 'slow':
        return { kind: 'problem', problem: 'slow' };
      case 'unreachable':
        return { kind: 'problem', problem: 'unreachable' };
      default: {
        const exhaustive: never = answer;
        return exhaustive;
      }
    }
  };
}

/** The file a built folder holds for a served path: without the base (builtPlaces finds it under one). */
export function builtName(base: string, servedPath: string): string | undefined {
  const prefix = base === '/' ? '' : base;
  if (!servedPath.startsWith(`${prefix}/`)) {
    return undefined;
  }
  const name = servedPath.slice(prefix.length + 1);
  return name.length === 0 || name.split('/').some((part) => part === '..' || part === '') ? undefined : name;
}

function readBounded(absolute: string): FileAnswer {
  try {
    const status = fs.statSync(absolute);
    if (!status.isFile()) {
      return { kind: 'problem', problem: 'not-served' };
    }
    if (status.size > SEO_LIMITS.fileCharsMax * 4) {
      return { kind: 'problem', problem: 'too-large' };
    }
    const text = fs.readFileSync(absolute, 'utf8');
    return text.length > SEO_LIMITS.fileCharsMax ? { kind: 'problem', problem: 'too-large' } : { kind: 'text', text };
  } catch {
    return { kind: 'problem', problem: 'not-served' };
  }
}

/**
 * Reads from a built folder: an absolute folder of our own (a temporary build), or the project's output folder
 * (project-relative, links refused). Server adapters put the static part of a build in `client/`.
 */
export function builtReader(
  place: { readonly kind: 'folder'; readonly folder: string } | { readonly kind: 'project'; readonly root: string; readonly folder: string },
  base: string,
): ServedReader {
  return (servedPath) => {
    const name = builtName(base, servedPath);
    if (name === undefined) {
      return Promise.resolve({ kind: 'problem', problem: 'not-served' });
    }
    for (const candidate of builtPlaces(base, name)) {
      const absolute = place.kind === 'folder' ? path.join(place.folder, ...candidate.split('/')) : projectPath(place.root, `${place.folder}/${candidate}`);
      if (absolute === undefined) {
        continue;
      }
      const answer = readBounded(absolute);
      if (answer.kind === 'text' || answer.problem !== 'not-served') {
        return Promise.resolve(answer);
      }
    }
    return Promise.resolve({ kind: 'problem', problem: 'not-served' });
  };
}

/** When a built file was written, for its age. */
export function builtAtMs(root: string, folder: string, base: string, servedPath: string): number | undefined {
  const name = builtName(base, servedPath);
  for (const candidate of name === undefined ? [] : builtPlaces(base, name)) {
    const absolute = projectPath(root, `${folder}/${candidate}`);
    try {
      return absolute === undefined ? undefined : Math.trunc(fs.statSync(absolute).mtimeMs);
    } catch {
      continue;
    }
  }
  return undefined;
}
