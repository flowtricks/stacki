// Format, as an icon button in a code editor's header (docs/formatting.md). It renders at once: while the project's
// formatter is being read it is unavailable with a tooltip saying so, never a spinner. When formatting cannot run here
// (no formatter, not installed, a file type it does not format, Studio) it stays in place, `aria-disabled`, and its
// tooltip says why: a disabled <button> receives no pointer events, so its reason could never be shown.
import { createPortal } from 'react-dom';
import Menu, { useMenuTrigger } from '../Menu';
import { runAddAstroSupport } from './astroSupport';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ariaKeyShortcuts } from '../../lib/shortcutLabel';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../delayedTooltip';
import FittedTooltip from '../FittedTooltip';
import { centralIcon } from '../central/CentralIcon';
import { wand as centralWand } from '../central/centralGeometry';
import type { CodeFormatController } from './editorFormat';
import { formatBlockerOf, type CodeFormatTarget } from './formatCode';
import { astroSupportActionText, formatActionText, formatBlockerText, formatReadyText, formatShortcutLabel } from './formatMessages';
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
  const label = blocker === undefined ? formatReadyText(translate, state.kind === 'ready' ? state.info : undefined) : formatBlockerText(translate, blocker);
  const placement = useDelayedPlacement(placeTip);
  const shown = placement.value;
  // An `.astro` file Prettier cannot format yet keeps an enabled-looking button: its menu holds the one-click fix.
  const fixable = blocker?.kind === 'astro-support';
  // The app's own menu trigger, as every menu button uses it: the anchor is the button, a click toggles.
  const menu = useMenuTrigger();
  const { projectPath, controller } = props;
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className="ghost code-format-button"
        aria-label={blocker === undefined ? formatActionText(translate) : label}
        aria-disabled={blocker !== undefined && !fixable}
        aria-haspopup={fixable ? 'menu' : undefined}
        aria-keyshortcuts={ariaKeyShortcuts(shortcut)}
        data-format-state={blocker?.kind ?? 'ready'}
        onMouseEnter={(event) => placement.show(event.currentTarget)}
        onMouseLeave={placement.hide}
        onFocus={(event) => placement.show(event.currentTarget)}
        onBlur={placement.hide}
        onClick={() => {
          placement.hide();
          if (blocker === undefined) {
            void controller.run();
          } else if (fixable) {
            menu.toggle();
          }
        }}
      >
        <WandIcon size={12} />
        <span>{formatActionText(translate)}</span>
      </button>
      {shown !== undefined
        ? createPortal(
            <FittedTooltip role="tooltip" hidden anchor={shown.anchor}>
              {label}
            </FittedTooltip>,
            shown.host,
          )
        : undefined}
      <Menu
        open={menu.open && fixable}
        anchor={menu.anchor}
        label={formatActionText(translate)}
        entries={[
          {
            kind: 'item',
            id: 'add-astro-support',
            label: astroSupportActionText(translate),
            tooltip: label,
            onSelect: () => {
              if (projectPath !== undefined) {
                void runAddAstroSupport(projectPath, translate).then((added) => (added ? controller.run() : undefined));
              }
            },
          },
        ]}
        onClose={menu.close}
      />
    </>
  );
}
