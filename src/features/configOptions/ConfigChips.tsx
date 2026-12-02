// A list option as chips (hosts, packages, browser targets): each item one chip with its own remove button, a
// field (or, with suggestions, a searchable menu) to add one, and Alt with the arrow keys to move the focused chip.
// Every edit proposes the whole new list; emptied, the option goes. A text-or-list option (`vite.build.cssTarget`)
// is written as text while it holds one item, as Astro and Vite take either.
import { useState, type KeyboardEvent } from 'react';
import { parseTextValue } from '../../../shared/properties/configOptions/textFormats';
import type { ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { CloseIcon } from '../../ui/Icons';
import type { ControlProps } from './ConfigControls';
import { fallbackText, optionLabel } from './configText';

const ADD = '\u0000add';

function itemsOf(value: ConfigLiteral | undefined): readonly string[] {
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item: ConfigLiteral) => (typeof item === 'string' ? [item] : []));
  }
  return [];
}

function moved(items: readonly string[], index: number, by: -1 | 1): readonly string[] {
  const target = index + by;
  if (target < 0 || target >= items.length) {
    return items;
  }
  const next = [...items];
  const [item] = next.splice(index, 1);
  if (item !== undefined) {
    next.splice(target, 0, item);
  }
  return next;
}

export function ChipsControl({ option, view, disabled, propose, suggestions }: ControlProps & { readonly suggestions: readonly string[] | undefined }) {
  const translate = useTranslate();
  const items = itemsOf(view.state === 'value' ? view.value : undefined);
  const [draft, setDraft] = useState('');
  const label = optionLabel(translate, option);
  const send = (next: readonly string[]): void => {
    if (next.length === 0) {
      propose([{ id: option.id, value: undefined }]);
    } else if (option.type.kind === 'textOrList' && next.length === 1 && next[0] !== undefined) {
      propose([{ id: option.id, value: next[0] }]);
    } else {
      propose([{ id: option.id, value: [...next] }]);
    }
  };
  const valid = (text: string): string | undefined => {
    try {
      return parseTextValue(option.formats.value, text);
    } catch {
      return undefined;
    }
  };
  const add = (text: string): void => {
    const trimmed = text.trim();
    if (trimmed === '' || items.includes(trimmed)) {
      setDraft('');
      return;
    }
    // A locale list is held to Site settings' own rule (the field's parser, through the option's value check).
    const value = option.siteField === undefined ? valid(trimmed) : trimmed;
    if (value === undefined || items.length >= CONFIG_OPTIONS_LIMITS.listItemsMax) {
      reportErrorToast(translate('config.invalid', { option: label }));
      return;
    }
    setDraft('');
    send([...items, value]);
  };
  const chipKeys = (event: KeyboardEvent<HTMLSpanElement>, index: number): void => {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) {
      return;
    }
    event.preventDefault();
    // Logical order: in a right-to-left language the arrow that points back still moves the chip back.
    const back = (event.key === 'ArrowLeft') === (getComputedStyle(event.currentTarget).direction !== 'rtl');
    send(moved(items, index, back ? -1 : 1));
  };
  const remaining = (suggestions ?? []).filter((each) => !items.includes(each));
  return (
    <div className="config-chips" role="list" aria-label={`${label}. ${translate('config.chip.moveHelp')}`}>
      {items.map((item, index) => (
        <span key={item} className="config-chip" role="listitem" tabIndex={disabled ? undefined : 0} onKeyDown={(event) => chipKeys(event, index)}>
          <CodeInline text={item} />
          {!disabled && (
            <button
              type="button"
              className="config-chip-remove"
              aria-label={translate('config.chip.remove', { value: item })}
              onClick={() => send(items.filter((each) => each !== item))}
            >
              <CloseIcon size={10} />
            </button>
          )}
        </span>
      ))}
      {!disabled &&
        (suggestions === undefined ? (
          <input
            type="text"
            className="config-chip-input"
            value={draft}
            aria-label={translate('config.chip.addLabel', { option: label })}
            placeholder={items.length === 0 ? translate('config.default', { value: fallbackText(translate, option) }) : translate('config.chip.add')}
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => add(draft)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                add(draft);
              } else if (event.key === 'Backspace' && draft === '' && items.length > 0) {
                // Back from an empty field goes to the last chip, which Backspace there would remove next.
                const chips = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('.config-chip');
                chips?.item(chips.length - 1).focus();
              }
            }}
          />
        ) : (
          <Dropdown<string>
            ariaLabel={translate('config.chip.addLabel', { option: label })}
            className="settings-dropdown config-dropdown config-chip-add"
            value={ADD}
            options={[
              {
                value: ADD,
                label: items.length === 0 ? translate('config.default', { value: fallbackText(translate, option) }) : translate('config.chip.add'),
              },
              ...remaining.map((each) => ({ value: each, label: each })),
            ]}
            searchable
            createRow={{
              label: translate('config.other'),
              placeholder: translate('config.otherPlaceholder'),
              validate: (text) => (valid(text.trim()) === undefined ? translate('config.invalid', { option: label }) : undefined),
              onCreate: (text) => text.trim(),
            }}
            onChange={(next) => {
              if (next !== ADD) {
                add(next);
              }
            }}
          />
        ))}
    </div>
  );
}
