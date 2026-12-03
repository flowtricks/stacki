// Studio's format service, in place of Desktop's src/ui/codeFormat/formatCode.ts (scripts/shared-source.json). Studio
// cannot run a project's node_modules, so nothing formats here: every editor's Format is unavailable and says so
// (docs/formatting.md, "Studio"). Mapping this module keeps Desktop's formatting contract, detection and style readers,
// about 28 KB that nothing in Studio would call, out of Studio's release.
import { err, type Result } from '../../../vendor/stacki/shared/core/result';
import type { FormatFragment } from '../../../vendor/stacki/shared/properties/formatting/formatFragment';
import type { ProjectFormatting } from './projectFormatting';

export interface CodeFormatTarget {
  readonly path: string;
  readonly fragment: FormatFragment;
}

export interface CodeFormatRequest extends CodeFormatTarget {
  readonly projectPath: string;
  readonly text: string;
}

export interface FormatError {
  readonly code: 'unavailable';
  readonly detail?: string;
}

/** Studio's one reason: formatting runs in the Stacki app. */
export type FormatBlocker = { readonly kind: 'unhosted' } | { readonly kind: 'astro-support'; readonly info: never };

const UNHOSTED: FormatBlocker = { kind: 'unhosted' };

export function snippetTarget(language: string | undefined): CodeFormatTarget {
  return { path: `snippet.${language === 'css' ? 'css' : 'ts'}`, fragment: 'file' };
}

export function formatBlockerOf(_state: ProjectFormatting, _target: CodeFormatTarget): FormatBlocker | undefined {
  return UNHOSTED;
}

export function formatCode(_request: CodeFormatRequest): Promise<Result<string, FormatError>> {
  return Promise.resolve(err({ code: 'unavailable' }));
}
