// The robots.txt editor (Settings > Robots.txt). The header names the file the editor reads and writes
// (public/robots.txt, src/pages/robots.txt.ts, astro.config.mjs), opened in the code window by a click. A plain
// file, or a route in the shape Stacki can rewrite exactly (electron/project/seo/robotsRoute.ts), gets plain
// controls and its source one `{}` away; a change to the route is reviewed first (the exact lines of that one
// file) and needs code permission. Any other file made by code is shown as what it produces, every value plain
// words (from the running preview, worked out from settings, a build, or the last build), its text one `{}` away
// and its code in the `⋯` (generatedHeader.tsx). A change that would newly shut a search engine out, or take
// written path rules with it, is confirmed first. The controls lead with a one-line summary and presets, and end
// with a preview of the exact file they write (RobotsOverview.tsx).
import { useMemo, useState } from 'react';
import type { RobotsReadOnly, RobotsState, RobotsView, SeoPlanned } from '../../../shared/properties/seo/seoContract';
import { newlyBlockedSearchEngines } from '../../../shared/properties/seo/robots/robotsAccess';
import { outlineRobots, parseRobots, printRobots } from '../../../shared/properties/seo/robots/robotsDocument';
import { applyRobotsEdit, type AccessChoice, type RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import InfoHint from '../../ui/InfoHint';
import TipAnchor from '../../ui/TipAnchor';
import { SearchIcon } from '../../ui/Icons';
import { SeoCodeView } from '../../ui/seo/SeoCodeView';
import { GeneratedBody } from '../../ui/seo/GeneratedBody';
import { effectiveChoice, resultOf, type ResultChoice } from '../../ui/seo/generatedChoice';
import { generatedHeader } from '../../ui/seo/generatedHeader';
import { useNow } from '../../ui/seo/GeneratedPill';
import { notesDetails, SeoChip, SeoSkeleton, SeoStatus, SeoUnavailable } from '../../ui/seo/SeoFrame';
import { statusText } from '../../ui/seo/seoText';
import { reportErrorToast } from '../../ui/errorNotices';
import type { ChipFile } from '../../ui/FileChip';
import { SEO_ERROR_KEYS } from '../../ui/seo/seoText';
import { useGenerated, type GeneratedView } from '../../ui/seo/useGenerated';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { useSeoEditor, type SeoEditor } from '../../ui/seo/useSeoEditor';
import { SourceIcon } from '../../ui/seo/SourceIcon';
import { CrawlerAccess } from './CrawlerAccess';
import { pagePaths, pathChoices, removesPathRules } from './robotsModel';
import { RobotsPreview, RobotsSummary } from './RobotsOverview';
import { RobotsReviewDialog } from './RobotsReview';
import { RobotsRules } from './RobotsRules';
import { RobotsSitemaps } from './RobotsSitemaps';
import './robots.css';

type Translate = ReturnType<typeof useTranslate>;

// One question at most for one change: true when it shuts no search engine out and takes no written rules, or
// the person says that is what they mean. `replacing` names whose path rules the change would take with it.
async function confirmChange(translate: Translate, change: { readonly before: string; readonly after: string; readonly replacing?: string }): Promise<boolean> {
  const names = newlyBlockedSearchEngines(parseRobots(change.before), parseRobots(change.after));
  const replaced = change.replacing === undefined ? undefined : translate('seo.robots.replace.body', { name: change.replacing });
  if (names.length === 0 && replaced === undefined) {
    return true;
  }
  const blocks = names.length > 0;
  const answer = await confirmDialog({
    title: translate(blocks ? 'seo.robots.block.title' : 'seo.robots.replace.title'),
    body: [blocks ? translate('seo.robots.block.body', { names: names.join(', ') }) : undefined, replaced].filter((line) => line !== undefined).join(' '),
    confirmLabel: translate(blocks ? 'seo.robots.block.confirm' : 'seo.robots.replace.confirm'),
    cancelLabel: translate('seo.cancel'),
    danger: true,
  });
  return answer === true;
}

function Controls({
  host,
  editor,
  state,
  view,
}: {
  readonly host: SeoHost;
  readonly editor: SeoEditor<RobotsState>;
  readonly state: RobotsState;
  readonly view: Extract<RobotsView, { readonly kind: 'file' }>;
}) {
  const translate = useTranslate();
  const text = view.text;
  const document = useMemo(() => parseRobots(text), [text]);
  const outline = useMemo(() => outlineRobots(document), [document]);
  const paths = useMemo(() => pathChoices(state.pages), [state.pages]);
  const pages = useMemo(() => pagePaths(state.pages), [state.pages]);
  const [review, setReview] = useState<
    { readonly planned: SeoPlanned; readonly change: RobotsEdit; readonly after: string; readonly saving: boolean } | undefined
  >(undefined);

  const write = (change: RobotsEdit, after: string): Promise<boolean> =>
    editor.run(
      (current) => host.change({ target: 'robots', revision: current.revision, file: undefined, edit: change, dryRun: false }),
      (current) => (current.view.kind === 'file' ? { ...current, view: { ...current.view, text: after } } : current),
    );
  const edit = async (change: RobotsEdit, replacing?: string): Promise<void> => {
    const next = applyRobotsEdit(document, change);
    if (!next.ok) {
      editor.reload();
      return;
    }
    const after = printRobots(next.value);
    if (after === text || !(await confirmChange(translate, { before: text, after, ...(replacing === undefined ? {} : { replacing }) }))) {
      return;
    }
    if (view.editing === 'plain') {
      await write(change, after);
      return;
    }
    // A route is code: the host works out the exact lines it would write and checks the route still makes this
    // file, and the person sees them before anything is written.
    const planned = await host.change({ target: 'robots', revision: state.revision, file: undefined, edit: change, dryRun: true });
    if (!planned.ok) {
      reportErrorToast(translate(SEO_ERROR_KEYS[planned.error.code]));
      editor.reload();
      return;
    }
    const shown = planned.value.planned;
    if (shown === undefined) {
      editor.reload();
      return;
    }
    setReview({ planned: shown, change, after, saving: false });
  };
  const choose = (agents: readonly string[], access: AccessChoice, name: string): Promise<void> =>
    edit({ op: 'access', agents, access }, removesPathRules(outline, agents, access) ? name : undefined);
  const readOnly = robotsReadOnly(host, view);
  return (
    <>
      <RobotsSummary outline={outline} />
      <CrawlerAccess outline={outline} readOnly={readOnly} onChoose={(agents, access, name) => void choose(agents, access, name)} />
      <RobotsRules outline={outline} paths={paths} pages={pages} readOnly={readOnly} onEdit={(change) => void edit(change)} />
      <RobotsSitemaps
        outline={outline}
        detection={state.sitemap}
        readOnly={readOnly}
        onEdit={(change) => void edit(change)}
        onOpenSitemap={host.openSitemapSettings}
        onOpenSite={host.openSiteSettings}
      />
      {outline.unreadable.length > 0 && (
        <div className="seo-chips">
          <SeoChip label={translate('seo.robots.unreadableLines', { count: outline.unreadable.length })} help={translate('seo.robots.group.othersHelp')} />
        </div>
      )}
      <RobotsPreview file="robots.txt" text={text} />
      {review !== undefined && (
        <RobotsReviewDialog
          planned={review.planned}
          saving={review.saving}
          onCancel={() => setReview(undefined)}
          onSave={async () => {
            setReview({ ...review, saving: true });
            const written = await write(review.change, review.after);
            setReview(written ? undefined : { ...review, saving: false });
            return written;
          }}
        />
      )}
    </>
  );
}

/** Whether the person sees words instead of controls: no permission to change the file, or a route without code permission. */
function robotsReadOnly(host: SeoHost, view: Extract<RobotsView, { readonly kind: 'file' }>): boolean {
  if (!host.write) {
    return true;
  }
  return view.editing === 'route' ? !host.code : false;
}

// A robots.txt that code makes, drawn as the controls draw a plain file, every value plain words.
function ReadOnlyRobots({ state, text }: { readonly state: RobotsState; readonly text: string }) {
  const translate = useTranslate();
  const outline = useMemo(() => outlineRobots(parseRobots(text)), [text]);
  const paths = useMemo(() => pathChoices(state.pages), [state.pages]);
  const pages = useMemo(() => pagePaths(state.pages), [state.pages]);
  const ignore = (): void => undefined;
  return (
    <div className="seo-generated-view" data-seo-generated-view>
      <RobotsSummary outline={outline} />
      <CrawlerAccess outline={outline} readOnly onChoose={ignore} />
      <RobotsRules outline={outline} paths={paths} pages={pages} readOnly onEdit={ignore} />
      <RobotsSitemaps outline={outline} detection={state.sitemap} readOnly onEdit={ignore} onOpenSitemap={undefined} onOpenSite={undefined} />
      {outline.unreadable.length > 0 && (
        <div className="seo-chips">
          <SeoChip label={translate('seo.robots.unreadableLines', { count: outline.unreadable.length })} help={translate('seo.robots.generated.linesHelp')} />
        </div>
      )}
    </div>
  );
}

function Body({ host, editor, state }: { readonly host: SeoHost; readonly editor: SeoEditor<RobotsState>; readonly state: RobotsState }) {
  const translate = useTranslate();
  const view = state.view;
  switch (view.kind) {
    case 'file':
      return <Controls host={host} editor={editor} state={state} view={view} />;
    case 'generated':
      // Drawn by GeneratedRobots, which has the result.
      return undefined;
    case 'unreadable':
      return <EmptyState icon={<SearchIcon size={18} />} title={translate('seo.error.unreadable')} />;
    case 'none':
      return (
        <EmptyState
          icon={<SearchIcon size={18} />}
          title={translate('seo.robots.none.title')}
          action={
            host.write && state.setups.includes('robots-file') ? (
              <TipAnchor text={translate('seo.robots.none.body')}>
                <button
                  type="button"
                  className="primary"
                  disabled={editor.busy}
                  onClick={() =>
                    void editor.run((current) => host.setUp({ target: 'robots', setup: 'robots-file', revision: current.revision, site: undefined }))
                  }
                >
                  {translate('seo.robots.create')}
                </button>
              </TipAnchor>
            ) : (
              <InfoHint text={translate('seo.robots.none.body')} />
            )
          }
        />
      );
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

function GeneratedRobots(props: {
  readonly host: SeoHost;
  readonly state: RobotsState;
  readonly generated: GeneratedView;
  readonly code: boolean;
  readonly choice: ResultChoice | undefined;
}) {
  const { host, state, generated, code, choice } = props;
  return (
    <GeneratedBody
      host={host}
      target="robots"
      generated={generated}
      code={code}
      choice={choice}
      icon={<SearchIcon size={18} />}
      render={(result) => <ReadOnlyRobots state={state} text={result.files[0]?.text ?? ''} />}
    />
  );
}

const READ_ONLY_TIPS: Readonly<Record<RobotsReadOnly, MessageKey>> = {
  'route-code': 'seo.file.readOnly.route',
  integration: 'seo.file.readOnly.integration',
  emdash: 'seo.file.readOnly.other',
  other: 'seo.file.readOnly.other',
};

/** The file the header names: the one a change is written to, or the code that makes what is shown. */
function headerFile(host: SeoHost, state: RobotsState, translate: Translate): ChipFile | undefined {
  const source = state.sources[0];
  const path = source?.kind === 'public-file' || source?.kind === 'endpoint' || source?.kind === 'integration' ? source.file : undefined;
  if (path === undefined) {
    return undefined;
  }
  const view = state.view;
  const line = view.kind === 'file' ? view.line : undefined;
  const openCode = host.openCode;
  const openFile = host.openFile;
  const onOpen = openCode !== undefined ? () => openCode(path, line) : openFile !== undefined ? () => openFile(path) : undefined;
  let tip: string;
  if (view.kind === 'generated') {
    tip = translate(READ_ONLY_TIPS[view.readOnly]);
  } else if (view.kind === 'file' && robotsReadOnly(host, view)) {
    tip = translate('seo.file.noPermission');
  } else {
    tip = translate('seo.file.writes');
  }
  return { path, tip, onOpen };
}

/** The project file that makes the robots.txt, for Open the code: an endpoint, or the config with the integration. */
function makerFile(state: RobotsState): string | undefined {
  const source = state.sources[0];
  return source?.kind === 'endpoint' || source?.kind === 'integration' ? source.file : undefined;
}

export default function RobotsEditor({ host }: { readonly host: SeoHost }) {
  const translate = useTranslate();
  const format = useFormat();
  const editor = useSeoEditor(host, 'robots');
  const code = useCodeToggle();
  const madeByCode = editor.load.kind === 'ready' && editor.load.state.view.kind === 'generated';
  // A build is out of date once the project's robots sources change.
  const fingerprint = editor.load.kind === 'ready' ? editor.load.state.revision : '';
  const generated = useGenerated(host, 'robots', { madeByCode, fingerprint });
  const [picked, setPicked] = useState<ResultChoice | undefined>(undefined);
  const nowMs = useNow();
  if (editor.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (editor.load.kind === 'failed') {
    return <SeoUnavailable icon={<SearchIcon size={18} />} reason={editor.load.reason} onRetry={editor.reload} />;
  }
  const state = editor.load.state;
  const codeAllowed = host.code && state.codeFiles.length > 0;
  const reply = generated.load.kind === 'ready' ? generated.load.reply : undefined;
  const choice = madeByCode && reply !== undefined ? effectiveChoice(reply, { preview: false }, picked) : undefined;
  const shown = reply === undefined ? undefined : resultOf(reply, choice);
  const header = madeByCode
    ? generatedHeader({
        translate,
        format,
        nowMs,
        host,
        target: 'robots',
        generated,
        reply,
        maker: makerFile(state),
        preview: undefined,
        choice,
        onChoice: setPicked,
      })
    : undefined;
  const notes = notesDetails(translate, state.notes);
  const source = state.sources[0];
  const details = [
    translate('seo.robots.help'),
    source?.kind === 'endpoint' ? translate('seo.made.endpoint', { file: source.file ?? '' }) : '',
    ...notes.lines,
    host.write ? '' : translate('seo.readOnlyHelp'),
  ];
  const toggle = madeByCode
    ? shown === undefined
      ? undefined
      : { on: code.on, toggle: code.toggle, show: translate('seo.generated.showText'), hide: translate('seo.generated.hideText') }
    : codeAllowed
      ? { on: code.on, toggle: code.toggle, show: translate('seo.code.show'), hide: translate('seo.code.hide') }
      : undefined;
  return (
    <div className="seo robots-editor" data-seo-editor="robots" aria-busy={editor.busy || generated.refreshing}>
      <SeoStatus
        sentence={statusText(translate, source)}
        details={details}
        warn={notes.warn}
        icon={source === undefined ? undefined : <SourceIcon source={source} />}
        state={header?.state}
        step={header?.step}
        menu={header?.menu}
        code={toggle}
        file={headerFile(host, state, translate)}
      />
      {madeByCode ? (
        <GeneratedRobots host={host} state={state} generated={generated} code={code.on} choice={picked} />
      ) : code.on && codeAllowed ? (
        <SeoCodeView
          host={host}
          editor={editor}
          state={state}
          onDirtyChange={code.onDirtyChange}
          confirmSave={(before, after, file) => (file.endsWith('robots.txt') ? confirmChange(translate, { before, after }) : Promise.resolve(true))}
        />
      ) : (
        <Body host={host} editor={editor} state={state} />
      )}
    </div>
  );
}
