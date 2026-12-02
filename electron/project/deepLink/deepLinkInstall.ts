// Where `stacki://` links come in from the operating system, and how Stacki is registered to receive them.
//
//   macOS    Info.plist's CFBundleURLTypes (package.json build.protocols), delivered as `open-url`, before the app is
//            ready on a cold start and at any time after.
//   Windows  the registry, written by `setAsDefaultProtocolClient` on a packaged launch (the NSIS installer does not
//            write protocols); the link is an argument of a new launch, which the single-instance lock turns into
//            `second-instance` on the running one.
//   Linux    the desktop file's `MimeType=x-scheme-handler/stacki` (package.json build.protocols), plus
//            `setAsDefaultProtocolClient` for an AppImage; the link is an argument, as on Windows.
//
// A development run never registers itself unless asked (`STACKI_DEV_PROTOCOL=1`): it would take the scheme from the
// installed Stacki on that computer. Everything here takes the Electron app as a facade, so a test drives it without
// touching the real system.
import * as path from 'path';
import { assert } from '../../../shared/core/assert';
import { DEEP_LINK_SCHEME } from '../../../shared/ipc/deepLink';

export const DEEP_LINK_INSTALL_LIMITS = {
  /** Arguments of one launch looked at for links (as FOLDER_OPEN_LIMITS.argumentsMax). */
  argumentsMax: 64,
  /** Links taken from one launch; the gate keeps only the newest waiting anyway. */
  linksMax: 4,
} as const satisfies Record<string, number>;

/** The environment variable that lets a development run register itself as the scheme's handler. */
export const DEV_PROTOCOL_VARIABLE = 'STACKI_DEV_PROTOCOL';

/** The part of Electron's `app` this file uses. */
export interface DeepLinkApp {
  readonly on: (event: 'open-url', listener: (event: { preventDefault: () => void }, url: string) => void) => void;
  readonly isDefaultProtocolClient: (protocol: string, executable?: string, args?: string[]) => boolean;
  readonly setAsDefaultProtocolClient: (protocol: string, executable?: string, args?: string[]) => boolean;
}

/** What kind of run this is, for the registration decision. */
export interface DeepLinkRun {
  readonly packaged: boolean;
  readonly platform: NodeJS.Platform;
  readonly environment: NodeJS.ProcessEnv;
  /** process.execPath and, in development, the app's folder (process.argv[1]): what a development registration launches. */
  readonly executable: string;
  readonly appPath: string | undefined;
}

export type Registration =
  | { readonly kind: 'none'; readonly reason: 'development' | 'alreadyDefault' }
  | { readonly kind: 'register'; readonly executable: string | undefined; readonly args: readonly string[] };

/** Whether to register now, and with what. Pure: the caller does it. */
export function deepLinkRegistration(run: DeepLinkRun, isDefault: (executable: string | undefined, args: readonly string[]) => boolean): Registration {
  if (run.packaged) {
    // macOS reads Info.plist and Linux's .deb the desktop file; registering again is what covers Windows and an AppImage.
    return isDefault(undefined, []) ? { kind: 'none', reason: 'alreadyDefault' } : { kind: 'register', executable: undefined, args: [] };
  }
  if (run.environment[DEV_PROTOCOL_VARIABLE] !== '1') {
    return { kind: 'none', reason: 'development' };
  }
  // A development run is Electron with the app's folder as its argument; Windows and Linux launch exactly that.
  const args = run.platform === 'darwin' || run.appPath === undefined ? [] : [path.resolve(run.appPath)];
  const executable = run.platform === 'darwin' ? undefined : run.executable;
  return isDefault(executable, args) ? { kind: 'none', reason: 'alreadyDefault' } : { kind: 'register', executable, args };
}

/** Whether the run takes the single-instance lock: packaged, or a development run that registered itself. */
export function wantsSingleInstance(run: Pick<DeepLinkRun, 'packaged' | 'environment'>): boolean {
  return run.packaged || run.environment[DEV_PROTOCOL_VARIABLE] === '1';
}

/**
 * The links among a launch's arguments. `skip` leaves out the program (one packaged, two in development). An
 * argument that starts with the scheme in any letter case is a link for the parser to judge: a link in capitals is
 * refused with a toast rather than mistaken for a folder. Everything else is the folder code's (folderOpen.ts).
 */
export function deepLinkArguments(argv: readonly string[], skip: number): readonly string[] {
  assert(Number.isSafeInteger(skip), 'deepLinkArguments: skip is an integer');
  assert(skip >= 0, 'deepLinkArguments: skip is not negative');
  const links = argv
    .slice(skip, skip + DEEP_LINK_INSTALL_LIMITS.argumentsMax)
    .filter((argument) => argument.slice(0, DEEP_LINK_SCHEME.length + 1).toLowerCase() === `${DEEP_LINK_SCHEME}:`)
    .slice(0, DEEP_LINK_INSTALL_LIMITS.linksMax);
  assert(links.length <= DEEP_LINK_INSTALL_LIMITS.linksMax, 'deepLinkArguments: bounded by the link limit');
  return links;
}

/**
 * Wires the operating system's links to `receive`: `open-url` (macOS), and this launch's own arguments (Windows and
 * Linux, a cold start). A second launch's arguments come through main's `second-instance` handler, which calls
 * `deepLinkArguments` itself. Registers when `deepLinkRegistration` says so. Call before the app is ready, so a
 * cold-start `open-url` is heard.
 */
export function installDeepLinks(
  app: DeepLinkApp,
  run: DeepLinkRun,
  launch: { readonly argv: readonly string[]; readonly skip: number },
  receive: (raw: string) => void,
  log: (message: string) => void,
): Registration {
  app.on('open-url', (event, url) => {
    // Default prevented, so macOS knows the app took the link.
    event.preventDefault();
    receive(url);
  });
  for (const link of deepLinkArguments(launch.argv, launch.skip)) {
    receive(link);
  }
  const registration = deepLinkRegistration(run, (executable, args) =>
    executable === undefined ? app.isDefaultProtocolClient(DEEP_LINK_SCHEME) : app.isDefaultProtocolClient(DEEP_LINK_SCHEME, executable, [...args]),
  );
  if (registration.kind === 'register') {
    const registered =
      registration.executable === undefined
        ? app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME)
        : app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, registration.executable, [...registration.args]);
    if (!registered) {
      log('[deep-link] the system did not register Stacki for stacki:// links');
    }
  }
  return registration;
}
