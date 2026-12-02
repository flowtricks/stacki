// The robots.txt editor (Settings > Robots.txt): one line says how the site makes the file; a plain file gets
// plain controls and its source one `{}` away. A file made by code is shown as what it produces, with the same
// controls read only (from the running preview, worked out from settings, a build, or the last build), its
// text one `{}` away and its code one click away in the Files panel. A change that would
// newly shut a search engine out, or take written path rules with it, is confirmed first.
import { useMemo, useState } from 'react';
import type { RobotsState } from '../../../shared/properties/seo/seoContract';
import { newlyBlockedSearchEngines } from '../../../shared/properties/seo/robots/robotsAccess';
import { outlineRobots, parseRobots, printRobots } from '../../../shared/properties/seo/robots/robotsDocument';
import { applyRobotsEdit, type AccessChoice, type RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import InfoHint from '../../ui/InfoHint';
import TipAnchor from '../../ui/TipAnchor';
import { SearchIcon } from '../../ui/Icons';
import { SeoCodeView } from '../../ui/seo/SeoCodeView';
import { GeneratedBody } from '../../ui/seo/GeneratedBody';
import { RefreshButton } from '../../ui/seo/GeneratedActions';
import { choicesOf, effectiveChoice, originTag, resultOf, type ResultChoice } from '../../ui/seo/generatedChoice';
import { notesDetails, SeoChip, SeoSkeleton, SeoStatus, SeoUnavailable } from '../../ui/seo/SeoFrame';
import { statusText } from '../../ui/seo/seoText';
import { useGenerated, type GeneratedView } from '../../ui/seo/useGenerated';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { useSeoEditor, type SeoEditor } from '../../ui/seo/useSeoEditor';
import { CrawlerAccess } from './CrawlerAccess';
import { pathChoices, removesPathRules } from './robotsModel';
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
  text,
}: {
  readonly host: SeoHost;
  readonly editor: SeoEditor<RobotsState>;
  readonly state: RobotsState;
  readonly text: string;
}) {
  const translate = useTranslate();
  const document = useMemo(() => parseRobots(text), [text]);
  const outline = useMemo(() => outlineRobots(document), [document]);
  const paths = useMemo(() => pathChoices(state.pages), [state.pages]);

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
    await editor.run(
      (current) => host.change({ target: 'robots', revision: current.revision, file: undefined, edit: change }),
      (current) => (current.view.kind === 'file' ? { ...current, view: { ...current.view, text: after } } : current),
    );
  };
  const choose = (agents: readonly string[], access: AccessChoice, name: string): Promise<void> =>
    edit({ op: 'access', agents, access }, removesPathRules(outline, agents, access) ? name : undefined);
  const disabled = !host.write;
  return (
    <>
      <CrawlerAccess outline={outline} disabled={disabled} onChoose={(agents, access, name) => void choose(agents, access, name)} />
      <RobotsRules outline={outline} paths={paths} disabled={disabled} onEdit={(change) => void edit(change)} />
      <RobotsSitemaps outline={outline} suggested={state.sitemapAddresses} disabled={disabled} onEdit={(change) => void edit(change)} />
      {outline.unreadable.length > 0 && (
        <div className="seo-chips">
          <SeoChip label={translate('seo.robots.unreadableLines', { count: outline.unreadable.length })} help={translate('seo.robots.group.othersHelp')} />
        </div>
      )}
    </>
  );
}

// A robots.txt that code makes, drawn as the controls draw a plain file, every control read only.
function ReadOnlyRobots({ state, text }: { readonly state: RobotsState; readonly text: string }) {
  const translate = useTranslate();
  const outline = useMemo(() => outlineRobots(parseRobots(text)), [text]);
  const paths = useMemo(() => pathChoices(state.pages), [state.pages]);
  const ignore = (): void => undefined;
  return (
    <div className="seo-generated-view" data-seo-generated-view>
      <CrawlerAccess outline={outline} disabled onChoose={ignore} />
      <RobotsRules outline={outline} paths={paths} disabled onEdit={ignore} />
      <RobotsSitemaps outline={outline} suggested={[]} disabled onEdit={ignore} />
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
      return <Controls host={host} editor={editor} state={state} text={view.text} />;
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
  readonly onChoice: (choice: ResultChoice) => void;
}) {
  const { host, state, generated, code, choice, onChoice } = props;
  return (
    <GeneratedBody
      host={host}
      target="robots"
      generated={generated}
      maker={makerFile(state)}
      code={code}
      choice={choice}
      onChoice={onChoice}
      icon={<SearchIcon size={18} />}
      render={(result) => <ReadOnlyRobots state={state} text={result.files[0]?.text ?? ''} />}
    />
  );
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
  const generated = useGenerated(host, 'robots', { madeByCode });
  const [picked, setPicked] = useState<ResultChoice | undefined>(undefined);
  if (editor.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (editor.load.kind === 'failed') {
    return <SeoUnavailable icon={<SearchIcon size={18} />} reason={editor.load.reason} onRetry={editor.reload} />;
  }
  const state = editor.load.state;
  const codeAllowed = host.code && state.codeFiles.length > 0;
  const reply = generated.load.kind === 'ready' ? generated.load.reply : undefined;
  const shown = madeByCode && reply !== undefined ? resultOf(reply, effectiveChoice(reply, { preview: false }, picked)) : undefined;
  const picking = madeByCode && reply !== undefined && choicesOf(reply, { preview: false }).length > 1;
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
        // With a choice of results, the picker below names the one shown; the tag would say it twice.
        tag={shown === undefined || picking ? undefined : originTag(translate, format, shown, 'robots')}
        tools={madeByCode ? <RefreshButton generated={generated} reply={reply} /> : undefined}
        code={toggle}
      />
      {madeByCode ? (
        <GeneratedRobots host={host} state={state} generated={generated} code={code.on} choice={picked} onChoice={setPicked} />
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
