// The preview server's status dot, beside the address (serverStatus.ts says when it shows). A small icon button:
// its shape and its tooltip say the state as much as its colour does (a tick running, a clock starting, a square
// stopped, a warning when it stopped by itself), so colour is never the only sign. Pressing it opens the shared
// Menu: the state as its first row, then Start or Stop, Restart, and the server's output.
import { useEffect, useState } from 'react';
import { centralIcon } from '../../../ui/central/CentralIcon';
import {
  arrowRotateClockwise as centralRestart,
  checkCircle as centralCheckCircle,
  clock as centralClock,
  play as centralPlay,
  stop as centralStop,
  terminal as centralTerminal,
  warning as centralWarning,
} from '../../../ui/central/centralGeometry';
import Menu, { useMenuTrigger, type MenuEntry } from '../../../ui/Menu';
import FittedTooltip from '../../../ui/FittedTooltip';
import { useDelayedTooltip } from '../../../ui/delayedTooltip';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { Translator } from '../../../lib/i18n/localeContext';
import { serverActions, serverStatusShown, serverStatusShownAtMs, serverTone, type ServerStatus } from './serverStatus';
import { useServerControl, type ServerControlActions } from './serverControlBus';
import { useServerStatusAlwaysShown } from './serverStatusPreference';
import './serverStatus.css';

const RunningIcon = centralIcon(centralCheckCircle, 12);
const StartingIcon = centralIcon(centralClock, 12);
const StoppedIcon = centralIcon(centralStop, 12);
const CrashedIcon = centralIcon(centralWarning, 12);
const StartIcon = centralIcon(centralPlay, 16);
const StopIcon = centralIcon(centralStop, 16);
const RestartIcon = centralIcon(centralRestart, 16);
const OutputIcon = centralIcon(centralTerminal, 16);

export function ServerStatusDot() {
  const { status, actions, hasOutput } = useServerControl();
  // No project owns the server (Studio, the welcome screen, a main process without the channels): nothing to show.
  if (actions === undefined) {
    return undefined;
  }
  return <ServerStatusButton status={status} actions={actions} hasOutput={hasOutput} />;
}

function ServerStatusButton({
  status,
  actions,
  hasOutput,
}: {
  readonly status: ServerStatus;
  readonly actions: ServerControlActions;
  readonly hasOutput: boolean;
}) {
  const translate = useTranslate();
  const alwaysShown = useServerStatusAlwaysShown();
  const nowMs = useClockAt(alwaysShown ? undefined : serverStatusShownAtMs(status));
  const menu = useMenuTrigger();
  const tooltip = useDelayedTooltip();
  // An open menu keeps its dot: the server coming up while the person reads the menu must not pull it away.
  if (!menu.open && !serverStatusShown(status, { alwaysShown, nowMs })) {
    return undefined;
  }
  const label = statusLabel(status, translate);
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className={`titlebar-btn server-status is-${serverTone(status)}`}
        data-server-status={status.kind === 'stopped' ? `stopped-${status.cause}` : status.kind}
        aria-label={translate('preview.server.dotLabel', { status: label })}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onMouseEnter={tooltip.show}
        onMouseLeave={tooltip.hide}
        onClick={() => {
          tooltip.hide();
          menu.toggle();
        }}
      >
        <StatusGlyph status={status} />
      </button>
      {tooltip.value && !menu.open ? <FittedTooltip anchor={tooltip.value}>{label}</FittedTooltip> : undefined}
      <Menu
        open={menu.open}
        anchor={menu.anchor}
        label={translate('preview.server.menu')}
        onClose={menu.close}
        placement="below-end"
        className="server-status-menu"
        entries={menuEntries(status, closingFirst(actions, menu.close), { hasOutput }, translate)}
      />
    </>
  );
}

function StatusGlyph({ status }: { readonly status: ServerStatus }) {
  switch (status.kind) {
    case 'running': {
      return <RunningIcon />;
    }
    case 'starting':
    case 'restarting': {
      return <StartingIcon />;
    }
    case 'stopped': {
      return status.cause === 'asked' ? <StoppedIcon /> : <CrashedIcon />;
    }
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

/** The state in words: the tooltip, the menu's first row and the button's accessible name. */
export function statusLabel(status: ServerStatus, translate: Translator): string {
  switch (status.kind) {
    case 'running': {
      return translate('preview.server.status.running');
    }
    case 'starting': {
      return translate('preview.server.status.starting');
    }
    case 'restarting': {
      return translate('preview.server.status.restarting');
    }
    case 'stopped': {
      return status.cause === 'asked' ? translate('preview.server.status.stopped') : translate('preview.server.status.crashed');
    }
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

function menuEntries(
  status: ServerStatus,
  actions: ServerControlActions,
  { hasOutput }: { readonly hasOutput: boolean },
  translate: Translator,
): readonly MenuEntry[] {
  const allowed = serverActions(status);
  const entries: MenuEntry[] = [
    // The state is a row like the others, not a paragraph: it reads first, and choosing it does nothing.
    { kind: 'item', id: 'status', label: statusLabel(status, translate), icon: <StatusGlyph status={status} />, disabled: true, onSelect: () => undefined },
  ];
  if (allowed.start) {
    entries.push({ kind: 'item', id: 'start', label: translate('preview.server.start'), icon: <StartIcon />, onSelect: actions.start });
  } else {
    entries.push({
      kind: 'item',
      id: 'stop',
      label: translate('preview.server.stop'),
      icon: <StopIcon />,
      tooltip: translate('preview.server.stopTip'),
      disabled: !allowed.stop,
      onSelect: actions.stop,
    });
  }
  entries.push({
    kind: 'item',
    id: 'restart',
    label: translate('preview.server.restart'),
    icon: <RestartIcon />,
    disabled: !allowed.restart,
    onSelect: actions.restart,
  });
  entries.push({
    kind: 'item',
    id: 'output',
    label: translate('preview.server.output'),
    icon: <OutputIcon />,
    disabled: !hasOutput,
    onSelect: actions.showOutput,
  });
  return entries;
}

// The time now, drawn again once when `atMs` passes: a start that turns slow shows its dot without anything else changing.
function useClockAt(atMs: number | undefined): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (atMs === undefined) {
      return undefined;
    }
    const waitMs = atMs - Date.now();
    if (waitMs <= 0) {
      setNowMs(Date.now());
      return undefined;
    }
    const timer = setTimeout(() => setNowMs(Date.now()), waitMs + 1);
    return () => clearTimeout(timer);
  }, [atMs]);
  return Math.max(nowMs, Date.now());
}

// Each action closes the menu itself before it runs. Why: Stop and Start change what the address bar draws in the same
// turn, and the menu's own close after the choice was lost to that, leaving it marked open with nothing on screen, so
// the next press on the dot only closed it.
function closingFirst(actions: ServerControlActions, close: () => void): ServerControlActions {
  return {
    start: () => {
      close();
      actions.start();
    },
    stop: () => {
      close();
      actions.stop();
    },
    restart: () => {
      close();
      actions.restart();
    },
    showOutput: () => {
      close();
      actions.showOutput();
    },
  };
}
