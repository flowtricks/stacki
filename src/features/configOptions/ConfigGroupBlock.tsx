// One group of the Config screen: the shared settings list's quiet heading (icon, title with its one tip) with two
// small tools at its end, `{}` (the group's options as written in astro.config) and a fold toggle, over its rows.
// Experimental and More options start folded; a search opens every group with a match, so a result is never
// hidden inside a closed one.
import type { ConfigOptionsState } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_GROUP_WORDS } from '../../../shared/properties/configOptions/configGroups';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import { CodeBlock } from '../../ui/CodeBlock';
import { BracesIcon, ChevronDownIcon, ChevronRightIcon } from '../../ui/Icons';
import { SettingsGroup } from '../../ui/settingsList/SettingsGroup';
import { SettingsIconAction } from '../../ui/settingsList/SettingsRowParts';
import type { ControlProps } from './ConfigControls';
import { CONFIG_ICON_COMPONENTS } from './configIcons';
import { groupCode, type ConfigGroupModel } from './configModel';
import { ConfigRow } from './ConfigRow';

export interface ConfigGroupBlockProps {
  readonly model: ConfigGroupModel;
  readonly state: ConfigOptionsState;
  readonly open: boolean;
  readonly codeOn: boolean;
  readonly editable: boolean;
  readonly propose: ControlProps['propose'];
  readonly openCode: (() => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
  readonly onToggleOpen: () => void;
  readonly onToggleCode: () => void;
}

export function ConfigGroupBlock(props: ConfigGroupBlockProps) {
  const translate = useTranslate();
  const words = CONFIG_GROUP_WORDS[props.model.group];
  const GroupIcon = CONFIG_ICON_COMPONENTS[words.icon];
  const title = translate(words.label);
  const code = groupCode(props.model.rows) ?? translate('config.groupCode.empty');
  return (
    <SettingsGroup
      id={props.model.group}
      icon={<GroupIcon size={14} />}
      title={title}
      help={translate(words.help)}
      action={
        <span className="config-group-tools">
          {props.open && (
            <SettingsIconAction
              label={translate(props.codeOn ? 'config.code.hide' : 'config.code.show')}
              icon={<BracesIcon size={12} />}
              presence="always"
              onClick={props.onToggleCode}
            />
          )}
          <button type="button" className="settings-icon-action config-fold" aria-expanded={props.open} aria-label={title} onClick={props.onToggleOpen}>
            {props.open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
          </button>
        </span>
      }
    >
      {props.open &&
        (props.codeOn ? (
          <CodeBlock text={code} language="typescript" className="config-code config-group-code" label={title} />
        ) : (
          props.model.rows.map((row) => (
            <ConfigRow
              key={row.option.id}
              row={row}
              state={props.state}
              editable={props.editable}
              propose={props.propose}
              openCode={props.openCode}
              openView={props.openView}
            />
          ))
        ))}
    </SettingsGroup>
  );
}
