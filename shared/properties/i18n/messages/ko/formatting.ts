// Korean `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Prettier에 Astro 지원 추가',
  'formatting.astro.added': '이제 Prettier가 .astro 파일을 포맷합니다.',
  'formatting.astro.adding': 'Prettier에 Astro 지원을 추가하는 중…',
  'formatting.astro.copy': '줄 복사',
  'formatting.astro.failed': 'Stacki가 Prettier에 Astro 지원을 추가하지 못했습니다.',
  'formatting.astro.failedDetail': 'Stacki가 Prettier에 Astro 지원을 추가하지 못했습니다: {detail}',
  'formatting.astro.manualBody': '이 Prettier 설정은 코드로 작성되어 있어 Stacki가 직접 수정하지 않습니다. 이 줄들을 추가한 뒤 다시 포맷하세요.',
  'formatting.astro.manualTitle': '{file}에 이 줄들을 추가하세요',
  'formatting.choice.none': '포맷터 없음',
  'formatting.choice.notInstalled': '이 프로젝트에 설치되어 있지 않음',
  'formatting.choice.project': '이 프로젝트의 것',
  'formatting.choice.projectDetected': '이 프로젝트의 것 ({formatter})',
  'formatting.choice.projectNothing': '이 프로젝트의 것 (찾을 수 없음)',
  'formatting.create.label': '포맷터',
  'formatting.formatterFallback': '포맷터',
  'formatting.reason.astroSupport': 'Prettier가 .astro 파일을 포맷하려면 Astro 플러그인이 필요합니다.',
  'formatting.reason.notInstalled': '{formatter}이(가) 이 프로젝트에 설치되어 있지 않습니다. 설치한 뒤 다시 시도하세요.',
  'formatting.reason.other': '이 프로젝트는 {formatter}(으)로 포맷하지만 Stacki는 아직 실행할 수 없습니다.',
  'formatting.reason.setting': '이 프로젝트에서는 설정 > 편집기 설정에서 포맷이 꺼져 있습니다.',
  'formatting.settings.formatter.info': '이 프로젝트에 설치된 포맷터의 자체 설정으로 코드를 포맷합니다. 단축키: {shortcut}.',
  'formatting.settings.formatter.label': '포맷터',
  'formatting.settings.saveFailed': 'Stacki가 포맷터 설정을 저장하지 못했습니다.',
  'formatting.settings.unreadable': '프로젝트의 포맷터 설정을 읽을 수 없어 기본값을 사용 중입니다. 여기서 변경하면 대체됩니다.',
} as const satisfies CatalogOf<MessageKey>;
