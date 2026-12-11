// The lint-audits contract (docs/lint-audits.md, docs/contracts.md "Lint audits"): the audits a project already keeps in
// its own tools (ESLint, Oxlint, Stylelint, Lighthouse CI), normalized so the Audits panel shows and manages them beside
// Stacki's own checks. Types only, plus the closed sets they are built from: the request parsers are in
// lintAuditsRequests.ts and the reply parsers in lintAuditsReplies.ts. Nothing here describes a rule: titles,
// descriptions and links come from the tools; category and icon are derived (lintCategory.ts, lintAuditIcon.ts).
import type { Data } from '../../core/boundary';
import type { Result } from '../../core/result';

export const LINT_TOOLS = ['eslint', 'oxlint', 'stylelint', 'lighthouse'] as const;
export type LintTool = (typeof LINT_TOOLS)[number];

/** One severity for every tool: ESLint and Oxlint `warn`, Stylelint `warning` and Lighthouse CI `warn` are all `warning`. */
export const LINT_SEVERITIES = ['error', 'warning', 'off'] as const;
export type LintSeverity = (typeof LINT_SEVERITIES)[number];
/** What a finding carries: a rule that is off reports nothing. */
export type LintFindingSeverity = Exclude<LintSeverity, 'off'>;

/** Where an audit sorts in the panel: from its severity, and for Lighthouse from the audit's weight in its category. */
export const LINT_PRIORITIES = ['high', 'medium', 'low'] as const;
export type LintPriority = (typeof LINT_PRIORITIES)[number];

/** The panel group an audit lands in, derived from the tool, the plugin and (for Lighthouse) the tool's own category. */
export const LINT_CATEGORIES = ['accessibility', 'seo', 'performance', 'best-practices', 'css', 'code'] as const;
export type LintCategory = (typeof LINT_CATEGORIES)[number];

/**
 * The icons a lint audit can show, by name: every one is an icon the Audits panel already draws
 * (src/features/audits/AuditIcons.tsx LINT_AUDIT_ICON_COMPONENTS maps each name, and its type holds the map total).
 */
export const LINT_AUDIT_ICONS = [
  'droplet',
  'text',
  'ruler',
  'variable',
  'layers',
  'tag',
  'braces',
  'image',
  'link',
  'globe',
  'hash',
  'heading',
  'contrast',
  'form',
  'accessibility',
  'placeholder',
  'star',
  'chart',
  'gauge',
  'block',
  'file',
  'hide',
  'clock',
  'target',
] as const;
export type LintAuditIcon = (typeof LINT_AUDIT_ICONS)[number];

/**
 * The format of a config file Stacki can edit in place, key by key. Anything else is code, and only read. `jsonc`: JSON
 * with comments and trailing commas (`.oxlintrc.json`). `vite-lint`: the `lint` block of a Vite+ `vite.config.*`, edited
 * only while it and its `rules` are plain values written out (docs/lint-audits.md, "Oxlint").
 */
export const LINT_DATA_FORMATS = ['json', 'yaml', 'package-json', 'jsonc', 'vite-lint'] as const;
export type LintDataFormat = (typeof LINT_DATA_FORMATS)[number];

/**
 * Where an audit's setting is written. `data`: a JSON or YAML config (or package.json's key), edited in place.
 * `stacki`: the Stacki-managed include file beside a config written as code. `code`: a config written as code, or a
 * preset it loads; Stacki shows it and never rewrites it.
 */
export type LintSettingSource =
  | { readonly kind: 'data'; readonly file: string; readonly format: LintDataFormat }
  | { readonly kind: 'stacki'; readonly file: string }
  | { readonly kind: 'code'; readonly file: string };

