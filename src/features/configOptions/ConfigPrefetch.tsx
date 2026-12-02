// `prefetch`, the one option whose value is on, off or an object: which links load ahead, and when. Two compact
// dropdowns in Site settings' own words and values (the same field and parser, `prefetch`), so the two screens
// write it the same way: off is `false`, marked links `true`, all links `{ prefetchAll: true }`, and a chosen time
// adds `defaultStrategy`.
import { toRecord } from '../../../shared/core/record';
import { PREFETCH_STRATEGIES, type PrefetchStrategy } from '../../../shared/properties/siteSettings/siteSettingsContract';
import type { ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey } from '../../lib/i18n/localeContext';
import Dropdown from '../../ui/Dropdown';
import type { ControlProps } from './ConfigControls';
import { optionLabel } from './configText';

type Mode = 'default' | 'off' | 'marked' | 'all';

const STRATEGY_KEYS: Readonly<Record<PrefetchStrategy, MessageKey>> = {
  tap: 'site.prefetch.tap',
  hover: 'site.prefetch.hover',
  viewport: 'site.prefetch.viewport',
  load: 'site.prefetch.load',
};

function readPrefetch(value: ConfigLiteral | undefined): { readonly mode: Mode; readonly strategy: PrefetchStrategy | undefined } {
  if (value === undefined) {
    return { mode: 'default', strategy: undefined };
  }
  if (typeof value === 'boolean') {
    return { mode: value ? 'marked' : 'off', strategy: undefined };
  }
  const record = toRecord(value);
  if (record === undefined) {
    return { mode: 'default', strategy: undefined };
  }
  const strategy = PREFETCH_STRATEGIES.find((each) => each === record['defaultStrategy']);
  return { mode: record['prefetchAll'] === true ? 'all' : 'marked', strategy };
}

function writePrefetch(mode: Mode, strategy: PrefetchStrategy | undefined): ConfigLiteral | undefined {
  switch (mode) {
    case 'default':
      return undefined;
    case 'off':
      return false;
    case 'marked':
      return strategy === undefined ? true : { defaultStrategy: strategy };
    case 'all':
      return strategy === undefined ? { prefetchAll: true } : { prefetchAll: true, defaultStrategy: strategy };
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

export function PrefetchControl({ option, view, disabled, propose }: ControlProps) {
  const translate = useTranslate();
  const { mode, strategy } = readPrefetch(view.state === 'value' ? view.value : undefined);
  const change = (nextMode: Mode, nextStrategy: PrefetchStrategy | undefined): void => {
    propose([{ id: option.id, value: writePrefetch(nextMode, nextStrategy) }]);
  };
  return (
    <span className="config-pair">
      <Dropdown<Mode>
        ariaLabel={optionLabel(translate, option)}
        className="settings-dropdown config-dropdown"
        value={mode}
        disabled={disabled}
        options={[
          { value: 'default', label: translate('config.default', { value: translate('site.prefetch.off') }) },
          { value: 'off', label: translate('site.prefetch.off') },
          { value: 'marked', label: translate('site.prefetch.marked') },
          { value: 'all', label: translate('site.prefetch.all') },
        ]}
        onChange={(next) => change(next, next === 'marked' || next === 'all' ? strategy : undefined)}
      />
      {(mode === 'marked' || mode === 'all') && (
        <Dropdown<string>
          ariaLabel={translate('site.prefetch.strategy')}
          className="settings-dropdown config-dropdown"
          value={strategy ?? 'default'}
          disabled={disabled}
          options={[
            { value: 'default', label: translate('config.default', { value: translate('site.prefetch.hover') }) },
            ...PREFETCH_STRATEGIES.map((each) => ({ value: each, label: translate(STRATEGY_KEYS[each]) })),
          ]}
          onChange={(next) =>
            change(
              mode,
              PREFETCH_STRATEGIES.find((each) => each === next),
            )
          }
        />
      )}
    </span>
  );
}
