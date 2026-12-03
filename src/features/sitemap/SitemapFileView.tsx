// "View sitemap.xml" for a sitemap made by code (@astrojs/sitemap, an endpoint): its files exactly as the build or
// the preview wrote them, highlighted, in a dialog, through the shared GeneratedFileView
// (src/ui/seo/GeneratedFileView.tsx). Only a real result is ever shown: the one the panel shows. The panel offers
// this only once there is one, so the view's own "build first" state is a fallback, never a made-up file.
import type { GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import Popup from '../../ui/Popup';
import { GeneratedFileView } from '../../ui/seo/GeneratedFileView';
import type { GeneratedView } from '../../ui/seo/useGenerated';

export function SitemapFileDialog({
  result,
  generated,
  onOpenFile,
  onClose,
}: {
  readonly result: GeneratedResult;
  readonly generated: GeneratedView;
  readonly onOpenFile: ((path: string) => void) | undefined;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const title = translate('sitemapPanel.file.title', { name: result.files[0]?.path ?? 'sitemap.xml' });
  return (
    <Popup className="modal sitemap-dialog sitemap-file-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body sitemap-dialog-body" data-sitemap-file-dialog>
            <GeneratedFileView
              result={result}
              target="sitemap"
              canBuild={false}
              building={generated.building}
              onBuild={undefined}
              onOpenFile={onOpenFile}
              labels={{
                title: translate('seo.sitemap.file.view'),
                fileChoice: translate('seo.sitemap.file.choice'),
                copy: translate('seo.sitemap.file.copy'),
                copied: translate('seo.sitemap.file.copied'),
                copyFailed: translate('seo.sitemap.file.copyFailed'),
                size: (bytes) => format.formatBytes(bytes),
                showingFirst: (shownLines, total) => translate('seo.sitemap.file.showingFirst', { shown: shownLines, total }),
                openFile: translate('seo.sitemap.file.open'),
                buildFirst: translate('seo.sitemap.file.buildFirst'),
                noBuild: translate('seo.sitemap.file.noBuild'),
                building: translate('seo.sitemap.file.building'),
              }}
            />
          </div>
          <div className="modal-footer">
            <button type="button" className="primary" onClick={close}>
              {translate('sitemapPanel.dialog.done')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
