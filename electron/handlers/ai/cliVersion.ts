// The version of an installed Claude Code or Codex, read from where it is installed, without running it.
//
// Why: the AI panel's model list is whatever the person's own CLI reports, so an old copy shows old models.
// Two things need its version: choosing between several installed copies (findCli, agentRegistry.ts) and saying that
// the one in use is too old (agentHost.ts `availability`). Both are asked often and synchronously, so no process
// starts here. An install this cannot read (the native Windows .exe, a wrapper script) has no known version here.
//
// What is read for Claude Code, from the file `findCli` resolved through links:
// - Anthropic's native installer: the file is named by its version (…/claude/versions/2.1.332).
// - Homebrew: the version is a folder (…/Caskroom/claude-code/2.1.332/claude).
// - npm, pnpm, Bun and the old ~/.claude/local install: the package's package.json, either around the file or in
//   the node_modules folder beside a wrapper (a .cmd shim, ~/.claude/local/claude).
//
// What is read for Codex:
// - OpenAI's standalone installer: the release's folder (~/.codex/packages/standalone/releases/0.180.0-aarch64-apple-darwin/).
// - Homebrew: the version is a folder (…/Caskroom/codex/0.180.0/).
// - npm, pnpm and Bun: the package's package.json, as for Claude Code.
// - A packaged build, such as the one inside the ChatGPT app: `codex-package.json` beside its `bin` folder.
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';

const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}/;
const VERSIONED_PATH = /\/(?:claude\/versions|Caskroom\/claude-code(?:@latest)?)\/(\d{1,6}\.\d{1,6}\.\d{1,6})(?:\/|$)/;
const CODEX_VERSIONED_PATH = /\/(?:standalone\/releases|Caskroom\/codex|Cellar\/codex)\/(\d{1,6}\.\d{1,6}\.\d{1,6})(?:[-_/]|$)/;

const CLAUDE_PACKAGE = '@anthropic-ai/claude-code';
export const CODEX_PACKAGE = '@openai/codex';

/** Reads a small text file; undefined for one that cannot be read. */
type ReadText = (file: string) => string | undefined;

/** The `X.Y.Z` a version text starts with ("2.1.332 (Claude Code)" is "2.1.332"), or undefined. */
export function versionIn(text: string): string | undefined {
  return VERSION.exec(text.trim())?.[0];
}

/** Whether version `left` is older than `right`; both are `X.Y.Z`. */
export function isOlderVersion(left: string, right: string): boolean {
  assert(VERSION.test(left), 'isOlderVersion: a version');
  assert(VERSION.test(right), 'isOlderVersion: a version to compare with');
  const parts = (version: string): readonly number[] => version.split('.').map((part) => Number.parseInt(part, 10));
  const [mine, theirs] = [parts(left), parts(right)];
  for (let index = 0; index < 3; index++) {
    const difference = (mine[index] ?? 0) - (theirs[index] ?? 0);
    if (difference !== 0) {
      return difference < 0;
    }
  }
  return false;
}

/** The version of the Claude Code at `file`; `readText` answers undefined for a file that cannot be read. */
export function claudeInstalledVersion(file: string, readText: ReadText): string | undefined {
  return VERSIONED_PATH.exec(slashed(file))?.[1] ?? packageVersion(file, CLAUDE_PACKAGE, readText);
}

/** The version of the Codex at `file`; `readText` answers undefined for a file that cannot be read. */
export function codexInstalledVersion(file: string, readText: ReadText): string | undefined {
  const named = CODEX_VERSIONED_PATH.exec(slashed(file))?.[1];
  return (
    named ??
    packageVersion(file, CODEX_PACKAGE, readText) ??
    manifestVersion(joinedLike(file, `${parentOf(parentOf(slashed(file)))}/codex-package.json`), readText)
  );
}

/** The version in the package.json of the npm package `name` that holds `file`, or that a shim at `file` stands beside. */
function packageVersion(file: string, name: string, readText: ReadText): string | undefined {
  const whole = slashed(file);
  const at = whole.lastIndexOf(`/node_modules/${name}/`);
  const folder = at < 0 ? parentOf(whole) : whole.slice(0, at);
  return manifestVersion(joinedLike(file, `${folder}/node_modules/${name}/package.json`), readText);
}

/** The `version` of the JSON file at `manifest`, or undefined when there is none to read. */
function manifestVersion(manifest: string, readText: ReadText): string | undefined {
  const source = readText(manifest);
  if (source === undefined) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return undefined;
  }
  const version = toRecord(parsed)?.['version'];
  return typeof version === 'string' ? versionIn(version) : undefined;
}

function slashed(file: string): string {
  return file.replaceAll('\\', '/');
}

function parentOf(slashedFile: string): string {
  return slashedFile.slice(0, Math.max(0, slashedFile.lastIndexOf('/')));
}

/** `slashedFile` spelled as `file` is: a Windows path keeps its backslashes. */
function joinedLike(file: string, slashedFile: string): string {
  return file.includes('\\') ? path.win32.normalize(slashedFile) : path.posix.normalize(slashedFile);
}
