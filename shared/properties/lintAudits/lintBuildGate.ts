// Running the project's own ESLint and Stylelint when the site builds, so an audit set to Error stops a build
// (docs/lint-audits.md, "When the site builds"). Pure: package.json's scripts in, a state per tool and the script edits
// out. Nothing here reads or writes a file; the service (electron/project/lintAudits/lintBuildGateFiles.ts) does.
//
// What it writes, package.json `scripts` only:
// - a conventional script for the tool when the project has none that runs it alone (`lint`, `lint:css`), and
// - `build` made an explicit chain, `<pm> run lint && <pm> run lint:css && <the build as it was>`, never `prebuild`
//   (pnpm, Yarn 2+ and Bun do not run pre scripts by default).
// A `build` that is missing or not a plain command line (`;`, `||`, pipes, subshells, redirects, `cross-env`) is never
// guessed at: the state is `manual`, with the exact lines to add. Lighthouse CI is never chained into `build`: it needs
// a built site, a server and a Chrome, which a host's build usually lacks; it only gets a script of its own for a CI.
//
// Turning a tool off takes out only what runs it: its segment of `build` (the rest stays byte for byte) and the scripts
// Stacki added (`.stacki/build-gate.json` records each with the command it wrote) while they still hold that command and
// nothing else runs them. A script changed since, or still used, is kept and reported.
import { assert } from '../../core/assert';
import { record as parseRecordValue, text } from '../../core/boundary';
import { err, ok, type Result } from '../../core/result';
import type { LintBuildGate, LintError, LintGateTool, LintKeptScript, LintPackageManager, LintSetupState } from './lintAuditsTypes';

/** The tools a build runs, in the order its chain runs them. */
export const LINT_BUILD_TOOLS = ['eslint', 'stylelint'] as const satisfies readonly LintGateTool[];
export type LintBuildTool = (typeof LINT_BUILD_TOOLS)[number];

/** Where Stacki records the scripts it added, so turning a tool off removes only those. */
export const LINT_BUILD_RECORD_FILE = '.stacki/build-gate.json';

/**
 * The command each tool's script runs, as Stacki writes it. ESLint: the project's own config and ignores, and no
 * `--max-warnings`, so only Errors fail. Stylelint: stylesheets and the `<style>` blocks of `.astro` files (the config
 * Stacki writes parses them with postcss-html), never the build output, and a project without CSS passes.
 * Lighthouse CI: its whole run as the project configured it.
 */
export const LINT_SCRIPT_COMMANDS: Readonly<Record<LintGateTool, string>> = {
  eslint: 'eslint .',
  stylelint: 'stylelint "**/*.{css,astro}" --ignore-pattern "dist/**" --allow-empty-input',
  lighthouse: 'lhci autorun',
};

/** The conventional names of each tool's script, the first one free is used when no script can be reused. */
export const LINT_SCRIPT_NAMES: Readonly<Record<LintGateTool, readonly string[]>> = {
  eslint: ['lint', 'lint:js', 'lint:eslint'],
  stylelint: ['lint:css', 'lint:styles', 'lint:stylelint'],
  lighthouse: ['lighthouse', 'lhci', 'lighthouse:ci'],
};

const TOOL_BINS: Readonly<Record<LintGateTool, string>> = { eslint: 'eslint', stylelint: 'stylelint', lighthouse: 'lhci' };

