// The Page settings dialog: one sheet per page, opened from the gear on a page row. Three fixed parts around one scroller:
// - The header names the page and shows its address, once; the homepage's badge stands beside it.
// - The body holds the settings. The first group needs no heading, the title above it says what it is: URL name, Folder,
//   Rendering (built once or on each visit: ./rendering/RenderingField.tsx) and the homepage action. Layout props (the
//   layout instance's props, drawn by the host with the Properties panel's own editors) and Template (a CMS template's
//   settings, also from the host) follow under a heading each. A heading and space set groups apart, never a card or a line.
// - The footer keeps Duplicate and Delete at one end and Close at the other, so all three stay in reach however long the
//   layout's props are and Delete is never beside Close. While a deletion is confirmed, the footer holds that choice instead.
// Every step that writes asks first, inside the dialog, with what will happen (the plan main worked out without
// writing); nothing here is a native dialog.
// Host-agnostic: Desktop and Studio pass what they can do, and say why in place of what they cannot.
import { useGrowingSlice } from '../../ui/growingSlice';
import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../../shared/core/assert';
import type { Result } from '../../../shared/core/result';
import type { Described } from '../../../shared/properties/i18n/messageRef';
import { pageURLPath } from '../../../shared/properties/pageRename';
import {
  checkNewFolder,
  checkUrlName,
  folderOf,
  homeSwapPlan,
  homeSwapRefusalText,
  isHomePage,
  urlNameOf,
  type HomeSwapMoves,
  type PageSettingsRequest,
  type PageSettingsSummary,
} from '../../../shared/properties/pageSettings';
import type { ScanPage } from '../../../shared/properties/projectScan';
import { useTranslate, useTranslateDescribed } from '../../lib/i18n/useTranslate';
import { pageDisplayLabel } from '../../lib/pageName';
import { tooltipHost, useDelayedTooltip } from '../../ui/delayedTooltip';
import FittedTooltip from '../../ui/FittedTooltip';
import { CopyIcon, FolderIcon, FolderPlusIcon, HomeIcon, TrashIcon } from '../../ui/Icons';
import { ErrorToast } from '../../ui/ErrorToast';
import { reportErrorToast } from '../../ui/errorNotices';
import Popup from '../../ui/Popup';
import InfoHint from '../../ui/InfoHint';
import TipAnchor from '../../ui/TipAnchor';
import Dropdown, { popupBox } from '../../ui/Dropdown';
import { SkeletonRows } from '../../ui/Skeleton';
import { RenderingField } from './rendering/RenderingField';
import type { PageRenderingHost } from './rendering/renderingHost';
import './pageSettings.css';

export interface PageSettingsHost {
  /** Works out what a step would do, for the confirm; undefined where the host cannot (the step then applies at once). */
  readonly plan: ((request: PageSettingsRequest) => Promise<Result<PageSettingsSummary>>) | undefined;
  /** Applies a step: the host records its undo, rescans and opens the right page. */
  readonly apply: (request: PageSettingsRequest) => Promise<Result<void>>;
  /** Why the host cannot swap the homepage, duplicate or delete; undefined where it can. */
  readonly unavailable: Described | undefined;
}

export interface PageSettingsDialogProps {
  readonly page: ScanPage;
  readonly pages: readonly ScanPage[];
  readonly folders: readonly string[];
  readonly host: PageSettingsHost;
  /** What the person's role allows (shared/properties/projectRoles.ts). */
  readonly allowed: { readonly rename: boolean; readonly create: boolean; readonly remove: boolean };
  /** Locale folders of the project's i18n config, when the host knows them. */
  readonly locales?: readonly string[];
  /** The Layout props section's content, drawn by the host; undefined leaves the section out. */
  readonly layoutProps?: ReactNode;
  /** The Template section's content for a CMS template page; undefined leaves the section out. */
  readonly template?: ReactNode;
  /** How the page is built and what the host can change about it; undefined leaves the Rendering section out. */
  readonly rendering?: PageRenderingHost | undefined;
  readonly close: () => void;
}

type Action =
  | { readonly kind: 'rename'; readonly to: string }
  | { readonly kind: 'home'; readonly moves: HomeSwapMoves }
  | { readonly kind: 'remove' }
  | { readonly kind: 'duplicate' };

