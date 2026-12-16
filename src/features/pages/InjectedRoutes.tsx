// The routes an Astro integration injected (`injectRoute()`), listed under one closed folder. They have no file
// in the project's src/pages, so they are shown as preview-only pages: a click points the canvas at the route.
import { useState } from 'react';
import type { WireInjectedRoute } from '../../../shared/ipc/ipcResults';
import type { ScanPage } from '../../../shared/properties/projectScan';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useScrolledSlice } from '../../ui/growingSlice';
import { FileIcon, FolderIcon } from '../../ui/Icons';
import { PAGE_ROWS_BATCH } from './PageTreeView';
import './injectedRoutes.css';

export function InjectedRoutes({
  routes,
  currentPage,
  select,
}: {
  readonly routes: readonly WireInjectedRoute[];
  readonly currentPage: ScanPage | undefined;
  readonly select: ((route: WireInjectedRoute) => void) | undefined;
}) {
  const translate = useTranslate();
  // Collapsed until asked: these are an integration's pages, which are not the project's own.
  const [open, setOpen] = useState(false);
  const { shown, more, sentinelRef } = useScrolledSlice('injected', routes.length, PAGE_ROWS_BATCH);
  if (routes.length === 0) {
    return undefined;
  }
  return (
    <div className="pages-injected">
      <h3
        className="list-item folder pages-injected-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(!open);
          }
        }}
      >
        <span className="icon">
          <FolderIcon size={13} />
        </span>
        <span className="label">{translate('pages.injected.from', { source: routes[0]?.from ?? translate('pages.injected.integrations') })}</span>
        <span className="sub">{translate('pages.injected.count', { count: String(routes.length) })}</span>
      </h3>
      {open &&
        routes.slice(0, shown).map((route) => (
          <div
            key={route.route}
            className={`list-item ${currentPage?.route === route.route ? 'active' : ''}`}
            style={{ paddingInlineStart: 22 }}
            data-tooltip={`${route.route}${route.entrypoint ? `\n${route.entrypoint}` : ''}`}
            onClick={() => select?.(route)}
          >
            <span className="icon">
              <FileIcon size={13} />
            </span>
            <span className="label">{route.route}</span>
          </div>
        ))}
      {open && more && <div ref={sentinelRef} aria-hidden="true" />}
    </div>
  );
}
