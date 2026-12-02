// Replace link…: a feed source pointed at another feed. The new link is read first (a feed, or a website's feeds in a
// Dropdown), then the files the change writes are shown as highlighted code (the config's address, and the saved
// copy of the posts when the source keeps one) before anything is written. One undo step.
import { useState } from 'react';
import type { SourcePlan } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import type { DiscoveredFeed } from '../../../../../shared/properties/cmsSources/feedSourceContract';
import { feedPreview, replaceFeedLink } from '../../../../ipc/feedSource';
import { sourcePlan } from '../../../../ipc/remoteSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { SearchIcon } from '../../../../ui/Icons';
import Popup from '../../../../ui/Popup';
import { refusalText } from '../addSource/AddSourceDialog';
import { ReviewChanges } from '../addSource/ReviewChanges';
import { recordSourceStep, useSourceUndo } from '../sourceUndo';
import { formatLabel } from './feedLabels';
import '../addSource/addSourceDialog.css';
import './feedStep.css';

type Found =
  | { readonly kind: 'none' }
  | { readonly kind: 'reading' }
  | { readonly kind: 'choices'; readonly feeds: readonly DiscoveredFeed[] }
  | { readonly kind: 'plan'; readonly url: string; readonly plan: Extract<SourcePlan, { kind: 'plan' }> | undefined };

export function ReplaceFeedDialog(props: { readonly projectPath: string; readonly collection: string; readonly url: string; readonly onClose: () => void }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const record = useSourceUndo();
  const [address, setAddress] = useState(props.url);
  const [found, setFound] = useState<Found>({ kind: 'none' });
  const [busy, setBusy] = useState(false);
  const planFor = async (url: string) => {
    setFound({ kind: 'plan', url, plan: undefined });
    const plan = await sourcePlan(props.projectPath, { kind: 'replace-feed', collection: props.collection, url });
    if (!plan.ok) {
      reportErrorToast(translateDescribed(plan));
      setFound({ kind: 'none' });
    } else if (plan.value.kind === 'refused') {
      reportErrorToast(refusalText(plan.value, translate));
      setFound({ kind: 'none' });
    } else {
      setFound({ kind: 'plan', url, plan: plan.value });
    }
  };
  const find = async (url: string) => {
    setFound({ kind: 'reading' });
    const preview = await feedPreview(props.projectPath, { url, idFrom: undefined });
    if (!preview.ok) {
      reportErrorToast(translateDescribed(preview));
      setFound({ kind: 'none' });
      return;
    }
    if (preview.value.kind === 'choices') {
      setFound({ kind: 'choices', feeds: preview.value.feeds });
      return;
    }
    await planFor(preview.value.url);
  };
  const replace = async (close: () => void) => {
    if (found.kind !== 'plan' || found.plan === undefined) {
      return;
    }
    setBusy(true);
    const replaced = await replaceFeedLink(props.projectPath, props.collection, found.url, found.plan.revision);
    setBusy(false);
    if (!replaced.ok) {
      reportErrorToast(translateDescribed(replaced));
      return;
    }
    recordSourceStep(record, {
      projectPath: props.projectPath,
      token: replaced.value.undo,
      label: 'cmsFeed.undo.replace',
      translate,
      translateDescribed,
      after: () => undefined,
    });
    close();
  };
  const title = translate('cmsFeed.replace.title');
  return (
    <Popup className="modal add-source-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header add-source-header">
            <h4>{title}</h4>
          </div>
          <div className="modal-body add-source-body feed-step">
            <form
              className="csv-field"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (address.trim() !== '') {
                  void find(address);
                }
              }}
            >
              <label className="csv-field-label" htmlFor="feed-replace-address">
                {translate('cmsFeed.step.address')}
              </label>
              <span className="csv-field-control">
                <input
                  id="feed-replace-address"
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={address}
                  placeholder={translate('cmsFeed.step.addressPlaceholder')}
                  onChange={(event) => setAddress(event.target.value)}
                />
                <button type="submit" disabled={address.trim() === '' || found.kind === 'reading'}>
                  <SearchIcon size={12} /> {translate('cmsFeed.step.find')}
                </button>
              </span>
            </form>
            {found.kind === 'choices' && (
              <div className="csv-field">
                <span className="csv-field-label">{translate('cmsFeed.step.chooseFeed')}</span>
                <Dropdown
                  ariaLabel={translate('cmsFeed.step.chooseFeed')}
                  value=""
                  options={found.feeds.map((feed) => ({
                    value: feed.url,
                    label: feed.title ?? feed.url,
                    description: feed.url,
                    hint: formatLabel(feed.format, translate),
                  }))}
                  optionLayout="stacked"
                  placeholder={translate('cmsFeed.step.chooseFeed')}
                  onChange={(url) => {
                    setAddress(url);
                    void find(url);
                  }}
                />
              </div>
            )}
            {(found.kind === 'plan' || found.kind === 'reading') && <ReviewChanges files={found.kind === 'plan' ? found.plan?.files : undefined} />}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('ui.cancel')}
            </button>
            <button type="button" className="primary" disabled={found.kind !== 'plan' || found.plan === undefined || busy} onClick={() => void replace(close)}>
              {translate('cmsFeed.replace.action')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
