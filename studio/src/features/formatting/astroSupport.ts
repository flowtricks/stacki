// Studio's Astro support for Prettier, in place of Desktop's src/ui/codeFormat/astroSupport.tsx
// (scripts/shared-source.json): Studio installs no packages and runs no formatter (docs/formatting.md, "Studio"), and its
// Code panel shows no Format, so nothing here is ever asked for.
import type { Translator } from '../../../vendor/stacki/src/lib/i18n/localeContext';

export function runAddAstroSupport(_projectPath: string, _translate: Translator): Promise<boolean> {
  return Promise.resolve(false);
}

export function reportAstroSupportNeeded(_projectPath: string, _translate: Translator, _retry: () => void): void {
  // Studio formats nothing, so it never needs the plugin.
}
