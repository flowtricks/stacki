// "Copy open link" in the Git panel's header: the `stacki://open?…` link for the project as it is now (its remote, its
// branch, the folder it sits in inside the repository and the page on screen), so a person's own tool, web page or
// button can open it in Stacki the same way (docs/deep-links.md). Main builds the link from the open project, never
// from anything the page names, and drops any credential the remote carries. Shown only when the project has a remote.
import MoreMenu from '../../ui/MoreMenu';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { readProjectOpenLink } from './deepLinkBridge';

type ShowToast = (message: string, kind: 'success' | 'error' | 'info') => void;

const MENU_WIDTH_PX = 190;

export function CopyOpenLinkMenu(props: {
  /** The page on screen: its route, or its file under the pages folder when the route has parts (`[slug]`). */
  readonly page: { readonly name: string; readonly route: string } | undefined;
  readonly showToast: ShowToast;
}) {
  const translate = useTranslate();
  const copy = async (): Promise<void> => {
    const page = props.page === undefined ? undefined : /^[/A-Za-z0-9._~-]+$/.test(props.page.route) ? props.page.route : props.page.name;
    const result = await readProjectOpenLink(page);
    if (!result.ok) {
      props.showToast(translate('deepLink.copy.failed'), 'error');
      return;
    }
    if (result.value.kind === 'none') {
      props.showToast(translate('deepLink.copy.none'), 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(result.value.link);
      props.showToast(translate('deepLink.copy.done'), 'success');
    } catch {
      props.showToast(translate('deepLink.copy.failed'), 'error');
    }
  };
  return (
    <MoreMenu
      title={translate('deepLink.menu.title')}
      width={MENU_WIDTH_PX}
      className="ghost deep-link-menu"
      items={[{ label: translate('deepLink.copy.menu'), onSelect: () => void copy() }]}
    />
  );
}
