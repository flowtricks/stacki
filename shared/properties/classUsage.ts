// Which files, other than the page, mention each class of a subtree (component:classUsage).
//
// Create component asks before it offers to move CSS: a class no other file mentions is used only by
// the markup it extracts, so its rules can go with it; a class mentioned elsewhere (a utility, a shared
// class) keeps its rules where they are. Main reads the project the way the unused-selector analysis
// does (electron/properties/classMentions.ts); this file holds the wire shapes and their bounds.

import { assert } from '../core/assert';
import { list, record, text } from '../core/boundary';
import { LIMITS, PLATFORM_LIMITS } from '../core/limits';

export const CLASS_USAGE_LIMITS = {
  /** Classes one question asks about: every class of one extracted subtree, however many. */
  classesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Characters of one class name. */
  classCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Characters of one project-relative file path: the platform's path limit. */
  fileCharsMax: LIMITS.ipcPathCharsMax,
} as const satisfies Record<string, number>;

/** One class and the files, other than the page, that mention it; [] when none does. */
export interface ClassUsage {
  readonly name: string;
  readonly files: readonly string[];
}

export interface ClassUsageReply {
  readonly classes: readonly ClassUsage[];
}

/** The classes a question asks about: distinct, non-empty, without whitespace, within the bounds. */
export function parseClassUsageNames(input: unknown): readonly string[] {
  const names = list(className)(input);
  if (names.length > CLASS_USAGE_LIMITS.classesMax) {
    throw new Error('Class usage: too many classes');
  }
  if (new Set(names).size !== names.length) {
    throw new Error('Class usage: a class is asked about twice');
  }
  assert(names.length <= CLASS_USAGE_LIMITS.classesMax, 'parseClassUsageNames: the question is within its bound');
  return names;
}

/** Main's answer: one entry per class, each naming every project-relative file that mentions it. */
export function parseClassUsageReply(input: unknown): ClassUsageReply {
  const value = record(input);
  const classes = list(classUsage)(value['classes']);
  if (classes.length > CLASS_USAGE_LIMITS.classesMax) {
    throw new Error('Class usage: too many classes');
  }
  if (new Set(classes.map((entry) => entry.name)).size !== classes.length) {
    throw new Error('Class usage: a class is answered twice');
  }
  return { classes };
}

function classUsage(input: unknown): ClassUsage {
  const value = record(input);
  const files = list(relativeFile)(value['files']);
  assert(new Set(files).size <= files.length, 'classUsage: a set of the files is no larger than the list');
  return { name: className(value['name']), files };
}

function className(input: unknown): string {
  const name = text(input);
  if (name.length === 0 || name.length > CLASS_USAGE_LIMITS.classCharsMax) {
    throw new Error('Class usage: a class name is not empty');
  }
  if (/\s/.test(name)) {
    throw new Error('Class usage: a class name has no whitespace');
  }
  assert(name.length > 0, 'className: a parsed class name is non-empty');
  return name;
}

function relativeFile(input: unknown): string {
  const file = text(input);
  if (file.length === 0 || file.length > CLASS_USAGE_LIMITS.fileCharsMax) {
    throw new Error('Class usage: a file path is not empty');
  }
  if (file.startsWith('/')) {
    throw new Error('Class usage: a file path is relative to the project');
  }
  assert(file.length <= CLASS_USAGE_LIMITS.fileCharsMax, 'relativeFile: a parsed path is within its bound');
  return file;
}