/** One audit the project's tool runs: a lint rule, or a Lighthouse CI assertion. */
export interface LintAudit {
  readonly tool: LintTool;
  /** As the tool spells it: `astro/jsx-a11y/alt-text`, `color-no-hex`, `largest-contentful-paint`, `categories:seo`. */
  readonly ruleId: string;
  /** The plugin's prefix (`astro`, `scale-unlimited`); absent for the tool's own rules and every Lighthouse audit. */
  readonly plugin?: string;
  readonly severity: LintSeverity;
  /** `severity !== 'off'`, kept as a field so a list filter reads it directly. */
  readonly enabled: boolean;
  /** The rule's options after its severity, as the tool holds them; for Lighthouse, the assertion's options object. */
  readonly options: readonly Data[];
  readonly source: LintSettingSource;
  readonly category: LintCategory;
  readonly icon: LintAuditIcon;
  readonly priority: LintPriority;
  /** The tool's own words: ESLint `meta.docs.description`, a Lighthouse audit's title; the rule id when it has none. */
  readonly title: string;
  /** The person's own name for it, shown in place of any title (`.stacki/audit-names.json`, lintAuditNames.ts). */
  readonly name?: string;
  readonly description?: string;
  readonly docsUrl?: string;
  /** The tool can fix what this rule finds (ESLint `meta.fixable`, Stylelint `fixable`). */
  readonly fixable: boolean;
  /** The recommended entry this rule is, when it is one (lintRecommended.ts). */
  readonly recommendedId?: string;
}

/**
 * The tools whose findings can be silenced in place with a comment (docs/lint-audits.md, "Silencing"): each reads its
 * own disable comments (`eslint-disable-next-line`, `oxlint-disable-next-line`, `stylelint-disable-next-line`).
 * Lighthouse CI has none: its audits are silenced only for the whole project, by turning the assertion off.
 */
export const LINT_SILENCE_TOOLS = ['eslint', 'oxlint', 'stylelint'] as const satisfies readonly LintTool[];
export type LintSilenceTool = (typeof LINT_SILENCE_TOOLS)[number];

/**
 * How far a disable comment reaches. `spot`: one line (`-disable-next-line`, `-disable-line`). `range`: from a
 * `-disable` to the `-enable` that names the rule again. `file`: a `-disable` at the start of the file (and, in an
 * .astro file, at the start of each block the tool reads apart), with no `-enable`. `rest`: a `-disable` further down
 * with no `-enable`, so the rest of the file.
 */
export const LINT_SILENCE_KINDS = ['spot', 'range', 'file', 'rest'] as const;
export type LintSilenceKind = (typeof LINT_SILENCE_KINDS)[number];

/** One rule a disable comment in the project silences, whoever wrote it (Stacki, a person or an AI). */
export interface LintSilence {
  readonly tool: LintSilenceTool;
  /** Project-relative, `/`-separated. */
  readonly file: string;
  /** The rule as the comment names it; absent when the comment names none, so it silences every rule. */
  readonly ruleId?: string;
  readonly kind: LintSilenceKind;
  /** The reason after ` -- `, when the comment gives one. */
  readonly reason?: string;
  /** 1-based lines of the comments that make this silence: one, or the `-disable` and its `-enable`, or one per block. */
  readonly lines: readonly number[];
  /** 1-based: the first line it silences. */
  readonly fromLine: number;
  /** 1-based: the last line it silences; absent when it runs to the end of the file. */
  readonly toLine?: number;
}

/** Where a silence written from the panel reaches: the finding's line, or the whole file. */
export const LINT_SILENCE_SCOPES = ['line', 'file'] as const;
export type LintSilenceScope = (typeof LINT_SILENCE_SCOPES)[number];

/** One problem a run found. */
export interface LintFinding {
  readonly tool: LintTool;
  readonly ruleId: string;
  readonly severity: LintFindingSeverity;
  readonly message: string;
  /** Project-relative, `/`-separated; absent for a Lighthouse assertion about a whole page. */
  readonly file?: string;
  /** 1-based. */
  readonly line?: number;
  /** 1-based. */
  readonly column?: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  /** The tool offers a fix for this finding (ESLint `fix`, Stylelint `fix`). */
  readonly fixable: boolean;
  /** Lighthouse: the page the assertion ran on. */
  readonly page?: string;
  /** Lighthouse: the failing element's selector, when the audit names one. */
  readonly selector?: string;
  /** Lighthouse: the failing element's markup, when the audit names one. */
  readonly snippet?: string;
  /** Lighthouse: what was measured against what was expected, in the tool's words (`expected <= 2500, found 3120`). */
  readonly measured?: string;
  readonly category: LintCategory;
  readonly icon: LintAuditIcon;
  readonly docsUrl?: string;
}

