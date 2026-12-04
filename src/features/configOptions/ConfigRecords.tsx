// A list of small objects as rows of fields (Images' "Image address patterns": protocol, host, port and path), each
// row with its own remove button and "Add a pattern" under them. An empty list still shows one row ready to type, with
// examples as its placeholders, so an option that is not set reads as empty, never as disabled. A field's text is
// checked by its own format when it is committed (Enter or leaving it); a refused value says why as the field's tip
// and never reaches the draft. Every edit proposes the whole new list; emptied, the option goes.
import { useEffect, useState, type KeyboardEvent } from 'react';
import { toRecord } from '../../../shared/core/record';
import { parseOptionValue } from '../../../shared/properties/configOptions/configCatalog';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import type { ConfigLiteral, RecordField } from '../../../shared/properties/configOptions/optionTypes';
import { parseTextValue } from '../../../shared/properties/configOptions/textFormats';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { CloseIcon, PlusIcon } from '../../ui/Icons';
import type { ControlProps } from './ConfigControls';
import { optionLabel } from './configText';

type Item = Readonly<Record<string, string>>;

const ANY = '\u0000any';

export function RecordsControl({ option, view, disabled, propose }: ControlProps) {
  const translate = useTranslate();
  const fields = option.type.kind === 'records' ? option.type.fields : [];
  const items = itemsOf(view.state === 'value' ? view.value : undefined, fields);
  const [adding, setAdding] = useState(false);
  const label = optionLabel(translate, option);
  // The whole new list, checked by the option's own rule (a pattern listed twice is refused); the reason when refused.
  const send = (next: readonly Item[]): string | undefined => {
    if (next.length === 0) {
      propose([{ id: option.id, value: undefined }]);
      return undefined;
    }
    try {
      propose([{ id: option.id, value: parseOptionValue(option, next) }]);
      return undefined;
    } catch {
      return translate('config.invalid', { option: label });
    }
  };
  const blank = items.length === 0 || adding;
  const full = items.length >= CONFIG_OPTIONS_LIMITS.listItemsMax;
  return (
    <div className="config-records" role="list" aria-label={label}>
      {items.map((item, index) => (
        <RecordRow
          key={`${index}:${JSON.stringify(item)}`}
          fields={fields}
          item={item}
          disabled={disabled}
          onCommit={(next) => send(next === undefined ? items.filter((_, at) => at !== index) : items.map((each, at) => (at === index ? next : each)))}
        />
      ))}
      {blank && !full && (
        <RecordRow
          key={`new:${items.length}`}
          fields={fields}
          item={{}}
          disabled={disabled}
          onCommit={(next) => {
            if (next === undefined) {
              setAdding(false);
              return undefined;
            }
            const problem = send([...items, next]);
            if (problem === undefined) {
              setAdding(false);
            }
            return problem;
          }}
        />
      )}
      {!disabled && !blank && !full && (
        <button type="button" className="config-records-add" onClick={() => setAdding(true)}>
          <PlusIcon size={12} />
          {translate('config.records.add')}
        </button>
      )}
    </div>
  );
}

/** One object's fields in a row; `onCommit` takes the edited object (undefined once every field is empty) and returns why it was refused. */
function RecordRow({
  fields,
  item,
  disabled,
  onCommit,
}: {
  readonly fields: readonly RecordField[];
  readonly item: Item;
  readonly disabled: boolean;
  readonly onCommit: (next: Item | undefined) => string | undefined;
}) {
  const translate = useTranslate();
  const [problem, setProblem] = useState<string | undefined>();
  const commitField = (key: string, text: string): string | undefined => {
    const others = Object.entries(item).filter(([each]) => each !== key);
    const entries = text === '' ? others : [...others, [key, text] as const];
    // Fields keep the option's own order, so the written object reads as a web address does.
    const ordered = fields.flatMap((field) => entries.filter(([each]) => each === field.key));
    const empty = ordered.length === 0;
    if (empty && Object.keys(item).length === 0) {
      return undefined;
    }
    const refused = onCommit(empty ? undefined : Object.fromEntries(ordered));
    setProblem(refused);
    return refused;
  };
  return (
    <div className="config-record" role="listitem" aria-invalid={problem === undefined ? undefined : true} data-tooltip={problem}>
      {fields.map((field) => (
        <RecordFieldControl key={field.key} field={field} value={item[field.key] ?? ''} disabled={disabled} onCommit={(text) => commitField(field.key, text)} />
      ))}
      {!disabled && Object.keys(item).length > 0 && (
        <button
          type="button"
          className="config-record-remove"
          data-no-first-focus=""
          aria-label={translate('config.records.remove')}
          data-tooltip={translate('config.records.remove')}
          onClick={() => onCommit(undefined)}
        >
          <CloseIcon size={10} />
        </button>
      )}
    </div>
  );
}

