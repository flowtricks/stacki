// The 20px tile a package's row starts with: its brand mark when the table has one (an <img> of the vendored mark,
// decorative: the name is beside it), else Central's font or box icon on the theme's quiet fill, so rows align.
import { assert } from '../../../shared/core/assert';
import { centralIcon } from '../../ui/central/CentralIcon';
import { box as centralBox, font as centralFont } from '../../ui/central/centralGeometry';
import { PACKAGE_LOGO_PATHS } from './packageLogoPaths';
import { PACKAGE_LOGOS, packageLogoOf, type LogoSlug } from './packageLogoTable';

/** A mark's image address, made once per mark: one title-less path in its brand colour, as the vendored file has it. */
const URLS = new Map<LogoSlug, string>();
export function logoUrl(slug: LogoSlug): string {
  const known = URLS.get(slug);
  if (known !== undefined) {
    return known;
  }
  const path = PACKAGE_LOGO_PATHS[slug];
  assert(/^[-0-9.,a-zA-Z ]+$/.test(path), 'logoUrl: a path is path data only');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#${PACKAGE_LOGOS[slug].hex}"><path d="${path}"/></svg>`;
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  URLS.set(slug, url);
  return url;
}

const BoxIcon = centralIcon(centralBox, 12);
const FontIcon = centralIcon(centralFont, 12);

export function PackageLogo({ name }: { readonly name: string }) {
  const logo = packageLogoOf(name);
  switch (logo.kind) {
    case 'mark':
      return (
        <span className="packages-logo" data-tile={PACKAGE_LOGOS[logo.slug].tile} data-logo={logo.slug} aria-hidden="true">
          <img src={logoUrl(logo.slug)} alt="" width={13} height={13} draggable={false} />
        </span>
      );
    case 'font':
      return (
        <span className="packages-logo" data-tile="theme" data-logo="font" aria-hidden="true">
          <FontIcon size={12} />
        </span>
      );
    case 'box':
      return (
        <span className="packages-logo" data-tile="theme" data-logo="box" aria-hidden="true">
          <BoxIcon size={12} />
        </span>
      );
    default: {
      const exhaustive: never = logo;
      return exhaustive;
    }
  }
}
