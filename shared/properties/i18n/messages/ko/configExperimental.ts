// Korean `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools 작업 공간',
  'configExperimental.chromeDevtoolsHelp': '미리보기 중 Chrome 개발자 도구에서 한 수정을 프로젝트 파일에 바로 저장하도록 합니다.',
  'configExperimental.clientPrerender': '링크된 페이지 미리 렌더링',
  'configExperimental.clientPrerenderHelp': '지원하는 브라우저가 프리페치한 페이지를 미리 완전히 불러와 즉시 열립니다. 프리페치와 함께 작동합니다.',
  'configExperimental.collectionStorage': '콘텐츠 저장소 파일',
  'configExperimental.collectionStorage.chunked': '여러 부분으로 나누기',
  'configExperimental.collectionStorage.single': '파일 하나',
  'configExperimental.collectionStorageHelp': '아주 큰 콘텐츠 저장소를 더 작은 파일로 나눕니다. 파일 크기를 제한하는 호스팅 서비스용입니다.',
  'configExperimental.contentIntellisense': '콘텐츠 편집기 힌트',
  'configExperimental.contentIntellisenseHelp': 'Markdown 같은 콘텐츠 파일을 작성할 때 코드 편집기가 필드를 제안합니다.',
  'configExperimental.incrementalBuild': '증분 빌드',
  'configExperimental.incrementalBuildHelp': '지난 빌드 이후 데이터와 코드가 바뀌지 않은 페이지는 건너뜁니다.',
  'configExperimental.legacyCollections': '이전 콘텐츠 컬렉션',
  'configExperimental.legacyCollectionsHelp': 'Astro 4용으로 작성된 콘텐츠 컬렉션을 옮기는 동안에도 계속 작동하게 합니다.',
  'configExperimental.parallelPrerender': '여러 코어에서 빌드',
  'configExperimental.parallelPrerenderHelp': '여러 CPU 코어에서 페이지를 동시에 빌드합니다. 큰 사이트에서 더 빠르지만 메모리를 더 많이 씁니다.',
  'configExperimental.redirectPage': '사용자 지정 리디렉션 페이지',
  'configExperimental.redirectPageHelp': '리디렉션이 만드는 페이지에 직접 만든 src/pages/3xx.astro를 사용합니다.',
  'configExperimental.svgOptimizer': 'SVG 최적화',
  'configExperimental.svgOptimizerHelp': '사이트를 빌드할 때 SVG 파일을 더 작게 만듭니다. 코드로 작성합니다.',
} as const satisfies CatalogOf<MessageKey>;
