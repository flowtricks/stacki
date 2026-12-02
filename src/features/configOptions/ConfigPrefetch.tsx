// `prefetch`, the one option whose value is on, off or an object: which links load ahead, and when. Two dropdowns,
// one under the other, in Site settings' own words and values (the same field and parser, `prefetch`), so the two
// screens write it the same way: off is `false`, marked links `true`, all links `{ prefetchAll: true }`, and a
// chosen time adds `defaultStrategy`. Both show the value in effect ("Off", "On hover" when nothing is written),
// never a "Default:" prefix; the row's reset takes the option out.
import { toRecord } from '../../../shared/core/record';
import { PREFETCH_STRATEGIES, type PrefetchStrategy } from '../../../shared/properties/siteSettings/siteSettingsContract';
import type { ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey } from '../../lib/i18n/localeContext';
import Dropdown from '../../ui/Dropdown';
import type { ControlProps } from './ConfigControls';
import { optionLabel } from './configText';

type Mode = 'off' | 'marked' | 'all';

const MODES: readonly Mode[] = ['off', 'marked', 'all'];

/** What Astro does when nothing is written: no link loads ahead. */
const MODE_FALLBACK: Mode = 'off';

/** What Astro does when a mode is on and no strategy is written. */
const STRATEGY_FALLBACK: PrefetchStrategy = 'hover';

const MODE_KEYS: Readonly<Record<Mode, MessageKey>> = {
  off: 'site.prefetch.off',
  marked: 'site.prefetch.marked',
  all: 'site.prefetch.all',
};

const STRATEGY_KEYS: Readonly<Record<PrefetchStrategy, MessageKey>> = {
  tap: 'site.prefetch.tap',
  hover: 'site.prefetch.hover',
  viewport: 'site.prefetch.viewport',
  load: 'site.prefetch.load',
};

function readPrefetch(value: ConfigLiteral | undefined): { readonly mode: Mode; readonly strategy: PrefetchStrategy | undefined } {
  if (value === undefined) {
    return { mode: MODE_FALLBACK, strategy: undefined };
  }
  if (typeof value === 'boolean') {
    return { mode: value ? 'marked' : 'off', strategy: undefined };
  }
  const record = toRecord(value);
  if (record === undefined) {
    return { mode: MODE_FALLBACK, strategy: undefined };
  }
  const strategy = PREFETCH_STRATEGIES.find((each) => each === record['defaultStrategy']);
  return { mode: record['prefetchAll'] === true ? 'all' : 'marked', strategy };
}

function writePrefetch(mode: Mode, strategy: PrefetchStrategy | undefined): ConfigLiteral {
  switch (mode) {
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
        className="settings-dropdown"
        value={mode}
        disabled={disabled}
        options={MODES.map((each) => ({ value: each, label: translate(MODE_KEYS[each]) }))}
        onChange={(next) => {
          if (next !== mode) {
            change(next, next === 'off' ? undefined : strategy);
          }
        }}
      />
      {mode !== 'off' && (
        <Dropdown<PrefetchStrategy>
          ariaLabel={translate('site.prefetch.strategy')}
          className="settings-dropdown"
          value={strategy ?? STRATEGY_FALLBACK}
          disabled={disabled}
          options={PREFETCH_STRATEGIES.map((each) => ({ value: each, label: translate(STRATEGY_KEYS[each]) }))}
          onChange={(next) => {
            if (next !== (strategy ?? STRATEGY_FALLBACK)) {
              change(mode, next);
            }
          }}
        />
      )}
    </span>
  );
}
