// Refuses a shell command that would recursively copy the checkout. Why: it
// holds `.claude/worktrees`, hundreds of old agent checkouts with millions of
// files. On 2026-12-10 an agent ran `cp -cR` of the project into /private/tmp,
// and macOS then hung for hours at boot clearing it. The safe way to get an
// isolated copy is scratchCopy.mts.
//
// A source is refused when `.claude/worktrees` is inside it or is it: the
// checkout root, `.claude`, `.claude/worktrees`, any folder above the checkout,
// or a glob that expands to one of those. A subfolder such as `src/` is fine.
// Like the other shell verdicts this is a heuristic (a shell is
// Turing-complete); it covers the spellings an agent reaches for.

import os from 'node:os';
import path from 'node:path';
import { assert } from '../policy/assert.mts';
import { commandSegments, tokenize } from './shellWords.mts';

export const COPY_REFUSAL =
  'This would recursively copy the checkout, including .claude/worktrees (millions of files); ' +
  'that once hung this Mac for hours. For an isolated copy run `node scripts/agent/scratchCopy.mts <new-folder-outside-the-repo>`. ' +
  'To copy part of the repository, name the subfolders (src/, test/fixtures/).';

// `bash -c "bash -c …"` nests; an agent has no reason to go deeper than this.
const LIMITS = { nestingDepthMax: 4 } as const;
const BRACE_EXPANSIONS_MAX = 64;
// Stands for an escaped space while the line is split into words.
const ESCAPED_SPACE = '\u0001';

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);
const INTERPRETERS = new Set(['node', 'python', 'python3', 'ruby', 'deno', 'bun']);
const WRAPPERS = new Set(['!', '{', 'builtin', 'caffeinate', 'command', 'do', 'elif', 'else', 'env', 'exec', 'if', 'nice', 'nohup', 'sudo', 'then', 'time']);
const TIMEOUTS = new Set(['timeout', 'gtimeout']);
const LISTERS = new Set(['find', 'ls']);
const ASSIGNMENT = /^([A-Za-z_]\w*)=(.*)$/s;

// What the command line has done so far: where it is, and what it has set.
class Shell {
  readonly roots: readonly string[];
  readonly variables: Map<string, string>;
  #directory: string;
  #listed = false;

  constructor(roots: readonly string[], directory: string, variables: ReadonlyMap<string, string>) {
    this.roots = roots;
    this.#directory = directory;
    this.variables = new Map(variables);
  }

  get directory(): string {
    return this.#directory;
  }

  // An earlier `find` or `ls` listed a protected folder, so a later stage that
  // copies what it reads (cpio, pax, xargs cp) copies all of it.
  get listed(): boolean {
    return this.#listed;
  }

  changeDirectory(target: string): void {
    this.#directory = path.resolve(this.#directory, target);
  }

  noteListing(): void {
    this.#listed = true;
  }

