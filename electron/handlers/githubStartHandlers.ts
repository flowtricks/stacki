// Start from GitHub's IPC (shared/ipc/githubStart.ts): the GitHub connection, the person's repositories, a
// repository's defaults, and making the site. The work is in electron/project/githubStart/.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { list, record } from '../../shared/core/boundary';
import { GITHUB_START_LIMITS, type GitHubStartRepository, type GitHubStartRequest } from '../../shared/ipc/githubStart';
import type { PackageManager } from '../../shared/properties/packageManager';
import { ensureToolPath, git, run } from '../lib/nodeTools';
import { GITHUB_CLONE_BASE, createFromGitHub } from '../project/githubStart/githubStartCreate';
import { GITHUB_API_BASE, inspectRepository } from '../project/githubStart/githubStartInspect';
import { finishNewSite, requirePackageManager } from './projectHandlers';
import type { MainHost } from './mainHost';

/** Each manager's lockfiles: the ones not chosen are removed, so the site is installed and later detected as chosen. */
const LOCKFILES: Readonly<Record<PackageManager, readonly string[]>> = {
  npm: ['package-lock.json', 'npm-shrinkwrap.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb'],
};

export function registerGitHubStartHandlers({ ipcMain, send }: Pick<MainHost, 'ipcMain' | 'send'>): void {
  ipcMain.handle('github:startStatus', async () => ({ connected: (await connectionToken()) !== undefined }));
  ipcMain.handle('github:startRepositories', async () => {
    const response = await run('gh', ['api', 'user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member'], os.homedir(), {
      timeout: 30_000,
    });
    const data: unknown = JSON.parse(response.stdout);
    return list((entry: unknown): GitHubStartRepository => {
      const fields = record(entry);
      return { fullName: String(fields['full_name']), isTemplate: fields['is_template'] === true, isPrivate: fields['private'] === true };
    })(data).slice(0, GITHUB_START_LIMITS.repositoriesMax);
  });
  ipcMain.handle('github:startInspect', async (_event, { source }) =>
    inspectRepository({ fetch: globalThis.fetch, apiBase: GITHUB_API_BASE, token: await connectionToken() }, source),
  );
  ipcMain.handle('github:startCreate', async (_event, request) => {
    ensureToolPath(); // git and the package managers are on the PATH the Dock does not have
    await requirePackageManager(request.packageManager);
    const onLog = (text: string): void => send('create:log', text);
    return createFromGitHub(
      {
        cloneBase: GITHUB_CLONE_BASE,
        token: await connectionToken(),
        git: (directory, argumentsList, options) => git(directory, argumentsList, { env: options.env, timeout: options.timeoutMs }),
        onLog,
        finish: (projectPath, chosen) => finishGitHubSite(send, projectPath, chosen),
      },
      request,
    );
  });
}

async function finishGitHubSite(send: MainHost['send'], projectPath: string, request: GitHubStartRequest): Promise<void> {
  for (const [manager, files] of Object.entries(LOCKFILES)) {
    if (manager !== request.packageManager) {
      for (const file of files) {
        fs.rmSync(path.join(projectPath, file), { force: true });
      }
    }
  }
  await finishNewSite({ send }, projectPath, {
    install: true,
    manager: request.packageManager,
    history: true,
    formatter: request.formatter,
    label: `${request.source.owner}/${request.source.name}`,
  });
}

// The GitHub connection: the GitHub CLI signed in, as the rest of the app's GitHub features use it. Undefined without
// one; public repositories work all the same.
async function connectionToken(): Promise<string | undefined> {
  try {
    const { stdout } = await run('gh', ['auth', 'token'], os.homedir(), { timeout: 10_000 });
    const token = stdout.trim();
    return /^[\w-]{20,255}$/.test(token) ? token : undefined;
  } catch {
    return undefined;
  }
}
