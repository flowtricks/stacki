// The icon of each Settings view, defined once. The Settings list's rows (SettingsRailRows.tsx on Desktop, the plain
// list in ProjectSettingsShell.tsx on Studio), the rail's own drawing of a moved row (railItems.ts) and the header of
// the open view (SettingsSubHeader.tsx) all read it from here, so a row and the header of the view it opens can
// never show different icons. Roles is hosted Studio's view and has no row on Desktop.
import type { ComponentType } from 'react';
import type { SettingsViewId } from '../lib/settingsSections';
import { centralIcon } from './central/CentralIcon';
import {
  arrowRight as centralArrowRight,
  box as centralBox,
  font as centralFont,
  globe as centralGlobe,
  roles as centralRoles,
  toggle as centralToggle,
} from './central/centralGeometry';
import { AgentIcon, InstructionsIcon, LockIcon, PlugIcon, RobotsIcon, SitemapIcon, type IconProps } from './Icons';

export type SettingsViewIconComponent = ComponentType<Pick<IconProps, 'size'>>;

// A serif A for fonts, a globe for the site as a whole, an arrow for a redirect (one address sent on to another),
// a box for the packages a site is built from, a switch for the config options a site is built with.
const FontIcon = centralIcon(centralFont);
const SiteIcon = centralIcon(centralGlobe);
const RedirectsIcon = centralIcon(centralArrowRight);
const PackagesIcon = centralIcon(centralBox);
const RolesIcon = centralIcon(centralRoles);
const ConfigIcon = centralIcon(centralToggle);

export const SETTINGS_VIEW_ICONS: Readonly<Record<SettingsViewId, SettingsViewIconComponent>> = {
  secrets: LockIcon,
  mcp: PlugIcon,
  instructions: InstructionsIcon,
  agents: AgentIcon,
  robots: RobotsIcon,
  sitemap: SitemapIcon,
  fonts: FontIcon,
  site: SiteIcon,
  redirects: RedirectsIcon,
  packages: PackagesIcon,
  config: ConfigIcon,
  roles: RolesIcon,
};
