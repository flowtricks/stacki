// Simplified Chinese `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools 工作区',
  'configExperimental.chromeDevtoolsHelp': '预览时，让 Chrome 开发者工具把修改直接保存到你的项目文件。',
  'configExperimental.clientPrerender': '预渲染链接的页面',
  'configExperimental.clientPrerenderHelp': '受支持的浏览器会提前完整加载已预取的页面，因此能立即打开。与“预取”配合使用。',
  'configExperimental.collectionStorage': '内容存储文件',
  'configExperimental.collectionStorage.chunked': '分成多个部分',
  'configExperimental.collectionStorage.single': '单个文件',
  'configExperimental.collectionStorageHelp': '把很大的内容存储拆成较小的文件，适用于限制文件大小的主机。',
  'configExperimental.contentIntellisense': '内容编辑器提示',
  'configExperimental.contentIntellisenseHelp': '编写 Markdown 等内容文件时，代码编辑器会提示字段。',
  'configExperimental.incrementalBuild': '增量构建',
  'configExperimental.incrementalBuildHelp': '跳过自上次构建以来数据和代码都没有变化的页面。',
  'configExperimental.legacyCollections': '旧版内容集合',
  'configExperimental.legacyCollectionsHelp': '在你迁移期间，让为 Astro 4 编写的内容集合继续可用。',
  'configExperimental.parallelPrerender': '多核构建',
  'configExperimental.parallelPrerenderHelp': '同时在多个 CPU 核心上构建页面。大型站点更快，但占用更多内存。',
  'configExperimental.redirectPage': '自定义重定向页面',
  'configExperimental.redirectPageHelp': '重定向生成的页面使用你自己的 src/pages/3xx.astro。',
  'configExperimental.svgOptimizer': 'SVG 优化器',
  'configExperimental.svgOptimizerHelp': '构建站点时让 SVG 文件更小。以代码编写。',
} as const satisfies CatalogOf<MessageKey>;
