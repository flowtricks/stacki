// What the code intelligence process does when the Astro compiler traps. `@astrojs/compiler` 4 runs a Go program in
// WebAssembly with a 2 GiB heap. On a large enough .astro file (about 4 MB for `convertToTSX`) the heap runs out: the
// call fails, and its sync module drops the instance, so the next call starts a fresh one. But the dead Go runtime can
// leave timers behind, and each throws "Go program has already exited" when it fires: an uncaught exception that would
// end this process, and after a few such ends the host turns code intelligence off until the project changes.
//
// So the trap is contained in two places. The call itself becomes a value (astroDocument.ts answers the file as empty,
// with a problem saying why, which the code editor shows on the file's first line), and the late timer errors are
// recognised here and logged instead of ending the process. Any other uncaught error still ends it, as Node would.
// Main never loads the compiler at all (test/electron/lib/compilerTrap.test.ts walks its imports to hold that).

/** The message the Go runtime's leftover timers throw once its program has exited. */
export const COMPILER_EXIT_MESSAGE = 'Go program has already exited';

/** Whether an uncaught error is a dead compiler's leftover timer, not a fault of this process. */
export function isCompilerExit(error: unknown): boolean {
  return error instanceof Error && error.message === COMPILER_EXIT_MESSAGE;
}

export interface CompilerTrapParts {
  readonly onUncaughtException: (listener: (error: unknown) => void) => void;
  readonly log: (message: string) => void;
  readonly exit: (code: number) => void;
}

/** Logs a dead compiler's late errors and keeps the process; any other uncaught error ends it with code 1, as Node does. */
export function containCompilerExits(parts: CompilerTrapParts): void {
  parts.onUncaughtException((error) => {
    if (isCompilerExit(error)) {
      parts.log('[code intelligence] the Astro compiler ran out of memory earlier; its next call starts afresh');
      return;
    }
    parts.log(`[code intelligence] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    parts.exit(1);
  });
}
