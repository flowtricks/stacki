// Simplified Chinese `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': '为 Prettier 添加 Astro 支持',
  'formatting.astro.added': 'Prettier 现在可以格式化 .astro 文件。',
  'formatting.astro.adding': '正在为 Prettier 添加 Astro 支持…',
  'formatting.astro.copy': '复制这些行',
  'formatting.astro.failed': 'Stacki 无法为 Prettier 添加 Astro 支持。',
  'formatting.astro.failedDetail': 'Stacki 无法为 Prettier 添加 Astro 支持：{detail}',
  'formatting.astro.manualBody': '此 Prettier 配置以代码形式编写，因此由你自行修改。请将这些行添加进去，然后重新格式化。',
  'formatting.astro.manualTitle': '将这些行添加到 {file}',
  'formatting.choice.none': '无格式化工具',
  'formatting.choice.notInstalled': '此项目中未安装',
  'formatting.choice.project': '来自此项目',
  'formatting.choice.projectDetected': '来自此项目 ({formatter})',
  'formatting.choice.projectNothing': '来自此项目 (未找到)',
  'formatting.create.label': '格式化工具',
  'formatting.formatterFallback': '格式化工具',
  'formatting.reason.astroSupport': 'Prettier 需要其 Astro 插件才能格式化 .astro 文件。',
  'formatting.reason.notInstalled': '{formatter} 未安装在此项目中。请安装后重试。',
  'formatting.reason.other': '此项目使用 {formatter} 格式化，Stacki 暂时无法运行它。',
  'formatting.reason.setting': '此项目已在 设置 > 编辑器设置 中关闭格式化。',
  'formatting.settings.formatter.info': '使用此项目中安装的格式化工具及其自身设置来格式化代码。快捷键：{shortcut}。',
  'formatting.settings.formatter.label': '格式化工具',
  'formatting.settings.saveFailed': 'Stacki 无法保存格式化工具设置。',
  'formatting.settings.unreadable': '无法读取项目的格式化工具设置，因此使用默认值。在此处更改将替换它。',
} as const satisfies CatalogOf<MessageKey>;
