// Desktop's Config view: the feature with Desktop's way to the project (src/ipc/configOptionsBridge.ts), the Hosting
// and Add-ons rows' own hosts (siteHostingDesktop.tsx, siteIntegrationsDesktop.ts) and what the person's role
// allows. Composed here because features may not import each other.
import { useMemo, useRef } from 'react';
import ConfigOptionsScreen from '../../features/configOptions/ConfigOptionsScreen';
import { desktopConfigOptionsHost } from '../../ipc/configOptionsBridge';
import { configAccessOf, type ConfigOptionsHost, type ConfigUndo } from '../../lib/configOptionsHost';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { requestSettingsSection } from '../../lib/settingsSections';
import type { CodeReveal } from '../../lib/codeReveal';
import { desktopSiteHostingHost } from './siteHostingDesktop';
import { desktopSiteIntegrationsHost } from './siteIntegrationsDesktop';

/** The most screens listening for a hosting or add-on write at once: the one Config screen, and a few for tests. */
const CHANGE_LISTENERS_MAX = 8;

export function DesktopConfigOptions({
  projectPath,
  code,
  record,
  notify,
  openFile,
}: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly record: (step: ConfigUndo) => void;
  readonly notify: (message: string) => void;
  /** Opens a project file in the code window, at a line when given; undefined where the role has no code. */
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
}) {
  // The app's undo, toasts and file opener are read when used, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const openRef = useRef(openFile);
  openRef.current = openFile;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const canOpen = openFile !== undefined;
  const translate = useTranslate();
  const host = useMemo((): ConfigOptionsHost => {
    // A hosting or add-on change is written by main outside the config service: the screen is told to read again.
    const listeners = new Set<() => void>();
    const changed = (): void => listeners.forEach((listener) => listener());
    const base = desktopConfigOptionsHost({
      projectPath,
      access: configAccessOf({ code }),
      record: (step) => recordRef.current(step),
      openFile: canOpen ? (file, at) => openRef.current?.(file, at) : undefined,
      openView: (target) => requestSettingsSection(target),
    });
    const hosting = desktopSiteHostingHost({
      projectPath,
      translate,
      record: (step) => recordRef.current(step),
      notify: (message) => notifyRef.current(message),
      changed,
    });
    const integrations = desktopSiteIntegrationsHost({
      projectPath,
      translate,
      record: (step) => recordRef.current(step),
      notify: (message) => notifyRef.current(message),
      changed,
      openFile: canOpen ? (file, at) => openRef.current?.(file, at) : undefined,
    });
    return {
      ...base,
      hosting,
      integrations,
      watch: (listener: () => void) => {
        if (listeners.size >= CHANGE_LISTENERS_MAX) {
          throw new Error('Assertion failed: Config change listeners are bounded');
        }
        listeners.add(listener);
        const stop = base.watch(listener);
        return () => {
          listeners.delete(listener);
          stop();
        };
      },
    };
  }, [projectPath, code, canOpen, translate]);
  return <ConfigOptionsScreen host={host} notify={notify} />;
}
