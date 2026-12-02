// The "Blog or news feed (RSS)" kind's place in the CMS panel: its Add source step and its table header, through the
// one registration every web kind shares (web/registerWebSource.tsx). Called once from addSource/registeredSteps.ts.
import { openFeedInBrowser } from '../../../../ipc/feedSource';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { RemoveSourceDialog } from '../RemoveSourceDialog';
import type { WebSourceActions, WebSourceRemoveDialog } from '../web/WebSourceMenu';
import { registerWebSource } from '../web/registerWebSource';
import { FeedSourceStep } from './FeedSourceStep';
import { ReplaceFeedDialog } from './ReplaceFeedDialog';

const RemoveFeed: WebSourceRemoveDialog = (props) => {
  const translate = useTranslate();
  return (
    <RemoveSourceDialog
      projectPath={props.projectPath}
      collection={props.collection}
      label={props.collection}
      tip={translate('cmsFeed.remove.tip')}
      onRemoved={props.onClose}
      onClose={props.onClose}
    />
  );
};

export const FEED_ACTIONS: WebSourceActions = {
  kind: 'rss-feed',
  open: (url) => ({ label: 'cmsFeed.menu.open', url }),
  openInBrowser: openFeedInBrowser,
  change: { label: 'cmsFeed.menu.replace', Dialog: ReplaceFeedDialog },
  Remove: RemoveFeed,
};

export function registerFeedSource(): void {
  registerWebSource(FeedSourceStep, FEED_ACTIONS);
}
