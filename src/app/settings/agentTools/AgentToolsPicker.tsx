// The Tools field of the agent form (AgentForm.tsx): the chosen tools as chips in one field, each with its own remove,
// and a menu of quick choices and tools in plain words (AgentToolsMenu.tsx), so a designer never has to know a tool's
// name. Typing filters the menu; a name the menu does not list is added as typed ("Add your own…"), after the check a
// save makes (agentToolsModel.ts), and a refused name is a toast, never a paragraph. Nothing chosen means Claude's
// default tools, and the empty box says so. Tools that change files or run commands wear a caution mark with a tip.
// Built on MultiSelect's field (multiSelect.css) and Dropdown's menu; never a native select (AGENTS.md "Dropdowns").
//
// Keyboard: the box is the combobox. Down and Up walk the rows (opening the menu), Enter acts on the highlighted row,
// Escape closes the menu, Backspace in an empty box takes the last chip off.
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { assert } from '../../../../shared/core/assert';
import { PROJECT_AGENT_LIMITS } from '../../../../shared/properties/projectAgents';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../../ui/errorNotices';
import { ChevronDownIcon, CloseIcon, WarningTriangleIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import { toolRisk, type ServerChoice } from './agentToolCatalog';
import { AgentToolsMenu, rowId } from './AgentToolsMenu';
import { customTool, pickerRows, togglePreset, toggleTool, type CustomToolProblem, type PickerRow } from './agentToolsModel';
import '../../../ui/multiSelect.css';
import './agentToolsPicker.css';

export interface AgentToolsPickerProps {
  /** The box's id, which the field's label names. */
  readonly id: string;
  readonly value: readonly string[];
  readonly servers: readonly ServerChoice[];
  readonly invalid: boolean;
  /** The id of the field's explanation, for a screen reader. */
  readonly describedBy?: string | undefined;
  readonly onChange: (tools: readonly string[]) => void;
}

const PROBLEM_KEYS = {
  empty: 'settings.agents.tools.error.format',
  format: 'settings.agents.tools.error.format',
  'too-long': 'settings.agents.tools.error.tooLong',
  duplicate: 'settings.agents.tools.error.duplicate',
  'too-many': 'settings.agents.tools.error.tooMany',
} as const satisfies Readonly<Record<CustomToolProblem, MessageKey>>;

export function AgentToolsPicker(props: AgentToolsPickerProps) {
  const translate = useTranslate();
  const { value, onChange } = props;
  assert(value.length <= PROJECT_AGENT_LIMITS.toolsMax, 'AgentToolsPicker: the selection is within the tool limit');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // The keyboard's row; -1 until a key or the pointer picks one, so the first Down lands on the first row.
  const [highlight, setHighlight] = useState(-1);
  const [highlightByKey, setHighlightByKey] = useState(false);
  const [customMode, setCustomMode] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuId = useId();
  const rows = useMemo(() => pickerRows(query, props.servers, (tool) => translate(tool.labelKey)), [query, props.servers, translate]);
  const current = Math.min(highlight, rows.length - 1);
  const addTyped = (typed: string): void => {
    if (typed.trim() === '') {
      // "Add your own…" with nothing typed: the box takes the name, and its placeholder says what one looks like.
      setCustomMode(true);
      inputRef.current?.focus();
      return;
    }
    const result = customTool(typed, value);
    if (result.ok) {
      onChange([...value, result.name]);
      setQuery('');
      setCustomMode(false);
    } else {
      reportErrorToast(translate(PROBLEM_KEYS[result.problem], { count: limitOf(result.problem) }));
    }
  };
  const activate = (row: PickerRow): void => {
    switch (row.kind) {
      case 'preset':
        onChange(togglePreset(row.preset.id, value));
        return;
      case 'tool':
        choose(row.tool.name);
        return;
      case 'server':
        choose(row.choice.name);
        return;
      case 'add':
        addTyped(row.typed);
        return;
      default: {
        const exhaustive: never = row;
        return exhaustive;
      }
    }
  };
  const choose = (name: string): void => {
    const next = toggleTool(name, value);
    if (next === value) {
      reportErrorToast(translate('settings.agents.tools.error.tooMany', { count: PROJECT_AGENT_LIMITS.toolsMax }));
      return;
    }
    onChange(next);
    setQuery('');
  };
  const move = (step: 1 | -1): void => {
    setOpen(true);
    setHighlightByKey(true);
    setHighlight(open ? Math.max(0, Math.min(current + step, rows.length - 1)) : 0);
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    switch (event.key) {
      case 'Backspace':
        if (query === '' && value.length > 0) {
          event.preventDefault();
          onChange(value.slice(0, -1));
        }
        return;
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        return;
      case 'Enter': {
        event.preventDefault();
        const row = current < 0 ? undefined : rows[current];
        if (open && row !== undefined) {
          activate(row);
        } else if (query.trim() !== '') {
          addTyped(query);
        } else {
          setOpen(true);
        }
        return;
      }
      case 'Escape':
        if (open) {
          // The menu closes first; a second Escape reaches the dialog.
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          setCustomMode(false);
        }
        return;
      default:
        return;
    }
  };
  const placeholder = customMode ? translate('settings.agents.tools.customPlaceholder') : translate('settings.agents.tools.placeholder');
  return (
    <div
      ref={fieldRef}
      className={`multi-select has-chevron agent-tools-field${open ? ' is-open' : ''}${value.length > 0 ? ' has-values' : ''}`}
      data-invalid={props.invalid ? '' : undefined}
      onMouseDown={(event) => {
        // A press on the field (not a chip's remove) puts the caret in its box.
        if (event.target === event.currentTarget) {
          event.preventDefault();
          inputRef.current?.focus();
          setOpen(true);
        }
      }}
    >
      {value.map((tool, index) => (
        <span key={`${tool}-${index}`} className="multi-select-chip agent-tools-chip">
          {toolRisk(tool) !== 'safe' && (
            <TipAnchor text={translate(toolRisk(tool) === 'runs-commands' ? 'settings.agents.tools.cautionCommands' : 'settings.agents.tools.cautionFiles')}>
              <span className="agent-tools-caution" role="img" aria-label={translate('settings.agents.tools.caution')}>
                <WarningTriangleIcon size={10} />
              </span>
            </TipAnchor>
          )}
          <span className="agent-tools-chip-name">{tool}</span>
          <button
            type="button"
            aria-label={translate('ui.multiSelect.remove', { label: tool })}
            onClick={() => {
              onChange(value.filter((_, at) => at !== index));
              inputRef.current?.focus();
            }}
          >
            <CloseIcon size={9} />
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        id={props.id}
        className="multi-select-input"
        role="combobox"
        aria-expanded={open}
        aria-controls={menuId}
        aria-autocomplete="list"
        aria-activedescendant={open && current >= 0 ? rowId(menuId, current) : undefined}
        aria-invalid={props.invalid ? true : undefined}
        aria-describedby={props.describedBy}
        value={query}
        placeholder={value.length === 0 || customMode ? placeholder : ''}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
          setHighlightByKey(false);
          setOpen(true);
        }}
        onFocus={() => {
          setOpen(true);
          setHighlight(-1);
        }}
        onBlur={() => setCustomMode(false)}
        onKeyDown={onKey}
      />
      <button
        type="button"
        className="multi-select-chevron"
        aria-label={translate(open ? 'ui.multiSelect.closeOptions' : 'ui.multiSelect.openOptions')}
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          setOpen(!open);
          inputRef.current?.focus();
        }}
      >
        <ChevronDownIcon size={11} />
      </button>
      {open && (
        <AgentToolsMenu
          id={menuId}
          anchor={fieldRef.current ?? undefined}
          rows={rows}
          selected={value}
          highlight={current}
          highlightByKey={highlightByKey}
          customMode={customMode}
          onHighlight={(index) => {
            setHighlight(index);
            setHighlightByKey(false);
          }}
          onActivate={activate}
          onClose={() => {
            setOpen(false);
            setCustomMode(false);
          }}
        />
      )}
    </div>
  );
}

function limitOf(problem: CustomToolProblem): number {
  return problem === 'too-many' ? PROJECT_AGENT_LIMITS.toolsMax : PROJECT_AGENT_LIMITS.toolCharsMax;
}
