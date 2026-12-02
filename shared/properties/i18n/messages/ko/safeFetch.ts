// Korean `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': '완전한 웹 주소가 아닙니다. 링크를 확인한 뒤 다시 붙여넣어 주세요.',
  'safeFetch.badContentType.other': '이 링크가 Stacki가 기대한 종류의 데이터를 반환하지 않았습니다.',
  'safeFetch.badContentType.webPage': '이 링크는 데이터 파일이 아니라 웹 페이지를 엽니다.',
  'safeFetch.badHeader': '이 링크의 키에 보낼 수 없는 문자가 있습니다. 설정에서 값을 확인해 주세요.',
  'safeFetch.badRedirect': '이 링크는 Stacki가 따라가지 않는 곳으로 연결됩니다. 대신 최종 주소를 사용해 주세요.',
  'safeFetch.badResponse': '해당 웹사이트가 Stacki가 읽을 수 없는 응답을 보냈습니다.',
  'safeFetch.blockedAddress': '이 링크는 이 컴퓨터나 사설 네트워크를 가리키므로 Stacki가 열지 않습니다.',
  'safeFetch.blockedPort': 'Stacki는 표준 보안 포트나 1023보다 큰 포트의 링크만 엽니다.',
  'safeFetch.blockedScheme': 'Stacki는 https://로 시작하는 보안 링크만 엽니다.',
  'safeFetch.busy': 'Stacki가 한꺼번에 너무 많이 가져오고 있습니다. 잠시 후 다시 시도해 주세요.',
  'safeFetch.connectFailure': '해당 웹사이트에 연결할 수 없습니다. 링크와 이 컴퓨터의 온라인 상태를 확인해 주세요.',
  'safeFetch.credentialsInAddress': '링크에서 사용자 이름과 비밀번호를 지워 주세요. 키는 헤더로 보내세요.',
  'safeFetch.dnsFailure': 'Stacki가 해당 웹사이트를 찾지 못했습니다. 링크에 오타가 없는지 확인해 주세요.',
  'safeFetch.httpStatus': '해당 웹사이트가 오류({status})로 응답했습니다.',
  'safeFetch.rateLimited': 'Stacki가 해당 웹사이트에 너무 자주 요청했습니다. 잠시 후 다시 시도해 주세요.',
  'safeFetch.timeout': '해당 웹사이트가 {seconds}초 안에 응답하지 않았습니다.',
  'safeFetch.tlsFailure': '해당 웹사이트의 보안 인증서를 확인할 수 없어 Stacki가 열지 않았습니다.',
  'safeFetch.tooLarge': '응답이 {size}보다 커서 Stacki가 읽을 수 있는 범위를 넘습니다.',
  'safeFetch.tooManyRedirects': '이 링크는 리디렉션이 너무 많습니다.',
} as const satisfies CatalogOf<MessageKey>;
