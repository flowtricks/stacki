// Brazilian Portuguese `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Adicionar a {option}',
  'siteIntegrations.addItemPlaceholder': 'Adicionar…',
  'siteIntegrations.codeHelp': 'Calculado pelo código, então o Stacki mostra, mas não altera. Abra como código para editar.',
  'siteIntegrations.done.option': 'Opção do complemento salva.',
  'siteIntegrations.done.remove': 'Complemento removido do astro.config.',
  'siteIntegrations.error.code': 'Este complemento está escrito de um jeito que o Stacki não consegue alterar com segurança. Altere como código.',
  'siteIntegrations.error.undo': 'Não foi possível desfazer essa alteração do complemento. O astro.config pode ter mudado desde então.',
  'siteIntegrations.invalidNumber': '{option} aceita um número.',
  'siteIntegrations.notDirect':
    'Este complemento é adicionado pelo código (atrás de uma condição, ou em uma lista montada por código), então é mostrado aqui, não alterado.',
  'siteIntegrations.option.exclude': 'Arquivos a excluir',
  'siteIntegrations.option.include': 'Arquivos a incluir',
  'siteIntegrations.option.mdx.gfm': 'Markdown no estilo do GitHub',
  'siteIntegrations.option.mdx.optimize': 'Otimizar a saída',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Destaque de código',
  'siteIntegrations.option.preact.compat': 'Compatibilidade com React',
  'siteIntegrations.option.sitemap.changefreq': 'Frequência de alteração',
  'siteIntegrations.option.sitemap.customPages': 'Páginas extras',
  'siteIntegrations.option.sitemap.entryLimit': 'Páginas por arquivo sitemap',
  'siteIntegrations.option.sitemap.filter': 'Páginas a excluir',
  'siteIntegrations.option.sitemap.i18n': 'Idiomas',
  'siteIntegrations.option.sitemap.lastmod': 'Última alteração',
  'siteIntegrations.option.sitemap.priority': 'Prioridade',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Estilos base',
  'siteIntegrations.options': 'Opções',
  'siteIntegrations.remove': 'Remover {name}',
  'siteIntegrations.removeItem': 'Remover {item}',
  'siteIntegrations.resolvedHelp': 'O valor que o astro.config dá, lido do arquivo sem executá-lo.',
  'siteIntegrations.undo.option': 'Alterar opção do complemento',
  'siteIntegrations.undo.remove': 'Remover complemento',
} as const satisfies CatalogOf<MessageKey>;
