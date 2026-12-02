// Desktop's robots.txt and sitemap views: each editor is its own feature, and this gives it Desktop's way to
// the project (src/ipc/seoBridge.ts) with what the person's role allows. Composed here because features may
// not import each other.
import { useMemo, useRef } from 'react';
import RobotsEditor from '../../features/robots/RobotsEditor';
import SitemapEditor, { type SitemapPagesLink } from '../../features/sitemap/SitemapEditor';
import { desktopSeoHost } from '../../ipc/seoBridge';
import { restartPreview } from '../../features/preview/previewSupervisorBus';
import type { SeoUndo } from '../../lib/seoHost';
import type { CodeReveal } from '../../lib/codeReveal';

export function DesktopSearchFiles({
  view,
  projectPath,
  write,
  code,
  record,
  previewKey,
  onOpenFile,
  pages,
  onOpenCode,
}: {
  /** The Pages panel's pages and how to show one there, for the sitemap's titles, marks and Open page. */
  readonly pages: SitemapPagesLink;
  /** Opens a project file in the code window at a line; undefined without code permission. */
  readonly onOpenCode: ((file: string, at: CodeReveal | undefined) => void) | undefined;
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
  const codeRef = useRef(onOpenCode);
  codeRef.current = onOpenCode;
  const canCode = onOpenCode !== undefined;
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
        openCode: canCode ? (file, line) => codeRef.current?.(file, line === undefined ? undefined : { line }) : undefined,
      }),
    [projectPath, write, code, previewKey, canOpen, canCode],
  );
  return view === 'robots' ? <RobotsEditor host={host} /> : <SitemapEditor host={host} pages={pages} />;
}
