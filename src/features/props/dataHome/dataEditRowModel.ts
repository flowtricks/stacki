// Which Edit row a data picker opened on a chip draws, decided in one place:
// the visual manager where the value is kept when the host can open it (with
// the code a `{}` away), the code when that is all there is, and no row when
// the chip names nothing the file or its loops define.

import { assert } from '../../../../shared/core/assert';
import type { Translator } from '../../../lib/i18n/localeContext';
import { canOpenFrontmatterVariable } from '../frontmatterVariable';
import { isOpenable, type DataHomeHost } from './dataHomeHost';
import { dataEditOffer } from './dataHomeOffer';
import type { DataEditRowProps } from './DataEditRow';
import type { DataHomeState } from './useDataHome';

export interface DataEditRowInput {
  readonly name: string;
  readonly state: DataHomeState;
  readonly host: DataHomeHost | undefined;
  /** Where the field's own code editor goes for this name: its declaration here, or the file it is imported from. */
  readonly codeTarget: 'local' | 'file' | undefined;
  /** The file the code row opens (the page, or the module an import names), for its tooltip; undefined when unknown. */
  readonly codeFile: string | undefined;
  readonly onCode: () => void;
  /** Closes the picker before a destination opens. */
  readonly onClose: () => void;
}

export function dataEditRow(input: DataEditRowInput, translate: Translator): DataEditRowProps | undefined {
  const { name, state, host, codeTarget } = input;
  if (name === '') {
    return undefined;
  }
  const home = state.kind === 'resolved' ? state.home : undefined;
  if (home !== undefined && host !== undefined && isOpenable(home)) {
    // The Frontmatter settings open only where a host registered the way there (frontmatterVariable.ts).
    if (home.kind !== 'frontmatter-variable' || canOpenFrontmatterVariable()) {
      return {
        offer: dataEditOffer(home, name, translate),
        onEdit: () => {
          input.onClose();
          host.open(home, name);
        },
        showCode: codeTarget === undefined ? undefined : { label: translate('props.dataHome.showCode', { name }), onShow: input.onCode },
      };
    }
  }
  if (codeTarget === undefined) {
    return undefined;
  }
  assert(codeTarget === 'local' || codeTarget === 'file', 'dataEditRow: the code is here or in an imported file');
  if (state.kind === 'pending') {
    return {
      offer: { label: translate('props.dataHome.edit.pending', { name }), tooltip: undefined, icon: 'code' },
      onEdit: input.onCode,
      showCode: undefined,
    };
  }
  // The code row opens the field's own code target, so its tooltip names that file, not where a walk stopped.
  const file = input.codeFile;
  const offer =
    file === undefined
      ? { label: translate('props.dataHome.edit.code'), tooltip: undefined, icon: 'code' as const }
      : dataEditOffer({ kind: 'code-only', file, reason: 'dynamic' }, name, translate);
  return { offer, onEdit: input.onCode, showCode: undefined };
}
