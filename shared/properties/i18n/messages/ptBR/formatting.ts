// Brazilian Portuguese `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Adicionar suporte a Astro no Prettier',
  'formatting.astro.added': 'O Prettier agora formata arquivos .astro.',
  'formatting.astro.adding': 'Adicionando suporte a Astro no Prettier…',
  'formatting.astro.copy': 'Copiar linhas',
  'formatting.astro.failed': 'O Stacki não conseguiu adicionar suporte a Astro no Prettier.',
  'formatting.astro.failedDetail': 'O Stacki não conseguiu adicionar suporte a Astro no Prettier: {detail}',
  'formatting.astro.manualBody':
    'Esta configuração do Prettier é escrita como código, então o Stacki deixa isso com você. Adicione estas linhas a ela e formate novamente.',
  'formatting.astro.manualTitle': 'Adicione estas linhas a {file}',
  'formatting.choice.none': 'Sem formatador',
  'formatting.choice.notInstalled': 'Não instalado neste projeto',
  'formatting.choice.project': 'Deste projeto',
  'formatting.choice.projectDetected': 'Deste projeto ({formatter})',
  'formatting.choice.projectNothing': 'Deste projeto (nenhum encontrado)',
  'formatting.create.label': 'Formatador',
  'formatting.formatterFallback': 'O formatador',
  'formatting.reason.astroSupport': 'O Prettier precisa do plugin do Astro para formatar arquivos .astro.',
  'formatting.reason.notInstalled': '{formatter} não está instalado neste projeto. Instale-o e tente novamente.',
  'formatting.reason.other': 'Este projeto formata com {formatter}, que o Stacki ainda não consegue executar.',
  'formatting.reason.setting': 'A formatação está desativada para este projeto em Configurações > Configurações do editor.',
  'formatting.settings.formatter.info': 'Formata o código com o formatador instalado neste projeto, usando as configurações dele. Atalho: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatador',
  'formatting.settings.saveFailed': 'O Stacki não conseguiu salvar a configuração do formatador.',
  'formatting.settings.unreadable': 'A configuração de formatador do projeto não pôde ser lida, então os padrões estão em uso. Uma alteração aqui a substitui.',
} as const satisfies CatalogOf<MessageKey>;
