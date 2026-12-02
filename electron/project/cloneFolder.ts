// The folder a clone goes into: made first, exclusively, so an existing project (even an empty folder) is never
// cloned over; taken away again when the clone wrote nothing. Shared by the welcome screen's clone
// (handlers/gitRepositoryHandlers.ts) and a `stacki://` link's download (deepLink/deepLinkClone.ts).
import { mkdirSync, readdirSync, rmdirSync } from 'node:fs';

/**
 * Makes `projectPath` and runs `clone` in it. A clone that wrote nothing (offline, signed out, no access) leaves no folder behind, so
 * trying again can reuse the name; anything it did write stays for the person to inspect, and nothing is deleted recursively.
 */
export async function cloneIntoNewFolder(projectPath: string, clone: () => Promise<unknown>): Promise<void> {
  // Exclusive creation protects existing projects, including empty directories.
  mkdirSync(projectPath);
  try {
    await clone();
  } catch (error: unknown) {
    if (readdirSync(projectPath).length === 0) {
      rmdirSync(projectPath);
    }
    throw error;
  }
}
