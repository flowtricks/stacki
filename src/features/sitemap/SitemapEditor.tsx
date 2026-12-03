// The Sitemap panel (Settings > Sitemap): status, pages and a few actions; everything else is one step away in a
// dialog or the `⋯` menu.
//
//   - The header (SitemapHeader.tsx): where the sitemap comes from, as a chip whose tip says the rest, `{}` and `⋯`;
//     under it, once a real sitemap is shown, how far it can be trusted, its count and age, and a blue Rebuild.
//   - The body: the pages of the real sitemap (ResultSitemap.tsx for one made by code, StaticSitemap.tsx for a
//     file in public/), or, with no real sitemap yet, one card that says so and offers to build it
//     (SitemapEmpty.tsx). A list worked out from the project's files is never shown as the sitemap (sitemapStatus.ts).
//   - Dialogs: Sitemap settings (which pages, other addresses, change frequency and priority) for an integration,
//     and View sitemap.xml with the real file, highlighted.
//
// What Rebuild runs, how a build is kept and when it is out of date (useGenerated.ts), the set-in-code handling and
// the code view (`{}`, SeoCodeView) are as before; only what is drawn changed.
import { useMemo, useState } from 'react';
import type { ScanPage } from '../../../shared/properties/projectScan';
import type { GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import type { SeoSource, SitemapState } from '../../../shared/properties/seo/seoContract';
import type { Formatters } from '../../../shared/core/i18n/format';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { copyText } from '../../ui/copyText';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import { FileIcon, GearIcon, LinkIcon, RobotsIcon } from '../../ui/Icons';
import type { MenuEntry } from '../../ui/Menu';
import { GeneratedSkeleton } from '../../ui/seo/GeneratedBody';
import { generatedMenuEntries } from '../../ui/seo/GeneratedMenu';
import { useNow } from '../../ui/seo/GeneratedPill';
import { SeoCodeView } from '../../ui/seo/SeoCodeView';
import { notesDetails, SeoSkeleton, SeoUnavailable } from '../../ui/seo/SeoFrame';
import { SourceIcon } from '../../ui/seo/SourceIcon';
import { madeByText } from '../../ui/seo/seoText';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { useGenerated, type GeneratedView } from '../../ui/seo/useGenerated';
import { useSeoEditor } from '../../ui/seo/useSeoEditor';
import type { RowNames } from './PageRows';
import { ResultSitemap } from './ResultSitemap';
import type { SitemapContext } from './sitemapChanges';
import { SitemapEmpty } from './SitemapEmpty';
import { pageFacts } from './sitemapFacts';
import { SitemapFileDialog } from './SitemapFileView';
import { SitemapHeader, type SitemapFacts, type SitemapSourceChip } from './SitemapHeader';
import { resultItems } from './sitemapRows';
import { hasSettings, SitemapSettingsDialog } from './SitemapSettings';
import { SitemapIcon, SitemapStart } from './SitemapStart';
import { sitemapStatus, type SitemapStatus, type SitemapVersion } from './sitemapStatus';
import { StaticSitemap } from './StaticSitemap';
import './sitemap.css';

const NAMES_KEY = 'stacki.sitemap.names';
/** Under a minute, a build is "just now": the language's own "now" reads as a clock, not as an age. */
const JUST_NOW_MS = 60_000;

/** What a build is held against: the files the description rests on, and the pages. */
function fingerprintOf(state: SitemapState): string {
  return [state.revision, ...state.pages.map((page) => page.path)].join('\n');
}

// What code decides about an integration's list, said once in the source chip's tip instead of a badge each.
function integrationCaveats(translate: Translator, state: SitemapState): readonly string[] {
  const view = state.view;
  if (view.kind !== 'integration') {
    return [];
  }
  return [
    view.exclude === 'custom' ? translate('seo.sitemap.byCodeHelp') : '',
    view.custom.length > 0 ? translate('seo.sitemap.customHelp', { names: view.custom.join(', ') }) : '',
    view.extra === 'code' ? translate('seo.sitemap.extraByCode') : '',
  ];
}

/** The chip's words: the integration's or script's name, "Your code", EmDash, or the file. */
function sourceLabel(translate: Translator, source: SeoSource): string {
  switch (source.kind) {
    case 'integration':
    case 'build-script':
      return source.name;
    case 'endpoint':
      return translate('sitemapPanel.source.code');
    case 'emdash':
      return translate('sitemapPanel.source.emdash');
    case 'public-file':
    case 'redirect':
      return source.file ?? translate('sitemapPanel.source.file');
    default: {
      const exhaustive: never = source.kind;
      return exhaustive;
    }
  }
}

function sourceChip(translate: Translator, state: SitemapState, host: SeoHost): SitemapSourceChip | undefined {
  const source = state.sources[0];
  if (source === undefined) {
    return undefined;
  }
  const notes = notesDetails(translate, state.notes);
  const tip = [madeByText(translate, source), ...integrationCaveats(translate, state), ...notes.lines, host.write ? '' : translate('seo.readOnlyHelp')]
    .filter((line) => line.length > 0)
    .join(' ');
  return { label: sourceLabel(translate, source), icon: <SourceIcon source={source} />, tip, warn: notes.warn };
}

/** "22 pages · 4 hours ago": the count, and for a build its age. */
function factsText(input: {
  readonly translate: Translator;
  readonly format: Pick<Formatters, 'formatRelativeTime'>;
  readonly nowMs: number;
  readonly result: GeneratedResult;
}): string {
  const { translate, result, nowMs } = input;
  const parts = [translate('seo.sitemap.pageCount', { count: resultItems(result).total })];
  if (result.origin === 'built') {
    const madeAtMs = result.madeAtMs;
    parts.push(
      madeAtMs === undefined || nowMs - madeAtMs < JUST_NOW_MS ? translate('sitemapPanel.facts.justNow') : input.format.formatRelativeTime(madeAtMs, nowMs),
    );
  }
  if (result.origin === 'last-build' && result.madeAtMs !== undefined) {
    parts.push(input.format.formatRelativeTime(result.madeAtMs, nowMs));
  }
  return parts.join(' · ');
}

/** The address the sitemap is served at, when the site's address is known. */
function publicAddress(state: SitemapState, result: GeneratedResult | undefined): string | undefined {
  if (state.view.kind === 'integration' && state.view.address !== undefined) {
    return state.view.address;
  }
  const site = state.site;
  const path = result?.files[0]?.path ?? (state.view.kind === 'file' ? state.view.file.replace(/^public\//, '/') : undefined);
  if (site === undefined || path === undefined) {
    return undefined;
  }
  try {
    return new URL(path, site).href;
  } catch {
    return undefined;
  }
}

function rememberedNames(project: string): RowNames {
  try {
    return window.localStorage.getItem(`${NAMES_KEY}:${project}`) === 'paths' ? 'paths' : 'titles';
  } catch {
    return 'titles';
  }
}

function rememberNames(project: string, names: RowNames): void {
  try {
    window.localStorage.setItem(`${NAMES_KEY}:${project}`, names);
  } catch {
    // A window without storage forgets the choice; the list still switches.
  }
}

type SitemapDialog = 'settings' | 'file';

interface MenuInput {
  readonly translate: Translator;
  readonly host: SeoHost;
  readonly state: SitemapState;
  readonly status: SitemapStatus | undefined;
  readonly generated: GeneratedView;
  readonly madeByCode: boolean;
  readonly titled: boolean;
  readonly names: RowNames;
  readonly settings: boolean;
  readonly onNames: (names: RowNames) => void;
  readonly onPick: (version: SitemapVersion) => void;
  readonly onDialog: (dialog: SitemapDialog) => void;
}

function versionEntries(input: MenuInput): readonly MenuEntry[] {
  const status = input.status;
  if (status?.kind !== 'shown' || status.versions.length < 2) {
    return [];
  }
  const { translate } = input;
  return [
    { kind: 'heading', id: 'showing', label: translate('seo.generated.showing') },
    ...status.versions.map((version): MenuEntry => ({
      kind: 'item',
      id: `version-${version}`,
      label: translate(version === 'result' ? 'sitemapPanel.version.result' : 'sitemapPanel.state.earlier'),
      checked: version === status.version,
      onSelect: () => input.onPick(version),
    })),
    { kind: 'divider', id: 'versions-end' },
  ];
}

/** Every tool of the `⋯`: versions, the file, the address, settings, names, refresh and the rest, robots.txt. */
function menuEntries(input: MenuInput): readonly MenuEntry[] {
  const { translate, host, state, status } = input;
  const entries: MenuEntry[] = [...versionEntries(input)];
  const shown = status?.kind === 'shown' ? status.result : undefined;
  if (shown !== undefined) {
    entries.push({
      kind: 'item',
      id: 'file',
      icon: <FileIcon size={14} />,
      label: translate('sitemapPanel.menu.file'),
      tooltip: translate('sitemapPanel.menu.fileHelp'),
      onSelect: () => input.onDialog('file'),
    });
  }
  const address = publicAddress(state, shown);
  if (address !== undefined && (shown !== undefined || state.view.kind === 'file')) {
    entries.push({
      kind: 'item',
      id: 'copy-address',
      icon: <LinkIcon size={14} />,
      label: translate('sitemapPanel.menu.copy'),
      tooltip: address,
      onSelect: () => {
        void copyText(address).then((answer) => {
          if (answer === 'failed') {
            reportErrorToast(translate('seo.sitemap.copyFailed'));
          }
        });
      },
    });
  }
  if (input.settings) {
    entries.push({
      kind: 'item',
      id: 'settings',
      icon: <GearIcon size={14} />,
      label: translate('sitemapPanel.menu.settings'),
      tooltip: translate('sitemapPanel.help.settings'),
      onSelect: () => input.onDialog('settings'),
    });
  }
  if (input.titled) {
    entries.push({
      kind: 'toggle',
      id: 'paths',
      label: translate('sitemapPanel.menu.paths'),
      info: translate('sitemapPanel.help.paths'),
      on: input.names === 'paths',
      onChange: (on) => input.onNames(on ? 'paths' : 'titles'),
    });
  }
  if (input.madeByCode) {
    const maker = state.sources.find((source) => source.kind === 'endpoint' || source.kind === 'integration')?.file;
    const reply = input.generated.load.kind === 'ready' ? input.generated.load.reply : undefined;
    entries.push({ kind: 'divider', id: 'tools' }, ...generatedMenuEntries(translate, { host, reply, generated: input.generated, maker }));
  }
  const openRobots = host.openRobotsSettings;
  if (openRobots !== undefined) {
    entries.push({
      kind: 'item',
      id: 'robots',
      icon: <RobotsIcon size={14} />,
      label: translate('sitemapPanel.menu.robots'),
      tooltip: translate('sitemapPanel.help.robots'),
      onSelect: openRobots,
    });
  }
  return entries;
}

/** The Pages panel's pages, from a host that has them (Desktop's scan), and how to show one of them there. */
export interface SitemapPagesLink {
  readonly scan: readonly ScanPage[];
  readonly open: ((page: ScanPage) => void) | undefined;
}

const NO_PAGES: SitemapPagesLink = { scan: [], open: undefined };

function PlainBody({ context, names }: { readonly context: SitemapContext; readonly names: RowNames }) {
  const translate = useTranslate();
  const view = context.state.view;
  switch (view.kind) {
    case 'file':
      return <StaticSitemap context={context} view={view} names={names} />;
    case 'unreadable':
      return <EmptyState icon={<SitemapIcon size={18} />} title={translate('seo.error.unreadable')} />;
    case 'none':
      return <SitemapStart context={context} />;
    case 'integration':
    case 'generated':
      // Drawn from the generated status, which has the real result.
      return undefined;
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

function GeneratedBody({
  context,
  status,
  generated,
  names,
}: {
  readonly context: SitemapContext;
  readonly status: SitemapStatus;
  readonly generated: GeneratedView;
  readonly names: RowNames;
}) {
  switch (status.kind) {
    case 'reading':
      return <GeneratedSkeleton />;
    case 'empty':
      return (
        <SitemapEmpty
          next={status.next}
          building={status.building}
          failure={generated.failure}
          onBuild={generated.build}
          onStart={context.host.preview?.start}
        />
      );
    case 'shown':
      return <ResultSitemap context={context} result={status.result} names={names} />;
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

export default function SitemapEditor({ host, pages = NO_PAGES }: { readonly host: SeoHost; readonly pages?: SitemapPagesLink }) {
  const translate = useTranslate();
  const format = useFormat();
  const editor = useSeoEditor(host, 'sitemap');
  const code = useCodeToggle();
  const view = editor.load.kind === 'ready' ? editor.load.state.view : undefined;
  const madeByCode = view?.kind === 'integration' || view?.kind === 'generated';
  const fingerprint = editor.load.kind === 'ready' ? fingerprintOf(editor.load.state) : '';
  const generated = useGenerated(host, 'sitemap', { madeByCode, fingerprint });
  const [picked, setPicked] = useState<SitemapVersion | undefined>(undefined);
  const [dialog, setDialog] = useState<SitemapDialog | undefined>(undefined);
  const [names, setNames] = useState<RowNames>(() => rememberedNames(host.project));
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
  const status = madeByCode
    ? sitemapStatus({
        load: generated.load,
        building: generated.building,
        built: generated.built,
        hostBuilds: generated.build !== undefined,
        hostStarts: host.preview?.start !== undefined,
        picked,
      })
    : undefined;
  const reply = generated.load.kind === 'ready' ? generated.load.reply : undefined;
  const integration = state.view.kind === 'integration' ? state.view : undefined;
  const settings = integration !== undefined && reply !== undefined && hasSettings(context, integration);
  const codeAllowed = host.code && state.codeFiles.length > 0 && state.view.kind !== 'generated';
  const switchNames = (next: RowNames): void => {
    setNames(next);
    rememberNames(host.project, next);
  };
  const menu = menuEntries({
    translate,
    host,
    state,
    status,
    generated,
    madeByCode,
    titled: facts.byPath.size > 0 && (status?.kind === 'shown' || state.view.kind === 'file'),
    names,
    settings,
    onNames: switchNames,
    onPick: setPicked,
    onDialog: setDialog,
  });
  const headerFacts: SitemapFacts | undefined =
    status?.kind === 'shown'
      ? {
          freshness: status.freshness,
          text: factsText({ translate, format, nowMs, result: status.result }),
          rebuild: status.rebuild,
          onRebuild: generated.build,
          failure: generated.failure,
        }
      : state.view.kind === 'file' && state.view.root === 'urlset'
        ? {
            freshness: undefined,
            text: translate('seo.sitemap.pageCount', { count: state.view.total }),
            rebuild: 'none',
            onRebuild: undefined,
            failure: undefined,
          }
        : undefined;
  const shownResult = status?.kind === 'shown' ? status.result : undefined;
  return (
    <div className="seo sitemap-editor" data-seo-editor="sitemap" aria-busy={editor.busy || generated.refreshing}>
      <SitemapHeader
        source={sourceChip(translate, state, host)}
        code={codeAllowed ? { on: code.on, toggle: code.toggle } : undefined}
        menu={menu}
        facts={code.on && codeAllowed ? undefined : headerFacts}
      />
      {code.on && codeAllowed ? (
        <SeoCodeView host={host} editor={editor} state={state} onDirtyChange={code.onDirtyChange} />
      ) : status === undefined ? (
        <PlainBody context={context} names={names} />
      ) : (
        <GeneratedBody context={context} status={status} generated={generated} names={names} />
      )}
      {dialog === 'settings' && integration !== undefined && reply !== undefined && (
        <SitemapSettingsDialog context={context} view={integration} reply={reply} onClose={() => setDialog(undefined)} />
      )}
      {dialog === 'file' && shownResult !== undefined && (
        <SitemapFileDialog result={shownResult} generated={generated} onOpenFile={undefined} onClose={() => setDialog(undefined)} />
      )}
    </div>
  );
}