type Step =
  | { readonly kind: 'settings' }
  | { readonly kind: 'planning'; readonly action: Action }
  | { readonly kind: 'confirm'; readonly action: Action; readonly summary: PageSettingsSummary }
  | { readonly kind: 'applying'; readonly action: Action };

export function PageSettingsDialog(props: PageSettingsDialogProps) {
  const translate = useTranslate();
  const model = usePageSettings(props);
  const name = pageDisplayLabel(props.page, translate);
  const title = translate('pages.settings.title', { name });
  return (
    <Popup className="modal page-settings" label={title} onClose={props.close} dismissible={!model.busy}>
      {({ close }) => (
        <>
          <div className="page-settings-header">
            <ClippedLine className="page-settings-title" text={title} />
            <div className="page-settings-place">
              <ClippedLine className="page-settings-route" text={props.page.route} label={translate('pages.sample.address') + ': ' + props.page.route} />
              {isHomePage(props.page.name) && <HomeBadge />}
            </div>
          </div>
          <div className="page-settings-body">
            {inSections(model.step) ? <SettingsSections model={model} props={props} /> : <ConfirmStep model={model} props={props} />}
            <ErrorToast message={model.problem} />
          </div>
          <div className="modal-footer modal-footer-filled page-settings-footer">
            {inSections(model.step) ? <PageActions model={model} props={props} close={close} /> : <ConfirmButtons model={model} />}
          </div>
        </>
      )}
    </Popup>
  );
}

// One line that ends in an ellipsis; only while it is cut does it carry the whole text as a tip, because a tip that repeats
// what is already readable is noise. Measured under the pointer, where it is needed, so nothing watches the layout.
function ClippedLine({ className, text, label }: { readonly className: string; readonly text: string; readonly label?: string }) {
  const measure = (event: MouseEvent<HTMLDivElement>) => {
    const line = event.currentTarget;
    line.dataset['tooltip'] = line.scrollWidth > line.clientWidth ? text : '';
  };
  return (
    <div className={className} aria-label={label} onMouseEnter={measure}>
      {text}
    </div>
  );
}

type Model = ReturnType<typeof usePageSettings>;

// A move and a homepage swap are confirmed in a popover beside their control; a deletion takes the dialog's body.
function inSections(step: Step): boolean {
  return step.kind === 'settings' || step.action.kind === 'rename' || step.action.kind === 'home';
}

function usePageSettings(props: PageSettingsDialogProps) {
  const translateDescribed = useTranslateDescribed();
  const [step, setStep] = useState<Step>({ kind: 'settings' });
  const [problem, setProblem] = useState<Described | undefined>(undefined);
  const pending = useRef(false);
  // The number of the question being asked. Main cannot be told to stop looking for links, so a question that is cancelled,
  // or whose page or dialog is gone, moves this on instead: the answer that still comes finds another number and is dropped.
  const question = useRef(0);
  // The footer's Delete is replaced while a deletion is asked about: when the footer comes back, it takes the focus back.
  const refocusDelete = useRef(false);
  const busy = step.kind === 'planning' || step.kind === 'applying';
  useEffect(
    () => () => {
      question.current += 1;
      pending.current = false;
      // What is being written stays shown until it is done; anything only asked was about the page that is gone.
      setStep((current) => (current.kind === 'applying' ? current : { kind: 'settings' }));
    },
    [props.page.name],
  );
  const requestOf = (action: Action): PageSettingsRequest => {
    switch (action.kind) {
      case 'rename':
        return { kind: 'rename', from: props.page.name, to: action.to };
      case 'home':
        return { kind: 'home', page: props.page.name };
      case 'remove':
        return { kind: 'remove', page: props.page.name };
      case 'duplicate':
        return { kind: 'duplicate', page: props.page.name };
      default: {
        const exhaustive: never = action;
        return exhaustive;
      }
    }
  };
  const apply = async (action: Action): Promise<void> => {
    setStep({ kind: 'applying', action });
    const done = await props.host.apply(requestOf(action));
    if (done.ok) {
      setStep({ kind: 'settings' });
      props.close();
      return;
    }
    setProblem(done.error);
    setStep({ kind: 'settings' });
  };
  // Asks main what the step would do, then shows it; a host that cannot plan applies at once.
  const begin = async (action: Action): Promise<void> => {
    if (pending.current) {
      return;
    }
    pending.current = true;
    question.current += 1;
    const asked = question.current;
    refocusDelete.current = action.kind === 'remove';
    setProblem(undefined);
    try {
      const plan = props.host.plan;
      if (plan === undefined || action.kind === 'duplicate') {
        await apply(action);
        return;
      }
      setStep({ kind: 'planning', action });
      const planned = await plan(requestOf(action));
      if (question.current !== asked) {
        return;
      }
      if (planned.ok) {
        setStep({ kind: 'confirm', action, summary: planned.value });
      } else {
        setProblem(planned.error);
        setStep({ kind: 'settings' });
      }
    } finally {
      // A dropped question no longer holds the lock: a newer one may.
      if (question.current === asked) {
        pending.current = false;
      }
    }
  };
  // Takes back a question, also while its links are still looked for; what is already being written cannot be taken back.
  const cancel = (): void => {
    if (step.kind === 'applying') {
      return;
    }
    question.current += 1;
    pending.current = false;
    setStep({ kind: 'settings' });
  };
  const confirm = async (): Promise<void> => {
    if (step.kind !== 'confirm' || pending.current) {
      return;
    }
    pending.current = true;
    try {
      await apply(step.action);
    } finally {
      pending.current = false;
    }
  };
  return {
    step,
    busy,
    problem: problem === undefined ? undefined : translateDescribed(problem),
    begin,
    confirm,
    cancel,
    refocusDelete,
  };
}

