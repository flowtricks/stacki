// The file name, and so the URL, a new page gets from the name its author typed in the New page dialog.
//
// Why one function: a URL is read, shared and typed, and a capital letter or a space in it is a surprise ("/About",
// "/my%20page"), so the name is turned into a slug: lower case, words joined by single hyphens. The main process
// creates the file with it and the renderer's toast names the same file, so the two cannot disagree.
//
// Kept as typed: a dynamic route parameter (`[slug]`, `[...path]`), whose name is code the page reads back, and the
// folders of a path (`blog/first post` becomes `blog/first-post`). Letters of any alphabet stay (a page called
// "关于" keeps its name); only what a URL should not carry (spaces, punctuation, symbols) becomes a hyphen.

const DYNAMIC_SEGMENT = /^\[(?:\.\.\.)?[A-Za-z0-9_]+\]$/;
const NOT_WORD = /[^\p{L}\p{N}_]+/gu;

/** The page file's path under src/pages without its extension, or '' when the name has nothing a file name can hold. */
export function pageFileSlug(name: string): string {
  const segments: string[] = [];
  for (const raw of name
    .trim()
    .replace(/\.astro$/i, '')
    .split('/')) {
    const segment = raw.trim();
    if (DYNAMIC_SEGMENT.test(segment)) {
      segments.push(segment);
      continue;
    }
    const slug = segment
      .toLowerCase()
      .replace(NOT_WORD, '-')
      .replace(/^-+|-+$/g, '');
    if (slug.length > 0) {
      segments.push(slug);
    }
  }
  return segments.join('/');
}
