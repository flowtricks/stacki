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

export const SAMPLE_SIZE = { min: 12, max: 72, initial: 28 } as const satisfies Record<string, number>;

const SIZE: ProjectPreferenceSpec<number> = {
  storageKey: 'stacki.fonts.sampleSize',
  projectsMax: 32,
  parseValue: (stored) =>
    typeof stored === 'number' && Number.isSafeInteger(stored) && stored >= SAMPLE_SIZE.min && stored <= SAMPLE_SIZE.max ? stored : undefined,
};

export function loadSampleSize(project: string): number {
  return loadProjectPreference(SIZE, project) ?? SAMPLE_SIZE.initial;
}

export function saveSampleSize(project: string, size: number): void {
  saveProjectPreference(SIZE, project, Math.min(SAMPLE_SIZE.max, Math.max(SAMPLE_SIZE.min, Math.round(size))));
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
