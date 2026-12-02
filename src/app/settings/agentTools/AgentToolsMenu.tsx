// The tool picker's menu (AgentToolsPicker.tsx): the quick choices as a row of toggles at the top, then each tool under
// its group in plain words with its name at the end, the connected MCP servers, and "Add your own…". It is Dropdown's
// menu (dropdown.css) as a multi-choice listbox: the caret stays in the picker's box, which owns the keyboard and
// points at the highlighted row with aria-activedescendant. One tooltip explains the row under the pointer, after a
// rest, or the row the keyboard reaches, at once; each row's explanation is also its description for a screen reader.
import { createPortal } from 'react-dom';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { popupBox, POPUP_GAP } from '../../../ui/Dropdown';
import FittedTooltip from '../../../ui/FittedTooltip';
import { CheckIcon, PlusIcon, WarningTriangleIcon } from '../../../ui/Icons';
import Popup from '../../../ui/Popup';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../../../ui/delayedTooltip';
import { GROUP_KEYS, toolRisk, type ToolGroup } from './agentToolCatalog';
import { presetState, rowToolName, type PickerRow } from './agentToolsModel';

const MENU_HEIGHT_PX = 420;
const POPUP_EDGE_PX = 8;

export interface AgentToolsMenuProps {
  readonly id: string;
  readonly anchor: HTMLElement | undefined;
  readonly rows: readonly PickerRow[];
  readonly selected: readonly string[];
  readonly highlight: number;
  /** The highlight moved by the keyboard: its row's tip shows at once. */
  readonly highlightByKey: boolean;
  /** "Add your own…" was chosen with nothing typed: the box now takes a name, and the row says how. */
  readonly customMode: boolean;
  readonly onHighlight: (index: number) => void;
  readonly onActivate: (row: PickerRow) => void;
  readonly onClose: () => void;
}

/** The id of a row, for aria-activedescendant. */
export function rowId(menuId: string, index: number): string {
  return `${menuId}-row-${index}`;
}

export function AgentToolsMenu(props: AgentToolsMenuProps) {
  const translate = useTranslate();
  const { anchor, rows } = props;
  const [position, setPosition] = useState<{ readonly left: number; readonly minWidth: number } & ReturnType<typeof popupBox>>();
  const tip = useDelayedPlacement(measureRow);
  const [tipText, setTipText] = useState<string>();
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (anchor === undefined) {
      return;
    }
    const rectangle = anchor.getBoundingClientRect();
    setPosition({
      left: Math.max(POPUP_EDGE_PX, rectangle.left),
      minWidth: rectangle.width,
      ...popupBox(rectangle, MENU_HEIGHT_PX + POPUP_GAP, window.innerHeight),
    });
  }, [anchor]);
  // The keyboard's row comes into view and shows its tip at once; the pointer's waits for a rest (onMouseEnter below).
  const { highlight, highlightByKey } = props;
  const { showNow, hide } = tip;
  useLayoutEffect(() => {
    if (!highlightByKey) {
      return;
    }
    const row = listRef.current?.ownerDocument.getElementById(rowId(props.id, highlight));
    if (row === null || row === undefined) {
      hide();
      return;
    }
    row.scrollIntoView?.({ block: 'nearest' });
    setTipText(row.dataset['tip']);
    showNow(row);
  }, [highlight, highlightByKey, position, props.id, showNow, hide]);
  if (position === undefined) {
    return undefined;
  }
  const words = (row: PickerRow): { readonly label: string; readonly tip: string } => rowWords(row, translate, { customMode: props.customMode });
  const option = (row: PickerRow, index: number, children: ReactNode, className: string): ReactNode => {
    const chosen = isChosen(row, props.selected);
    const text = words(row);
    const describedBy = `${rowId(props.id, index)}-tip`;
    return (
      <div
        key={index}
        id={rowId(props.id, index)}
        role="option"
        aria-selected={chosen}
        aria-describedby={describedBy}
        data-tip={text.tip}
        className={`${className}${index === props.highlight ? ' highlight' : ''}${chosen ? ' selected' : ''}`}
        onMouseEnter={(event) => {
          props.onHighlight(index);
          setTipText(text.tip);
          tip.show(event.currentTarget);
        }}
        onMouseLeave={tip.hide}
        // The box keeps the caret, so typing goes on filtering after a pick.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => props.onActivate(row)}
      >
        {children}
      </div>
    );
  };
  const presets = rows.flatMap((row, index) => (row.kind === 'preset' ? [{ row, index }] : []));
  let lastGroup: string | undefined;
  return (
    <Popup
      mode="popover"
      anchor={anchor}
      within={anchor}
      onClose={props.onClose}
      id={props.id}
      className="dd-popup agent-tools-menu"
      style={{ ...position, width: 'max-content', maxWidth: window.innerWidth - position.left - POPUP_EDGE_PX }}
      role="listbox"
      label={translate('settings.agents.tools.menu')}
    >
      <div ref={listRef} className="agent-tools-list" role="presentation">
        {presets.length > 0 && (
          <>
            <div className="dd-group-label">{translate('settings.agents.tools.group.presets')}</div>
            <div className="agent-tools-presets" role="presentation">
              {presets.map(({ row, index }) =>
                option(
                  row,
                  index,
                  <>
                    {isChosen(row, props.selected) && <CheckIcon size={11} />}
                    <span>{words(row).label}</span>
                  </>,
                  `agent-tools-preset agent-tools-preset-${row.kind === 'preset' ? presetState(row.preset, props.selected) : 'off'}`,
                ),
              )}
            </div>
          </>
        )}
        {rows.map((row, index) => {
          if (row.kind === 'preset') {
            return undefined;
          }
          const group = rowGroup(row);
          const heading = group === lastGroup ? undefined : <div className="dd-group-label">{translate(groupKey(group))}</div>;
          lastGroup = group;
          const name = rowToolName(row);
          const risky = name !== undefined && toolRisk(name) !== 'safe';
          return (
            <div key={index} role="presentation">
              {heading}
              {option(
                row,
                index,
                <>
                  {row.kind === 'add' && (
                    <span className="dd-icon">
                      <PlusIcon size={12} />
                    </span>
                  )}
                  <span className="dd-option-label">{words(row).label}</span>
                  {risky && (
                    <span className="agent-tools-caution" aria-label={translate('settings.agents.tools.caution')} role="img">
                      <WarningTriangleIcon size={11} />
                    </span>
                  )}
                  {name !== undefined && <span className="dd-hint agent-tools-name">{name}</span>}
                  {/* The check ends the row, so labels line up down the start edge. */}
                  <span className="dd-check">{isChosen(row, props.selected) && <CheckIcon size={12} />}</span>
                </>,
                'dd-option agent-tools-option',
              )}
            </div>
          );
        })}
      </div>
      {/* Each row's explanation, for a screen reader: hidden, so it is no part of the listbox or of a row's name, and still
          read as the row's description. */}
      <div hidden>
        {rows.map((row, index) => (
          <span key={index} id={`${rowId(props.id, index)}-tip`}>
            {words(row).tip}
          </span>
        ))}
      </div>
      {tip.value !== undefined &&
        tipText !== undefined &&
        createPortal(
          <FittedTooltip className="settings-info-tip" preferred="right" role="tooltip" hidden anchor={tip.value}>
            {tipText}
          </FittedTooltip>,
          tooltipHost(anchor),
        )}
    </Popup>
  );
}

