// The Other files section: every import that is neither an asset nor a component. Code, data, content and style
// files of the project wear the Files panel's icon for their type; packages wear the Packages box and open the
// Packages screen; Astro's own modules (`astro:content`) wear Astro's mark and, having no file to open or switch,
// offer the page's own code and the content collections it queries through them (astroModuleActions.tsx). Rows are grouped by kind with small labels. A switch is offered only among files of the same family,
// after checking that the new module exports every name the page imports from it.
import { useEffect, useState } from 'react';
import type { FrontmatterInventory, ImportGroup, ManagedImport } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { bareSpec, packageNameOf, sameFamily, isAssetFile, isComponentFile } from '../../../../shared/engine/frontmatterManager/importGroup';
import { takenNames, uniqueBindingName } from '../../../../shared/engine/frontmatterManager/bindingNames';
import { missingExports, readModuleExports } from '../../../../shared/engine/frontmatterManager/switchChecks';
import { importGroupOf } from '../../../../shared/engine/frontmatterManager/importGroup';
import { declarationLines, importedNameOf } from '../../../../shared/engine/declarationLines';
import type { CodeReveal } from '../../../lib/codeReveal';
import { confirmDialog } from '../../../ui/ConfirmDialog';
import { FileTypeIcon } from '../../../ui/ElementIcons';
import { FileIcon, AstroIcon, ExternalIcon, PencilIcon, ReplaceIcon, TrashIcon } from '../../../ui/Icons';
import type { MenuItem } from '../../../ui/MoreMenu';
import { astroModuleItems, editImportCode } from './astroModuleActions';
import { centralIcon } from '../../../ui/central/CentralIcon';
import { box as centralBox } from '../../../ui/central/centralGeometry';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import ChoicePicker, { type Choice } from './ChoicePicker';
import ManagedRow from './ManagedRow';
import ManagedSection from './ManagedSection';
import { applyOperation, deleteImport, importable, moveImportRow, refOf, specInStyle, type Acting } from './importOperations';
import type { FrontmatterManagerHost } from './managerHost';
import { rowUsage } from './rowUsage';
import { rowElement } from './rowElement';

/** The Packages screen's own box (src/app/railItems.ts), Central's drawing. */
const PackageIcon = centralIcon(centralBox);
/** Rows past this start the section folded. */
const FILES_OPEN_ROWS_MAX = 12;
/** Rows drawn before "Show N more". */
const FILE_ROWS_SHOWN_MAX = 100;
/** Modules whose declarations can be read: script files, not JSON, CSS or Markdown. */
const SCRIPT_MODULE = /\.(m|c)?[jt]sx?$/i;

const GROUP_ORDER: readonly ImportGroup[] = ['code', 'data', 'content', 'style', 'package', 'astro'];
const GROUP_LABELS: Readonly<Record<ImportGroup, MessageKey>> = {
  asset: 'frontmatter.section.assets',
  component: 'frontmatter.section.components',
  code: 'frontmatter.group.code',
  data: 'frontmatter.group.data',
  content: 'frontmatter.group.content',
  style: 'frontmatter.group.style',
  package: 'frontmatter.group.package',
  astro: 'frontmatter.group.astro',
};

type Picking =
  { readonly kind: 'switch'; readonly entry: ManagedImport; readonly anchor: HTMLElement } | { readonly kind: 'add'; readonly anchor: HTMLElement };

