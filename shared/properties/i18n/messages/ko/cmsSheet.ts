// Korean `cmsSheet` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.link.credentials': '링크에서 사용자 이름과 비밀번호를 빼 주세요. 여기서는 공개 링크만 사용할 수 있습니다.',
  'cmsSheet.link.empty': 'Google Sheet 또는 CSV 파일의 링크를 붙여넣어 주세요.',
  'cmsSheet.link.lookalike': '이 주소는 Google Sheets와 비슷해 보일 뿐입니다. Google Sheets의 공유에서 링크를 복사해 주세요.',
  'cmsSheet.link.notALink': '완전한 웹 주소가 아닙니다. 링크를 확인한 뒤 다시 붙여넣어 주세요.',
  'cmsSheet.link.notASheet': 'Google 링크이지만 시트가 아닙니다. 시트를 열어 그 링크를 복사해 주세요.',
  'cmsSheet.link.notHttps': '여기서는 https:// 링크만 사용할 수 있습니다.',
  'cmsSheet.link.privateAddress': '이 링크는 이 컴퓨터 또는 비공개 네트워크를 가리킵니다. 여기서는 공개 링크만 사용할 수 있습니다.',
  'cmsSheet.link.tooLong': '링크가 너무 깁니다. Google Sheets의 공유에서 다시 복사해 주세요.',
  'cmsSheet.link.unknownSheetLink': 'Stacki가 이 Google Sheets 링크를 인식하지 못합니다. Google Sheets의 공유에서 복사해 주세요.',
  'cmsSheet.listing.notFetched': '{collection}은(는) 이 컴퓨터에서 아직 가져오지 않았습니다. 새로고침을 사용하세요.',
  'cmsSheet.menu.openGoogle': 'Google Sheets에서 열기',
  'cmsSheet.menu.replace': '링크 바꾸기…',
  'cmsSheet.notASheet': '{collection}은(는) Stacki가 추가한 시트 소스가 아닙니다.',
  'cmsSheet.problem.movedAway': '이 링크는 Stacki를 다른 사이트로 보냅니다. Stacki는 그 이동을 따라가지 않습니다.',
  'cmsSheet.problem.notFound': 'Google Sheets에서 이 시트를 찾을 수 없습니다. 링크를 확인해 주세요.',
  'cmsSheet.problem.notShared': '이 시트는 공유되어 있지 않습니다. “링크가 있는 모든 사용자”(뷰어)로 설정해 주세요.',
  'cmsSheet.problem.webPage': '이 링크는 CSV 파일이 아니라 웹 페이지를 엽니다.',
  'cmsSheet.refusal.addresses': '이 시트의 일부 행에 페이지 주소가 없거나 주소가 겹칩니다. 시트에서 수정한 다음 다시 불러오세요.',
  'cmsSheet.refusal.columnsChanged': '이 시트의 열이 일치하지 않습니다. 다시 불러오거나 열이 같은 시트를 사용하세요.',
  'cmsSheet.refusal.unreadable': '이 시트를 표로 읽을 수 없습니다.',
  'cmsSheet.replace.confirm': '링크 바꾸기',
  'cmsSheet.replace.tip': '새 링크의 시트에도 같은 열이 있어야 페이지에 올바른 값이 계속 표시됩니다.',
  'cmsSheet.replace.title': '{collection}의 링크 바꾸기',
  'cmsSheet.settings.columnsInSheet': '이 컬렉션의 열은 시트에서 가져옵니다. 시트에서 변경한 다음 새로고침하세요.',
  'cmsSheet.step.csvLink': '{host}의 CSV 파일',
  'cmsSheet.step.firstTab': '첫 번째 탭',
  'cmsSheet.step.googleSheet': 'Google Sheet', // same
  'cmsSheet.step.link': '링크',
  'cmsSheet.step.linkPlaceholder': 'Google Sheets 또는 CSV 링크 붙여넣기',
  'cmsSheet.step.linkTip':
    '시트를 “링크가 있는 모든 사용자”(뷰어)로 공유하거나 웹에 게시한 다음 그 링크를 붙여넣으세요. 공개된 CSV 링크도 사용할 수 있습니다. 공개 데이터만 가능하며, 로그인이나 키는 필요하지 않습니다.',
  'cmsSheet.step.load': '불러오기',
  'cmsSheet.step.loadAgain': '다시 불러오기',
  'cmsSheet.step.publishedSheet': '게시된 Google Sheet',
  'cmsSheet.step.snapshot': '프로젝트에 사본 저장',
  'cmsSheet.step.snapshotTip':
    '행을 {file}에 보관하므로 시트에 연결할 수 없어도 사이트를 빌드할 수 있습니다. Stacki는 새로고침할 때마다 사본을 업데이트합니다.',
  'cmsSheet.step.tab': '탭 {tab}',
  'cmsSheet.step.tabTip': '다른 탭을 사용하려면 Google Sheets에서 그 탭을 열고 링크를 다시 복사하세요.',
  'cmsSheet.undo.replace': '시트 링크 바꾸기',
} as const satisfies CatalogOf<MessageKey>;
