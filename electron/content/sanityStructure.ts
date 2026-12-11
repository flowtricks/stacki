// The order a site's own Sanity Studio lists its collections in.
//
// Sanity does not keep that order in the dataset: it is the Studio's code — a
// structure resolver (`structureTool({ structure })`) whose `.items([…])` lists
// types one after another, by name, as `S.documentTypeListItem("booklet")` or a
// helper such as `orderable("booklet", "Booklets")`. So it is read from that
// code: in each file that imports `sanity/structure`, the `.items([…])` list
// that names the most of the dataset's collections — the full sidebar, rather
// than a nested pane's list or a narrower one for restricted editors — scanned
// in order for quoted names; an entry that is a helper call —
// `spiritualDevelopment()` — is read from the helper's own definition. Quoted
// names elsewhere in the file (queries, comments) are not the sidebar's. A type
// the Studio does not name keeps its place after the ones it does. Nothing is
// run; a project without a Studio has no order to give.

import { assert } from '../../shared/core/assert';
import fs from 'node:fs';
import path from 'node:path';
import { identifierMentionSource } from '../../shared/page/identifierMention';

// Source files, and the folders that hold none of the project's own.
const SOURCE = /\.(ts|tsx|js|jsx|mjs|mts)$/;
const SKIPPED = new Set(['node_modules', 'dist', '.astro', '.git', '.stacki', 'public']);

/** Collection names in the order the Studio's structure names them. */
export function sanityStructureOrder(projectRoot: string, types: readonly string[]): string[] {
  const order: string[] = [];
  for (const file of structureFiles(projectRoot)) {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const name of sidebarNames(text, types)) {
      if (!order.includes(name)) {
        order.push(name);
      }
    }
  }
  return order;
}

// Helper definitions read when an items list calls one, and how much of each.
const TOKEN = /["'`]([A-Za-z_][\w.-]*)["'`]|\b([A-Za-z_]\w*)\(\)/g;

// The collections an `.items([…])` list names, in order, helper calls read from
// their definitions; of every such list in the file, the one naming the most.
function sidebarNames(text: string, types: readonly string[]): string[] {
  let best: string[] = [];
  for (const list of itemsLists(text)) {
    const names = namesIn(text, list).filter((name) => types.includes(name));
    if (new Set(names).size > new Set(best).size) {
      best = names;
    }
  }
  return best;
}

function namesIn(text: string, list: string): string[] {
  const out: string[] = [];
  for (const match of list.matchAll(TOKEN)) {
    const quoted = match[1];
    const helper = match[2];
    if (quoted !== undefined) {
      out.push(quoted);
    } else if (helper !== undefined) {
      out.push(...helperNames(text, helper));
    }
  }
  return out;
}

// Every `.items([` … `])` in the file, by bracket depth (strings are not
// tracked: a bracket inside a quoted title is rare and only shifts order).

function itemsLists(text: string): string[] {
  const lists: string[] = [];
  let from = 0;
  // Each match starts later than the last, so the text's own length ends the loop.
  for (let start = text.indexOf('.items([', from); start !== -1; start = text.indexOf('.items([', from)) {
    const list = bracketed(text, start);
    if (list !== undefined) {
      lists.push(list);
    }
    from = start + 1;
  }
  return lists;
}

function bracketed(text: string, start: number): string | undefined {
  let depth = 0;
  for (let index = start + '.items('.length; index < text.length; index++) {
    const char = text.charAt(index);
    if (char === '[') {
      depth += 1;
    } else if (char === ']') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, index);
      }
    }
  }
  return undefined;
}

// A helper's own definition: from its line to the next line indented as far as
// it is (the next statement beside it).
function helperNames(text: string, helper: string): string[] {
  const definition = new RegExp(`^([ \\t]*)(?:export\\s+)?(?:const|let|function)\\s+${identifierMentionSource(helper)}`, 'm').exec(text);
  if (!definition) {
    return [];
  }
  const indent = definition[1] ?? '';
  const start = definition.index;
  const rest = text.slice(start + definition[0].length);
  const next = new RegExp(`\\n${indent}(?=\\S)`).exec(rest);
  const body = next ? rest.slice(0, next.index) : rest;
  return [...body.matchAll(TOKEN)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

/** `names` sorted by a structure order; names it does not mention keep theirs, after. */
export function inStructureOrder(names: readonly string[], order: readonly string[]): string[] {
  const place = (name: string) => {
    const index = order.indexOf(name);
    return index === -1 ? order.length : index;
  };
  return [...names].sort((left, right) => place(left) - place(right));
}

// The project's source files that build a Studio structure, breadth first.
function structureFiles(projectRoot: string): string[] {
  return projectSourceFiles(projectRoot, (text) => /from\s+["']sanity\/structure["']/.test(text));
}

/** Every source file of the project's own whose text passes `test`, breadth first, however deep it sits. */
export function projectSourceFiles(projectRoot: string, test: (text: string) => boolean): string[] {
  const out: string[] = [];
  // A link is neither a directory nor a file here, so the walk visits each real folder once.
  const queue: string[] = [projectRoot];
  for (let at = 0; at < queue.length; at++) {
    const directory = queue[at];
    assert(directory !== undefined, 'A queued folder is in bounds');
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name)) {
          queue.push(full);
        }
      } else if (entry.isFile() && SOURCE.test(entry.name)) {
        if (passes(full, test)) {
          out.push(full);
        }
      }
    }
  }
  return out;
}

function passes(file: string, test: (text: string) => boolean): boolean {
  try {
    return test(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
}
