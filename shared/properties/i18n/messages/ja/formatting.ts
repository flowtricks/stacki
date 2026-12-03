// Japanese `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Prettier に Astro サポートを追加',
  'formatting.astro.added': 'Prettier で .astro ファイルをフォーマットできるようになりました。',
  'formatting.astro.adding': 'Prettier に Astro サポートを追加中…',
  'formatting.astro.copy': '行をコピー',
  'formatting.astro.failed': 'Stacki は Prettier に Astro サポートを追加できませんでした。',
  'formatting.astro.failedDetail': 'Stacki は Prettier に Astro サポートを追加できませんでした: {detail}',
  'formatting.astro.manualBody':
    'この Prettier の設定はコードとして書かれているため、Stacki は変更しません。これらの行を追加してから、もう一度フォーマットしてください。',
  'formatting.astro.manualTitle': 'これらの行を {file} に追加してください',
  'formatting.choice.none': 'フォーマッターなし',
  'formatting.choice.notInstalled': 'このプロジェクトにはインストールされていません',
  'formatting.choice.project': 'このプロジェクトのもの',
  'formatting.choice.projectDetected': 'このプロジェクトのもの ({formatter})',
  'formatting.choice.projectNothing': 'このプロジェクトのもの (見つかりません)',
  'formatting.create.label': 'フォーマッター',
  'formatting.formatterFallback': 'フォーマッター',
  'formatting.reason.astroSupport': 'Prettier で .astro ファイルをフォーマットするには Astro プラグインが必要です。',
  'formatting.reason.notInstalled': '{formatter} はこのプロジェクトにインストールされていません。インストールしてからもう一度お試しください。',
  'formatting.reason.other': 'このプロジェクトは {formatter} でフォーマットしますが、Stacki はまだ実行できません。',
  'formatting.reason.setting': 'このプロジェクトでは、設定 > エディタの設定でフォーマットがオフになっています。',
  'formatting.settings.formatter.info': 'このプロジェクトにインストールされたフォーマッターの設定でコードをフォーマットします。ショートカット: {shortcut}。',
  'formatting.settings.formatter.label': 'フォーマッター',
  'formatting.settings.saveFailed': 'Stacki はフォーマッターの設定を保存できませんでした。',
  'formatting.settings.unreadable': 'プロジェクトのフォーマッター設定を読み取れなかったため、既定値を使用しています。ここで変更すると置き換えられます。',
} as const satisfies CatalogOf<MessageKey>;
