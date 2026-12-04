// The renderer's side of the dependency install on open (shared/ipc/dependencyInstall.ts): every payload is parsed
// before it is sent and every reply and event before it reaches a component.
import { parseIpcPayload } from '../../../shared/ipc/ipcPayloads';
import {
  parseDependencyInstallState,
  parseDependencyOutput,
  parseDependencyStateNotice,
  type DependencyInstallState,
  type DependencyStateNotice,
} from '../../../shared/ipc/dependencyInstall';

export function ensureDependencies(projectPath: string): Promise<DependencyInstallState> {
  const payload = parseIpcPayload('deps:ensure', { projectPath });
  return window.avb.ensureDependencies(payload).then(parseDependencyInstallState);
}

export function retryDependencies(projectPath: string): Promise<DependencyInstallState> {
  const payload = parseIpcPayload('deps:retry', { projectPath });
  return window.avb.retryDependencies(payload).then(parseDependencyInstallState);
}

export function readDependencyOutput(projectPath: string): Promise<{ readonly log: string; readonly running: boolean }> {
  const payload = parseIpcPayload('deps:output', { projectPath });
  return window.avb.dependencyOutput(payload).then(parseDependencyOutput);
}

export function subscribeDependencyState(receive: (notice: DependencyStateNotice) => void): () => void {
  return window.avb.onDependencyState((input) => receive(parseDependencyStateNotice(input)));
}
