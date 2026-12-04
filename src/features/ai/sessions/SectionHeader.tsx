// A section's header in the sessions list: its name, how many chats it shows and a chevron that folds the rows away, with a "⋯" menu on
// hover (rename, delete) and a double click to rename in place. A section is moved by dragging its header (the shared
// insertion line shows where it lands), or with Alt+Up and Alt+Down on the focused header; never by menu arrows. The implicit first section
// ("No section") has no stored state, so it has a name only: it cannot fold, rename or be deleted.
import { useEffect, type HTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type RefCallback } from 'react';
import type { ChatSection } from '../../../../shared/properties/ai/chatModel';
import type { Translator } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { confirmDialog } from '../../../ui/ConfirmDialog';
import { ChevronDownIcon, ChevronRightIcon, MoreIcon, PencilIcon, TrashIcon } from '../../../ui/Icons';
import Menu, { useMenuTrigger } from '../../../ui/Menu';
import type { MenuEntry } from '../../../ui/Menu';
import { collapseSection, deleteSection, moveSection, renameSection } from '../aiStore';
import { RenameField } from './RenameField';
import { SECTION_NAME_CHARS_MAX, sectionStep } from './sessionsModel';

/** The header's part of the section drag (SessionsView.tsx): its row handlers and its drop mark. */
export interface SectionReorder {
  readonly rowProps: HTMLAttributes<HTMLElement> & { readonly ref: RefCallback<HTMLElement> };
  readonly className: string;
}

export interface SectionHeaderProps {
  /** Undefined for a header that cannot move (the implicit first section). */
  readonly reorder?: SectionReorder | undefined;
  readonly name: string;
  /** Undefined for the implicit first section. */
  readonly section: ChatSection | undefined;
  readonly sections: readonly ChatSection[];
  /** How many chats the section holds, archived ones included; the delete question says so. */
  readonly chatCount: number;
  /** How many chats the section lists now (the filter applied, archived ones left out): the dim number after the name. */
  readonly shownCount: number;
  readonly collapsed: boolean;
  readonly renaming: boolean;
  readonly onRenameStart: () => void;
  readonly onRenameEnd: () => void;
}

export function SectionHeader(props: SectionHeaderProps) {
  const { section } = props;
  const translate = useTranslate();
  const trigger = useMenuTrigger();
  // Renaming replaces the header, and its menu with it, before the menu can report that it closed.
  const { close: closeMenu } = trigger;
  const { renaming } = props;
  useEffect(() => {
    if (renaming) {
      closeMenu();
    }
  }, [renaming, closeMenu]);
  if (section === undefined) {
    return (
      <div className="ai-section-head is-static">
        <span className="ai-section-name">{props.name}</span>
        <span className="ai-section-count">{props.shownCount}</span>
      </div>
    );
  }
  if (props.renaming) {
    return (
      <div className="ai-section-head is-renaming">
        <RenameField
          initial={section.name}
          limit={SECTION_NAME_CHARS_MAX}
          label={translate('ai.sessions.sectionName')}
          className="ai-section-rename"
          onCommit={(name) => {
            props.onRenameEnd();
            void renameSection(section.id, name);
          }}
          onCancel={props.onRenameEnd}
        />
      </div>
    );
  }
  return (
    <div {...props.reorder?.rowProps} className={`ai-section-head${trigger.open ? ' has-menu' : ''} ${props.reorder?.className ?? ''}`}>
      <button
        className="ai-section-toggle"
        data-drag-through=""
        aria-expanded={!props.collapsed}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        onKeyDown={(event) => moveSectionByKey(event, props.sections, section)}
        onClick={() => void collapseSection(section.id, { collapsed: !props.collapsed })}
        onDoubleClick={props.onRenameStart}
        data-tooltip={
          props.collapsed ? translate('ai.sessions.showSection', { name: section.name }) : translate('ai.sessions.hideSection', { name: section.name })
        }
      >
        <span className="ai-section-name">{section.name}</span>
        <span className="ai-section-count">{props.shownCount}</span>
        {props.collapsed ? <ChevronRightIcon size={11} className="icon-mirror-rtl" /> : <ChevronDownIcon size={11} />}
      </button>
      <button
        ref={trigger.ref}
        className="ai-row-more"
        aria-label={translate('ai.sessions.actionsFor', { name: section.name })}
        aria-haspopup="menu"
        aria-expanded={trigger.open}
        onClick={trigger.toggle}
      >
        <MoreIcon size={14} />
      </button>
      <Menu
        open={trigger.open}
        anchor={trigger.anchor}
        label={translate('ai.sessions.actionsMenu', { name: section.name })}
        placement="below-end"
        entries={trigger.open ? sectionMenuEntries(props, section, translate) : []}
        onClose={trigger.close}
      />
    </div>
  );
}

// Alt+Up and Alt+Down on a focused header move its section a place, as a drag of the header does.
function moveSectionByKey(event: ReactKeyboardEvent<HTMLButtonElement>, sections: readonly ChatSection[], section: ChatSection): void {
  if (!event.altKey) {
    return;
  }
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const step = sectionStep(sections, section.id, event.key === 'ArrowUp' ? 'up' : 'down');
  if (step !== undefined) {
    void moveSection(section.id, step);
  }
}

function sectionMenuEntries(props: SectionHeaderProps, section: ChatSection, translate: Translator): readonly MenuEntry[] {
  return [
    {
      kind: 'item',
      id: 'rename',
      label: translate('ai.sessions.rename'),
      icon: <PencilIcon size={14} />,
      shortcut: 'R',
      accelerator: 'r',
      onSelect: props.onRenameStart,
    },
    { kind: 'divider', id: 'divider-delete' },
    {
      kind: 'item',
      id: 'delete',
      label: translate('ai.sessions.deleteSection'),
      icon: <TrashIcon size={14} />,
      shortcut: 'D',
      accelerator: 'd',
      danger: true,
      onSelect: () => void confirmDeleteSection(section, props.chatCount, translate),
    },
  ];
}

export async function confirmDeleteSection(section: ChatSection, chatCount: number, translate: Translator): Promise<void> {
  const answer = await confirmDialog({
    title: translate('ai.sessions.deleteSection.title', { name: section.name }),
    body: chatCount === 0 ? translate('ai.sessions.deleteSection.empty') : translate('ai.sessions.deleteSection.body', { count: chatCount }),
    confirmLabel: translate('ai.sessions.deleteSection'),
    danger: true,
  });
  if (answer === true) {
    await deleteSection(section.id);
  }
}
