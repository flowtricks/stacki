// The types of projectPackages.mjs, for Studio's content reader, which is TypeScript and imports it
// (studio/adapters/electron/content/contentConfig.ts). A pattern, because a relative module cannot be declared.
declare module '*/workers/projectPackages.mjs' {
  export interface BundlerSpec {
    readonly kind: 'esbuild' | 'rolldown';
    readonly spec: string;
  }
  export interface OwnedBundler extends BundlerSpec {
    readonly require: (spec: string) => unknown;
  }
  export const BUNDLER_SPECS: readonly BundlerSpec[];
  export const ownedBundlers: (projectPath: string) => Iterable<OwnedBundler>;
}
