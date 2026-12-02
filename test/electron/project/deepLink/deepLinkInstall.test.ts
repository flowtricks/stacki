// Goal: `stacki://` links reach the service from every way the operating system hands them over, and Stacki registers
// itself for the scheme only when it should (electron/project/deepLink/deepLinkInstall.ts): packaged runs do, a
// development run does not unless STACKI_DEV_PROTOCOL=1, and the single-instance lock follows.
// Method: a stand-in for Electron's `app` (an event emitter plus recorded registration calls), so no test ever
// registers anything with the real system. Launch arguments are written the way macOS, Windows (an installer's
// `"Stacki.exe" "%1"`, Chromium's own switches before it) and Linux (`stacki %U`) pass them.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import {
  DEEP_LINK_INSTALL_LIMITS,
  DEV_PROTOCOL_VARIABLE,
  deepLinkArguments,
  deepLinkRegistration,
  installDeepLinks,
  wantsSingleInstance,
  type DeepLinkRun,
} from '#dist/electron/project/deepLink/deepLinkInstall.js';

const LINK = 'stacki://open?repo=https%3A%2F%2Fgithub.com%2Fowner%2Fname';

function fakeApp(defaultClient = false) {
  const emitter = new EventEmitter();
  const registered: Array<{ readonly protocol: string; readonly executable: string | undefined; readonly args: readonly string[] | undefined }> = [];
  const app = {
    on: (event: 'open-url', listener: (event: { preventDefault: () => void }, url: string) => void) => {
      emitter.on(event, listener);
    },
    isDefaultProtocolClient: () => defaultClient,
    setAsDefaultProtocolClient: (protocol: string, executable?: string, args?: string[]) => {
      registered.push({ protocol, executable, args });
      return true;
    },
  };
  return { app, emitter, registered };
}

const packagedMac: DeepLinkRun = {
  packaged: true,
  platform: 'darwin',
  environment: {},
  executable: '/Applications/Stacki.app/Contents/MacOS/Stacki',
  appPath: undefined,
};
const devWindows: DeepLinkRun = {
  packaged: false,
  platform: 'win32',
  environment: {},
  executable: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe',
  appPath: 'C:\\repo',
};

test('a cold start hears its own argument and macOS `open-url`; a running app hears `open-url` again', () => {
  const { app, emitter } = fakeApp();
  const received: string[] = [];
  installDeepLinks(
    app,
    { ...packagedMac, packaged: false },
    { argv: ['/Applications/Stacki.app/Contents/MacOS/Stacki', LINK], skip: 1 },
    (raw) => received.push(raw),
    () => undefined,
  );
  assert.deepEqual(received, [LINK], 'the launch argument');
  let prevented = 0;
  emitter.emit('open-url', { preventDefault: () => (prevented += 1) }, LINK);
  emitter.emit('open-url', { preventDefault: () => (prevented += 1) }, `${LINK}&branch=main`);
  assert.deepEqual(received, [LINK, LINK, `${LINK}&branch=main`]);
  assert.equal(prevented, 2, 'macOS is told the app took each link');
});

test('a second launch on Windows and Linux hands its link over among its arguments', () => {
  // Windows: Chromium may put its own switches first; the installer quotes "%1".
  assert.deepEqual(deepLinkArguments(['C:\\Program Files\\Stacki\\Stacki.exe', '--allow-file-access-from-files', '--original-process-start-time=1', LINK], 1), [
    LINK,
  ]);
  // Linux: `stacki %U` from the desktop file, and the sandbox switch the build adds.
  assert.deepEqual(deepLinkArguments(['/opt/Stacki/stacki', '--enable-sandbox', LINK], 1), [LINK]);
  // Development: Electron and the app's folder lead.
  assert.deepEqual(deepLinkArguments(['electron', '/repo', LINK], 2), [LINK]);
  // A link in capitals is still a link, for the parser to refuse with a toast; a folder is not one.
  assert.deepEqual(deepLinkArguments(['stacki', 'STACKI://open?repo=x', '/Users/me/Sites/blog', 'file:///x'], 1), ['STACKI://open?repo=x']);
  // Bounded: at most a few links from one launch, from the first 64 arguments.
  const many = ['stacki', ...Array.from({ length: 10 }, () => LINK)];
  assert.equal(deepLinkArguments(many, 1).length, DEEP_LINK_INSTALL_LIMITS.linksMax);
  const late = ['stacki', ...Array.from({ length: DEEP_LINK_INSTALL_LIMITS.argumentsMax }, () => '--x'), LINK];
  assert.deepEqual(deepLinkArguments(late, 1), []);
  assert.throws(() => deepLinkArguments([], -1), /Assertion failed: deepLinkArguments: skip is not negative/);
});

test('a packaged run registers the scheme unless it already holds it', () => {
  const fresh = fakeApp(false);
  assert.deepEqual(
    installDeepLinks(
      fresh.app,
      packagedMac,
      { argv: [], skip: 1 },
      () => undefined,
      () => undefined,
    ),
    { kind: 'register', executable: undefined, args: [] },
  );
  assert.deepEqual(fresh.registered, [{ protocol: 'stacki', executable: undefined, args: undefined }]);
  const holder = fakeApp(true);
  assert.deepEqual(
    installDeepLinks(
      holder.app,
      { ...packagedMac, platform: 'win32' },
      { argv: [], skip: 1 },
      () => undefined,
      () => undefined,
    ),
    {
      kind: 'none',
      reason: 'alreadyDefault',
    },
  );
  assert.deepEqual(holder.registered, []);
});

test('a development run never registers unless asked, and then launches itself with its folder', () => {
  const plain = fakeApp(false);
  assert.deepEqual(
    installDeepLinks(
      plain.app,
      devWindows,
      { argv: [], skip: 2 },
      () => undefined,
      () => undefined,
    ),
    { kind: 'none', reason: 'development' },
  );
  assert.deepEqual(plain.registered, [], 'nothing is registered with the system');
  assert.equal(wantsSingleInstance(devWindows), false);
  const optedIn = { ...devWindows, environment: { [DEV_PROTOCOL_VARIABLE]: '1' } };
  const asked = fakeApp(false);
  installDeepLinks(
    asked.app,
    optedIn,
    { argv: [], skip: 2 },
    () => undefined,
    () => undefined,
  );
  assert.equal(asked.registered.length, 1);
  assert.equal(asked.registered[0]?.executable, devWindows.executable);
  assert.equal(asked.registered[0]?.args?.length, 1);
  assert.equal(wantsSingleInstance(optedIn), true, 'a registered development run takes the lock, or each link opens another window');
  assert.deepEqual(
    deepLinkRegistration({ ...optedIn, platform: 'darwin' }, () => false),
    { kind: 'register', executable: undefined, args: [] },
  );
  assert.deepEqual(
    deepLinkRegistration({ ...devWindows, environment: { [DEV_PROTOCOL_VARIABLE]: 'yes' } }, () => false),
    { kind: 'none', reason: 'development' },
  );
  assert.equal(wantsSingleInstance(packagedMac), true);
});
