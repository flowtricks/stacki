// What every part of a font card reads: the host, the description, what the person may do, and the one way to
// ask the screen for a window (`act`). One object, so the small section components take one prop instead of a dozen.
import type { CatalogFamily } from '../../../../shared/properties/fonts/fontCatalog';
import type { FontFamilyView, FontsState } from '../../../../shared/properties/fonts/fontsContract';
import type { FontsHost } from '../../../lib/fontsHost';
import type { FontAction } from '../fontActions';

export type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

export interface CardContext {
  readonly host: FontsHost;
  readonly state: FontsState;
  readonly canChange: boolean;
  /** Whether the person agreed to contact Fontsource, so online fonts may be previewed from there. */
  readonly online: boolean;
  readonly catalog: readonly CatalogFamily[] | undefined;
  readonly act: (action: FontAction) => void;
  /** Says something short in a toast (a copied variable). */
  readonly notify: (message: string) => void;
}

/** The catalog's entry for a configured family, when the catalog is known. */
export function catalogOf(context: CardContext, family: Family): CatalogFamily | undefined {
  // The catalog the card holds is Fontsource's, which lists Google's and Fontsource's families only.
  if (family.provider !== 'google' && family.provider !== 'fontsource') {
    return undefined;
  }
  return context.catalog?.find((each) => each.family.toLowerCase() === family.name.toLowerCase());
}
