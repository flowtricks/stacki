// The header of an open Settings view: the back chevron, the view's own icon, then its title ("< [lock] Secrets").
// One component for every view on both hosts, so the back button's tooltip, accessible name and behaviour, and the
// icon's size and colour, are the same everywhere. The icon is the one the view's row in the list draws
// (src/ui/settingsViewIcons.tsx); a view without one draws the header as before, with no gap where it would be.
import type { ReactNode } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { PanelHeader } from '../../ui/PanelHeader';
import type { SettingsViewIconComponent } from '../../ui/settingsViewIcons';
import './settingsSubHeader.css';

export interface SettingsSubHeaderProps {
  readonly title: string;
  readonly Icon?: SettingsViewIconComponent | undefined;
  readonly onBack: () => void;
  /** The header's buttons, at the right edge. */
  readonly actions?: ReactNode;
}

export function SettingsSubHeader({ title, Icon, onBack, actions }: SettingsSubHeaderProps) {
  const translate = useTranslate();
  const lead =
    Icon === undefined ? undefined : (
      // Decorative: the title beside it names the view.
      <span className="settings-sub-header-icon" aria-hidden="true">
        <Icon size={14} />
      </span>
    );
  return <PanelHeader back={{ label: translate('settings.back'), onBack }} lead={lead} title={title} actions={actions} />;
}
