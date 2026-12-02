// The `{}` view of a Settings screen that edits one file (Site settings: astro.config; Redirects: `_redirects` or
// astro.config): the real source, in the app's highlighted editor. Opening it writes nothing. Save (also Cmd+S)
// writes exactly the text shown, through the host, which refuses text that no longer reads as the kind of file it
// is, and a file that changed since it was opened. A file this host cannot save is shown read-only.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { Digest } from '../../../shared/core/brand';
import { useTranslate } from '../../lib/i18n/useTranslate';
import CodeEditor from '../CodeEditor';
import { languageFor, type CodeLanguage } from '../codeHighlight';
import { Skeleton, SkeletonRows } from '../Skeleton';
import { SeoChip } from '../seo/SeoFrame';
import './settingsSource.css';

// The panel is narrow, so long lines wrap instead of running out of sight.
const EDITABLE = [EditorView.lineWrapping];
const READ_ONLY = [EditorView.lineWrapping, EditorState.readOnly.of(true), EditorView.editable.of(false)];

/** How a settings file is highlighted: hosting rule files read like robots.txt (comments and words). */
export function sourceLanguage(file: string): CodeLanguage {
  if (/(^|\/)(_redirects|\.htaccess)$/.test(file)) {
    return 'robots';
  }
  return languageFor(file) ?? 'typescript';
}

export interface SourceText {
  readonly file: string;
  readonly text: string;
  readonly revision: Digest;
  readonly writable: boolean;
}

export interface SourceCodeViewProps {
  /** Reads the file now; undefined when it could not be read (the host's toast says why). */
  readonly read: () => Promise<SourceText | undefined>;
  /** Saves over the text that was opened; true when it was written. */
  readonly save: (revision: Digest, text: string) => Promise<boolean>;
  /** Read again whenever this changes: the screen's revision. */
  readonly revision: string;
  /** Hears whether there are edits that are not saved, so leaving the view can ask first. */
  readonly onDirtyChange: (dirty: boolean) => void;
}

export function SourceCodeView({ read, save, revision, onDirtyChange }: SourceCodeViewProps) {
  const translate = useTranslate();
  const [source, setSource] = useState<SourceText | undefined>(undefined);
  const [draft, setDraft] = useState<{ readonly from: SourceText; readonly text: string } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    let current = true;
    readRef.current().then(
      (found) => {
        if (current && found !== undefined) {
          setSource(found);
        }
      },
      (failure: unknown) => console.warn('Reading the source failed.', failure),
    );
    return () => {
      current = false;
    };
  }, [revision]);
  const text = draft?.text ?? source?.text;
  const dirty = draft !== undefined && draft.text !== draft.from.text;
  const writable = source?.writable === true;
  const report = useRef(onDirtyChange);
  report.current = onDirtyChange;
  useEffect(() => {
    report.current(dirty);
    return () => report.current(false);
  }, [dirty]);

  const commit = useCallback(async (): Promise<void> => {
    if (draft === undefined || !dirty || !writable || busy) {
      return;
    }
    setBusy(true);
    try {
      if (await save(draft.from.revision, draft.text)) {
        setDraft(undefined);
      }
    } finally {
      setBusy(false);
    }
  }, [draft, dirty, writable, busy, save]);
  const keys = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void commit();
    }
  };

  return (
    <div className="seo-code source-code" onKeyDown={keys}>
      <div className="seo-code-bar">
        <span className="seo-code-name">{source?.file}</span>
        {source !== undefined && !source.writable && <SeoChip label={translate('settingsSource.readOnly')} help={translate('settingsSource.readOnlyHelp')} />}
      </div>
      {text === undefined || source === undefined ? (
        <SkeletonRows count={8} row={(width) => <Skeleton width={`${width}%`} />} />
      ) : (
        <div className="seo-code-editor" aria-label={translate('settingsSource.label', { file: source.file })}>
          <CodeEditor
            key={`${source.file}:${writable ? 'edit' : 'read'}`}
            language={sourceLanguage(source.file)}
            indentation="spaces"
            value={text.replaceAll('\r\n', '\n')}
            extensions={writable ? EDITABLE : READ_ONLY}
            onChange={(next: string) => {
              const from = draft?.from ?? source;
              // The editor breaks lines with `\n`; a file with Windows line endings keeps them.
              const windows = from.text.includes('\r\n') && !/(^|[^\r])\n/.test(from.text);
              setDraft({ from, text: windows ? next.replaceAll('\n', '\r\n') : next });
            }}
          />
        </div>
      )}
      {writable && (
        <div className="seo-actions">
          <button type="button" className="ghost" disabled={!dirty} onClick={() => setDraft(undefined)}>
            {translate('settingsSource.revert')}
          </button>
          <button type="button" className="primary" disabled={!dirty || busy} onClick={() => void commit()}>
            {translate('settingsSource.save')}
          </button>
        </div>
      )}
    </div>
  );
}
