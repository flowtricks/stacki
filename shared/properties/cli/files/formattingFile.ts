// i18n-ignore-file: the CLI and its MCP tools speak to agents and scripts in English; none of this is interface text.
// `.stacki/formatting.json`: the project's formatter choice (docs/formatting.md). Format on save is the person's app
// preference, not the project's, so it is not here.
import { FORMATTER_CHOICES, FORMATTING_FILE as FORMATTING_PATH } from '../../formatting/formattingSetting';
import { field, literal, oneOf, type FileSchema } from '../stackiSchema';

export const FORMATTING_FILE: FileSchema = {
  id: 'formatting',
  file: FORMATTING_PATH,
  description:
    'Which formatter Format and format on save use for this project: project (whatever the project itself uses, the default), a named formatter, or none.',
  requires: 'settings:editor',
  metadataKind: 'formatting',
  fields: {
    version: field(literal(1), 'The file format version.', { required: true }),
    formatter: field(oneOf(...FORMATTER_CHOICES), 'The formatter: project (detected from the project), prettier, biome, vite-plus or none.', {
      default: 'project',
    }),
  },
  empty: { version: 1 },
  commands: [],
  parserSources: ['shared/properties/formatting/formattingSetting.ts'],
};
