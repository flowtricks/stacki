// The Site settings screen's icons: one per section heading and one per row, all Central outlines
// (src/ui/central/centralGeometry.tsx, docs/central-icons.md). Records over every section and setting, so a new one
// is a compile error here until it has an icon. The adapter row shows the host's own mark when Central has one.
import type { SiteFieldId, SiteSection } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  brandNetlify,
  brandVercel,
  chainLink,
  cloud,
  devices,
  expand,
  eye,
  file,
  flagOne,
  folder,
  form,
  gauge,
  globe,
  home,
  image,
  layout,
  lightning,
  link,
  number,
  plug,
  puzzle,
  redirectArrow,
  server,
  settings,
  shield,
  styles,
  translate,
  variables,
} from '../../ui/central/centralGeometry';

type Icon = ReturnType<typeof centralIcon>;

export const SITE_SECTION_ICONS: Readonly<Record<SiteSection, Icon>> = {
  address: centralIcon(globe),
  urls: centralIcon(link),
  languages: centralIcon(translate),
  images: centralIcon(image),
  speed: centralIcon(gauge),
  preview: centralIcon(eye),
  security: centralIcon(shield),
};

export const SITE_FIELD_ICONS: Readonly<Record<SiteFieldId, Icon>> = {
  site: centralIcon(home),
  base: centralIcon(folder),
  trailingSlash: centralIcon(chainLink),
  buildFormat: centralIcon(file),
  i18nDefaultLocale: centralIcon(flagOne),
  i18nLocales: centralIcon(translate),
  i18nPrefixDefault: centralIcon(link),
  imageDomains: centralIcon(globe),
  imageLayout: centralIcon(layout),
  imageResponsiveStyles: centralIcon(expand),
  prefetch: centralIcon(lightning),
  inlineStylesheets: centralIcon(styles),
  serverPort: centralIcon(number),
  serverHost: centralIcon(devices),
  devToolbar: centralIcon(settings),
  checkOrigin: centralIcon(form),
};

/** The Hosting and add-ons group and its rows. */
export const SITE_HOSTING_ICONS = {
  section: centralIcon(cloud),
  output: centralIcon(server),
  adapter: centralIcon(plug),
  integrations: centralIcon(puzzle),
  env: centralIcon(variables),
  redirects: centralIcon(redirectArrow),
} as const;

const ADAPTER_MARKS: Readonly<Record<string, Icon>> = {
  '@astrojs/vercel': centralIcon(brandVercel),
  '@astrojs/netlify': centralIcon(brandNetlify),
};

/** The host's own mark for an adapter package Central draws, else the plain plug. */
export function adapterIcon(adapterPackage: string | undefined): Icon {
  if (adapterPackage === undefined) {
    return SITE_HOSTING_ICONS.adapter;
  }
  return ADAPTER_MARKS[adapterPackage] ?? SITE_HOSTING_ICONS.adapter;
}
