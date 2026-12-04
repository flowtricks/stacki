// The tab width every code editor shows: the open project's formatter's (`tabWidth`, Biome's `indentWidth`,
// `.editorconfig`), else Stacki's own two columns. Set by projectFormatting.ts when a project's formatting is read and
// read by codeEditorIndent.ts when an editor is made. A module of its own with no imports beyond the bound, so the
// editors' indentation does not load the formatting bridge.
import { assert } from '../../../shared/core/assert';
import { CODE_TAB_WIDTH } from '../../../shared/core/indent';

const TAB_WIDTH_MAX = 16;
let tabWidth = CODE_TAB_WIDTH;

export function currentCodeTabWidth(): number {
  return tabWidth;
}

/** The project's width, or undefined to go back to Stacki's own. */
export function setCodeTabWidth(width: number | undefined): void {
  const next = width ?? CODE_TAB_WIDTH;
  assert(Number.isSafeInteger(next), 'setCodeTabWidth: a whole number of columns');
  assert(next >= 1, 'setCodeTabWidth: at least one column');
  assert(next <= TAB_WIDTH_MAX, 'setCodeTabWidth: within the parsed bound');
  tabWidth = next;
}
