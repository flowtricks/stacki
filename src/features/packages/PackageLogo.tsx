// The 20px tile a package's row starts with: its brand mark when the name table has one, else Central's font or box
// icon. The tile and the drawing are the app's one brand-logo system (src/ui/brandLogos/BrandLogo.tsx, on the one dark
// tile of src/ui/logoTile.ts); this file only turns a package's look into a tile's look.
import { BrandLogo, type BrandLook } from '../../ui/brandLogos/BrandLogo';
import { centralIcon } from '../../ui/central/CentralIcon';
import { box as centralBox, font as centralFont } from '../../ui/central/centralGeometry';
import { packageLogoOf } from './packageLogoTable';

const BoxIcon = centralIcon(centralBox, 12);
const FontIcon = centralIcon(centralFont, 12);

function packageLookOf(name: string): BrandLook {
  const logo = packageLogoOf(name);
  switch (logo.kind) {
    case 'mark':
      return logo;
    case 'font':
      return { kind: 'icon', icon: <FontIcon size={12} />, name: 'font' };
    case 'box':
      return { kind: 'icon', icon: <BoxIcon size={12} />, name: 'box' };
    default: {
      const exhaustive: never = logo;
      return exhaustive;
    }
  }
}

export function PackageLogo({ name }: { readonly name: string }) {
  return <BrandLogo look={packageLookOf(name)} />;
}
