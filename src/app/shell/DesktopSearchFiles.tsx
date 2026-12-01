// Desktop's robots.txt and sitemap views: each editor is its own feature, and this gives it Desktop's way to
// the project (src/ipc/seoBridge.ts) with what the person's role allows. Composed here because features may
// not import each other.
import { useMemo, useRef } from 'react';
import RobotsEditor from '../../features/robots/RobotsEditor';
import SitemapEditor from '../../features/sitemap/SitemapEditor';
import { desktopSeoHost } from '../../ipc/seoBridge';
import type { SeoUndo } from '../../lib/seoHost';

export function DesktopSearchFiles({
  view,
  projectPath,
  write,
  code,
  record,
}: {
  readonly view: 'robots' | 'sitemap';
  readonly projectPath: string;
  readonly write: boolean;
  readonly code: boolean;
  readonly record: (step: SeoUndo) => void;
}) {
  // The app's undo is read when a step is recorded, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const host = useMemo(() => desktopSeoHost({ projectPath, write, code, record: (step) => recordRef.current(step) }), [projectPath, write, code]);
  return view === 'robots' ? <RobotsEditor host={host} /> : <SitemapEditor host={host} />;
}
