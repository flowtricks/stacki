// Hosted Studio's robots.txt and sitemap views: Desktop's own editors, given Studio's way to the project.
import { useMemo, useRef } from 'react';
import RobotsEditor from '../../../vendor/stacki/src/features/robots/RobotsEditor';
import SitemapEditor from '../../../vendor/stacki/src/features/sitemap/SitemapEditor';
import { can } from '../../../vendor/stacki/shared/properties/projectRoles';
import type { SeoUndo } from '../../../vendor/stacki/src/lib/seoHost';
import { useStudioRole } from '../roles/useEditorRole';
import { studioSeoHost } from './seoClient';

export function StudioSearchFiles({ view, record }: { readonly view: 'robots' | 'sitemap'; readonly record: ((step: SeoUndo) => void) | undefined }) {
  const role = useStudioRole();
  const write = can(role, 'panel:searchFiles');
  const code = can(role, 'code:edit');
  // The open document's undo is read when a step is recorded, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const host = useMemo(() => studioSeoHost({ write, code, record: (step) => recordRef.current?.(step) }), [write, code]);
  return view === 'robots' ? <RobotsEditor host={host} /> : <SitemapEditor host={host} />;
}
