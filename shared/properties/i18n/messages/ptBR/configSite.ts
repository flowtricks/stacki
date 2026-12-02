// Brazilian Portuguese `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'O pacote que executa o seu site na hospedagem. Ele é configurado quando você publica.',
  'configSite.buildAssets': 'Nome da pasta de recursos',
  'configSite.buildAssetsHelp': 'A pasta onde ficam os estilos e scripts gerados, como _astro. Mude só se a sua hospedagem exigir outro nome.',
  'configSite.buildConcurrency': 'Páginas geradas ao mesmo tempo',
  'configSite.buildConcurrencyHelp':
    'Quantas páginas são geradas lado a lado. Deixe em 1, a menos que os builds estejam lentos e seu computador tenha memória sobrando.',
  'configSite.buildRedirects': 'Gerar páginas de redirecionamento',
  'configSite.buildRedirectsHelp':
    'Cria uma página pequena para cada redirecionamento quando o site é gerado. Desligue se a sua hospedagem responde aos redirecionamentos sozinha.',
  'configSite.cacheDir': 'Pasta de cache',
  'configSite.cacheDirHelp': 'Onde o Astro guarda arquivos entre builds para o próximo ser mais rápido.',
  'configSite.compressHtml': 'Comprimir HTML',
  'configSite.compressHtml.jsx': 'Manter espaços entre palavras',
  'configSite.compressHtmlHelp': 'Remove espaços extras do HTML das suas páginas para que carreguem um pouco mais rápido.',
  'configSite.integrationsHelp': 'Complementos que ampliam o Astro, como o sitemap ou o React.',
  'configSite.outDir': 'Pasta de build',
  'configSite.outDirHelp': 'Onde o site gerado é salvo, como ./dist. É isto que é publicado.',
  'configSite.outputHelp': 'Se as páginas são geradas com antecedência ou criadas quando visitadas. É definido pela forma como o site é publicado.',
  'configSite.prerenderConflict': 'Quando duas páginas têm o mesmo endereço',
  'configSite.prerenderConflict.error': 'Parar o build',
  'configSite.prerenderConflict.ignore': 'Ignorar',
  'configSite.prerenderConflict.warn': 'Avisar e continuar',
  'configSite.prerenderConflictHelp': 'O que acontece quando uma página gerada e uma criada sob demanda têm o mesmo endereço.',
  'configSite.publicDir': 'Pasta pública',
  'configSite.publicDirHelp': 'Os arquivos daqui são copiados para o site do jeito que estão, como favicon.ico ou robots.txt.',
  'configSite.redirectsHelp': 'Endereços que enviam os visitantes para outras páginas.',
  'configSite.root': 'Pasta do projeto',
  'configSite.rootHelp': 'A pasta que o Astro trata como o projeto. O Stacki abre o projeto a partir da própria pasta.',
  'configSite.scopedStyleStrategy': 'Método dos estilos de componente',
  'configSite.scopedStyleStrategy.attribute': 'Atributos de dados',
  'configSite.scopedStyleStrategy.class': 'Nomes de classe',
  'configSite.scopedStyleStrategy.where': 'Seletores de baixa prioridade',
  'configSite.scopedStyleStrategyHelp':
    'Como o Astro mantém os estilos de um componente restritos a ele. Mude só se os estilos se sobrescreverem de forma inesperada.',
  'configSite.srcDir': 'Pasta de origem',
  'configSite.srcDirHelp': 'Onde ficam as suas páginas, componentes e layouts, como ./src.',
} as const satisfies CatalogOf<MessageKey>;
