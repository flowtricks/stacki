// One setting of the Site settings screen, in the three states the plan names: not set (Astro's default shows,
// greyed), written plainly (editable, with a way back to the default), or set by code (read-only, with a way to
// the file). A change is never written here: it is proposed, and the screen shows what it would do first.
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import {
  fieldSpec,
  parseFieldValue,
  PREFETCH_STRATEGIES,
  type PrefetchStrategy,
  type PrefetchValue,
  type SiteChange,
  type SiteFieldView,
  type SiteValue,
} from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { CodeInline } from '../../ui/CodeBlock';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { BracesIcon, ResetIcon } from '../../ui/Icons';
import InfoHint from '../../ui/InfoHint';
import { SeoChip } from '../../ui/seo/SeoFrame';
import { Switch } from '../../ui/Switch';
import { choiceLabel, SITE_FIELD_KEYS } from './siteSettingsText';

export interface SiteFieldProps {
  readonly view: SiteFieldView;
  readonly editable: boolean;
  readonly propose: (changes: readonly SiteChange[]) => void;
  readonly openCode: (() => void) | undefined;
}

const LIST_SEPARATOR = /[\s,]+/;

/** The value as the person sees it typed. */
function shownText(value: SiteValue | undefined): string {
  if (value === undefined) {
    return '';
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Typed text as a value of the setting, or undefined when it is not one (the toast says why). */
function typedValue(view: SiteFieldView, text: string): SiteValue | undefined {
  const kind = fieldSpec(view.field).kind;
  const trimmed = text.trim();
  const input: unknown =
    kind === 'port'
      ? /^\d{1,5}$/.test(trimmed)
        ? Number(trimmed)
        : trimmed
      : kind === 'locales' || kind === 'domains'
        ? trimmed.split(LIST_SEPARATOR).filter(Boolean)
        : trimmed;
  try {
    return parseFieldValue(view.field, input);
  } catch {
    return undefined;
  }
}

function TextSetting({ view, editable, propose }: Omit<SiteFieldProps, 'openCode'>) {
  const translate = useTranslate();
  const current = view.state === 'value' ? shownText(view.value) : '';
  const [draft, setDraft] = useState(current);
  const [invalid, setInvalid] = useState(false);
  const fallback = fieldSpec(view.field).fallback;
  useEffect(() => {
    setDraft(current);
    setInvalid(false);
  }, [current]);
  const commit = (): void => {
    if (draft.trim() === current) {
      setDraft(current);
      return;
    }
    if (draft.trim() === '') {
      // Emptied: the setting goes, and Astro's default applies.
      propose([{ field: view.field, value: undefined }]);
      return;
    }
    const value = typedValue(view, draft);
    if (value === undefined) {
      setInvalid(true);
      reportErrorToast(translate('site.invalid', { field: translate(SITE_FIELD_KEYS[view.field].label) }));
      return;
    }
    setInvalid(false);
    propose([{ field: view.field, value }]);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      setDraft(current);
      setInvalid(false);
    }
  };
  return (
    <input
      type="text"
      className="site-input"
      value={draft}
      disabled={!editable}
      aria-invalid={invalid}
      aria-label={translate(SITE_FIELD_KEYS[view.field].label)}
      placeholder={fallback === undefined ? translate('site.notSet') : shownText(fallback)}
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

const UNSET = '\u0000unset';

function ChoiceSetting({ view, editable, propose }: Omit<SiteFieldProps, 'openCode'>) {
  const translate = useTranslate();
  const spec = fieldSpec(view.field);
  const value = view.state === 'value' && typeof view.value === 'string' ? view.value : UNSET;
  const fallback = typeof spec.fallback === 'string' ? choiceLabel(translate, view.field, spec.fallback) : translate('site.notSet');
  const options = [
    { value: UNSET, label: translate('site.default', { value: fallback }) },
    ...(spec.choices ?? []).map((choice) => ({ value: choice, label: choiceLabel(translate, view.field, choice) })),
  ];
  return (
    <Dropdown<string>
      ariaLabel={translate(SITE_FIELD_KEYS[view.field].label)}
      className="site-dropdown"
      value={value}
      options={options}
      disabled={!editable}
      onChange={(next) => {
        if (next !== value) {
          propose([{ field: view.field, value: next === UNSET ? undefined : next }]);
        }
      }}
    />
  );
}

function ToggleSetting({ view, editable, propose }: Omit<SiteFieldProps, 'openCode'>) {
  const translate = useTranslate();
  const fallback = fieldSpec(view.field).fallback === true;
  const on = view.state === 'value' ? view.value === true : fallback;
  return (
    <Switch
      label={translate(SITE_FIELD_KEYS[view.field].label)}
      checked={on}
      disabled={!editable}
      onToggle={() => propose([{ field: view.field, value: !on }])}
    />
  );
}

type PrefetchMode = 'off' | 'marked' | 'all';

function prefetchParts(value: PrefetchValue | undefined): { readonly mode: PrefetchMode; readonly strategy: PrefetchStrategy | undefined } {
  if (value === undefined || value === false) {
    return { mode: 'off', strategy: undefined };
  }
  if (value === true) {
    return { mode: 'marked', strategy: undefined };
  }
  return { mode: value.prefetchAll === true ? 'all' : 'marked', strategy: value.defaultStrategy };
}

function prefetchOf(mode: PrefetchMode, strategy: PrefetchStrategy | undefined): PrefetchValue {
  if (mode === 'off') {
    return false;
  }
  if (mode === 'marked' && strategy === undefined) {
    return true;
  }
  return { ...(mode === 'all' ? { prefetchAll: true } : {}), ...(strategy === undefined ? {} : { defaultStrategy: strategy }) };
}

function isPrefetch(value: SiteValue): value is PrefetchValue {
  return typeof value === 'boolean' || (typeof value === 'object' && !Array.isArray(value));
}

function PrefetchSetting({ view, editable, propose }: Omit<SiteFieldProps, 'openCode'>) {
  const translate = useTranslate();
  const parts = prefetchParts(view.state === 'value' && isPrefetch(view.value) ? view.value : undefined);
  const DEFAULT = 'default';
  const change = (mode: PrefetchMode, strategy: PrefetchStrategy | undefined): void => {
    propose([{ field: view.field, value: prefetchOf(mode, strategy) }]);
  };
  return (
    <div className="site-pair">
      <Dropdown<PrefetchMode>
        ariaLabel={translate('site.field.prefetch')}
        className="site-dropdown"
        value={parts.mode}
        disabled={!editable}
        options={(['off', 'marked', 'all'] as const).map((mode) => ({
          value: mode,
          label: translate(`site.prefetch.${mode}`),
          description: translate(`site.prefetch.${mode}Help`),
        }))}
        optionLayout="stacked"
        onChange={(mode) => change(mode, parts.strategy)}
      />
      {parts.mode !== 'off' && (
        <Dropdown<string>
          ariaLabel={translate('site.prefetch.strategy')}
          className="site-dropdown"
          value={parts.strategy ?? DEFAULT}
          disabled={!editable}
          options={[
            { value: DEFAULT, label: translate('site.default', { value: translate('site.prefetch.hover') }) },
            ...PREFETCH_STRATEGIES.map((strategy) => ({ value: strategy, label: translate(`site.prefetch.${strategy}`) })),
          ]}
          onChange={(next) =>
            change(
              parts.mode,
              PREFETCH_STRATEGIES.find((strategy) => strategy === next),
            )
          }
        />
      )}
    </div>
  );
}

function Control(props: Omit<SiteFieldProps, 'openCode'>) {
  const kind = fieldSpec(props.view.field).kind;
  switch (kind) {
    case 'choice':
      return <ChoiceSetting {...props} />;
    case 'toggle':
      return <ToggleSetting {...props} />;
    case 'prefetch':
      return <PrefetchSetting {...props} />;
    case 'address':
    case 'basePath':
    case 'port':
    case 'locale':
    case 'locales':
    case 'domains':
      return <TextSetting {...props} />;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function CodeState({
  written,
  openCode,
  translate,
}: {
  readonly written: string | undefined;
  readonly openCode: (() => void) | undefined;
  readonly translate: Translator;
}) {
  return (
    <div className="site-code-state">
      {written !== undefined && <CodeInline text={written} language="javascript" className="site-written" />}
      <SeoChip
        label={translate(written === undefined ? 'site.setInCode' : 'site.writtenOther')}
        help={translate(written === undefined ? 'site.setInCodeHelp' : 'site.writtenOtherHelp')}
      />
      {openCode !== undefined && (
        <button type="button" className="site-link" onClick={openCode}>
          <BracesIcon size={12} />
          {translate('site.openCode')}
        </button>
      )}
    </div>
  );
}

export function SiteField({ view, editable, propose, openCode }: SiteFieldProps) {
  const translate = useTranslate();
  const labelId = useId();
  const keys = SITE_FIELD_KEYS[view.field];
  const kind = fieldSpec(view.field).kind;
  const inline = kind === 'toggle' && (view.state === 'value' || view.state === 'unset');
  return (
    <div className="site-field" data-field={view.field} data-state={view.state}>
      <div className="site-field-head">
        <span className="site-field-label" id={labelId}>
          {translate(keys.label)}
          <InfoHint text={translate(keys.help)} />
        </span>
        {view.state === 'value' && editable && (
          <button
            type="button"
            className="seo-icon-button"
            title={translate('site.reset')}
            aria-label={translate('site.reset')}
            onClick={() => propose([{ field: view.field, value: undefined }])}
          >
            <ResetIcon size={12} />
          </button>
        )}
        {inline && <Control view={view} editable={editable} propose={propose} />}
      </div>
      {view.state === 'code' && <CodeState written={undefined} openCode={openCode} translate={translate} />}
      {view.state === 'unsupported' && <CodeState written={view.written} openCode={openCode} translate={translate} />}
      {!inline && (view.state === 'value' || view.state === 'unset') && <Control view={view} editable={editable} propose={propose} />}
    </div>
  );
}
