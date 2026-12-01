// The sitemap editor (Settings > Sitemap): says how the site makes its sitemap, offers the controls that way
// supports, shows what the last build wrote, and keeps the source one `{}` away.
import type { SitemapState } from '../../../shared/properties/seo/seoContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorToast } from '../../ui/ErrorToast';
import { SeoCodeView } from '../../ui/seo/SeoCodeView';
import { SeoChip, SeoHeader, SeoSection, SeoSkeleton } from '../../ui/seo/SeoFrame';
import { madeByText } from '../../ui/seo/seoText';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { useSeoEditor } from '../../ui/seo/useSeoEditor';
import { GeneratedSitemap } from './GeneratedSitemap';
import type { SitemapContext } from './sitemapChanges';
import { SitemapIcon, SitemapStart } from './SitemapStart';
import { StaticSitemap } from './StaticSitemap';
import './sitemap.css';

const BUILD_ROWS_MAX = 200;

function LastBuild({ state }: { readonly state: SitemapState }) {
  const translate = useTranslate();
  const build = state.lastBuild;
  // A static file is its own list.
  if (build === undefined || state.view.kind === 'file') {
    return undefined;
  }
  return (
    <SeoSection
      title={translate('seo.sitemap.lastBuild')}
      help={translate('seo.sitemap.lastBuildHelp')}
      action={<span className="seo-muted">{translate('seo.sitemap.count', { count: build.total })}</span>}
    >
      <div className="seo-card seo-links" tabIndex={0} aria-label={translate('seo.sitemap.lastBuild')}>
        {build.urls.slice(0, BUILD_ROWS_MAX).map((url) => (
          <div className="seo-link" key={url}>
            {url}
          </div>
        ))}
        {build.total > BUILD_ROWS_MAX && <div className="seo-empty-line">{translate('seo.sitemap.more', { count: build.total - BUILD_ROWS_MAX })}</div>}
      </div>
    </SeoSection>
  );
}

function Body({ context }: { readonly context: SitemapContext }) {
  const translate = useTranslate();
  const view = context.state.view;
  switch (view.kind) {
    case 'integration':
      return <GeneratedSitemap context={context} view={view} />;
    case 'file':
      return <StaticSitemap context={context} view={view} />;
    case 'generated':
      return (
        <EmptyState
          icon={<SitemapIcon size={18} />}
          title={translate('seo.sitemap.generated.title')}
          {...(context.state.lastBuild === undefined ? { description: translate('seo.sitemap.generated.body') } : {})}
        />
      );
    case 'unreadable':
      return <EmptyState icon={<SitemapIcon size={18} />} title={translate('seo.error.unreadable')} />;
    case 'none':
      return <SitemapStart context={context} />;
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

export default function SitemapEditor({ host }: { readonly host: SeoHost }) {
  const translate = useTranslate();
  const editor = useSeoEditor(host, 'sitemap');
  const code = useCodeToggle();
  if (editor.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (editor.load.kind === 'failed') {
    return <ErrorToast message={translate('seo.loadFailed')} recovery={[{ label: translate('seo.retry'), run: editor.reload }]} />;
  }
  const state = editor.load.state;
  const codeAllowed = host.code && state.codeFiles.length > 0;
  return (
    <div className="seo sitemap-editor" data-seo-editor="sitemap" aria-busy={editor.busy}>
      <SeoHeader
        title={translate('seo.sitemap.title')}
        help={translate('seo.sitemap.help')}
        madeBy={madeByText(translate, state.sources[0])}
        notes={state.notes}
        chips={host.write ? undefined : <SeoChip label={translate('seo.readOnly')} help={translate('seo.error.needsCode')} />}
        code={codeAllowed ? code : undefined}
      />
      {code.on && codeAllowed ? (
        <SeoCodeView host={host} editor={editor} state={state} onDirtyChange={code.onDirtyChange} />
      ) : (
        <>
          <Body context={{ host, editor, state }} />
          <LastBuild state={state} />
        </>
      )}
    </div>
  );
}
