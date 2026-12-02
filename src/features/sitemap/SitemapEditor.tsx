// The sitemap editor (Settings > Sitemap). One line says how the site makes its sitemap and how many pages it
// lists, with everything else in its one tip and a quiet tag for where the list came from. Below it, the pages.
//
//   - A plain XML file in public/: its pages with a switch each, and its other addresses.
//   - An integration (@astrojs/sitemap): the pages worked out from the project (Preview, or Approximate when
//     its own code changes the list), switchable where the setup allows; a build or the last build can be
//     shown instead.
//   - Made by code (an endpoint, EmDash, another integration): what it produces, from the running preview, a
//     build, or the last build, read only, with its text one `{}` away and its code one click away.
import { useState } from 'react';
import type { IntegrationView, SitemapState } from '../../../shared/properties/seo/seoContract';
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { EmptyState } from '../../ui/EmptyState';
import { RefreshButton } from '../../ui/seo/GeneratedActions';
import { GeneratedBody } from '../../ui/seo/GeneratedBody';
import { choicesOf, effectiveChoice, originTag, resultOf, type OriginTag, type ResultChoice } from '../../ui/seo/generatedChoice';
import { SeoCodeView } from '../../ui/seo/SeoCodeView';
import { notesDetails, SeoSkeleton, SeoStatus, SeoUnavailable } from '../../ui/seo/SeoFrame';
import { madeByText, statusText } from '../../ui/seo/seoText';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { useGenerated } from '../../ui/seo/useGenerated';
import { useSeoEditor } from '../../ui/seo/useSeoEditor';
import { GeneratedSitemap } from './GeneratedSitemap';
import { ResultSitemap } from './ResultSitemap';
import type { SitemapContext } from './sitemapChanges';
import { listedCount, previewItems, resultItems } from './sitemapRows';
import { SitemapIcon, SitemapStart } from './SitemapStart';
import { StaticSitemap } from './StaticSitemap';
import './sitemap.css';

function previewTag(translate: Translator, view: IntegrationView): OriginTag {
  return view.accuracy === 'exact'
    ? { label: translate('seo.generated.preview'), tip: translate('seo.generated.previewHelp'), tone: 'plain' }
    : { label: translate('seo.generated.approximate'), tip: translate('seo.generated.approximateHelp'), tone: 'warn' };
}

// What code decides about an integration's list, said once in the status tip instead of a badge each.
function integrationCaveats(translate: Translator, view: IntegrationView): readonly string[] {
  return [
    view.exclude === 'custom' ? translate('seo.sitemap.byCodeHelp') : '',
    view.custom.length > 0 ? translate('seo.sitemap.customHelp', { names: view.custom.join(', ') }) : '',
    view.extra === 'code' ? translate('seo.sitemap.extraByCode') : '',
  ];
}

/** How many pages the shown list holds, for the status line; undefined when it is not known. */
function pagesShown(translate: Translator, state: SitemapState, reply: GeneratedReply | undefined, choice: ResultChoice | undefined): number | undefined {
  const view = state.view;
  if (view.kind === 'file') {
    return view.root === 'urlset' ? view.total : undefined;
  }
  const result = reply === undefined ? undefined : resultOf(reply, choice);
  if (result !== undefined) {
    return resultItems(result).total;
  }
  if (view.kind === 'integration' && view.exclude !== 'custom') {
    const routes = reply?.routes ?? [];
    return listedCount(previewItems(translate, { view, site: state.site, routes, noindex: new Set(), built: [] }));
  }
  return undefined;
}

