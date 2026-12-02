// The Add source dialog's step for a blog or news feed (RSS or Atom). The person pastes a feed's address or a
// website's; the host reads it through safeFetch (Desktop only) and answers with the feed's first posts, or with the
// feeds the website names, offered in a Dropdown. Then: where page addresses come from (the suggestion marked), how
// many posts to keep, whether a copy is saved in the site, and the collection's name. The step hands the dialog a
// spec to plan and review; nothing is written here. Every refusal is a toast; every explanation a tooltip.
import { useEffect, useRef, useState } from 'react';
import type { FeedIdSource } from '../../../../../shared/properties/dataSources/feed/feedRead';
import { addFeedSource, feedPreview } from '../../../../ipc/feedSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { SearchIcon } from '../../../../ui/Icons';
import { SwitchRow } from '../../../../ui/Switch';
import TipAnchor from '../../../../ui/TipAnchor';
import type { KindStepProps } from '../addSource/sourceSteps';
import { StepFooter } from '../addSource/StepFooter';
import { CollectionNameField } from '../csv/CsvFileOptions';
import { FeedPreviewList } from './FeedPreviewList';
import { formatLabel, idSourceOptions } from './feedLabels';
import { collectionNameOf, FEED_STEP_START, ITEMS_CHOICES, nameShown, restoredState, specOf, type FeedStepState } from './feedStepModel';
import './feedStep.css';