type MenuGroup = ToolGroup | 'connected' | 'own';

function rowGroup(row: Exclude<PickerRow, { readonly kind: 'preset' }>): MenuGroup {
  switch (row.kind) {
    case 'tool':
      return row.tool.group;
    case 'server':
      return 'connected';
    case 'add':
      return 'own';
    default: {
      const exhaustive: never = row;
      return exhaustive;
    }
  }
}

function groupKey(group: MenuGroup): MessageKey {
  switch (group) {
    case 'connected':
      return 'settings.agents.tools.group.connected';
    case 'own':
      return 'settings.agents.tools.group.own';
    case 'look':
    case 'change':
    case 'run':
    case 'web':
    case 'delegate':
      return GROUP_KEYS[group];
    default: {
      const exhaustive: never = group;
      return exhaustive;
    }
  }
}

function isChosen(row: PickerRow, selected: readonly string[]): boolean {
  if (row.kind === 'preset') {
    return presetState(row.preset, selected) === 'on';
  }
  const name = rowToolName(row);
  return name !== undefined && selected.includes(name);
}

function rowWords(
  row: PickerRow,
  translate: ReturnType<typeof useTranslate>,
  options: { readonly customMode: boolean },
): { readonly label: string; readonly tip: string } {
  switch (row.kind) {
    case 'preset':
      return { label: translate(row.preset.labelKey), tip: translate(row.preset.tipKey) };
    case 'tool':
      return { label: translate(row.tool.labelKey), tip: translate(row.tool.tipKey) };
    case 'server':
      return {
        label: translate('settings.agents.tools.server', { server: row.choice.server }),
        tip: translate('settings.agents.tools.serverTip', { server: row.choice.server }),
      };
    case 'add': {
      const tip = translate('settings.agents.tools.addTip');
      if (row.typed !== '') {
        return { label: translate('settings.agents.tools.addTyped', { name: row.typed }), tip };
      }
      return { label: translate(options.customMode ? 'settings.agents.tools.addTyping' : 'settings.agents.tools.add'), tip };
    }
    default: {
      const exhaustive: never = row;
      return exhaustive;
    }
  }
}

function measureRow(element: HTMLElement): TooltipAnchor {
  assert(element.isConnected, 'AgentToolsMenu: a tip names a row on screen');
  return tooltipAnchor(element.getBoundingClientRect());
}
