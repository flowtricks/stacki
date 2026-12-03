// Korean `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': '캔버스',
  'recovery.pane.codeView': '코드 보기',
  'recovery.pane.leftPanel': '이 패널',
  'recovery.pane.rightPanel': '이 패널',
  'recovery.reason.loadFailed': '앱 창을 불러올 수 없습니다({description}, 코드 {code}).',
  'recovery.reason.loopGuard': '{count}번 새로고침했지만 계속 실패하여 Stacki가 시도를 중단했습니다.',
  'recovery.reason.renderError': '인터페이스를 그리는 중 충돌이 발생했습니다: {message}',
  'recovery.reason.rendererGone': '앱 창이 예기치 않게 중지되었습니다({reason}).',
  'recovery.screen.copied': '복사됨',
  'recovery.screen.copyDetails': '세부 정보 복사',
  'recovery.screen.filesSafe': '디스크의 프로젝트 파일은 변경되지 않았습니다.',
  'recovery.screen.openProject': '다른 프로젝트 열기',
  'recovery.screen.reload': '새로고침',
  'recovery.screen.title': 'Stacki를 복구해야 합니다',
} as const satisfies CatalogOf<MessageKey>;
