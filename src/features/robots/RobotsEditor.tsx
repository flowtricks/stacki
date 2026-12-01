// The robots.txt editor (Settings > Robots.txt): says how the site makes the file, offers plain controls when
// it is a plain file, shows what code makes read-only, and keeps the source one `{}` away. A change that would
// newly shut a search engine out, or take written path rules with it, is confirmed first.
import { useMemo } from 'react';
import type { RobotsState } from '../../../shared/properties/seo/seoContract';
import { newlyBlockedSearchEngines } from '../../../shared/properties/seo/robots/robotsAccess';
import { outlineRobots, parseRobots, printRobots } from '../../../shared/properties/seo/robots/robotsDocument';
import { applyRobotsEdit, type AccessChoice, type RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SeoHost } from '../../lib/seoHost';
import { CodeBlock } from '../../ui/CodeBlock';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import { SearchIcon } from '../../ui/Icons';
import { SeoCodeView } from '../../ui/seo/SeoCodeView';
import { SeoChip, SeoHeader, SeoSection, SeoSkeleton, SeoUnavailable } from '../../ui/seo/SeoFrame';
import { madeByText } from '../../ui/seo/seoText';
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

// A robots.txt that code makes: what crawlers get, as far as it can be told without running the code.
function Generated({ state }: { readonly state: RobotsState }) {
  const translate = useTranslate();
  if (state.view.kind !== 'generated') {
    return undefined;
  }
  const { text, from } = state.view;
  if (text === undefined) {
    return <EmptyState icon={<SearchIcon size={18} />} title={translate('seo.robots.generated.title')} description={translate('seo.robots.generated.body')} />;
  }
  return (
    <SeoSection title={translate('seo.robots.preview')}>
      <div className="seo-chips">
        <SeoChip
          label={translate(from === 'config' ? 'seo.robots.preview.config' : 'seo.robots.preview.build')}
          help={translate(from === 'config' ? 'seo.robots.preview.configHelp' : 'seo.robots.preview.buildHelp')}
        />
      </div>
      <CodeBlock text={text} language="robots" className="seo-preview" label={translate('seo.robots.preview')} />
    </SeoSection>
  );
}

function Body({ host, editor, state }: { readonly host: SeoHost; readonly editor: SeoEditor<RobotsState>; readonly state: RobotsState }) {
  const translate = useTranslate();
  const view = state.view;
  switch (view.kind) {
    case 'file':
      return <Controls host={host} editor={editor} state={state} text={view.text} />;
    case 'generated':
      return <Generated state={state} />;
    case 'unreadable':
      return <EmptyState icon={<SearchIcon size={18} />} title={translate('seo.error.unreadable')} />;
    case 'none':
      return (
        <EmptyState
          icon={<SearchIcon size={18} />}
          title={translate('seo.robots.none.title')}
          description={translate('seo.robots.none.body')}
          action={
            host.write && state.setups.includes('robots-file') ? (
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
            ) : undefined
          }
        />
      );
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

export default function RobotsEditor({ host }: { readonly host: SeoHost }) {
  const translate = useTranslate();
  const editor = useSeoEditor(host, 'robots');
  const code = useCodeToggle();
  if (editor.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (editor.load.kind === 'failed') {
    return <SeoUnavailable icon={<SearchIcon size={18} />} reason={editor.load.reason} onRetry={editor.reload} />;
  }
  const state = editor.load.state;
  const codeAllowed = host.code && state.codeFiles.length > 0;
  return (
    <div className="seo robots-editor" data-seo-editor="robots" aria-busy={editor.busy}>
      <SeoHeader
        help={translate('seo.robots.help')}
        madeBy={madeByText(translate, state.sources[0])}
        notes={state.notes}
        chips={host.write ? undefined : <SeoChip label={translate('seo.readOnly')} help={translate('seo.readOnlyHelp')} />}
        code={codeAllowed ? code : undefined}
      />
      {code.on && codeAllowed ? (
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
