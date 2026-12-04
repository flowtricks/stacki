// A setting written as code, shown in a settings row's control place: the value it really has when that can be
// known without running code (a literal, a list, an environment variable named with whether it is set), and under
// it the trace, small chips that each open the file at the exact lines (`SITE_URL  src/consts.ts:3`). `{}` opens
// astro.config at the setting's own lines, key through value. A literal found in a project file gets a pencil:
// its new value is reviewed as the exact lines it swaps and saved as one undo step; nothing but that one token is
// ever rewritten. What cannot be known says why in a tip. Rendered at once from what the screen already has ("Set
// in code"), the trace fills in when it arrives: no spinner, no paragraph; failures are toasts.
// Shared by Settings > Site, Config and Redirects; the trace comes from the app (SettingTraceContext), and where
// there is none (Studio, a role without Code) the row opens the file as it always did.
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import type {
  LiteralPlan,
  LiteralSite,
  SettingTrace,
  TraceErrorCode,
  TraceHop,
  TraceLiteral,
  TracePath,
  TraceReason,
  TraceValue,
} from '../../../shared/properties/settingTrace/settingTraceContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import { SettingTraceContext, SettingTraceStamp, type SettingTraceHost } from '../../lib/settingTraceHost';
import { reportErrorToast } from '../errorNotices';
import { CodeInline } from '../CodeBlock';
import { ChevronRightIcon, PencilIcon } from '../Icons';
import Popup from '../Popup';
import { SettingsIconAction, SettingsReadOnly } from '../settingsList/SettingsRowParts';
import { ChangeReview } from '../settingsSource/ChangeReview';
import { Skeleton, SkeletonRows } from '../Skeleton';
import { Switch } from '../Switch';
import TipAnchor from '../TipAnchor';
import './settingTrace.css';
import { CodeBraceButton } from '../CodeBraceButton';

const REASON_KEYS: Readonly<Record<TraceReason, MessageKey>> = {
  call: 'settingsSource.trace.reason.call',
  computed: 'settingsSource.trace.reason.computed',
  package: 'settingsSource.trace.reason.package',
  'missing-file': 'settingsSource.trace.reason.missingFile',
  'missing-name': 'settingsSource.trace.reason.missingName',
  depth: 'settingsSource.trace.reason.depth',
  cycle: 'settingsSource.trace.reason.cycle',
  'too-large': 'settingsSource.trace.reason.tooLarge',
  unreadable: 'settingsSource.trace.reason.unreadable',
  unset: 'settingsSource.trace.reason.unset',
};

const ERROR_KEYS: Readonly<Record<TraceErrorCode, MessageKey>> = {
  'needs-permission': 'settingsSource.trace.error.permission',
  'not-found': 'settingsSource.trace.error.notFound',
  changed: 'settingsSource.trace.error.changed',
  invalid: 'settingsSource.trace.error.invalid',
  'not-literal': 'settingsSource.trace.error.notLiteral',
  unreadable: 'settingsSource.trace.error.unreadable',
  filesystem: 'settingsSource.trace.error.filesystem',
  'undo-gone': 'settingsSource.trace.error.undoGone',
};

function errorText(translate: Translator, code: TraceErrorCode): string {
  return translate(ERROR_KEYS[code]);
}

export interface SettingCodeValueProps {
  /** The setting's path in astro.config; undefined when it has none to trace. */
  readonly path: TracePath | undefined;
  /** What the screen shows before the trace arrives, and when it cannot say more. */
  readonly fallback: ReactNode;
  readonly tone: 'code' | 'quiet';
  /** The screen's own "Open as code" label and way to the file; undefined where the role may not open code. */
  readonly openLabel: string;
  readonly openCode: (() => void) | undefined;
  /** `row` when the row already has its own "Open as code" action, so the value shows no `{}` of its own. Default `value`. */
  readonly openPlace?: 'value' | 'row';
  /**
   * Where the value comes from: `chips` (default), one small chip per step; `line`, the field's quiet helper line
   * (`SITE_URL · astro.config.mjs:4`, the name highlighted as code), for a screen that keeps one control per row.
   */
  readonly hops?: 'chips' | 'line';
  /**
   * Draw a plain value found in a project file (`export const SITE_URL = 'https://…'`) as the row's own field: an input
   * (a switch for on/off) that edits that literal in its file, byte-minimal and reviewed, as one undo step, instead of
   * read-only text with a pencil. `check` says why a typed value is refused (shown as the field's tip); undefined when
   * it is fine. A value only code decides (an env variable, a call) stays read-only with its `{}`.
   */
  readonly field?: { readonly label: string; readonly check: (text: string) => string | undefined } | undefined;
  /**
   * Told how to write a new value into the literal where it is written (the same review and undo step as typing), or
   * undefined while there is none to write (no trace yet, a value only code decides). Config's set label resets a
   * constant-backed value this way. Pass a stable function.
   */
  readonly onWriter?: ((write: ((value: TraceLiteral) => void) | undefined) => void) | undefined;
}

