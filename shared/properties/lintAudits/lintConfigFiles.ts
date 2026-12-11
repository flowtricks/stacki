// The files whose change can change what the project's own lint tools check: each tool's config, Stacki's include and
// ESLint loader, a Vite config (Oxlint's `lint` block), and package.json (a tool's key, an install). Main's project
// watcher announces a change to one of them (projectWatcher.ts) and the panel reads the tools' setup again
// (useLintAuditRunner.ts): one list, so the two sides never disagree. All of them sit at the project's root, except
// `.stacki/audit-names.json`, the person's names for audits.

/** Whether a file, by its name or path, is one a lint tool's setup is read from. */
export function isLintConfigFile(file: string): boolean {
  const name = file.split(/[\\/]/).pop() ?? file;
  return /^(eslint\.config\.[cm]?[jt]s|\.eslintrc(\.[a-z]+)?|eslint\.stacki\.(json|mjs)|\.oxlintrc\.jsonc?|oxlint\.config\.m?ts|vite\.config\.[cm]?[jt]s|stylelint\.config\.[cm]?[jt]s|\.stylelintrc(\.[a-z]+)?|stylelint\.stacki\.json|\.?lighthouserc(\.[a-z]+)?|lighthouserc\.stacki\.json|package\.json|audit-names\.json)$/.test(
    name,
  );
}
