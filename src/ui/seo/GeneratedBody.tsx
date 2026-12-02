// The body of an editor whose file is made by code: the result drawn as the editor's own read-only view (the
// caller's `render`), or with `{}` on, the file's text as it is, highlighted. Skeleton rows while the first
// read is on its way; the tools of GeneratedActions above it. The one empty state left is "Nothing to show yet",
// for a file only a stopped preview could show that nothing else can work out; it offers to start the preview.
import type { ReactNode } from 'react';
import { NO_GENERATED, type GeneratedReply, type GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { CodeBlock } from '../CodeBlock';
import { EmptyState } from '../EmptyState';
import InfoHint from '../InfoHint';
import { Skeleton, SkeletonRows } from '../Skeleton';
import { GeneratedActions } from './GeneratedActions';
import { effectiveChoice, rawText, resultOf, type OriginTag, type ResultChoice } from './generatedChoice';
import type { GeneratedView } from './useGenerated';

export interface GeneratedBodyProps {
  readonly host: SeoHost;
  readonly target: 'robots' | 'sitemap';
  readonly generated: GeneratedView;
  readonly maker: string | undefined;
  readonly code: boolean;
  /** What the person picked; the editor works out what is shown with `effectiveChoice`. */
  readonly choice: ResultChoice | undefined;
  readonly onChoice: (choice: ResultChoice) => void;
  readonly icon: ReactNode;
  readonly render: (result: GeneratedResult, reply: GeneratedReply) => ReactNode;
  /** The editor's own list worked out from the project (the sitemap's pages), shown when it is the choice. */
  readonly preview?: { readonly tag: OriginTag; readonly render: (reply: GeneratedReply) => ReactNode } | undefined;
}

export function GeneratedSkeleton() {
  return (
    <div className="seo-generated-skeleton" aria-hidden="true" data-seo-skeleton>
      <SkeletonRows count={5} row={(width) => <Skeleton width={`${width}%`} height="28px" />} />
    </div>
  );
}

// Nothing can be shown, and nothing here can make it: the preview is stopped (and may be started), or the host has
// neither a preview nor a build (hosted Studio), and the tip says where to see it.
function NothingYet({ host, reply, icon }: { readonly host: SeoHost; readonly reply: GeneratedReply; readonly icon: ReactNode }) {
  const translate = useTranslate();
  const start = host.preview?.start;
  const canStart = reply.served && !reply.running && start !== undefined;
  return (
    <div data-seo-nothing>
      <EmptyState
        icon={icon}
        title={translate('seo.generated.nothing')}
        action={
          canStart ? (
            <button type="button" className="primary" data-seo-start onClick={start}>
              {translate('seo.generated.start')}
            </button>
          ) : (
            <span className="seo-muted seo-nothing-why">
              <InfoHint text={translate(host.preview === undefined ? 'seo.generated.nothingStudio' : 'seo.generated.nothingHelp')} />
            </span>
          )
        }
      />
    </div>
  );
}

export function GeneratedBody(props: GeneratedBodyProps) {
  const { host, target, generated, maker, code, onChoice, icon, render, preview } = props;
  if (generated.load.kind === 'loading') {
    // The editor's own list draws at once; only a result has to wait.
    return preview === undefined ? <GeneratedSkeleton /> : preview.render(NO_GENERATED);
  }
  const reply = generated.load.reply;
  const choice = effectiveChoice(reply, { preview: preview !== undefined }, props.choice);
  const shown = resultOf(reply, choice);
  const canBuild = reply.buildable && generated.build !== undefined;
  const actions = (
    <GeneratedActions
      host={host}
      reply={reply}
      generated={generated}
      target={target}
      maker={maker}
      previewTag={preview?.tag}
      choice={choice}
      onChoice={onChoice}
      buildFirst={choice === undefined}
    />
  );
  if (shown === undefined) {
    if (generated.building) {
      return (
        <>
          {actions}
          <GeneratedSkeleton />
        </>
      );
    }
    if (choice === 'preview' && preview !== undefined) {
      return (
        <>
          {actions}
          {preview.render(reply)}
        </>
      );
    }
    // With a build possible, it is the next step (the blue button); without one this is the only empty state.
    if (!canBuild) {
      return <NothingYet host={host} reply={reply} icon={icon} />;
    }
    return actions;
  }
  return (
    <>
      {actions}
      {code ? (
        <CodeBlock
          text={rawText(shown)}
          language={target === 'robots' ? 'robots' : 'html'}
          className="seo-preview seo-generated-text"
          label={shown.files[0]?.path ?? ''}
        />
      ) : (
        render(shown, reply)
      )}
    </>
  );
}
