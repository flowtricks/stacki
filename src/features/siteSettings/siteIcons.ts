// The Site settings screen's icons: one distinct Central outline per group heading (rows are plain text, so the
// few icons there are stay landmarks), and the host's own mark beside an adapter Central draws
// (src/ui/central/centralGeometry.tsx, docs/central-icons.md). A record over every group, so a new one is a compile
// error here until it has an icon.
import { centralIcon } from '../../ui/central/CentralIcon';
import { brandNetlify, brandVercel, cloud, globe, plug, settings } from '../../ui/central/centralGeometry';
import type { SiteGroup } from './siteLayout';

type Icon = ReturnType<typeof centralIcon>;

export const SITE_GROUP_ICONS: Readonly<Record<SiteGroup, Icon>> = {
  basics: centralIcon(globe),
  more: centralIcon(settings),
  hosting: centralIcon(cloud),
};

const ADAPTER_MARKS: Readonly<Record<string, Icon>> = {
  '@astrojs/vercel': centralIcon(brandVercel),
  '@astrojs/netlify': centralIcon(brandNetlify),
};

const PlugIcon = centralIcon(plug);

/** The host's own mark for an adapter package Central draws, else the plain plug. */
export function adapterIcon(adapterPackage: string): Icon {
  return ADAPTER_MARKS[adapterPackage] ?? PlugIcon;
}
