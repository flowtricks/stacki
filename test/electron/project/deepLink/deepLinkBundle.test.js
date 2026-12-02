// Goal: a packaged Stacki is registered for `stacki://` links on all three platforms. electron-builder writes the
// scheme from package.json `build.protocols` into the macOS Info.plist (CFBundleURLTypes) and into the Linux desktop
// file (`MimeType=x-scheme-handler/stacki`); its NSIS installer writes no protocol, so Windows registers at launch
// (electron/project/deepLink/deepLinkInstall.ts, `setAsDefaultProtocolClient` on a packaged run). Main hears the links
// through `open-url` and `second-instance`.
// Method: read package.json and check the declaration, and that no platform section replaces it with a list that drops
// the scheme; then check main.ts wires the install and the second launch's arguments, and that the Linux desktop entry
// electron-builder would write carries the scheme (its own LinuxTargetHelper, given this configuration).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const { repoPath } = require('../../../helpers/sources.js');

const manifest = JSON.parse(fs.readFileSync(repoPath('package.json'), 'utf8'));

test('the build declares the stacki scheme for every platform', () => {
  const protocols = manifest.build.protocols;
  assert.ok(Array.isArray(protocols), 'build.protocols is a list');
  const stacki = protocols.filter((protocol) => Array.isArray(protocol.schemes) && protocol.schemes.includes('stacki'));
  assert.equal(stacki.length, 1, 'exactly one protocol names stacki');
  assert.equal(typeof stacki[0].name, 'string');
  for (const platform of ['mac', 'win', 'linux']) {
    const own = manifest.build[platform]?.protocols;
    assert.ok(own === undefined || JSON.stringify(own).includes('"stacki"'), `${platform} does not replace the protocols with a list without stacki`);
  }
  assert.equal(manifest.build.mac.extendInfo.CFBundleURLTypes, undefined, 'Info.plist URL types come from build.protocols alone, never twice');
});

test('main hears links from the system and from a second launch', () => {
  const main = fs.readFileSync(repoPath('electron/main.ts'), 'utf8');
  assert.match(main, /installDeepLinks\(\s*app,\s*deepLinkRun,/);
  assert.match(main, /for \(const link of deepLinkArguments\(argv, 1\)\)/);
  assert.match(main, /wantsSingleInstance\(deepLinkRun\) && !app\.requestSingleInstanceLock\(\)/);
});

test('the Linux desktop entry electron-builder writes carries the scheme', async () => {
  let helper;
  try {
    helper = require(repoPath('node_modules/app-builder-lib/out/targets/LinuxTargetHelper.js'));
  } catch {
    console.log('deep-link-bundle: the Linux desktop entry check was skipped  [app-builder-lib is not installed]');
    return;
  }
  const packager = {
    config: manifest.build,
    platformSpecificBuildOptions: manifest.build.linux,
    fileAssociations: [],
    executableName: 'stacki',
    appInfo: { productName: 'Stacki', sanitizedProductName: 'Stacki', description: manifest.description },
    info: { metadata: { desktopName: undefined } },
  };
  const entry = await new helper.LinuxTargetHelper(packager).computeDesktopEntry(manifest.build.linux);
  assert.match(entry, /^MimeType=.*x-scheme-handler\/stacki;/m);
  assert.match(entry, /^Exec=.* %U$/m, 'the launcher passes the link as an argument');
});
