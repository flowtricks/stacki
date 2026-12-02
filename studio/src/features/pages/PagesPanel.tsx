import { RenamePageDialog } from './RenamePageDialog';
import { PageSettingsDialog, type PageSettingsHost } from '../../../vendor/stacki/src/features/pages/PageSettingsDialog';
import { pageURLPath } from '../../../vendor/stacki/shared/properties/pageRename';
import { described } from '../../../vendor/stacki/shared/properties/i18n/messageRef';
import { problemOf } from '../../../vendor/stacki/shared/properties/describedError';
import { err, ok } from '../../../vendor/stacki/shared/core/result';
import { usePageRename } from './usePageRename';
import { useProjectPageOrder } from '../../../vendor/stacki/src/features/pages/pageOrderPersistence';
import { usePageOrderDrag } from '../../../vendor/stacki/src/features/pages/usePageOrderDrag';
import { PageOrderNotice } from '../../../vendor/stacki/src/features/pages/PageOrderNotice';
import { useEffect, useState } from 'react';
import { useTranslate, useTranslateRich } from '../../../vendor/stacki/src/lib/i18n/useTranslate';
import type { Peer } from '../collaboration/presence';
import { PageFileList } from './PageFileList';
import { CreateFileDialog } from './CreateFileDialog';
import { CodeInline } from '../../../vendor/stacki/src/ui/CodeBlock';
import { PlusIcon } from '../../../vendor/stacki/src/ui/Icons';
import { request, type Project } from '../project/projectClient';
import { record, string } from '../../shared/validation';
import type { SharedDocument } from '../collaboration/useDocument';
import { projectPages } from '../project/pageLabels';
import { studioRenderingHost } from './studioRenderingHost';

interface Props {
  readonly flushSave?: (() => Promise<void>) | undefined;
  readonly project: Project;
  readonly peers: readonly Peer[];
  readonly file: string;
  readonly open: (file: string) => void;
  readonly refresh: () => void;
  readonly error: (error: unknown) => void;
  readonly collection?: boolean;
  /** The open file's shared document: a page's rendering is changed as an edit to it. */
  readonly document?: SharedDocument | undefined;
}
export function PagesPanel({ project, flushSave, peers, file, open, refresh, error, collection = false, document }: Props) {
  const translate = useTranslate();
  const translateRich = useTranslateRich();
  const renaming = usePageRename({ file, open, refresh, flushSave });
  const ordering = useProjectPageOrder(collection ? undefined : project.name);
  const reorder = usePageOrderDrag({
    order: ordering.state.order,
    enabled: !collection && ordering.state.kind === 'ready',
    save: ordering.save,
  });
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const { busy, create, failure } = useCreateFile({ file, collection, refresh, open, error }, () => setCreating(false));
  const items = collection ? project.collections : project.pages;
  return (
    <div className="panel-section grow">
      <PagesHeader collection={collection} create={() => setCreating(!creating)} />
      <div className="panel-search">
        <input
          aria-label={translate('pages.studio.searchFiles')}
          maxLength={512}
          placeholder={collection ? translate('pages.studio.searchCollections') : translate('pages.switcher.searchPlaceholder')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {creating && <CreateFileDialog create={create} collection={collection} busy={busy} failure={failure} close={() => setCreating(false)} />}
      <ProjectRenameDialog renaming={renaming} project={project} context={{ file, open, refresh, document }} />
      <PageOrderNotice state={ordering.state} reload={ordering.reload} />
      <PageFileList
        rename={renaming.rename}
        order={ordering.state.order}
        reorder={reorder}
        items={items}
        folders={project.pageFolders}
        pageMetadata={project.pageMetadata}
        query={query}
        file={file}
        peers={peers}
        open={open}
        collection={collection}
      />
      {!items.length && (
        <div className="panel-note">
          {collection
            ? translateRich('pages.studio.collectionsEmpty', { content: <CodeInline text="src/content" />, data: <CodeInline text="src/data" /> })
            : translate('pages.studio.noPages')}
        </div>
      )}
    </div>
  );
}

async function newFileSource({ name, file, duplicate, collection }: { name: string; file: string; duplicate: boolean; collection: boolean }) {
  let source = '---\n---\n\n<main>\n\t<h1>New page</h1>\n</main>\n';
  if (duplicate) {
    source = string(record(await request(`/studio/api/file?file=${encodeURIComponent(file)}`))['source']);
  } else if (collection) {
    source = name.endsWith('.json') ? '{\n\t"title": "New item"\n}\n' : '---\ntitle: New item\n---\n\nWrite your content here.\n';
  }
  return source;
}

async function createProjectFile(
  { name, file, duplicate, collection }: { name: string; file: string; duplicate: boolean; collection: boolean },
  destination: string,
) {
  const source = await newFileSource({ name, file, duplicate, collection });
  await request('/studio/api/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: destination, source }),
  });
}

