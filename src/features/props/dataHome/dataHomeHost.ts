// What a host (Desktop, Studio) gives the data picker so its Edit row can open
// the visual manager where a bound value is kept: a resolver that reads the
// project's files its own way, and an opener that routes to its own panels. A
// host without one leaves the row on the code it always opened.

import type { DataHome, LoopScope } from '../../../editor/dataHome/dataHomeTypes';

export interface DataHomeRequest {
  readonly name: string;
  readonly frontmatter: string;
  readonly loops: readonly LoopScope[];
}

/** A destination the host can open: everything but code, which the field opens itself. */
export type OpenableDataHome = Exclude<DataHome, { readonly kind: 'code-only' }>;

export interface DataHomeHost {
  /** The file being edited, project-relative: part of what a resolved answer is remembered by. */
  readonly file: string;
  readonly resolve: (request: DataHomeRequest) => Promise<DataHome>;
  /** Opens the destination; `name` is the chip's name, for the toast that offers the way back. */
  readonly open: (home: OpenableDataHome, name: string) => void;
}

export function isOpenable(home: DataHome): home is OpenableDataHome {
  return home.kind !== 'code-only';
}