/** How a package manager runs a script by name, as the chain names it. */
export function scriptRunner(manager: LintPackageManager): string {
  switch (manager) {
    case 'npm':
      return 'npm run';
    case 'pnpm':
      return 'pnpm run';
    case 'yarn':
      return 'yarn';
    case 'bun':
      return 'bun run';
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

/** What the gate reads: package.json's scripts in file order (undefined: no package.json), and Stacki's record. */
export interface BuildGateInput {
  readonly scripts: ReadonlyMap<string, string> | undefined;
  readonly manager: LintPackageManager;
  readonly record: ReadonlyMap<string, string>;
  readonly setup: Readonly<Record<LintGateTool, LintSetupState>>;
}

/** A plan's writes: each script set or removed, and the record afterwards (empty: the record file goes). */
export interface BuildGateEdits {
  readonly scripts: readonly ({ readonly name: string; readonly command: string } | { readonly name: string; readonly remove: true })[];
  readonly record: ReadonlyMap<string, string>;
  readonly kept: readonly LintKeptScript[];
}

// ----- the record -----

/** `.stacki/build-gate.json`: `{ "scripts": { "<name>": "<the command Stacki wrote>" } }`. */
export function parseBuildGateRecord(input: unknown): ReadonlyMap<string, string> {
  const scripts = parseRecordValue(parseRecordValue(input)['scripts']);
  const entries = new Map<string, string>();
  for (const [name, command] of Object.entries(scripts)) {
    if (name.length === 0) {
      throw new Error('Build gate record: a script has a name');
    }
    entries.set(name, text(command));
  }
  return entries;
}

/** The record's text, or undefined when it holds nothing (the file is removed). */
export function buildGateRecordText(entries: ReadonlyMap<string, string>): string | undefined {
  if (entries.size === 0) {
    return undefined;
  }
  return `${JSON.stringify({ scripts: Object.fromEntries(entries) }, undefined, 2)}\n`;
}

// ----- reading a command line -----

interface Segment {
  readonly text: string;
  /** Offsets of the trimmed segment in the line. */
  readonly start: number;
  readonly end: number;
}

type Chain = { readonly kind: 'simple'; readonly segments: readonly Segment[] } | { readonly kind: 'complex' };

/**
 * A line of `&&`-joined commands, each with its place in the line, or `complex` for anything else a shell would read
 * differently once a command is put in front of it: `;`, `||`, a pipe, a lone `&`, subshells, command substitution,
 * redirects, a line break, or `cross-env` (whose own argument rules differ across platforms).
 */
export function chainOf(line: string): Chain {
  if (/[;|<>`()\n\r]|\$\(|\bcross-env\b/.test(line)) {
    return { kind: 'complex' };
  }
  const segments: Segment[] = [];
  let from = 0;
  // Each pass consumes one `&&` or the rest of the line, so the loop runs at most once per character.
  for (let guard = 0; guard <= line.length; guard += 1) {
    const at = line.indexOf('&&', from);
    const end = at < 0 ? line.length : at;
    const raw = line.slice(from, end);
    if (raw.includes('&')) {
      return { kind: 'complex' };
    }
    const trimmedStart = from + (raw.length - raw.trimStart().length);
    const trimmedEnd = end - (raw.length - raw.trimEnd().length);
    if (trimmedEnd <= trimmedStart) {
      return { kind: 'complex' };
    }
    segments.push({ text: line.slice(trimmedStart, trimmedEnd), start: trimmedStart, end: trimmedEnd });
    if (at < 0) {
      return { kind: 'simple', segments };
    }
    from = at + 2;
  }
  return { kind: 'complex' };
}

/** A command line's words, with quotes taken off: enough to see which tools and scripts it names. */
function wordsOf(line: string): readonly string[] {
  return line
    .split(/[\s;&|()<>`]+/)
    .map((word) => word.replace(/^["']+|["']+$/g, ''))
    .filter((word) => word.length > 0);
}

/** The scripts a line runs by name through a package manager (`npm run x`, `pnpm x`, `yarn x`, `bun run x`). */
function scriptCallsOf(line: string, scripts: ReadonlyMap<string, string>): readonly string[] {
  const words = wordsOf(line);
  const calls: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    const next = words[index + 1];
    if (word === undefined || next === undefined) {
      continue;
    }
    if (word !== 'npm' && word !== 'pnpm' && word !== 'yarn' && word !== 'bun') {
      continue;
    }
    if (next === 'run' || next === 'run-script') {
      const name = words[index + 2];
      if (name !== undefined) {
        calls.push(name);
      }
    } else if (word !== 'npm' && scripts.has(next)) {
      // `pnpm lint`, `yarn lint` and `bun lint` run a script of that name.
      calls.push(next);
    }
  }
  return calls;
}

/** The tool a line runs itself, by its bin's name (`eslint`, `./node_modules/.bin/eslint`, `npx eslint`). */
function runsDirectly(line: string, tool: LintGateTool): boolean {
  return wordsOf(line).some((word) => word.slice(word.lastIndexOf('/') + 1) === TOOL_BINS[tool]);
}

/** Whether a line runs the tool, itself or through the scripts it calls: a walk that reads each script once. */
function runsTool(line: string, tool: LintGateTool, scripts: ReadonlyMap<string, string>, seen: ReadonlySet<string> = new Set()): boolean {
  const read = new Set(seen);
  const pending = [line];
  // Each pass takes one line off the list and adds only scripts not read yet: at most one pass per script, plus the first.
  for (let guard = 0; guard <= scripts.size; guard += 1) {
    const next = pending.pop();
    if (next === undefined) {
      return false;
    }
    if (runsDirectly(next, tool)) {
      return true;
    }
    for (const name of scriptCallsOf(next, scripts)) {
      const called = scripts.get(name);
      if (called !== undefined && !read.has(name)) {
        read.add(name);
        pending.push(called);
      }
    }
  }
  return false;
}

/** A segment that runs exactly one tool and nothing else: `eslint .`, or `npm run lint` whose script is just that. */
function gateScriptOf(segment: string, tool: LintGateTool, scripts: ReadonlyMap<string, string>): { readonly gate: boolean; readonly script?: string } {
  if (isToolCommand(segment, tool)) {
    return { gate: true };
  }
  const calls = scriptCallsOf(segment, scripts);
  const name = calls[0];
  if (calls.length !== 1 || name === undefined || !isScriptCall(segment, name)) {
    return { gate: false };
  }
  const called = scripts.get(name);
  return { gate: called !== undefined && isToolCommand(called, tool), script: name };
}

/** A line that is one command running the tool: `eslint .`, `npx eslint src`, never a chain. */
function isToolCommand(line: string, tool: LintGateTool): boolean {
  const chain = chainOf(line);
  if (chain.kind !== 'simple' || chain.segments.length !== 1) {
    return false;
  }
  const words = wordsOf(line).filter((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
  const first = words[0] === 'npx' ? words[1] : words[0];
  return first !== undefined && first.slice(first.lastIndexOf('/') + 1) === TOOL_BINS[tool];
}

/** A segment that is nothing but a run of the named script (arguments after `--` allowed). */
function isScriptCall(segment: string, name: string): boolean {
  const words = wordsOf(segment);
  const runner = words[0];
  if (runner !== 'npm' && runner !== 'pnpm' && runner !== 'yarn' && runner !== 'bun') {
    return false;
  }
  const at = words[1] === 'run' || words[1] === 'run-script' ? 2 : 1;
  return words[at] === name && (words.length === at + 1 || words[at + 1] === '--');
}

/** A script Stacki can put in a chain for the tool: one plain run of lint tools that includes this one, and no `--fix`. */
function reusable(line: string, tool: LintGateTool): boolean {
  const chain = chainOf(line);
  if (chain.kind !== 'simple') {
    return false;
  }
  if (wordsOf(line).some((word) => word === '--fix' || word.startsWith('--fix='))) {
    return false;
  }
  const lintOnly = chain.segments.every((segment) => LINT_BUILD_TOOLS.some((candidate) => isToolCommand(segment.text, candidate)));
  return lintOnly && chain.segments.some((segment) => isToolCommand(segment.text, tool));
}

/** The script a tool's chain runs: one that can be reused (conventional names first), else the first free name. */
function scriptFor(tool: LintGateTool, scripts: ReadonlyMap<string, string>): { readonly name: string; readonly exists: boolean } {
  const conventional = LINT_SCRIPT_NAMES[tool];
  const candidates = [...conventional, ...[...scripts.keys()].filter((name) => !conventional.includes(name))];
  for (const name of candidates) {
    const line = scripts.get(name);
    if (line !== undefined && name !== 'build' && reusable(line, tool)) {
      return { name, exists: true };
    }
  }
  const free = conventional.find((name) => !scripts.has(name));
  if (free !== undefined) {
    return { name: free, exists: false };
  }
  // Every conventional name is taken by something else: a name of Stacki's own, numbered past the ones taken.
  for (let suffix = 1; suffix <= scripts.size + 1; suffix += 1) {
    const name = suffix === 1 ? `stacki:${tool}` : `stacki:${tool}:${suffix}`;
    if (!scripts.has(name)) {
      return { name, exists: false };
    }
  }
  assert(false, 'scriptFor: one more name than there are scripts is always free');
}

// ----- states -----

function unavailable(state: LintSetupState): LintBuildGate | undefined {
  switch (state) {
    case 'not-installed':
      return { state: 'unavailable', reason: 'not-installed' };
    case 'no-config':
      return { state: 'unavailable', reason: 'no-config' };
    case 'config-error':
      return { state: 'unavailable', reason: 'config-error' };
    case 'configured':
    case 'needs-wiring':
    case 'needs-update':
    case 'needs-chrome':
      return undefined;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

/** Every tool's state as package.json stands. */
export function buildGates(input: BuildGateInput): Readonly<Record<LintGateTool, LintBuildGate>> {
  return {
    eslint: buildToolGate(input, 'eslint'),
    stylelint: buildToolGate(input, 'stylelint'),
    lighthouse: lighthouseGate(input),
  };
}

function buildToolGate(input: BuildGateInput, tool: LintBuildTool): LintBuildGate {
  const blocked = unavailable(input.setup[tool]);
  if (blocked !== undefined) {
    return blocked;
  }
  const scripts = input.scripts;
  if (scripts === undefined) {
    return { state: 'unavailable', reason: 'no-package-json' };
  }
  const build = scripts.get('build');
  const script = scriptFor(tool, scripts);
  const run = `${scriptRunner(input.manager)} ${script.name}`;
  const manual = (reason: 'no-build' | 'complex-build'): LintBuildGate => ({
    state: 'manual',
    reason,
    script: { name: script.name, command: scripts.get(script.name) ?? LINT_SCRIPT_COMMANDS[tool], exists: script.exists },
    run,
  });
  if (build === undefined) {
    return manual('no-build');
  }
  if (runsTool(build, tool, scripts)) {
    return { state: 'on', ...onScript(build, tool, scripts), removable: removalOf(build, tool, scripts) !== undefined };
  }
  const prebuild = scripts.get('prebuild');
  if (prebuild !== undefined && runsTool(prebuild, tool, scripts)) {
    // The npm CLI runs `prebuild` before `build`; pnpm, Yarn 2+ and Bun do not unless the project turns that on.
    return input.manager === 'npm'
      ? { state: 'on', script: 'prebuild', removable: false }
      : { state: 'partly', reason: 'pre-script-skipped', script: 'prebuild' };
  }
  const missing = missingScriptOf(build, tool, input);
  if (missing !== undefined) {
    return { state: 'partly', reason: 'script-missing', script: missing };
  }
  return chainOf(build).kind === 'simple' ? { state: 'off' } : manual('complex-build');
}

/** The script through which `build` runs the tool: the first it calls that does; none when `build` runs it itself. */
function onScript(build: string, tool: LintGateTool, scripts: ReadonlyMap<string, string>): { readonly script?: string } {
  if (runsDirectly(build, tool)) {
    return {};
  }
  const name = scriptCallsOf(build, scripts).find((called) => {
    const line = scripts.get(called);
    return line !== undefined && runsTool(line, tool, scripts, new Set([called]));
  });
  return name === undefined ? {} : { script: name };
}

/** A script `build` calls that is not there, named as this tool's (conventional, or recorded with its command). */
function missingScriptOf(build: string, tool: LintGateTool, input: BuildGateInput): string | undefined {
  const scripts = input.scripts;
  assert(scripts !== undefined, 'missingScriptOf: package.json was read');
  // `yarn lint:css` names a script only if one exists, so the tool's own names count as scripts while reading the line.
  const named = new Map<string, string>([...LINT_SCRIPT_NAMES[tool], ...input.record.keys()].map((name) => [name, '']));
  return scriptCallsOf(build, new Map([...named, ...scripts])).find((name) => {
    if (scripts.has(name)) {
      return false;
    }
    const recorded = input.record.get(name);
    return LINT_SCRIPT_NAMES[tool].includes(name) || (recorded !== undefined && runsDirectly(recorded, tool));
  });
}

function lighthouseGate(input: BuildGateInput): LintBuildGate {
  const blocked = unavailable(input.setup.lighthouse);
  if (blocked !== undefined) {
    return blocked;
  }
  const scripts = input.scripts;
  if (scripts === undefined) {
    return { state: 'unavailable', reason: 'no-package-json' };
  }
  for (const [name, line] of scripts) {
    if (runsDirectly(line, 'lighthouse')) {
      return { state: 'on', script: name, removable: input.record.get(name) === line };
    }
  }
  return { state: 'off' };
}

// ----- plans -----

/** The `build` line with the tool's gate segments taken out, or undefined when that cannot be done cleanly. */
function removalOf(build: string, tool: LintGateTool, scripts: ReadonlyMap<string, string>): string | undefined {
  const chain = chainOf(build);
  if (chain.kind !== 'simple') {
    return undefined;
  }
  const gates = chain.segments.map((segment) => gateScriptOf(segment.text, tool, scripts).gate);
  // Every segment that runs the tool must be a gate of its own; something other than gates must stay.
  for (const [index, segment] of chain.segments.entries()) {
    if (gates[index] !== true && runsTool(segment.text, tool, scripts)) {
      return undefined;
    }
  }
  if (gates.every((gate) => gate)) {
    return undefined;
  }
  if (!gates.some((gate) => gate)) {
    return undefined;
  }
  let line = build;
  // From the end, so earlier offsets stay where they were.
  for (let index = chain.segments.length - 1; index >= 0; index -= 1) {
    const segment = chain.segments[index];
    assert(segment !== undefined, 'removalOf: an index inside the segments');
    if (gates[index] === true) {
      const next = chain.segments[index + 1];
      const previous = chain.segments[index - 1];
      if (next !== undefined) {
        line = line.slice(0, segment.start) + line.slice(next.start);
      } else {
        assert(previous !== undefined, 'removalOf: a lone gate is never removed');
        line = line.slice(0, previous.end) + line.slice(segment.end);
      }
    }
  }
  return line;
}

/** The `build` line with `<runner> <script> && ` put in its place: ESLint first, Stylelint after any ESLint gates. */
function insertionOf(build: string, tool: LintBuildTool, run: string, scripts: ReadonlyMap<string, string>): string {
  const chain = chainOf(build);
  assert(chain.kind === 'simple', 'insertionOf: only a plain command line is extended');
  const earlier = LINT_BUILD_TOOLS.slice(0, LINT_BUILD_TOOLS.indexOf(tool));
  const first = chain.segments[0];
  assert(first !== undefined, 'insertionOf: a chain has a segment');
  let at = first.start;
  for (const segment of chain.segments) {
    if (earlier.some((candidate) => gateScriptOf(segment.text, candidate, scripts).gate)) {
      continue;
    }
    at = segment.start;
    break;
  }
  return `${build.slice(0, at)}${run} && ${build.slice(at)}`;
}

/** What turning the tool's build step on or off writes; an error when the state does not allow it. */
export function planBuildGate(input: BuildGateInput, tool: LintGateTool, gate: 'on' | 'off'): Result<BuildGateEdits, LintError> {
  const current = buildGates(input)[tool];
  const scripts = input.scripts;
  if (current.state === 'unavailable' || scripts === undefined) {
    return err({ code: current.state === 'unavailable' && current.reason !== 'no-package-json' ? 'not-installed' : 'unsupported' });
  }
  if (gate === 'on') {
    return planOn(input, scripts, tool, current);
  }
  return planOff(input, scripts, tool, current);
}

function planOn(input: BuildGateInput, scripts: ReadonlyMap<string, string>, tool: LintGateTool, current: LintBuildGate): Result<BuildGateEdits, LintError> {
  switch (current.state) {
    case 'on':
      return err({ code: 'nothing-to-do' });
    case 'manual':
    case 'unavailable':
      return err({ code: 'unsupported' });
    case 'partly':
    case 'off':
      break;
    default: {
      const exhaustive: never = current;
      return exhaustive;
    }
  }
  const record = new Map(input.record);
  if (current.state === 'partly' && current.reason === 'script-missing') {
    record.set(current.script, LINT_SCRIPT_COMMANDS[tool]);
    return ok({ scripts: [{ name: current.script, command: LINT_SCRIPT_COMMANDS[tool] }], record, kept: [] });
  }
  const script = scriptFor(tool, scripts);
  const edits: { readonly name: string; readonly command: string }[] = [];
  if (!script.exists) {
    edits.push({ name: script.name, command: LINT_SCRIPT_COMMANDS[tool] });
    record.set(script.name, LINT_SCRIPT_COMMANDS[tool]);
  }
  if (tool !== 'lighthouse') {
    const build = scripts.get('build');
    assert(build !== undefined, 'planOn: a build gate that is off or partly has a build line');
    edits.push({ name: 'build', command: insertionOf(build, tool, `${scriptRunner(input.manager)} ${script.name}`, scripts) });
  }
  return ok({ scripts: edits, record, kept: [] });
}

function planOff(input: BuildGateInput, scripts: ReadonlyMap<string, string>, tool: LintGateTool, current: LintBuildGate): Result<BuildGateEdits, LintError> {
  if (current.state !== 'on') {
    return err({ code: 'nothing-to-do' });
  }
  if (!current.removable) {
    return err({ code: 'unsupported', detail: current.script ?? 'build' });
  }
  const after = new Map(scripts);
  const edits: ({ readonly name: string; readonly command: string } | { readonly name: string; readonly remove: true })[] = [];
  if (tool === 'lighthouse') {
    assert(current.script !== undefined, 'planOff: Lighthouse CI is on through a script');
    after.delete(current.script);
    edits.push({ name: current.script, remove: true });
  } else {
    const build = scripts.get('build');
    assert(build !== undefined, 'planOff: a removable build gate has a build line');
    const line = removalOf(build, tool, scripts);
    assert(line !== undefined, 'planOff: a removable gate has a removal');
    after.set('build', line);
    edits.push({ name: 'build', command: line });
  }
  const record = new Map(input.record);
  const kept: LintKeptScript[] = [];
  for (const [name, command] of input.record) {
    if (!runsDirectly(command, tool) || !after.has(name)) {
      if (!scripts.has(name)) {
        record.delete(name); // Gone already: nothing of Stacki's is left to remove.
      }
      continue;
    }
    if (after.get(name) !== command) {
      kept.push({ script: name, reason: 'changed' });
      record.delete(name); // Changed by the person: it is theirs now.
      continue;
    }
    const used = [...after].some(([other, line]) => other !== name && scriptCallsOf(line, after).includes(name));
    if (used) {
      kept.push({ script: name, reason: 'used' });
      continue;
    }
    after.delete(name);
    record.delete(name);
    edits.push({ name, remove: true });
  }
  return ok({ scripts: edits, record, kept });
}
