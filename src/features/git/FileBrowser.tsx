import { useTranslate } from '../../lib/i18n/useTranslate';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDownIcon, ChevronRightIcon, FolderIcon, FolderOpenIcon } from '../../ui/Icons';
import FileStatus from '../../ui/GitStatus';
import { assert } from '../../../shared/core/assert';
import { useGrowingSlice } from '../../ui/growingSlice';
import { FileTypeIcon } from '../../ui/ElementIcons';

// Rows drawn before the list is scrolled further. A project of any size lists whole: searching, selecting and the
// keyboard run over every file.
const ROWS_BATCH = 200;
export interface BrowserFile {
  readonly path: string;
  readonly name?: string;
  readonly status?: string | undefined;
}
interface FileTree<T extends BrowserFile> {
  readonly dirs: ReadonlyMap<string, FileTree<T>>;
  readonly files: readonly (T & { readonly name: string })[];
}
interface TreeBuilder<T extends BrowserFile> {
  dirs: Map<string, TreeBuilder<T>>;
  files: (T & { readonly name: string })[];
}

// Every file in the project, as a tree you can search and tick.
//
// Two things needed the same thing and each had half of it: the commit picker
// listed only files that had changed, flat and with no way to find anything;
// the History panel could say what a version touched but never what the
// project actually contains. So this is one component doing both — the whole
// project, with what has happened to each file marked on it.
//
// It stays useful at both sizes. A project with eight files should not make
// you expand anything; one with eight thousand should be searchable and should
// not draw eight thousand rows at once. Hence: search flattens the tree to
// matches only, rows are drawn as the list is scrolled, and ticking a folder
// ticks what is inside it.

// --- Searching --------------------------------------------------------------
//
// Subsequence matching, the way editors do it: "spi" finds "src/pages/index".
// Plain substring matching would not, and typing the separators is exactly the
// work this is meant to save.
export function fuzzyScore(query: string, path: string): number {
  const queryLower = query.toLowerCase();
  const pathLower = path.toLowerCase();
  if (!queryLower) {
    return 0;
  }
  let qi = 0;
  let score = 0;
  let streak = 0;
  let firstHit = -1;
  for (let i = 0; i < pathLower.length && qi < queryLower.length; i++) {
    if (pathLower[i] !== queryLower[qi]) {
      streak = 0;
      continue;
    }
    if (firstHit === -1) {
      firstHit = i;
    }
    // Runs of consecutive matches are worth more than the same letters
    // scattered, so "index" beats "i…n…d…e…x" spread across a long path.
    streak++;
    score += 1 + streak;
    // A match right after a separator is the start of a name, which is nearly
    // always what was meant.
    if (i === 0 || '/-_.'.includes(pathLower.charAt(i - 1))) {
      score += 4;
    }
    qi++;
  }
  if (qi < queryLower.length) {
    return -1;
  } // not all of the query is in there
  // Shorter paths, and matches nearer the front, first.
  return score - firstHit * 0.05 - pathLower.length * 0.02;
}

/** Every match for a query, most likely first. */
export function search<T extends BrowserFile>(files: readonly T[], query: string): T[] {
  if (!query.trim()) {
    return [];
  }
  return files
    .map((file) => ({ file: file, score: fuzzyScore(query.trim(), file.path) }))
    .filter((scored) => scored.score >= 0)
    .sort((left, right) => right.score - left.score)
    .map((scored) => scored.file);
}

// --- The tree ---------------------------------------------------------------

/** Files grouped into nested folders, folders before files, both by name. */
export function buildTree<T extends BrowserFile>(files: readonly T[]): FileTree<T> {
  // This builder alone owns mutation. Renderers receive only its readonly projection.
  const root: TreeBuilder<T> = { dirs: new Map(), files: [] };
  const nodes = [root];
  for (const file of files) {
    const parts = file.path.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let child = node.dirs.get(part);
      if (!child) {
        child = { dirs: new Map(), files: [] };
        node.dirs.set(part, child);
        nodes.push(child);
      }
      node = child;
    }
    const name = parts.at(-1);
    assert(name !== undefined, 'FileBrowser: split path includes a basename');
    node.files.push({ ...file, name });
  }
  for (const node of nodes) {
    node.files.sort((left, right) => left.name.localeCompare(right.name));
    node.dirs = new Map([...node.dirs.entries()].sort(([left], [right]) => left.localeCompare(right)));
  }
  return root;
}

/** Every file path under a folder, for ticking the folder as one. */
function pathsUnder<T extends BrowserFile>(node: FileTree<T>): string[] {
  const pending = [node];
  const paths: string[] = [];
  // The walk visits each folder of the tree once, so it ends with the tree.
  while (pending.length > 0) {
    const current = pending.pop();
    assert(current !== undefined, 'FileBrowser: queued folder exists');
    for (const file of current.files) {
      paths.push(file.path);
    }
    // Reversed children preserve the legacy depth-first order without shifting the worklist.
    // A loop rather than a spread: a folder of very many folders would overflow the argument list.
    for (const child of [...current.dirs.values()].reverse()) {
      pending.push(child);
    }
  }
  return paths;
}

