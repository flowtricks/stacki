// Spanish `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'El lienzo',
  'recovery.pane.codeView': 'La vista de código',
  'recovery.pane.leftPanel': 'Este panel',
  'recovery.pane.rightPanel': 'Este panel',
  'recovery.reason.loadFailed': 'La ventana de la app no se pudo cargar ({description}, código {code}).',
  'recovery.reason.loopGuard': 'Se recargó {count} veces y siguió fallando, así que Stacki dejó de intentarlo.',
  'recovery.reason.renderError': 'La interfaz falló al dibujarse: {message}',
  'recovery.reason.rendererGone': 'La ventana de la app se detuvo inesperadamente ({reason}).',
  'recovery.screen.copied': 'Copiado',
  'recovery.screen.copyDetails': 'Copiar detalles',
  'recovery.screen.filesSafe': 'Los archivos de tu proyecto en el disco no se modificaron.',
  'recovery.screen.openProject': 'Abrir otro proyecto',
  'recovery.screen.reload': 'Recargar',
  'recovery.screen.title': 'Stacki necesita recuperarse',
} as const satisfies CatalogOf<MessageKey>;
