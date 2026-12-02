// Where an option is written in astro.config, for "Open as code" to open the file at that line, selected. The host
// reports each option's own text (`cssTarget: 'safari15.4'`), so the line is where that text first starts in the
// file the `{}` view reads. Kept here, small and pure, until a shared resolver of config lines exists (the Site
// settings "open as code" work may add one; this then becomes a call to it). Undefined when the option is not
// written, or its text is not found as it was read (the file changed since): the file then opens at its top.
import { assert } from '../../../shared/core/assert';
import type { OptionView } from '../../../shared/properties/configOptions/configOptionsContract';

/** The 1-based line where the first written option of `views` starts in `source`, in the order given. */
export function firstWrittenLine(source: string, views: readonly OptionView[]): number | undefined {
  for (const view of views) {
    if (view.state === 'unset') {
      continue;
    }
    // The first line of the option's text is enough to find it; a long value may be cut where the host bounds it.
    const head = view.code.split('\n')[0]?.trim() ?? '';
    if (head === '') {
      continue;
    }
    const at = source.indexOf(head);
    if (at >= 0) {
      const line = source.slice(0, at).split('\n').length;
      assert(line >= 1, 'firstWrittenLine: lines count from one');
      return line;
    }
  }
  return undefined;
}