// The footer while the settings show: what can be done with the whole page, quiet, then Close.
function PageActions({ model, props, close }: { readonly model: Model; readonly props: PageSettingsDialogProps; readonly close: () => void }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const home = isHomePage(props.page.name);
  const unavailable = props.host.unavailable === undefined ? undefined : translateDescribed(props.host.unavailable);
  const { refocusDelete } = model;
  const actions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (refocusDelete.current) {
      refocusDelete.current = false;
      actions.current?.querySelector<HTMLButtonElement>('.page-settings-delete')?.focus();
    }
  }, [refocusDelete]);
  return (
    <>
      <div ref={actions} className="page-settings-actions">
        {props.allowed.create && (
          <PageAction
            label={translate('pages.settings.duplicate.short')}
            name={translate('pages.settings.duplicate')}
            reason={unavailable}
            disabled={model.busy}
            onClick={() => void model.begin({ kind: 'duplicate' })}
          >
            <CopyIcon size={13} />
          </PageAction>
        )}
        {props.allowed.remove && (
          <PageAction
            className="page-settings-delete"
            label={translate('pages.select.delete')}
            name={translate('pages.settings.delete')}
            reason={home ? translate('pages.settings.delete.homeRefused') : unavailable}
            disabled={model.busy}
            onClick={() => void model.begin({ kind: 'remove' })}
          >
            <TrashIcon size={13} />
          </PageAction>
        )}
      </div>
      <button type="button" className="page-settings-close" disabled={model.busy} onClick={close}>
        {translate('ui.close')}
      </button>
    </>
  );
}

// A quiet button with an icon and one word; its name says the whole action. A reason disables it and becomes its tip.
function PageAction(props: {
  readonly className?: string;
  readonly label: string;
  readonly name: string;
  readonly reason: string | undefined;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <TipAnchor text={props.reason}>
      <button
        type="button"
        className={'ghost page-settings-action' + (props.className === undefined ? '' : ' ' + props.className)}
        aria-label={props.reason === undefined ? props.name : props.name + ' · ' + props.reason}
        disabled={props.disabled || props.reason !== undefined}
        onClick={props.onClick}
      >
        {props.children}
        <span>{props.label}</span>
      </button>
    </TipAnchor>
  );
}

