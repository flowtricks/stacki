// The file a screen reads and writes, named in its header in place of a sentence: a file icon and the
// project-relative path as code on a quiet fill. Clicking it opens the file in the code window (at the line that
// matters, when there is one); the copy button beside it puts the path on the clipboard. Its tip says what the screen
// does with the file: "Changes are written to this file", or why it is shown read only. One chip for every header that
// names its file (the Robots and Sitemap editors through SeoFrame, the MCP view through McpHeader), so they look and
// behave the same.
import { assert } from '../../shared/core/assert';
import { useTranslate } from '../lib/i18n/useTranslate';
import { CodeInline } from './CodeBlock';
import { CheckIcon, CopyIcon, FileIcon } from './Icons';
import TipAnchor from './TipAnchor';
import { useCopy } from './copyText';
import './fileChip.css';

export interface ChipFile {
  /** Project-relative, as the Files panel names it. */
  readonly path: string;
  /** What the screen does with this file, or why it cannot change it. */
  readonly tip: string;
  /** Opens the file; undefined where the host has no code window or the person may not open code. */
  readonly onOpen: (() => void) | undefined;
}

export function FileChip({ file }: { readonly file: ChipFile }) {
  const translate = useTranslate();
  const copy = useCopy();
  assert(file.path.length > 0, 'FileChip: a file has a path');
  assert(file.tip.length > 0, 'FileChip: the tip is not empty');
  const name = (
    <>
      <FileIcon size={12} />
      <CodeInline text={file.path} className="file-chip-path" />
    </>
  );
  const copyLabel = translate(copy.state === 'copied' ? 'ui.fileChip.copied' : 'ui.fileChip.copy');
  return (
    <span className="file-chip" data-file-chip={file.path}>
      <TipAnchor text={file.tip} className="file-chip-tip">
        {file.onOpen === undefined ? (
          <span className="file-chip-name" tabIndex={0}>
            {name}
          </span>
        ) : (
          <button
            type="button"
            className="file-chip-name"
            aria-label={translate('ui.fileChip.open', { file: file.path })}
            data-file-chip-open=""
            onClick={file.onOpen}
          >
            {name}
          </button>
        )}
      </TipAnchor>
      <button type="button" className="file-chip-copy" aria-label={copyLabel} data-tooltip={copyLabel} onClick={() => copy.copy(file.path)}>
        {copy.state === 'copied' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
      </button>
    </span>
  );
}
