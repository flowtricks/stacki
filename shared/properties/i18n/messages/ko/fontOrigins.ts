// Korean `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': '글꼴 보기',
  'fontOrigins.adobe.notFound': 'Adobe Fonts에 이 ID로 게시된 웹 프로젝트가 없습니다. ID를 확인하고 fonts.adobe.com에서 프로젝트를 게시하세요.',
  'fontOrigins.adobe.project': '웹 프로젝트 ID',
  'fontOrigins.adobe.projectHelp':
    'fonts.adobe.com에서 내 Adobe Fonts를 연 다음 웹 프로젝트를 여세요. ID는 프로젝트 옆에 표시되는 짧은 코드입니다. 비밀번호가 아닙니다. 프로젝트를 사용하는 모든 페이지에 표시됩니다. Stacki는 Adobe 비밀번호를 절대 묻지 않습니다.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki가 이 제공자를 읽을 수 없어 작성된 그대로 둡니다. 코드에서 변경하세요.',
  'fontOrigins.draft.package': '글꼴을 제공하는 패키지를 선택하세요.',
  'fontOrigins.draft.project': 'Adobe Fonts 웹 프로젝트의 ID를 입력하세요.',
  'fontOrigins.freeCommercial': '상업적 사용 무료',
  'fontOrigins.fromProvider': '{provider} 제공',
  'fontOrigins.package.add': '패키지 추가…',
  'fontOrigins.package.choose': '패키지 선택',
  'fontOrigins.package.chooseFamily': '글꼴 선택',
  'fontOrigins.package.family': '글꼴',
  'fontOrigins.package.familyHelp': '패키지의 스타일시트가 선언하는 글꼴입니다.',
  'fontOrigins.package.none': '이 프로젝트에 아직 글꼴 패키지가 없습니다.',
  'fontOrigins.package.notInstalled': 'package.json에 있지만 아직 설치되지 않음',
  'fontOrigins.package.package': '패키지',
  'fontOrigins.package.packageHelp': '프로젝트의 package.json에 나열된 글꼴 패키지입니다. 사이트를 빌드할 때 Astro가 패키지에서 글꼴 파일을 읽습니다.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': '지원되지 않을 수 있음',
  'fontOrigins.support.missing': '{name}은(는) 이 글꼴에 없으므로 효과가 없습니다.',
  'fontOrigins.support.remove': '{name} 삭제',
  'fontOrigins.support.unknown': '이 글꼴이 지원하는 항목을 확인하지 못했습니다.',
} as const satisfies CatalogOf<MessageKey>;
