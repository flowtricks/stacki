// Korean `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': '닫기',
  'configSection.done': '완료',
  'configSection.inSection': '{section}에서',
  'configSection.more': '옵션 더 보기',
  'configSection.pending': {
    other: '검토할 변경 사항 {count}개',
  },
  'configSection.reset': '섹션 재설정',
  'configSection.resetHelp': '여기서 설정한 모든 옵션을 Astro 기본값으로 되돌립니다. 저장하기 전에 변경 사항을 검토할 수 있습니다.',
  'configSection.summary.code': '{label}은(는) 코드에서 설정됨',
  'configSection.summary.default': '기본값',
  'configSection.summary.entries': {
    other: '{label}: 항목 {count}개',
  },
  'configSection.summary.imageDomains': {
    other: '사이트 {count}곳의 원격 이미지',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    other: '언어 {count}개',
  },
  'configSection.summary.more': '+{count}개 더',
  'configSection.summary.off': '{label} 꺼짐',
  'configSection.summary.on': '{label} 켜짐',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': '한 번에 저장할 수 있는 것보다 변경 사항이 많습니다. 먼저 일부에서 완료를 누른 다음 나머지에서 누르세요.',
} as const satisfies CatalogOf<MessageKey>;