function Body({ context }: { readonly context: SitemapContext }) {
  const translate = useTranslate();
  const view = context.state.view;
  switch (view.kind) {
    case 'file':
      return <StaticSitemap context={context} view={view} />;
    case 'unreadable':
      return <EmptyState icon={<SitemapIcon size={18} />} title={translate('seo.error.unreadable')} />;
    case 'none':
      return <SitemapStart context={context} />;
    case 'integration':
    case 'generated':
      // Drawn by the generated body, which has the result.
      return undefined;
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

/** The project file that makes the sitemap, for Open the code. */
function makerFile(state: SitemapState): string | undefined {
  const source = state.sources.find((each) => each.kind === 'endpoint' || each.kind === 'integration');
  return source?.file;
}

export default function SitemapEditor({ host }: { readonly host: SeoHost }) {
  const translate = useTranslate();
  const format = useFormat();
  const editor = useSeoEditor(host, 'sitemap');
  const code = useCodeToggle();
  const view = editor.load.kind === 'ready' ? editor.load.state.view : undefined;
  const madeByCode = view?.kind === 'integration' || view?.kind === 'generated';
  const generated = useGenerated(host, 'sitemap', { madeByCode });
  const [picked, setPicked] = useState<ResultChoice | undefined>(undefined);
  if (editor.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (editor.load.kind === 'failed') {
    return <SeoUnavailable icon={<SitemapIcon size={18} />} reason={editor.load.reason} onRetry={editor.reload} />;
  }
  const state = editor.load.state;
  const context: SitemapContext = { host, editor, state };
  const reply = generated.load.kind === 'ready' ? generated.load.reply : undefined;
  const integration = state.view.kind === 'integration' ? state.view : undefined;
  const choice =
    madeByCode && reply !== undefined
      ? effectiveChoice(reply, { preview: integration !== undefined }, picked)
      : integration === undefined
        ? undefined
        : 'preview';
  const shown = reply === undefined ? undefined : resultOf(reply, choice);
  // With a choice of results, the picker below names the one shown; the tag would say it twice.
  const picking = reply !== undefined && madeByCode && choicesOf(reply, { preview: integration !== undefined }).length > 1;
  const tag = picking
    ? undefined
    : shown !== undefined
      ? originTag(translate, format, shown, 'sitemap')
      : integration !== undefined
        ? previewTag(translate, integration)
        : undefined;
  const source = state.sources[0];
  const notes = notesDetails(translate, state.notes);
  const count = pagesShown(translate, state, reply, choice);
  const made = statusText(translate, source);
  const details = [
    translate('seo.sitemap.help'),
    source?.kind === 'endpoint' ? madeByText(translate, source) : '',
    ...(integration === undefined ? [] : integrationCaveats(translate, integration)),
    ...notes.lines,
    host.write ? '' : translate('seo.readOnlyHelp'),
  ];
  const codeAllowed = host.code && state.codeFiles.length > 0;
  // `{}` shows the text of what is shown: a result's file, or the source the controls change.
  const toggle =
    shown !== undefined
      ? { on: code.on, toggle: code.toggle, show: translate('seo.generated.showText'), hide: translate('seo.generated.hideText') }
      : codeAllowed && state.view.kind !== 'generated'
        ? { on: code.on, toggle: code.toggle, show: translate('seo.code.show'), hide: translate('seo.code.hide') }
        : undefined;
  const sourceView = code.on && shown === undefined && codeAllowed && state.view.kind !== 'generated';
  return (
    <div className="seo sitemap-editor" data-seo-editor="sitemap" aria-busy={editor.busy || generated.refreshing}>
      <SeoStatus
        sentence={count === undefined ? made : translate('seo.sitemap.status', { made, count })}
        details={details}
        warn={notes.warn}
        tag={tag}
        tools={madeByCode ? <RefreshButton generated={generated} reply={reply} /> : undefined}
        code={toggle}
      />
      {sourceView ? (
        <SeoCodeView host={host} editor={editor} state={state} onDirtyChange={code.onDirtyChange} />
      ) : madeByCode ? (
        <GeneratedBody
          host={host}
          target="sitemap"
          generated={generated}
          maker={makerFile(state)}
          code={code.on}
          choice={picked}
          onChoice={setPicked}
          icon={<SitemapIcon size={18} />}
          render={(result) => <ResultSitemap base={state.base} result={result} />}
          preview={
            integration === undefined
              ? undefined
              : { tag: previewTag(translate, integration), render: (current) => <GeneratedSitemap context={context} view={integration} reply={current} /> }
          }
        />
      ) : (
        <Body context={context} />
      )}
    </div>
  );
}
