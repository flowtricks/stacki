// The sitemap lines of robots.txt. A Sitemap line is optional; it helps search engines find every page (the tip on
// the section's name). The host finds the site's own sitemap (the sitemap integration, a public/ file or an
// endpoint; SitemapDetection), so the section offers what fits:
// - found and not listed: one quiet suggested row, the exact line as code and Add (one review, one undo);
// - found and listed: the row carries a quiet "Detected" mark, and nothing is offered twice;
// - found, but every listed address is another: each row is marked (a tip says where the site's sitemap is) with
//   Replace beside it;
// - found with no `site` in astro.config: no address can be made, which a tip says, with a way to Site settings;
// - none: the address field stays, with "Create a sitemap", which opens the Sitemap screen (its own setup offers
//   the sitemap integration).
// Every address typed is checked as a full http or https address; a refused one is a toast. Read only, each
// address is plain words. The section's head links to the Sitemap screen wherever the host has one, so the file the
// line points at is one click away.
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import type { SitemapDetection } from '../../../shared/properties/seo/seoContract';
import { webAddress } from '../../../shared/properties/seo/seoValues';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { ChevronRightIcon, CloseIcon, PlusIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoAddField, SeoCommitField } from '../../ui/seo/SeoAddField';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { ROBOTS_HELP } from './robotsHelp';

/** What the section offers for the detected sitemap, worked out from the file's lines. Pure, so tests read it. */
export type SitemapOffer =
  | { readonly kind: 'none' }
  | { readonly kind: 'add'; readonly url: string }
  | { readonly kind: 'listed'; readonly url: string }
  | { readonly kind: 'mismatch'; readonly url: string }
  | { readonly kind: 'no-site' };

export function sitemapOffer(detection: SitemapDetection, listed: readonly string[]): SitemapOffer {
  if (detection.kind === 'none') {
    return { kind: 'none' };
  }
  const [url] = detection.addresses;
  if (url === undefined) {
    return { kind: 'no-site' };
  }
  const known = listed.find((each) => detection.addresses.includes(each));
  if (known !== undefined) {
    return { kind: 'listed', url: known };
  }
  return listed.length === 0 ? { kind: 'add', url } : { kind: 'mismatch', url };
}

export interface RobotsSitemapsProps {
  readonly outline: RobotsOutline;
  readonly detection: SitemapDetection;
  readonly readOnly: boolean;
  readonly onEdit: (edit: RobotsEdit) => void;
  /** Opens the Sitemap screen; undefined where the host has none. */
  readonly onOpenSitemap: (() => void) | undefined;
  /** Opens Site settings, where `site` is set; undefined where the host has none. */
  readonly onOpenSite: (() => void) | undefined;
}

function DetectedMark({ offer, url }: { readonly offer: SitemapOffer; readonly url: string }) {
  const translate = useTranslate();
  if (offer.kind === 'listed' && offer.url === url) {
    return (
      <TipAnchor text={translate('seo.robots.sitemap.detectedHelp')} className="robots-mark-tip">
        <span className="robots-mark" data-robots-sitemap-mark="detected" tabIndex={0}>
          {translate('seo.robots.sitemap.detected')}
        </span>
      </TipAnchor>
    );
  }
  if (offer.kind === 'mismatch') {
    return (
      <TipAnchor text={translate('seo.robots.sitemap.mismatchHelp', { url: offer.url })} className="robots-mark-tip">
        <span className="robots-mark robots-mark-warn" data-robots-sitemap-mark="mismatch" tabIndex={0}>
          {translate('seo.robots.sitemap.mismatch')}
        </span>
      </TipAnchor>
    );
  }
  return undefined;
}

