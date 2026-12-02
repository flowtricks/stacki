// Brazilian Portuguese `settingsSource` strings (the code view shared by Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Código de {file}',
  'settingsSource.readOnly': 'Somente leitura',
  'settingsSource.readOnlyHelp': 'O Stacki não consegue salvar este arquivo com segurança agora, então ele é mostrado apenas para leitura.',
  'settingsSource.revert': 'Descartar alterações',
  'settingsSource.review.added': 'Linhas adicionadas',
  'settingsSource.review.creates': 'Cria {file}',
  'settingsSource.review.edits': '{file}, a partir da linha {line}',
  'settingsSource.review.more': { one: 'mais {count} linha', other: 'mais {count} linhas' },
  'settingsSource.review.removed': 'Linhas removidas',
  'settingsSource.review.same': 'Nada precisa mudar: o arquivo já diz isto.',
  'settingsSource.save': 'Salvar',
} as const satisfies CatalogOf<MessageKey>;
