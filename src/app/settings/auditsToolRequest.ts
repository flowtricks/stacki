// Which tool's tab Settings → Audits is asked to show: a row of the Audits panel names its tool, and the tab is told
// here rather than through `openAppSettings`, whose argument is the dialog's own tab. A request made before the tab is
// mounted (Settings closed, or its chunk still loading) waits for it; a mounted tab is told at once. Kept apart from
// AuditsSettings.tsx so asking costs the shell nothing of that tab's code.
import type { LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';

type Show = (tool: LintTool) => void;

let pending: LintTool | undefined;
const watchers = new Set<Show>();

/** Asks for `tool`'s tab. Undefined asks for none, and drops a request nothing has taken. */
export function requestAuditsTool(tool: LintTool | undefined): void {
  pending = tool;
  if (tool === undefined) {
    return;
  }
  for (const show of watchers) {
    pending = undefined;
    show(tool);
  }
}

/** The mounted tab listens, and takes the request made before it mounted. Returns the way to stop listening. */
export function watchAuditsTool(show: Show): () => void {
  watchers.add(show);
  if (pending !== undefined) {
    const tool = pending;
    pending = undefined;
    show(tool);
  }
  return () => void watchers.delete(show);
}
