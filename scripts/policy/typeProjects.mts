// The type programs every gate runs. Each build target has its own module and
// library settings: the broad root program alone cannot catch an import that
// fails the Electron build, and the Electron programs cannot catch a test that
// violates the root flags. The list has one home so the sequential caller
// (checks.mts) and the concurrent runner (typeCheckPool.mts) cannot drift.
export const TYPE_PROJECTS = [
  'tsconfig.json',
  'scripts/tsconfig.json',
  'scripts/tsconfig.build.json',
  'shared/tsconfig.json',
  'electron/tsconfig.json',
  'electron/tsconfig.morph.json',
  'electron/tsconfig.preload.json',
] as const;
