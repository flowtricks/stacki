// Studio's field Format, in place of Desktop's src/ui/codeFormat/fieldFormat.ts (scripts/shared-source.json). Studio
// cannot run a project's node_modules and shows no Format (docs/formatting.md, "Studio"), so its code fields bind no key:
// Shift+Option+F types what it types, as it did before.
import type { Extension } from '@codemirror/state';
import type { FormatFragment } from '../../../vendor/stacki/shared/properties/formatting/formatFragment';

export interface FieldFormatTarget {
  readonly path: string;
  readonly fragment: FormatFragment;
}

export type FieldTargetOf = (text: string) => FieldFormatTarget | undefined;

const NOTHING: Extension = [];

export function snippetTarget(fragment: FormatFragment, language: 'css' | 'typescript' | 'astro'): FieldFormatTarget {
  return { path: `snippet.${language === 'typescript' ? 'ts' : language}`, fragment };
}

export function useFieldFormat(_targetOf: FieldTargetOf): Extension {
  return NOTHING;
}
