// Settings > Editor > Code, for the open project: Formatter and Format on save (docs/formatting.md). This is the
// setting's only home. Both are kept in `.stacki/formatting.json` (metadata kind `formatting`), written as each change is
// made and witnessed by the bytes it was read from; a failure is a toast, the rows stay as they were.
import { useState } from 'react';
import { FORMATTERS, OFFERED_FORMATTERS, type FormatterId } from '../../../shared/properties/formatting/formatterRegistry';
import {
  parseFormattingSource,
  serializeFormattingSetting,
  type FormatterChoice,
  type FormattingSetting,
} from '../../../shared/properties/formatting/formattingSetting';
import type { FormatInfo } from '../../../shared/ipc/formatting';
import { readMetadata, writeMetadata } from '../../ipc/projectMetadataBridge';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { FormatterLogo } from '../../ui/brandLogos/toolLogos';
import { formatShortcutLabel, otherFormatterLabel } from '../../ui/codeFormat/formatMessages';
import { refreshProjectFormatting, useProjectFormatting } from '../../ui/codeFormat/projectFormatting';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { NoticeToast } from '../../ui/NoticeToast';
import { reportErrorToast } from '../../ui/errorNotices';
import { Switch } from '../../ui/Switch';
import { SettingsRow } from './SettingsLayout';

export function FormattingSettings(props: { readonly projectPath: string | undefined; readonly track: <T>(save: Promise<T>) => Promise<T> }) {
  const translate = useTranslate();
  const state = useProjectFormatting(props.projectPath);
  const [busy, setBusy] = useState(false);
  const info = state.kind === 'ready' ? state.info : undefined;
  const projectPath = props.projectPath;
  const disabled = projectPath === undefined || info === undefined || busy;
  const save = async (next: FormattingSetting): Promise<void> => {
    if (projectPath === undefined) {
      return;
    }
    setBusy(true);
    try {
      await props.track(writeFormattingSetting(projectPath, next));
    } catch {
      reportErrorToast(translate('formatting.settings.saveFailed'));
    } finally {
      setBusy(false);
      await refreshProjectFormatting(projectPath);
    }
  };
  const setting = info?.setting ?? { formatter: 'project', formatOnSave: false };
  const label = translate('formatting.settings.formatter.label');
  return (
    <>
      <SettingsRow label={label} info={translate('formatting.settings.formatter.info', { shortcut: formatShortcutLabel() })}>
        <Dropdown<FormatterChoice>
          ariaLabel={label}
          value={setting.formatter}
          disabled={disabled}
          livePreview={false}
          options={formatterOptions(translate, info)}
          onChange={(formatter) => void save({ ...setting, formatter })}
        />
      </SettingsRow>
      <SettingsRow label={translate('formatting.settings.formatOnSave.label')} info={translate('formatting.settings.formatOnSave.info')}>
        <Switch
          label={translate('formatting.settings.formatOnSave.label')}
          checked={setting.formatOnSave}
          disabled={disabled}
          onToggle={() => void save({ ...setting, formatOnSave: !setting.formatOnSave })}
        />
      </SettingsRow>
      {/* A hand-edited file Stacki cannot read is said once, as a toast; the next change here replaces it. */}
      <NoticeToast message={info !== undefined && !info.settingReadable ? translate('formatting.settings.unreadable') : undefined} kind="warning" />
    </>
  );
}

/** The choices with their marks: From this project (naming what it found), each offered formatter, and none. */
export function formatterOptions(translate: Translator, info: FormatInfo | undefined): readonly DropdownOption<FormatterChoice>[] {
  const detected = info?.detection;
  const projectOption: DropdownOption<FormatterChoice> = {
    value: 'project',
    label: projectLabel(translate, info),
    icon: <FormatterLogo formatter={detected?.kind === 'formatter' ? detected.id : 'none'} />,
  };
  const formatterRows = OFFERED_FORMATTERS.map((id): DropdownOption<FormatterChoice> => ({
    value: id,
    label: FORMATTERS[id].label,
    icon: <FormatterLogo formatter={id} />,
    ...(installedIn(info, id) ? {} : { description: translate('formatting.choice.notInstalled') }),
  }));
  return [projectOption, ...formatterRows, { value: 'none', label: translate('formatting.choice.none'), icon: <FormatterLogo formatter="none" /> }];
}

function projectLabel(translate: Translator, info: FormatInfo | undefined): string {
  const detected = info?.detection;
  if (detected === undefined) {
    return translate('formatting.choice.project');
  }
  switch (detected.kind) {
    case 'formatter':
      return translate('formatting.choice.projectDetected', { formatter: FORMATTERS[detected.id].label });
    case 'other':
      return translate('formatting.choice.projectDetected', { formatter: otherFormatterLabel(detected.name) });
    case 'none':
      return translate('formatting.choice.projectNothing');
    default: {
      const exhaustive: never = detected;
      return exhaustive;
    }
  }
}

// Before the project's answer arrives nothing is marked, so no row flickers to "Not installed" and back.
function installedIn(info: FormatInfo | undefined, id: FormatterId): boolean {
  return info === undefined || info.installed.includes(id);
}

async function writeFormattingSetting(projectPath: string, next: FormattingSetting): Promise<void> {
  const stored = await readMetadata(projectPath, 'formatting');
  // A file Stacki cannot read is replaced by this change, which is what the notice said would happen.
  const current = parseFormattingSource(stored.source);
  const source = serializeFormattingSetting(next);
  if (current.ok && stored.source !== undefined && stored.source === source) {
    return;
  }
  await writeMetadata(projectPath, { kind: 'formatting', source, ...(stored.source === undefined ? {} : { base: stored.source }) });
}