  child(): Shell {
    return new Shell(this.roots, this.#directory, this.variables);
  }
}

export function copiesCheckout(command: string, root: string, cwd: string): boolean {
  assert(path.isAbsolute(root), 'copiesCheckout: the root is absolute');
  const directory = path.resolve(root, cwd);
  // A hook that runs inside a worktree still protects the main checkout above it.
  const marker = `${path.sep}.claude${path.sep}worktrees${path.sep}`;
  const markerIndex = root.indexOf(marker);
  const roots = markerIndex > 0 ? [root, root.slice(0, markerIndex)] : [root];
  const variables = new Map([
    ['HOME', os.homedir()],
    ['CLAUDE_PROJECT_DIR', root],
  ]);
  return scriptCopies(command, new Shell(roots, directory, variables), 0);
}

function scriptCopies(script: string, shell: Shell, depth: number): boolean {
  if (depth > LIMITS.nestingDepthMax) {
    return false;
  }
  const joined = script.replace(/\\\n/g, ' ');
  const { commands, bodies } = splitHeredocs(joined);
  for (const body of bodies) {
    if (body.reader === 'shell') {
      if (scriptCopies(body.text, shell, depth + 1)) {
        return true;
      }
    } else if (codeCopies(body.text, shell)) {
      return true;
    }
  }
  const root = shell.roots[0] ?? '';
  const readable = commands
    .replace(/\$\(\s*pwd\s*\)|`\s*pwd\s*`|\$\{PWD\}|\$PWD\b/g, '.')
    .replace(/\$\(\s*git rev-parse --show-toplevel\s*\)|`\s*git rev-parse --show-toplevel\s*`/g, () => root.replaceAll(' ', ESCAPED_SPACE))
    // Redirections are not arguments, and `2>&1` would otherwise split the line.
    .replace(/\d*>&\d*-?|&>>?/g, ' ')
    .replace(/\d*(?:>>?|<)\s*(?:"[^"\n]*"|'[^'\n]*'|[^\s;&|()<>"']+)/g, (found) => (found.includes('{}') ? found : ' '))
    .replace(/\\ /g, ESCAPED_SPACE)
    .replace(/\\;/g, ' ');
  for (const segment of commandSegments(readable)) {
    const words = tokenize(segment).map((word) => expand(word.split(ESCAPED_SPACE).join(' '), shell));
    if (segmentCopies(words, shell, depth)) {
      return true;
    }
  }
  return false;
}

interface Heredoc {
  readonly reader: 'shell' | 'code';
  readonly text: string;
}

// A heredoc body is data unless a shell or an interpreter reads it: writing a
// file whose text mentions `cp -R .` copies nothing.
function splitHeredocs(script: string): { readonly commands: string; readonly bodies: readonly Heredoc[] } {
  const kept: string[] = [];
  const bodies: Heredoc[] = [];
  const lines = script.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    kept.push(line);
    const start = /(?<!<)<<-?[ \t]*(['"]?)([A-Za-z_][\w-]*)\1/.exec(line);
    if (start === null) {
      continue;
    }
    const body: string[] = [];
    for (index += 1; index < lines.length; index += 1) {
      if ((lines[index] ?? '').trim() === start[2]) {
        break;
      }
      body.push(lines[index] ?? '');
    }
    const words = line.slice(0, start.index).split(/[\s;&|()]+/);
    if (words.some((word) => SHELLS.has(path.basename(word)))) {
      bodies.push({ reader: 'shell', text: body.join('\n') });
    } else if (words.some((word) => INTERPRETERS.has(path.basename(word)))) {
      bodies.push({ reader: 'code', text: body.join('\n') });
    }
  }
  return { commands: kept.join('\n'), bodies };
}

function expand(word: string, shell: Shell): string {
  const expanded = word.replace(/\$\{(\w+)\}|\$(\w+)/g, (found, braced: string | undefined, bare: string | undefined) => {
    return shell.variables.get(braced ?? bare ?? '') ?? found;
  });
  return expanded === '~' || expanded.startsWith('~/') ? `${os.homedir()}${expanded.slice(1)}` : expanded;
}

function segmentCopies(words: readonly string[], shell: Shell, depth: number): boolean {
  if (depth > LIMITS.nestingDepthMax) {
    return false;
  }
  const start = commandStart(words, shell);
  const head = words[start];
  if (head === undefined) {
    return false;
  }
  const name = path.basename(head.replace(/^\\/, ''));
  const rest = words.slice(start + 1);
  if (name === 'cd' || name === 'pushd') {
    changeDirectory(rest, shell);
    return false;
  }
  if (name === 'export') {
    commandStart(rest, shell);
    return false;
  }
  if (SHELLS.has(name) || name === 'eval') {
    const flag = rest.findIndex((word) => /^-[a-z]*c$/.test(word));
    const inner = name === 'eval' ? rest.join(' ') : flag < 0 ? undefined : rest[flag + 1];
    // A child shell's `cd` does not move this one.
    return inner !== undefined && scriptCopies(inner, shell.child(), depth + 1);
  }
  if (INTERPRETERS.has(name)) {
    return codeCopies(rest.join(' '), shell);
  }
  if (LISTERS.has(name)) {
    return listerCopies(name, rest, shell);
  }
  if (name === 'xargs') {
    const inner = rest.findIndex((word) => ['cp', 'gcp', 'rsync', 'ditto'].includes(path.basename(word)));
    if (inner < 0 || !shell.listed) {
      return inner >= 0 && segmentCopies(rest.slice(inner), shell, depth + 1);
    }
    return path.basename(rest[inner] ?? '') === 'ditto' || isRecursive(rest.slice(inner + 1));
  }
  return copySources(name, rest, shell).some((source) => reaches(source.directory, source.file, shell.roots));
}

// The index of the command word, past assignments and wrappers such as `sudo`.
function commandStart(words: readonly string[], shell: Shell): number {
  let wrapped = false;
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? '';
    const assignment = ASSIGNMENT.exec(word);
    if (assignment !== null) {
      shell.variables.set(assignment[1] ?? '', expand(assignment[2] ?? '', shell));
    } else if (WRAPPERS.has(word)) {
      wrapped = true;
    } else if (TIMEOUTS.has(word)) {
      wrapped = true;
      index += 1;
    } else if (!(wrapped && word.startsWith('-'))) {
      return index;
    }
  }
  return words.length;
}

function changeDirectory(arguments_: readonly string[], shell: Shell): void {
  const target = arguments_.find((word) => word === '-' || !word.startsWith('-'));
  if (target !== '-') {
    shell.changeDirectory(target ?? os.homedir());
  }
}

// `find . … -exec cp -R {} /tmp/x`, or a listing piped into a copier.
function listerCopies(name: string, arguments_: readonly string[], shell: Shell): boolean {
  const firstOption = arguments_.findIndex((word) => word.startsWith('-'));
  const before = name === 'find' && firstOption >= 0 ? arguments_.slice(0, firstOption) : arguments_.filter((word) => !word.startsWith('-'));
  const targets = before.length > 0 ? before : ['.'];
  if (!targets.some((target) => reaches(shell.directory, target, shell.roots))) {
    return false;
  }
  shell.noteListing();
  const exec = arguments_.findIndex((word) => word === '-exec' || word === '-execdir');
  if (exec < 0) {
    return false;
  }
  const inner = arguments_.slice(exec + 1);
  const copier = path.basename(inner[0] ?? '');
  return copier === 'ditto' || (['cp', 'gcp', 'rsync'].includes(copier) && isRecursive(inner.slice(1)));
}

function isRecursive(arguments_: readonly string[]): boolean {
  return arguments_.some((word) => word === '--recursive' || word === '--archive' || /^-[A-Za-z]*[rRa]/.test(word));
}

interface Source {
  readonly directory: string;
  readonly file: string;
}

// What a copy or archive command reads recursively; empty for anything else.
function copySources(name: string, arguments_: readonly string[], shell: Shell): readonly Source[] {
  const from = (files: readonly string[]): readonly Source[] => files.map((file) => ({ directory: shell.directory, file }));
  switch (name) {
    case 'cp':
    case 'gcp':
    case 'scp':
      return isRecursive(arguments_) ? from(allButTarget(arguments_, new Set(['-t', '--target-directory']))) : [];
    case 'rsync':
      return isRecursive(arguments_) ? from(allButTarget(arguments_, RSYNC_VALUE_OPTIONS)) : [];
    case 'ditto':
      return from(allButTarget(arguments_, new Set(['--arch', '--bom'])));
    case 'zip':
      return isRecursive(arguments_) ? from(positionals(arguments_, new Set(['-x', '-i'])).slice(1)) : [];
    case 'pax':
      return arguments_.some((word) => /^-[a-z]*w/.test(word)) ? from(allButTarget(arguments_, new Set(['-f', '-s']))) : [];
    case 'cpio':
      return shell.listed && arguments_.some((word) => word === '--pass-through' || /^-[A-Za-z]*[po]/.test(word)) ? from(['.claude', ...shell.roots]) : [];
    case 'tar':
    case 'gtar':
    case 'bsdtar':
      return tarSources(arguments_, shell.directory);
    default:
      return [];
  }
}

const RSYNC_VALUE_OPTIONS = new Set([
  '-e',
  '-f',
  '-T',
  '-B',
  '--rsh',
  '--filter',
  '--exclude',
  '--include',
  '--exclude-from',
  '--include-from',
  '--files-from',
  '--link-dest',
  '--compare-dest',
  '--copy-dest',
  '--backup-dir',
  '--temp-dir',
  '--log-file',
  '--chmod',
]);

function positionals(arguments_: readonly string[], valueOptions: ReadonlySet<string>): readonly string[] {
  const found: string[] = [];
  let optionsEnded = false;
  for (let index = 0; index < arguments_.length; index += 1) {
    const word = arguments_[index] ?? '';
    if (optionsEnded || !word.startsWith('-') || word === '-') {
      found.push(word);
    } else if (word === '--') {
      optionsEnded = true;
    } else if (valueOptions.has(word)) {
      index += 1;
    }
  }
  return found;
}

// Every path but the last, which is where the copy goes: copying INTO the
// checkout is fine. With `-t folder` the target is named, so all are sources.
function allButTarget(arguments_: readonly string[], valueOptions: ReadonlySet<string>): readonly string[] {
  const found = positionals(arguments_, valueOptions);
  const targetNamed = valueOptions.has('-t') && arguments_.some((word) => word === '-t' || word.startsWith('--target-directory'));
  return targetNamed || found.length < 2 ? found : found.slice(0, -1);
}

// The paths tar reads when it creates or appends to an archive, each from the
// folder the last `-C` named.
function tarSources(arguments_: readonly string[], start: string): readonly Source[] {
  const sources: Source[] = [];
  let directory = start;
  let creates = false;
  for (let index = 0; index < arguments_.length; index += 1) {
    const word = arguments_[index] ?? '';
    // `tar cf - .`: the first word is a flag cluster without its dash.
    const oldStyle = index === 0 && /^[A-Za-z]+$/.test(word);
    if (word === '-C' || word === '--directory') {
      index += 1;
      directory = path.resolve(directory, arguments_[index] ?? '.');
    } else if (word.startsWith('--directory=')) {
      directory = path.resolve(directory, word.slice('--directory='.length));
    } else if (word === '--create' || word === '--append' || word === '--update') {
      creates = true;
    } else if (word === '--file' || word === '--exclude' || word === '-X' || word === '-T') {
      index += 1;
    } else if (word.startsWith('--')) {
      continue;
    } else if (oldStyle || (word.startsWith('-') && word.length > 1)) {
      creates ||= /[cru]/.test(word);
      if (word.endsWith('f') || (oldStyle && word.includes('f'))) {
        index += 1;
      } else if (word.endsWith('C')) {
        index += 1;
        directory = path.resolve(directory, arguments_[index] ?? '.');
      }
    } else if (word !== '-') {
      sources.push({ directory, file: word });
    }
  }
  return creates ? sources : [];
}

// Inline Python, Node or Ruby that copies a tree named by a literal path.
function codeCopies(code: string, shell: Shell): boolean {
  const call = /\b(?:copytree|cpSync|cp_r|fs\.cp|fsPromises\.cp)\s*\(\s*(?:(['"])([^'"\n]*)\1|(process\.cwd\(\)|os\.getcwd\(\)))/g;
  return [...code.matchAll(call)].some((match) => reaches(shell.directory, match[3] === undefined ? (match[2] ?? '') : '.', shell.roots));
}

// Whether copying `file`, read from `directory`, takes `.claude/worktrees` with it.
function reaches(directory: string, file: string, roots: readonly string[]): boolean {
  if (file.length === 0) {
    return false;
  }
  return braceExpansions(file).some((candidate) => {
    // macOS file names compare without case.
    const parts = path.resolve(directory, candidate).toLowerCase().split(path.sep);
    const globIndex = parts.findIndex((part) => /[*?[]/.test(part));
    return roots.some((root) => {
      const worktrees = path.join(root, '.claude', 'worktrees').toLowerCase().split(path.sep);
      const fixed = (globIndex < 0 ? parts : parts.slice(0, globIndex)).filter((part) => part.length > 0);
      const target = worktrees.filter((part) => part.length > 0);
      if (!fixed.every((part, index) => index >= target.length || part === target[index])) {
        return false;
      }
      if (globIndex < 0) {
        return fixed.length <= target.length;
      }
      const next = target[fixed.length];
      if (next === undefined) {
        // A glob directly inside worktrees names many checkouts at once.
        return fixed.length === target.length;
      }
      const glob = parts[globIndex] ?? '';
      // A bare `*` at the checkout root is still a copy of the whole checkout.
      if (glob === '*' || glob === '**') {
        return true;
      }
      return (!next.startsWith('.') || glob.startsWith('.')) && globPattern(glob).test(next);
    });
  });
}

function globPattern(glob: string): RegExp {
  const source = glob.replace(/\[[^\]]*\]|[.+^${}()|\\[\]]|\*+|\?/g, (token) => {
    if (token.startsWith('*')) {
      return '.*';
    }
    if (token === '?') {
      return '.';
    }
    // A character class matches one character; which one does not matter here.
    return token.length > 1 ? '.' : `\\${token}`;
  });
  return new RegExp(`^${source}$`);
}

// `{src,.claude}` → `src`, `.claude`.
function braceExpansions(file: string): readonly string[] {
  let found: readonly string[] = [file];
  for (let round = 0; round < BRACE_EXPANSIONS_MAX; round += 1) {
    const next = found.flatMap((candidate) => {
      const match = /\{([^{}]*,[^{}]*)\}/.exec(candidate);
      if (match === null) {
        return [candidate];
      }
      const head = candidate.slice(0, match.index);
      const tail = candidate.slice(match.index + match[0].length);
      return (match[1] ?? '').split(',').map((choice) => `${head}${choice}${tail}`);
    });
    if (next.length === found.length || next.length > BRACE_EXPANSIONS_MAX) {
      return next;
    }
    found = next;
  }
  return found;
}
