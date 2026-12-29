// Folders the project's own tools never lint: what a build, a host or Stacki generates, and what a package manager
// vendors. Nobody writes these files by hand, so a finding in one is noise the person cannot act on: Astro's
// `.astro/` types (`declare module` in a .d.ts), `dist/`, `node_modules/`, a host's output, and all of `.stacki/`
// (Stacki's own component-canvas pages, previews and caches; its tracked JSON settings are not source to lint either).
//
// They are kept out three ways, so a project whose config predates this list is covered too: the ESLint and Stylelint
// files Stacki writes ignore them (lintRulePlan.ts), Stylelint's run passes them as `--ignore-pattern`
// (lintToolCommands.ts), and a report's findings in them are dropped when it is read (lintToolOutput.ts).

/** Project-relative folders, `/`-terminated. */
export const LINT_GENERATED_FOLDERS = ['.astro/', 'dist/', 'node_modules/', '.stacki/', '.vercel/', '.netlify/', '.cloudflare/', '.output/'] as const;

/** The same folders as globs, for an ESLint `ignores` entry and a Stylelint `ignoreFiles` list. */
export const LINT_GENERATED_GLOBS: readonly string[] = LINT_GENERATED_FOLDERS.map((folder) => `${folder}**`);

/** Whether a project-relative, `/`-separated file is inside a generated folder at the project's root. */
export function lintGeneratedFile(file: string): boolean {
  return LINT_GENERATED_FOLDERS.some((folder) => file.startsWith(folder));
}