function SettingsSections({ model, props }: { readonly model: Model; readonly props: PageSettingsDialogProps }) {
  const translate = useTranslate();
  const home = isHomePage(props.page.name);
  const general = !home || props.rendering !== undefined;
  return (
    <>
      {general && (
        <section className="page-settings-section page-settings-general" aria-label={translate('pages.settings.section.general')}>
          {!home && <AddressFields key={props.page.name} model={model} props={props} />}
          {props.rendering !== undefined && (
            <div className="props-field">
              <label>{translate('pages.rendering.label')}</label>
              <RenderingField page={props.page} host={props.rendering} disabled={model.busy || !props.allowed.rename} />
            </div>
          )}
          {/* A dynamic route cannot be the homepage, so its page is not offered it. */}
          {!home && !props.page.name.includes('[') && <HomeButton model={model} props={props} />}
        </section>
      )}
      {props.layoutProps !== undefined && (
        <section className="page-settings-section page-settings-layout">
          <h3>{translate('pages.settings.section.layout')}</h3>
          {props.layoutProps}
        </section>
      )}
      {props.template !== undefined && (
        <section className="page-settings-section">
          <h3>{translate('pages.settings.section.template')}</h3>
          {props.template}
        </section>
      )}
    </>
  );
}

function HomeBadge() {
  const translate = useTranslate();
  return (
    <TipAnchor text={translate('pages.settings.home.isHome')}>
      <span className="page-settings-badge">
        <HomeIcon size={11} />
        {translate('pages.settings.homeBadge')}
      </span>
    </TipAnchor>
  );
}

// The URL name and the folder: changing either (the name committed by Enter or by leaving the field, a folder
// picked or made in the dropdown) offers the move in a popover beside the field, with what it rewrites. Cancel puts
// both back. The header shows where the page is until the move is confirmed. A dynamic route's name is its pattern, so
// only its folder changes here.
function AddressFields({ model, props }: { readonly model: Model; readonly props: PageSettingsDialogProps }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const id = useId();
  const original = urlNameOf(props.page.name);
  const originalFolder = folderOf(props.page.name);
  const dynamic = props.page.name.includes('[');
  const [name, setName] = useState(original);
  const [folder, setFolder] = useState(originalFolder);
  // A folder made in the dropdown exists only here until a page moves into it: cancelling leaves nothing on disk.
  const [made, setMade] = useState<string | undefined>(undefined);
  const anchor = useRef<HTMLDivElement>(null);
  const justMade = useRef<string | undefined>(undefined);
  const toasted = useRef<string | undefined>(undefined);
  const known = made === undefined ? props.folders : [...props.folders, made];
  const inventory = { pages: props.pages.map((page) => page.name), folders: known };
  // A folder made in this same gesture is not in `known` until the next render: it is checked as known already.
  const check = (typed: string, chosen: string) => {
    const folders = inventory.folders.includes(chosen) || chosen !== justMade.current ? inventory.folders : [...inventory.folders, chosen];
    return checkUrlName(props.page.name, dynamic ? original : typed, { ...inventory, folders }, { folder: chosen });
  };
  const current = check(name, folder);
  const offer = (typed: string, chosen: string) => {
    const next = check(typed, chosen);
    if (next.kind === 'valid' && props.allowed.rename && !model.busy) {
      void model.begin({ kind: 'rename', to: next.change.to });
    }
    // Committing a refused name says why once; typing toward a valid one stays quiet, the field's error look shows the state.
    // Enter and then leaving the field commit the same text twice: the reason is said once per text.
    const said = `${typed}\n${chosen}`;
    if (next.kind === 'invalid' && toasted.current !== said) {
      toasted.current = said;
      reportErrorToast(translateDescribed(next.problem));
    }
    if (next.kind === 'valid') {
      toasted.current = undefined;
    }
  };
  const field = (
    <input
      id={id}
      value={dynamic ? original : name}
      readOnly={dynamic}
      maxLength={200}
      spellCheck={false}
      disabled={!props.allowed.rename || model.busy}
      // Opening the dialog is not renaming the page: a stray key must not change the address, and a template's pattern would
      // open with its explanation over the fields. The first focus goes to the next control.
      data-no-first-focus=""
      aria-invalid={current.kind === 'invalid'}
      onChange={(event) => setName(event.currentTarget.value)}
      onBlur={() => offer(name, folder)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          offer(name, folder);
        }
      }}
    />
  );
  const revert = () => {
    setName(original);
    setFolder(originalFolder);
    model.cancel();
  };
  const offered = model.step.kind !== 'settings' && model.step.action.kind === 'rename' ? model.step : undefined;
  const folders = [...known].sort((left, right) => left.localeCompare(right));
  const options = [
    { value: '', label: translate('pages.settings.folder.root'), icon: <FolderIcon size={13} /> },
    ...folders.map((entry) => ({ value: entry, label: '/' + entry, icon: <FolderIcon size={13} /> })),
  ];
  return (
    // Each field is a `props-field`, the Layout props' own field: one label style and one rhythm for the whole dialog.
    <div className="page-settings-move-fields" ref={anchor}>
      <div className="props-field">
        <label htmlFor={id}>{translate('pages.rename.urlName')}</label>
        {dynamic ? <TipAnchor text={translate('pages.settings.slug.dynamic')}>{field}</TipAnchor> : field}
      </div>
      <div className="props-field">
        <label>{translate('pages.settings.folder')}</label>
        <Dropdown
          className="page-settings-folder"
          ariaLabel={translate('pages.settings.folder')}
          value={folder}
          disabled={!props.allowed.rename || model.busy}
          options={options}
          createRow={{
            label: translate('pages.settings.folder.new'),
            icon: <FolderPlusIcon size={13} />,
            placeholder: translate('pages.settings.folder.placeholder'),
            validate: (text) => {
              const typed = checkNewFolder(text, inventory);
              return typed.kind === 'valid' ? undefined : translateDescribed(typed.problem);
            },
            onCreate: (text) => {
              const typed = checkNewFolder(text, inventory);
              const created = typed.kind === 'valid' ? typed.folder : text.trim();
              justMade.current = created;
              setMade(created);
              return created;
            },
          }}
          onChange={(chosen) => {
            setFolder(chosen);
            if (chosen !== folder) {
              offer(name, chosen);
            }
          }}
        />
      </div>
      {offered !== undefined && anchor.current !== null && (
        <StepPopover
          step={offered}
          anchor={anchor.current}
          props={props}
          confirmLabel={translate('pages.settings.move.confirm')}
          confirm={() => void model.confirm()}
          cancel={revert}
        />
      )}
    </div>
  );
}

