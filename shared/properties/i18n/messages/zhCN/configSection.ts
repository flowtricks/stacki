// Simplified Chinese `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': '关闭',
  'configSection.done': '完成',
  'configSection.inSection': '在 {section} 中',
  'configSection.more': '更多选项',
  'configSection.pending': {
    other: '{count} 项更改待查看',
  },
  'configSection.reset': '重置此部分',
  'configSection.resetHelp': '将此处设置的每个选项恢复为 Astro 的默认值。保存前你可以先查看这些更改。',
  'configSection.summary.code': '{label} 已在代码中设置',
  'configSection.summary.default': '默认',
  'configSection.summary.entries': {
    other: '{label}：{count} 项',
  },
  'configSection.summary.imageDomains': {
    other: '来自 {count} 个站点的远程图片',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    other: '{count} 种语言',
  },
  'configSection.summary.more': '另外 {count} 项',
  'configSection.summary.off': '{label}已关闭',
  'configSection.summary.on': '{label}已开启',
  'configSection.summary.value': '{label}：{value}',
  'configSection.tooMany': '更改数量超过一次保存所能容纳的上限。请先对其中一部分点击“完成”，再处理其余部分。',
} as const satisfies CatalogOf<MessageKey>;
