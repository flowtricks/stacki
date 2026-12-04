// Japanese `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'フォントを表示',
  'fontProviders.adobe.notFound':
    'この ID で公開されている Adobe Fonts の Web プロジェクトはありません。ID を確認し、fonts.adobe.com でプロジェクトを公開してください。',
  'fontProviders.adobe.project': 'Web プロジェクト ID',
  'fontProviders.adobe.projectHelp':
    'fonts.adobe.com で「マイ Adobe Fonts」を開き、「Web プロジェクト」を開きます。ID はプロジェクトに表示される短いコードです。パスワードではありません。プロジェクトを使うページにはすべて表示されます。Stacki が Adobe のパスワードを求めることはありません。',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki はこのプロバイダーを読み取れないため、書かれたままにしておきます。コードで変更してください。',
  'fontProviders.draft.package': 'フォントの提供元のパッケージを選んでください。',
  'fontProviders.draft.project': 'Adobe Fonts の Web プロジェクトの ID を入力してください。',
  'fontProviders.freeCommercial': '商用利用無料',
  'fontProviders.fromProvider': '{provider} から',
  'fontProviders.package.add': 'パッケージを追加…',
  'fontProviders.package.choose': 'パッケージを選択',
  'fontProviders.package.chooseFamily': 'フォントを選択',
  'fontProviders.package.family': 'フォント',
  'fontProviders.package.familyHelp': 'パッケージのスタイルシートで宣言されているフォントです。',
  'fontProviders.package.none': 'このプロジェクトにはまだフォントパッケージがありません。',
  'fontProviders.package.notInstalled': 'package.json にあり、未インストール',
  'fontProviders.package.package': 'パッケージ',
  'fontProviders.package.packageHelp':
    'プロジェクトの package.json に記載されているフォントパッケージです。サイトのビルド時に、Astro がパッケージからフォントのファイルを読み込みます。',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': '対応していない可能性あり',
  'fontProviders.support.missing': '{name} はこのフォントに含まれていないため、効果はありません。',
  'fontProviders.support.remove': '{name} を削除',
  'fontProviders.support.unknown': 'このフォントが対応している内容を確認できませんでした。',
} as const satisfies CatalogOf<MessageKey>;
