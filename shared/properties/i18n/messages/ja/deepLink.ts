// Japanese `deepLink` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/deepLink';

export const messages = {
  'deepLink.copy.done': 'オープンリンクをコピーしました',
  'deepLink.copy.failed': 'Stackiはオープンリンクをコピーできませんでした。',
  'deepLink.copy.menu': 'オープンリンクをコピー',
  'deepLink.copy.none': 'このプロジェクトはGitHubなどのホストに接続されていないため、まだオープンリンクがありません。',
  'deepLink.dialog.branch': 'ブランチ',
  'deepLink.dialog.destination': '保存先',
  'deepLink.dialog.download.body': 'Stackiはこのプロジェクトを{destination}にダウンロードして開きます。',
  'deepLink.dialog.download.title': '{source}から{project}を開きますか？',
  'deepLink.dialog.downloading': 'ダウンロード中…',
  'deepLink.dialog.existing.body': 'このプロジェクトはすでに{path}にあります。ダウンロードは行われません。',
  'deepLink.dialog.existing.confirm': 'すでにあるプロジェクトを開く',
  'deepLink.dialog.existing.title': '{source}から{project}を開きますか？',
  'deepLink.dialog.folder.body': 'Stackiは{path}のプロジェクトを開きます。',
  'deepLink.dialog.folder.title': '{project}を開きますか？',
  'deepLink.dialog.open': '開く',
  'deepLink.dialog.subfolder': 'サイトのフォルダ',
  'deepLink.dialog.trust':
    'リンクからStackiにこのプロジェクトを開くよう求められました。プロジェクトを開くと、このコンピュータでサイトが起動し、プロジェクト自身のコードが実行されます。信頼できるプロジェクトだけを開いてください。',
  'deepLink.failure.accessDenied':
    'Stackiはこのプロジェクトをダウンロードできませんでした。アクセス権があることを確認してから、もう一度リンクを開いてください。',
  'deepLink.failure.branchMissing': 'このプロジェクトには、リンクにある名前のブランチがありません。',
  'deepLink.failure.destinationTaken': 'Stackiの準備中に、このプロジェクトと同じ名前のフォルダが現れました。もう一度リンクを開いてください。',
  'deepLink.failure.downloadFailed': 'Stackiはこのプロジェクトをダウンロードできませんでした。',
  'deepLink.failure.gitMissing': 'Stackiがプロジェクトをダウンロードするには、Gitが必要です。Gitをインストールしてから、もう一度リンクを開いてください。',
  'deepLink.failure.notProject': 'このリンクのフォルダは、Stackiで開けるプロジェクトではありません。',
  'deepLink.failure.offline': 'Stackiはこのプロジェクトの保存場所に接続できませんでした。接続を確認してから、もう一度リンクを開いてください。',
  'deepLink.failure.signIn': 'GitHubにサインイン',
  'deepLink.failure.signInNeeded':
    'Stackiはこのプロジェクトをダウンロードできませんでした。非公開の場合は、GitHubにサインインしてから、もう一度リンクを開いてください。',
  'deepLink.failure.signedIn': 'GitHubにサインインしました。もう一度リンクを開いて、プロジェクトをダウンロードしてください。',
  'deepLink.failure.subfolderMissing': 'プロジェクトはダウンロードされましたが、リンクで指定されたフォルダが見つかりません。',
  'deepLink.failure.timedOut': 'ダウンロードに時間がかかりすぎたため、停止しました。もう一度リンクを開いて、やり直してください。',
  'deepLink.menu.title': 'プロジェクトのオプション',
  'deepLink.notice.cooldown': 'このリンクをキャンセルしたばかりです。少し待ってからもう一度お試しください。',
  'deepLink.notice.credentials': 'このリンクにはパスワードまたはトークンが含まれているため、Stackiは使用しません。',
  'deepLink.notice.invalid': 'Stackiはこのリンクを開けません。Stackiのオープンリンクではありません。',
  'deepLink.notice.newerVersion': 'このリンクは、より新しいバージョンのStacki用に作られています。Stackiを更新してから、もう一度開いてください。',
  'deepLink.notice.noRoom': 'Stackiはこのプロジェクトをダウンロードする空いているフォルダ名を見つけられませんでした。',
  'deepLink.notice.notProject': 'このリンクのフォルダにAstroプロジェクトがありません。',
  'deepLink.notice.queued': '別のリンクが待機中です。Stackiは次にそのリンクについて確認します。',
  'deepLink.notice.remote': 'Stackiはこのリンクのアドレスからダウンロードできません。リンクに使えるのはhttpsまたはsshのアドレスだけです。',
  'deepLink.notice.replaced': '待機中だったリンクが、より新しいリンクに置き換えられました。',
  'deepLink.notice.tooLong': 'このリンクは長すぎて、Stackiで開けません。',
  'deepLink.notice.unknownHost':
    'Stackiは{host}のプロジェクトを開きません。リンクで開けるのは、GitHub、GitLab、Bitbucket、およびすでにプロジェクトの取得元になっている場所のプロジェクトです。',
  'deepLink.notice.unknownPart': 'このリンクは、このバージョンのStackiが知らない内容を求めているため、開かれませんでした。',
  'deepLink.page.missing': 'リンクにあるページはこのプロジェクトにないため、Stackiはホームページを開きました。',
} as const satisfies CatalogOf<MessageKey>;
