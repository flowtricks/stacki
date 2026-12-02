// Simplified Chinese `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': '最大的表单或操作请求',
  'configServer.actionBodySizeHelp': '表单或操作可发送给按请求生成的页面的最大数据量，单位为字节。默认是 1 MB。',
  'configServer.allowedDomains': '允许的转发主机',
  'configServer.allowedDomainsHelp': '站点前面的代理转发请求时可以指明的主机。以代码编写。',
  'configServer.allowedHosts': '允许的预览地址',
  'configServer.allowedHostsHelp': '预览可通过哪些其他名称打开，例如 mysite.test。当隧道或代理转发到预览时需要设置。',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': '添加一项策略，告诉浏览器哪些脚本和样式可以运行。详细策略以代码编写。',
  'configServer.envSchemaHelp': '你的站点所需的环境变量，按名称列出。它们的类型和值保留在代码和 .env 文件中。',
  'configServer.headers': '预览标头',
  'configServer.headersHelp': '预览随每个页面发送的额外 HTTP 标头。以代码编写。',
  'configServer.islandBodySize': '最大的服务器岛屿请求',
  'configServer.islandBodySizeHelp': '服务器岛屿可返回的最大数据量，单位为字节。默认是 1 MB。',
  'configServer.open': '打开浏览器标签页',
  'configServer.openHelp': 'Astro 自带的服务器启动时打开你的浏览器。Stacki 的预览不需要这个。',
  'configServer.toolbarPlacement': '工具栏位置',
  'configServer.toolbarPlacement.center': '底部居中',
  'configServer.toolbarPlacement.left': '左下角',
  'configServer.toolbarPlacement.right': '右下角',
  'configServer.toolbarPlacementHelp': 'Astro 的工具栏在预览中的位置。',
  'configServer.validateSecrets': '启动时检查密钥',
  'configServer.validateSecretsHelp': '站点启动时就检查机密变量是否存在，而不是等到页面用到时才检查。',
} as const satisfies CatalogOf<MessageKey>;
