// Which sentence a `stacki://` notice or failure puts in its toast. Pure, so every reason is held to a message by
// the compiler (the switches are exhaustive) and by a test.
import type { DeepLinkRejection } from '../../../shared/ipc/deepLink';
import type { DeepLinkFailure, DeepLinkNotice } from '../../../shared/ipc/deepLinkChannel';
import type { Translator } from '../../lib/i18n/localeContext';

export type ToastKind = 'success' | 'error' | 'info';

/** The toast for a notice: its words and whether it is an error or only news. */
export function noticeToast(notice: DeepLinkNotice, translate: Translator): { readonly message: string; readonly kind: ToastKind } {
  switch (notice.kind) {
    case 'rejected':
      return { message: translate(rejectionKey(notice.reason)), kind: 'error' };
    case 'unknownHost':
      return { message: translate('deepLink.notice.unknownHost', { host: notice.host }), kind: 'error' };
    case 'queued':
      return { message: translate('deepLink.notice.queued'), kind: 'info' };
    case 'replaced':
      return { message: translate('deepLink.notice.replaced'), kind: 'info' };
    case 'cooldown':
      return { message: translate('deepLink.notice.cooldown'), kind: 'info' };
    case 'notProject':
      return { message: translate('deepLink.notice.notProject'), kind: 'error' };
    case 'noRoom':
      return { message: translate('deepLink.notice.noRoom'), kind: 'error' };
    default: {
      const exhaustive: never = notice;
      return exhaustive;
    }
  }
}

type RejectionKey =
  | 'deepLink.notice.tooLong'
  | 'deepLink.notice.newerVersion'
  | 'deepLink.notice.unknownPart'
  | 'deepLink.notice.credentials'
  | 'deepLink.notice.remote'
  | 'deepLink.notice.invalid';

/** A refused link's sentence: the reasons a person can act on have their own, the rest say the link is not one Stacki reads. */
export function rejectionKey(reason: DeepLinkRejection): RejectionKey {
  switch (reason) {
    case 'tooLong':
      return 'deepLink.notice.tooLong';
    case 'unsupportedVersion':
      return 'deepLink.notice.newerVersion';
    case 'unknownParameter':
      return 'deepLink.notice.unknownPart';
    case 'credentialsInRemote':
      return 'deepLink.notice.credentials';
    case 'badRemote':
      return 'deepLink.notice.remote';
    case 'notStackiLink':
    case 'unknownAction':
    case 'badCharacters':
    case 'badEncoding':
    case 'tooManyParameters':
    case 'duplicateParameter':
    case 'emptyParameter':
    case 'missingProject':
    case 'repoAndFolder':
    case 'repoOnlyParameter':
    case 'badBranch':
    case 'badSubfolder':
    case 'badPage':
    case 'badFolder':
      return 'deepLink.notice.invalid';
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

type FailureKey = `deepLink.failure.${DeepLinkFailure}`;

/** The toast for an Open that did not open. */
export function failureKey(reason: DeepLinkFailure): FailureKey {
  switch (reason) {
    case 'signInNeeded':
      return 'deepLink.failure.signInNeeded';
    case 'accessDenied':
      return 'deepLink.failure.accessDenied';
    case 'offline':
      return 'deepLink.failure.offline';
    case 'branchMissing':
      return 'deepLink.failure.branchMissing';
    case 'subfolderMissing':
      return 'deepLink.failure.subfolderMissing';
    case 'destinationTaken':
      return 'deepLink.failure.destinationTaken';
    case 'timedOut':
      return 'deepLink.failure.timedOut';
    case 'gitMissing':
      return 'deepLink.failure.gitMissing';
    case 'notProject':
      return 'deepLink.failure.notProject';
    case 'downloadFailed':
      return 'deepLink.failure.downloadFailed';
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}
