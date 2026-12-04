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

type Listener = (notice: DependencyStateNotice) => void;
const listeners = new Set<Listener>();
// The latest state, from a check or main, given to a listener that subscribes after it arrived (the host mounts on its own time).
let lastChecked: DependencyStateNotice | undefined;

/**
 * Asks main to check the open project's packages, installing them when needed, and tells the listeners the answer.
 * Called once the project's watch has started (appNavigation.ts loadProject): main only acts on the open project.
 */
export async function checkProjectDependencies(projectPath: string): Promise<void> {
  const notice = { projectPath, state: await ensureDependencies(projectPath) };
  lastChecked = notice;
  for (const listener of listeners) {
    listener(notice);
  }
}

/** Main's notices as the install moves on, and the answers to checkProjectDependencies. */
export function subscribeDependencyState(receive: Listener): () => void {
  listeners.add(receive);
  if (lastChecked !== undefined) {
    receive(lastChecked);
  }
  const stop = window.avb.onDependencyState((input) => {
    const notice = parseDependencyStateNotice(input);
    // The latest word on the project, so a late subscriber is never shown an install that has ended.
    lastChecked = notice;
    receive(notice);
  });
  return () => {
    listeners.delete(receive);
    stop();
  };
}
