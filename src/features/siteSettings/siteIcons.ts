// The Site settings screen's icons: one distinct Central outline per group heading (rows are plain text, so the
// few icons there are stay landmarks; src/ui/central/centralGeometry.tsx, docs/central-icons.md). The adapters'
// marks are the brand logo set's (hosting/HostingRows.tsx). A record over every group, so a new one is a compile
// error here until it has an icon.
import { centralIcon } from '../../ui/central/CentralIcon';
import { cloud, globe, settings } from '../../ui/central/centralGeometry';
import type { SiteGroup } from './siteLayout';

type Icon = ReturnType<typeof centralIcon>;

export const SITE_GROUP_ICONS: Readonly<Record<SiteGroup, Icon>> = {
  basics: centralIcon(globe),
  more: centralIcon(settings),
  hosting: centralIcon(cloud),
};
