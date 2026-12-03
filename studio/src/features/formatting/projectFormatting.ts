// Studio's project formatting, in place of Desktop's src/ui/codeFormat/projectFormatting.ts (scripts/shared-source.json):
// Studio runs no formatter, so every project is unhosted and nothing is read (docs/formatting.md, "Studio").
import { createContext, useContext } from 'react';

export const CodeFormatProject = createContext<string | undefined>(undefined);

/** `ready` never happens in Studio; it is in the type so shared code that reads it type-checks. */
export type ProjectFormatting = { readonly kind: 'unhosted' } | { readonly kind: 'ready'; readonly info: never };

const UNHOSTED: ProjectFormatting = { kind: 'unhosted' };

export function projectFormattingOf(_projectPath: string | undefined): ProjectFormatting {
  return UNHOSTED;
}

export function refreshProjectFormatting(_projectPath: string): Promise<void> {
  return Promise.resolve();
}

export function useProjectFormatting(_projectPath: string | undefined): ProjectFormatting {
  return UNHOSTED;
}

export function useCodeFormatProject(): string | undefined {
  return useContext(CodeFormatProject);
}
