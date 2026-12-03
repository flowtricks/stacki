// Settings > Redirects: send visitors from one page to another. The screen leads with what a designer does, then is
// one calm list, a redirect a line (RedirectRow.tsx), with a search and a blue Add. Adding and editing happen in a
// window (RedirectDialog.tsx); a pasted list (ImportDialog.tsx) and "Test an address" (TestDialog.tsx) live in the ⋯
// menu. Every edit is written at once and said in a toast with Undo; nothing asks "are you sure". Something wrong with
// a redirect shows only then, as a warning mark whose tip says what and how one press fixes it; the screen's own state
// (forwarding pages, look only) shows as a chip only when it needs a look. Where the list is kept is the quiet last
// line. In a `_redirects` file, where the host uses the first rule that matches, rules are reordered by dragging,
// with the app's blue insertion line; astro.config's order decides nothing, so its rows do not drag. Rules other
// files hold are listed below, read-only. This screen is the one home of Astro's `redirects` option; Astro's other
// redirect option (building redirect pages) is one menu row away, in Config.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RedirectProblem } from '../../../shared/properties/redirects/redirectChecks';
import type { RedirectEdit, RedirectsState, RedirectView } from '../../../shared/properties/redirects/redirectsContract';
import { isNewAddress, isOldAddress } from '../../../shared/properties/redirects/redirectValues';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { subscribeRedirectDrafts, takeRedirectDraft } from '../../lib/redirectDraft';
import type { RedirectsHost } from '../../lib/redirectsHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { arrowRight as centralArrowRight } from '../../ui/central/centralGeometry';
import { CodeInline } from '../../ui/CodeBlock';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import HelpTip from '../../ui/HelpTip';
import { BracesIcon, GearIcon, PlayIcon, PlusIcon, UploadIcon } from '../../ui/Icons';
import MoreMenu from '../../ui/MoreMenu';
import { SearchField } from '../../ui/SearchField';
import { SeoSkeleton } from '../../ui/seo/SeoFrame';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { SourceCodeView } from '../../ui/settingsSource/SourceCodeView';
import TipAnchor from '../../ui/TipAnchor';
import useListReorder from '../../ui/useListReorder';
import { ImportDialog } from './ImportDialog';
import { OtherRedirects } from './OtherRedirects';
import { RedirectDialog, type RedirectDraftForm } from './RedirectDialog';
import { editableStatus, fixFor } from './redirectFixes';
import { RedirectRow, type AddressField } from './RedirectRow';
import { REDIRECT_ERROR_KEYS, targetText } from './redirectsText';
import { TestDialog } from './TestDialog';
import { useRedirects, type RedirectsScreen as Screen } from './useRedirects';
import { ROW_HEIGHT_PX, useVirtualRows } from './useVirtualRows';
import './redirects.css';

const RedirectsIcon = centralIcon(centralArrowRight);
const NO_PROBLEMS: readonly RedirectProblem[] = [];

type Window =
  | { readonly kind: 'none' }
  | { readonly kind: 'edit'; readonly form: RedirectDraftForm }
  | { readonly kind: 'import' }
  | { readonly kind: 'test'; readonly start: string };

function canEdit(host: RedirectsHost, state: RedirectsState): boolean {
  if (state.target.kind === 'none') {
    return false;
  }
  return state.target.kind === 'file' || host.access.kind === 'all';
}

/** The screen's own states that need a look, as chips; none when all is well. */
function chips(
  translate: Translator,
  host: RedirectsHost,
  state: RedirectsState,
): readonly { readonly key: string; readonly label: string; readonly help: string }[] {
  const found: { key: string; label: string; help: string }[] = [];
  // Forwarding pages matter only once there is something to forward.
  if (state.forwarding && state.rules.length > 0) {
    found.push({ key: 'forwarding', label: translate('redirects.forwarding'), help: translate('redirects.forwardingHelp') });
  }
  if (state.target.kind === 'none') {
    const made = targetText(translate, state.target);
    found.push({ key: 'look-only', label: made.line, help: made.help });
  } else if (!canEdit(host, state)) {
    found.push({ key: 'look-only', label: translate('redirects.lookOnly'), help: translate('redirects.lookOnlyHelp') });
  }
  return found;
}

