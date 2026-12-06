// The lint-audits contract (docs/lint-audits.md, docs/contracts.md "Lint audits"): the audits a project already keeps in
// its own tools (ESLint, Stylelint, Lighthouse CI), normalized so the Audits panel shows and manages them beside
// Stacki's own checks. Types only, plus the closed sets they are built from: the request parsers are in
// lintAuditsRequests.ts and the reply parsers in lintAuditsReplies.ts. Nothing here describes a rule: titles,
// descriptions and links come from the tools; category and icon are derived (lintCategory.ts, lintAuditIcon.ts).
import type { Data } from '../../core/boundary';
import type { Result } from '../../core/result';

export const LINT_TOOLS = ['eslint', 'stylelint', 'lighthouse'] as const;
export type LintTool = (typeof LINT_TOOLS)[number];

/** One severity for all three tools: ESLint `warn`, Stylelint `warning` and Lighthouse CI `warn` are all `warning`. */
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
 * The icons the Audits panel already draws (the same set as `CUSTOM_AUDIT_ICONS`, shared/properties/customAudits.ts,
 * which `test/shared/properties/lintAudits/lintAuditIcon.test.ts` holds equal). Repeated here, not imported, because
 * Studio vendors this file and not the custom-audits module.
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

/** The format of a config file Stacki can edit in place, key by key. Anything else is code, and only read. */
export const LINT_DATA_FORMATS = ['json', 'yaml', 'package-json'] as const;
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
  readonly description?: string;
  readonly docsUrl?: string;
  /** The tool can fix what this rule finds (ESLint `meta.fixable`, Stylelint `fixable`). */
  readonly fixable: boolean;
  /** The recommended entry this rule is, when it is one (lintRecommended.ts). */
  readonly recommendedId?: string;
}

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
  readonly manager: 'npm' | 'pnpm' | 'yarn' | 'bun';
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
  | { readonly state: 'configured'; readonly version: string; readonly configFile: string; readonly managedFile?: string }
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
  | { readonly kind: 'install'; readonly tool: LintTool; readonly recommendedIds: readonly string[] };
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
  /** Files the tool read. */
  readonly fileCount: number;
  readonly tookMs: number;
}

/** A write's outcome: the status after it, and the token its undo and redo name (absent for an install). */
export interface LintApplied {
  readonly status: LintAuditsStatus;
  readonly undo?: string;
}