type TreeRow<T extends BrowserFile> =
  | { readonly kind: 'folder'; readonly key: string; readonly name: string; readonly node: FileTree<T>; readonly depth: number }
  | { readonly kind: 'file'; readonly file: T; readonly depth: number };

/** The tree's visible rows in drawing order (folders before files), skipping what a shut folder holds. */
export function treeRows<T extends BrowserFile>(tree: FileTree<T>, closed: ReadonlySet<string>): readonly TreeRow<T>[] {
  const rows: TreeRow<T>[] = [];
  // A stack instead of recursion, so a tree of any depth lists. Pushed in reverse to pop in order.
  const pending: (TreeRow<T> & { readonly prefix?: string })[] = [];
  const push = (node: FileTree<T>, prefix: string, depth: number): void => {
    for (let index = node.files.length - 1; index >= 0; index--) {
      const file = node.files[index];
      assert(file !== undefined, 'FileBrowser: listed file exists');
      pending.push({ kind: 'file', file, depth });
    }
    for (const [name, child] of [...node.dirs.entries()].reverse()) {
      pending.push({ kind: 'folder', key: prefix + name, name, node: child, depth });
    }
  };
  push(tree, '', 0);
  while (pending.length > 0) {
    const row = pending.pop();
    assert(row !== undefined, 'FileBrowser: queued row exists');
    rows.push(row);
    if (row.kind === 'folder') {
      if (!closed.has(row.key)) {
        push(row.node, `${row.key}/`, row.depth + 1);
      }
    }
  }
  return rows;
}

interface FileBrowserProps<T extends BrowserFile> {
  readonly files: readonly T[];
  readonly selectable?: boolean;
  readonly selected?: readonly string[];
  readonly onSelect?: (paths: string[]) => void;
  readonly onOpen?: (file: T) => void;
  readonly emptyMessage?: string;
  readonly autoFocusSearch?: boolean;
}

export default function FileBrowser<T extends BrowserFile>(props: FileBrowserProps<T>) {
  const translate = useTranslate();
  const { files, selected, onSelect } = props;
  const emptyMessage = props.emptyMessage ?? translate('git.browser.noFiles');
  const state = useFileBrowser(props);
  const { query, setQuery, inputRef, matches, searching, selectable, rows, slice, onKeyDown } = state;
  return (
    <div className="file-browser">
      <div className="fb-search">
        <input
          ref={inputRef}
          value={query}
          placeholder={translate('git.browser.search')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {query && (
          <button className="ghost" onClick={() => setQuery('')} data-tooltip={translate('git.browser.clear')}>
            ×
          </button>
        )}
      </div>

      <div className="fb-list" ref={slice.rootRef}>
        {!files?.length && <div className="fb-empty">{emptyMessage}</div>}

        {searching ? (
          <>
            {!matches.length && <div className="fb-empty">{translate('git.browser.noMatches', { query })}</div>}
            {matches.slice(0, slice.shown).map((file, i) => (
              <FileRow state={state} key={file.path} file={file} depth={0} index={i} />
            ))}
          </>
        ) : (
          rows
            .slice(0, slice.shown)
            .map((row) =>
              row.kind === 'folder' ? (
                <FileFolder state={state} key={`${row.key}/`} folderKey={row.key} name={row.name} node={row.node} depth={row.depth} />
              ) : (
                <FileRow state={state} key={row.file.path} file={row.file} depth={row.depth} index={-1} />
              ),
            )
        )}
        {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
      </div>

      {selectable && (
        <div className="fb-foot">
          <button className="ghost" onClick={() => onSelect?.(selected?.length === files.length ? [] : files.map((file) => file.path))}>
            {selected?.length === files.length ? translate('git.browser.clearAll') : translate('git.browser.selectAll')}
          </button>
          <span className="fb-selected">{translate('git.browser.selectedOf', { selected: selected?.length || 0, total: files?.length || 0 })}</span>
        </div>
      )}
    </div>
  );
}

function useFileBrowser<T extends BrowserFile>({ files, selected, onSelect, onOpen, selectable = false, autoFocusSearch = false }: FileBrowserProps<T>) {
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState(() => new Set<string>());
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocusSearch) {
      inputRef.current?.focus();
    }
  }, [autoFocusSearch]);

  const tree = useMemo(() => buildTree(files || []), [files]);
  const matches = useMemo(() => search(files || [], query), [files, query]);
  const searching = query.trim().length > 0;

  useEffect(() => setActive(0), [query]);

  const rows = useMemo(() => treeRows(tree, closed), [tree, closed]);
  const slice = useGrowingSlice(searching ? `search:${query.trim()}` : 'tree', searching ? matches.length : rows.length, ROWS_BATCH);
  const { reveal } = slice;
  // The keyboard walks every match; the drawn slice follows it.
  useEffect(() => reveal(active + 1), [active, reveal]);

  // A set, so ticking stays quick however many files are selected.
  const on = useMemo(() => new Set(selected ?? []), [selected]);
  const isOn = (path: string) => on.has(path);
  const toggle = (paths: readonly string[], options: { readonly remove: boolean }): void => {
    if (onSelect) {
      onSelect(fileBrowserSelection(selected ?? [], paths, options));
    }
  };

  // Typing is the fastest way in, so the field takes the arrow keys and Enter
  // without anyone having to leave it.
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!searching || !matches.length) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => Math.min(current + 1, matches.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const file = matches[active];
      if (!file) {
        return;
      }
      if (selectable) {
        toggle([file.path], { remove: isOn(file.path) });
      } else {
        onOpen?.(file);
      }
    }
  };

  return {
    query,
    setQuery,
    closed,
    setClosed,
    active,
    inputRef,
    rows,
    slice,
    matches,
    searching,
    isOn,
    toggle,
    onKeyDown,
    selectable,
    onOpen,
  };
}