/** One field: a choice of protocol, or a short text checked by its format on commit, its reason the field's tip. */
function RecordFieldControl({
  field,
  value,
  disabled,
  onCommit,
}: {
  readonly field: RecordField;
  readonly value: string;
  readonly disabled: boolean;
  readonly onCommit: (text: string) => string | undefined;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState(value);
  const [problem, setProblem] = useState<string | undefined>();
  useEffect(() => {
    setDraft(value);
    setProblem(undefined);
  }, [value]);
  const words = fieldWords(translate, field);
  if (field.format === 'protocol') {
    return (
      <Dropdown<string>
        ariaLabel={words.label}
        className="settings-dropdown config-record-protocol"
        value={value === '' ? ANY : value}
        options={[
          { value: ANY, label: words.placeholder },
          { value: 'https', label: 'https' },
          { value: 'http', label: 'http' },
        ]}
        disabled={disabled}
        onChange={(next) => {
          if (next !== (value === '' ? ANY : value)) {
            onCommit(next === ANY ? '' : next);
          }
        }}
      />
    );
  }
  const commit = (): void => {
    const text = draft.trim();
    if (text === value) {
      setDraft(value);
      setProblem(undefined);
      return;
    }
    if (text !== '') {
      try {
        parseTextValue(field.format, text);
      } catch {
        setProblem(translate('config.records.invalid', { field: words.label }));
        return;
      }
    }
    setProblem(onCommit(text));
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      setDraft(value);
      setProblem(undefined);
    }
  };
  return (
    <input
      type="text"
      className={`settings-input config-record-field config-record-${field.format}`}
      inputMode={field.format === 'port' ? 'numeric' : undefined}
      value={draft}
      disabled={disabled}
      aria-label={words.label}
      aria-invalid={problem === undefined ? undefined : true}
      data-tooltip={problem}
      placeholder={words.placeholder}
      spellCheck={false}
      onChange={(event) => {
        setDraft(event.target.value);
        setProblem(undefined);
      }}
      onBlur={commit}
      onKeyDown={keys}
    />
  );
}

/** A field's name and its placeholder: an example of what it takes, or what leaving it empty means. */
function fieldWords(translate: Translator, field: RecordField): { readonly label: string; readonly placeholder: string } {
  switch (field.format) {
    case 'protocol':
      return { label: translate('config.records.protocol'), placeholder: translate('config.records.anyProtocol') };
    case 'hostPattern':
      return { label: translate('config.records.hostname'), placeholder: translate('config.example', { value: '**.example.com' }) };
    case 'port':
      return { label: translate('config.records.port'), placeholder: translate('config.records.anyPort') };
    case 'pathPattern':
      return { label: translate('config.records.pathname'), placeholder: translate('config.example', { value: '/images/**' }) };
    case 'plain':
    case 'projectFolder':
    case 'browserTarget':
    case 'cssTarget':
    case 'host':
    case 'package':
    case 'aliasKey':
    case 'aliasTarget':
    case 'address':
    case 'addressPath':
    case 'locale':
    case 'cssValue':
    case 'name':
      // A field of another format is named by its key until it has words of its own.
      return { label: field.key, placeholder: '' };
    default: {
      const exhaustive: never = field.format;
      return exhaustive;
    }
  }
}

/** The written list's objects of text fields; anything else in it (code the screen cannot edit) is not an item. */
function itemsOf(value: ConfigLiteral | undefined, fields: readonly RecordField[]): readonly Item[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((entry: ConfigLiteral) => {
    const record = toRecord(entry);
    if (record === undefined) {
      return [];
    }
    const texts = fields.flatMap((field) => {
      const text = record[field.key];
      return typeof text === 'string' ? [[field.key, text] as const] : [];
    });
    return [Object.fromEntries(texts)];
  });
}
