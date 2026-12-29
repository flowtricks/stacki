// What each git:* channel answers: status, branches, commits, merges, publishing and worktrees.
// Its own file because Studio shares the code that uses these channels: ipcResults.ts, the inventory of every
// channel, imports the types of Desktop-only features, and each one Studio vendored to read these counted against
// the number of files a Studio release may hold (studio/scripts/releaseBundle.ts).

import type { MessageRef } from '../core/i18n/messageReference';
import type { FileGitState } from './fileExplorer';
import type { NestedSitesChoice } from './astroCopy';
import type { CommitDiffResult } from './gitCommitDiff';
import type { CommitAvatarResult } from './commitAvatars';
import type {
  WireProjectFile,
  WireFileDescription,
  WireDeleteOutcome,
  WireGitInfo,
  WireCommitInfo,
  WireMergeOutcome,
  WireStatusFile,
  WireWorktreeInfo,
} from './ipcWire';

export interface GitResults {
  readonly 'git:allFiles': ReadonlyArray<
    WireProjectFile &
      WireFileDescription & {
        readonly from: undefined | string;
      }
  >;
  readonly 'git:checkout':
    | {
        readonly ok: false;
        readonly blocked: true;
        readonly from: string;
        readonly branch: string;
        readonly files: ReadonlyArray<string>;
      }
    | {
        readonly restored: boolean;
        readonly error?: never;
        readonly parkedFrom: undefined | string;
        readonly ok: true;
        readonly from: string;
        readonly parked: boolean;
      }
    | {
        readonly restored: boolean;
        readonly error: string;
        readonly errorRef?: MessageRef | undefined;
        readonly parkedFrom: undefined | string;
        readonly ok: true;
        readonly from: string;
        readonly parked: boolean;
      };
  readonly 'git:commit': {
    readonly ok: true;
    readonly files: undefined | number;
  };
  readonly 'git:deleteBranch': WireDeleteOutcome;
  readonly 'git:ghStatus':
    | {
        readonly installed: false;
        readonly authed: false;
        readonly user?: never;
      }
    | {
        readonly installed: true;
        readonly authed: true;
        readonly user: undefined | string;
      }
    | {
        readonly installed: true;
        readonly authed: false;
        readonly user?: never;
      };
  readonly 'git:info':
    | WireGitInfo
    | {
        readonly isRepo: false;
      };
  readonly 'git:init': {
    readonly ok: true;
  };
  readonly 'git:log': {
    readonly commits: ReadonlyArray<WireCommitInfo>;
    readonly atEnd: boolean;
  };
  readonly 'git:commitDiff': CommitDiffResult;
  readonly 'git:avatars': CommitAvatarResult;
  readonly 'git:merge': WireMergeOutcome;
  readonly 'git:park': {
    readonly ok: true;
    readonly parked: boolean;
    readonly branch: undefined | string;
  };
  readonly 'git:repositories': readonly string[];
  readonly 'git:clone':
    | { readonly canceled: true }
    | { readonly canceled: false; readonly error: string; readonly errorRef?: MessageRef | undefined }
    | { readonly canceled: false; readonly projectPath: string }
    | { readonly canceled: false; readonly nested: NestedSitesChoice };
  readonly 'git:connect': GitResults['git:publish'];
  readonly 'git:publish': {
    readonly ok: true;
    readonly url: undefined | string;
    readonly output: string;
  };
  readonly 'git:push': {
    readonly ok: true;
  };
  readonly 'git:pull': WireMergeOutcome;
  readonly 'git:incoming': number;
  readonly 'git:resolveMerge': WireMergeOutcome;
  readonly 'git:restoreFile': {
    readonly ok: boolean;
    readonly missing?: boolean;
    readonly message?: string;
    readonly messageRef?: MessageRef | undefined;
  };
  readonly 'git:restoreProject': {
    readonly ok: boolean;
    readonly parked: boolean;
  };
  readonly 'git:status': ReadonlyArray<
    WireStatusFile &
      WireFileDescription & {
        readonly from: undefined | string;
        /** Absent from Studio, whose lists derive it from the letter (features/git/CommitFilePicker.tsx). */
        readonly state?: FileGitState | undefined;
      }
  >;
  readonly 'git:unpark':
    | {
        readonly restored: boolean;
        readonly error?: never;
      }
    | {
        readonly restored: boolean;
        readonly error: string;
        readonly errorRef?: MessageRef | undefined;
      };
  readonly 'git:worktrees': ReadonlyArray<WireWorktreeInfo>;
}