// Where a step's popover sits: under its control (above when the window has more room there, the Dropdown's own
// rule), its left edge on the control's and kept inside the window.
const STEP_POPOVER_WIDTH_PX = 320;
const STEP_POPOVER_HEIGHT_PX = 280;
const STEP_POPOVER_EDGE_PX = 16;
function stepPopoverPlace(anchor: HTMLElement): CSSProperties {
  const rect = anchor.getBoundingClientRect();
  const leftMax = Math.max(STEP_POPOVER_EDGE_PX, window.innerWidth - STEP_POPOVER_WIDTH_PX - STEP_POPOVER_EDGE_PX);
  const left = Math.min(Math.max(rect.left, STEP_POPOVER_EDGE_PX), leftMax);
  assert(left >= STEP_POPOVER_EDGE_PX, 'A step popover stays inside the window on the left');
  return { position: 'fixed', left, ...popupBox(rect, STEP_POPOVER_HEIGHT_PX, window.innerHeight) };
}

// A step's confirm, anchored beside the control that asked for it (the fields for a move, the button for a homepage
// swap): what moves where, the links it rewrites and the lines to check by hand, from main's plan. Nothing is written
// until it is confirmed. Enter confirms; Escape or a press outside cancels.
function StepPopover(props: {
  readonly step: Exclude<Step, { readonly kind: 'settings' }>;
  readonly anchor: HTMLElement;
  readonly props: PageSettingsDialogProps;
  readonly confirmLabel: string;
  readonly confirm: () => void;
  readonly cancel: () => void;
}) {
  const translate = useTranslate();
  const summary = props.step.kind === 'confirm' ? props.step.summary : undefined;
  const ready = props.step.kind === 'confirm';
  return (
    <Popup
      mode="popover"
      anchor={props.anchor}
      onClose={props.cancel}
      dismissible={props.step.kind !== 'applying'}
      className="page-settings-move"
      role="dialog"
      style={stepPopoverPlace(props.anchor)}
    >
      <div
        className="page-settings-move-body"
        tabIndex={-1}
        ref={(element) => element?.focus()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && ready) {
            event.preventDefault();
            props.confirm();
          }
        }}
      >
        <div className="page-settings-confirm-title">{confirmTitle(props.step.action, props.props, translate)}</div>
        {summary === undefined ? (
          <SkeletonRows count={2} />
        ) : (
          <>
            <ul className="page-settings-bullets">
              {confirmLines(props.step.action, summary, props.props, translate).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <ReviewList summary={summary} />
          </>
        )}
        <div className="page-settings-confirm-buttons">
          <button type="button" disabled={props.step.kind === 'applying'} onClick={props.cancel}>
            {translate('ui.cancel')}
          </button>
          <button type="button" className="primary" disabled={!ready} onClick={props.confirm}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </Popup>
  );
}