export default function OtherFilesSection(props: {
  readonly host: FrontmatterManagerHost;
  readonly inventory: FrontmatterInventory;
  readonly rows: readonly ManagedImport[];
}) {
  const { host, inventory } = props;
  const translate = useTranslate();
  const acting: Acting = { host, inventory, translate };
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [picking, setPicking] = useState<Picking | undefined>(undefined);
  const editable = host.apply !== undefined && inventory.valid;
  // A variable that holds an import alone offers Switch file… from its own row: the picker is still this section's.
  useEffect(() => {
    fileSwitchOpener = (entry, anchor) => setPicking({ kind: 'switch', entry, anchor });
    return () => {
      fileSwitchOpener = undefined;
    };
  }, []);
  // Grouped in a fixed order; within a group, as written. Reordering moves an import among the section's rows.
  const rows = GROUP_ORDER.flatMap((group) => props.rows.filter((entry) => entry.group === group));
  return (
    <ManagedSection
      id="frontmatter-files"
      title={translate('frontmatter.section.files')}
      icon={<FileIcon size={12} />}
      rows={rows}
      shownMax={FILE_ROWS_SHOWN_MAX}
      omitted={inventory.importsOmitted}
      openAtFirst={rows.length <= FILES_OPEN_ROWS_MAX}
      onMove={editable && rows.length > 1 ? (source, target) => moveImportRow(acting, rows, { source, target }) : undefined}
      add={
        editable && host.findFiles !== undefined
          ? { label: translate('frontmatter.add.file'), onAdd: (anchor) => setPicking({ kind: 'add', anchor }) }
          : undefined
      }
      renderRow={(entry, index, reorder) => {
        // A kind's small heading, only where there are several kinds: a lone label over one group names nothing apart.
        const several = new Set(rows.map((candidate) => candidate.group)).size > 1;
        const first = index === 0 || rows[index - 1]?.group !== entry.group;
        const label = several && first ? translate(GROUP_LABELS[entry.group]) : undefined;
        const names = entry.bindings.map((binding) => binding.local);
        const only = entry.bindings.length === 1 ? entry.bindings[0] : undefined;
        const key = `${entry.order}:${entry.spec}`;
        const local = entry.group !== 'package' && entry.group !== 'astro';
        const open = openAction(host, entry);
        const astro = entry.group === 'astro';
        // One name, of any kind, can be renamed: a named import is renamed through an alias (`getEntry as loadEntry`).
        const renamable = editable && only !== undefined;
        const moduleItems: readonly MenuItem[] = astro ? astroModuleItems(host, { inventory, entry, translate }) : [];
        return (
          <div key={key} className="fm-group-row">
            {label !== undefined && (
              <div className="fm-group-label">
                {label}
                <span className="fm-group-count">{rows.filter((candidate) => candidate.group === entry.group).length}</span>
              </div>
            )}
            <ManagedRow
              leading={<FileLeading entry={entry} />}
              name={bindingText(entry, translate('frontmatter.sideEffect'))}
              detail={entry.spec}
              badge={entry.typeOnly ? <span className="fm-chip">{translate('frontmatter.typeOnly')}</span> : undefined}
              usage={names.length === 0 ? undefined : rowUsage(inventory, names, { translate, instances: false })}
              tip={rowTip(entry, translate)}
              reorder={reorder}
              onMove={(step) => moveImportRow(acting, rows, { source: index, target: step < 0 ? index - 1 : index + 2 })}
              onOpen={astro ? editImportCode(host, inventory, entry) : open?.run}
              onDelete={editable ? () => void deleteImport(acting, entry) : undefined}
              onRename={renamable ? (to) => applyOperation(acting, { kind: 'rename', from: only.local, to }) : undefined}
              renameValue={only?.local}
              renaming={renaming === key}
              onRenameDone={() => setRenaming(undefined)}
              actions={[
                open !== undefined && { label: translate(open.label), icon: <ExternalIcon size={13} />, onSelect: open.run },
                ...moduleItems,
                renamable && { label: translate('frontmatter.rename'), icon: <PencilIcon size={13} />, onSelect: () => setRenaming(key) },
                editable &&
                  local &&
                  host.findFiles !== undefined && {
                    label: translate('frontmatter.switch.file'),
                    icon: <ReplaceIcon size={13} />,
                    onSelect: () => {
                      const anchor = rowElement(key);
                      if (anchor !== undefined) {
                        setPicking({ kind: 'switch', entry, anchor });
                      }
                    },
                  },
                editable && {
                  label: translate('frontmatter.remove'),
                  icon: <TrashIcon size={13} />,
                  danger: true,
                  onSelect: () => void deleteImport(acting, entry),
                },
              ]}
              rowKey={key}
            />
          </div>
        );
      }}
    >
      {picking !== undefined && host.findFiles !== undefined && (
        <ChoicePicker
          anchor={picking.anchor}
          label={translate('frontmatter.picker.search')}
          choices={(query) => fileChoices(host.findFiles, { query, entry: picking.kind === 'switch' ? picking.entry : undefined })}
          onClose={() => setPicking(undefined)}
          onPick={(choice) => void picked(acting, picking, choice.key)}
        />
      )}
    </ManagedSection>
  );
}

