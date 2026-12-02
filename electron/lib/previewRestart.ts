// The one place a change asks for the project's preview to restart, so Astro reads a new package or astro.config.
// Astro never loads a newly installed integration into a running dev server. A no-op until the preview's own
// restart (branch feat/preview-auto-restart) lands: at that merge this function hands the request to it, and
// every caller (the Packages screen today) is already wired.

/** Asks for the preview of the project at `projectRoot` to restart; does nothing yet. */
export function requestPreviewRestart(projectRoot: string): void {
  // Wired at merge with the preview auto-restart; the project is named so that a restart is for this one only.
  void projectRoot;
}