// The lead and its "?", which never wraps alone onto a line of its own: it is kept with the sentence's last word. A
// language written without spaces keeps its one word, which may wrap anywhere, and the "?" follows it.
function LeadText({ text, help }: { readonly text: string; readonly help: string }) {
  const cut = text.lastIndexOf(' ');
  const head = cut < 0 ? '' : text.slice(0, cut + 1);
  const tail = cut < 0 ? text : text.slice(cut + 1);
  return (
    <span className="redirects-lead-text" data-help-for="lead">
      {head}
      <span className={cut < 0 ? undefined : 'redirects-lead-last'}>
        {tail}
        <HelpTip text={help} />
      </span>
    </span>
  );
}

function matches(rule: RedirectView, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle.length === 0 || rule.from.toLowerCase().includes(needle) || rule.to.toLowerCase().includes(needle);
}

export default function RedirectsScreen({ host }: { readonly host: RedirectsHost; readonly notify?: (message: string) => void }) {
  const translate = useTranslate();
  const screen = useRedirects(host);
  const code = useCodeToggle();
  const [open, setOpen] = useState<Window>({ kind: 'none' });
  const ready = screen.load.kind === 'ready';
  // A page renamed or deleted elsewhere may hand over a redirect to add (src/app/shell/redirectOffer.ts).
  useEffect(() => {
    if (!ready) {
      return undefined;
    }
    const take = (): void => {
      const draft = takeRedirectDraft();
      if (draft !== undefined) {
        setOpen({ kind: 'edit', form: { id: undefined, from: draft.from, to: draft.to ?? '', status: 301 } });
      }
    };
    take();
    return subscribeRedirectDrafts(take);
  }, [ready]);
  if (screen.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (screen.load.kind === 'failed') {
    return (
      <EmptyState
        icon={<RedirectsIcon size={18} />}
        title={translate('redirects.loadFailed')}
        action={
          <button type="button" onClick={screen.reload}>
            {translate('redirects.retry')}
          </button>
        }
      />
    );
  }
  return <ReadyScreen host={host} screen={screen} state={screen.load.state} code={code} open={open} setOpen={setOpen} />;
}

function ReadyScreen({
  host,
  screen,
  state,
  code,
  open,
  setOpen,
}: {
  readonly host: RedirectsHost;
  readonly screen: Screen;
  readonly state: RedirectsState;
  readonly code: ReturnType<typeof useCodeToggle>;
  readonly open: Window;
  readonly setOpen: (window: Window) => void;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const editable = canEdit(host, state);
  const file = state.target.file;
  const codeView = host.access.kind === 'all' && file !== undefined;
  const showCode = code.on && codeView;
  const filtering = query.trim().length > 0;
  const shown = useMemo(() => state.rules.flatMap((rule, index) => (matches(rule, query) ? [{ rule, index }] : [])), [state.rules, query]);
  // Each rule's problems, found in one pass: a row looks its own up instead of scanning the whole list.
  const problemsOf = useMemo(() => {
    const byRule = new Map<number, RedirectProblem[]>();
    for (const problem of state.problems) {
      const found = byRule.get(problem.index);
      if (found === undefined) {
        byRule.set(problem.index, [problem]);
      } else {
        found.push(problem);
      }
    }
    return byRule;
  }, [state.problems]);
  const listRef = useRef<HTMLOListElement>(null);
  const drawn = useVirtualRows(shown.length, listRef);
  // Order decides which rule wins only in `_redirects`; Astro sorts its own routes.
  const orderMatters = state.target.kind === 'file' && editable && state.rules.length > 1;
  const write = (edit: RedirectEdit, message: string): Promise<boolean> => screen.write(edit, message);
  const move = (source: number, gap: number): void => {
    const rule = state.rules[source];
    // Dropped where it already is: before itself or just after it.
    if (rule === undefined || gap === source || gap === source + 1) {
      return;
    }
    void write({ kind: 'move', id: rule.id, before: state.rules[gap]?.id }, translate('redirects.moved'));
  };
  const reorder = useListReorder({ count: state.rules.length, onMove: move, disabled: !orderMatters || filtering });
  const editForm = (rule: RedirectView): RedirectDraftForm => ({ id: rule.id, from: rule.from, to: rule.to, status: editableStatus(rule.status) });
  const rename = (rule: RedirectView, field: AddressField, value: string): void => {
    const valid = field === 'from' ? isOldAddress(value) : isNewAddress(value);
    if (!valid) {
      reportErrorToast(translate(field === 'from' ? 'redirects.invalid.from' : 'redirects.invalid.to'));
      return;
    }
    const next = { from: rule.from, to: rule.to, status: editableStatus(rule.status), [field]: value };
    void write({ kind: 'update', id: rule.id, rule: next }, translate('redirects.saved'));
  };
  const lineGap = reorder.dragIndex === undefined ? undefined : reorder.dropIndex;
  const made = targetText(translate, state.target);
  const menu = [
    editable && { label: translate('redirects.import.title'), icon: <UploadIcon size={13} />, onSelect: () => setOpen({ kind: 'import' }) },
    state.rules.length > 0 && {
      label: translate('redirects.test.title'),
      icon: <PlayIcon size={13} />,
      onSelect: () => setOpen({ kind: 'test', start: state.rules[0]?.from ?? '/' }),
    },
    codeView &&
      host.openFile !== undefined && { label: translate('redirects.openCode'), icon: <BracesIcon size={13} />, onSelect: () => host.openFile?.(file) },
    host.openAstroOptions !== undefined && { label: translate('redirects.astroOptions'), icon: <GearIcon size={13} />, onSelect: host.openAstroOptions },
  ];
  return (
    <div className="redirects" data-redirects-screen="">
      <div className="redirects-lead">
        <LeadText text={translate('redirects.lead')} help={translate('redirects.leadHelp')} />
        <span className="redirects-lead-actions">
          {codeView && (
            <TipAnchor text={translate(code.on ? 'seo.code.hide' : 'seo.code.show')}>
              <button
                type="button"
                className={code.on ? 'redirects-icon-button is-on' : 'redirects-icon-button'}
                data-control="code"
                aria-pressed={code.on}
                aria-label={translate('seo.code.show')}
                onClick={code.toggle}
              >
                <BracesIcon size={13} />
              </button>
            </TipAnchor>
          )}
          <span data-control="menu" className="redirects-menu">
            <MoreMenu items={menu} title={translate('redirects.menu')} width={190} className="redirects-icon-button" tooltip="custom" />
          </span>
        </span>
      </div>
      {chips(translate, host, state).map((chip) => (
        <TipAnchor key={chip.key} text={chip.help} className="redirects-chip-anchor">
          <span className="redirects-chip" data-control={chip.key} tabIndex={0}>
            {chip.label}
          </span>
        </TipAnchor>
      ))}
      {showCode ? (
        <SourceCodeView
          revision={state.revision}
          onDirtyChange={code.onDirtyChange}
          read={async () => {
            const read = await host.readSource();
            if (!read.ok) {
              reportErrorToast(translate(REDIRECT_ERROR_KEYS[read.error.code]));
              return undefined;
            }
            return read.value;
          }}
          save={(revision, text) => screen.run(() => host.saveSource({ revision, text }))}
        />
      ) : state.rules.length === 0 ? (
        <EmptyState
          icon={<RedirectsIcon size={18} />}
          title={translate('redirects.empty.title')}
          description={translate('redirects.empty.description')}
          action={
            editable ? (
              <button
                type="button"
                className="primary redirects-add"
                data-control="empty-add"
                onClick={() => setOpen({ kind: 'edit', form: { id: undefined, from: '', to: '', status: 301 } })}
              >
                <PlusIcon size={13} />
                {translate('redirects.add')}
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="redirects-toolbar">
            <span data-control="search" className="redirects-search">
              <SearchField label={translate('redirects.search')} clearLabel={translate('redirects.searchClear')} value={query} onChange={setQuery} />
            </span>
            {editable && (
              <TipAnchor text={translate('redirects.add')}>
                <button
                  type="button"
                  className="primary redirects-add-icon"
                  data-control="add"
                  aria-label={translate('redirects.add')}
                  onClick={() => setOpen({ kind: 'edit', form: { id: undefined, from: '', to: '', status: 301 } })}
                >
                  <PlusIcon size={14} />
                </button>
              </TipAnchor>
            )}
          </div>
          {shown.length === 0 ? (
            <div className="redirects-quiet" data-no-match="">
              {translate('redirects.noMatch')}
            </div>
          ) : (
            <ol ref={listRef} className="redirects-list" data-list="mine" data-rows={shown.length} aria-label={translate('redirects.title')}>
              {drawn.start > 0 && <li className="redirects-spacer" aria-hidden="true" style={{ height: drawn.start * ROW_HEIGHT_PX }} />}
              {shown.slice(drawn.start, drawn.end).map(({ rule, index }) => {
                const problems = problemsOf.get(index) ?? NO_PROBLEMS;
                return (
                  <RedirectRow
                    key={rule.id}
                    rule={rule}
                    problems={problems}
                    editable={editable}
                    draggable={orderMatters && !filtering}
                    rowProps={reorder.rowProps(index)}
                    rowClass={reorder.dragIndex === index ? 'is-dragging' : ''}
                    gap={lineGap === index ? 'before' : lineGap === state.rules.length && index === state.rules.length - 1 ? 'after' : undefined}
                    actions={{
                      onEdit: () => setOpen({ kind: 'edit', form: editForm(rule) }),
                      onRemove: () => void write({ kind: 'remove', id: rule.id }, translate('redirects.removed')),
                      onFix: () => {
                        const first = problems[0];
                        if (first === undefined) {
                          return;
                        }
                        const fix = fixFor(rule, first);
                        if (fix.kind === 'write') {
                          void write(fix.edit, translate('redirects.fixed'));
                        } else {
                          setOpen({ kind: 'edit', form: editForm(rule) });
                        }
                      },
                      onRename: (field, value) => rename(rule, field, value),
                    }}
                  />
                );
              })}
              {drawn.end < shown.length && (
                <li className="redirects-spacer" aria-hidden="true" style={{ height: (shown.length - drawn.end) * ROW_HEIGHT_PX }} />
              )}
            </ol>
          )}
          <div className="redirects-footer">
            {file !== undefined && (
              <TipAnchor text={made.help} className="redirects-saved-anchor">
                <span className="redirects-saved" data-control="saved-in" tabIndex={0}>
                  <span className="redirects-saved-label">{translate('redirects.savedIn')}</span>
                  <CodeInline text={file} className="redirects-saved-file" />
                </span>
              </TipAnchor>
            )}
            {orderMatters && (
              <span className="redirects-order" data-help-for="order">
                {translate('redirects.order')}
                <HelpTip text={translate('redirects.orderHelp')} />
              </span>
            )}
          </div>
        </>
      )}
      {!showCode && <OtherRedirects others={state.others} openFile={host.access.kind === 'all' ? host.openFile : undefined} />}
      {open.kind === 'edit' && (
        <RedirectDialog
          start={open.form}
          state={state}
          onSave={(edit) => write(edit, translate('redirects.saved'))}
          onClose={() => setOpen({ kind: 'none' })}
        />
      )}
      {open.kind === 'import' && (
        <ImportDialog
          state={state}
          onSave={(edit, count) => write(edit, translate('redirects.imported', { count }))}
          onClose={() => setOpen({ kind: 'none' })}
        />
      )}
      {open.kind === 'test' && <TestDialog state={state} start={open.start} onClose={() => setOpen({ kind: 'none' })} />}
    </div>
  );
}
