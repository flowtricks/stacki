// The editor's code-split chunks: where they live, which request paths name one, and how long a browser may keep one.
// Both hosts (the Cloudflare Worker and the container's dev server) import this file, so the route that serves a chunk
// and the build that names it cannot drift apart.

// esbuild writes every shared or lazily loaded module into `dist/chunks/` (`chunkNames` in scripts/build.ts) and
// `dist/studio.js` imports them by relative path, which a browser resolves against `/studio/`.
export const STUDIO_CHUNK_DIRECTORY = 'chunks';

// A chunk name is what esbuild's `[name]-[hash]` produces: letters, digits, underscore and hyphen. Anything else (a dot,
// a slash, a percent escape, a backslash, an empty name) is not a file the build wrote, so it is never read from disk.
const CHUNK_PATH = /^\/studio\/chunks\/([A-Za-z0-9_-]{1,128})\.(js|css)$/;

export type StudioChunk = { readonly name: string; readonly extension: 'js' | 'css' };

// The chunk a URL pathname names, or undefined when it names anything else. `pathname` comes from `new URL(...)`, which
// has already resolved `.` and `..` segments, but the pattern does not rely on that: it admits no slash after the prefix.
export function parseStudioChunkPath(pathname: string): StudioChunk | undefined {
  const match = CHUNK_PATH.exec(pathname);
  if (match === null) {
    return undefined;
  }
  const name = match[1];
  const extension = match[2];
  if (name === undefined) {
    return undefined;
  }
  if (extension === 'js' || extension === 'css') {
    return { name, extension };
  }
  return undefined;
}

export function studioChunkContentType(chunk: StudioChunk): string {
  return chunk.extension === 'js' ? 'text/javascript' : 'text/css';
}

// The file name carries the content hash, so a given URL never changes meaning: a new build writes new names. That is
// what makes `immutable` safe. `private` because the chunks are only served to a signed-in editor, and a shared cache
// must not hand them to anyone else.
export const STUDIO_CHUNK_CACHE_CONTROL = 'private, max-age=31536000, immutable';