/** A package an install adds, at an exact version, always as a dev dependency. */
export interface LintPackage {
  readonly name: string;
  readonly version: string;
}

/** What an install would do; the panel shows it and asks before `install` runs. */
export interface LintInstallPlan {
  readonly manager: LintPackageManager;
  readonly section: 'devDependencies';
  /** Only the packages the project does not have yet; empty when nothing needs installing. */
  readonly packages: readonly LintPackage[];
  /** The command as the person would type it, for display only (`npm install --save-dev …`). */
  readonly command: string;
}

/** The exact change a config written as code needs so the tool reads Stacki's include file. */
export interface LintWiring {
  /** The config written as code: `eslint.config.mjs`, `stylelint.config.js`, `lighthouserc.js`. */
  readonly file: string;
  /** The include file Stacki manages beside it. */
  readonly managedFile: string;
  /** The lines to add, as the person would write them. */
  readonly snippet: string;
  /** Stacki can make the change itself after the person approves it; `manual`: only the person can (the shape is unusual). */
  readonly mode: 'apply' | 'manual';
  /** With `apply`: the change to the config, as the dry run shows it. */
  readonly change?: LintFileChange;
}

/** How far one tool is set up in the project. */
export type LintToolSetup =
  | { readonly state: 'not-installed'; readonly configFile?: string; readonly install: LintInstallPlan }
  | { readonly state: 'no-config'; readonly version: string }
  | {
      readonly state: 'configured';
      readonly version: string;
      readonly configFile: string;
      readonly managedFile?: string;
      /**
       * Why Stacki only reads this config, when it is one it would otherwise edit: a Vite+ `lint` block built with code
       * (a spread, a variable, a call) is shown, never rewritten.
       */
      readonly readOnly?: LintReadOnlyReason;
    }
  | {
      readonly state: 'needs-wiring';
      readonly version: string;
      readonly configFile: string;
      readonly wiring: LintWiring;
    }
  | { readonly state: 'needs-chrome'; readonly version: string; readonly configFile?: string }
  /** The tool could not read its own config: its words, so the person can fix the file. */
  | { readonly state: 'config-error'; readonly version: string; readonly configFile?: string; readonly detail: string };
export type LintSetupState = LintToolSetup['state'];

/** Why a config Stacki would edit is only read. */
export const LINT_READ_ONLY_REASONS = ['vite-lint-code'] as const;
export type LintReadOnlyReason = (typeof LINT_READ_ONLY_REASONS)[number];

/** A recommended audit as this project stands. */
export interface LintRecommendedState {
  readonly id: string;
  readonly tool: LintTool;
  readonly ruleId: string;
  readonly title: string;
  readonly why: string;
  readonly category: LintCategory;
  readonly icon: LintAuditIcon;
  /** `available`: can be added; `already-set`: the project sets this rule itself (never replaced). */
  readonly state: 'available' | 'already-set';
  /** The project's own severity, when `already-set`. */
  readonly currentSeverity?: LintSeverity;
  /** The default severity an add writes. */
  readonly severity: LintFindingSeverity;
  /** Packages this entry needs that the project has not installed. */
  readonly missingPackages: readonly LintPackage[];
}

export interface LintToolStatus {
  readonly tool: LintTool;
  readonly setup: LintToolSetup;
  /** Every rule the tool runs, in the tool's order; empty when it is not set up. */
  readonly audits: readonly LintAudit[];
  readonly recommended: readonly LintRecommendedState[];
}

export interface LintAuditsStatus {
  /** A digest of every config file read; a plan or apply made against another revision is refused `changed`. */
  readonly revision: string;
  readonly tools: readonly LintToolStatus[];
  /** Whether the project's own `build` script runs each tool, so an audit set to Error stops a build (docs/lint-audits.md). */
  readonly build: LintBuildStatus;
}

/** The package managers whose script runner a build chain names: `npm run`, `pnpm run`, `yarn`, `bun run`. */
export const LINT_PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const;
export type LintPackageManager = (typeof LINT_PACKAGE_MANAGERS)[number];

