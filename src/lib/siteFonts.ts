// The fonts a site sets up in astro.config, for the style panel's font picker, and the way to the Fonts screen
// from it. A lower layer, so the style feature reads them without importing the Fonts feature. The host
// installs both (Desktop in src/main.tsx and its shell); a host that installs neither (hosted Studio, the demo)
// gets an empty list and no "Add a font" row.

export interface SiteFont {
  readonly name: string;
  /** Styles pick the font as `var(<cssVariable>)`; Astro defines it with the backup fonts included. */
  readonly cssVariable: string;
}

type SiteFontReader = (projectPath: string) => Promise<readonly SiteFont[]>;

// A read scans the project: the picker mounts often, so one answer serves for a little while.
const FRESH_MS = 15_000;

let reader: SiteFontReader | undefined;
let opener: (() => void) | undefined;
let cached: { readonly projectPath: string; readonly readMs: number; readonly fonts: Promise<readonly SiteFont[]> } | undefined;

export function setSiteFontReader(next: SiteFontReader | undefined): void {
  reader = next;
  cached = undefined;
}

export function readSiteFonts(projectPath: string | undefined): Promise<readonly SiteFont[]> {
  if (reader === undefined || projectPath === undefined) {
    return Promise.resolve([]);
  }
  const now = Date.now();
  if (cached !== undefined && cached.projectPath === projectPath && now - cached.readMs < FRESH_MS) {
    return cached.fonts;
  }
  const fonts = reader(projectPath).catch((failure: unknown) => {
    console.warn('Reading the site fonts failed.', failure);
    return [];
  });
  cached = { projectPath, readMs: now, fonts };
  return fonts;
}

/** Forgets the last answer: a font was just added or removed. */
export function forgetSiteFonts(): void {
  cached = undefined;
}

export function setFontsOpener(next: (() => void) | undefined): void {
  opener = next;
}

/** Opens Settings > Fonts; undefined when this host has no Fonts screen. */
export function fontsOpener(): (() => void) | undefined {
  return opener;
}
