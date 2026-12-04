// What an Other files row offers for one of Astro's own modules (`astro:content`, `astro:assets`): there is no file
// behind it to open or switch, so the row's work is the page's own code. Edit code opens the frontmatter on the import,
// and a content query (`getEntry('clinics', 'east-austin')`) offers each collection it reads: in the CMS panel (at the
// entry when the call names one), and in code (the entry's file, else the collection's definition in the content
// config). Rename variable and Delete are the row's usual items, added by the section.
import { assert } from '../../../../shared/core/assert';
import type { FrontmatterInventory, ManagedImport } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { frontmatterLines } from '../../../../shared/engine/frontmatterManager/frontmatterLines';
import type { Translator } from '../../../lib/i18n/localeContext';
import type { MenuItem } from '../../../ui/MoreMenu';
import { CmsIcon, CodeIcon } from '../../../ui/Icons';
import { collectionDefinition, collectionQueries, contentConfigOf, entryFileIn, type CollectionQuery } from './collectionQueries';
import type { FrontmatterManagerHost } from './managerHost';

/** Files of one search a collection's source is looked for among. */
const SOURCE_FILES_MAX = 500;

/** Opens the frontmatter in the code editor on `entry`'s import line, banded; undefined where the host has no editor. */
export function editImportCode(host: FrontmatterManagerHost, inventory: FrontmatterInventory, entry: ManagedImport): (() => void) | undefined {
  const { openCode, file } = host;
  if (openCode === undefined || file === undefined) {
    return undefined;
  }
  return () => {
    const lines = frontmatterLines(file.source, inventory.frontmatter, entry.statement);
    openCode(lines === undefined ? undefined : { line: lines.line, lineLast: lines.lineLast });
  };
}

/** The collections the page queries through `entry`'s bindings. */
export function queriesOf(host: FrontmatterManagerHost, inventory: FrontmatterInventory, entry: ManagedImport): readonly CollectionQuery[] {
  const source = host.file?.source;
  if (source === undefined || entry.group !== 'astro') {
    return [];
  }
  const seen = new Map<string, CollectionQuery>();
  for (const binding of entry.bindings) {
    if (binding.kind !== 'named' || binding.typeOnly) {
      continue;
    }
    for (const query of collectionQueries(source, binding.imported, inventory.usages.get(binding.local) ?? [])) {
      const known = seen.get(query.collection);
      // The same collection asked for two ways (a list and one entry) opens at the list: no single entry stands for both.
      seen.set(query.collection, known === undefined ? query : { collection: query.collection, entry: known.entry === query.entry ? known.entry : undefined });
    }
  }
  return [...seen.values()];
}

/** The menu items for an Astro module's row, before Rename and Delete: Edit code, then each collection's two ways in. */
export function astroModuleItems(
  host: FrontmatterManagerHost,
  context: { readonly inventory: FrontmatterInventory; readonly entry: ManagedImport; readonly translate: Translator },
): readonly MenuItem[] {
  const { inventory, entry, translate } = context;
  assert(entry.group === 'astro', 'Astro module items are for an Astro module');
  const items: MenuItem[] = [];
  const edit = editImportCode(host, inventory, entry);
  if (edit !== undefined) {
    items.push({ label: translate('frontmatter.editCode'), icon: <CodeIcon size={13} />, onSelect: edit });
  }
  const { openCollection, findFiles, readText, openFile } = host;
  for (const query of queriesOf(host, inventory, entry)) {
    if (openCollection !== undefined) {
      items.push({
        label: translate('frontmatter.collection.cms', { collection: query.collection }),
        icon: <CmsIcon size={13} />,
        onSelect: () => openCollection(query.collection, query.entry),
      });
    }
    if (findFiles !== undefined && readText !== undefined && openFile !== undefined) {
      items.push({
        label: translate('frontmatter.collection.source', { collection: query.collection }),
        icon: <CodeIcon size={13} />,
        onSelect: () => void openCollectionSource({ findFiles, readText, openFile }, query),
      });
    }
  }
  return items;
}

/**
 * Opens where `query`'s collection is written: the entry's own file when the call names one and the collection's
 * loader names the folder (or the legacy `src/content/<collection>` folder holds it), else the collection's line in the
 * content config. Nothing found opens nothing; the CMS item is still there.
 */
export async function openCollectionSource(
  host: {
    readonly findFiles: (query: string) => Promise<readonly string[]>;
    readonly readText: (path: string) => Promise<string | undefined>;
    readonly openFile: NonNullable<FrontmatterManagerHost['openFile']>;
  },
  query: CollectionQuery,
): Promise<void> {
  // Searched by name, not listed whole: a large project's file list is capped long before its content config.
  const configs = [...(await host.findFiles('content.config')), ...(await host.findFiles('content/config'))].slice(0, SOURCE_FILES_MAX);
  const config = contentConfigOf(configs);
  const text = config === undefined ? undefined : await host.readText(config);
  const definition = text === undefined ? undefined : collectionDefinition(text, query.collection);
  if (query.entry !== undefined) {
    const folder = definition?.base ?? `src/content/${query.collection}`;
    const file = entryFileIn((await host.findFiles(query.entry)).slice(0, SOURCE_FILES_MAX), folder, query.entry);
    if (file !== undefined) {
      host.openFile(file);
      return;
    }
  }
  if (config !== undefined) {
    host.openFile(config, definition === undefined ? undefined : { line: definition.line });
  }
}
