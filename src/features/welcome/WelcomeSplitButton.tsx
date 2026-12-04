// The welcome screen's split buttons: one main action and its alternatives in
// the menu, on the shared split button (src/ui/SplitButton.tsx).
import type { ReactNode } from 'react';
import SplitButton from '../../ui/SplitButton';

export interface WelcomeMenuItem {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly onSelect: () => void;
}

interface WelcomeSplitButtonProps {
  readonly className: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly menuTitle: string;
  readonly items: readonly WelcomeMenuItem[];
  readonly onClick: () => void;
}

export default function WelcomeSplitButton(props: WelcomeSplitButtonProps) {
  return (
    <SplitButton className={props.className} label={props.label} icon={props.icon} menuTitle={props.menuTitle} items={props.items} onClick={props.onClick} />
  );
}
