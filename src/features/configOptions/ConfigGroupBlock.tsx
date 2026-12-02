// One group of the Config screen: the shared settings list's quiet heading (one distinct icon, the title in small
// capitals with its one tip, the count of options the config decides, the fold) with `{}` at its end (the group's
// options as written in astro.config), over its rows. Groups are set apart by whitespace only. While a search or the
// "Changed" filter is on, every group with a match is open and does not fold, so a result is never hidden inside a
// folded group.
import type { ConfigOptionsState } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_GROUP_WORDS } from '../../../shared/properties/configOptions/configGroups';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import { CodeBlock } from '../../ui/CodeBlock';
import { BracesIcon } from '../../ui/Icons';
import { SettingsGroup } from '../../ui/settingsList/SettingsGroup';
import { SettingsIconAction } from '../../ui/settingsList/SettingsRowParts';
import type { ControlProps } from './ConfigControls';
import { CONFIG_ICON_COMPONENTS } from './configIcons';
import { groupCode, type ConfigGroupModel } from './configModel';
import { ConfigRow } from './ConfigRow';

export interface ConfigGroupBlockProps {
  readonly model: ConfigGroupModel;
  readonly state: ConfigOptionsState;
  /** The fold, or undefined while filtering (the group is then open). */
  readonly fold: { readonly open: boolean; readonly onToggle: () => void } | undefined;
  readonly codeOn: boolean;
  readonly editable: boolean;
  readonly propose: ControlProps['propose'];
  readonly openCode: (() => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
  readonly onToggleCode: () => void;
}

export function ConfigGroupBlock(props: ConfigGroupBlockProps) {
  const translate = useTranslate();
  const words = CONFIG_GROUP_WORDS[props.model.group];
  const GroupIcon = CONFIG_ICON_COMPONENTS[words.icon];
  const title = translate(words.label);
  const open = props.fold === undefined || props.fold.open;
  const code = groupCode(props.model.rows) ?? translate('config.groupCode.empty');
  return (
    <SettingsGroup
      id={props.model.group}
      icon={<GroupIcon size={14} />}
      title={title}
      help={translate(words.help)}
      count={props.model.changed}
      {...(props.fold === undefined ? {} : { fold: props.fold })}
      action={
        open ? (
          <SettingsIconAction
            label={translate(props.codeOn ? 'config.code.hide' : 'config.code.show')}
            icon={<BracesIcon size={12} />}
            presence="always"
            onClick={props.onToggleCode}
          />
        ) : undefined
      }
    >
      {props.codeOn ? (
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
      )}
    </SettingsGroup>
  );
}
