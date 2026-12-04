// The dependency install on open, as the person sees it: no button. While packages install a toast says so, with
// Show output; when they are in, a short success toast (the preview and the panels that waited load by themselves);
// when the install fails, a toast with the reason, Show output and Try again. The window stays usable throughout.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { DependencyInstallState } from '../../../shared/ipc/dependencyInstall';
import { packageManagerLabel } from '../../../shared/properties/packageManager';
import { cleanError } from '../../lib/cleanError';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { LogBlock } from '../../ui/LogBlock';
import Popup from '../../ui/Popup';
import { dismissErrorToast, reportActionToast, reportErrorToast } from '../../ui/errorNotices';
import './dependencies.css';
import { ensureDependencies, readDependencyOutput, retryDependencies, subscribeDependencyState } from './dependencyBridge';

const OUTPUT_POLL_MS = 1000;
const OUTPUT_CHARS_SHOWN = 16_000;
const TOAST_KEY = 'dependency-install';

type Translate = ReturnType<typeof useTranslate>;

export function DependencyInstallHost({ projectPath }: { readonly projectPath: string | undefined }) {
  const translate = useTranslate();
  const [outputOpen, setOutputOpen] = useState(false);
  const toast = useRef<string | undefined>(undefined);
  const show = useCallback(
    (state: DependencyInstallState, path: string) => {
      if (toast.current !== undefined) {
        dismissErrorToast(toast.current);
        toast.current = undefined;
      }
      const output = { label: translate('packages.output.show'), run: () => setOutputOpen(true) };
      switch (state.kind) {
        case 'ready':
          return;
        case 'installing': {
          const key = state.need === 'outdated' ? 'packages.autoInstall.runningOutdated' : 'packages.autoInstall.running';
          toast.current = reportActionToast(translate(key, { manager: packageManagerLabel(state.manager) }), 'info', [output], { key: TOAST_KEY });
          return;
        }
        case 'installed':
          reportActionToast(translate('packages.autoInstall.done'), 'success', [], { key: TOAST_KEY });
          return;
        case 'failed': {
          const retry = {
            label: translate('packages.autoInstall.tryAgain'),
            run: async () => {
              show(await retryDependencies(path), path);
            },
          };
          toast.current = reportActionToast(failureMessage(state, translate), 'error', [output, retry], { key: TOAST_KEY });
          return;
        }
        default: {
          const exhaustive: never = state;
          return exhaustive;
        }
      }
    },
    [translate],
  );
  useEffect(() => {
    if (projectPath === undefined) {
      return undefined;
    }
    let active = true;
    const stop = subscribeDependencyState((notice) => {
      if (active && notice.projectPath === projectPath) {
        show(notice.state, projectPath);
      }
    });
    // Every open asks, View › Reload Stacki included: main checks node_modules as it is now.
    ensureDependencies(projectPath).then(
      (state) => {
        if (active) {
          show(state, projectPath);
        }
      },
      (error: unknown) => {
        if (active) {
          reportErrorToast(cleanError(error));
        }
      },
    );
    return () => {
      active = false;
      stop();
      if (toast.current !== undefined) {
        dismissErrorToast(toast.current);
        toast.current = undefined;
      }
    };
  }, [projectPath, show]);
  return <>{projectPath !== undefined && outputOpen && <DependencyOutputDialog projectPath={projectPath} onClose={() => setOutputOpen(false)} />}</>;
}

function failureMessage(state: Extract<DependencyInstallState, { kind: 'failed' }>, translate: Translate): string {
  switch (state.failure) {
    case 'offline':
      return translate('packages.autoInstall.offline');
    case 'manager-missing':
      return translate('packages.autoInstall.managerMissing', { manager: packageManagerLabel(state.manager) });
    case 'failed':
      return translate('packages.autoInstall.failed', { detail: state.detail });
    default: {
      const exhaustive: never = state.failure;
      return exhaustive;
    }
  }
}

// The install's output, read again each second while it runs, so the dialog follows it as a terminal would.
function DependencyOutputDialog({ projectPath, onClose }: { readonly projectPath: string; readonly onClose: () => void }) {
  const translate = useTranslate();
  const titleId = useId();
  const [output, setOutput] = useState<{ readonly log: string; readonly running: boolean }>({ log: '', running: true });
  useEffect(() => {
    let active = true;
    const read = (): void => {
      void readDependencyOutput(projectPath).then(
        (next) => {
          if (active) {
            setOutput(next);
          }
        },
        () => undefined,
      );
    };
    read();
    // While the dialog is open; a finished install's output reads the same each time.
    const timer = setInterval(read, OUTPUT_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [projectPath]);
  return (
    <Popup className="modal dependency-output-dialog" role="dialog" labelledBy={titleId} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header" id={titleId}>
            {translate('packages.autoInstall.outputTitle')}
          </div>
          <div className="modal-body" data-output="">
            <LogBlock
              text={output.log || translate('packages.autoInstall.outputEmpty')}
              charsMax={OUTPUT_CHARS_SHOWN}
              label={translate('packages.output.label')}
            />
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('packages.details.close')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
