// Simplified Chinese `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': '这不是完整的网址。请检查链接后重新粘贴。',
  'safeFetch.badContentType.other': '该链接返回的不是 Stacki 期望的数据类型。',
  'safeFetch.badContentType.webPage': '该链接打开的是网页，而不是数据文件。',
  'safeFetch.badHeader': '此链接的密钥包含无法发送的字符。请在设置中检查它的值。',
  'safeFetch.badRedirect': '该链接会把 Stacki 带到它不会跟随的地方。请改用最终地址。',
  'safeFetch.badResponse': '该网站返回了 Stacki 无法读取的响应。',
  'safeFetch.blockedAddress': '该链接指向这台电脑或私有网络，因此 Stacki 不会打开它。',
  'safeFetch.blockedPort': 'Stacki 只打开使用标准安全端口，或大于 1023 的端口的链接。',
  'safeFetch.blockedScheme': 'Stacki 只打开以 https:// 开头的安全链接。',
  'safeFetch.busy': 'Stacki 一次获取的内容太多了。请稍后再试。',
  'safeFetch.connectFailure': '无法连接到该网站。请检查链接，并确认这台电脑已联网。',
  'safeFetch.credentialsInAddress': '请从链接中删除用户名和密码。密钥请改用请求头发送。',
  'safeFetch.dnsFailure': 'Stacki 找不到该网站。请检查链接是否有拼写错误。',
  'safeFetch.httpStatus': '该网站返回了错误（{status}）。',
  'safeFetch.rateLimited': 'Stacki 请求该网站太频繁了。请稍后再试。',
  'safeFetch.timeout': '该网站在 {seconds} 秒内没有响应。',
  'safeFetch.tlsFailure': '无法验证该网站的安全证书，因此 Stacki 没有打开它。',
  'safeFetch.tooLarge': '该响应超过 {size}，超出了 Stacki 能读取的范围。',
  'safeFetch.tooManyRedirects': '该链接重定向的次数太多。',
} as const satisfies CatalogOf<MessageKey>;
