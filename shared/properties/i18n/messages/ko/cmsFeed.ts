// Korean `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': '게시물 ID',
  'cmsFeed.idFrom.link': '게시물 링크',
  'cmsFeed.idFrom.title': '게시물 제목',
  'cmsFeed.menu.open': '브라우저에서 피드 열기',
  'cmsFeed.menu.replace': '링크 바꾸기…',
  'cmsFeed.notFeedSource': '{collection}은(는) 피드 소스가 아닙니다.',
  'cmsFeed.pageWithoutFeed': '이 페이지에는 피드가 지정되어 있지 않습니다. 대신 피드 자체의 주소를 붙여넣으세요.',
  'cmsFeed.problem.badCharacter': '이 피드에는 피드에서 허용되지 않는 문자가 있습니다({line}번째 줄, {column}번째 열).',
  'cmsFeed.problem.declarations': '이 피드는 자체 엔티티를 선언합니다. 안전을 위해 Stacki는 이를 읽지 않습니다.',
  'cmsFeed.problem.malformed': '이 피드의 마크업에 오류가 있습니다({line}번째 줄, {column}번째 열).',
  'cmsFeed.problem.notFeed': '이 링크는 파일을 열지만 RSS나 Atom 피드가 아닙니다.',
  'cmsFeed.problem.notUtf8': '이 피드는 올바른 UTF-8 텍스트가 아닙니다.',
  'cmsFeed.problem.otherEncoding': '이 피드는 UTF-8 텍스트로 저장되어 있지 않습니다. 관리자에게 UTF-8로 게시해 달라고 요청하세요.',
  'cmsFeed.problem.tooBig': '이 피드는 구조가 너무 커서 안전하게 읽을 수 없습니다({line}번째 줄, {column}번째 열).',
  'cmsFeed.problem.tooLarge': '이 피드는 5 MB보다 큽니다.',
  'cmsFeed.problem.tooManyItems': '이 피드에는 게시물이 1,000개가 넘습니다.',
  'cmsFeed.refresh.done': {
    other: '피드를 업데이트했습니다: 게시물 {count}개.',
  },
  'cmsFeed.remove.tip': '저장된 게시물 사본도 함께 삭제됩니다. 실행 취소하면 모두 복원됩니다.',
  'cmsFeed.replace.action': '바꾸기',
  'cmsFeed.replace.title': '피드 링크 바꾸기',
  'cmsFeed.step.address': '피드 또는 웹사이트 주소',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': '피드',
  'cmsFeed.step.chooseTip': '이 웹사이트는 피드 {count}개를 제공합니다. 하나를 선택하세요.',
  'cmsFeed.step.find': '피드 찾기',
  'cmsFeed.step.idFrom': '페이지 주소 출처',
  'cmsFeed.step.itemsMax': '보관할 게시물',
  'cmsFeed.step.itemsMaxTip': '최신 게시물부터 최대 200개입니다.',
  'cmsFeed.step.plainTextTip': '게시물은 일반 텍스트로 보관되며 서식은 제외됩니다.',
  'cmsFeed.step.postCount': {
    other: '게시물 {count}개',
  },
  'cmsFeed.step.preview': '{title}의 첫 게시물',
  'cmsFeed.step.snapshot': '사이트에 사본 저장',
  'cmsFeed.step.snapshotTip': '사이트를 빌드할 때 피드에 접근할 수 없으면 이 저장된 사본을 사용합니다.',
  'cmsFeed.step.suggested': '추천',
  'cmsFeed.undo.replace': '피드 링크 바꾸기',
} as const satisfies CatalogOf<MessageKey>;
