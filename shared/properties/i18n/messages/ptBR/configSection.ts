// Brazilian Portuguese `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Fechar',
  'configSection.cluster.bodyLimits': 'Limites de tamanho das requisições',
  'configSection.cluster.browserTargets': 'Navegadores de destino',
  'configSection.cluster.buildOutput': 'Saída do build',
  'configSection.cluster.building': 'Build',
  'configSection.cluster.codeBlocks': 'Blocos de código',
  'configSection.cluster.dependencies': 'Dependências',
  'configSection.cluster.devServer': 'Servidor de desenvolvimento',
  'configSection.cluster.elsewhere': 'Definido em outras telas',
  'configSection.cluster.folders': 'Pastas',
  'configSection.cluster.layoutFit': 'Layout e ajuste',
  'configSection.cluster.plugins': 'Plugins', // same
  'configSection.cluster.remoteImages': 'Imagens remotas',
  'configSection.done': 'Concluir',
  'configSection.inSection': 'Em {section}',
  'configSection.more': 'Mais opções',
  'configSection.pending': {
    one: '{count} alteração para revisar',
    other: '{count} alterações para revisar',
  },
  'configSection.reset': 'Redefinir seção',
  'configSection.resetHelp': 'Volta cada opção definida aqui ao padrão do Astro. Você revisa a alteração antes de ela ser salva.',
  'configSection.summary.code': '{label} definido no código',
  'configSection.summary.default': 'Padrão',
  'configSection.summary.entries': {
    one: '{label}: {count} entrada',
    other: '{label}: {count} entradas',
  },
  'configSection.summary.imageDomains': {
    one: 'Imagens remotas de {count} site',
    other: 'Imagens remotas de {count} sites',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} idioma',
    other: '{count} idiomas',
  },
  'configSection.summary.more': '+{count} a mais',
  'configSection.summary.off': '{label} desativado',
  'configSection.summary.on': '{label} ativado',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'São mais alterações do que um salvamento comporta. Toque em Concluir para algumas primeiro e depois para o restante.',
} as const satisfies CatalogOf<MessageKey>;