type BrowserState<T extends BrowserFile> = ReturnType<typeof useFileBrowser<T>>;
function FileRow<T extends BrowserFile>({
  file,
  depth,
  index,
  state,
}: {
  readonly file: T;
  readonly depth: number;
  readonly index: number;
  readonly state: BrowserState<T>;
}) {
  const { active, searching, isOn, selectable, toggle, onOpen } = state;
  return (
    <div
      className={`fb-row ${index === active && searching ? 'active' : ''} ${isOn(file.path) ? 'on' : ''}`}
      style={{ paddingInlineStart: 6 + depth * 13 }}
      onClick={() => (selectable ? toggle([file.path], { remove: isOn(file.path) }) : onOpen?.(file))}
      data-tooltip={file.path}
    >
      {selectable && (
        <input
          type="checkbox"
          checked={isOn(file.path)}
          onChange={() => toggle([file.path], { remove: isOn(file.path) })}
          onClick={(event) => event.stopPropagation()}
        />
      )}
      <FileTypeIcon name={file.path} />
      <span className="fb-name">{file.name || file.path.split('/').pop()}</span>
      {/* Where it is, but only while searching — in the tree the indentation
          already says it, and repeating it would be noise on every row. */}
      {searching && <span className="fb-dir">{file.path.split('/').slice(0, -1).join('/')}</span>}
      <FileStatus status={file.status ?? undefined} />
    </div>
  );
}

function FileFolder<T extends BrowserFile>({
  name,
  node,
  folderKey: key,
  depth,
  state,
}: {
  readonly name: string;
  readonly node: FileTree<T>;
  readonly folderKey: string;
  readonly depth: number;
  readonly state: BrowserState<T>;
}) {
  const { closed, isOn, selectable, toggle, setClosed } = state;
  const shut = closed.has(key);
  const paths = pathsUnder(node);
  const allOn = paths.length > 0 && paths.every(isOn);
  return (
    <div className="fb-folder" style={{ paddingInlineStart: 6 + depth * 13 }}>
      {selectable && (
        <input
          type="checkbox"
          checked={allOn}
          // Some but not all: the box says "not everything here", which is
          // a different fact from either ticked or empty.
          ref={(element) => {
            if (element) {
              element.indeterminate = !allOn && paths.some(isOn);
            }
          }}
          onChange={() => toggle(paths, { remove: allOn })}
          onClick={(event) => event.stopPropagation()}
        />
      )}
      <button
        className="fb-folder-head"
        onClick={() =>
          setClosed((previous) => {
            const next = new Set(previous);
            if (next.has(key)) {
              next.delete(key);
            } else {
              next.add(key);
            }
            return next;
          })
        }
      >
        <span className="fb-caret">{shut ? <ChevronRightIcon size={11} /> : <ChevronDownIcon size={11} />}</span>
        <span className="fb-folder-icon">{shut ? <FolderIcon size={12} /> : <FolderOpenIcon size={12} />}</span>
        <span className="fb-name">{name}</span>
        <span className="fb-count">{paths.length}</span>
      </button>
    </div>
  );
}

function fileBrowserSelection(selected: readonly string[], paths: readonly string[], options: { readonly remove: boolean }): string[] {
  const next = new Set(selected);
  for (const path of paths) {
    if (options.remove) {
      next.delete(path);
    } else {
      next.add(path);
    }
  }
  return [...next];
}
