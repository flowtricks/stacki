// The Variables panel's List / Tree switch and the tree's rows (variableTree.ts arranges them). The tree is a second
// way of drawing the same files: file rows are the panel's own VariableFileRow, handed in by the panel, so clicking,
// selection, a broken file, the scope badge and the tooltip behave exactly as in the list; only the indent differs.
//
// The switch appears only where a tree differs from the list (variableTreeApplies), so a project whose files share
// one folder draws today's panel unchanged. A remembered tree that no longer applies falls back to the list.
import { Fragment, useCallback, useMemo, useState, type ReactNode } from 'react';
import type { VariableFile } from '../../ipc/variablesBridge';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { FileEntryIcon } from '../../ui/ElementIcons';
import { ChevronDownIcon, ChevronRightIcon, CompactListViewIcon, FolderIcon } from '../../ui/Icons';
import SegmentedControl from '../../ui/SegmentedControl';
import {
  buildVariableTree,
  variableFileFolders,
  variableTreeApplies,
  variableTreeOpenAtStart,
  variableTreeRows,
  type VariableFolder,
  type VariableTreeRow,
} from './variableTree';
import { useVariableView, type VariableView } from './variableViewPreference';
import './variableTree.css';

export interface VariableTreeView {
  /** Whether the files span folders, so the switch is offered. */
  readonly applies: boolean;
  /** The view drawn: the remembered one, or the list where a tree does not apply. */
  readonly view: VariableView;
  readonly choose: (view: VariableView) => void;
  /** The tree's rows while the tree is drawn; absent while the list is. */
  readonly rows: readonly VariableTreeRow[] | undefined;
  readonly toggle: (path: string, open: boolean) => void;
}

const NO_FOLDERS: ReadonlySet<string> = new Set();

/**
 * The view, and the tree's open folders. Called by the panel itself, not the list's body, so which folders are open
 * lasts while the panel is open, across opening a file and coming back. A folder the person opened or closed keeps
 * that; any other folder follows variableTreeOpenAtStart; the folders of the selected file are opened to show it.
 */
export function useVariableTreeView(projectPath: string, files: readonly VariableFile[], selectedFile: string | undefined): VariableTreeView {
  const [stored, choose] = useVariableView(projectPath);
  const applies = useMemo(() => variableTreeApplies(files), [files]);
  const view: VariableView = applies ? stored : 'list';
  const tree = useMemo(() => (view === 'tree' ? buildVariableTree(files) : undefined), [view, files]);
  const openAtStart = useMemo(() => (tree === undefined ? NO_FOLDERS : variableTreeOpenAtStart(tree, files.length)), [tree, files.length]);
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(() => withFoldersOpen(new Map(), selectedFile));
  const [revealed, setRevealed] = useState(selectedFile);
  if (revealed !== selectedFile) {
    // Adjusted while rendering, not in an effect, so a newly selected file's folder is open in the same frame.
    setRevealed(selectedFile);
    setChosen((current) => withFoldersOpen(current, selectedFile));
  }
  const rows = useMemo(
    () => (tree === undefined ? undefined : variableTreeRows(tree, (path) => chosen.get(path) ?? openAtStart.has(path))),
    [tree, chosen, openAtStart],
  );
  const toggle = useCallback((path: string, open: boolean) => setChosen((current) => new Map(current).set(path, open)), []);
  return { applies, view, choose, rows, toggle };
}

/** List or Tree: icon-only, the same control and size as the Assets panel's By folder / All assets switch. */
export function VariableViewToggle({ view, onChange }: { readonly view: VariableView; readonly onChange: (view: VariableView) => void }) {
  const translate = useTranslate();
  const list = translate('variables.panel.viewList');
  const tree = translate('variables.panel.viewTree');
  return (
    <SegmentedControl<VariableView>
      className="variable-view-toggle"
      widthMode="hug"
      tooltipSide="below"
      ariaLabel={translate('variables.panel.view')}
      value={view}
      onChange={onChange}
      options={[
        { value: 'list', label: <CompactListViewIcon size={14} />, ariaLabel: list, tooltip: list },
        { value: 'tree', label: <FolderIcon size={14} />, ariaLabel: tree, tooltip: tree },
      ]}
    />
  );
}

export interface VariableTreeRowsProps {
  readonly rows: readonly VariableTreeRow[];
  readonly onToggle: (path: string, open: boolean) => void;
  /** Draws a file row (the panel's VariableFileRow) with its start padding. */
  readonly renderFile: (file: VariableFile, indentPx: number) => ReactNode;
}

export function VariableTreeRows({ rows, onToggle, renderFile }: VariableTreeRowsProps) {
  return rows.map((row) =>
    row.kind === 'folder' ? (
      <VariableFolderRow key={`folder:${row.folder.path}`} folder={row.folder} depth={row.depth} open={row.open} onToggle={onToggle} />
    ) : (
      <Fragment key={`file:${row.file.rel}`}>{renderFile(row.file, fileIndentPx(row.depth))}</Fragment>
    ),
  );
}

interface FolderRowProps {
  readonly folder: VariableFolder;
  readonly depth: number;
  readonly open: boolean;
  readonly onToggle: (path: string, open: boolean) => void;
}

function VariableFolderRow({ folder, depth, open, onToggle }: FolderRowProps) {
  const translate = useTranslate();
  return (
    <div
      className="cms-collection variable-tree-folder"
      data-tooltip={folder.path}
      data-open={open ? 'true' : 'false'}
      style={{ paddingInlineStart: folderIndentPx(depth) }}
      onClick={() => onToggle(folder.path, !open)}
    >
      <span className="variable-tree-chevron" aria-hidden="true">
        {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
      </span>
      <FileEntryIcon name={folder.name} kind="directory" open={open} />
      <span className="cms-collection-name">{folder.name}</span>
      <span className="cms-collection-count">{translate('variables.count', { count: folder.count })}</span>
    </div>
  );
}

// The row's own start padding (.cms-collection), then the Navigator's 12px a level.
const ROW_PADDING_PX = 8;
const LEVEL_INDENT_PX = 12;
// A file has no chevron: it starts where its folder siblings' icons do, past the chevron (12px) and the row gap (8px).
const CHEVRON_SLOT_PX = 20;

function folderIndentPx(depth: number): number {
  return ROW_PADDING_PX + depth * LEVEL_INDENT_PX;
}

function fileIndentPx(depth: number): number {
  return folderIndentPx(depth) + CHEVRON_SLOT_PX;
}

function withFoldersOpen(chosen: ReadonlyMap<string, boolean>, file: string | undefined): ReadonlyMap<string, boolean> {
  if (file === undefined) {
    return chosen;
  }
  const next = new Map(chosen);
  for (const folder of variableFileFolders(file)) {
    next.set(folder, true);
  }
  return next;
}
