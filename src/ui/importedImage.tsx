// The small picture of an image import (`import hero from '../assets/hero.webp'`), drawn where the import is
// listed: the data picker's Imports rows and the purple chip bound to it. The picture replaces the image icon
// once it is ready; until then, and for any file that cannot be drawn, the icon stays.
//
// It reuses the list rows' loader rather than a second one: the import's module is resolved to a project file
// by the main process (resolveAssetImport), the file is found in the project's asset listing, and the small
// copy comes from the shared thumbnail cache (assetThumbnails.ts), which already bounds decodes, queue and entries.
// What is drawn is therefore always a file the project's own listing returned. Rules (importedImagePicture.ts):
// at most a few MiB per file, at most IMPORT_PICTURE_ROWS_MAX pictures at once, SVG only as an <img>.

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { WireAssetEntry } from '../../shared/ipc/ipcResults';
import { resolveAssetImport } from '../ipc/assetBridge';
import { sourceCandidates } from './AssetThumb';
import { THUMBNAIL_EXT, useThumbnail } from './assetThumbnails';
import { importPictureKey, pictureEntryOf } from './importedImagePicture';
import './importedImage.css';

/** Where an import's file is found: the project, the file the import is written in, and the project's files once read. */
export interface ImportedImageSite {
  readonly projectPath: string | undefined;
  readonly filePath: string | undefined;
  readonly entries: readonly WireAssetEntry[] | undefined;
}

export const ImportedImageContext = createContext<ImportedImageSite>({ projectPath: undefined, filePath: undefined, entries: undefined });

/** The value a resolving import reads as, so a caller can tell "asking" from "no such file". */
export const IMPORT_PENDING = '\u0000pending';

/** The project file an import's module names (`../assets/paw.jpg`), once the main process has resolved it. */
export function useImportedRel(spec: string | undefined, site: Pick<ImportedImageSite, 'projectPath' | 'filePath'>): string | undefined {
  const [rel, setRel] = useState<string | undefined>(undefined);
  const { projectPath, filePath } = site;
  useEffect(() => {
    if (spec === undefined || projectPath === undefined || filePath === undefined) {
      setRel(undefined);
      return undefined;
    }
    let live = true;
    setRel(IMPORT_PENDING);
    void resolveAssetImport(projectPath, filePath, spec).then((result) => {
      if (live) {
        setRel(result.ok ? result.rel : undefined);
      }
    });
    return () => {
      live = false;
    };
  }, [spec, projectPath, filePath]);
  return rel;
}

/** What an import's picture is right now: nothing to draw, being made, or an address to draw. */
export type ImportedPicture = { readonly kind: 'none' } | { readonly kind: 'pending' } | { readonly kind: 'ready'; readonly url: string };

/** The picture for `spec` while `wanted`; `none` means the icon is all there is to show. */
export function useImportedPicture(spec: string | undefined, options: { readonly wanted: boolean }): ImportedPicture {
  const { wanted } = options;
  const site = useContext(ImportedImageContext);
  const rel = useImportedRel(wanted ? spec : undefined, site);
  const entry = useMemo(() => pictureEntryOf(site.entries, rel), [site.entries, rel]);
  const source = entry === undefined ? undefined : sourceCandidates(entry.abs)[0];
  const copy = useThumbnail(entry === undefined ? '' : importPictureKey(entry), source, {
    wanted: entry !== undefined && THUMBNAIL_EXT.test(entry.name),
  });
  if (!wanted || spec === undefined) {
    return { kind: 'none' };
  }
  if (entry === undefined || source === undefined) {
    return { kind: 'none' };
  }
  if (copy.kind === 'pending') {
    return { kind: 'pending' };
  }
  return { kind: 'ready', url: copy.kind === 'ready' ? copy.url : source };
}

/**
 * The picture of an import in the icon's own slot, with `icon` shown until the picture has loaded and for good
 * when it cannot be: a missing, large, unsupported or broken file never shows an error, only the icon.
 */
export function ImportedThumb({ spec, wanted, icon }: { readonly spec: string | undefined; readonly wanted: boolean; readonly icon: ReactNode }) {
  const picture = useImportedPicture(spec, { wanted });
  const url = picture.kind === 'ready' ? picture.url : undefined;
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setBroken(false);
  }, [url]);
  if (url === undefined || broken) {
    return <>{icon}</>;
  }
  return (
    <>
      {loaded ? undefined : icon}
      <img
        className="import-thumb"
        data-loaded={loaded ? '' : undefined}
        src={url}
        alt=""
        decoding="async"
        draggable={false}
        onLoad={() => setLoaded(true)}
        onError={() => setBroken(true)}
      />
    </>
  );
}
