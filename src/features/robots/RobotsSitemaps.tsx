// The sitemap lines of robots.txt, each address changed where it stands, with the site's own sitemap offered in one
// click when it is not listed. Read only, each address is plain words.
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import { webAddress } from '../../../shared/properties/seo/seoValues';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CloseIcon, PlusIcon } from '../../ui/Icons';
import { SeoAddField, SeoCommitField } from '../../ui/seo/SeoAddField';
import { SeoSection } from '../../ui/seo/SeoFrame';

export function RobotsSitemaps(props: {
  readonly outline: RobotsOutline;
  readonly suggested: readonly string[];
  readonly readOnly: boolean;
  readonly onEdit: (edit: RobotsEdit) => void;
}) {
  const translate = useTranslate();
  const listed = new Set(props.outline.sitemaps.map((entry) => entry.url));
  const suggestion = props.suggested.find((url) => !listed.has(url));
  return (
    <SeoSection title={translate('seo.robots.sitemap')} help={translate('seo.robots.sitemapHelp')}>
      {props.outline.sitemaps.map((entry) =>
        props.readOnly ? (
          <div className="seo-card" key={entry.line}>
            <div className="seo-row">
              <span className="seo-row-name">
                <span className="seo-link">{entry.url}</span>
              </span>
            </div>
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
      {!props.readOnly && suggestion !== undefined && (
        <button type="button" className="seo-wide-button" title={suggestion} onClick={() => props.onEdit({ op: 'add-sitemap', url: suggestion })}>
          <PlusIcon size={12} />
          {translate('seo.robots.sitemap.add')}
        </button>
      )}
      {!props.readOnly && (suggestion === undefined || props.outline.sitemaps.length > 0) && (
        <SeoAddField
          label={translate('seo.robots.sitemap')}
          placeholder={translate('seo.robots.sitemap.placeholder')}
          buttonLabel={translate('seo.add')}
          invalid={translate('seo.input.address')}
          parse={webAddress}
          onAdd={(url) => props.onEdit({ op: 'add-sitemap', url })}
        />
      )}
    </SeoSection>
  );
}
