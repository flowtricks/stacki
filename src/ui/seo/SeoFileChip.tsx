// The file an editor reads and writes, named in its header in place of a sentence: a file icon and the
// project-relative path as code. Clicking it opens the file in the code window (at the line that matters, when
// there is one); the copy button beside it puts the path on the clipboard. Its tip says what the editor does with
// the file: "Changes are written to this file", or why it is shown read only.
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../CodeBlock';
import { CheckIcon, CopyIcon, FileIcon } from '../Icons';
import TipAnchor from '../TipAnchor';
import { useCopy } from '../copyText';

export interface SeoFile {
  /** Project-relative, as the Files panel names it. */
  readonly path: string;
  /** What the editor does with this file, or why it cannot change it. */
  readonly tip: string;
  /** Opens the file; undefined where the host has no code window or the person may not open code. */
  readonly onOpen: (() => void) | undefined;
}

export function SeoFileChip({ file }: { readonly file: SeoFile }) {
  const translate = useTranslate();
  const copy = useCopy();
  const name = (
    <>
      <FileIcon size={12} />
      <CodeInline text={file.path} className="seo-file-path" />
    </>
  );
  return (
    <span className="seo-file" data-seo-file={file.path}>
      <TipAnchor text={file.tip} className="seo-file-tip">
        {file.onOpen === undefined ? (
          <span className="seo-file-name" tabIndex={0}>
            {name}
          </span>
        ) : (
          <button type="button" className="seo-file-name" aria-label={translate('seo.file.open', { file: file.path })} data-seo-file-open onClick={file.onOpen}>
            {name}
          </button>
        )}
      </TipAnchor>
      <button
        type="button"
        className="seo-file-copy"
        aria-label={translate(copy.state === 'copied' ? 'seo.file.copied' : 'seo.file.copy')}
        title={translate(copy.state === 'copied' ? 'seo.file.copied' : 'seo.file.copy')}
        onClick={() => copy.copy(file.path)}
      >
        {copy.state === 'copied' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
      </button>
    </span>
  );
}
