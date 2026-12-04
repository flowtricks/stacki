// The Redirects screen (Settings > Redirects): old addresses that send visitors to new ones, as a list a designer
// can read. It says where the list is kept (a `_redirects` file the host answers with real 301s, or astro.config)
// and, honestly, when astro.config's redirects are only forwarding pages. Each edit is reviewed before it is saved,
// and one undo reverses it. Rules it cannot edit are kept exactly as written, and rules other hosting files hold are
// shown beside it, read-only. The `{}` switch shows the list's own file.
import { useEffect, useRef, useState } from 'react';
import type { RedirectEdit, RedirectsPlan, RedirectsState } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { subscribeRedirectDrafts, takeRedirectDraft } from '../../lib/redirectDraft';
import type { RedirectsHost } from '../../lib/redirectsHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { arrowRight as centralArrowRight } from '../../ui/central/centralGeometry';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import { BracesIcon, PlusIcon } from '../../ui/Icons';
import InfoHint from '../../ui/InfoHint';
import Popup from '../../ui/Popup';
import { SeoChip, SeoSection, SeoSkeleton } from '../../ui/seo/SeoFrame';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { ChangeReview } from '../../ui/settingsSource/ChangeReview';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { SourceCodeView } from '../../ui/settingsSource/SourceCodeView';
import { OtherRedirects } from './OtherRedirects';
import { RedirectDialog, type RedirectDraftForm } from './RedirectDialog';
import { RedirectRow } from './RedirectRow';
import { REDIRECT_ERROR_KEYS, targetText } from './redirectsText';
import { useRedirects } from './useRedirects';
import './redirects.css';

const RedirectsIcon = centralIcon(centralArrowRight);

const NO_PROBLEMS: RedirectsState['problems'] = [];

// Each rule's problems, by its index, in one pass: a list of any length (AGENTS.md rule 11) costs its length, never
// its square.
function problemsOfRules(problems: RedirectsState['problems']): ReadonlyMap<number, RedirectsState['problems']> {
  const grouped = new Map<number, RedirectsState['problems'][number][]>();
  for (const problem of problems) {
    const held = grouped.get(problem.index);
    if (held === undefined) {
      grouped.set(problem.index, [problem]);
    } else {
      held.push(problem);
    }
  }
  return grouped;
}

function canEdit(host: RedirectsHost, state: RedirectsState): boolean {
  if (state.target.kind === 'none') {
    return false;
  }
  return state.target.kind === 'file' || host.access.kind === 'all';
}

function chips(
  translate: Translator,
  host: RedirectsHost,
  state: RedirectsState,
): readonly { readonly label: string; readonly help: string; readonly tone: 'plain' | 'warn' }[] {
  const found: { label: string; help: string; tone: 'plain' | 'warn' }[] = [];
  if (state.target.kind === 'file' && state.target.host !== 'existing') {
    found.push({ label: translate('redirects.real'), help: translate('redirects.realHelp'), tone: 'plain' });
  }
  if (state.forwarding) {
    found.push({ label: translate('redirects.forwarding'), help: translate('redirects.forwardingHelp'), tone: 'warn' });
  }
  if (state.target.kind !== 'none' && !canEdit(host, state)) {
    found.push({ label: translate('redirects.lookOnly'), help: translate('redirects.lookOnlyHelp'), tone: 'warn' });
  }
  if (state.others.length > 0) {
    found.push({ label: translate('redirects.alsoElsewhere', { count: state.others.length }), help: translate('redirects.alsoElsewhereHelp'), tone: 'plain' });
  }
  return found;
}

