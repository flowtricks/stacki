// Brazilian Portuguese `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': 'Não foi possível ler {collection}: {detail}',
  'cmsSources.backend.readOnly': '{collection} é somente leitura aqui.',
  'cmsSources.kind.codeLoader': 'Criada por código',
  'cmsSources.kind.connectedCms': 'CMS conectado',
  'cmsSources.kind.contentCollection': 'Coleção',
  'cmsSources.kind.csvFile': 'Arquivo de planilha (CSV)',
  'cmsSources.kind.dataFile': 'Arquivo de dados',
  'cmsSources.kind.restApi': 'API (link JSON)',
  'cmsSources.kind.rssFeed': 'Feed de blog ou notícias (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet ou link CSV',
  'cmsSources.readOnly.builtByCode': 'O código deste site cria estas linhas, então elas não podem ser alteradas aqui.',
  'cmsSources.readOnly.differsFromBuild':
    'Seu site lê este arquivo de um jeito diferente do Stacki, então a edição está desativada para manter cada linha segura.',
  'cmsSources.readOnly.label': 'Somente leitura',
  'cmsSources.readOnly.parserFailed': 'Não foi possível ler este arquivo: {detail}',
  'cmsSources.readOnly.refused': 'Esta coleção é somente leitura.',
  'cmsSources.readOnly.webSource': 'Estas linhas vêm da web. Altere-as onde elas estão.',
  'cmsSources.refresh.action': 'Atualizar',
  'cmsSources.refresh.done': 'Tudo atualizado.',
  'cmsSources.refresh.failed': 'Não foi possível atualizar. Mostrando as últimas linhas.',
  'cmsSources.refresh.local': 'Estas linhas estão nos arquivos do seu site.',
  'cmsSources.refresh.never': 'Ainda não foi buscado',
  'cmsSources.refresh.nothing': 'Nada para atualizar. Estas linhas estão nos arquivos do seu site.',
  'cmsSources.refresh.running': 'Atualizando…',
  'cmsSources.refresh.stale': 'Não foi possível atualizar. Mostrando os dados de {time}.',
  'cmsSources.refresh.updated': 'Atualizado {time}',
  'cmsSources.skipped': {
    one: '{count} linha não tem id nem slug, ou repete um, então seu site a deixa de fora.',
    other: '{count} linhas não têm id nem slug, ou repetem um, então seu site as deixa de fora.',
  },
  'cmsSources.support.astroMissing': 'Instale primeiro os pacotes deste site.',
  'cmsSources.support.needsAstro5': 'Requer Astro 5 ou superior.',
} as const satisfies CatalogOf<MessageKey>;
