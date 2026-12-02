// The named parts of a page's frontmatter group in the data picker. Everything the frontmatter brings in
// belongs to that one group: its own variables first, then its asset imports ("Imports") and the data and
// code modules it imports ("Imported files"). The names are shared by the data tree, which tags the rows it
// builds, and the picker, which draws each part under the frontmatter heading.

export const IMPORTS_PART = 'imports';
export const IMPORTED_FILES_PART = 'imported-files';

export type FrontmatterPart = typeof IMPORTS_PART | typeof IMPORTED_FILES_PART;

/** Whether `part` names a part of the frontmatter group. */
export function isFrontmatterPart(part: unknown): part is FrontmatterPart {
  return part === IMPORTS_PART || part === IMPORTED_FILES_PART;
}
