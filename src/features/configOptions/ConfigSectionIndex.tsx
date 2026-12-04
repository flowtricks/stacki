// The Config screen's calm index (owner feedback, 2026-12-02): one row per section, each its Central icon, its name
// in plain words, one line of what the config sets there ("Remote images from 2 sites · Image layout: Constrained",
// or "Default"), a quiet changed dot and a chevron. A row is one button: it opens the section's dialog. Rows are set
// apart by a hover fill only, never a border or a card.
import { CONFIG_GROUP_WORDS, type ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { CONFIG_SECTIONS } from '../../../shared/properties/configOptions/configSections';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ChevronRightIcon } from '../../ui/Icons';
import { CONFIG_ICON_COMPONENTS } from './configIcons';
import type { ConfigRowModel } from './configModel';
import { sectionSummary } from './configSummary';

export function ConfigSectionIndex({ rows, onOpen }: { readonly rows: ReadonlyMap<string, ConfigRowModel>; readonly onOpen: (group: ConfigGroupId) => void }) {
  const translate = useTranslate();
  return (
    <ul className="config-index" aria-label={translate('config.title')}>
      {CONFIG_SECTIONS.map((section) => {
        const words = CONFIG_GROUP_WORDS[section.group];
        const Icon = CONFIG_ICON_COMPONENTS[words.icon];
        const summary = sectionSummary(translate, rows, section);
        return (
          <li key={section.group}>
            <button
              type="button"
              className="config-index-row"
              data-section={section.group}
              data-changed={summary.changed > 0 ? 'true' : 'false'}
              onClick={() => onOpen(section.group)}
            >
              <span className="config-index-icon" aria-hidden="true">
                <Icon size={14} />
              </span>
              <span className="config-index-text">
                <span className="config-index-name">{translate(words.label)}</span>
                <span className="config-index-summary">{summary.text}</span>
              </span>
              {summary.changed > 0 && (
                <span
                  className="config-index-dot"
                  role="img"
                  aria-label={translate('config.index.setCount', { count: summary.changed })}
                  data-tooltip={translate('config.index.setCount', { count: summary.changed })}
                />
              )}
              <span className="config-index-chevron" aria-hidden="true">
                <ChevronRightIcon size={12} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
