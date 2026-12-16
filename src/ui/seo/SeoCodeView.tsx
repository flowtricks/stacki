// The `{}` view of either editor: the real source behind it, in the app's highlighted editor. Opening it
// writes nothing. Save (also Cmd+S) writes exactly the text shown, through the host, which refuses text that
// no longer reads as the kind of file it is, and a file that changed since it was opened. A file this host
// cannot save is shown read-only.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { SeoCodeFile, SeoSourceText, SeoState } from '../../../shared/properties/seo/seoContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import CodeEditor from '../CodeEditor';
import Dropdown from '../Dropdown';
import { reportErrorToast } from '../errorNotices';
import { Skeleton, SkeletonRows } from '../Skeleton';
import { SeoChip } from './SeoFrame';
import { SEO_ERROR_KEYS } from './seoText';
import type { SeoEditor } from './useSeoEditor';

// The panel is narrow, so long lines wrap instead of running out of sight.
const EDITABLE = [EditorView.lineWrapping];
const READ_ONLY = [EditorView.lineWrapping, EditorState.readOnly.of(true), EditorView.editable.of(false)];

export function seoCodeLanguage(file: string): string {
  if (/robots[\w.-]*\.txt$/i.test(file) || file.endsWith('_redirects')) {
    return 'robots';
  }
  if (file.endsWith('.xml')) {
    return 'html';
  }
  if (file.endsWith('.json')) {
    return 'json';
  }
  if (file.endsWith('.toml')) {
    return 'toml';
  }
  if (/\.ya?ml$/i.test(file)) {
    return 'yaml';
  }
  if (file.endsWith('.astro')) {
    return 'astro';
  }
  return 'typescript';
}

export interface SeoCodeViewProps<S extends SeoState> {
  readonly host: SeoHost;
  readonly editor: SeoEditor<S>;
  readonly state: S;
  /** Hears whether there are edits that are not saved, so leaving the view can ask first. */
  readonly onDirtyChange: (dirty: boolean) => void;
  /** Asked before a save; false stops it (a change that would block search engines). */
  readonly confirmSave?: (before: string, after: string, file: string) => Promise<boolean>;
}

function useSource<S extends SeoState>(host: SeoHost, state: S, file: string | undefined) {
  const [source, setSource] = useState<SeoSourceText | undefined>(undefined);
  const translate = useTranslate();
  const hostRef = useRef(host);
  hostRef.current = host;
  // Read again whenever anything the editor rests on has changed.
  useEffect(() => {
    let current = true;
    if (file !== undefined) {
      hostRef.current.readSource({ target: state.target, file }).then(
        (result) => {
          if (!current) {
            return;
          }
          if (result.ok) {
            setSource(result.value);
          } else {
            reportErrorToast(translate(SEO_ERROR_KEYS[result.error.code]));
          }
        },
        (failure: unknown) => console.warn('Reading the source failed.', failure),
      );
    }
    return () => {
      current = false;
    };
  }, [file, state.target, state.revision, translate]);
  return source?.file === file ? source : undefined;
}

export function SeoCodeView<S extends SeoState>({ host, editor, state, onDirtyChange, confirmSave }: SeoCodeViewProps<S>) {
  const translate = useTranslate();
  const files: readonly SeoCodeFile[] = state.codeFiles;
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const file = files.find((each) => each.file === picked)?.file ?? files[0]?.file;
  const source = useSource(host, state, file);
  const [draft, setDraft] = useState<{ readonly file: string; readonly from: SeoSourceText; readonly text: string } | undefined>(undefined);
  const mine = draft !== undefined && draft.file === file ? draft : undefined;
  const text = mine?.text ?? source?.text;
  const dirty = mine !== undefined && mine.text !== mine.from.text;
  const writable = source?.writable === true && host.write;
  const extensions = writable ? EDITABLE : READ_ONLY;
  const report = useRef(onDirtyChange);
  report.current = onDirtyChange;
  useEffect(() => {
    report.current(dirty);
    return () => report.current(false);
  }, [dirty]);

  const save = useCallback(async (): Promise<void> => {
    if (mine === undefined || !dirty || !writable) {
      return;
    }
    if (confirmSave !== undefined && !(await confirmSave(mine.from.text, mine.text, mine.file))) {
      return;
    }
    const written = await editor.run(() => host.saveSource({ target: state.target, file: mine.file, revision: mine.from.revision, text: mine.text }));
    if (written) {
      setDraft(undefined);
    }
  }, [mine, dirty, writable, confirmSave, editor, host, state.target]);
  const keys = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
    }
  };

  return (
    <div className="seo-code" onKeyDown={keys}>
      <div className="seo-code-bar">
        {files.length > 1 && file !== undefined ? (
          <Dropdown
            ariaLabel={translate('seo.code.file')}
            className="seo-code-file"
            value={file}
            options={files.map((each) => ({ value: each.file, label: each.file }))}
            onChange={setPicked}
            disabled={dirty}
          />
        ) : (
          <span className="seo-code-name">{file}</span>
        )}
        {source !== undefined && !source.writable && <SeoChip label={translate('seo.code.readOnly')} help={translate('seo.code.readOnlyHelp')} />}
      </div>
      {text === undefined || file === undefined ? (
        <SkeletonRows count={8} row={(width) => <Skeleton width={`${width}%`} />} />
      ) : (
        <div className="seo-code-editor" aria-label={translate('seo.code.label', { file })}>
          <CodeEditor
            key={`${file}:${writable ? 'edit' : 'read'}`}
            language={seoCodeLanguage(file)}
            indentation="spaces"
            value={text.replaceAll('\r\n', '\n')}
            extensions={extensions}
            onChange={(next: string) => {
              if (source === undefined) {
                return;
              }
              const from = mine?.from ?? source;
              // The editor breaks lines with `\n`; a file with Windows line endings keeps them.
              const windows = from.text.includes('\r\n') && !/(^|[^\r])\n/.test(from.text);
              setDraft({ file, from, text: windows ? next.replaceAll('\n', '\r\n') : next });
            }}
          />
        </div>
      )}
      {source?.writable === true && host.write && (
        <div className="seo-actions">
          <button type="button" className="ghost" disabled={!dirty} onClick={() => setDraft(undefined)}>
            {translate('seo.code.revert')}
          </button>
          <button type="button" className="primary" disabled={!dirty || editor.busy} onClick={() => void save()}>
            {translate('seo.code.save')}
          </button>
        </div>
      )}
    </div>
  );
}
