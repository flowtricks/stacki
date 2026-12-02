// One setting of the Site settings screen as one row, in the states the plan names: not set (Astro's default shows
// quietly), written plainly (editable, with a reset to the default that appears with the row's hover or focus), or
// set by code / written another way (read-only, with a way to the file). A change is never written here: it is
// proposed, and the screen shows what it would do first.
import { fieldSpec } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ResetIcon } from '../../ui/Icons';
import { SettingsRow, type SettingsRowProps } from '../../ui/settingsList/SettingsRow';
import { SettingsIconAction } from '../../ui/settingsList/SettingsRowParts';
import { CodeStateControl, WrittenValue } from './SiteCodeState';
import { ChoiceSetting, TextSetting, ToggleSetting, type SiteControlProps } from './SiteControls';
import { inputWidthOf } from './siteFieldValues';
import { SITE_FIELD_ICONS } from './siteIcons';
import { PrefetchRows } from './SitePrefetch';
import { SITE_FIELD_KEYS } from './siteSettingsText';

export interface SiteFieldProps extends SiteControlProps {
  readonly openCode: (() => void) | undefined;
}

export function SiteField(props: SiteFieldProps) {
  const translate = useTranslate();
  const { view, editable, propose, openCode } = props;
  const keys = SITE_FIELD_KEYS[view.field];
  const Icon = SITE_FIELD_ICONS[view.field];
  const row = {
    icon: <Icon size={16} />,
    label: translate(keys.label),
    help: translate(keys.help),
    attributes: { 'data-field': view.field, 'data-state': view.state },
  };
  switch (view.state) {
    case 'code':
      return <SettingsRow {...row} control={<CodeStateControl written="code" openCode={openCode} />} />;
    case 'unsupported':
      return <SettingsRow {...row} control={<CodeStateControl written="other" openCode={openCode} />} below={<WrittenValue text={view.written} />} />;
    case 'value':
    case 'unset':
      return fieldSpec(view.field).kind === 'prefetch' ? (
        <PrefetchRows {...row} view={view} editable={editable} propose={propose} />
      ) : (
        <EditableRow {...props} row={row} />
      );
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

function EditableRow({ view, editable, propose, row }: SiteFieldProps & { readonly row: Pick<SettingsRowProps, 'icon' | 'label' | 'help' | 'attributes'> }) {
  const translate = useTranslate();
  const reset =
    view.state === 'value' && editable ? (
      <SettingsIconAction
        label={translate('site.reset')}
        icon={<ResetIcon size={12} />}
        presence="hover"
        onClick={() => propose([{ field: view.field, value: undefined }])}
      />
    ) : undefined;
  const kind = fieldSpec(view.field).kind;
  switch (kind) {
    case 'choice':
      return (
        <SettingsRow
          {...row}
          control={
            <>
              {reset}
              <ChoiceSetting view={view} editable={editable} propose={propose} />
            </>
          }
        />
      );
    case 'toggle':
      return (
        <SettingsRow
          {...row}
          control={
            <>
              {reset}
              <ToggleSetting view={view} editable={editable} propose={propose} />
            </>
          }
        />
      );
    case 'address':
    case 'basePath':
    case 'port':
    case 'locale':
    case 'locales':
    case 'domains': {
      const input = <TextSetting view={view} editable={editable} propose={propose} />;
      return inputWidthOf(view) === 'small' ? (
        <SettingsRow
          {...row}
          control={
            <>
              {reset}
              {input}
            </>
          }
        />
      ) : (
        <SettingsRow {...row} {...(reset === undefined ? {} : { control: reset })} wide={input} />
      );
    }
    case 'prefetch':
      // Drawn by PrefetchRows before this row is reached; a prefetch here is a broken dispatch.
      throw new Error('Assertion failed: prefetch has its own rows');
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}
