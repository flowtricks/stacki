// Launch the shipped executable, not the development Electron. CDP exercises
// its real renderer, preload, IPC, and native terminal under a virtual display.
// The launch and the probe are shared with the macOS and Windows smoke tests
// (packagedSmoke.ts); Linux adds the setuid sandbox flag and bash.
import assert = require('node:assert/strict');
import { launchAndProbe, packagedRendererProbe, smokeTerminalStart, type SmokeProbe } from './packagedSmoke';

// The Linux probe's own names, kept since 1.1: the release logs and linuxSmoke.test.ts read them.
const LINUX_PROBE: SmokeProbe = {
  platform: 'linux',
  terminalId: 'linux-smoke',
  // The split printf argument prevents the terminal's command echo from being
  // mistaken for output: only a functioning native PTY can produce the marker.
  command: "printf 'stacki-%s' 'linux-pty-ok'\n",
  marker: 'stacki-linux-pty-ok',
  result: 'linux-package-ok',
};

export function linuxSmokeRendererProbe(project: string): string {
  return packagedRendererProbe(project, LINUX_PROBE);
}

export function linuxSmokeTerminalStart(project: string) {
  return smokeTerminalStart(project, LINUX_PROBE.terminalId);
}

async function main(): Promise<void> {
  assert.equal(process.platform, 'linux', 'Run the package smoke test on Linux');
  const executable = process.argv[2];
  assert.ok(executable, 'Pass the installed Stacki executable or extracted AppRun');
  await launchAndProbe({ executable, extraArguments: ['--enable-sandbox'], environment: { ...process.env, SHELL: '/bin/bash' }, probe: LINUX_PROBE });
  console.log('Linux package: renderer, isolated preload, project IPC, and native PTY passed.');
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
