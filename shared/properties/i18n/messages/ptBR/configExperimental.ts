// Brazilian Portuguese `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Workspace do Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp': 'Deixa as ferramentas de desenvolvedor do Chrome salvarem edições direto nos arquivos do projeto durante a prévia.',
  'configExperimental.clientPrerender': 'Pré-renderizar páginas com link',
  'configExperimental.clientPrerenderHelp':
    'Navegadores compatíveis carregam por completo as páginas pré-carregadas com antecedência, e elas abrem na hora. Funciona com o Pré-carregamento.',
  'configExperimental.collectionStorage': 'Arquivos do armazenamento de conteúdo',
  'configExperimental.collectionStorage.chunked': 'Dividido em partes',
  'configExperimental.collectionStorage.single': 'Um arquivo',
  'configExperimental.collectionStorageHelp':
    'Divide um armazenamento de conteúdo muito grande em arquivos menores, para hospedagens que limitam o tamanho dos arquivos.',
  'configExperimental.contentIntellisense': 'Dicas no editor de conteúdo',
  'configExperimental.contentIntellisenseHelp': 'Os editores de código sugerem campos enquanto você escreve arquivos de conteúdo como Markdown.',
  'configExperimental.incrementalBuild': 'Builds incrementais',
  'configExperimental.incrementalBuildHelp': 'Pula as páginas cujos dados e código não mudaram desde o último build.',
  'configExperimental.legacyCollections': 'Coleções de conteúdo antigas',
  'configExperimental.legacyCollectionsHelp': 'Mantém funcionando as coleções de conteúdo escritas para o Astro 4 enquanto você as migra.',
  'configExperimental.parallelPrerender': 'Build em vários núcleos',
  'configExperimental.parallelPrerenderHelp': 'Gera páginas em vários núcleos de CPU ao mesmo tempo. Mais rápido para sites grandes, mas usa mais memória.',
  'configExperimental.redirectPage': 'Página de redirecionamento personalizada',
  'configExperimental.redirectPageHelp': 'Usa o seu próprio src/pages/3xx.astro para as páginas que os redirecionamentos criam.',
  'configExperimental.svgOptimizer': 'Otimizador de SVG',
  'configExperimental.svgOptimizerHelp': 'Deixa os arquivos SVG menores quando o site é gerado. Escrito como código.',
} as const satisfies CatalogOf<MessageKey>;
