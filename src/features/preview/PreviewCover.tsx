// What stands over the canvas when the preview could not be brought back (previewSupervisor.ts): what happened and the
// button that tries again. While the supervisor restarts a server nothing covers the canvas: the page last drawn stays
// on show and the new one swaps in once it has painted (PreviewFrame.tsx keeps the old document until then). Never a
// placeholder shape, a spinner or a line of loading text over the frame (docs/ui-loading.md).
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import { RefreshIcon } from '../../ui/Icons';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { restartPreview, useSupervision } from './previewSupervisorBus';
import './previewCover.css';

export function PreviewCover() {
  const translate = useTranslate();
  const { state, failure } = useSupervision();
  switch (state.kind) {
    case 'ok':
    case 'restarting': {
      return undefined;
    }
    case 'stopped': {
      return (
        <div className="preview-cover" data-preview-cover="stopped">
          <EmptyState
            align="center"
            icon={<RefreshIcon size={18} />}
            title={translate('preview.stopped.title')}
            action={
              <div className="preview-cover-actions">
                <button type="button" className="primary" onClick={restartPreview}>
                  {translate('preview.stopped.restart')}
                </button>
                {failure !== undefined && (
                  <button type="button" className="ghost" onClick={() => reportErrorToast(failure)}>
                    {translate('preview.offline.diagnostics')}
                  </button>
                )}
              </div>
            }
          />
        </div>
      );
    }
    default: {
      const unreachable: never = state;
      return unreachable;
    }
  }
}
