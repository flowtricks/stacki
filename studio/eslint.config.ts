import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
// AGENTS.md "Dropdowns", the same rule the Desktop config runs. The rule file is
// vendored with the shared source (scripts/shared-source.json) and imports types
// only, so it loads here on its own.
import { noNativeSelect } from './vendor/stacki/scripts/eslintPlugin/noNativeSelect.mts';
import { noNativeTitle } from './vendor/stacki/scripts/eslintPlugin/noNativeTitle.mts';
// AGENTS.md rule 11, the same rule and allowlist the Desktop config runs, both vendored with the shared source.
import { noFixedUserContentCap, type UserContentCapOptions } from './vendor/stacki/scripts/eslintPlugin/noFixedUserContentCap.mts';
import { readFileSync } from 'node:fs';

// One plugin object for every block that names it: flat config refuses two different objects under one name.
const stacki = {
  rules: { 'no-native-select': noNativeSelect, 'no-native-title': noNativeTitle, 'no-fixed-user-content-cap': noFixedUserContentCap },
};
const userContentCapAllowlist: unknown = JSON.parse(
  readFileSync(new URL('./vendor/stacki/test/helpers/userContentCapAllowlist.json', import.meta.url), 'utf8'),
);
export default tseslint.config(
  {
    ignores: ['vendor/**', 'test/fixtures/**', '.studio/**', 'dist/**', 'node_modules/**', '**/test-results/**', '**/.wrangler/**'],
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      curly: ['error', 'all'],
      'no-restricted-syntax': ['error', { selector: 'TSEnumDeclaration', message: 'Use a literal union.' }],
    },
  },
  {
    // The editor and the stacki.build demo choose from lists with the custom
    // dropdown (vendor/stacki/src/ui/Dropdown.tsx), never a native <select>.
    files: ['src/**/*.{ts,tsx}', 'demo/**/*.{ts,tsx}'],
    plugins: { stacki },
    rules: { 'stacki/no-native-select': 'error', 'stacki/no-native-title': 'error' },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.tsx', 'scripts/**/*.ts', 'test/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json', './tsconfig.worker.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
    },
  },
  {
    // AGENTS.md rule 11: no fixed cap on user content in the folders that read, walk and write it; each
    // outside-world limit is listed with its reason. Sign-in, the worker's routes and storage take outside input.
    files: ['src/features/{bake,cms,componentProperties,components,navigator,pages,preview,project,roles,settings,source,variables}/**/*.{ts,tsx}'],
    plugins: { stacki },
    rules: { 'stacki/no-fixed-user-content-cap': ['error', userContentCapOptions(userContentCapAllowlist)] },
  },
);

// The allowlist file's shape, checked before ESLint takes it as the rule's option.
function userContentCapOptions(input: unknown): UserContentCapOptions {
  if (typeof input !== 'object' || input === null || !('exceptions' in input) || !Array.isArray(input.exceptions)) {
    throw new Error('userContentCapAllowlist.json: expected { exceptions: [...] }');
  }
  const exceptions = input.exceptions.map((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null || !('kind' in entry) || !('bound' in entry) || !('reason' in entry)) {
      throw new Error('userContentCapAllowlist.json: each exception names a kind, a bound and a reason');
    }
    const { kind, bound, reason } = entry;
    if (kind !== 'outside-world' && kind !== 'pending') {
      throw new Error('userContentCapAllowlist.json: a kind is outside-world or pending');
    }
    const files = 'files' in entry ? entry.files : undefined;
    if (typeof bound !== 'string' || typeof reason !== 'string') {
      throw new Error('userContentCapAllowlist.json: a bound and a reason are text');
    }
    if (files === undefined) {
      return { kind, bound, reason };
    }
    if (!Array.isArray(files) || !files.every((file): file is string => typeof file === 'string')) {
      throw new Error('userContentCapAllowlist.json: files is a list of paths');
    }
    // The file lists repository paths; this config lints from studio/, so Studio's own are read without the prefix.
    const own = files.filter((file) => file.startsWith('studio/')).map((file) => file.slice('studio/'.length));
    return { kind, bound, reason, files: own };
  });
  return { exceptions: exceptions.filter((entry) => !('files' in entry) || entry.files.length > 0) };
}
