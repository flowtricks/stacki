// "View file": a generated robots.txt or sitemap exactly as the build wrote it, byte for byte, read only. A sitemap
// made of several files (an index and the sitemaps it names) gets a file switcher, in the order the result lists
// them; the picked file stays picked across a rebuild while the new result still has it. The text is never
// formatted or joined: a large file draws a batch of lines at a time (SEO_LIMITS.fileViewLinesMax), more as it is
// scrolled, and says how far it is, with the whole file one "Open file" away. With no result yet, the one way forward is a build, never a made-up file.
// It is a view, not an editor: the caller owns every string, so this needs no message keys of its own.
import { useEffect, useState } from 'react';
import type { GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { useGrowingSlice } from '../growingSlice';
import { CodeBlock } from '../CodeBlock';
import { useCopy } from '../copyText';
import Dropdown from '../Dropdown';
import { EmptyState } from '../EmptyState';
import { reportErrorToast } from '../errorNotices';
import { CheckIcon, CodeIcon, CopyIcon, ExternalIcon } from '../Icons';
import TipAnchor from '../TipAnchor';
import { GeneratedSkeleton } from './GeneratedBody';
import { cappedText, shownFile, sizeBytesOf } from './fileViewModel';
import './fileView.css';

/** Every word the view shows, already translated by the caller. */
export interface GeneratedFileViewLabels {
  readonly title: string;
  readonly fileChoice: string;
  readonly copy: string;
  readonly copied: string;
  readonly copyFailed: string;
  readonly size: (bytes: number) => string;
  readonly showingFirst: (shown: number, total: number) => string;
  readonly openFile: string;
  readonly buildFirst: string;
  readonly noBuild: string;
  readonly building: string;
}

export interface GeneratedFileViewProps {
  /** The built result to show; undefined when there is none yet. */
  readonly result: GeneratedResult | undefined;
  readonly target: 'sitemap' | 'robots';
  readonly canBuild: boolean;
  readonly building: boolean;
  readonly onBuild: (() => void) | undefined;
  /** Opens a file of the result whole, for one too long to draw here; undefined where the host cannot. */
  readonly onOpenFile?: ((path: string) => void) | undefined;
  readonly labels: GeneratedFileViewLabels;
}

function CopyButton({ text, labels }: { readonly text: string; readonly labels: GeneratedFileViewLabels }) {
  const { state, copy } = useCopy();
  useEffect(() => {
    if (state === 'failed') {
      reportErrorToast(labels.copyFailed);
    }
  }, [state, labels.copyFailed]);
  const copied = state === 'copied';
  return (
    <TipAnchor text={copied ? labels.copied : labels.copy}>
      <button type="button" className="seo-icon-button" aria-label={copied ? labels.copied : labels.copy} data-file-view-copy onClick={() => copy(text)}>
        {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
      </button>
    </TipAnchor>
  );
}

// No result: a build is the only honest way to show the file; without one, a quiet line says so.
function NoResult(props: Pick<GeneratedFileViewProps, 'canBuild' | 'building' | 'onBuild' | 'labels'>) {
  const { canBuild, building, onBuild, labels } = props;
  if (building) {
    return (
      <div aria-label={labels.building} data-file-view-building>
        <GeneratedSkeleton />
      </div>
    );
  }
  if (canBuild && onBuild !== undefined) {
    return (
      <div data-file-view-empty="build">
        <EmptyState
          icon={<CodeIcon size={18} />}
          title={labels.noBuild}
          action={
            <button type="button" data-file-view-build onClick={onBuild}>
              {labels.buildFirst}
            </button>
          }
        />
      </div>
    );
  }
  return (
    <div className="seo-empty-line" data-file-view-empty="none">
      {labels.noBuild}
    </div>
  );
}

export function GeneratedFileView(props: GeneratedFileViewProps) {
  const { result, target, labels, onOpenFile } = props;
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const file = result === undefined ? undefined : shownFile(result, picked);
  const linesTotal = file === undefined ? 0 : cappedText(file.text, 1).linesTotal;
  const slice = useGrowingSlice(file?.path ?? '', linesTotal, SEO_LIMITS.fileViewLinesMax);
  if (result === undefined || file === undefined) {
    return <NoResult canBuild={props.canBuild} building={props.building} onBuild={props.onBuild} labels={labels} />;
  }
  const capped = cappedText(file.text, Math.max(slice.shown, 1));
  const cut = capped.linesShown < capped.linesTotal;
  return (
    <section className="seo-file-view" aria-label={labels.title} data-file-view={file.path}>
      <div className="seo-file-view-bar">
        {result.files.length > 1 ? (
          <Dropdown
            className="seo-file-view-choice"
            ariaLabel={labels.fileChoice}
            value={file.path}
            options={result.files.map((each) => ({ value: each.path, label: each.path }))}
            onChange={setPicked}
          />
        ) : (
          <span className="seo-file-view-name" dir="ltr">
            {file.path}
          </span>
        )}
        <span className="seo-file-view-size" data-file-view-size>
          {labels.size(sizeBytesOf(file.text))}
        </span>
        <CopyButton text={file.text} labels={labels} />
      </div>
      <div ref={slice.rootRef} className="seo-file-view-scroll" data-file-view-text>
        <CodeBlock text={capped.text} language={target === 'robots' ? 'robots' : 'html'} className="seo-file-view-code" label={file.path} />
        {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
      </div>
      {cut && (
        <div className="seo-file-view-cut" data-file-view-cut>
          <span>{labels.showingFirst(capped.linesShown, capped.linesTotal)}</span>
          {onOpenFile !== undefined && (
            <button type="button" className="seo-file-view-open" data-file-view-open onClick={() => onOpenFile(file.path)}>
              <ExternalIcon size={12} />
              {labels.openFile}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
