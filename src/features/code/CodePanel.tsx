import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { Extension } from '@codemirror/state';
import { baseName, type ExplorerPath } from '../../../shared/ipc/fileExplorer';
import type { EditorModel } from '../../editor/pageView';
import {
  componentSourceRanges,
  offeredNodeOf,
  type CodeAddRequest,
  sourceLineLabel,
  selectionAtOffset,
  sourceRangeForSelection,
  textSelectionOf,
  type SourceRange,
} from './codePanelModel';
import { useShowSelectedCode } from './useShowSelectedCode';
import CodeEditor, { type CodeEditorHandle, type CodeEditorSelection } from '../../ui/CodeEditor';
import type { MenuEntry } from '../../ui/Menu';
import { PointerMenu, type PointerMenuPoint } from '../../ui/PointerMenu';
import { formatShortcutLabel, useCodeFormat, type CodeFormatNoticeKind } from '../../ui/useCodeFormat';
import { useShortcutTip } from '../../ui/shortcutTip';
import { SparkleIcon } from '../../ui/Icons';
import { currentDesktopPlatform, isAddToChatKey, shortcutLabel } from '../../lib/shortcutLabel';
import { PanelHeader } from '../../ui/PanelHeader';
import { useTranslate } from '../../lib/i18n/useTranslate';

interface CodePanelProps {
  readonly source: string;
  readonly relativePath: string;
  readonly model: EditorModel | undefined;
  readonly selectedId: string | undefined;
  /** Code to show instead of the whole selected element: what a refusal's 'Show in code' points at. A new object is a new ask, and scrolls to it again. */
  readonly revealRange?: SourceRange | undefined;
  readonly onChange: (source: string, position: number) => void;
  readonly onSelect: (id: string) => void;
  readonly onOpenComponent: (name: string, id: string) => void;
  /** More editor behaviour from the caller, read when the editor is made (the CSS chips of the page's `<style>` blocks). */
  readonly extensions?: Extension | undefined;
  /** What the editor draws beside its code with those extensions (the chips' popups). */
  readonly overlay?: ReactNode;
  /** "Add to chat" for what is selected here: the selected text, else the highlighted element. Absent where there is no AI panel. */
  readonly onAddToChat?: ((request: CodeAddRequest) => void) | undefined;
  /**
   * Format for the page, with the project's own formatter: ⇧⌥F while the editor has the cursor, and the right-click
   * menu. By hand only: the page saves itself as it is typed, so nothing formats it on save. Absent for a page outside
   * the project.
   */
  readonly format?: CodePanelFormat | undefined;
}

export interface CodePanelFormat {
  readonly projectPath: string;
  readonly path: ExplorerPath;
  readonly notify: (message: string, kind: CodeFormatNoticeKind) => void;
}

export default function CodePanel(props: CodePanelProps) {
  const translate = useTranslate();
  const { source, relativePath, model, selectedId, revealRange, onChange, onSelect, onOpenComponent, extensions, overlay, onAddToChat, format } = props;
  const selectionRange = useMemo(() => sourceRangeForSelection(model, selectedId, source.length), [model, selectedId, source.length]);
  const activeRange = revealRange ?? selectionRange;
  const components = useMemo(() => componentSourceRanges(model?.nodes ?? [], source), [model, source]);
  const handle = useRef<CodeEditorHandle | undefined>(undefined);
  const { noteClick, noteTyping } = useShowSelectedCode({ handle, source, relativePath, model, selectedId, revealRange, activeRange });
  const formatting = useCodeFormat(format === undefined ? undefined : { ...format, name: baseName(format.path), readText: () => source, handle });
  const onFormat = format === undefined ? undefined : () => void formatting.run('manual');
  const chat = useCodeSelection({ source, relativePath, model, selectedId, revealRange, activeRange, onAddToChat, onFormat });
  const lineLabel = sourceLineLabel(source, chat.textRange ?? activeRange);
  return (
    <section className="code-panel" onKeyDown={chat.onKeyDown}>
      <PanelHeader
        title={translate('workspace.code.title')}
        actions={
          <>
            <span className="code-panel-path" data-tooltip={relativePath}>
              {/* Cut from the start so the file name stays visible; styles.css says how. */}
              <bdi dir="ltr">{relativePath}</bdi>
            </span>
            {lineLabel && <span className="code-panel-lines">{lineLabel}</span>}
            {onAddToChat !== undefined && chat.selection !== undefined && <AddToChatButton onAdd={chat.add} />}
          </>
        }
      />
      <div className="code-panel-editor" onContextMenu={chat.onContextMenu}>
        <CodeEditor
          language="astro"
          value={source}
          activeRange={activeRange}
          componentRanges={components}
          onChange={(next, position) => {
            noteTyping(next, position);
            onChange(next, position);
          }}
          onPositionChange={(position) => {
            noteClick(position);
            const id = model === undefined ? undefined : selectionAtOffset(model, position);
            if (id !== undefined) {
              onSelect(id);
            }
          }}
          onOpenComponent={onOpenComponent}
          onSelectionChange={chat.onSelectionChange}
          extensions={extensions}
          handle={handle}
          onFormat={onFormat}
        />
        {overlay}
        {chat.menu}
      </div>
    </section>
  );
}

