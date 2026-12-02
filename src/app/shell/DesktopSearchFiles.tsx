// Desktop's robots.txt and sitemap views: each editor is its own feature, and this gives it Desktop's way to
// the project (src/ipc/seoBridge.ts) with what the person's role allows. Composed here because features may
// not import each other.
import { useMemo, useRef } from 'react';
import RobotsEditor from '../../features/robots/RobotsEditor';
import SitemapEditor, { type SitemapPagesLink } from '../../features/sitemap/SitemapEditor';
import { desktopSeoHost } from '../../ipc/seoBridge';
import { restartPreview } from '../../features/preview/previewSupervisorBus';
import type { SeoUndo } from '../../lib/seoHost';

export function DesktopSearchFiles({
  view,
  projectPath,
  write,
  code,
  record,
  previewKey,
  onOpenFile,
  pages,
}: {
  /** The Pages panel's pages and how to show one there, for the sitemap's titles, marks and Open page. */
  readonly pages: SitemapPagesLink;
  readonly previewKey: string;
  readonly onOpenFile: ((file: string) => void) | undefined;
  readonly view: 'robots' | 'sitemap';
  readonly projectPath: string;
  readonly write: boolean;
  readonly code: boolean;
  readonly record: (step: SeoUndo) => void;
}) {
  // The app's undo is read when a step is recorded, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const openRef = useRef(onOpenFile);
  openRef.current = onOpenFile;
  const canOpen = onOpenFile !== undefined;
  const host = useMemo(
    () =>
      desktopSeoHost({
        projectPath,
        write,
        code,
        record: (step) => recordRef.current(step),
        previewKey,
        // The supervisor's restart starts a stopped preview too (features/preview/previewSupervisorBus.ts).
        startPreview: restartPreview,
        openFile: canOpen ? (file) => openRef.current?.(file) : undefined,
      }),
    [projectPath, write, code, previewKey, canOpen],
  );
  return view === 'robots' ? <RobotsEditor host={host} /> : <SitemapEditor host={host} pages={pages} />;
}