// "Make this page the homepage": one filled row the size of a field, holding the button and a '?' that says what the swap
// does, so it ends where the fields end. What it replaces, or why it cannot, is the button's own tooltip.
function HomeButton({ model, props }: { readonly model: Model; readonly props: PageSettingsDialogProps }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const tooltip = useDelayedTooltip();
  const host = useRef<HTMLSpanElement>(null);
  const swap = homeSwapPlan(props.page.name, { pages: props.pages.map((page) => page.name), locales: props.locales ?? [] });
  const current = props.pages.find((page) => isHomePage(page.name));
  const unavailable = props.host.unavailable;
  const reason = !swap.ok ? translateDescribed(homeSwapRefusalText(swap.error)) : unavailable === undefined ? undefined : translateDescribed(unavailable);
  const replaces = current === undefined ? undefined : translate('pages.settings.home.replaces', { name: pageDisplayLabel(current, translate) });
  const tip = reason ?? replaces;
  const offered = model.step.kind !== 'settings' && model.step.action.kind === 'home' ? model.step : undefined;
  return (
    <div className="page-settings-home-row">
      <span ref={host} className="page-settings-tip page-settings-home-button" onMouseEnter={tooltip.show} onMouseLeave={tooltip.hide}>
        <button
          type="button"
          className="page-settings-home-action"
          aria-description={tip}
          disabled={model.busy || !props.allowed.rename || reason !== undefined}
          onClick={() => {
            if (swap.ok) {
              void model.begin({ kind: 'home', moves: swap.value });
            }
          }}
        >
          <HomeIcon size={12} />
          {translate('pages.settings.home.make')}
        </button>
        {offered !== undefined && host.current !== null && (
          <StepPopover
            step={offered}
            anchor={host.current}
            props={props}
            confirmLabel={translate('pages.settings.home.confirm')}
            confirm={() => void model.confirm()}
            cancel={model.cancel}
          />
        )}
        {tooltip.value !== undefined &&
          tip !== undefined &&
          createPortal(
            <FittedTooltip role="tooltip" anchor={tooltip.value} control={host.current ?? undefined}>
              {tip}
            </FittedTooltip>,
            tooltipHost(host.current ?? undefined),
          )}
      </span>
      <InfoHint mark="help" text={translate('pages.settings.home.help')} label={translate('pages.settings.home.make')} />
    </div>
  );
}