// What "Add to chat" takes here, and the three ways to ask for it: the header's button, ⌘L and the right-click menu.
// The same menu offers Format when the page can be formatted.
function useCodeSelection(
  props: Pick<CodePanelProps, 'source' | 'relativePath' | 'model' | 'selectedId' | 'revealRange' | 'onAddToChat'> & {
    readonly activeRange: SourceRange | undefined;
    readonly onFormat: (() => void) | undefined;
  },
) {
  const translate = useTranslate();
  const { source, relativePath, model, selectedId, revealRange, activeRange, onAddToChat, onFormat } = props;
  const [selected, setSelected] = useState<CodeEditorSelection | undefined>(undefined);
  const [menuAt, setMenuAt] = useState<PointerMenuPoint | undefined>(undefined);
  useEffect(() => {
    setSelected(undefined);
    setMenuAt(undefined);
  }, [relativePath]);
  // A selection made in other text (an undo, a save from outside) selects nothing here.
  const textRange = selected !== undefined && selected.source === source ? selected : undefined;
  const range = textRange ?? revealRange;
  const text = range === undefined ? undefined : textSelectionOf(source, range);
  // With no text selected, it is the selected element, which the shell reads the way every "Add to chat" does.
  const element =
    range !== undefined || activeRange === undefined || selectedId === undefined || offeredNodeOf(model, selectedId) === undefined ? undefined : selectedId;
  const selection: CodeAddRequest | undefined =
    text !== undefined ? { kind: 'text', selection: text } : element === undefined ? undefined : { kind: 'node', id: element };
  const add = (): void => {
    if (selection !== undefined) {
      onAddToChat?.(selection);
    }
  };
  const platform = currentDesktopPlatform();
  const entries: MenuEntry[] = [];
  if (onFormat !== undefined) {
    entries.push({
      kind: 'item',
      id: 'format',
      label: translate('workspace.files.editor.format'),
      shortcut: formatShortcutLabel(platform),
      onSelect: onFormat,
    });
  }
  if (onAddToChat !== undefined && selection !== undefined) {
    entries.push({
      kind: 'item',
      id: 'add-to-chat',
      label: translate('workspace.code.addToChat'),
      shortcut: shortcutLabel('L', 'primary', platform),
      onSelect: add,
    });
  }
  return {
    textRange,
    selection,
    add,
    onSelectionChange: setSelected,
    onKeyDown: (event: KeyboardEvent): void => {
      if (onAddToChat !== undefined && !event.defaultPrevented && isAddToChatKey(event.nativeEvent, currentDesktopPlatform())) {
        // Taken here, so the app does not add the element a second time.
        event.preventDefault();
        add();
      }
    },
    onContextMenu: (event: MouseEvent): void => {
      if (entries.length > 0) {
        event.preventDefault();
        setMenuAt({ left: event.clientX, top: event.clientY });
      }
    },
    menu:
      menuAt === undefined || entries.length === 0 ? undefined : (
        <PointerMenu at={menuAt} label={translate('workspace.code.title')} onClose={() => setMenuAt(undefined)} entries={entries} />
      ),
  };
}

function AddToChatButton({ onAdd }: { readonly onAdd: () => void }) {
  const translate = useTranslate();
  const shortcut = shortcutLabel('L', 'primary', currentDesktopPlatform());
  const label = translate('workspace.code.addToChat');
  const { props, tip } = useShortcutTip(label, shortcut);
  return (
    <>
      <button
        type="button"
        className="ghost code-panel-add"
        aria-label={label}
        // The press leaves the editor's selection where it is.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onAdd}
        {...props}
      >
        <SparkleIcon size={14} />
      </button>
      {tip}
    </>
  );
}
