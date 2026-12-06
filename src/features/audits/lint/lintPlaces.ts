// Where a lint finding goes when it is clicked. A tool names a file and a line; the canvas selects elements, so for a
// page or component the line is turned into the deepest element whose source holds it (the tree the built-in audit
// read, with its source offsets), and for any other file (a script, a stylesheet, a config) the code opens at the line.
// Lighthouse names a page by address: the page whose route it is opens.
import type { PageNode } from '../../../../shared/page/pageNode';
import { nodeChildren } from '../../../../shared/page/auditMarkup';

/** The 0-based offset where 1-based `line` starts in `source`; the end of the source for a line past it. */
export function offsetOfLine(source: string, line: number): number {
  let offset = 0;
  // Bounded by the line asked for and by the source: each turn moves past one newline.
  for (let current = 1; current < line; current += 1) {
    const next = source.indexOf('\n', offset);
    if (next < 0) {
      return source.length;
    }
    offset = next + 1;
  }
  return offset;
}

/** The trail (child indexes from the roots) of the deepest node whose source range holds `offset`; undefined when none does. */
export function trailAtOffset(nodes: readonly PageNode[], offset: number): readonly number[] | undefined {
  const trail: number[] = [];
  let list = nodes;
  // Each turn goes one level deeper, so the walk ends within the tree's depth.
  while (list.length > 0) {
    const index = list.findIndex((node) => node.start !== undefined && node.end !== undefined && node.start <= offset && offset < node.end);
    const found = index < 0 ? undefined : list[index];
    if (found === undefined) {
      break;
    }
    trail.push(index);
    list = nodeChildren(found);
  }
  return trail.length === 0 ? undefined : trail;
}

/** The route of a measured page's address, when one of the project's routes is it: `http://localhost:4321/about/` → `/about`. */
export function routeOfPage(page: string, routes: readonly string[]): string | undefined {
  let path: string;
  try {
    path = new URL(page).pathname;
  } catch {
    path = page;
  }
  const trim = (value: string): string => (value.length > 1 ? value.replace(/\/+$/, '').replace(/\/index\.html$/, '') : value);
  const wanted = trim(path) || '/';
  return routes.find((route) => trim(route) === wanted);
}

/** A file the canvas edits (its elements can be selected); any other opens as code. */
export function isMarkupFile(file: string): boolean {
  return /\.(astro|md|mdx)$/.test(file);
}