function useCreateFile(
  { file, collection = false, refresh, open, error }: Pick<Props, 'file' | 'collection' | 'refresh' | 'open' | 'error'>,
  close: () => void,
) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function create(name: string, duplicate = false) {
    if (busy) {
      return;
    }
    setBusy(true);
    setFailure('');
    try {
      const destination = collection ? `src/content/${name}` : `src/pages/${name.replace(/\.astro$/, '')}.astro`;
      await createProjectFile({ name, file, duplicate, collection }, destination);
      refresh();
      open(destination);
      close();
    } catch (problem) {
      setFailure(problem instanceof Error ? problem.message : String(problem));
      error(problem);
    } finally {
      setBusy(false);
    }
  }
  return { busy, create, failure };
}
function PagesHeader({ collection, create }: { readonly collection: boolean; readonly create: () => void }) {
  const translate = useTranslate();
  return (
    <div className="panel-header">
      <h2>{collection ? translate('pages.studio.collections') : translate('pages.title')}</h2>
      <div className="studio-panel-actions">
        <button className="ghost" aria-label={collection ? translate('pages.studio.createItem') : translate('pages.create.page')} onClick={create}>
          <PlusIcon size={16} />
        </button>
      </div>
    </div>
  );
}

interface SettingsContext {
  readonly file: string;
  readonly open: (file: string) => void;
  readonly refresh: () => void;
  readonly document: SharedDocument | undefined;
}

function ProjectRenameDialog({
  renaming,
  project,
  context,
}: {
  readonly renaming: ReturnType<typeof usePageRename>;
  readonly project: Project;
  readonly context: SettingsContext;
}) {
  const item = renaming.item;
  const settingsFor = item?.kind === 'page' ? 'src/pages/' + item.from : undefined;
  const { file, open } = context;
  // As on Desktop, a page's settings open that page: its rendering is an edit to its document.
  useEffect(() => {
    if (settingsFor !== undefined && settingsFor !== file && project.pages.includes(settingsFor)) {
      open(settingsFor);
    }
    // Only when the dialog opens for a page: navigating away inside the dialog is the person's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per page the dialog opens for
  }, [settingsFor]);
  if (!item) {
    return undefined;
  }
  const inventory = { pages: project.pages.map((page) => page.slice(10)), folders: project.pageFolders ?? [] };
  if (item.kind === 'page') {
    // Desktop's Page settings dialog; Studio renames, and says where the rest (homepage, duplicate, delete) is done.
    const metadata = new Map(projectPages(project).map((entry) => [entry.path, entry]));
    const pages = inventory.pages.map((name) => ({ ...metadata.get('src/pages/' + name), path: 'src/pages/' + name, name, route: pageURLPath(name) }));
    const page = pages.find((entry) => entry.name === item.from);
    if (page === undefined) {
      return undefined;
    }
    return (
      <PageSettingsDialog
        key={item.from}
        page={page}
        pages={pages}
        folders={inventory.folders}
        host={studioSettingsHost(renaming)}
        rendering={studioRenderingHost(project.rendering, page, context.document, context.refresh)}
        allowed={{ rename: true, create: false, remove: false }}
        close={renaming.close}
      />
    );
  }
  return <RenamePageDialog key={item.kind + ':' + item.from} item={item} inventory={inventory} save={renaming.save} close={renaming.close} />;
}

function studioSettingsHost(renaming: ReturnType<typeof usePageRename>): PageSettingsHost {
  const unavailable = described('pages.settings.unavailable');
  return {
    plan: undefined,
    unavailable,
    apply: async (request) => {
      if (request.kind !== 'rename') {
        return err({ code: 'unavailable', ...unavailable });
      }
      try {
        await renaming.save({ kind: 'page', from: request.from, to: request.to });
        return ok(undefined);
      } catch (problem: unknown) {
        return err({ code: 'rename', ...problemOf(problem) });
      }
    },
  };
}