/**
 * Whether a tool runs when the site builds (ESLint, Stylelint), or has a script of its own a CI can run (Lighthouse CI,
 * which needs a built site, a server and a Chrome, so it is never chained into `build`).
 *
 * - `on`: `script` is the package.json script that runs the tool (absent when `build` runs the tool's command itself);
 *   `removable` says Stacki can take it out again without touching anything else (else the person changes it).
 * - `off`: nothing runs it; turning it on is planned like any change.
 * - `partly`: the build names the tool's script but that script is missing (`script-missing`), or only `prebuild`
 *   runs it and the package manager skips pre scripts (`pre-script-skipped`: pnpm, Yarn 2+, Bun).
 * - `manual`: `build` is missing or not a plain command line Stacki can extend safely; the person adds `run` first
 *   in `build`, and the script when `script.exists` is false.
 * - `unavailable`: the tool is not set up yet (the setup row's step comes first), or the project has no package.json.
 */
export type LintBuildGate =
  | { readonly state: 'on'; readonly script?: string; readonly removable: boolean }
  | { readonly state: 'off' }
  | { readonly state: 'partly'; readonly reason: 'script-missing' | 'pre-script-skipped'; readonly script: string }
  | {
      readonly state: 'manual';
      readonly reason: 'no-build' | 'complex-build';
      readonly script: { readonly name: string; readonly command: string; readonly exists: boolean };
      /** What `build` runs first, as the person would type it: `npm run lint`. */
      readonly run: string;
    }
  | { readonly state: 'unavailable'; readonly reason: 'not-installed' | 'no-config' | 'config-error' | 'no-package-json' };
export type LintBuildGateState = LintBuildGate['state'];

/**
 * The tools "Run when the site builds" manages. Oxlint is not one of them (docs/lint-audits.md, "Oxlint"): a Vite+
 * project runs it as `vp lint`, a subcommand the build chain's one-binary-per-tool reading cannot tell apart from the
 * other `vp` commands, and Vite+ chains its own checks (`vp check`).
 */
export const LINT_GATE_TOOLS = ['eslint', 'stylelint', 'lighthouse'] as const satisfies readonly LintTool[];
export type LintGateTool = (typeof LINT_GATE_TOOLS)[number];

export interface LintBuildStatus {
  readonly manager: LintPackageManager;
  readonly gates: Readonly<Record<LintGateTool, LintBuildGate>>;
}

/** Which files a run reads. */
export type LintRunScope = { readonly kind: 'project' } | { readonly kind: 'file'; readonly file: string };

/** Recommended id → the severity it is added at, in place of the recommended one. */
export type LintSeverityChoices = Readonly<Record<string, LintFindingSeverity>>;

/** The changes the panel can make, each planned (a dry run) before it is applied. */
export type LintOperation =
  | {
      readonly kind: 'add-recommended';
      readonly tool: LintTool;
      readonly ids: readonly string[];
      /**
       * The severity the person chose for some of `ids` before adding them (the picker's per-row choice). An id it
       * leaves out is added at its recommended severity; it never names an id outside `ids`.
       */
      readonly severities?: LintSeverityChoices;
    }
  | { readonly kind: 'set-severity'; readonly tool: LintTool; readonly ruleId: string; readonly severity: LintSeverity }
  | { readonly kind: 'set-options'; readonly tool: LintTool; readonly ruleId: string; readonly options: readonly Data[] }
  | {
      readonly kind: 'add-rule';
      readonly tool: LintTool;
      readonly ruleId: string;
      readonly severity: LintFindingSeverity;
      readonly options: readonly Data[];
    }
  | { readonly kind: 'remove-rule'; readonly tool: LintTool; readonly ruleId: string }
  /**
   * Gives an audit the person's own name in `.stacki/audit-names.json`, or without `name` takes it back. The tool's
   * config is not touched, so a rule set in code can be renamed too.
   */
  | { readonly kind: 'set-name'; readonly tool: LintTool; readonly ruleId: string; readonly name?: string }
  | { readonly kind: 'install'; readonly tool: LintTool; readonly recommendedIds: readonly string[] }
  /** Writes the tool's own disable comment for one rule above the finding's line, or at the start of its file. */
  | {
      readonly kind: 'silence';
      readonly tool: LintSilenceTool;
      readonly ruleId: string;
      readonly file: string;
      /** 1-based: the finding's line. */
      readonly line: number;
      readonly scope: LintSilenceScope;
      /** Why, written after ` -- ` in the comment; one line. */
      readonly reason?: string;
    }
  /**
   * Takes one rule out of the disable comments on `lines` (a silence's `lines`): the comment goes when it names no
   * other rule, else only the rule leaves its list. Without `ruleId`, the comments that silence every rule go.
   */
  | { readonly kind: 'unsilence'; readonly tool: LintSilenceTool; readonly ruleId?: string; readonly file: string; readonly lines: readonly number[] }
  /** Runs the tool when the site builds (ESLint, Stylelint) or adds its CI script (Lighthouse CI), or takes that out again. */
  | { readonly kind: 'set-build-gate'; readonly tool: LintGateTool; readonly gate: 'on' | 'off' };
