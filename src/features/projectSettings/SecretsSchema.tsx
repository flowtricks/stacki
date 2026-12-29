// What astro.config declares about the .env variables, shown where the values are set (owner decision, 2026-12-03:
// the Secrets screen is the one home of `env.schema` and `env.validateSecrets`): a quiet tag after a variable's name
// ("Server · Secret · Text"), a row for each declared variable the file lacks with a way to add it, the schema kept
// as code (with `{}`) where it cannot be read, and "Check secrets on start" as one switch with its "?". Nothing here
// edits the schema itself: its types are code.
import { useCallback, useEffect, useState } from 'react';
import type { EnvField } from '../../../shared/properties/configOptions/configOptionsContract';
import type { EnvSchemaHost, EnvSettings } from '../../lib/envSchemaHost';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeBraceButton } from '../../ui/CodeBraceButton';
import HelpTip from '../../ui/HelpTip';
import { PlusIcon } from '../../ui/Icons';
import { Switch } from '../../ui/Switch';
import TipAnchor from '../../ui/TipAnchor';

/** The environment settings as last read; undefined until read, or where there is no astro.config to read. */
export function useEnvSettings(host: EnvSchemaHost | undefined): { readonly settings: EnvSettings | undefined; readonly reload: () => void } {
  const [settings, setSettings] = useState<EnvSettings | undefined>(undefined);
  const [epoch, setEpoch] = useState(0);
  const reload = useCallback(() => setEpoch((value) => value + 1), []);
  useEffect(() => (host === undefined ? undefined : host.watch(reload)), [host, reload]);
  useEffect(() => {
    if (host === undefined) {
      return undefined;
    }
    let live = true;
    void host.read().then((read) => {
      if (live) {
        setSettings(read);
      }
    });
    return () => {
      live = false;
    };
  }, [host, epoch]);
  return { settings, reload };
}

/** A variable's declaration in words: "Server · Secret · Text"; "Set in code" where the schema writes it as code. */
export function fieldWords(translate: Translator, field: EnvField): string {
  if (field.kind === 'code') {
    return translate('settings.secrets.schema.code');
  }
  const parts = [
    field.context === undefined ? undefined : translate(field.context === 'server' ? 'settings.secrets.schema.server' : 'settings.secrets.schema.client'),
    field.access === undefined ? undefined : translate(field.access === 'secret' ? 'settings.secrets.schema.secret' : 'settings.secrets.schema.public'),
    translate(TYPE_KEYS[field.type]),
    field.optional ? translate('settings.secrets.schema.optional') : undefined,
  ];
  return parts.filter((part): part is string => part !== undefined).join(' · ');
}

const TYPE_KEYS = {
  string: 'settings.secrets.schema.string',
  number: 'settings.secrets.schema.number',
  boolean: 'settings.secrets.schema.boolean',
  enum: 'settings.secrets.schema.enum',
} as const;

/** The quiet tag after a variable's name, with what it means as its tip. */
export function SchemaTag({ field }: { readonly field: EnvField }) {
  const translate = useTranslate();
  return (
    <TipAnchor text={translate('settings.secrets.schema.tagHelp')}>
      <span className="secrets-schema-tag" data-schema={field.kind}>
        {fieldWords(translate, field)}
      </span>
    </TipAnchor>
  );
}

/** A variable astro.config declares that this file lacks: its name, its declaration, and a way to add it here. */
export function MissingRow({ field, file, onAdd }: { readonly field: EnvField; readonly file: string; readonly onAdd: () => void }) {
  const translate = useTranslate();
  return (
    <div className="secrets-row secrets-row-missing" role="listitem" data-missing={field.name}>
      <span className="secrets-name">{field.name}</span>
      <span className="secrets-missing-note">
        <SchemaTag field={field} />
        <span className="secrets-missing-text">{translate('settings.secrets.schema.missing', { file })}</span>
      </span>
      <span className="secrets-row-actions">
        <button type="button" className="ghost" aria-label={translate('settings.secrets.schema.addMissing', { name: field.name })} onClick={onAdd}>
          <PlusIcon size={14} />
        </button>
      </span>
    </div>
  );
}

/** The schema as code (a spread, a helper), one helper line with `{}` to its lines. */
export function SchemaInCode({ onOpen }: { readonly onOpen: (() => void) | undefined }) {
  const translate = useTranslate();
  return (
    <div className="secrets-schema-code" data-schema-code="">
      <span>{translate('settings.secrets.schema.inCode')}</span>
      {onOpen !== undefined && <CodeBraceButton label={translate('config.openCode')} onClick={onOpen} />}
    </div>
  );
}

/** "Check secrets on start": one switch with its "?", at the end of the list. Code decides it: shown, not switched. */
export function ValidateSecretsSwitch({ settings, onChange }: { readonly settings: EnvSettings; readonly onChange: (on: boolean) => void }) {
  const translate = useTranslate();
  const value = settings.validateSecrets;
  const checked = value.kind === 'value' && value.value;
  const byCode = value.kind === 'code';
  const reason = byCode ? translate('config.setInCodeHelp') : settings.lock;
  return (
    <div className="secrets-validate" data-validate-secrets="">
      <span className="secrets-validate-label">
        {translate('configServer.validateSecrets')}
        <HelpTip text={translate('configServer.validateSecretsHelp')} />
      </span>
      <TipAnchor text={reason}>
        <Switch
          label={translate('configServer.validateSecrets')}
          checked={checked}
          disabled={byCode || !settings.editable}
          onToggle={() => onChange(!checked)}
        />
      </TipAnchor>
    </div>
  );
}
