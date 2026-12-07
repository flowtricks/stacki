// i18n-ignore-file: the CLI and its MCP tools speak to agents and scripts in English; none of this is interface text.
// `.stacki/audits.json`: how the project audits itself: ignored findings and pages, and which checks run and how loud.
import { AUDIT_IGNORE_LIMITS, AUDIT_SETTING_PRIORITIES, parseAuditIgnores, serializeAuditIgnores } from '../../auditIgnores';
import { arrayOf, bool, field, jsonValue, literal, mapOf, objectOf, oneOf, text, type FileSchema } from '../stackiSchema';

export const AUDITS_FILE: FileSchema = {
  id: 'audits',
  file: '.stacki/audits.json',
  description: 'Audit configuration shared by the team: ignored findings and pages (each with a reason) and per-check overrides.',
  requires: 'panel:audits',
  metadataKind: 'audits',
  fields: {
    version: field(literal(2), 'The file format version. Version 1 (ignores only) still reads and is written back as 2.', { required: true }),
    ignored: field(
      arrayOf(
        objectOf({
          id: field(
            text(AUDIT_IGNORE_LIMITS.idCharsMax, { charsMin: 1 }),
            'The finding id, as the audit reports it: check|file|path|detail. Unique in the list.',
            { required: true },
          ),
          reason: field(text(AUDIT_IGNORE_LIMITS.reasonCharsMax, { charsMin: 1 }), 'Why the finding is ignored; not blank.', { required: true }),
        }),
        AUDIT_IGNORE_LIMITS.entriesMax,
      ),
      'Findings the project silenced, in the order they were added. An entry lapses when the markup it named moves.',
      { required: true },
    ),
    ignoredPages: field(
      arrayOf(
        objectOf({
          file: field(text(AUDIT_IGNORE_LIMITS.idCharsMax, { charsMin: 1 }), 'A project-relative path (no leading slash). Unique in the list.', {
            required: true,
          }),
          reason: field(text(AUDIT_IGNORE_LIMITS.reasonCharsMax, { charsMin: 1 }), 'Why the page is ignored; not blank.', { required: true }),
        }),
        AUDIT_IGNORE_LIMITS.pagesMax,
      ),
      'Pages ignored whole: every finding of every check in the file. Written only when there is one.',
      { default: 'none' },
    ),
    checks: field(
      mapOf(
        objectOf({
          enabled: field(bool(), 'Whether the check runs.', { default: true }),
          priority: field(oneOf(...AUDIT_SETTING_PRIORITIES), 'Louder or quieter than the check default; absent keeps the default.'),
        }),
        AUDIT_IGNORE_LIMITS.checksMax,
        'a check id (lowercase letters, digits and hyphens, up to 40 characters)',
        '^[a-z0-9-]{1,40}$',
      ),
      'Per-check overrides by check id. A check not named keeps its defaults.',
      { default: 'no overrides' },
    ),
    tokens: field(
      jsonValue('Kept exactly as written on every save; nothing reads it.'),
      'Retired: the design-token rules of the built-in raw colour, raw value and unit checks. Those checks moved to the project’s own Stylelint (docs/lint-audits.md, "Built-in checks that moved"); left untouched so nothing is lost.',
      { legacy: true },
    ),
    placeholders: field(
      jsonValue('Kept exactly as written on every save; nothing reads it.'),
      'Retired: the phrases of the built-in placeholder text check. It moved to the project’s own ESLint (docs/lint-audits.md, "Built-in checks that moved"); left untouched so nothing is lost.',
      { legacy: true },
    ),
    customAudits: field(
      jsonValue('Kept exactly as written on every save; nothing reads or runs it.'),
      'Retired: the regular-expression audits an older Stacki let a project write. They no longer run; the project’s own ESLint, Stylelint and Lighthouse CI audits replace them (docs/lint-audits.md). Left untouched so nothing is lost.',
      { legacy: true },
    ),
  },
  empty: { version: 2, ignored: [] },
  // The app's writer leaves out settings at their defaults and an empty ignoredPages; the CLI writes the same bytes.
  serialize: (document) => serializeAuditIgnores(parseAuditIgnores(document)),
  commands: [],
  parserSources: ['shared/properties/auditIgnores.ts', 'shared/properties/auditIgnoreList.ts'],
  parserKeyExceptions: {
    page: 'A type lookup (IgnoredGroup["page"]) in the ignore list, not a key read from the file.',
  },
};
