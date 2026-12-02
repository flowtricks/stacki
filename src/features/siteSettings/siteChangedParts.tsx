// What a row with a written value carries beyond its control: a small dot after the label (it differs from Astro's
// default) and a reset that appears with the row's hover or focus. One place, so every editable row marks it alike.
import type { ReactNode } from 'react';
import type { Translator } from '../../lib/i18n/localeContext';
import { ResetIcon } from '../../ui/Icons';
import { SettingsChangedDot, SettingsIconAction } from '../../ui/settingsList/SettingsRowParts';
import type { SiteControlProps } from './SiteControls';

export function changedParts(translate: Translator, props: SiteControlProps): { readonly cues?: ReactNode; readonly actions?: ReactNode } {
  const { view, editable, propose } = props;
  if (view.state !== 'value') {
    return {};
  }
  const cues = <SettingsChangedDot label={translate('site.changedCue')} />;
  if (!editable) {
    return { cues };
  }
  return {
    cues,
    actions: (
      <SettingsIconAction
        label={translate('site.reset')}
        icon={<ResetIcon size={12} />}
        presence="hover"
        onClick={() => propose([{ field: view.field, value: undefined }])}
      />
    ),
  };
}
