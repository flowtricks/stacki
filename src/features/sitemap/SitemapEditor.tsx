// The sitemap editor (Settings > Sitemap). One line says what makes the sitemap (its icon and name) and how many
// pages it lists, with everything else in its one tip; `{}`, "View file" (for a sitemap made by code: its files
// exactly as the build wrote them) and a `⋯` of quiet tools end it. For a sitemap made by
// code, the line under it holds the pill saying what is shown (switching versions where there are several) and the
// one build button (generatedHeader.tsx). Below them, the pages.
//
//   - A plain XML file in public/: its pages with a switch each, and its other addresses.
//   - An integration (@astrojs/sitemap): the pages worked out from the project (Preview, or Approximate when
//     its own code changes the list), switchable where the setup allows; a build or the last build can be
//     shown instead.
//   - Made by code (an endpoint, EmDash, another integration): what it produces, from the running preview, a
//     build, or the last build, read only, with its text one `{}` away and its code one click away.
import { useMemo, useState } from 'react';
import type { ScanPage } from '../../../shared/properties/projectScan';
import type { IntegrationView, SitemapState } from '../../../shared/properties/seo/seoContract';
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { EmptyState } from '../../ui/EmptyState';
import { GeneratedBody } from '../../ui/seo/GeneratedBody';
import { effectiveChoice, resultOf, type OriginTag, type ResultChoice } from '../../ui/seo/generatedChoice';
import { generatedHeader } from '../../ui/seo/generatedHeader';
import { useNow } from '../../ui/seo/GeneratedPill';
import { SeoCodeView } from '../../ui/seo/SeoCodeView';
import { SourceIcon } from '../../ui/seo/SourceIcon';
import { notesDetails, SeoSkeleton, SeoStatus, SeoUnavailable } from '../../ui/seo/SeoFrame';
import { madeByText, statusText } from '../../ui/seo/seoText';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { useGenerated } from '../../ui/seo/useGenerated';
import { useSeoEditor } from '../../ui/seo/useSeoEditor';
import { GeneratedSitemap } from './GeneratedSitemap';
import { pageFacts } from './sitemapFacts';
import { ResultSitemap } from './ResultSitemap';
import type { SitemapContext } from './sitemapChanges';
import { listedCount, previewItems, resultItems } from './sitemapRows';
import { SitemapIcon, SitemapStart } from './SitemapStart';
import { SitemapFileView, ViewFileToggle } from './SitemapFileView';
import { StaticSitemap } from './StaticSitemap';
import './sitemap.css';

function previewTag(translate: Translator, view: IntegrationView): OriginTag {
  return view.accuracy === 'exact'
    ? { kind: 'preview', label: translate('seo.generated.preview'), tip: translate('seo.generated.previewHelp'), tone: 'plain' }
    : { kind: 'approximate', label: translate('seo.generated.approximate'), tip: translate('seo.generated.approximateHelp'), tone: 'warn' };
}

/** What a build is held against: the files the description rests on, and the pages. */
function fingerprintOf(state: SitemapState): string {
  return [state.revision, ...state.pages.map((page) => page.path)].join('\n');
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

/** The Pages panel's pages, from a host that has them (Desktop's scan), and how to show one of them there. */
export interface SitemapPagesLink {
  readonly scan: readonly ScanPage[];
  readonly open: ((page: ScanPage) => void) | undefined;
}

const NO_PAGES: SitemapPagesLink = { scan: [], open: undefined };

export default function SitemapEditor({ host, pages = NO_PAGES }: { readonly host: SeoHost; readonly pages?: SitemapPagesLink }) {
  const translate = useTranslate();
  const format = useFormat();
  const editor = useSeoEditor(host, 'sitemap');
  const code = useCodeToggle();
  const view = editor.load.kind === 'ready' ? editor.load.state.view : undefined;
  const madeByCode = view?.kind === 'integration' || view?.kind === 'generated';
  const fingerprint = editor.load.kind === 'ready' ? fingerprintOf(editor.load.state) : '';
  const generated = useGenerated(host, 'sitemap', { madeByCode, fingerprint });
  const [picked, setPicked] = useState<ResultChoice | undefined>(undefined);
  const [viewing, setViewing] = useState(false);
  const nowMs = useNow();
  const seoPages = editor.load.kind === 'ready' ? editor.load.state.pages : undefined;
  const facts = useMemo(() => pageFacts(translate, { pages: seoPages ?? [], scan: pages.scan }), [translate, seoPages, pages.scan]);
  if (editor.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (editor.load.kind === 'failed') {
    return <SeoUnavailable icon={<SitemapIcon size={18} />} reason={editor.load.reason} onRetry={editor.reload} />;
  }
  const state = editor.load.state;
  const context: SitemapContext = { host, editor, state, pages: { facts, open: pages.open } };
  const reply = generated.load.kind === 'ready' ? generated.load.reply : undefined;
  const integration = state.view.kind === 'integration' ? state.view : undefined;
  const preview = integration === undefined ? undefined : previewTag(translate, integration);
  const choice =
    madeByCode && reply !== undefined
      ? effectiveChoice(reply, { preview: integration !== undefined }, picked)
      : integration === undefined
        ? undefined
        : 'preview';
  const shown = reply === undefined ? undefined : resultOf(reply, choice);
  const header = madeByCode
    ? generatedHeader({ translate, format, nowMs, host, target: 'sitemap', generated, reply, maker: makerFile(state), preview, choice, onChoice: setPicked })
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
  // `{}` shows the source the controls change. A result's own files are "View file", exactly as the build wrote them.
  const toggle =
    shown === undefined && codeAllowed && state.view.kind !== 'generated'
      ? { on: code.on, toggle: code.toggle, show: translate('seo.code.show'), hide: translate('seo.code.hide') }
      : undefined;
  const sourceView = code.on && shown === undefined && codeAllowed && state.view.kind !== 'generated';
  const fileView = madeByCode && viewing;
  const viewFile = madeByCode ? <ViewFileToggle on={viewing} onToggle={() => setViewing(!viewing)} /> : undefined;
  return (
    <div className="seo sitemap-editor" data-seo-editor="sitemap" aria-busy={editor.busy || generated.refreshing}>
      <SeoStatus
        sentence={count === undefined ? made : translate('seo.sitemap.status', { made, count })}
        icon={source === undefined ? undefined : <SourceIcon source={source} />}
        details={details}
        warn={notes.warn}
        state={header?.state}
        step={header?.step}
        menu={
          viewFile === undefined ? (
            header?.menu
          ) : (
            <>
              {viewFile}
              {header?.menu}
            </>
          )
        }
        code={fileView ? undefined : toggle}
      />
      {fileView ? (
        <SitemapFileView reply={reply} shown={shown} generated={generated} />
      ) : sourceView ? (
        <SeoCodeView host={host} editor={editor} state={state} onDirtyChange={code.onDirtyChange} />
      ) : madeByCode ? (
        <GeneratedBody
          host={host}
          target="sitemap"
          generated={generated}
          code={code.on}
          choice={picked}
          icon={<SitemapIcon size={18} />}
          render={(result) => <ResultSitemap context={context} result={result} />}
          preview={integration === undefined ? undefined : { render: (current) => <GeneratedSitemap context={context} view={integration} reply={current} /> }}
        />
      ) : (
        <Body context={context} />
      )}
    </div>
  );
}
