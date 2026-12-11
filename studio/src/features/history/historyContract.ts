import { record, string } from '../../shared/validation';

export interface HistoryInfo {
  readonly repository: string;
  readonly branch: string;
  readonly branches: readonly string[];
  readonly head: string;
}

export function parseHistoryInfo(input: unknown): HistoryInfo {
  const value = record(input);
  const branches = value['branches'];
  const repository = string(value['repository'], 200);
  const head = string(value['head'], 40);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || repository.split('/').includes('..') || !/^[a-f0-9]{40}$/.test(head)) {
    throw new Error('Invalid repository history.');
  }
  // A repository has as many branches as it has; a name is within GitHub's 255 bytes.
  if (!Array.isArray(branches)) {
    throw new Error('Invalid history branches.');
  }
  return {
    repository,
    head,
    branch: string(value['branch'], 255),
    branches: branches.map((branch: unknown) => string(branch, 255)),
  };
}