type Edit =
  | { readonly kind: 'none' }
  | { readonly kind: 'typing'; readonly text: string }
  | {
      readonly kind: 'review';
      readonly request: { readonly site: LiteralSite; readonly value: TraceLiteral };
      readonly plan: LiteralPlan | undefined;
      readonly saving: boolean;
    };

/** The trace of `path`, read again when the screen's revision changes, the window returns, or a literal is changed. */
function useTrace(host: SettingTraceHost | undefined, path: TracePath | undefined): { readonly trace: SettingTrace | undefined; readonly refresh: () => void } {
  const stamp = useContext(SettingTraceStamp);
  const [epoch, setEpoch] = useState(0);
  const [trace, setTrace] = useState<SettingTrace | undefined>(undefined);
  const key = path === undefined ? '' : path.join('.');
  useEffect(() => (host === undefined ? undefined : host.watch(() => setEpoch((value) => value + 1))), [host]);
  useEffect(() => {
    if (host === undefined || path === undefined) {
      setTrace(undefined);
      return undefined;
    }
    let current = true;
    void host.trace(path).then((reply) => {
      if (current) {
        setTrace(reply.ok ? reply.value : undefined);
      }
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `path`, whose array is new on every render
  }, [host, key, stamp, epoch]);
  return { trace, refresh: () => setEpoch((value) => value + 1) };
}

function literalText(value: TraceLiteral): string {
  return typeof value === 'string' ? value : String(value);
}

/** The value as the row shows it, and its tip; undefined when only the fallback can be shown. */
function shownValue(translate: Translator, value: TraceValue): { readonly text: ReactNode; readonly tip: string; readonly tone: 'code' | 'quiet' } | undefined {
  switch (value.kind) {
    case 'literal':
      return { text: literalText(value.value), tip: translate('settingsSource.trace.valueTip'), tone: 'code' };
    case 'data':
      return { text: value.summary, tip: translate('settingsSource.trace.valueTip'), tone: 'code' };
    case 'env': {
      let shown: string;
      let tip: string;
      if (!value.set) {
        shown = translate('settingsSource.trace.envUnsetValue');
        tip = translate('settingsSource.trace.envUnset', { name: value.name });
      } else if (value.value === undefined) {
        shown = translate('settingsSource.trace.envHidden');
        tip = translate('settingsSource.trace.envMasked', { name: value.name });
      } else {
        shown = value.value;
        tip = translate('settingsSource.trace.envSet', { name: value.name });
      }
      return {
        text: (
          <>
            <span className="setting-trace-env">{value.name}</span> {shown}
          </>
        ),
        tip,
        tone: value.set ? 'code' : 'quiet',
      };
    }
    case 'unresolved':
      return undefined;
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

/** The chips that say where the value comes from: each followed name or key, with its file and line. */
function shownHops(hops: readonly TraceHop[]): readonly TraceHop[] {
  // An import only leads to the next file, which has its own chip; it is shown when the trace stops at it.
  return hops.filter((hop, index) => hop.kind !== 'import' || index === hops.length - 1);
}

export function SettingCodeValue({ path, fallback, tone, openLabel, openCode, openPlace, hops: hopsLook, field, onWriter }: SettingCodeValueProps) {
  const translate = useTranslate();
  const context = useContext(SettingTraceContext);
  // The trace shows the project's code, so it is read only where the row may open code.
  const host = openCode === undefined ? undefined : context;
  const { trace, refresh } = useTrace(host, path);
  const [edit, setEdit] = useState<Edit>({ kind: 'none' });
  const open = (): void => {
    if (host === undefined || trace === undefined) {
      openCode?.();
      return;
    }
    host.open(trace.file, trace.span === undefined ? undefined : { line: trace.span.line, lineLast: trace.span.lineLast });
  };
  const value = trace === undefined ? undefined : shownValue(translate, trace.value);
  const reason = trace?.value.kind === 'unresolved' ? REASON_KEYS[trace.value.reason] : undefined;
  const site = trace?.value.kind === 'literal' ? trace.value.site : undefined;
  const literal = trace?.value.kind === 'literal' ? trace.value.value : undefined;
  const propose = async (next: TraceLiteral): Promise<void> => {
    assert(host !== undefined, 'A literal is changed through the host');
    assert(site !== undefined, 'Only a literal with a site is changed');
    const request = { site, value: next };
    setEdit({ kind: 'review', request, plan: undefined, saving: false });
    const plan = await host.preview(request);
    if (!plan.ok) {
      reportErrorToast(errorText(translate, plan.error.code));
      setEdit({ kind: 'none' });
      refresh();
      return;
    }
    setEdit({ kind: 'review', request, plan: plan.value, saving: false });
  };
  const startEdit = (): void => {
    assert(literal !== undefined, 'Only a literal is edited');
    if (typeof literal === 'boolean') {
      void propose(!literal);
      return;
    }
    setEdit({ kind: 'typing', text: literalText(literal) });
  };
  const submit = (text: string): void => {
    assert(literal !== undefined, 'Only a literal is edited');
    if (typeof literal === 'number') {
      const number = Number(text.trim());
      if (text.trim().length === 0 || !Number.isFinite(number) || number < 0) {
        reportErrorToast(translate('settingsSource.trace.numberInvalid'));
        return;
      }
      void propose(number);
      return;
    }
    void propose(text);
  };
  const save = async (): Promise<boolean> => {
    assert(host !== undefined, 'A literal is saved through the host');
    assert(edit.kind === 'review', 'Only a reviewed change is saved');
    setEdit({ ...edit, saving: true });
    const changed = await host.change(edit.request);
    if (!changed.ok) {
      reportErrorToast(errorText(translate, changed.error.code));
      setEdit({ ...edit, saving: false });
      refresh();
      return false;
    }
    const token = changed.value.undo;
    const file = edit.request.site.file;
    if (token !== undefined) {
      const run = async (direction: 'undo' | 'redo'): Promise<void> => {
        const reverted = await host.revert({ token, direction });
        if (!reverted.ok) {
          reportErrorToast(errorText(translate, reverted.error.code));
        }
        refresh();
      };
      host.record({ label: translate('settingsSource.trace.undo', { file }), undo: () => run('undo'), redo: () => run('redo') });
      host.notify(translate('settingsSource.trace.saved', { file }));
    }
    setEdit({ kind: 'none' });
    refresh();
    return true;
  };
  const hops = trace === undefined ? [] : shownHops(trace.hops);
  // A plain value Stacki can write back is the row's own field, not text with a pencil.
  const asField = field !== undefined && site !== undefined && host !== undefined && literal !== undefined;
  // The latest `propose`, behind a stable writer, so the caller hears only when writing becomes possible or not.
  const proposeRef = useRef(propose);
  proposeRef.current = propose;
  const literalKind = site !== undefined && host !== undefined && literal !== undefined ? typeof literal : undefined;
  useEffect(() => {
    if (onWriter === undefined) {
      return undefined;
    }
    onWriter(literalKind === undefined ? undefined : (next) => void proposeRef.current(next));
    return () => onWriter(undefined);
  }, [onWriter, literalKind]);
  const actions = (
    <>
      {!asField && site !== undefined && host !== undefined && edit.kind === 'none' && (
        <SettingsIconAction label={translate('settingsSource.trace.edit')} icon={<PencilIcon size={12} />} presence="always" onClick={startEdit} />
      )}
      {openCode !== undefined && openPlace !== 'row' && <CodeBraceButton label={openLabel} onClick={open} />}
    </>
  );
  const box =
    asField && field !== undefined && literal !== undefined ? (
      <LiteralField
        key={`${trace?.file ?? ''}:${literalText(literal)}`}
        literal={literal}
        label={field.label}
        check={field.check}
        busy={edit.kind === 'review'}
        onCommit={(next) => void propose(next)}
      />
    ) : edit.kind === 'typing' ? (
      <span className="settings-read-only setting-trace-edit" data-tone="code">
        <input
          className="setting-trace-input"
          aria-label={translate('settingsSource.trace.editLabel')}
          value={edit.text}
          // A pencil press asks for typing: the field takes the focus it was opened for.
          autoFocus
          onChange={(event) => setEdit({ kind: 'typing', text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit(edit.text);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setEdit({ kind: 'none' });
            }
          }}
          onBlur={() => setEdit((current) => (current.kind === 'typing' ? { kind: 'none' } : current))}
        />
      </span>
    ) : (
      <SettingsReadOnly tone={value?.tone ?? tone} end={actions}>
        {value === undefined ? (
          reason === undefined ? (
            fallback
          ) : (
            <TipAnchor text={translate(reason)}>
              <span className="setting-trace-reason" tabIndex={0}>
                {fallback}
              </span>
            </TipAnchor>
          )
        ) : (
          <TipAnchor text={value.tip}>
            <span className="setting-trace-value" tabIndex={0} data-trace-value="">
              {value.text}
            </span>
          </TipAnchor>
        )}
      </SettingsReadOnly>
    );
  return (
    <span className="setting-trace" data-setting-trace={path?.join('.') ?? ''}>
      {box}
      {asField && hopsLook === 'line' && host !== undefined && hops.length > 0 && (
        <SourceLine hop={hops[hops.length - 1]} onOpen={(at) => host.open(at.file, { line: at.line, lineLast: at.lineLast })} />
      )}
      {!(asField && hopsLook === 'line') && hops.length > 0 && host !== undefined && (
        <span className="setting-trace-hops" data-look={hopsLook ?? 'chips'} aria-label={translate('settingsSource.trace.from')}>
          {hops.map((hop, index) => (
            <span key={`${hop.span.file}:${hop.span.line}:${hop.label}`} className="setting-trace-step">
              {index > 0 && <ChevronRightIcon size={10} className="setting-trace-arrow" />}
              <TipAnchor text={translate('settingsSource.trace.chip', { file: hop.span.file, line: hop.span.line })}>
                <button
                  type="button"
                  className="setting-trace-chip"
                  data-trace-hop={hop.kind}
                  onClick={() => host.open(hop.span.file, { line: hop.span.line, lineLast: hop.span.lineLast })}
                >
                  <span className="setting-trace-chip-name">{hopsLook === 'line' ? <CodeInline text={hop.label} language="typescript" /> : hop.label}</span>
                  {hopsLook === 'line' && <span className="setting-trace-line-dot">·</span>}
                  <span className="setting-trace-chip-place">
                    {hop.span.file}:{hop.span.line}
                  </span>
                </button>
              </TipAnchor>
            </span>
          ))}
        </span>
      )}
      {edit.kind === 'review' && (
        <Popup className="modal setting-trace-review" role="dialog" label={translate('settingsSource.trace.review')} onClose={() => setEdit({ kind: 'none' })}>
          {({ close }) => (
            <>
              <div className="modal-header">{translate('settingsSource.trace.review')}</div>
              <div className="modal-body setting-trace-review-body">
                {edit.plan === undefined ? (
                  <div aria-busy="true">
                    <SkeletonRows count={4} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
                  </div>
                ) : (
                  <ChangeReview changes={edit.plan.changes} />
                )}
              </div>
              <div className="modal-footer">
                <button type="button" onClick={close} disabled={edit.saving}>
                  {translate('settingsSource.trace.cancel')}
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={edit.plan === undefined || edit.saving}
                  // A saved change ends the review, which takes the dialog away.
                  onClick={() => void save()}
                >
                  {translate('settingsSource.save')}
                </button>
              </div>
            </>
          )}
        </Popup>
      )}
    </span>
  );
}

/**
 * The row's own field for a plain value written in a project file: what is typed is checked, refused with its reason as
 * the field's tip (never a paragraph), and otherwise handed on (Enter or leaving the field) to be reviewed and written
 * into that file. Escape puts the value back. A switch for on and off.
 */
function LiteralField({
  literal,
  label,
  check,
  busy,
  onCommit,
}: {
  readonly literal: TraceLiteral;
  readonly label: string;
  readonly check: (text: string) => string | undefined;
  readonly busy: boolean;
  readonly onCommit: (value: TraceLiteral) => void;
}) {
  const [text, setText] = useState(literalText(literal));
  const [problem, setProblem] = useState<string | undefined>(undefined);
  if (typeof literal === 'boolean') {
    return <Switch label={label} checked={literal} disabled={busy} onToggle={() => onCommit(!literal)} />;
  }
  const commit = (): void => {
    if (text === literalText(literal)) {
      setProblem(undefined);
      return;
    }
    const refused = check(text);
    setProblem(refused);
    if (refused === undefined) {
      onCommit(typeof literal === 'number' ? Number(text.trim()) : text);
    }
  };
  return (
    <input
      type="text"
      className="settings-input setting-trace-field"
      aria-label={label}
      aria-invalid={problem === undefined ? undefined : true}
      data-tooltip={problem}
      value={text}
      disabled={busy}
      spellCheck={false}
      onChange={(event) => {
        setText(event.target.value);
        setProblem(undefined);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape' && text !== literalText(literal)) {
          event.preventDefault();
          event.stopPropagation();
          setText(literalText(literal));
          setProblem(undefined);
        }
      }}
    />
  );
}

/** "From SITE_URL in src/consts.ts": where a field's value is written, the name highlighted as code; opens it there. */
function SourceLine({ hop, onOpen }: { readonly hop: TraceHop | undefined; readonly onOpen: (at: { file: string; line: number; lineLast: number }) => void }) {
  const translate = useTranslate();
  if (hop === undefined) {
    return undefined;
  }
  const [before, after] = translate('settingsSource.trace.fromLine', { name: '\u0000', file: hop.span.file }).split('\u0000');
  return (
    <button
      type="button"
      className="setting-trace-source"
      data-trace-hop={hop.kind}
      data-tooltip={translate('settingsSource.trace.chip', { file: hop.span.file, line: hop.span.line })}
      onClick={() => onOpen({ file: hop.span.file, line: hop.span.line, lineLast: hop.span.lineLast })}
    >
      {before}
      <CodeInline text={hop.label} language="typescript" />
      {after}
    </button>
  );
}
