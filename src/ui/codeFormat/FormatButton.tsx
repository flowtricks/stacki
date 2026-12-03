// Format, as an icon button in a code editor's header (docs/formatting.md). It renders at once: while the project's
// formatter is being read it is unavailable with a tooltip saying so, never a spinner. When formatting cannot run here
// (no formatter, not installed, a file type it does not format, Studio) it stays in place, `aria-disabled`, and its
// tooltip says why: a disabled <button> receives no pointer events, so its reason could never be shown.
import { createPortal } from 'react-dom';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ariaKeyShortcuts } from '../../lib/shortcutLabel';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../delayedTooltip';
import FittedTooltip from '../FittedTooltip';
import { centralIcon } from '../central/CentralIcon';
import { wand as centralWand } from '../central/centralGeometry';
import type { CodeFormatController } from './editorFormat';
import { formatBlockerOf, type CodeFormatTarget } from './formatCode';
import { formatBlockerText, formatShortcutLabel, formatterLabelOf } from './formatMessages';
import { useProjectFormatting } from './projectFormatting';
import './formatButton.css';

const WandIcon = centralIcon(centralWand, 12);

function placeTip(element: HTMLElement): { readonly anchor: TooltipAnchor; readonly host: HTMLElement } {
  return { anchor: tooltipAnchor(element.getBoundingClientRect()), host: tooltipHost(element) };
}

export function FormatButton(props: {
  readonly projectPath: string | undefined;
  readonly target: CodeFormatTarget;
  readonly controller: CodeFormatController;
}) {
  const translate = useTranslate();
  const state = useProjectFormatting(props.projectPath);
  const blocker = formatBlockerOf(state, props.target);
  const shortcut = formatShortcutLabel();
  const label =
    blocker === undefined
      ? translate('ui.shortcutTip', {
          label: translate('formatting.action.formatWith', { formatter: formatterLabelOf(state.kind === 'ready' ? state.info : undefined) }),
          shortcut,
        })
      : formatBlockerText(translate, blocker);
  const placement = useDelayedPlacement(placeTip);
  const shown = placement.value;
  return (
    <>
      <button
        type="button"
        className="ghost code-format-button"
        aria-label={blocker === undefined ? translate('formatting.action.format') : label}
        aria-disabled={blocker !== undefined}
        aria-keyshortcuts={ariaKeyShortcuts(shortcut)}
        data-format-state={blocker?.kind ?? 'ready'}
        onMouseEnter={(event) => placement.show(event.currentTarget)}
        onMouseLeave={placement.hide}
        onFocus={(event) => placement.show(event.currentTarget)}
        onBlur={placement.hide}
        onClick={() => {
          if (blocker === undefined) {
            placement.hide();
            void props.controller.run();
          }
        }}
      >
        <WandIcon size={12} />
        <span>{translate('formatting.action.format')}</span>
      </button>
      {shown !== undefined
        ? createPortal(
            <FittedTooltip role="tooltip" hidden anchor={shown.anchor}>
              {label}
            </FittedTooltip>,
            shown.host,
          )
        : undefined}
    </>
  );
}
