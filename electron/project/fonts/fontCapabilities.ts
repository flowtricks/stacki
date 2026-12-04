// What a configured family supports (shared/properties/fonts/fontCapabilities.ts), from the evidence at hand:
// - Its files, read in the separate reading process: an uploaded font's own files say everything (axes with their
//   defaults, OpenType features, mapped characters). An online font's files on this computer (Astro's cache, or a
//   Fontsource sample the person agreed to download) are one character set or one weight of it, so they say which
//   features it has, but not that it lacks an axis or a character.
// - The provider's list, for the services the person agreed to contact: its character sets, and whether it is
//   variable; Fontsource's description of a variable family's axes gives their real ranges and defaults.
// Whatever none of these settles stays unknown, and the card says it could not check instead of hiding a field.
import { assert } from '../../../shared/core/assert';
import { catalogFamilyNamed, type CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import {
  CAPABILITY_LIMITS,
  mergedSpans,
  UNKNOWN_CAPABILITIES,
  type AxisCapability,
  type FontCapabilities,
  type FontCapabilitiesRequest,
  type Known,
} from '../../../shared/properties/fonts/fontCapabilities';
import { FONT_PROVIDER_SPECS, type NetworkCatalog } from '../../../shared/properties/fonts/fontProviderRegistry';
import type { FontFamilyView } from '../../../shared/properties/fonts/fontsContract';
import type { FontMetadata } from './fontMetadata';
import { sampleOf, type SampleContext } from './fontSamples';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

const known = <T>(value: T): Known<T> => ({ kind: 'known', value });
const UNKNOWN = { kind: 'unknown' } as const;

/** The provider's list entry for the family, from a list the person agreed to download; undefined otherwise. */
async function catalogEntry(context: SampleContext, family: Family, online: readonly NetworkCatalog[]): Promise<CatalogFamily | undefined> {
  if (family.provider === 'other' || family.provider === 'local') {
    return undefined;
  }
  const catalog = FONT_PROVIDER_SPECS[family.provider].catalog;
  if (catalog !== 'fontsource' && catalog !== 'bunny' && catalog !== 'fontshare') {
    return undefined;
  }
  if (!online.includes(catalog)) {
    return undefined;
  }
  const list = await context.online.catalog({ catalog });
  return list.ok ? catalogFamilyNamed(list.value.families, family.name) : undefined;
}

/** The metadata of each of the family's files at hand, read in the separate reading process. */
async function filesOf(context: SampleContext, family: Family, online: readonly NetworkCatalog[]): Promise<readonly FontMetadata[]> {
  const sample = await sampleOf(context, family, { cssVariable: family.cssVariable, online: online.includes('fontsource') });
  if (sample.kind !== 'faces') {
    return [];
  }
  const read: FontMetadata[] = [];
  for (const face of sample.faces) {
    const result = await context.reader(face.bytes);
    if (result.kind === 'font') {
      read.push(result.metadata);
    }
  }
  return read;
}

/** The axes of the files: every tag once, the widest range seen, the default the first file gives. */
export function axesOfFiles(files: readonly FontMetadata[]): readonly AxisCapability[] {
  const axes = new Map<string, AxisCapability>();
  for (const file of files) {
    for (const axis of file.axes) {
      const fallback = file.axisDefaults.find((each) => each.tag === axis.tag)?.value ?? axis.min;
      const before = axes.get(axis.tag);
      const min = Math.min(axis.min, before?.min ?? axis.min);
      const max = Math.max(axis.max, before?.max ?? axis.max);
      axes.set(axis.tag, { tag: axis.tag, min, max, default: Math.min(max, Math.max(min, before?.default ?? fallback)) });
    }
  }
  return [...axes.values()].slice(0, CAPABILITY_LIMITS.axesMax);
}

async function axesOf(
  context: SampleContext,
  family: Family,
  evidence: { readonly files: readonly FontMetadata[]; readonly entry: CatalogFamily | undefined; readonly online: readonly NetworkCatalog[] },
): Promise<Known<readonly AxisCapability[]>> {
  const fromFiles = axesOfFiles(evidence.files);
  // An uploaded font's files are the whole font: no axis in them means it has none.
  if (family.provider === 'local') {
    return evidence.files.length > 0 ? known(fromFiles) : UNKNOWN;
  }
  if (fromFiles.length > 0) {
    return known(fromFiles);
  }
  const entry = evidence.entry;
  if (entry === undefined) {
    return UNKNOWN;
  }
  if (!entry.variable) {
    return known([]);
  }
  // A variable family whose files at hand are static instances: Fontsource describes its axes.
  if (entry.preview.kind === 'fontsource' || entry.preview.kind === 'bunny') {
    if (!evidence.online.includes('fontsource')) {
      return UNKNOWN;
    }
    const axes = await context.online.variableAxes(entry.id);
    return axes.ok ? known(axes.value) : UNKNOWN;
  }
  return UNKNOWN;
}

/** What the family supports, each part known or unknown on its own. */
export async function capabilitiesOf(context: SampleContext, family: Family, request: FontCapabilitiesRequest): Promise<FontCapabilities> {
  assert(family.cssVariable === request.cssVariable, 'Capabilities are of the font asked for');
  if (family.provider === 'other') {
    return UNKNOWN_CAPABILITIES;
  }
  const entry = await catalogEntry(context, family, request.online);
  const files = await filesOf(context, family, request.online);
  const features = [...new Set(files.flatMap((file) => file.features))].sort().slice(0, CAPABILITY_LIMITS.featuresMax);
  const capabilities: FontCapabilities = {
    subsets: entry === undefined ? UNKNOWN : known(entry.subsets),
    axes: await axesOf(context, family, { files, entry, online: request.online }),
    features: files.length > 0 ? known(features) : UNKNOWN,
    // Only an uploaded font's own files map all its characters; an online font's files are one character set each.
    characters: family.provider === 'local' && files.length > 0 ? known(mergedSpans(files.flatMap((file) => file.characters))) : UNKNOWN,
  };
  assert(capabilities.subsets.kind === 'unknown' || capabilities.subsets.value.length <= CAPABILITY_LIMITS.subsetsMax, 'Subsets are bounded');
  return capabilities;
}
