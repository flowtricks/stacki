import { useCallback, useMemo, useState } from 'react';
import GitPanelControls from '../../../vendor/stacki/src/features/git/GitPanelControls';
import { readGitInfo } from '../../../vendor/stacki/src/features/git/gitChipBridge';
import { useGitIncoming } from '../../../vendor/stacki/src/features/git/useGitIncoming';
import HistoryTimeline from '../../../vendor/stacki/src/features/history/HistoryTimeline';
import { HistorySection } from '../../../vendor/stacki/src/features/history/HistorySections';
import { historyFileLabel } from '../../../vendor/stacki/src/features/history/historyModel';
import { discardFileChanges, restoreFileFromCommit, type RestoreFileHost } from '../../../vendor/stacki/src/features/git/restoreFileFlow';
import { can } from '../../../vendor/stacki/shared/properties/projectRoles';
import { useTranslate } from '../../../vendor/stacki/src/lib/i18n/useTranslate';
import { useStudioRole } from '../roles/useEditorRole';
import { createPanelCache, usePanelData } from '../../../vendor/stacki/src/lib/usePanelData';
import { PanelReadStatus } from '../../../vendor/stacki/src/ui/PanelReadStatus';
import type { IpcResults } from '../../../vendor/stacki/shared/ipc/ipcResults';
import type { Project } from '../project/projectClient';

const cache = createPanelCache<IpcResults['git:info']>();
const noPreview = () => {};
function subscribe(refresh: () => void) {
  window.addEventListener('studio:project-changed', refresh);
  window.addEventListener('studio:source-updated', refresh);
  return () => {
    window.removeEventListener('studio:project-changed', refresh);
    window.removeEventListener('studio:source-updated', refresh);
  };
}
export function GitPanel({
  project,
  flushSave,
  refreshProject,
  report,
}: {
  readonly project: Project;
  readonly flushSave: () => Promise<unknown>;
  readonly refreshProject: () => Promise<unknown>;
  readonly report: (error: unknown) => void;
}) {
  const translate = useTranslate();
  const key = project.workspaceId ?? project.name;
  const [open, setOpen] = useState(true);
  const [notice, setNotice] = useState('');
  const read = useCallback(() => readGitInfo('studio'), []);
  const { state, refresh } = usePanelData(cache, key, read, subscribe);
  const info = state.kind === 'ready' ? state.value : undefined;
  const incoming = useGitIncoming('studio', info);
  const restore = useRestoreHost({ flushSave, refreshProject, refresh, report, setNotice });
  // An older version can hold code the project has since dropped: the server lets only a role that writes code bring one back.
  const role = useStudioRole();
  const restoresOlderVersions = can(role, 'code:edit') || can(role, 'component:edit');
  return (
    <div className="panel-section grow">
      <div className="panel-header">
        {/* i18n-ignore: Git is a product name. */}
        <h2>Git</h2>
      </div>
      <div className="panel-body history-body">
        <PanelReadStatus state={state} label={translate('history.timeline.label')} layout="history" retry={refresh} />
        {info && (
          <GitPanelControls
            info={info}
            refresh={refresh}
            busy={undefined}
            project={{ path: 'studio', name: project.name }}
            incoming={incoming.state}
            onPulled={() => incoming.record(0)}
            flushSave={flushSave}
            onDiscardFile={(path) => {
              // Discarding reports its own failures.
              void discardFileChanges(restore, { path });
            }}
            onWorktreeChanged={refreshProject}
            showToast={(message, kind) => (kind === 'error' ? report(message) : setNotice(message))}
          />
        )}
        {notice && (
          <p role="status" className="history-note">
            {notice}
          </p>
        )}
        {info?.isRepo && (
          <HistorySection title={translate('history.versionHistory')} open={open} onToggle={() => setOpen(!open)}>
            <HistoryTimeline
              projectPath={key}
              branch={info.branch}
              branches={info.branches}
              trunk={info.trunk ?? info.branch}
              head={info.head}
              userEmail={info.userEmail}
              previewRef={undefined}
              onExitPreview={noPreview}
              onRestoreFile={
                restoresOlderVersions
                  ? (commit, file) => {
                      // Restoring reports its own failures.
                      void restoreFileFromCommit(restore, {
                        commit,
                        path: file.path,
                        name: historyFileLabel(file, translate),
                        undo: 'final',
                      });
                    }
                  : undefined
              }
            />
          </HistorySection>
        )}
      </div>
    </div>
  );
}

/**
 * What the shared restore flow needs from Studio: the person's own pending edit is saved first (the server then reads the file
 * as they left it), and afterwards the project and the panel are read again. A notice is the panel's line, an error a toast.
 */
function useRestoreHost(parts: {
  readonly flushSave: () => Promise<unknown>;
  readonly refreshProject: () => Promise<unknown>;
  readonly refresh: () => void;
  readonly report: (error: unknown) => void;
  readonly setNotice: (message: string) => void;
}): RestoreFileHost {
  const translate = useTranslate();
  const { flushSave, refreshProject, refresh, report, setNotice } = parts;
  return useMemo(
    () => ({
      projectPath: 'studio',
      translate,
      showToast: (message, kind) => (kind === 'error' ? report(message) : setNotice(message)),
      prepare: flushSave,
      refresh: async () => {
        await refreshProject();
        refresh();
      },
    }),
    [translate, report, setNotice, flushSave, refreshProject, refresh],
  );
}
