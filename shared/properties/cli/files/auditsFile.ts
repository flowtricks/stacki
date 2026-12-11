// i18n-ignore-file: the CLI and its MCP tools speak to agents and scripts in English; none of this is interface text.
// `.stacki/audits.json`: how the project audits itself: ignored findings and pages, and which checks run and how loud.
import { PLATFORM_LIMITS } from '../../../core/limits';
import { AUDIT_SETTING_PRIORITIES, parseAuditIgnores, serializeAuditIgnores } from '../../auditIgnores';
import { arrayOf, bool, field, literal, mapOf, objectOf, oneOf, text, type FileSchema } from '../stackiSchema';

export const AUDITS_FILE: FileSchema = {
  id: 'audits',
  file: '.stacki/audits.json',
  description:
    'Audit configuration shared by the team: ignored findings and pages (each with a reason) and per-check overrides. Older files with the retired tokens, placeholders or customAudits fields still read; the next write drops them.',
  requires: 'panel:audits',
  metadataKind: 'audits',
  fields: {
    version: field(literal(2), 'The file format version. Version 1 (ignores only) still reads and is written back as 2.', { required: true }),
    ignored: field(
      arrayOf(
        objectOf({
          id: field(
            text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 }),
            'The finding id, as the audit reports it: check|file|path|detail. Unique in the list.',
            { required: true },
          ),
          reason: field(text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 }), 'Why the finding is ignored; not blank.', { required: true }),
        }),
        PLATFORM_LIMITS.arrayLengthMax,
      ),
      'Findings the project silenced, in the order they were added. An entry lapses when the markup it named moves.',
      { required: true },
    ),
    ignoredPages: field(
      arrayOf(
        objectOf({
          file: field(text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 }), 'A project-relative path (no leading slash). Unique in the list.', {
            required: true,
          }),
          reason: field(text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 }), 'Why the page is ignored; not blank.', { required: true }),
        }),
        PLATFORM_LIMITS.arrayLengthMax,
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
        PLATFORM_LIMITS.arrayLengthMax,
        'a check id (lowercase letters, digits and hyphens, up to 40 characters)',
        '^[a-z0-9-]{1,40}$',
      ),
      'Per-check overrides by check id. A check not named keeps its defaults.',
      { default: 'no overrides' },
    ),
  },
  empty: { version: 2, ignored: [] },
  // The app's writer leaves out settings at their defaults and an empty ignoredPages; the CLI writes the same bytes.
  serialize: (document) => serializeAuditIgnores(parseAuditIgnores(document)),
  commands: [],
  parserSources: ['shared/properties/auditIgnores.ts', 'shared/properties/auditIgnoreList.ts'],
  parserKeyExceptions: {
    page: 'A type lookup (IgnoredGroup["page"]) in the ignore list, not a key read from the file.',
    customAudits:
      'Retired: read only to say once that the custom audits in an older file no longer run; never settable, and dropped on the next save (docs/audits.md).',
  },
};
