import type { ReactNode } from 'react';
import type { IpcResults } from '../../../shared/ipc/ipcResults';
import type { HistoryCommit, HistoryCommitFile } from './historyBridge';

export type HistoryGitInfo = IpcResults['git:info'];

export interface HistoryPanelProps {
  readonly project: { readonly path: string } | undefined;
  readonly gitInfo: HistoryGitInfo | undefined;
  readonly controls: ReactNode;
  /** The header's own buttons (Desktop's "Copy open link" menu), drawn at its right edge. */
  readonly headerActions?: ReactNode;
  readonly previewRef: string | undefined;
  readonly onPreviewCommit: (commit: HistoryCommit) => void;
  readonly onExitPreview: () => void;
  readonly onRestoreFile: (commit: HistoryCommit, file: HistoryCommitFile) => void;
  readonly onRestoreProject: (commit: HistoryCommit) => void;
}
