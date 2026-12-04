// Start from GitHub's IPC (shared/ipc/githubStart.ts), parsed at the renderer's boundary.
import { parseIpcPayload } from '../../../shared/ipc/ipcPayloads';
import {
  parseGitHubStartCreateReply,
  parseGitHubStartInspectReply,
  parseGitHubStartRepositories,
  parseGitHubStartStatus,
  type GitHubSource,
  type GitHubStartRequest,
} from '../../../shared/ipc/githubStart';
import type { Result } from '../../../shared/core/result';
import { cleanError } from '../../lib/cleanError';

async function request<Value>(parse: (input: unknown) => Value, invoke: () => Promise<unknown>): Promise<Result<Value, string>> {
  let response: unknown;
  try {
    response = await invoke();
  } catch (error: unknown) {
    return { ok: false, error: cleanError(error) };
  }
  return { ok: true, value: parse(response) };
}

export function readGitHubConnection() {
  const payload = parseIpcPayload('github:startStatus', undefined);
  return request(parseGitHubStartStatus, () => window.avb.githubStartStatus(payload));
}

export function readGitHubRepositories() {
  const payload = parseIpcPayload('github:startRepositories', undefined);
  return request(parseGitHubStartRepositories, () => window.avb.githubStartRepositories(payload));
}

export function inspectGitHubRepository(source: GitHubSource) {
  const payload = parseIpcPayload('github:startInspect', { source });
  return request(parseGitHubStartInspectReply, () => window.avb.githubStartInspect(payload));
}

/** Copies the repository into a new site and installs it; the log streams on `create:log`. */
export function createFromGitHub(startRequest: GitHubStartRequest) {
  const payload = parseIpcPayload('github:startCreate', startRequest);
  return request(parseGitHubStartCreateReply, () => window.avb.githubStartCreate(payload));
}
