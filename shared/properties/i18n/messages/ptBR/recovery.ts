// Brazilian Portuguese `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'A tela',
  'recovery.pane.codeView': 'A visualização de código',
  'recovery.pane.leftPanel': 'Este painel',
  'recovery.pane.rightPanel': 'Este painel',
  'recovery.reason.loadFailed': 'A janela do app não pôde ser carregada ({description}, código {code}).',
  'recovery.reason.loopGuard': 'Ela foi recarregada {count} vezes e continuou falhando, então o Stacki parou de tentar.',
  'recovery.reason.renderError': 'A interface falhou ao desenhar: {message}',
  'recovery.reason.rendererGone': 'A janela do app parou inesperadamente ({reason}).',
  'recovery.screen.copied': 'Copiado',
  'recovery.screen.copyDetails': 'Copiar detalhes',
  'recovery.screen.filesSafe': 'Os arquivos do seu projeto no disco não foram alterados.',
  'recovery.screen.openProject': 'Abrir outro projeto',
  'recovery.screen.reload': 'Recarregar',
  'recovery.screen.title': 'O Stacki precisa se recuperar',
} as const satisfies CatalogOf<MessageKey>;
