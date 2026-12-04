// Studio's stand-in for Desktop's `src/ui/useAstroVersion.ts`: Studio has no reader for a project's installed packages
// yet, so the image popover offers the `<Image />` settings every Astro version has (astroImageSettings.ts).
export function useAstroVersion(projectPath: string | undefined): string | undefined {
  void projectPath;
  return undefined;
}
