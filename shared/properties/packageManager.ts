// The package managers Stacki runs for a project, and how package.json names one
// in its packageManager field: "pnpm@9.12.0", optionally followed by "+sha512.…".

export const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

// The managers a new site can be created with: those tested end to end so far. Yarn's newer
// versions skip node_modules by default, which the preview has not been checked against.
export const CREATE_PACKAGE_MANAGERS = ['npm', 'pnpm', 'bun'] as const satisfies readonly PackageManager[];
export type CreatePackageManager = (typeof CREATE_PACKAGE_MANAGERS)[number];

/**
 * The oldest Bun that changes a project's packages (docs/packages.md, Bun): older ones ignore bunfig.toml's minimum
 * release age, a safety setting, and most of them ignore `linker = "isolated"`.
 */
export const BUN_VERSION_MIN = '1.3.0';

const FIELD_CHARS_MAX = 256;

export function parsePackageManager(input: unknown): PackageManager {
  const manager = PACKAGE_MANAGERS.find((candidate) => candidate === input);
  if (manager === undefined) {
    throw new Error(`Package manager: expected one of ${PACKAGE_MANAGERS.join(', ')}`);
  }
  return manager;
}

export function parseCreatePackageManager(input: unknown): CreatePackageManager {
  const manager = CREATE_PACKAGE_MANAGERS.find((candidate) => candidate === input);
  if (manager === undefined) {
    throw new Error(`Package manager: expected one of ${CREATE_PACKAGE_MANAGERS.join(', ')}`);
  }
  return manager;
}

// Which manager runs a scaffolder: the one chosen, with its own `create`. Why not npm for all: a person who installed
// Node and pnpm or Bun may have no npm, and a scaffolder reads which manager started it, so npm left a pnpm or Bun site
// with a README full of npm commands. Yarn is not offered for a new site; anything that asks for it goes through npm.
// The wizard shows the same command main runs.
export function scaffolderManager(manager: PackageManager): CreatePackageManager {
  return CREATE_PACKAGE_MANAGERS.find((candidate) => candidate === manager) ?? 'npm';
}

/** The lockfiles each manager writes or reads, the one it writes today first. */
export const LOCKFILES_BY_MANAGER = {
  npm: ['package-lock.json', 'npm-shrinkwrap.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb'],
} as const satisfies Readonly<Record<PackageManager, readonly string[]>>;

/** Every lockfile name: the one list, so a file scan or a watcher cannot know some managers and not others. */
export const PROJECT_LOCKFILES: readonly string[] = PACKAGE_MANAGERS.flatMap((manager) => LOCKFILES_BY_MANAGER[manager]);

// The name people know each manager by, for messages.
export function packageManagerLabel(manager: PackageManager): string {
  switch (manager) {
    case 'npm':
      return 'npm';
    case 'pnpm':
      return 'pnpm';
    case 'yarn':
      // i18n-ignore: package manager brand name, shown as the tool writes it.
      return 'Yarn';
    case 'bun':
      // i18n-ignore: package manager brand name, shown as the tool writes it.
      return 'Bun';
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

// The manager the field names, or undefined when it is absent, malformed or names
// one Stacki does not run, so detection falls back to the project's lockfile.
export function parsePackageManagerField(input: unknown): PackageManager | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  if (input.length > FIELD_CHARS_MAX) {
    return undefined;
  }
  const at = input.indexOf('@');
  const name = at === -1 ? input : input.slice(0, at);
  return PACKAGE_MANAGERS.find((manager) => manager === name);
}
