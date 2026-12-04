// The mark each font provider wears at the start of its row and in a closed field, drawn in the app's one provider
// tile (src/ui/ProviderLogo.tsx). Google Fonts (also Google Icons), Fontsource and Fontshare wear the marks their own
// sites draw (fontProviderMarks.tsx; sources and terms in resources/fontProviderLogos/NOTICE.md); Bunny Fonts wears
// simple-icons' bunny.net mark from the app's brand set (resources/brandLogos/). Adobe Fonts wears Central's font icon:
// Adobe's trademark guidelines forbid its logos in third-party software without a written licence. The non-brand rows
// wear Central icons: a box for a package, an open folder for the project's own files, a plug for a provider Stacki
// cannot name. Keyed by every provider, so a provider without a mark does not compile; the registry test reads
// `PROVIDER_LOGOS`.
import type { FontProvider } from '../../../shared/properties/fonts/fontsContract';
import { BRAND_LOGO_PATHS } from '../../ui/brandLogos/brandLogoPaths';
import { BRAND_LOGOS } from '../../ui/brandLogos/brandLogoTable';
import { centralIcon } from '../../ui/central/CentralIcon';
import { box as centralBox, folderOpen as centralFolderOpen, font as centralFont, plug as centralPlug } from '../../ui/central/centralGeometry';
import ProviderLogo from '../../ui/ProviderLogo';
import { markFill } from '../../ui/providerLogos';
import { FontProviderMarkDrawing, type FontProviderMark } from './fontProviderMarks';

const BoxIcon = centralIcon(centralBox, 12);
const FolderIcon = centralIcon(centralFolderOpen, 12);
const FontIcon = centralIcon(centralFont, 12);
const PlugIcon = centralIcon(centralPlug, 12);

/** What each provider's tile holds, as data: a vendored brand mark by slug, or a Central icon by name. */
export type FontProviderLogo =
  | { readonly kind: 'mark'; readonly slug: 'bunnydotnet' }
  | { readonly kind: 'own'; readonly mark: FontProviderMark }
  | { readonly kind: 'icon'; readonly icon: 'font' | 'box' | 'folder' | 'plug' };

export const PROVIDER_LOGOS: Readonly<Record<FontProvider, FontProviderLogo>> = {
  google: { kind: 'own', mark: 'googlefonts' },
  googleicons: { kind: 'own', mark: 'googlefonts' },
  bunny: { kind: 'mark', slug: 'bunnydotnet' },
  fontsource: { kind: 'own', mark: 'fontsource' },
  fontshare: { kind: 'own', mark: 'fontshare' },
  adobe: { kind: 'icon', icon: 'font' },
  npm: { kind: 'icon', icon: 'box' },
  local: { kind: 'icon', icon: 'folder' },
  other: { kind: 'icon', icon: 'plug' },
};

/** The tile's size, the same in every row and in the closed field. */
export const PROVIDER_LOGO_PX = 14;

function markOf(logo: FontProviderLogo) {
  switch (logo.kind) {
    case 'mark':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill={markFill(BRAND_LOGOS[logo.slug].hex)}>
          <path d={BRAND_LOGO_PATHS[logo.slug]} />
        </svg>
      );
    case 'own':
      return <FontProviderMarkDrawing mark={logo.mark} />;
    case 'icon':
      switch (logo.icon) {
        case 'font':
          return <FontIcon size={12} />;
        case 'box':
          return <BoxIcon size={12} />;
        case 'folder':
          return <FolderIcon size={12} />;
        case 'plug':
          return <PlugIcon size={12} />;
        default: {
          const exhaustive: never = logo.icon;
          return exhaustive;
        }
      }
    default: {
      const exhaustive: never = logo;
      return exhaustive;
    }
  }
}

/** A provider's tile; `name` is its label, which the row shows beside it (the tile is decorative). */
export function FontProviderLogo({ provider, name }: { readonly provider: FontProvider; readonly name: string }) {
  return <ProviderLogo name={name} size={PROVIDER_LOGO_PX} logo={markOf(PROVIDER_LOGOS[provider])} />;
}
