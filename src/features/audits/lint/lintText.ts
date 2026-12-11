// The words the lint audits show, worked out from the contract's values. Tools are named by their own brand names in
// every language; everything else is a catalog key, looked up where it is drawn. A rule's title and description are the
// tool's own words (docs/lint-audits.md): a recommended rule shows Stacki's plain title for it, any other rule the title
// its tool gives, and Lighthouse's markdown links read as their words.
import type {
  LintAudit,
  LintCategory,
  LintError,
  LintErrorCode,
  LintFinding,
  LintRecommendedState,
  LintSeverity,
  LintSetupState,
  LintTool,
} from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type { MessageKey, Translator } from '../../../../shared/properties/i18n/messageRef';

/** A tool's own name: a brand, the same in every language. */
export function toolName(tool: LintTool): string {
  switch (tool) {
    case 'eslint':
      return 'ESLint';
    case 'oxlint':
      return 'Oxlint';
    case 'stylelint':
      return 'Stylelint';
    case 'lighthouse':
      return 'Lighthouse';
    default: {
      const exhaustive: never = tool;
      return exhaustive;
    }
  }
}

/** A lint category's name: the panel's own word where it has a built-in filter, else the lint-only one. */
export const LINT_CATEGORY_KEYS: Readonly<Record<LintCategory, MessageKey>> = {
  accessibility: 'auditsUi.filter.accessibility',
  seo: 'auditsUi.filter.seo',
  performance: 'auditsUi.filter.performance',
  'best-practices': 'auditsUi.lint.category.bestPractices',
  css: 'auditsUi.lint.category.css',
  code: 'auditsUi.lint.category.code',
};

export const SEVERITY_KEYS: Readonly<Record<LintSeverity, MessageKey>> = {
  error: 'auditsUi.lint.severity.error',
  warning: 'auditsUi.lint.severity.warning',
  off: 'auditsUi.lint.severity.off',
};

/** What each severity does, said beside it in the severity menu: an error fails a build, a warning does not. */
export const SEVERITY_HINT_KEYS: Readonly<Record<LintSeverity, MessageKey>> = {
  error: 'auditsUi.lint.severity.errorHint',
  warning: 'auditsUi.lint.severity.warningHint',
  off: 'auditsUi.lint.severity.offHint',
};

/**
 * The rule ids a tool's report gives a file it could not read at all (ESLint's fatal parse error, Stylelint's CSS syntax
 * error). They are no rule the person set, so their row reads in plain words (`auditsUi.lint.parseError.*`), not the id.
 */
export const UNREADABLE_FILE_RULES: ReadonlySet<string> = new Set(['parse-error', 'CssSyntaxError']);

/** A tool's setup state in a few words, for its row's second line. */
export const SETUP_KEYS: Readonly<Record<LintSetupState, MessageKey>> = {
  'not-installed': 'auditsUi.lint.setup.notInstalled',
  'no-config': 'auditsUi.lint.setup.noConfig',
  configured: 'auditsUi.lint.setup.configured',
  'needs-wiring': 'auditsUi.lint.setup.needsWiring',
  'needs-chrome': 'auditsUi.lint.setup.needsChrome',
  'config-error': 'auditsUi.lint.setup.configError',
};

const ERROR_KEYS: Readonly<Record<LintErrorCode, MessageKey>> = {
  'no-project': 'auditsUi.lint.error.noProject',
  changed: 'auditsUi.lint.error.changed',
  'plan-changed': 'auditsUi.lint.error.changed',
  'not-installed': 'auditsUi.lint.error.notInstalled',
  'no-config': 'auditsUi.lint.error.noConfig',
  'needs-chrome': 'auditsUi.lint.error.needsChrome',
  'needs-wiring': 'auditsUi.lint.error.needsWiring',
  'set-in-code': 'auditsUi.lint.error.setInCode',
  'unknown-rule': 'auditsUi.lint.error.unknownRule',
  'unknown-recommended': 'auditsUi.lint.error.unknownRule',
  'nothing-to-do': 'auditsUi.lint.error.nothingToDo',
  unreadable: 'auditsUi.lint.error.unreadable',
  unsupported: 'auditsUi.lint.error.unsupported',
  timeout: 'auditsUi.lint.error.timeout',
  cancelled: 'auditsUi.lint.error.cancelled',
  failed: 'auditsUi.lint.error.failed',
  'output-invalid': 'auditsUi.lint.error.outputInvalid',
  'node-missing': 'auditsUi.lint.error.nodeMissing',
  'install-failed': 'auditsUi.lint.error.installFailed',
  'undo-gone': 'auditsUi.lint.error.undoGone',
  filesystem: 'auditsUi.lint.error.filesystem',
};

/** A failure in plain words; the tool's own words (or the file that blocked it) follow when main sent them. */
export function lintErrorText(error: LintError, translate: Translator): string {
  const words = translate(ERROR_KEYS[error.code]);
  const detail = error.detail?.trim();
  return detail === undefined || detail.length === 0 ? words : `${words} ${detail}`;
}

/** Lighthouse writes descriptions in markdown: `[Learn more](https://…)` reads as its words, `code` as code. */
export function plainDescription(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A rule's title: the person's own name for it, else the one it has without. */
export function auditTitle(audit: Pick<LintAudit, 'name' | 'title' | 'recommendedId'>, recommended: readonly LintRecommendedState[]): string {
  return audit.name ?? originalAuditTitle(audit, recommended);
}

/** A rule's title before any renaming: Stacki's plain words for a recommended rule, the tool's own title for any other. */
export function originalAuditTitle(audit: Pick<LintAudit, 'title' | 'recommendedId'>, recommended: readonly LintRecommendedState[]): string {
  const entry = audit.recommendedId === undefined ? undefined : recommended.find((candidate) => candidate.id === audit.recommendedId);
  return entry?.title ?? plainDescription(audit.title);
}

/** A rule's longer words: the tool's description, or for a recommended rule why it matters; undefined when neither says more. */
export function auditDescription(
  audit: Pick<LintAudit, 'description' | 'recommendedId' | 'title'>,
  recommended: readonly LintRecommendedState[],
): string | undefined {
  const entry = audit.recommendedId === undefined ? undefined : recommended.find((candidate) => candidate.id === audit.recommendedId);
  if (audit.description !== undefined) {
    return plainDescription(audit.description);
  }
  return entry?.why;
}

/** Where a finding is: `src/pages/index.astro:12`, the page Lighthouse measured, or nothing. */
export function findingPlace(finding: Pick<LintFinding, 'file' | 'line' | 'page'>): string | undefined {
  if (finding.file !== undefined) {
    return finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
  }
  return finding.page === undefined ? undefined : pagePath(finding.page);
}

/** A measured page's address without its origin: `/about/`. */
export function pagePath(page: string): string {
  try {
    const url = new URL(page);
    return `${url.pathname}${url.search}`;
  } catch {
    return page;
  }
}
