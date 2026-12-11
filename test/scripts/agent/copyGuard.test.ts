// Goal: no agent can recursively copy the checkout, which holds
// `.claude/worktrees` and millions of files (copying it once hung the Mac for
// hours). Method: the verdict is a pure function of a command, a root and a
// working directory, so it is fed every spelling an agent could reach for
// (each tool, relative paths, `cd` first, globs, variables, subshells), and the
// ordinary copies that must stay allowed. Last, the Claude Code entry point
// runs on a recorded payload to pin that the working directory reaches it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { commandVerdict } from '../../../scripts/agent/core.mts';

// A made-up checkout: the verdict never touches the disk.
const ROOT = path.join(os.homedir(), 'Projects', 'app');
const SCRATCH = '/private/tmp/scratch';

function verdictOf(command: string, cwd: string = ROOT): string {
  return commandVerdict(command, ROOT, cwd).kind;
}

function assertAll(kind: 'allow' | 'deny', commands: readonly string[], cwd: string = ROOT): void {
  for (const command of commands) {
    assert.equal(verdictOf(command, cwd), kind, command);
  }
}

test('recursive copies of the checkout, .claude, or its worktrees are refused', () => {
  assertAll('deny', [
    `cp -cR ${ROOT} ${SCRATCH}/copy`,
    `cp -cR "${ROOT}/" "${SCRATCH}/copy"`,
    `cp -R . ${SCRATCH}/copy`,
    `cp -r ./ ${SCRATCH}`,
    `cp -a . ${SCRATCH}`,
    `cp -Rp ${ROOT}/. ${SCRATCH}`,
    `cp --recursive .claude ${SCRATCH}`,
    `cp -R .claude/worktrees ${SCRATCH}`,
    `/bin/cp -R .CLAUDE/Worktrees ${SCRATCH}`,
    `cp -R src .claude ${SCRATCH}`,
    `cp -R -t ${SCRATCH} .`,
    `cp -R .. ${SCRATCH}`,
    `cp -R ~/Projects ${SCRATCH}`,
    `cp -R $HOME/Projects/app ${SCRATCH}`,
    `cp -R "$PWD" ${SCRATCH}`,
    `cp -R "$(pwd)" ${SCRATCH}`,
    `cp -R "$(git rev-parse --show-toplevel)" ${SCRATCH}`,
    `cp -R $CLAUDE_PROJECT_DIR ${SCRATCH}`,
    `SOURCE=${ROOT}; cp -R "$SOURCE" ${SCRATCH}`,
    `export SOURCE=${ROOT} && cp -R "\${SOURCE}" ${SCRATCH}`,
    `rsync -a ./ ${SCRATCH}/`,
    `rsync -avz --exclude node_modules ${ROOT} ${SCRATCH}`,
    `rsync -r .claude/ ${SCRATCH}`,
    `ditto . ${SCRATCH}`,
    `ditto ${ROOT} ${SCRATCH}`,
    `tar cf - . | tar xf - -C ${SCRATCH}`,
    `tar -cf - . | (cd ${SCRATCH} && tar -xf -)`,
    `tar -C ${ROOT} -c . | tar -x -C ${SCRATCH}`,
    `tar -czf ${SCRATCH}/app.tgz .claude`,
    `zip -r ${SCRATCH}/app.zip .`,
    `find . -type f | cpio -pdm ${SCRATCH}`,
    `ls -A | xargs -I{} cp -R {} ${SCRATCH}`,
    `find . -maxdepth 1 -exec cp -R {} ${SCRATCH} \\;`,
    `cp -R * ${SCRATCH}`,
    `cp -R ./.* ${SCRATCH}`,
    `cp -R .claude/* ${SCRATCH}`,
    `cp -R .claude/worktrees/agent-* ${SCRATCH}`,
    `cp -R {src,.claude} ${SCRATCH}`,
    `cp -R . ${SCRATCH} 2>&1`,
    `cp -R . ${SCRATCH} > log.txt`,
    `mkdir -p ${SCRATCH} && cp -cR . ${SCRATCH}/ && echo done`,
    `sudo cp -R . ${SCRATCH}`,
    `timeout 600 cp -R . ${SCRATCH}`,
    `bash -c "cp -R . ${SCRATCH}"`,
    `bash <<'EOF'\ncp -R . ${SCRATCH}\nEOF`,
    `python3 -c "import shutil; shutil.copytree('.', '${SCRATCH}')"`,
    `node -e "require('fs').cpSync(process.cwd(), '${SCRATCH}', {recursive: true})"`,
    `cp -R \\\n  . \\\n  ${SCRATCH}`,
  ]);
});

