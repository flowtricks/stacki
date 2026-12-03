// What the astro.config settings screens (Config, Redirects, and Config's Hosting and Add-ons rows) share with the
// app: an undo step they hand the app's undo once a change is written, and what the person's role lets them do.
// Kept apart from each screen's host so none of them imports another's.

export interface SettingsUndo {
  /** The step's name, as the app's undo shows it. */
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

/** Look always; change (and the `{}` view) only with Code permission, because every change is to project code. */
export type SettingsAccess = { readonly kind: 'change' } | { readonly kind: 'look'; readonly missing: 'code' };

export function settingsAccessOf(permissions: { readonly code: boolean }): SettingsAccess {
  return permissions.code ? { kind: 'change' } : { kind: 'look', missing: 'code' };
}
