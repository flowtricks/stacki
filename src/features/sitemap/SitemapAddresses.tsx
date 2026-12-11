// A list of addresses typed by hand, with a field to add one.
import { useScrolledSlice } from '../../ui/growingSlice';
import type { ReactNode } from 'react';
import { webAddress } from '../../../shared/properties/seo/seoValues';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CloseIcon } from '../../ui/Icons';
import { SeoAddField } from '../../ui/seo/SeoAddField';
import { SeoSection } from '../../ui/seo/SeoFrame';

const ADDRESS_ROWS_BATCH = 200;

export function SitemapAddresses(props: {
  readonly title: string;
  readonly help?: string;
  readonly urls: readonly string[];
  /** `in-pages`: the addresses are rows of the page list, so this section is only the field to add one. */
  readonly listed?: 'here' | 'in-pages';
  /** Undefined: the list is shown and cannot be changed here. */
  readonly change: { readonly add: (url: string) => void; readonly remove: (url: string) => void } | undefined;
  readonly details?: (url: string) => ReactNode;
}) {
  const translate = useTranslate();
  const { change } = props;
  const { shown, more, sentinelRef } = useScrolledSlice(props.title, props.urls.length, ADDRESS_ROWS_BATCH);
  return (
    <SeoSection title={props.title} {...(props.help === undefined ? {} : { help: props.help })}>
      {props.urls.length === 0 && props.listed !== 'in-pages' && <div className="seo-empty-line">{translate('seo.sitemap.extra.empty')}</div>}
      {props.urls.slice(0, shown).map((url) => (
        <div className="seo-card" key={url}>
          <div className="seo-row">
            <span className="seo-row-name">
              <span className="seo-link">{url}</span>
            </span>
            {change !== undefined && (
              <button type="button" className="seo-icon-button" aria-label={translate('seo.remove', { name: url })} onClick={() => change.remove(url)}>
                <CloseIcon size={12} />
              </button>
            )}
          </div>
          {props.details?.(url)}
        </div>
      ))}
      {more && <div ref={sentinelRef} aria-hidden="true" />}
      {change !== undefined && (
        <SeoAddField
          label={props.title}
          placeholder={translate('seo.sitemap.extra.placeholder')}
          buttonLabel={translate('seo.add')}
          invalid={translate('seo.input.address')}
          parse={webAddress}
          onAdd={change.add}
        />
      )}
    </SeoSection>
  );
}
