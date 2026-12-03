// The first posts of a feed as the site will have them: title, date and the start of the post's plain text. A post's
// HTML is never drawn (v1 keeps feeds as plain text), and no picture is loaded from the feed's site: the preview
// tells nobody that Stacki looked. Until the feed is read, skeleton rows hold the place; the box keeps its
// scrollbar's room, so nothing shifts when the posts arrive.
import type { FeedPreviewItem } from '../../../../../shared/properties/cmsSources/feedSourceContract';
import { useFormat, useTranslate } from '../../../../lib/i18n/useTranslate';
import { SkeletonRows } from '../../../../ui/Skeleton';

/** Rows shown while a feed is read: about what fits before the first posts arrive. */
const PREVIEW_SKELETON_ROWS = 4;

export function FeedPreviewList(props: { readonly items: readonly FeedPreviewItem[] | undefined; readonly label: string }) {
  const translate = useTranslate();
  const format = useFormat();
  if (props.items === undefined) {
    return (
      <div className="feed-preview" aria-busy="true">
        <SkeletonRows count={PREVIEW_SKELETON_ROWS} />
      </div>
    );
  }
  return (
    <ol className="feed-preview" aria-label={props.label}>
      {props.items.map((item) => {
        const time = item.published === undefined ? Number.NaN : Date.parse(item.published);
        const date = Number.isFinite(time) ? format.formatDate(time, { dateStyle: 'medium' }) : item.published;
        return (
          <li key={item.id} className="feed-preview-item">
            <span className="feed-preview-title">{item.title === '' ? item.id : item.title}</span>
            <span className="feed-preview-meta">
              {date !== undefined && <span>{date}</span>}
              <span className="feed-preview-address" data-tooltip={translate('cmsFeed.step.idFrom')}>
                /{item.id}
              </span>
            </span>
            {item.summary !== undefined && <span className="feed-preview-summary">{item.summary}</span>}
          </li>
        );
      })}
    </ol>
  );
}
