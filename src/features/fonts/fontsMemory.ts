// What the Fonts screen remembers for this person: their sample text per project, and whether they agreed to
// contact Fontsource (asked once, in the app's own dialog). Both are per-viewer conveniences in this app's local
// storage, never in the project; missing, full or blocked storage only means the default is used again.
import { loadProjectPreference, saveProjectPreference, type ProjectPreferenceSpec } from '../../lib/projectPreference';

export const SAMPLE_CHARS_MAX = 200;

const SAMPLE: ProjectPreferenceSpec<string> = {
  storageKey: 'stacki.fonts.sampleText',
  projectsMax: 32,
  parseValue: (stored) => (typeof stored === 'string' && stored.length <= SAMPLE_CHARS_MAX ? stored : undefined),
};

export function loadSampleText(project: string): string | undefined {
  return loadProjectPreference(SAMPLE, project);
}

export function saveSampleText(project: string, text: string): void {
  saveProjectPreference(SAMPLE, project, text.slice(0, SAMPLE_CHARS_MAX));
}

const CONSENT_KEY = 'stacki.fonts.fontsourceConsent';

export function hasOnlineConsent(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === 'yes';
  } catch {
    return false;
  }
}

export function rememberOnlineConsent(): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, 'yes');
  } catch {
    // Storage is blocked: the notice is shown again next time, which is the safe side.
  }
}
