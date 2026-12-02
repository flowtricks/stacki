// Korean `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection}을(를) 읽을 수 없습니다: {detail}',
  'cmsSources.backend.readOnly': '{collection}은(는) 여기서 읽기 전용입니다.',
  'cmsSources.kind.codeLoader': '코드로 생성',
  'cmsSources.kind.connectedCms': '연결된 CMS',
  'cmsSources.kind.contentCollection': '컬렉션',
  'cmsSources.kind.csvFile': '스프레드시트 파일(CSV)',
  'cmsSources.kind.dataFile': '데이터 파일',
  'cmsSources.kind.restApi': 'API(JSON 링크)',
  'cmsSources.kind.rssFeed': '블로그 또는 뉴스 피드(RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet 또는 CSV 링크',
  'cmsSources.readOnly.builtByCode': '이 행은 사이트의 코드가 만들기 때문에 여기서는 바꿀 수 없습니다.',
  'cmsSources.readOnly.differsFromBuild': '사이트가 이 파일을 Stacki와 다르게 읽기 때문에, 모든 행을 안전하게 지키려고 편집을 껐습니다.',
  'cmsSources.readOnly.label': '읽기 전용',
  'cmsSources.readOnly.parserFailed': '이 파일을 읽을 수 없습니다: {detail}',
  'cmsSources.readOnly.refused': '이 컬렉션은 읽기 전용입니다.',
  'cmsSources.readOnly.webSource': '이 행은 웹에서 가져옵니다. 원래 있는 곳에서 바꿔 주세요.',
  'cmsSources.refresh.action': '새로고침',
  'cmsSources.refresh.done': '최신 상태입니다.',
  'cmsSources.refresh.failed': '업데이트하지 못했습니다. 마지막 행을 표시합니다.',
  'cmsSources.refresh.local': '이 행은 사이트 파일에 있습니다.',
  'cmsSources.refresh.never': '아직 가져오지 않았습니다',
  'cmsSources.refresh.nothing': '새로고침할 내용이 없습니다. 이 행은 사이트 파일에 있습니다.',
  'cmsSources.refresh.running': '새로고침하는 중…',
  'cmsSources.refresh.stale': '업데이트하지 못했습니다. {time}의 데이터를 표시합니다.',
  'cmsSources.refresh.updated': '{time}에 업데이트됨',
  'cmsSources.skipped': {
    other: 'id나 slug가 없거나 중복된 행이 {count}개 있어 사이트에서 제외됩니다.',
  },
  'cmsSources.support.astroMissing': '먼저 이 사이트의 패키지를 설치해 주세요.',
  'cmsSources.support.needsAstro5': 'Astro 5 이상이 필요합니다.',
} as const satisfies CatalogOf<MessageKey>;
