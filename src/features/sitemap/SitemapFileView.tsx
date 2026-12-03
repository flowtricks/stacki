// "View file" for a sitemap made by code (@astrojs/sitemap, an endpoint): its files exactly as the build wrote them,
// through the shared GeneratedFileView (src/ui/seo/GeneratedFileView.tsx). The result shown is the one the pill
// shows when it is a result; with the editor's own list shown instead, the newest build there is (a build this
// session made, else the output folder's last one). With none, the view offers the one honest way to see the file:
// the same Build the header offers. A rebuild replaces the reply, so the view follows it.
import type { GeneratedReply, GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { CodeIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
// Beside the header's `{}`, so it wears the `{}`'s box: one size, fill and hover for the row's icon buttons.
import { CODE_BRACE_BOX_CLASS, CODE_BRACE_ICON_PX } from '../../ui/CodeBraceButton';
import { GeneratedFileView } from '../../ui/seo/GeneratedFileView';
import type { GeneratedView } from '../../ui/seo/useGenerated';

/** The result whose files are shown: what is shown when it is a result, else the newest build. */
export function fileResult(reply: GeneratedReply | undefined, shown: GeneratedResult | undefined): GeneratedResult | undefined {
  if (shown !== undefined) {
    return shown;
  }
  return reply?.result ?? reply?.lastBuild;
}

export function ViewFileToggle({ on, onToggle }: { readonly on: boolean; readonly onToggle: () => void }) {
  const translate = useTranslate();
  const label = translate(on ? 'seo.sitemap.file.back' : 'seo.sitemap.file.view');
  return (
    <TipAnchor text={on ? label : `${label}. ${translate('seo.sitemap.file.viewHelp')}`}>
      <button
        type="button"
        className={on ? `${CODE_BRACE_BOX_CLASS} on` : CODE_BRACE_BOX_CLASS}
        aria-pressed={on}
        aria-label={label}
        data-sitemap-view-file
        onClick={onToggle}
      >
        <CodeIcon size={CODE_BRACE_ICON_PX} />
      </button>
    </TipAnchor>
  );
}

export function SitemapFileView({
  reply,
  shown,
  generated,
}: {
  readonly reply: GeneratedReply | undefined;
  readonly shown: GeneratedResult | undefined;
  readonly generated: GeneratedView;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const build = generated.build;
  return (
    <GeneratedFileView
      result={fileResult(reply, shown)}
      target="sitemap"
      canBuild={reply?.buildable === true && build !== undefined}
      building={generated.building}
      onBuild={build}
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
  );
}
