// Korean `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': '가장 큰 양식 또는 액션 요청',
  'configServer.actionBodySizeHelp': '양식이나 액션이 요청 시 만들어지는 페이지로 보낼 수 있는 최대 데이터량(바이트)입니다. 기본값은 1 MB입니다.',
  'configServer.allowedDomains': '허용된 전달 호스트',
  'configServer.allowedDomainsHelp': '사이트 앞의 프록시가 요청을 전달할 때 지정할 수 있는 호스트입니다. 코드로 작성합니다.',
  'configServer.allowedHosts': '허용된 미리보기 주소',
  'configServer.allowedHostsHelp': '미리보기를 열 때 쓸 수 있는 다른 이름입니다. mysite.test 같은 것입니다. 터널이나 프록시가 전달할 때 필요합니다.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': '브라우저에 어떤 스크립트와 스타일을 실행해도 되는지 알려 주는 정책을 추가합니다. 자세한 정책은 코드로 작성합니다.',
  'configServer.envSchemaHelp': '사이트가 필요로 하는 환경 변수를 이름으로 보여 줍니다. 유형과 값은 코드와 .env 파일에 남습니다.',
  'configServer.headers': '미리보기 헤더',
  'configServer.headersHelp': '미리보기가 각 페이지와 함께 보내는 추가 HTTP 헤더입니다. 코드로 작성합니다.',
  'configServer.islandBodySize': '가장 큰 서버 아일랜드 요청',
  'configServer.islandBodySizeHelp': '서버 아일랜드가 돌려보낼 수 있는 최대 데이터량(바이트)입니다. 기본값은 1 MB입니다.',
  'configServer.open': '브라우저 탭 열기',
  'configServer.openHelp': 'Astro 자체 서버가 시작될 때 브라우저를 엽니다. Stacki의 미리보기에는 필요하지 않습니다.',
  'configServer.toolbarPlacement': '도구 모음 위치',
  'configServer.toolbarPlacement.center': '하단 가운데',
  'configServer.toolbarPlacement.left': '하단 왼쪽',
  'configServer.toolbarPlacement.right': '하단 오른쪽',
  'configServer.toolbarPlacementHelp': '미리보기에서 Astro의 도구 모음이 놓이는 위치입니다.',
  'configServer.validateSecrets': '시작할 때 시크릿 확인',
  'configServer.validateSecretsHelp': '페이지가 사용할 때뿐 아니라 사이트가 시작될 때도 시크릿 변수가 있는지 확인합니다.',
} as const satisfies CatalogOf<MessageKey>;
