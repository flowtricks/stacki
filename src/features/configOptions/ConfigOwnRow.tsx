// The options of "Build and output" that have a row of their own (curated `readOnly: 'ownRow'`): the hosting mode
// and the adapter (hosting/HostingRows.tsx) and the add-ons (integrations/AddOnsRow.tsx). They came from the old
// Site screen's "Hosting and add-ons" group. Each change may install or remove a package, so it is reviewed and
// written on its own, never drafted with the section's other edits, and is one undo step.
import type { ConfigOptionsState } from '../../../shared/properties/configOptions/configOptionsContract';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import type { SiteHostingHost } from '../../lib/siteHostingHost';
import type { SiteIntegrationsHost } from '../../lib/siteIntegrationsHost';
import type { SettingsRowProps } from '../../ui/settingsList/SettingsRow';
import { HostingRows } from './hosting/HostingRows';
import { AddOnsRow } from './integrations/AddOnsRow';

/** What the own rows need from the screen: the hosts that plan and write their changes. */
export interface ConfigOwnRows {
  readonly hosting: SiteHostingHost | undefined;
  readonly integrations: SiteIntegrationsHost | undefined;
  /** Why nothing may be written (an untested Astro, a look-only role); undefined when it may. */
  readonly lock: string | undefined;
}

export function ConfigOwnRow({
  id,
  row,
  state,
  own,
  openCode,
  openView,
}: {
  readonly id: string;
  readonly row: Pick<SettingsRowProps, 'label' | 'help' | 'cues' | 'attributes'>;
  readonly state: ConfigOptionsState;
  readonly own: ConfigOwnRows;
  readonly openCode: (() => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
}) {
  switch (id) {
    case 'output':
      return <HostingRows state={state} hosting={own.hosting} lock={own.lock} openCode={openCode} output={row} adapter={undefined} />;
    case 'adapter':
      return <HostingRows state={state} hosting={own.hosting} lock={own.lock} openCode={openCode} output={undefined} adapter={row} />;
    case 'integrations':
      return <AddOnsRow row={row} state={state} host={own.integrations} lock={own.lock} openView={openView} />;
    default:
      throw new Error(`Assertion failed: ${id} has no row of its own`);
  }
}
