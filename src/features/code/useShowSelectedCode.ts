// Which code the Code panel scrolls to, and when it leaves the scroll alone.
//
// The panel shows what a person asks to see: an element picked somewhere else (the canvas, the breadcrumbs, a new
// element), and a refusal's 'Show in code'. It does not scroll for a selection made in the code itself: a click there
// selects the element around it and typing selects the one at the caret, and going to that element's first line would
// take the person away from the line they are on. Nor for a page read again: an edit made elsewhere moves the selected
// element's code and may give it a new id (followedSelection), and the person may be reading another part of the file.
//
// Where the selection came from is asked directly, by the place last clicked or typed at. Focus does not tell: it can
// stay in the code while an element is picked elsewhere, and the find panel holds it too.
import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react';
import type { EditorModel } from '../../editor/pageView';
import { followedSelection } from '../../editor/templateCodeRow';
import type { CodeEditorHandle } from '../../ui/CodeEditor';
import { selectionAtOffset, type SourceRange } from './codePanelModel';

/** What the panel showed last: an element of a file, in the model it was read from. */
interface ShownCode {
  readonly relativePath: string;
  readonly model: EditorModel | undefined;
  readonly selectedId: string | undefined;
}

/** The place last clicked or typed at, in the source it was a place of. */
interface CodePlace {
  readonly source: string;
  readonly offset: number;
  /** For typed code, the model it left behind: until the text is read again, that model's offsets are of other text. */
  readonly modelBefore: EditorModel | undefined;
}

interface ShowSelectedCodeProps {
  readonly handle: MutableRefObject<CodeEditorHandle | undefined>;
  readonly source: string;
  readonly relativePath: string;
  readonly model: EditorModel | undefined;
  readonly selectedId: string | undefined;
  /** Each new object is a new ask, also for the range shown last. */
  readonly revealRange: SourceRange | undefined;
  readonly activeRange: SourceRange | undefined;
}

export function useShowSelectedCode(props: ShowSelectedCodeProps): {
  readonly noteClick: (offset: number) => void;
  readonly noteTyping: (typed: string, offset: number) => void;
} {
  const { handle, source, relativePath, model, selectedId, revealRange, activeRange } = props;
  const shown = useRef<ShownCode | undefined>(undefined);
  const revealShown = useRef<SourceRange | undefined>(undefined);
  const place = useRef<CodePlace | undefined>(undefined);
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    const now: ShownCode = { relativePath, model, selectedId };
    const show = (range: SourceRange, at: 'center' | 'nearest'): void => {
      shown.current = now;
      place.current = undefined;
      scrolled.current = true;
      handle.current?.showRange(range, at);
    };
    if (revealRange !== undefined && revealRange !== revealShown.current) {
      revealShown.current = revealRange;
      show(revealRange, 'center');
      return;
    }
    const inCode = place.current?.source === source ? place.current : undefined;
    if (inCode?.modelBefore !== undefined && inCode.modelBefore === model) {
      return; // The typed text is being read: the selection is settled with its model.
    }
    const same = isShown(shown.current, now);
    if (activeRange === undefined) {
      // The selection was cleared, or its code has not been read yet. What is picked next is shown, also when it is the
      // element shown before or the one at the place last clicked.
      if (shown.current !== undefined && !same) {
        shown.current = undefined;
        place.current = undefined;
      }
      return;
    }
    if (same) {
      shown.current = now;
      return;
    }
    if (inCode !== undefined && model !== undefined && selectionAtOffset(model, inCode.offset) === selectedId) {
      shown.current = now;
      return;
    }
    // The first element shown gets the middle of the view; after that the view moves no further than it must.
    show(activeRange, scrolled.current ? 'nearest' : 'center');
  }, [handle, source, relativePath, model, selectedId, revealRange, activeRange]);
  const noteClick = useCallback((offset: number) => void (place.current = { source, offset, modelBefore: undefined }), [source]);
  const noteTyping = useCallback((typed: string, offset: number) => void (place.current = { source: typed, offset, modelBefore: model }), [model]);
  return { noteClick, noteTyping };
}

/** Whether `now` selects the element shown already, by its own id or by the one a newer model gave it. */
function isShown(before: ShownCode | undefined, now: ShownCode): boolean {
  if (before === undefined || before.relativePath !== now.relativePath) {
    return false;
  }
  if (before.selectedId === now.selectedId) {
    return true;
  }
  if (before.selectedId === undefined || before.model === undefined || now.model === undefined || before.model === now.model) {
    return false;
  }
  return followedSelection(before.model, now.model, before.selectedId) === now.selectedId;
}
