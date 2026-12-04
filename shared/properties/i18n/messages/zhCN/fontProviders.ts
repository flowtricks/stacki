// Simplified Chinese `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': '显示其字体',
  'fontProviders.adobe.notFound': 'Adobe Fonts 中没有使用此 ID 的已发布 Web 项目。请检查 ID，并在 fonts.adobe.com 上发布该项目。',
  'fontProviders.adobe.project': 'Web 项目 ID',
  'fontProviders.adobe.projectHelp':
    '在 fonts.adobe.com 上打开“我的 Adobe Fonts”，然后打开“Web 项目”。ID 是项目旁显示的简短代码。它不是密码：每个使用该项目的页面都会显示它。Stacki 从不索要你的 Adobe 密码。',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki 无法读取此提供方，因此保持原样。请在代码中更改。',
  'fontProviders.draft.package': '选择字体来自的软件包。',
  'fontProviders.draft.project': '输入你的 Adobe Fonts Web 项目的 ID。',
  'fontProviders.freeCommercial': '可免费商用',
  'fontProviders.fromProvider': '来自 {provider}',
  'fontProviders.package.add': '添加软件包…',
  'fontProviders.package.choose': '选择软件包',
  'fontProviders.package.chooseFamily': '选择字体',
  'fontProviders.package.family': '字体',
  'fontProviders.package.familyHelp': '软件包样式表中声明的字体。',
  'fontProviders.package.none': '此项目中还没有字体软件包。',
  'fontProviders.package.notInstalled': '已在 package.json 中，尚未安装',
  'fontProviders.package.package': '软件包',
  'fontProviders.package.packageHelp': '你的项目在 package.json 中列出的字体软件包。构建网站时，Astro 会从软件包中读取字体文件。',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': '可能不受支持',
  'fontProviders.support.missing': '此字体不包含 {name}，因此不会生效。',
  'fontProviders.support.remove': '移除 {name}',
  'fontProviders.support.unknown': '无法检查此字体支持的内容。',
} as const satisfies CatalogOf<MessageKey>;
