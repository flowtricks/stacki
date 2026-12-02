// The interfaces later stages implement for each generated source kind. They are declared here, beside the
// registry, so every stage builds against one contract: a recipe plans the project files a source needs, a field
// mapper guesses a column's field type, and a refresher fetches rows again. Nothing here runs yet; the registry's
// descriptors list what each recipe touches (sourceKinds.ts `recipe`).
import type { Result } from '../../core/result';
import type { AstroVersion } from './astroSupport';
import type { SourceConfig } from './sourceConfig';
import type { GeneratedSourceKind } from './sourceKinds';

/** One file change a recipe asks for, applied by the existing project write path with its witness checks. */
export type RecipeChange =
  | { readonly action: 'create'; readonly path: string; readonly text: string }
  /** A loader file Stacki owns: written only when absent or still identical to what Stacki last wrote. */
  | { readonly action: 'create-once'; readonly path: string; readonly text: string }
  | { readonly action: 'patch-config'; readonly collection: string; readonly declaration: string; readonly imports: readonly string[] };

/** Why a recipe cannot run, each with one plain sentence in the catalog. */
export type RecipeProblem = 'needs-astro-5' | 'name-taken' | 'config-unreadable' | 'loader-edited';

/** The facts a recipe needs about the project: its Astro version and how the config imports `z` today. */
export interface RecipeFacts {
  readonly astro: AstroVersion;
  /** Generated code imports `z` from `astro/zod` (facts §6); a config with its own import keeps it. */
  readonly zodImport: 'astro/zod' | 'astro:content';
}

export interface SourceRecipe<K extends GeneratedSourceKind> {
  readonly kind: K;
  readonly plan: (
    collection: string,
    config: Extract<SourceConfig, { readonly kind: K }>,
    facts: RecipeFacts,
  ) => Result<readonly RecipeChange[], RecipeProblem>;
}

/** A column's field type as guessed from a sample; the person can change it before the source is added. */
export type GuessedFieldType = 'text' | 'longtext' | 'number' | 'boolean' | 'date' | 'link' | 'image' | 'list' | 'group';

export interface GuessedColumn {
  readonly key: string;
  readonly label: string;
  readonly type: GuessedFieldType;
  readonly optional: boolean;
}

/** The field-type mapping hook: a bounded sample of rows in, one guess per column out. */
export type FieldTypeMapper = (sample: readonly Readonly<Record<string, unknown>>[]) => readonly GuessedColumn[];