function RemoveReview({
  edit,
  onPreview,
  onSave,
  onClose,
}: {
  readonly edit: RedirectEdit;
  readonly onPreview: (edit: RedirectEdit) => Promise<RedirectsPlan | undefined>;
  readonly onSave: (edit: RedirectEdit) => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [plan, setPlan] = useState<RedirectsPlan | 'loading' | 'busy'>('loading');
  // Previewed once, when the window opens: the rule and the list it came from do not change while it is open.
  const opened = useRef({ edit, onPreview, onClose });
  useEffect(() => {
    let current = true;
    const { edit: removed, onPreview: preview, onClose: close } = opened.current;
    void preview(removed).then((found) => {
      if (!current) {
        return;
      }
      if (found === undefined) {
        close();
      } else {
        setPlan(found);
      }
    });
    return () => {
      current = false;
    };
  }, []);
  return (
    <Popup className="modal redirects-dialog" role="dialog" label={translate('redirects.removeTitle')} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{translate('redirects.removeTitle')}</div>
          <div className="modal-body redirects-dialog-body">
            {typeof plan === 'string' ? (
              <SkeletonRows count={3} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
            ) : (
              <ChangeReview changes={[plan.change]} />
            )}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('redirects.dialog.cancel')}
            </button>
            <button
              type="button"
              className="primary"
              disabled={typeof plan === 'string'}
              onClick={() => {
                setPlan('busy');
                void onSave(edit).then(() => close());
              }}
            >
              {translate('redirects.remove')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

export default function RedirectsScreen({ host, notify }: { readonly host: RedirectsHost; readonly notify: (message: string) => void }) {
  const translate = useTranslate();
  const screen = useRedirects(host);
  const code = useCodeToggle();
  const [editing, setEditing] = useState<RedirectDraftForm | undefined>(undefined);
  const [removing, setRemoving] = useState<RedirectEdit | undefined>(undefined);
  const ready = screen.load.kind === 'ready';
  // A page renamed or deleted elsewhere may hand over a redirect to add (src/lib/redirectDraft.ts).
  useEffect(() => {
    if (!ready) {
      return undefined;
    }
    const open = (): void => {
      const draft = takeRedirectDraft();
      if (draft !== undefined) {
        setEditing({ id: undefined, from: draft.from, to: draft.to ?? '', status: 301 });
      }
    };
    open();
    return subscribeRedirectDrafts(open);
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
  const state = screen.load.state;
  const problemsByRule = problemsOfRules(state.problems);
  const editable = canEdit(host, state);
  const made = targetText(translate, state.target);
  const file = state.target.file;
  const openFile = host.access.kind === 'all' ? host.openFile : undefined;
  const showCode = code.on && host.access.kind === 'all' && file !== undefined;
  const save = async (edit: RedirectEdit): Promise<boolean> => {
    const written = await screen.save(edit);
    if (written) {
      notify(translate(edit.kind === 'remove' ? 'redirects.removed' : 'redirects.saved'));
    }
    return written;
  };
  return (
    <div className="seo redirects-screen" data-redirects-screen="">
      <div className="seo-head">
        <div className="seo-head-row">
          <div className="seo-heading">
            <span className="seo-made" title={made.line}>
              {made.line}
            </span>
            <InfoHint text={made.help} />
          </div>
          {host.access.kind === 'all' && file !== undefined && (
            <button
              type="button"
              className={code.on ? 'seo-code-toggle on' : 'seo-code-toggle'}
              aria-pressed={code.on}
              aria-label={translate('seo.code.show')}
              title={translate(code.on ? 'seo.code.hide' : 'seo.code.show')}
              onClick={code.toggle}
            >
              <BracesIcon size={13} />
            </button>
          )}
        </div>
        <div className="seo-chips">
          {chips(translate, host, state).map((chip) => (
            <SeoChip key={chip.label} tone={chip.tone} label={chip.label} help={chip.help} />
          ))}
        </div>
      </div>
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
      ) : (
        <>
          {editable && (
            <button type="button" className="primary seo-wide-button" onClick={() => setEditing({ id: undefined, from: '', to: '', status: 301 })}>
              <PlusIcon size={13} />
              {translate('redirects.add')}
            </button>
          )}
          <SeoSection title={translate('redirects.yours', { count: state.rules.length })} help={translate('redirects.yoursHelp')}>
            {state.rules.length === 0 ? (
              <div className="seo-empty-line">{translate('redirects.none')}</div>
            ) : (
              <div className="seo-list" data-list="mine">
                {state.rules.map((rule, index) => (
                  <RedirectRow
                    key={rule.id}
                    rule={rule}
                    problems={problemsByRule.get(index) ?? NO_PROBLEMS}
                    editable={editable}
                    onEdit={() => setEditing({ id: rule.id, from: rule.from, to: rule.to, status: rule.status === 302 ? 302 : 301 })}
                    onRemove={() => setRemoving({ kind: 'remove', id: rule.id })}
                  />
                ))}
              </div>
            )}
          </SeoSection>
          <OtherRedirects others={state.others} openFile={openFile} />
        </>
      )}
      {editing !== undefined && (
        <RedirectDialog start={editing} pages={state.pages} onPreview={screen.preview} onSave={save} onClose={() => setEditing(undefined)} />
      )}
      {removing !== undefined && <RemoveReview edit={removing} onPreview={screen.preview} onSave={save} onClose={() => setRemoving(undefined)} />}
    </div>
  );
}
