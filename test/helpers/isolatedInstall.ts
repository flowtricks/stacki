// Packages laid out as Bun's isolated linker leaves them (`linker = "isolated"`, and every new Bun workspace): the top
// of node_modules links only what package.json names, and each package's real folder is
// `node_modules/.bun/<name>@<version>/node_modules/<name>`, with links to its own dependencies beside it. pnpm's
// `.pnpm` has the same shape. Written by hand where a test needs a package a real install would not make
// (a broken one, one linked from elsewhere) or runs without Desktop's build (Studio's); bunSite.ts runs the real Bun.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface IsolatedPackage {
  /** Its package.json, beside `name` and `version`. */
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly files?: Readonly<Record<string, string>>;
  /** The packages of this install it depends on. */
  readonly needs?: readonly string[];
}

const VERSION = '1.0.0';

/** Bun's folder for a package has `+` where a scoped name has `/`. */
function realFolder(root: string, name: string): string {
  return path.join(root, 'node_modules', '.bun', `${name.replace('/', '+')}@${VERSION}`, 'node_modules', name);
}

function link(target: string, at: string): void {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  // A junction on Windows, which needs no permission to make and is what Bun and pnpm make there.
  fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
}

/** Installs `packages` into `root`, with only `direct` at the top of its node_modules. */
export function writeIsolatedInstall(root: string, packages: Readonly<Record<string, IsolatedPackage>>, direct: readonly string[]): void {
  for (const [name, entry] of Object.entries(packages)) {
    const folder = realFolder(root, name);
    const files = { 'package.json': JSON.stringify({ name, version: VERSION, type: 'module', ...entry.manifest }), ...entry.files };
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.writeFileSync(path.join(folder, file), text);
    }
    for (const needed of entry.needs ?? []) {
      assert.ok(needed in packages, `${name} needs ${needed}, which this install has`);
      link(realFolder(root, needed), path.join(root, 'node_modules', '.bun', `${name.replace('/', '+')}@${VERSION}`, 'node_modules', needed));
    }
  }
  for (const name of direct) {
    link(realFolder(root, name), path.join(root, 'node_modules', name));
  }
}
