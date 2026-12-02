// Which of the Packages list's sections a person opened or closed, kept per project in this browser's storage. A
// convenience only: storage that is blocked, full or holds something else just means the defaults
// (packageSections.ts), so every read and write is guarded and every read is parsed.
import type { SectionId } from './packageSections';
import { SECTION_IDS } from './packageSections';

const KEY = 'stacki.packages.sections';
/** A project path longer than this is not remembered: keys stay small. */
const PROJECT_CHARS_MAX = 1024;

export type SectionChoices = Readonly<Partial<Record<SectionId, boolean>>>;

/** Parses what storage held; anything unexpected is dropped, key by key. */
export function parseSectionChoices(input: unknown): SectionChoices {
  if (typeof input !== 'object' || input === null) {
    return {};
  }
  const choices: Partial<Record<SectionId, boolean>> = {};
  for (const id of SECTION_IDS) {
    const value: unknown = Reflect.get(input, id);
    if (typeof value === 'boolean') {
      choices[id] = value;
    }
  }
  return choices;
}

export function readSectionChoices(project: string): SectionChoices {
  if (project.length > PROJECT_CHARS_MAX) {
    return {};
  }
  try {
    const text = localStorage.getItem(`${KEY}:${project}`);
    if (text === null) {
      return {};
    }
    const stored: unknown = JSON.parse(text);
    return parseSectionChoices(stored);
  } catch {
    return {}; // Blocked storage or a damaged entry: the defaults.
  }
}

export function writeSectionChoices(project: string, choices: SectionChoices): void {
  if (project.length > PROJECT_CHARS_MAX) {
    return;
  }
  try {
    localStorage.setItem(`${KEY}:${project}`, JSON.stringify(choices));
  } catch {
    // A choice that cannot be stored lasts until the screen closes.
  }
}
