// Formatters by the names their own tools use, for Settings and the notices (docs/formatting.md).
// i18n-ignore-file: tool names, spelled as the tools spell them.
import type { FormatInfo } from '../../../shared/ipc/formatting';
import type { OtherFormatter } from '../../../shared/properties/formatting/formattingTypes';
import { FORMATTERS } from '../../../shared/properties/formatting/formatterRegistry';

/** The formatter that runs, or would run, by its name; '' when none is named. */
export function formatterLabelOf(info: FormatInfo | undefined): string {
  const resolved = info?.resolved;
  if (resolved === undefined) {
    return '';
  }
  if (resolved.kind === 'formatter') {
    return FORMATTERS[resolved.id].label;
  }
  return resolved.id === undefined ? '' : FORMATTERS[resolved.id].label;
}

export function otherFormatterLabel(name: OtherFormatter): string {
  return name === 'dprint' ? 'dprint' : 'Deno';
}
