// The code Stacki writes into astro.config when it manages a generated sitemap, and how it recognises that
// code again. The matching here must be the same as shared/properties/seo/sitemap/sitemapRules.ts, which the
// editor previews with (held by test). Code that has been changed in any way is the site's own from then on:
// it is shown read-only and never rewritten.
import ts from 'typescript';
import type { ConfigTree } from '../astroConfig/configAst';

export type ConfigLanguage = 'typescript' | 'javascript';

export const SETTINGS_BINDING = 'sitemapSettings';
export const FILTER_BINDING = 'keepInSitemap';
export const SETTINGS_FILE_NAME = 'sitemap.settings.json';

/** The filter function, typed for a TypeScript config. */
export function filterSource(language: ConfigLanguage): string {
  const text = language === 'typescript' ? ': string' : '';
  return [
    `// Pages listed in ${SETTINGS_FILE_NAME} are left out of the sitemap. A rule ending in /* leaves out a folder.`,
    `function ${FILTER_BINDING}(page${text}) {`,
    "  const path = decodeURI(new URL(page).pathname).replace(/(.)\\/$/, '$1');",
    `  return !${SETTINGS_BINDING}.exclude.some((rule${text}) =>`,
    "    rule.endsWith('/*') ? path === rule.slice(0, -2) || path.startsWith(rule.slice(0, -1)) : path === rule,",
    '  );',
    '}',
  ].join('\n');
}

// The same code whatever its spacing, quotes, comments or type annotations: a formatter must not break it.
function shape(code: string): string {
  const printed = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true },
  }).outputText;
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, true, ts.LanguageVariant.Standard, printed);
  const tokens: string[] = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken && tokens.length < 2_000; kind = scanner.scan()) {
    if (kind === ts.SyntaxKind.SlashToken || kind === ts.SyntaxKind.SlashEqualsToken) {
      kind = scanner.reScanSlashToken();
    }
    const text = kind === ts.SyntaxKind.StringLiteral ? JSON.stringify(scanner.getTokenValue()) : scanner.getTokenText();
    // A trailing comma a formatter adds is the same code.
    if ((text === ')' || text === ']' || text === '}') && tokens.at(-1) === ',') {
      tokens.pop();
    }
    if (text !== ';') {
      tokens.push(text);
    }
  }
  return tokens.join(' ');
}

function importsSettings(tree: ConfigTree): boolean {
  return tree.imports.some((each) => each.local === SETTINGS_BINDING && each.module.endsWith(`/${SETTINGS_FILE_NAME}`));
}

/** The project-relative settings file the config imports, when it imports one inside the project. */
export function importedSettingsFile(tree: ConfigTree): string | undefined {
  const found = tree.imports.find((each) => each.local === SETTINGS_BINDING && each.module.endsWith(`/${SETTINGS_FILE_NAME}`));
  const relative = found?.module.replace(/^\.\//, '');
  return relative === undefined || relative.startsWith('.') || relative.startsWith('/') ? undefined : relative;
}

export function isManagedFilter(tree: ConfigTree, expression: ts.Expression): boolean {
  if (!ts.isIdentifier(expression) || expression.text !== FILTER_BINDING || !importsSettings(tree)) {
    return false;
  }
  const declared = tree.source.statements.find(
    (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === FILTER_BINDING,
  );
  return declared !== undefined && shape(declared.getText(tree.source)) === shape(filterSource('javascript'));
}

export function isManagedExtra(tree: ConfigTree, expression: ts.Expression): boolean {
  return importsSettings(tree) && expression.getText(tree.source).replace(/\s/g, '') === `${SETTINGS_BINDING}.extraUrls`;
}
