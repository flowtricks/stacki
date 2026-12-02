// Undo and Redo in the title bar, for a hand with no keyboard: an iPad editor has no ⌘Z, and a deletion made by a stray
// touch had no way back (issue 111). They take the same steps the keys do (`stepHistory`), through the same history, so a
// step is refused for a client exactly as the key is: an admin's step stays an admin's to take back.
//
// Who sees them: on a touch screen only (studio.css), every role that may change the page. A read only role has made no change to take back, so it has no
// buttons, as it has no key (useEditorKeys.ts). A button is disabled while there is nothing to take, and for a client while
// the newest step is an admin's, instead of failing when pressed.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { readOnlyEditor } from '../../../vendor/stacki/shared/properties/projectRoles';
import { currentDesktopPlatform, shortcutLabel } from '../../../vendor/stacki/src/lib/shortcutLabel';
import { useTranslate } from '../../../vendor/stacki/src/lib/i18n/useTranslate';
import { RedoIcon, ResetIcon } from '../../../vendor/stacki/src/ui/Icons';
import { useShortcutTip } from '../../../vendor/stacki/src/ui/shortcutTip';
import type { SharedDocument } from '../collaboration/useDocument';
import { stepHistory } from '../navigator/useEditorKeys';
import { useStudioRole } from '../roles/useEditorRole';

interface Props {
  readonly document: SharedDocument | undefined;
  readonly report: (error: unknown) => void;
}

export function UndoRedoButtons({ document, report }: Props) {
  const role = useStudioRole();
  // Stable between renders for one document, so React subscribes once and not on every render.
  const subscribe = useCallback((listener: () => void) => document?.history.subscribe(listener) ?? (() => {}), [document]);
  const read = useCallback(() => document?.history.availability() ?? NOTHING, [document]);
  const available = useSyncExternalStore(subscribe, read, () => NOTHING);
  // "View as" changes who may take which step, with no step taken: the answer is read again.
  useEffect(() => document?.history.announce(), [document, role]);
  if (document === undefined || readOnlyEditor(role.editorOff)) {
    return undefined;
  }
  return (
    <div className="studio-undo-redo">
      <HistoryButton direction="undo" enabled={available.undo} step={() => stepHistory(document, 'undo', report)} />
      <HistoryButton direction="redo" enabled={available.redo} step={() => stepHistory(document, 'redo', report)} />
    </div>
  );
}

const NOTHING = { undo: false, redo: false } as const;

function HistoryButton({ direction, enabled, step }: { readonly direction: 'undo' | 'redo'; readonly enabled: boolean; readonly step: () => void }) {
  const translate = useTranslate();
  const label = translate(direction === 'undo' ? 'menu.edit.undo' : 'menu.edit.redo');
  const platform = currentDesktopPlatform();
  // Redo is ⇧⌘Z on a Mac and Ctrl+Shift+Z elsewhere; Ctrl+Y works too and is not named, one chord being enough to learn.
  const shortcut = shortcutLabel('Z', direction === 'undo' ? 'primary' : 'primary-shift', platform);
  const { props, tip } = useShortcutTip(label, shortcut);
  const Icon = direction === 'undo' ? ResetIcon : RedoIcon;
  return (
    <>
      <button type="button" className="titlebar-btn studio-history-btn" aria-label={label} disabled={!enabled} onClick={step} {...props}>
        <Icon size={16} />
      </button>
      {tip}
    </>
  );
}
