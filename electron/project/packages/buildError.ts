// What went wrong in a failed build's output, without what surrounds it: a build prints hundreds of progress lines
// before its error and a stack trace after it, and the person needs the few lines in between. Astro ends a failed
// build with the error itself: its message, a hint and the file, then `Stack trace:`.

// `05:39:26 [vite] built in 218ms`, a list of pages, or the command line the run's own output starts with.
const PROGRESS_LINE = /^(?:\d{1,2}:\d{2}:\d{2}\b|> )/;
const STACK_START = /^\s*(?:Stack trace:$|at \S)/;

/** The error a failed build's output ends with, or its last line when nothing else follows the progress lines. */
export function buildError(output: string): string {
  const lines = output.trimEnd().split('\n');
  const progress = lines.reduce((last, line, index) => (PROGRESS_LINE.test(line) ? index : last), -1);
  const after = lines.slice(progress + 1);
  const stack = after.findIndex((line) => STACK_START.test(line));
  const message = (stack === -1 ? after : after.slice(0, stack)).join('\n').trim();
  return message.length > 0 ? message : (lines[progress === -1 ? 0 : progress] ?? '').trim();
}
