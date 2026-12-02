// Whether the MCP view last showed its code, remembered per project in browser storage as a convenience only: storage
// that is blocked, full or cleared reads as "servers", and a failed write is ignored, because the view works the same
// either way and nothing else depends on the answer. The stored value is a fixed word, checked on read.
import { assert } from '../../../shared/core/assert';

export type McpView = 'servers' | 'code';

const STORAGE_KEY_PREFIX = 'stacki.settings.mcp.view:';
/** Project paths longer than this are not remembered: the key would be out of all proportion to its one-word value. */
const PROJECT_PATH_LENGTH_MAX = 4096;

function storageKey(projectPath: string): string | undefined {
  assert(projectPath.length > 0, 'mcpCodeView: the project path is not empty');
  if (projectPath.length <= PROJECT_PATH_LENGTH_MAX) {
    return `${STORAGE_KEY_PREFIX}${projectPath}`;
  }
  return undefined;
}

/** The view last chosen in this project, or `servers` when nothing usable is stored. */
export function readMcpView(projectPath: string): McpView {
  const key = storageKey(projectPath);
  if (key === undefined) {
    return 'servers';
  }
  try {
    return window.localStorage.getItem(key) === 'code' ? 'code' : 'servers';
  } catch {
    return 'servers';
  }
}

/** Remembers the view for this project; the servers view is the default, so it is stored as no entry at all. */
export function writeMcpView(projectPath: string, view: McpView): void {
  const key = storageKey(projectPath);
  if (key === undefined) {
    return;
  }
  try {
    if (view === 'code') {
      window.localStorage.setItem(key, 'code');
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Storage is a convenience here: blocked or full, the view still switches and is simply not remembered.
  }
}
