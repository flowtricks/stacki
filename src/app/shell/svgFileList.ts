// The SVG files Desktop's quick insert search offers (src/features/palette/svgFiles.ts): the Assets panel's own listing,
// opened on what that panel's cache already holds and read again in place, so there is no second scan of the project.
// The listing also names the installed Astro, which decides whether an imported SVG is a component at all.
import { useCallback, useMemo } from 'react';
import { assetCache } from '../../features/assets/assetListingCache';
import { onAssetListingChanged, readAssetListing } from '../../features/assets/assetPanelBridge';
import { importableSvgFiles, svgFilesAreComponents } from '../../features/palette/svgFiles';
import { usePanelData } from '../../lib/usePanelData';

/** The project's importable SVG files, project-relative; undefined until they are known, and when Astro makes no components of them. */
export function useProjectSvgFiles(projectPath: string): readonly string[] | undefined {
  const read = useCallback(() => readAssetListing(projectPath), [projectPath]);
  const { state } = usePanelData(assetCache, projectPath, read, onAssetListingChanged);
  const listing = state.kind === 'ready' ? state.value : undefined;
  return useMemo(
    () =>
      listing !== undefined && svgFilesAreComponents(listing.astroVersion)
        ? importableSvgFiles(listing.entries.filter((entry) => !entry.isDir).map((entry) => entry.rel))
        : undefined,
    [listing],
  );
}
