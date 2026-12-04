// A key/value option as rows (import shortcuts, fallback languages): a name field, a value field and a remove
// button per row, and "Add row" for one more. A row is proposed once both its fields hold text that passes the
// option's checks (an alias must point inside the project or at a package); every edit proposes the whole map,
// and an emptied map takes the option out.
import { useState } from 'react';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import type { ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../ui/errorNotices';
import { CloseIcon, PlusIcon } from '../../ui/Icons';
import Dropdown from '../../ui/Dropdown';
import type { ControlProps } from './ConfigControls';
import { localeOption } from './ConfigLocales';
import { optionLabel } from './configText';
import { sortedLocales } from './locales';

const PICK = '\u0000pick';

interface Entry {
  readonly key: string;
  readonly value: string;
}

function entriesOf(value: ConfigLiteral | undefined): readonly Entry[] {
  if (value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return [];
  }
  return Object.entries(value).flatMap(([key, item]) => (typeof item === 'string' ? [{ key, value: item }] : []));
}

export function MapControl({ option, view, disabled, propose, chosen }: ControlProps & { readonly chosen: readonly string[] }) {
  const translate = useTranslate();
  const saved = entriesOf(view.state === 'value' ? view.value : undefined);
  const savedKey = JSON.stringify(saved);
  const [rows, setRows] = useState<readonly Entry[]>(saved);
  // The saved entries, compared by content: a new reply with the same map keeps the rows being typed, and a
  // different one (saved, undone, edited elsewhere) replaces them, during render as React's derived state does.
  const [shown, setShown] = useState(savedKey);
  if (shown !== savedKey) {
    setShown(savedKey);
    setRows(saved);
  }
  const label = optionLabel(translate, option);
  const send = (next: readonly Entry[]): void => {
    const complete = next.filter((row) => row.key.trim() !== '' && row.value.trim() !== '');
    if (JSON.stringify(complete) === savedKey) {
      return;
    }
    const keys = complete.map((row) => row.key.trim());
    if (new Set(keys).size !== keys.length) {
      reportErrorToast(translate('config.invalid', { option: label }));
      return;
    }
    propose([{ id: option.id, value: complete.length === 0 ? undefined : Object.fromEntries(complete.map((row) => [row.key.trim(), row.value.trim()])) }]);
  };
  const edit = (index: number, part: 'key' | 'value', text: string): void => {
    setRows(rows.map((row, at) => (at === index ? { ...row, [part]: text } : row)));
  };
  // A language part is a choice among the site's languages (`i18n.fallback`), proposed as soon as it is picked.
  const pick = (index: number, part: 'key' | 'value', code: string): void => {
    const next = rows.map((row, at) => (at === index ? { ...row, [part]: code } : row));
    setRows(next);
    send(next);
  };
  const languagePart = (index: number, part: 'key' | 'value', current: string) => (
    <Dropdown<string>
      ariaLabel={translate(part === 'key' ? 'config.map.key' : 'config.map.value')}
      className="settings-dropdown config-locale-choice"
      value={current === '' ? PICK : current}
      options={[
        ...(current === '' ? [{ value: PICK, label: translate(part === 'key' ? 'config.map.key' : 'config.map.value'), dim: true }] : []),
        ...sortedLocales(current === '' ? chosen : [...chosen, current]).map(localeOption),
      ]}
      disabled={disabled}
      searchable
      onChange={(code) => {
        if (code !== PICK) {
          pick(index, part, code);
        }
      }}
    />
  );
  return (
    <div className="config-map" role="group" aria-label={label}>
      {rows.map((row, index) => (
        <div key={index} className="config-map-row">
          {option.formats.key === 'locale' ? (
            languagePart(index, 'key', row.key)
          ) : (
            <input
              type="text"
              className="settings-input"
              value={row.key}
              disabled={disabled}
              aria-label={translate('config.map.key')}
              placeholder={translate('config.map.key')}
              spellCheck={false}
              onChange={(event) => edit(index, 'key', event.target.value)}
              onBlur={() => send(rows)}
            />
          )}
          {option.formats.value === 'locale' ? (
            languagePart(index, 'value', row.value)
          ) : (
            <input
              type="text"
              className="settings-input"
              value={row.value}
              disabled={disabled}
              aria-label={translate('config.map.value')}
              placeholder={translate('config.map.value')}
              spellCheck={false}
              onChange={(event) => edit(index, 'value', event.target.value)}
              onBlur={() => send(rows)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  send(rows);
                }
              }}
            />
          )}
          {!disabled && (
            <button
              type="button"
              className="settings-icon-action config-map-remove"
              aria-label={translate('config.map.remove', { key: row.key })}
              onClick={() => send(rows.filter((_, at) => at !== index))}
            >
              <CloseIcon size={11} />
            </button>
          )}
        </div>
      ))}
      {!disabled && rows.length < CONFIG_OPTIONS_LIMITS.mapEntriesMax && (
        <button type="button" className="settings-row-action config-map-add" onClick={() => setRows([...rows, { key: '', value: '' }])}>
          <PlusIcon size={11} />
          {translate('config.map.add')}
        </button>
      )}
    </div>
  );
}