export type LintOperationKind = LintOperation['kind'];

/** What one file would look like after a plan: the lines it takes out and puts in (ChangePreview's shape). */
export interface LintFileChange {
  readonly file: string;
  /** 1-based: the first line that differs. */
  readonly line: number;
  readonly removed: readonly string[];
  readonly added: readonly string[];
  /** Lines past the preview's bound on either side, not shown. */
  readonly more: number;
  readonly created: boolean;
}

/** A recommended entry or rule a plan leaves alone, and why. */
export interface LintSkipped {
  readonly ruleId: string;
  readonly reason: 'already-set';
  readonly severity: LintSeverity;
}

/** A dry run: everything an apply would write, and nothing written yet. */
export interface LintPlan {
  readonly operation: LintOperation;
  readonly revision: string;
  /** A digest of this plan; an apply runs only when the plan it recomputes has the same digest. */
  readonly digest: string;
  readonly changes: readonly LintFileChange[];
  readonly skipped: readonly LintSkipped[];
  /** The change a config written as code needs before the tool reads Stacki's file; applied only with `approveWiring`. */
  readonly wiring?: LintWiring;
  /** For `install`: what the package manager would add. */
  readonly install?: LintInstallPlan;
  /** For `set-build-gate` off: scripts Stacki added that it leaves, because they were changed since or are still used. */
  readonly kept?: readonly LintKeptScript[];
}

/** A script Stacki added that turning the build step off leaves in place, and why. */
export interface LintKeptScript {
  readonly script: string;
  readonly reason: 'changed' | 'used';
}

export const LINT_ERROR_CODES = [
  'no-project',
  'changed',
  'plan-changed',
  'not-installed',
  'no-config',
  'needs-chrome',
  'needs-wiring',
  'set-in-code',
  'unknown-rule',
  'unknown-recommended',
  'nothing-to-do',
  'unreadable',
  'unsupported',
  'timeout',
  'cancelled',
  'failed',
  'output-invalid',
  'node-missing',
  'install-failed',
  'undo-gone',
  'filesystem',
] as const;
export type LintErrorCode = (typeof LINT_ERROR_CODES)[number];

export interface LintError {
  readonly code: LintErrorCode;
  /** The tool's own first line of complaint, or the file that blocked the change; never a path outside the project. */
  readonly detail?: string;
}

export type LintResult<T> = Result<T, LintError>;

/** A finished run of one tool. */
export interface LintRun {
  readonly tool: LintTool;
  readonly scope: LintRunScope;
  /** Increases with every run the main process starts; a reply for an older one never replaces a newer one's. */
  readonly runId: number;
  readonly findings: readonly LintFinding[];
  /** The disable comments for this tool in the files the run read; empty for Lighthouse CI, which has none. */
  readonly silences: readonly LintSilence[];
  /** Files the tool read. */
  readonly fileCount: number;
  readonly tookMs: number;
}

/** A write's outcome: the status after it, and the token its undo and redo name (absent for an install). */
export interface LintApplied {
  readonly status: LintAuditsStatus;
  readonly undo?: string;
}