// The Other files section's switch picker, for a row drawn elsewhere (a variable holding its import alone).
let fileSwitchOpener: ((entry: ManagedImport, anchor: HTMLElement) => void) | undefined;

/** Opens Switch file… for `entry` beside `anchor`; false where no Other files section is drawn to hold the picker. */
export function requestFileSwitch(entry: ManagedImport, anchor: HTMLElement): boolean {
  if (fileSwitchOpener === undefined) {
    return false;
  }
  fileSwitchOpener(entry, anchor);
  return true;
}

/** How a row names what it imports: `{ getServices }`, `SITE_URL`, `* as icons`, or `side effect`. */
function bindingText(entry: ManagedImport, sideEffect: string): string {
  if (entry.bindings.length === 0) {
    return sideEffect;
  }
  const defaults = entry.bindings.filter((binding) => binding.kind === 'default').map((binding) => binding.local);
  const namespace = entry.bindings.find((binding) => binding.kind === 'namespace');
  const named = entry.bindings
    .filter((binding) => binding.kind === 'named')
    .map((binding) => (binding.imported === binding.local ? binding.local : `${binding.imported} as ${binding.local}`));
  const parts = [...defaults, ...(namespace === undefined ? [] : [`* as ${namespace.local}`]), ...(named.length === 0 ? [] : [`{ ${named.join(', ')} }`])];
  return parts.join(', ');
}

function rowTip(entry: ManagedImport, translate: ReturnType<typeof useTranslate>): string | undefined {
  if (entry.group === 'package') {
    return translate('frontmatter.packageTip', { name: packageNameOf(entry.spec) });
  }
  if (entry.group === 'style') {
    return translate('frontmatter.styleOrderTip');
  }
  return entry.bindings.length === 0 ? translate('frontmatter.sideEffectTip') : undefined;
}

export function FileLeading({ entry }: { readonly entry: ManagedImport }) {
  switch (entry.group) {
    case 'package':
      return <PackageIcon size={14} />;
    case 'astro':
      return <AstroIcon size={12} />;
    case 'asset':
    case 'component':
    case 'code':
    case 'data':
    case 'content':
    case 'style':
      return <FileTypeIcon name={bareSpec(entry.spec).split('/').pop() ?? entry.spec} size={14} />;
    default: {
      const exhaustive: never = entry.group;
      return exhaustive;
    }
  }
}

// The row's own action: a project file opens in the Files panel, a package in the Packages screen. An Astro module has
// neither: its row edits the page's own code (astroModuleActions.tsx).
export function openAction(host: FrontmatterManagerHost, entry: ManagedImport): { readonly label: MessageKey; readonly run: () => void } | undefined {
  if (entry.group === 'package') {
    const open = host.openPackages;
    return open === undefined ? undefined : { label: 'frontmatter.open.package', run: () => open(packageNameOf(entry.spec)) };
  }
  if (entry.group === 'astro') {
    return undefined;
  }
  const { resolve, openFile } = host;
  if (resolve === undefined || openFile === undefined) {
    return undefined;
  }
  return { label: 'frontmatter.open.file', run: () => void openAtDeclaration(host, { entry, resolve, openFile }) };
}

