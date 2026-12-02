import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import GitPanelControls from '../../../vendor/stacki/src/features/git/GitPanelControls';
import { useCommitReminder, type CommitReminder, type GitProject } from '../../../vendor/stacki/src/features/git/useGitSession';
import { assert } from '../../../vendor/stacki/shared/core/assert';
import { err } from '../../../vendor/stacki/shared/core/result';
import { canStudioPanel } from '../roles/roleStore';
import { readGitInfo } from '../../../vendor/stacki/src/features/git/gitChipBridge';
import { useGitIncoming } from '../../../vendor/stacki/src/features/git/useGitIncoming';
import HistoryTimeline from '../../../vendor/stacki/src/features/history/HistoryTimeline';
import { HistorySection } from '../../../vendor/stacki/src/features/history/HistorySections';
import { historyFileLabel } from '../../../vendor/stacki/src/features/history/historyModel';
import { discardFileChanges, restoreFileFromCommit, type RestoreFileHost } from '../../../vendor/stacki/src/features/git/restoreFileFlow';
import { can } from '../../../vendor/stacki/shared/properties/projectRoles';
import { useTranslate } from '../../../vendor/stacki/src/lib/i18n/useTranslate';
import { useStudioRole } from '../roles/useEditorRole';
import { createPanelCache, usePanelData, type PanelData } from '../../../vendor/stacki/src/lib/usePanelData';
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
const listenToNothing = () => () => {};
const NOT_READ = 'Git status is not read for a role without the Git panel';

/** The project's git status and the reminder to commit, read once for the whole editor. */
export interface StudioGit {
  readonly state: PanelData<IpcResults['git:info']>;
  readonly refresh: () => Promise<void>;
  readonly reminder: CommitReminder;
}

const StudioGitContext = createContext<StudioGit | undefined>(undefined);

/** The editor's git status, or undefined outside the provider and for a role without the Git panel. */
export function useStudioGit(): StudioGit | undefined {
  return useContext(StudioGitContext);
}

/**
 * Reads the project's git status for the whole editor, as Desktop's window does, so the reminder's clock keeps running and
 * the rail's Git tab carries its dot while the Git panel is closed. Wrapping the editor means the status read after each
 * edit is the one the panel made while open; the check for new commits on GitHub stays in the panel. A role without the
 * Git panel never reads (the server refuses it): its read answers at once without asking, and nothing listens for edits.
 * The provider is always mounted, so a change of role never remounts the editor beneath it.
 */
export function StudioGitProvider({ project, children }: { readonly project: Project; readonly children: ReactNode }) {
  const allowed = canStudioPanel(useStudioRole(), 'history');
  const read = useCallback(() => (allowed ? readGitInfo('studio') : Promise.resolve(err(NOT_READ))), [allowed]);
  const { state, refresh } = usePanelData(cache, project.workspaceId ?? project.name, read, allowed ? subscribe : listenToNothing);
  const reminder = useCommitReminder(state.kind === 'ready' ? state.value : undefined, studioGitProject(project));
  return <StudioGitContext.Provider value={allowed ? { state, refresh, reminder } : undefined}>{children}</StudioGitContext.Provider>;
}

/** Studio's one project, as the git session and the reminder's kept start name it. */
function studioGitProject(project: Project): GitProject {
  return { path: 'studio', name: project.name };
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
  const git = useStudioGit();
  // The rail offers the panel only to a role that has it, and that role's editor reads git status.
  assert(git !== undefined, 'The Git panel opens inside StudioGitProvider, for a role with the Git panel');
  const { state, refresh, reminder } = git;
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
            project={studioGitProject(project)}
            reminder={reminder}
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
