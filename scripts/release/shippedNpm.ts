// The npm that comes with Node: the one GitHub's jobs install with.
//
// setup-node gives a job the Node named in .nvmrc and the npm inside it. A developer's `npm` is often a newer one
// installed on its own, and the two can read the same package.json differently: in 1.4.36 npm 11 accepted an override
// that npm 10 ignored, so every local check passed and `npm ci` failed on GitHub after the push. The local Node carries
// GitHub's npm too, whatever `npm` on PATH is, so a check can use it without a download.
//
// An answer is a path only when it is that npm. Anything else is a reason, which the caller must treat as a failure:
// a check made with some other npm would pass for the very lockfile it is there to refuse.

import path = require('node:path');

/** The npm major inside each Node major. A new Node in .nvmrc needs its line here, read from that Node's own npm. */
const NPM_MAJOR_BY_NODE_MAJOR: ReadonlyMap<string, string> = new Map([['22', '10']]);

export type ShippedNpm = { readonly kind: 'found'; readonly cli: string; readonly version: string } | { readonly kind: 'unavailable'; readonly reason: string };

export interface ShippedNpmProbe {
  /** The running Node, with symbolic links resolved. */
  readonly nodePath: string;
  /** As in process.versions.node: `22.23.4`. */
  readonly nodeVersion: string;
  readonly platform: NodeJS.Platform;
  /** The text of .nvmrc. */
  readonly pinnedNode: string;
  /** The `version` in a package.json; undefined when there is no such file. */
  readonly packageVersion: (packageFile: string) => string | undefined;
}

export function findShippedNpm(probe: ShippedNpmProbe): ShippedNpm {
  const nodeMajor = majorOf(probe.nodeVersion);
  const pinnedMajor = majorOf(probe.pinnedNode.trim().replace(/^v/, ''));
  if (nodeMajor !== pinnedMajor) {
    return unavailable(`this is Node ${probe.nodeVersion}, and GitHub installs with Node ${pinnedMajor} (.nvmrc). Run it with Node ${pinnedMajor}.`);
  }
  const npmMajor = NPM_MAJOR_BY_NODE_MAJOR.get(nodeMajor);
  if (npmMajor === undefined) {
    return unavailable(`which npm Node ${nodeMajor} ships is not recorded. Add it to NPM_MAJOR_BY_NODE_MAJOR in scripts/release/shippedNpm.ts.`);
  }
  const paths = probe.platform === 'win32' ? path.win32 : path.posix;
  const beside = paths.dirname(probe.nodePath);
  const modules = probe.platform === 'win32' ? paths.join(beside, 'node_modules') : paths.join(beside, '..', 'lib', 'node_modules');
  const folder = paths.join(modules, 'npm');
  const version = probe.packageVersion(paths.join(folder, 'package.json'));
  if (version === undefined) {
    return unavailable(`Node ${probe.nodeVersion} has no npm in ${folder}. Use a Node that comes with its npm (nodejs.org, nvm, Homebrew).`);
  }
  if (majorOf(version) !== npmMajor) {
    return unavailable(`${folder} holds npm ${version}, not the npm ${npmMajor} that Node ${nodeMajor} ships. Reinstall Node ${nodeMajor}.`);
  }
  return { kind: 'found', cli: paths.join(folder, 'bin', 'npm-cli.js'), version };
}

function unavailable(reason: string): ShippedNpm {
  return { kind: 'unavailable', reason: `GitHub's npm cannot be checked here: ${reason}` };
}

function majorOf(version: string): string {
  const [major] = version.split('.');
  return major ?? '';
}
