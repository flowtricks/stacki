// What the Fonts screen remembers for this person: the font card left open per project, and whether they agreed to
// contact Fontsource (asked once, in the app's own dialog). Both are per-viewer conveniences in this app's local
// storage, never in the project; missing, full or blocked storage only means the default is used again.
import { loadProjectPreference, saveProjectPreference, type ProjectPreferenceSpec } from '../../lib/projectPreference';
import type { NetworkCatalog } from '../../../shared/properties/fonts/fontProviderRegistry';

const OPEN_FONT: ProjectPreferenceSpec<string> = {
  storageKey: 'stacki.fonts.openFont',
  projectsMax: 32,
  // A CSS variable, or the empty string for "none open".
  parseValue: (stored) => (typeof stored === 'string' && stored.length <= 100 && (stored === '' || stored.startsWith('--')) ? stored : undefined),
};

/** The one font card left open in this project, so coming back shows the same one; undefined when none is. */
export function loadOpenFont(project: string): string | undefined {
  const stored = loadProjectPreference(OPEN_FONT, project);
  return stored === undefined || stored === '' ? undefined : stored;
}

export function saveOpenFont(project: string, cssVariable: string | undefined): void {
  saveProjectPreference(OPEN_FONT, project, cssVariable ?? '');
}

/**
 * The services a person agreed to contact, each asked once: Fontsource keeps the key it had before the other
 * providers, so an earlier yes still counts.
 */
const CONSENT_KEYS: Readonly<Record<NetworkCatalog, string>> = {
  fontsource: 'stacki.fonts.fontsourceConsent',
  bunny: 'stacki.fonts.bunnyConsent',
  fontshare: 'stacki.fonts.fontshareConsent',
  'adobe-kit': 'stacki.fonts.adobeConsent',
};

export function hasOnlineConsent(service: NetworkCatalog = 'fontsource'): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEYS[service]) === 'yes';
  } catch {
    return false;
  }
}

export function rememberOnlineConsent(service: NetworkCatalog): void {
  try {
    window.localStorage.setItem(CONSENT_KEYS[service], 'yes');
  } catch {
    // Storage is blocked: the notice is shown again next time, which is the safe side.
  }
}