export function RobotsSitemaps(props: RobotsSitemapsProps) {
  const translate = useTranslate();
  const listed = props.outline.sitemaps.map((entry) => entry.url);
  const offer = sitemapOffer(props.detection, listed);
  return (
    <SeoSection
      title={translate('seo.robots.sitemap')}
      help={translate(ROBOTS_HELP.sitemap.key)}
      action={
        props.onOpenSitemap === undefined ? undefined : (
          <button type="button" className="robots-text-button robots-sitemap-open" data-robots-sitemap-open onClick={props.onOpenSitemap}>
            {translate('seo.robots.sitemap.open')}
            <ChevronRightIcon size={11} />
          </button>
        )
      }
    >
      {props.outline.sitemaps.map((entry) =>
        props.readOnly ? (
          <div className="seo-row robots-sitemap-read" key={entry.line}>
            <span className="seo-row-name">
              <span className="seo-link seo-row-text">{entry.url}</span>
            </span>
            <DetectedMark offer={offer} url={entry.url} />
          </div>
        ) : (
          <div className="robots-rule" key={entry.line} data-robots-sitemap={entry.line}>
            <SeoCommitField
              label={translate('seo.robots.sitemap')}
              value={entry.url}
              invalid={translate('seo.input.address')}
              parse={webAddress}
              onCommit={(url) => props.onEdit({ op: 'set-sitemap', line: entry.line, url })}
            />
            <DetectedMark offer={offer} url={entry.url} />
            {offer.kind === 'mismatch' && (
              <button
                type="button"
                className="robots-text-button"
                data-robots-sitemap-replace
                onClick={() => props.onEdit({ op: 'set-sitemap', line: entry.line, url: offer.url })}
              >
                {translate('seo.robots.sitemap.replace')}
              </button>
            )}
            <button
              type="button"
              className="seo-icon-button"
              aria-label={translate('seo.remove', { name: entry.url })}
              onClick={() => props.onEdit({ op: 'remove-sitemap', line: entry.line })}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        ),
      )}
      {!props.readOnly && offer.kind === 'add' && (
        <div className="seo-notice robots-suggested" data-robots-sitemap-suggested>
          <CodeInline text={`Sitemap: ${offer.url}`} language="robots" className="robots-rule-code seo-notice-text" />
          <button type="button" className="robots-text-button" onClick={() => props.onEdit({ op: 'add-sitemap', url: offer.url })}>
            <PlusIcon size={12} />
            {translate('seo.robots.sitemap.add')}
          </button>
        </div>
      )}
      {!props.readOnly && offer.kind === 'no-site' && (
        <div className="seo-notice robots-suggested" data-robots-sitemap-no-site>
          <TipAnchor text={translate('seo.robots.sitemap.noSiteHelp')} className="robots-name-tip">
            <span className="seo-muted seo-notice-text" tabIndex={0}>
              {translate('seo.robots.sitemap.noSite')}
            </span>
          </TipAnchor>
          {props.onOpenSite !== undefined && (
            <button type="button" className="robots-text-button" onClick={props.onOpenSite}>
              {translate('seo.robots.sitemap.setSite')}
            </button>
          )}
        </div>
      )}
      {!props.readOnly && offer.kind !== 'add' && (
        <SeoAddField
          label={translate('seo.robots.sitemap')}
          placeholder={translate('seo.robots.sitemap.placeholder')}
          buttonLabel={translate('seo.add')}
          invalid={translate('seo.input.address')}
          parse={webAddress}
          onAdd={(url) => {
            // A Sitemap line already there is not written twice.
            if (!listed.includes(url)) {
              props.onEdit({ op: 'add-sitemap', url });
            }
          }}
        />
      )}
      {!props.readOnly && offer.kind === 'none' && props.onOpenSitemap !== undefined && (
        <TipAnchor text={translate('seo.robots.sitemap.createHelp')} className="robots-create-tip">
          <button type="button" className="robots-text-button" data-robots-sitemap-create onClick={props.onOpenSitemap}>
            <PlusIcon size={12} />
            {translate('seo.robots.sitemap.create')}
          </button>
        </TipAnchor>
      )}
    </SeoSection>
  );
}
