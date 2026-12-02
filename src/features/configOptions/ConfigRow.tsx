// One option of the Config screen as one row of the shared settings list (src/ui/settingsList): icon, label (its
// one explanation is the label's tip) and the control at the end, or under the label when it needs width. A row
// is in one of the states the host reports: not set (Astro's default shows quietly), set plainly (editable, with a
// quiet "Use Astro's default"), set in code or written another way (shown as written, read-only, with a way to the
// file). Options another screen owns (redirects, packages) and options only code can hold show what is written and
// where to change it. The `{}` action swaps the row's control for its exact code.
import { Fragment, useState, type ReactNode } from 'react';
import type { ConfigOptionsState } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_GROUP_WORDS } from '../../../shared/properties/configOptions/configGroups';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import { CodeBlock, CodeInline } from '../../ui/CodeBlock';
import { BracesIcon, ResetIcon } from '../../ui/Icons';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import { SettingsAction, SettingsChip, SettingsIconAction, SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import { ChipsControl } from './ConfigChips';
import { ChoiceControl, SuggestedTextControl, SwitchControl, TextControl, type ControlProps } from './ConfigControls';
import { CONFIG_ICON_COMPONENTS } from './configIcons';
import { MapControl } from './ConfigMap';
import type { ConfigRowModel } from './configModel';
import { PrefetchControl } from './ConfigPrefetch';
import { optionHelp, optionLabel } from './configText';

export interface ConfigRowProps {
  readonly row: ConfigRowModel;
  readonly state: ConfigOptionsState;
  /** The person may change options and the config may be written. */
  readonly editable: boolean;
  readonly propose: ControlProps['propose'];
  readonly openCode: (() => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
}

/** One line of code, for a quiet summary beside a chip; the `{}` view shows all of it. */
function oneLine(code: string): string {
  const flat = code.replace(/\s+/g, ' ').trim();
  return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
}

function names(items: readonly string[]): ReactNode {
  return items.map((name) => (
    <SettingsChip key={name}>
      <CodeInline text={name} className="config-chip-code" />
    </SettingsChip>
  ));
}

// What a read-only option shows under its label: the names it lists, or the code as written.
function readOnlyBelow(translate: Translator, row: ConfigRowModel, state: ConfigOptionsState): ReactNode {
  switch (row.option.id) {
    case 'vite.plugins':
      return state.plugins.kind === 'list' ? names(state.plugins.names) : undefined;
    case 'integrations':
      return state.integrations.length > 0 ? names(state.integrations.map((each) => each.name)) : undefined;
    case 'env.schema':
      if (state.envNames.kind === 'names') {
        return state.envNames.names.length > 0 ? names(state.envNames.names) : <SettingsValue>{translate('config.env.none')}</SettingsValue>;
      }
      return undefined;
    default:
      return undefined;
  }
}

// The way to change a row the screen only shows: the screen that owns it, or the file. An editable row needs none.
function ownerAction(translate: Translator, props: ConfigRowProps, { shownOnly }: { readonly shownOnly: boolean }): ReactNode {
  if (!shownOnly) {
    return undefined;
  }
  const reason = props.row.option.readOnly;
  if (reason === 'redirects') {
    return <SettingsAction label={translate('config.openRedirects')} onClick={() => props.openView('redirects')} />;
  }
  if (reason === 'packages') {
    return <SettingsAction label={translate('config.openPackages')} onClick={() => props.openView('packages')} />;
  }
  const open = props.openCode;
  return open === undefined || props.row.view.state === 'unset' ? undefined : <SettingsAction label={translate('config.openCode')} onClick={open} />;
}

function editor(
  props: ConfigRowProps,
  { disabled }: { readonly disabled: boolean },
): { readonly control?: ReactNode; readonly wide?: ReactNode; readonly below?: ReactNode } {
  const { option, view } = props.row;
  const control: ControlProps = { option, view, disabled, propose: props.propose };
  const suggestions = option.curated?.suggestions;
  switch (option.control) {
    case 'switch':
      return { control: <SwitchControl {...control} /> };
    case 'dropdown':
      return { control: <ChoiceControl {...control} /> };
    case 'number':
      return { control: <TextControl {...control} /> };
    case 'text':
      return suggestions === undefined ? { wide: <TextControl {...control} /> } : { control: <SuggestedTextControl {...control} suggestions={suggestions} /> };
    case 'chips':
      return { below: <ChipsControl {...control} suggestions={suggestions} /> };
    case 'map':
      return { below: <MapControl {...control} /> };
    case 'prefetch':
      return { control: <PrefetchControl {...control} /> };
    case 'code':
      return {};
    default: {
      const exhaustive: never = option.control;
      return exhaustive;
    }
  }
}

export function ConfigRow(props: ConfigRowProps) {
  const translate = useTranslate();
  const [codeOn, setCodeOn] = useState(false);
  const { option, view, supported } = props.row;
  const Icon =
    option.curated?.icon === undefined || option.group === 'vite' || option.group === 'experimental' ? undefined : CONFIG_ICON_COMPONENTS[option.curated.icon];
  const written = view.state === 'code' || view.state === 'unsupported';
  const shownOnly = option.control === 'code' || written;
  const disabled = !props.editable || !supported;
  const parts = shownOnly ? {} : editor(props, { disabled });
  const versionChip = supported ? undefined : (
    <SettingsChip tone="warn" tip={translate('config.newerAstroHelp', { current: props.state.astroVersion ?? '' })}>
      {translate('config.newerAstro', { version: option.since ?? '' })}
    </SettingsChip>
  );
  const resetAction =
    view.state === 'value' && props.editable && supported && !shownOnly ? (
      <SettingsIconAction
        label={translate('config.reset')}
        icon={<ResetIcon size={12} />}
        presence="hover"
        onClick={() => props.propose([{ id: option.id, value: undefined }])}
      />
    ) : undefined;
  const codeAction = (
    <SettingsIconAction
      label={translate(codeOn ? 'config.code.hide' : 'config.code.show')}
      icon={<BracesIcon size={12} />}
      presence={codeOn ? 'always' : 'hover'}
      onClick={() => setCodeOn(!codeOn)}
    />
  );
  const stateChip = written ? (
    <SettingsChip tone="warn" tip={translate(view.state === 'code' ? 'config.setInCodeHelp' : 'config.writtenOtherHelp')}>
      {translate(view.state === 'code' ? 'config.setInCode' : 'config.writtenOther')}
    </SettingsChip>
  ) : undefined;
  const shownValue =
    shownOnly && view.state !== 'unset' ? (
      <CodeInline text={oneLine(view.code)} className="config-written" />
    ) : shownOnly ? (
      <SettingsValue>{translate('config.notSet')}</SettingsValue>
    ) : undefined;
  const code = view.state === 'unset' ? `// ${translate('config.notSet')}: ${option.id}` : view.code;
  const listed = readOnlyBelow(translate, props.row, props.state);
  // What sits under the label, in order; a row with nothing there draws no empty line.
  const underLabel: readonly ReactNode[] = codeOn
    ? [<CodeBlock key="code" text={code} language="typescript" className="config-code" label={optionLabel(translate, option)} />]
    : [
        stateChip === undefined ? undefined : <Fragment key="chip">{stateChip}</Fragment>,
        shownOnly && view.state !== 'unset' ? <Fragment key="written">{shownValue}</Fragment> : undefined,
        listed === undefined ? undefined : <Fragment key="names">{listed}</Fragment>,
        parts.below === undefined ? undefined : <Fragment key="control">{parts.below}</Fragment>,
      ].filter((node) => node !== undefined);
  const below = underLabel.length === 0 ? undefined : <>{underLabel}</>;
  return (
    <SettingsRow
      attributes={{ 'data-option': option.id, 'data-state': view.state, 'data-group': option.group }}
      icon={Icon === undefined ? undefined : <Icon size={14} />}
      label={optionLabel(translate, option)}
      help={optionHelp(translate, option)}
      control={
        <>
          {versionChip}
          {!codeOn && parts.control}
          {!codeOn && shownOnly && view.state === 'unset' && shownValue}
          {ownerAction(translate, props, { shownOnly })}
          {resetAction}
          {codeAction}
        </>
      }
      wide={codeOn ? undefined : parts.wide}
      below={below}
    />
  );
}

/** The group's words, for the group's `{}` view label. */
export function groupLabel(translate: Translator, group: ConfigRowModel['option']['group']): string {
  return translate(CONFIG_GROUP_WORDS[group].label);
}