test('cd and the working directory decide what a relative path names', () => {
  assertAll('deny', [`cd ${ROOT} && cp -R . ${SCRATCH}`, `cd ${ROOT}/src && cp -R .. ${SCRATCH}`, `cd .claude && cp -R worktrees ${SCRATCH}`]);
  assertAll('deny', [`cp -R app ${SCRATCH}`, `cd app && rsync -a . ${SCRATCH}`, `tar -C app -cf ${SCRATCH}/app.tar .`], path.join(os.homedir(), 'Projects'));
  assertAll('deny', [`cp -R .. ${SCRATCH}`, `cp -R ../ ${SCRATCH}`], path.join(ROOT, 'src'));
  assertAll('allow', [`cp -R . ${SCRATCH}`], path.join(ROOT, 'src'));
  assertAll('allow', [`cd ${SCRATCH} && cp -R . ${SCRATCH}-two`, `cd src && cp -R . ${SCRATCH}`]);
});

test('a checkout that is itself a worktree still protects the main checkout', () => {
  const worktree = path.join(ROOT, '.claude', 'worktrees', 'agent-1');
  assert.equal(commandVerdict(`cp -R ${ROOT} ${SCRATCH}`, worktree).kind, 'deny');
  assert.equal(commandVerdict(`cp -R ${worktree}/src ${SCRATCH}`, worktree).kind, 'allow');
});

test('a checkout path with spaces is still one path when git names it', () => {
  const spaced = path.join(os.homedir(), 'My Projects', 'the app');
  for (const command of [`cp -R "$(git rev-parse --show-toplevel)" ${SCRATCH}`, `cp -R $(git rev-parse --show-toplevel) ${SCRATCH}`]) {
    assert.equal(commandVerdict(command, spaced).kind, 'deny', command);
  }
  assert.equal(commandVerdict(`cp -R "$(git rev-parse --show-toplevel)/src" ${SCRATCH}`, spaced).kind, 'allow');
});

test('ordinary copies stay allowed', () => {
  assertAll('allow', [
    `cp -R src ${SCRATCH}/src`,
    `cp -cR test/fixtures/ ${SCRATCH}`,
    `cp -R ${ROOT}/test/fixtures/site ${SCRATCH}/site`,
    `cp -R src/* ${SCRATCH}`,
    `cp -R test* ${SCRATCH}`,
    `cp -R .claude/skills ${SCRATCH}`,
    `cp -R .claude/worktrees/agent-1/src ${SCRATCH}`,
    `cp package.json ${SCRATCH}/`,
    `cp *.json ${SCRATCH}/`,
    `cp -R ${SCRATCH}/result .`,
    `cp -R ${SCRATCH}/result ${ROOT}/src/`,
    `rsync -a ${SCRATCH}/ ./src/`,
    `rsync -a src/ ${SCRATCH}/src/`,
    `ditto dist ${SCRATCH}/dist`,
    `tar -xzf ${SCRATCH}/app.tgz -C .`,
    `tar -czf ${SCRATCH}/dist.tgz -C dist .`,
    `tar -czf ${SCRATCH}/src.tgz src shared`,
    `zip -r ${SCRATCH}/dist.zip dist`,
    `ls -la . && cp -R src ${SCRATCH}`,
    `find src -name '*.ts' | xargs -I{} cp {} ${SCRATCH}`,
    `git commit -m "refuse cp -R . into temp"`,
    `echo "cp -R . ${SCRATCH}"`,
    `cat <<'EOF' > ${SCRATCH}/note.txt\ncp -R . ${SCRATCH}\nEOF`,
    `node scripts/agent/scratchCopy.mts ${SCRATCH}/copy`,
  ]);
});

test('Claude Code refuses the copy and names the safe script', () => {
  const root = process.cwd();
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'agent', 'claude.mts'), 'pre-tool'], {
    cwd: root,
    input: JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 's',
      cwd: path.join(root, 'src'),
      tool_name: 'Bash',
      tool_input: { command: `cp -cR .. ${SCRATCH}` },
    }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /"permissionDecision":"deny"/);
  assert.match(result.stdout, /scripts\/agent\/scratchCopy\.mts/);
});
