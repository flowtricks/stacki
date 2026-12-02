// The tools around a result made by code, shared by both editors: Refresh (off, with the reason in its tip,
// while the preview is stopped), which result to show when a last build is there too, Open the code, Start the
// preview, and Build to see the result. Explanations live in tips; failures arrive as toasts (useGenerated.ts).
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import Dropdown from '../Dropdown';
import { CodeIcon, PlayIcon, RefreshIcon } from '../Icons';
import { LoaderDots } from '../LoaderDots';
import TipAnchor from '../TipAnchor';
import { choicesOf, originTag, resultOf, type OriginTag, type ResultChoice } from './generatedChoice';
import type { GeneratedView } from './useGenerated';

export function RefreshButton({ generated, reply }: { readonly generated: GeneratedView; readonly reply: GeneratedReply | undefined }) {
  const translate = useTranslate();
  const stopped = reply !== undefined && reply.served && !reply.running;
  return (
    <TipAnchor text={stopped ? translate('seo.generated.stopped') : translate('seo.generated.refresh')}>
      <button
        type="button"
        className="seo-code-toggle"
        aria-label={translate('seo.generated.refresh')}
        aria-busy={generated.refreshing}
        disabled={stopped || generated.refreshing || generated.building}
        data-seo-refresh
        onClick={generated.refresh}
      >
        <RefreshIcon size={13} />
      </button>
    </TipAnchor>
  );
}

export interface GeneratedActionsProps {
  readonly host: SeoHost;
  readonly reply: GeneratedReply;
  readonly generated: GeneratedView;
  readonly target: 'robots' | 'sitemap';
  /** The project file that makes it, for Open the code. */
  readonly maker: string | undefined;
  /** The editor's own list worked out from the project, when it has one (the sitemap's pages). */
  readonly previewTag: OriginTag | undefined;
  readonly choice: ResultChoice | undefined;
  readonly onChoice: (choice: ResultChoice) => void;
  /** Build is the next step (nothing else can be shown): it is the blue button. */
  readonly buildFirst: boolean;
}

function ResultPicker({ reply, target, previewTag, choice, onChoice }: Pick<GeneratedActionsProps, 'reply' | 'target' | 'previewTag' | 'choice' | 'onChoice'>) {
  const translate = useTranslate();
  const format = useFormat();
  const choices = choicesOf(reply, { preview: previewTag !== undefined });
  if (choices.length < 2 || choice === undefined) {
    return undefined;
  }
  const labelOf = (each: ResultChoice): string => {
    const result = resultOf(reply, each);
    return result === undefined ? (previewTag?.label ?? '') : originTag(translate, format, result, target).label;
  };
  return (
    <Dropdown<ResultChoice>
      ariaLabel={translate('seo.generated.which')}
      className="seo-result-picker"
      value={choice}
      options={choices.map((each) => ({ value: each, label: labelOf(each) }))}
      onChange={onChoice}
    />
  );
}

export function GeneratedActions(props: GeneratedActionsProps) {
  const { host, reply, generated, maker, buildFirst } = props;
  const translate = useTranslate();
  const openFile = host.openFile;
  const start = host.preview?.start;
  const showStart = reply.served && !reply.running && start !== undefined;
  const showBuild = reply.buildable && generated.build !== undefined && reply.result?.origin !== 'served';
  const showOpen = openFile !== undefined && maker !== undefined;
  const showPicker = choicesOf(reply, { preview: props.previewTag !== undefined }).length > 1;
  if (!showStart && !showBuild && !showOpen && !showPicker) {
    return undefined;
  }
  return (
    <div className="seo-actions seo-actions-start seo-generated-actions" data-seo-generated-actions>
      <ResultPicker reply={reply} target={props.target} previewTag={props.previewTag} choice={props.choice} onChoice={props.onChoice} />
      {showStart && (
        <TipAnchor text={translate('seo.generated.startHelp')}>
          <button type="button" className="seo-button" data-seo-start onClick={start}>
            <PlayIcon size={12} />
            {translate('seo.generated.start')}
          </button>
        </TipAnchor>
      )}
      {showBuild && (
        <TipAnchor text={translate('seo.generated.buildHelp')}>
          <button
            type="button"
            className={buildFirst ? 'primary seo-button' : 'seo-button'}
            disabled={generated.building}
            data-seo-build
            onClick={generated.build}
          >
            {translate('seo.generated.build')}
            {generated.building && <LoaderDots label={translate('seo.generated.building')} />}
          </button>
        </TipAnchor>
      )}
      {showOpen && (
        <TipAnchor text={translate('seo.generated.openHelp', { file: maker })}>
          <button type="button" className="seo-button" data-seo-open-code onClick={() => openFile(maker)}>
            <CodeIcon size={12} />
            {translate('seo.generated.open')}
          </button>
        </TipAnchor>
      )}
    </div>
  );
}