export function FeedSourceStep(props: KindStepProps) {
  const translate = useTranslate();
  const request = props.previous?.request;
  const [state, setState] = useState<FeedStepState>(() => (request?.kind === 'add-feed' ? restoredState(request.spec) : FEED_STEP_START));
  const lookUp = useFeedLookup(props.projectPath, setState);
  // Back from the review: the feed is read again, so the preview shows what the plan will use.
  useEffect(() => {
    if (request?.kind === 'add-feed') {
      lookUp(request.spec.url, request.spec.idFrom);
    }
    // One read when the step opens from the review.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per open
  }, []);
  const spec = specOf(state);
  const { lookup } = state;
  const preview = lookup.kind === 'feed' ? lookup.preview : undefined;
  return (
    <>
      <div className="modal-body add-source-body feed-step">
        <form
          className="csv-field"
          // A bare website name ("example.com") is welcome: the host adds https://. No native validation bubble.
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (state.address.trim() !== '') {
              lookUp(state.address, undefined);
            }
          }}
        >
          <label className="csv-field-label" htmlFor="feed-step-address">
            {translate('cmsFeed.step.address')}
          </label>
          <span className="csv-field-control">
            <input
              id="feed-step-address"
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={state.address}
              placeholder={translate('cmsFeed.step.addressPlaceholder')}
              onChange={(event) => setState({ ...state, address: event.target.value })}
            />
            <button type="submit" disabled={state.address.trim() === '' || lookup.kind === 'loading'}>
              <SearchIcon size={12} /> {translate('cmsFeed.step.find')}
            </button>
          </span>
        </form>
        {lookup.kind === 'choices' && (
          <TipAnchor text={translate('cmsFeed.step.chooseTip', { count: lookup.feeds.length })} className="csv-field">
            <span className="csv-field-label">{translate('cmsFeed.step.chooseFeed')}</span>
            <Dropdown
              ariaLabel={translate('cmsFeed.step.chooseFeed')}
              value={lookup.chosen ?? ''}
              options={lookup.feeds.map((feed) => ({
                value: feed.url,
                label: feed.title ?? feed.url,
                description: feed.url,
                hint: formatLabel(feed.format, translate),
              }))}
              optionLayout="stacked"
              placeholder={translate('cmsFeed.step.chooseFeed')}
              onChange={(url) => {
                setState({ ...state, address: url, lookup: { ...lookup, chosen: url } });
                lookUp(url, undefined);
              }}
            />
          </TipAnchor>
        )}
        {(lookup.kind === 'feed' || lookup.kind === 'loading') && (
          <>
            <div className="csv-options feed-options">
              <div className="csv-field">
                <span className="csv-field-label">{translate('cmsFeed.step.idFrom')}</span>
                <Dropdown
                  ariaLabel={translate('cmsFeed.step.idFrom')}
                  value={preview?.idFrom ?? 'link'}
                  options={idSourceOptions(preview?.idSuggestion, translate)}
                  disabled={preview === undefined}
                  onChange={(idFrom: FeedIdSource) => {
                    if (preview !== undefined) {
                      setState({ ...state, idFrom });
                      lookUp(preview.url, idFrom);
                    }
                  }}
                />
              </div>
              <TipAnchor text={translate('cmsFeed.step.itemsMaxTip')} className="csv-field">
                <span className="csv-field-label">{translate('cmsFeed.step.itemsMax')}</span>
                <Dropdown
                  ariaLabel={translate('cmsFeed.step.itemsMax')}
                  value={state.itemsMax}
                  options={ITEMS_CHOICES.map((count) => ({ value: count, label: String(count) }))}
                  onChange={(itemsMax: number) => setState({ ...state, itemsMax })}
                />
              </TipAnchor>
            </div>
            <TipAnchor text={translate('cmsFeed.step.snapshotTip')} className="feed-snapshot">
              <SwitchRow
                label={translate('cmsFeed.step.snapshot')}
                checked={state.snapshot === 'committed'}
                onToggle={() => setState({ ...state, snapshot: state.snapshot === 'committed' ? 'none' : 'committed' })}
              />
            </TipAnchor>
            <CollectionNameField
              value={nameShown(state)}
              invalid={preview !== undefined && collectionNameOf(nameShown(state)) === undefined}
              onChange={(name) => setState({ ...state, name })}
            />
            <div className="feed-preview-head">
              <TipAnchor text={translate('cmsFeed.step.plainTextTip')}>
                <span className="feed-preview-heading">
                  {preview === undefined ? ' ' : translate('cmsFeed.step.preview', { title: preview.title || preview.url })}
                </span>
              </TipAnchor>
              {preview !== undefined && (
                <span className="feed-preview-count">
                  {formatLabel(preview.format, translate)} · {translate('cmsFeed.step.postCount', { count: preview.itemCount })}
                </span>
              )}
            </div>
            <FeedPreviewList items={preview?.items.slice(0, state.itemsMax)} label={translate('cmsFeed.step.preview', { title: preview?.title ?? '' })} />
          </>
        )}
      </div>
      <StepFooter
        primary={{
          label: translate('cmsSources.dialog.review'),
          disabled: spec === undefined,
          onClick: () => {
            if (spec !== undefined) {
              props.onReady({
                request: { kind: 'add-feed', spec },
                collection: spec.collection,
                add: (revision) => addFeedSource(props.projectPath, spec, revision),
              });
            }
          },
        }}
      />
    </>
  );
}

// Reads a link on the host. The latest lookup wins: an answer to an older one is dropped. A refusal is a toast and
// the step goes back to what it showed before.
function useFeedLookup(projectPath: string, setState: (update: (current: FeedStepState) => FeedStepState) => void) {
  const translateDescribed = useTranslateDescribed();
  const latest = useRef(0);
  return (url: string, idFrom: FeedIdSource | undefined) => {
    latest.current += 1;
    const ticket = latest.current;
    let before: FeedStepState['lookup'] = { kind: 'none' };
    setState((current) => {
      before = current.lookup.kind === 'loading' ? { kind: 'none' } : current.lookup;
      return { ...current, lookup: { kind: 'loading', url } };
    });
    void feedPreview(projectPath, { url, idFrom }).then((result) => {
      if (ticket !== latest.current) {
        return;
      }
      if (!result.ok) {
        reportErrorToast(translateDescribed(result));
        setState((current) => ({ ...current, lookup: before }));
        return;
      }
      const answer = result.value;
      setState((current) =>
        answer.kind === 'feed'
          ? { ...current, lookup: { kind: 'feed', preview: answer }, idFrom: answer.idFrom }
          : { ...current, lookup: { kind: 'choices', feeds: answer.feeds, chosen: undefined } },
      );
    });
  };
}
