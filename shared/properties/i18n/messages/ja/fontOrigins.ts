// Japanese `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'フォントを表示',
  'fontOrigins.adobe.notFound':
    'この ID で公開されている Adobe Fonts の Web プロジェクトはありません。ID を確認し、fonts.adobe.com でプロジェクトを公開してください。',
  'fontOrigins.adobe.project': 'Web プロジェクト ID',
  'fontOrigins.adobe.projectHelp':
    'fonts.adobe.com で「マイ Adobe Fonts」を開き、「Web プロジェクト」を開きます。ID はプロジェクトに表示される短いコードです。パスワードではありません。プロジェクトを使うページにはすべて表示されます。Stacki が Adobe のパスワードを求めることはありません。',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki はこのプロバイダーを読み取れないため、書かれたままにしておきます。コードで変更してください。',
  'fontOrigins.draft.package': 'フォントの提供元のパッケージを選んでください。',
  'fontOrigins.draft.project': 'Adobe Fonts の Web プロジェクトの ID を入力してください。',
  'fontOrigins.freeCommercial': '商用利用無料',
  'fontOrigins.fromProvider': '{provider} から',
  'fontOrigins.package.add': 'パッケージを追加…',
  'fontOrigins.package.choose': 'パッケージを選択',
  'fontOrigins.package.chooseFamily': 'フォントを選択',
  'fontOrigins.package.family': 'フォント',
  'fontOrigins.package.familyHelp': 'パッケージのスタイルシートで宣言されているフォントです。',
  'fontOrigins.package.none': 'このプロジェクトにはまだフォントパッケージがありません。',
  'fontOrigins.package.notInstalled': 'package.json にあり、未インストール',
  'fontOrigins.package.package': 'パッケージ',
  'fontOrigins.package.packageHelp':
    'プロジェクトの package.json に記載されているフォントパッケージです。サイトのビルド時に、Astro がパッケージからフォントのファイルを読み込みます。',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': '対応していない可能性あり',
  'fontOrigins.support.missing': '{name} はこのフォントに含まれていないため、効果はありません。',
  'fontOrigins.support.remove': '{name} を削除',
  'fontOrigins.support.unknown': 'このフォントが対応している内容を確認できませんでした。',
} as const satisfies CatalogOf<MessageKey>;
