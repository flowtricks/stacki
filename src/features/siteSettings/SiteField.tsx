// One setting of the Site settings screen as one plain row, in the states the plan names: not set (the value in
// effect is Astro's default, with nothing marked), written plainly (editable, a small dot after the label says it
// differs from the default, and a reset appears with the row's hover or focus), or set by code / written another way
// (one read-only value in the control's place, with `{}` to the file). A change is never written here: it is
// proposed, and the screen shows what it would do first.
import type { ReactNode } from 'react';
import { fieldSpec } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import { changedParts } from './siteChangedParts';
import { codeStateHelp, CodeStateValue } from './SiteCodeState';
import { ChoiceSetting, TextSetting, ToggleSetting, type SiteControlProps } from './SiteControls';
import { PrefetchRows } from './SitePrefetch';
import { SITE_FIELD_KEYS } from './siteSettingsText';

export interface SiteFieldProps extends SiteControlProps {
  readonly openCode: (() => void) | undefined;
}

function editableControl(props: SiteControlProps): { readonly control: ReactNode; readonly controlKind: 'field' | 'switch' } {
  const kind = fieldSpec(props.view.field).kind;
  switch (kind) {
    case 'choice':
      return { control: <ChoiceSetting {...props} />, controlKind: 'field' };
    case 'toggle':
      return { control: <ToggleSetting {...props} />, controlKind: 'switch' };
    case 'address':
    case 'basePath':
    case 'port':
    case 'locale':
    case 'locales':
    case 'domains':
      return { control: <TextSetting {...props} />, controlKind: 'field' };
    case 'prefetch':
      // PrefetchRows draws its own two rows before this is reached; a prefetch here is a broken dispatch.
      throw new Error('Assertion failed: prefetch has its own rows');
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function SiteField(props: SiteFieldProps) {
  const translate = useTranslate();
  const { view, openCode } = props;
  const keys = SITE_FIELD_KEYS[view.field];
  const label = translate(keys.label);
  const help = codeStateHelp(translate, view, translate(keys.help));
  const attributes = { 'data-field': view.field, 'data-state': view.state };
  switch (view.state) {
    case 'code':
      return (
        <SettingsRow
          label={label}
          help={help}
          attributes={attributes}
          control={<CodeStateValue path={fieldSpec(view.field).path} written={undefined} openCode={openCode} />}
        />
      );
    case 'unsupported':
      return (
        <SettingsRow
          label={label}
          help={help}
          attributes={attributes}
          control={<CodeStateValue path={fieldSpec(view.field).path} written={view.written} openCode={openCode} />}
        />
      );
    case 'value':
    case 'unset':
      if (fieldSpec(view.field).kind === 'prefetch') {
        return <PrefetchRows {...props} label={label} help={help} />;
      }
      return <SettingsRow label={label} help={help} attributes={attributes} {...changedParts(translate, props)} {...editableControl(props)} />;
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}