// Opens the module on the declaration the row imports (`{ getServices }` opens content.ts on `getServices`), its
// lines centred and banded. A module this cannot read, or a name it cannot find there (a barrel's re-export, a
// namespace import), still opens, at the top: the file is the right one, so nothing more is said.
export async function openAtDeclaration(
  host: FrontmatterManagerHost,
  opening: {
    readonly entry: ManagedImport;
    readonly resolve: (spec: string) => Promise<string | undefined>;
    readonly openFile: (path: string, at?: CodeReveal) => void;
  },
): Promise<void> {
  const { entry, resolve, openFile } = opening;
  const path = await resolve(entry.spec);
  if (path === undefined) {
    return;
  }
  const wanted = SCRIPT_MODULE.test(path) ? importedNameOf(entry.bindings) : undefined;
  const text = wanted === undefined || host.readText === undefined ? undefined : await host.readText(path).catch(() => undefined);
  const lines = text === undefined || wanted === undefined ? undefined : declarationLines({ text, path }, wanted);
  openFile(path, lines === undefined ? undefined : { line: lines.line, lineLast: lines.lineLast });
}

async function fileChoices(
  findFiles: FrontmatterManagerHost['findFiles'],
  wanted: { readonly query: string; readonly entry: ManagedImport | undefined },
): Promise<readonly Choice[]> {
  if (findFiles === undefined) {
    return [];
  }
  const files = await findFiles(wanted.query);
  const { entry } = wanted;
  return files
    .filter((file) => file.startsWith('src/'))
    .filter((file) => (entry === undefined ? !isAssetFile(file) && !isComponentFile(file) && /\.[a-z0-9]+$/i.test(file) : sameFamily(entry.spec, file)))
    .map((file) => ({ key: file, label: file.split('/').pop() ?? file, detail: file, icon: <FileTypeIcon name={file} size={14} /> }));
}

async function picked(acting: Acting, picking: Picking, file: string): Promise<void> {
  if (!importable(acting, file)) {
    return;
  }
  const entry = picking.kind === 'switch' ? picking.entry : undefined;
  const spec = await specInStyle(
    acting,
    file,
    entry ?? acting.inventory.imports.find((existing) => existing.group !== 'package' && existing.group !== 'astro'),
  );
  if (spec === undefined) {
    return;
  }
  if (entry === undefined) {
    const group = importGroupOf(spec, { drawnAsTag: false });
    const binding = group === 'style' ? undefined : uniqueBindingName(file, { taken: takenNames(acting.inventory), pascal: false });
    applyOperation(acting, { kind: 'add-import', entry: { spec, binding, group } });
    return;
  }
  if (await exportsConsent(acting, { entry, file })) {
    applyOperation(acting, { kind: 'switch-source', entry: refOf(entry), spec });
  }
}

// A module that would not export a name the page imports from it, or one that could not be read to tell, is said
// and agreed to before the path changes.
async function exportsConsent(acting: Acting, what: { readonly entry: ManagedImport; readonly file: string }): Promise<boolean> {
  const { entry, file } = what;
  if (entry.bindings.length === 0 || entry.group === 'style' || entry.group === 'content') {
    return true;
  }
  const kind = file.toLowerCase().endsWith('.json') ? 'json' : /\.(m|c)?[jt]sx?$/i.test(file) ? 'script' : undefined;
  if (kind === undefined) {
    return true;
  }
  const text = acting.host.readText === undefined ? undefined : await acting.host.readText(file);
  const exports = text === undefined ? undefined : readModuleExports(text, kind);
  const missing = exports === undefined ? undefined : missingExports(entry.bindings, exports);
  if (missing !== undefined && missing.length === 0) {
    return true;
  }
  const answer = await confirmDialog({
    title: acting.translate('frontmatter.switch.title', { name: entry.spec, file: file.split('/').pop() ?? file }),
    body:
      missing === undefined
        ? acting.translate('frontmatter.switch.unreadable')
        : acting.translate('frontmatter.switch.missingExports', { names: missing.join(', ') }),
    confirmLabel: acting.translate('frontmatter.switch.confirm'),
  });
  return answer === true;
}