// What a deletion would do, in place of the settings. It takes the focus when it opens: the button that opened it is gone
// from the footer, and a screen reader should read the question before its answers, which come next in the tab order.
function ConfirmStep({ model, props }: { readonly model: Model; readonly props: PageSettingsDialogProps }) {
  const translate = useTranslate();
  const { step } = model;
  const titleId = useId();
  const question = useRef<HTMLDivElement>(null);
  useEffect(() => question.current?.focus(), []);
  if (step.kind === 'settings') {
    return undefined;
  }
  const summary = step.kind === 'confirm' ? step.summary : undefined;
  return (
    <div ref={question} className="page-settings-confirm" role="group" aria-labelledby={titleId} tabIndex={-1}>
      <div id={titleId} className="page-settings-confirm-title">
        {confirmTitle(step.action, props, translate)}
      </div>
      {summary === undefined ? (
        <SkeletonRows count={3} />
      ) : (
        <>
          <ul className="page-settings-bullets">
            {confirmLines(step.action, summary, props, translate).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <ReviewList summary={summary} />
        </>
      )}
    </div>
  );
}

// The footer while a deletion is asked about.
function ConfirmButtons({ model }: { readonly model: Model }) {
  const translate = useTranslate();
  const { step } = model;
  if (step.kind === 'settings') {
    return undefined;
  }
  const removes = step.action.kind === 'remove';
  return (
    <>
      <button type="button" disabled={step.kind === 'applying'} onClick={model.cancel}>
        {translate('ui.cancel')}
      </button>
      <button type="button" className={removes ? 'danger' : 'primary'} disabled={step.kind !== 'confirm'} onClick={() => void model.confirm()}>
        {removes ? translate('pages.settings.confirm.delete') : translate('pages.settings.confirm.confirm')}
      </button>
    </>
  );
}

/** Places drawn at a time; the rest come as the list is scrolled. */
const REVIEWS_BATCH = 100;

function ReviewList({ summary }: { readonly summary: PageSettingsSummary }) {
  const translate = useTranslate();
  const { shown, more, rootRef, sentinelRef } = useGrowingSlice('reviews', summary.reviews.length, REVIEWS_BATCH);
  if (summary.reviews.length === 0) {
    return undefined;
  }
  return (
    <div className="page-settings-review">
      <div className="page-settings-note">{translate('pages.settings.confirm.review')}</div>
      <ul ref={rootRef}>
        {summary.reviews.slice(0, shown).map((review) => (
          <li key={review.file + ':' + review.line}>
            <span className="page-settings-review-place">
              <span>{review.file}</span>
              <span>:{review.line}</span>
            </span>
            <span className="page-settings-review-text">{review.text}</span>
          </li>
        ))}
        {more && <li ref={sentinelRef} aria-hidden="true" />}
      </ul>
    </div>
  );
}

type Translate = ReturnType<typeof useTranslate>;

function confirmTitle(action: Action, props: PageSettingsDialogProps, translate: Translate): string {
  const name = pageDisplayLabel(props.page, translate);
  switch (action.kind) {
    case 'rename':
      return translate('pages.settings.confirm.renameTitle', { url: pageURLPath(action.to) });
    case 'home':
      return translate('pages.settings.confirm.homeTitle', { name });
    case 'remove':
      return translate('pages.settings.confirm.deleteTitle', { name });
    case 'duplicate':
      return translate('pages.settings.duplicate');
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/** The confirm's short lines: what moves, how many links change, and that nothing else does. */
export function confirmLines(
  action: Action,
  summary: PageSettingsSummary,
  props: Pick<PageSettingsDialogProps, 'page' | 'pages'>,
  translate: Translate,
): readonly string[] {
  const files = translate('pages.settings.confirm.fileCount', { count: summary.files });
  const links = summary.links === 0 ? translate('pages.settings.confirm.noLinks') : translate('pages.settings.confirm.links', { count: summary.links, files });
  switch (action.kind) {
    case 'rename':
      return [
        translate('pages.settings.confirm.renameMoves', { from: props.page.route, to: pageURLPath(action.to) }),
        links,
        translate('pages.settings.confirm.nothingElse'),
      ];
    case 'home': {
      const name = pageDisplayLabel(props.page, translate);
      const home = props.pages.find((page) => page.name === action.moves.home.from);
      const homeName = home === undefined ? translate('ui.page.home') : pageDisplayLabel(home, translate);
      return [
        translate('pages.settings.confirm.homeBecomes', { name, file: 'src/pages/' + action.moves.page.to }),
        translate('pages.settings.confirm.oldHomeBecomes', {
          name: homeName,
          url: pageURLPath(action.moves.home.to),
          file: 'src/pages/' + action.moves.home.to,
        }),
        links,
        translate('pages.settings.confirm.nothingElse'),
      ];
    }
    case 'remove': {
      const lines = [translate('pages.settings.confirm.deleteFile', { file: 'src/pages/' + props.page.name })];
      if (/^(404|500)\./.test(props.page.name)) {
        lines.push(translate('pages.settings.confirm.deleteErrorPage'));
      }
      lines.push(
        summary.links === 0 ? translate('pages.settings.confirm.deleteNoLinks') : translate('pages.settings.confirm.deleteLinks', { count: summary.links }),
      );
      return lines;
    }
    case 'duplicate':
      return [];
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}
