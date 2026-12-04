// One option of an add-on, as a small row: its name (friendly when integrationLook.ts knows it, else the key as
// written) and its value. Plain data gets a real control (text, number, switch, a list of text as chips); each
// control proposes an edit that replaces only that literal, reviewed first. Code is shown highlighted and read-only,
// marked "Set in code", with the value the shared setting trace follows it to and `{}` to its lines.
import { useEffect, useState, type KeyboardEvent } from 'react';
import type { IntegrationOption, OptionValue } from '../../../../shared/properties/siteIntegrations';
import type { CodeReveal } from '../../../lib/codeReveal';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import { reportErrorToast } from '../../../ui/errorNotices';
import { CloseIcon } from '../../../ui/Icons';
import { SettingsChip } from '../../../ui/settingsList/SettingsRowParts';
import { Switch } from '../../../ui/Switch';
import TipAnchor from '../../../ui/TipAnchor';
import { optionLabelKey } from './integrationLook';
import { CodeBraceButton } from '../../../ui/CodeBraceButton';

export interface OptionControlProps {
  readonly option: IntegrationOption;
  readonly packageName: string | undefined;
  /** Undefined when nothing may be changed here (the reason is the row's tip). */
  readonly propose: ((path: readonly string[], value: OptionValue) => void) | undefined;
  readonly openAt: ((at: CodeReveal) => void) | undefined;
}

export function OptionControl(props: OptionControlProps) {
  const translate = useTranslate();
  const { option, packageName } = props;
  const labelKey = optionLabelKey(packageName, option.path);
  const label = labelKey === undefined ? option.key : translate(labelKey);
  return (
    <div className="site-addon-option" data-option={option.path.join('.')} data-kind={option.kind}>
      <TipAnchor
        text={
          option.kind === 'code'
            ? `${labelKey === undefined ? option.key : option.key + ':'} ${translate('siteIntegrations.codeHelp')}`
            : labelKey === undefined
              ? undefined
              : option.key
        }
      >
        <span className="site-addon-option-label">{label}</span>
      </TipAnchor>
      <div className="site-addon-option-value">
        <OptionValueControl {...props} label={label} />
      </div>
    </div>
  );
}

function OptionValueControl({ option, packageName, propose, openAt, label }: OptionControlProps & { readonly label: string }) {
  const translate = useTranslate();
  switch (option.kind) {
    case 'group':
      return (
        <div className="site-addon-group">
          {option.options.map((each) => (
            <OptionControl key={each.path.join('.')} option={each} packageName={packageName} propose={propose} openAt={openAt} />
          ))}
        </div>
      );
    case 'code':
      return (
        <span className="site-addon-code">
          <CodeInline text={option.code} language="javascript" />
          {option.resolved !== undefined && (
            <TipAnchor text={translate('siteIntegrations.resolvedHelp')}>
              <span className="site-addon-resolved" tabIndex={0}>
                <span aria-hidden="true">=</span>
                <CodeInline text={option.resolved} language="javascript" />
              </span>
            </TipAnchor>
          )}
          {openAt !== undefined && (
            <CodeBraceButton label={translate('site.openCode')} onClick={() => openAt({ line: option.line, lineLast: option.lineLast })} />
          )}
        </span>
      );
    case 'value':
      return <LiteralControl value={option.value} label={label} propose={propose === undefined ? undefined : (value) => propose(option.path, value)} />;
    default: {
      const exhaustive: never = option;
      return exhaustive;
    }
  }
}

function LiteralControl({
  value,
  label,
  propose,
}: {
  readonly value: OptionValue;
  readonly label: string;
  readonly propose: ((value: OptionValue) => void) | undefined;
}) {
  if (typeof value === 'boolean') {
    return <Switch label={label} checked={value} disabled={propose === undefined} onToggle={() => propose?.(!value)} />;
  }
  if (typeof value === 'number' || typeof value === 'string') {
    return <TextControl value={value} label={label} propose={propose} />;
  }
  return <ListControl items={value} label={label} propose={propose} />;
}

// Text or a number, written on Enter or when focus leaves; Escape puts it back.
function TextControl({
  value,
  label,
  propose,
}: {
  readonly value: string | number;
  readonly label: string;
  readonly propose: ((value: OptionValue) => void) | undefined;
}) {
  const translate = useTranslate();
  const shown = String(value);
  const [draft, setDraft] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setDraft(shown);
    setInvalid(false);
  }, [shown]);
  const commit = (): void => {
    if (draft === shown || propose === undefined) {
      return;
    }
    if (typeof value === 'number') {
      const parsed = Number(draft.trim());
      if (draft.trim() === '' || !Number.isFinite(parsed)) {
        setInvalid(true);
        reportErrorToast(translate('siteIntegrations.invalidNumber', { option: label }));
        return;
      }
      propose(parsed);
      return;
    }
    propose(draft);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      setDraft(shown);
      setInvalid(false);
    }
  };
  return (
    <input
      type="text"
      inputMode={typeof value === 'number' ? 'decimal' : undefined}
      className="settings-input"
      value={draft}
      aria-label={label}
      aria-invalid={invalid}
      disabled={propose === undefined}
      spellCheck={false}
      onChange={(event) => {
        setDraft(event.target.value);
        setInvalid(false);
      }}
      onBlur={commit}
      onKeyDown={keys}
    />
  );
}

// A list of text as chips: × takes one out, Enter in the field adds one. Each is one reviewed edit.
function ListControl({
  items,
  label,
  propose,
}: {
  readonly items: readonly string[];
  readonly label: string;
  readonly propose: ((value: OptionValue) => void) | undefined;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState('');
  return (
    <span className="site-addon-list">
      {items.map((item, index) => (
        <SettingsChip key={`${index}:${item}`}>
          <CodeInline text={JSON.stringify(item)} language="javascript" />
          {propose !== undefined && (
            <button
              type="button"
              className="site-addon-chip-remove"
              aria-label={translate('siteIntegrations.removeItem', { item })}
              onClick={() => propose(items.filter((_, at) => at !== index))}
            >
              <CloseIcon size={10} />
            </button>
          )}
        </SettingsChip>
      ))}
      {propose !== undefined && (
        <input
          type="text"
          className="settings-input site-addon-list-add"
          value={draft}
          aria-label={translate('siteIntegrations.addItem', { option: label })}
          placeholder={translate('siteIntegrations.addItemPlaceholder')}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && draft.trim() !== '') {
              event.preventDefault();
              propose([...items, draft.trim()]);
              setDraft('');
            }
          }}
        />
      )}
    </span>
  );
}
