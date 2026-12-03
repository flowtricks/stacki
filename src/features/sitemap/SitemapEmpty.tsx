// The one card the panel shows while there is no real sitemap to show: no list, no count and no preview, because
// anything worked out without a build would not be the sitemap search engines get (sitemapStatus.ts). One icon, a
// heading, one sentence, and the one way forward:
//
//   - build: a blue "Build sitemap" (Desktop);
//   - building: the same card with skeleton rows where the pages will land and the button busy, never a spinner;
//   - start-preview: a sitemap the site's own code serves, shown once the preview runs;
//   - desktop: hosted Studio cannot build; a '?' says building is in Stacki Desktop;
//   - nothing: neither a build nor the preview can show it here.
//
// A failed build is a toast once; its words stay in the warning mark's tip beside the button.
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { EmptyState } from '../../ui/EmptyState';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { SitemapHelp } from './SitemapHelp';
import { BuildAction, FailureMark } from './SitemapHeader';
import { SitemapIcon } from './SitemapStart';
import type { SitemapNext } from './sitemapStatus';

/** Rows of the skeleton drawn while the first build runs: about one panel's worth, never the real count. */
const BUILDING_ROWS = 4;

const WORDS: Readonly<Record<SitemapNext, { readonly title: MessageKey; readonly body: MessageKey }>> = {
  build: { title: 'sitemapPanel.empty.title', body: 'sitemapPanel.empty.build' },
  'start-preview': { title: 'sitemapPanel.empty.title', body: 'sitemapPanel.empty.preview' },
  desktop: { title: 'sitemapPanel.empty.title', body: 'sitemapPanel.empty.desktop' },
  nothing: { title: 'sitemapPanel.empty.title', body: 'sitemapPanel.empty.nothing' },
};

export function SitemapEmpty(props: {
  readonly next: SitemapNext;
  readonly building: boolean;
  readonly failure: string | undefined;
  readonly onBuild: (() => void) | undefined;
  readonly onStart: (() => void) | undefined;
}) {
  const translate = useTranslate();
  const { next, building } = props;
  if (building) {
    return (
      <div className="sitemap-empty" data-sitemap-empty="building">
        <EmptyState
          icon={<SitemapIcon size={18} />}
          title={translate('sitemapPanel.empty.buildingTitle')}
          description={translate('sitemapPanel.empty.building')}
          action={
            <div className="sitemap-empty-building">
              <div className="sitemap-empty-skeleton" aria-hidden="true" data-seo-skeleton-rows>
                <SkeletonRows count={BUILDING_ROWS} row={(width) => <Skeleton width={`${width}%`} height="10px" />} />
              </div>
              <BuildAction words={translate('sitemapPanel.build.first')} busy onBuild={undefined} icon={false} />
            </div>
          }
        />
      </div>
    );
  }
  const words = WORDS[next];
  return (
    <div className="sitemap-empty" data-sitemap-empty={next} data-seo-nothing>
      <EmptyState icon={<SitemapIcon size={18} />} title={translate(words.title)} description={translate(words.body)} action={<EmptyAction {...props} />} />
    </div>
  );
}

function EmptyAction(props: {
  readonly next: SitemapNext;
  readonly failure: string | undefined;
  readonly onBuild: (() => void) | undefined;
  readonly onStart: (() => void) | undefined;
}) {
  const translate = useTranslate();
  switch (props.next) {
    case 'build':
      return (
        <span className="sitemap-empty-action">
          <FailureMark failure={props.failure} />
          <BuildAction
            words={translate(props.failure === undefined ? 'sitemapPanel.build.first' : 'sitemapPanel.build.again')}
            busy={false}
            onBuild={props.onBuild}
            icon={false}
          />
        </span>
      );
    case 'start-preview':
      return (
        <button type="button" className="primary" data-seo-start onClick={props.onStart}>
          {translate('seo.generated.start')}
        </button>
      );
    case 'desktop':
      return (
        <span className="sitemap-empty-desktop" data-sitemap-desktop>
          {translate('sitemapPanel.empty.desktopNote')}
          <SitemapHelp text={translate('sitemapPanel.help.desktop')} topic="desktop" />
        </span>
      );
    case 'nothing':
      return undefined;
    default: {
      const exhaustive: never = props.next;
      return exhaustive;
    }
  }
}
