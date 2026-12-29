import { useTranslate } from '../../lib/i18n/useTranslate';
import type { PasteImportImage } from '../../../shared/properties/pasteImport';
import { assetValueFor } from '../../ui/assetPath';
import { reportPastedImagesFailed, savePastedImages } from '../../ui/pastedImages';
import { editingOffFor } from '../../lib/editorGate';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import type { CanvasTextBreaks, CanvasTextRefusal } from '../../../shared/properties/canvasText';
import { ENGLISH_TRANSLATE } from '../../../shared/properties/i18n/englishTranslator';
import { cmsTransport } from '../../ipc/editorEnvironment';
import { noteCanvasRichHistory, noteCanvasTextEditing } from '../../editor/canvasTextFocus';
import type { CanvasEditFormat, CanvasTextEdit } from './canvasTextSource';
import type { BoundTextBlockReason } from '../../editor/boundText';
import { useEffect, useRef, type RefObject } from 'react';
import { canvasTextUnfolded, parseCanvasTextEvent, type CanvasRichEditName, type CanvasTextCatalog } from '../../../shared/properties/canvasText';
import { applyCanvasText, applyCanvasTexts, canvasTextNodes, canvasTextPlans, type CanvasSourceNode } from './canvasTextSource';
import { createCanvasTextOverlay } from './canvasTextOverlay';
import { onCanvasTextRefresh } from './canvasTextRefresh';
import { createCanvasRichSaver, richOwnerOf, type CanvasRichEdit, type CanvasRichSave, type CanvasRichSaveHost, type RichWritten } from './canvasRichSave';
import { reportErrorToast } from '../../ui/errorNotices';
import { canvasSourceCue, clearCanvasSourceCue } from '../../ui/canvasTextSourceCue';
import {
  canvasTextFocus,
  parseCanvasTextOverlay,
  parseCanvasTextSelection,
  textFocusCopy,
  type CanvasTextBox,
  type CanvasTextSelection,
  type CanvasTextSelectionRange,
} from '../../../shared/properties/canvasTextOverlay';
import { canvasRichPlus, canvasTextSelection, clearCanvasTextSelection, type CanvasFormatAction, type CanvasFormatState } from './canvasTextSelection';
import { canvasTextDraft, clearCanvasTextDraft, canvasTypedText, type CanvasTextDraft } from '../../ui/canvasTextDraft';
import { clearLiveContent, setLiveContent } from '../../ui/liveContent';

export interface CanvasTextDocument {
  readonly projectPath: string;
  readonly file: string;
  readonly source: string;
  readonly nodes: readonly CanvasSourceNode[];
  readonly pathFor: (id: string) => string | undefined;
  /** Writes the page's source. `position` is where the edit is, whose element is then selected; undefined keeps the selection. */
  readonly apply: (source: string, position: number | undefined) => Promise<void>;
  readonly report: (message: string) => void;
  readonly loadContent: (document: CanvasTextDocument) => Promise<readonly CanvasTextEdit[]>;
  /**
   * What the content edits are read from besides the page — the project's
   * components, for the text their props show. A new value rebuilds the
   * catalog, so editing a component's template never leaves its text stale.
   */
  readonly components?: unknown;
  /** The selected node's page path. Absent: no component text is marked. */
  readonly focus?: readonly string[] | undefined;
  /** The Content field's formatting, for words selected on the canvas. Absent: no bar. */
  readonly format?: CanvasTextFormatter | undefined;
  /** What Enter types in the text at a page path, from its component's editing settings. Absent: Enter finishes, as before. */
  readonly breaks?: ((textPath: string) => { readonly breaks: CanvasTextBreaks; readonly richRoot?: string } | undefined) | undefined;
  /** The page paths of the instances whose blocks are edited as rich text, with words or without. */
  readonly richBoxes?: (() => readonly string[]) | undefined;
  /** What `breaks` is read from (the editing settings); a new value rebuilds the catalog, as `components` does. */
  readonly settings?: unknown;
}
export interface CanvasTextFormatter {
  /** The lit buttons for a text node, or undefined when it cannot be formatted. */
  readonly states: (textId: string) => CanvasFormatState | undefined;
  /** One press over [start, end) of the text, which reads `value`. False: nothing changed. */
  readonly apply: (textId: string, selection: { readonly start: number; readonly end: number; readonly value: string }, action: CanvasFormatAction) => boolean;
  /**
   * Words typed with line breaks (`\n`) saved as markup: `line` as `<br>` where each was typed, `rich` as a new
   * paragraph split at each one. False: the content cannot be laid out so, and nothing was written.
   */
  readonly breaks?: (textId: string, breaks: CanvasTextBreaks, value: string) => boolean;
  /** The node whose children a canvas edit of this text writes (what `richText` writes over). */
  readonly contentOwner?: (textId: string, breaks: CanvasTextBreaks | undefined) => string | undefined;
  /** A node's content as rich text, or undefined when it holds more than that. */
  readonly content?: (ownerId: string) => string | undefined;
  /**
   * Rich text the canvas left, written as the content of `ownerId`. `bases` is what the editor started from: content
   * that matches none of them changed meanwhile and is not written over (`conflict`).
   */
  readonly richText?: (ownerId: string, html: string, bases: readonly string[]) => RichWritten;
}
interface Options {
  readonly document: CanvasTextDocument | undefined;
  readonly frame: RefObject<HTMLIFrameElement>;
  readonly url: string | undefined;
  readonly post: (message: unknown) => void;
  /** The selected node's copy, as the selection outline is drawn on (PreviewOverlays `selOcc`); undefined means every copy. */
  readonly occurrence: number | undefined;
  readonly subscribeLoad: (listener: () => void) => () => void;
  /** Words the notices this module raises; English when absent (tests). */
  readonly translate?: Translator | undefined;
}

export function useCanvasText(options: Options): void {
  const translate = useTranslate();
  const current = useRef(options);
  current.current = { ...options, translate };
  const endingRef = useRef(new Set<string>());
  const ending = endingRef.current;
  // One for as long as the canvas lives: a save outlives the catalog it was typed under.
  const richRef = useRef<ReturnType<typeof createCanvasRichSaver>>();
  richRef.current ??= createCanvasRichSaver();
  const richSaver = richRef.current;
  const document = options.document;
  const file = document?.file;
  const source = document?.source;
  const components = document?.components;
  const settings = document?.settings;
  useEffect(() => startCanvasText(current, richSaver, ending), [file, source, components, settings, richSaver, ending]);
  const focus = (document?.focus ?? []).join('\n');
  const occurrence = options.occurrence;
  useEffect(() => startCanvasFocus(current, focus, occurrence), [focus, occurrence]);
}

// The frame learns the selection separately from the catalog: selecting is
// frequent, and rebuilding the catalog would reread every component.
function startCanvasFocus(current: RefObject<Options>, focus: string, occurrence: number | undefined) {
  const paths = focus === '' ? [] : focus.split('\n');
  const message = canvasTextFocus(paths, textFocusCopy(occurrence));
  const send = () => current.current?.post(message);
  send();
  return current.current?.subscribeLoad(send);
}

/** How long a session that closed an open edit waits for the frame to answer: one message each way. */
const ENDING_ANSWER_MS = 5_000;

// `ending` holds the sessions that still answer for an edit they closed: their save is theirs, not a stale one.
function startCanvasText(current: RefObject<Options>, richSaver: ReturnType<typeof createCanvasRichSaver>, ending: Set<string>) {
  const initial = current.current?.document;
  if (!initial) {
    return;
  }
  const session = crypto.randomUUID();
  let disposed = false;
  let catalog: CanvasTextCatalog | undefined;
  let plans: readonly CanvasTextEdit[] = [];
  let revision = 0;
  const overlay = createCanvasTextOverlay({
    target: (key) => plans.find((plan) => plan.target.key === key)?.target,
    post: (message) => current.current?.post(message),
  });
  const send = () => catalog && current.current?.post(catalog);
  const refresh = () => {
    revision = (revision + 1) % 1_000_000;
    const version = revision;
    overlay.closeContent();
    void publishCanvasTextSession(initial, session, version, (ready) => {
      if (!disposed && version === revision) {
        plans = ready.plans;
        catalog = ready.catalog;
        send();
      }
    }).catch((error: unknown) => initial.report(String(error)));
  };
  refresh();
  const unsubscribeContent = cmsTransport.onCmsChanged(refresh);
  const unsubscribeRefresh = onCanvasTextRefresh(refresh);
  const unsubscribe = current.current?.subscribeLoad(send);
  const receive = createCanvasTextReceiver({
    current,
    initial,
    session,
    overlay,
    richSaver,
    ending,
    plans: () => plans,
  });
  window.addEventListener('message', receive);
  return () => {
    disposed = true;
    if (overlay.close()) {
      receiveLastEdit({ current, session, ending, receive });
    }
    clearCanvasTextDraft(session);
    clearCanvasTextSelection(session);
    // An editor that outlives this catalog says its content again under the next one.
    clearLiveContent(session);
    // The `+` is not cleared here: the frame's rich text editor outlives a rebuilt catalog, and says when it closes.
    unsubscribeContent();
    unsubscribeRefresh();
    clearCanvasSourceCue(session);
    if (catalog) {
      current.current?.post({ ...catalog, session: crypto.randomUUID(), targets: [] });
    }
    unsubscribe?.();
    window.removeEventListener('message', receive);
  };
}

// The catalog is rebuilt when anything it is made from changes: a component, a setting, the page itself. An edit open at
// that moment is closed, and its words come back under this session after its own listener is gone. While the page's
// source is the same they are saved by the plans they were typed against; otherwise `receive` says they were not.
function receiveLastEdit(options: {
  readonly current: RefObject<Options>;
  readonly session: string;
  readonly ending: Set<string>;
  readonly receive: (event: MessageEvent<unknown>) => void;
}) {
  const { session, ending, receive } = options;
  const answer = (event: MessageEvent<unknown>) => {
    const message = canvasTextMessage(event, options.current.current ?? undefined);
    if (message?.type === 'avb:text-save' && message.session === session) {
      receive(event);
    } else if (message?.type === 'avb:text-inactive' && message.session === session) {
      // Said here as well as by a live session, or the menu's Undo would stay with an editor that is gone.
      noteCanvasTextEditing('inactive');
      stop();
    }
  };
  const stop = () => {
    clearTimeout(timer);
    ending.delete(session);
    window.removeEventListener('message', answer);
  };
  const timer = setTimeout(stop, ENDING_ANSWER_MS);
  ending.add(session);
  window.addEventListener('message', answer);
}

interface CanvasTextReceiverOptions {
  readonly current: RefObject<Options>;
  readonly initial: CanvasTextDocument;
  readonly session: string;
  readonly overlay: ReturnType<typeof createCanvasTextOverlay>;
  readonly richSaver: ReturnType<typeof createCanvasRichSaver>;
  readonly ending: ReadonlySet<string>;
  readonly plans: () => readonly CanvasTextEdit[];
}

function createCanvasTextReceiver(options: CanvasTextReceiverOptions) {
  let busy = false;
  // A formatting press owns the session from the press until the editor
  // closes: its own edit carries the typed text, so the save the editor posts
  // on its way out would be a second, conflicting write of the same words.
  const takeover: Takeover = { key: undefined, linking: false };
  const nodes = new Map(canvasTextNodes(options.initial.nodes).map(({ node }) => [node.id ? options.initial.pathFor(node.id) : undefined, node]));
  return (event: MessageEvent<unknown>) => {
    const message = canvasTextSessionMessage(event, options);
    if (!message) {
      return;
    }
    if (message.type === 'avb:text-active' || message.type === 'avb:text-inactive') {
      noteCanvasTextEditing(message.type === 'avb:text-active' ? 'active' : 'inactive');
      noteCanvasRichHistory(
        message.type === 'avb:text-active' && message.blocks === true
          ? (step) => options.current.current?.post({ type: 'avb:rich-history', session: options.session, step })
          : undefined,
      );
      options.overlay.receive(message);
      showSourceCue(message, options);
      if (!busy) {
        clearCanvasTextDraft(options.session);
      }
      if (message.type === 'avb:text-inactive') {
        clearLiveContent(options.session);
      }
      if (message.type === 'avb:text-inactive' && !takeover.linking) {
        takeover.key = undefined;
        clearCanvasTextSelection(options.session);
      }
      return;
    }
    if (message.type === 'avb:rich-plus') {
      showRichPlus(message, options);
      return;
    }
    if (message.key === takeover.key) {
      return;
    }
    if (busy) {
      reportUnsaved(message, options, 'preview.text.sourceChanged');
      return;
    }
    if (message.type === 'avb:text-selection') {
      receiveCanvasSelection(message, { ...options, nodes, takeover });
      return;
    }
    if (message.type === 'avb:rich-draft') {
      // By the edit's own name, so rich text opened with no words to name it is followed too.
      options.richSaver.opened(richEditOf(message.edit), options.current.current?.document);
      publishLiveContent(richEditOf(message.edit), message, options);
      return;
    }
    const plan = options.plans().find((entry) => entry.target.key === message.key);
    if (!plan) {
      // CMS text is offered under new keys each time the CMS is read again.
      reportUnsaved(message, options, 'preview.text.sourceChanged');
      return;
    }
    if (message.type === 'avb:text-draft') {
      publishCanvasDraft(plan, nodes.get(plan.target.path), message.value, options);
      return;
    }
    if (savedWithBreaks(plan, message, { ...options, nodes })) {
      return;
    }
    busy = true;
    const draft = canvasTextDraft.get();
    void saveCanvasText(plan, message, options)
      .catch((error: unknown) => {
        options.initial.report(String(error));
        forgetTypedWords(message, options);
      })
      .finally(() => {
        busy = false;
        if (canvasTextDraft.get() === draft) {
          clearCanvasTextDraft(options.session);
        }
      });
  };
}

// Typed words that cannot be written: said, with the words to copy, since the canvas goes back to what the file says.
// Any other message (a draft, a selection) has nothing to lose.
function reportUnsaved(message: CanvasTextMessage, options: Pick<CanvasTextReceiverOptions, 'current'>, why: MessageKey) {
  if (message.type !== 'avb:text-save') {
    return;
  }
  const translate = options.current.current?.translate ?? ENGLISH_TRANSLATE;
  const words = [message, ...(message.also ?? [])].map(({ value }) => value).join('\n');
  reportErrorToast(translate(why), [{ label: translate('structure.menu.copy'), run: () => navigator.clipboard.writeText(words) }]);
  forgetTypedWords(message, options);
}

// The frame shows typed words ahead of their rendering (frameTextNative.ts showTypedWords): none is coming for these.
function forgetTypedWords(message: { readonly session: string; readonly key: string }, options: Pick<CanvasTextReceiverOptions, 'current'>) {
  options.current.current?.post({ type: 'avb:text-unsaved', session: message.session, key: message.key });
}

// The images of a paste typed in the block editor, saved among the project's assets as rich text's images are: under
// src/, written as their paths, which the page turns into imports. The frame is answered for each, and the rest are
// said in one toast.
function saveCanvasImages(
  message: { readonly images: readonly PasteImportImage[]; readonly dropped: number; readonly edit: CanvasRichEditName },
  options: CanvasTextReceiverOptions,
) {
  // The page that sends this runs the project's own code: it is answered only for the page open now, and only where
  // this person may change images.
  const allowed = options.current.current?.document?.file === message.edit.file && editingOffFor('images') === undefined;
  void savePastedImages('optimized', allowed ? message.images : []).then((saved) => {
    for (const { token } of message.images) {
      const path = saved.get(token);
      options.current.current?.post({ type: 'avb:rich-image', token, ...(path === undefined ? {} : { address: assetValueFor(path) }) });
    }
    reportPastedImagesFailed(message.dropped + message.images.length - saved.size, options.current.current?.translate ?? ENGLISH_TRANSLATE);
  });
}

// The block editor's content as it is typed, for whoever shows the node it will be written to (ui/liveContent.ts).
// Nothing is written to the file until the editor saves.
function publishLiveContent(edit: CanvasRichEdit, message: { readonly html: string; readonly caret: readonly number[] }, options: CanvasTextReceiverOptions) {
  const document = options.current.current?.document;
  const nodeID = document === undefined ? undefined : richOwnerOf(edit, document);
  if (nodeID !== undefined) {
    setLiveContent({ owner: options.session, nodeID, html: message.html, caret: message.caret });
  }
}

function wordsOf(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  return Array.from(template.content.childNodes, (node) => node.textContent ?? '').join('\n');
}

function richEditOf(name: CanvasRichEditName) {
  return { edit: name.id, file: name.file, root: name.root, breaks: name.breaks };
}

// Rich text typed in a component instance on the canvas: written as the instance's content, the way the rich text
// dialog writes it, after the host has checked it is plain rich text. One edit, so one undo step.
function saveRichText(save: CanvasRichSave, options: CanvasTextReceiverOptions) {
  const answer = (type: 'avb:rich-refused' | 'avb:rich-settled', edit: string) => options.current.current?.post({ type, edit });
  const host: CanvasRichSaveHost = {
    document: () => options.current.current?.document,
    unchanged: (saved) => answer('avb:rich-settled', saved.edit),
    refused: (why, saved) => {
      const translate = options.current.current?.translate ?? ENGLISH_TRANSLATE;
      const message = translate(why === 'conflict' ? 'preview.text.sourceChanged' : 'preview.text.cannotFormat');
      const report = (options.current.current?.document ?? options.initial).report;
      if (why === 'conflict') {
        // The page's newer content is what the canvas shows now, so the typed words are offered here.
        reportErrorToast(message, [{ label: translate('structure.menu.copy'), run: () => navigator.clipboard.writeText(wordsOf(saved.html)) }]);
      } else {
        report(message);
      }
      answer('avb:rich-refused', saved.edit);
    },
    wait: (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs)),
  };
  void options.richSaver.save(save, host).catch((error: unknown) => {
    // A save that threw is as unsaved as a refused one: said, and the typed words kept.
    options.initial.report(String(error));
    answer('avb:rich-refused', save.edit);
  });
}

// The `+` beside an empty block, placed over the frame in the window's pixels; its choice goes back to the frame.
function showRichPlus(message: { readonly session: string; readonly rect?: CanvasTextBox }, options: CanvasTextReceiverOptions) {
  const frame = options.current.current?.frame.current;
  if (message.rect === undefined || !frame) {
    // Whichever catalog drew the `+`: the frame keeps one rich text editor across catalogs, and it says when it is gone.
    canvasRichPlus.set(undefined);
    return;
  }
  const origin = frame.getBoundingClientRect();
  const scale = frame.clientWidth > 0 ? origin.width / frame.clientWidth : 1;
  // The canvas around the sized frame: left of it is a panel, which the `+` stays clear of.
  const canvas = frame.closest('.frame-sized')?.parentElement?.getBoundingClientRect();
  canvasRichPlus.set({
    session: options.session,
    leftMin: canvas?.left ?? 0,
    box: { x: origin.left + message.rect.x * scale, y: origin.top + message.rect.y * scale, w: message.rect.w * scale, h: message.rect.h * scale },
    // The menu took focus out of the frame; it goes back to the frame first, since a page's script may not take it.
    hold: () => options.current.current?.post({ type: 'avb:rich-hold', session: options.session }),
    resume: () => {
      options.current.current?.frame.current?.focus();
      options.current.current?.post({ type: 'avb:rich-resume', session: options.session });
    },
    choose: (choice) => {
      options.current.current?.frame.current?.focus();
      options.current.current?.post({ type: 'avb:rich-block', session: options.session, choice });
    },
  });
}

// Words typed with line breaks in a text whose component allows them: saved as the markup the breaks stand for, the
// way a format press saves (the element's whole inline content in one edit). Without a break, or for a run saved
// with others, the words save as any text does, so a setting that is off changes nothing.
function savedWithBreaks(
  plan: CanvasTextEdit,
  message: CanvasTextSave,
  options: CanvasTextReceiverOptions & { readonly nodes: ReadonlyMap<string | undefined, CanvasSourceNode> },
): boolean {
  const breaks = plan.target.breaks;
  if (breaks === undefined || message.also !== undefined || !message.value.includes('\n')) {
    return false;
  }
  const node = options.nodes.get(plan.target.path);
  const written =
    node?.kind === 'text' && node.id !== undefined && options.initial.format?.breaks?.(node.id, breaks, canvasTypedText(plan.target.value, message.value));
  if (written !== true) {
    reportUnsaved(message, options, 'preview.text.cannotFormat');
  }
  return true;
}

// One text saves through its own plan. Texts one selection changed together are
// written in one source edit, so they land together and undo as one step.
function saveCanvasText(plan: CanvasTextEdit, message: CanvasTextSave, options: CanvasTextReceiverOptions) {
  if (!message.also) {
    return plan.apply(message.value);
  }
  const edits = [message, ...message.also].flatMap(({ key, value }) => {
    const edit = options.plans().find((entry) => entry.target.key === key);
    return edit?.plan ? [{ plan: edit.plan, value: canvasTypedText(edit.target.value, value) }] : [];
  });
  if (edits.length !== message.also.length + 1) {
    reportUnsaved(message, options, 'preview.text.pageChanged');
    return Promise.resolve();
  }
  const position = Math.min(...edits.map((edit) => edit.plan.start));
  return options.initial.apply(applyCanvasTexts(options.initial.source, edits), position);
}

// The words being typed, mirrored into the field that shows them: a text
// node's Content field, or the props panel field of the prop that sets them.
function publishCanvasDraft(plan: CanvasTextEdit, node: CanvasSourceNode | undefined, value: string, options: CanvasTextReceiverOptions) {
  const scope = {
    session: options.session,
    projectPath: options.initial.projectPath,
    file: options.initial.file,
    value,
  };
  if (plan.prop) {
    const { nodeID, name } = plan.prop;
    canvasTextDraft.set({
      ...scope,
      kind: 'prop',
      nodeID,
      prop: name,
      value: plan.prop.value(value),
      typed: value,
    });
    return;
  }
  if (node?.id && node.value !== undefined) {
    canvasTextDraft.set({ ...scope, kind: 'text', nodeID: node.id, sourceValue: node.value });
  }
}

function canvasTextSessionMessage(event: MessageEvent<unknown>, options: CanvasTextReceiverOptions) {
  const host = options.current.current;
  const message = canvasTextMessage(event, host ?? undefined);
  if (!message || !host) {
    return undefined;
  }
  if (message.type === 'avb:text-refused') {
    const translate = options.current.current?.translate ?? ENGLISH_TRANSLATE;
    options.initial.report(blockedRefusal(message, options.plans(), options.initial.file, translate) ?? refusalText(message, translate));
    return undefined;
  }
  if (message.type === 'avb:rich-images') {
    // As a save is, never dropped for the catalog it was pasted under.
    saveCanvasImages(message, options);
    return undefined;
  }
  if (message.type === 'avb:rich-save') {
    // Never dropped for the catalog it was typed under: it says itself what it is of.
    saveRichText({ ...richEditOf(message.edit), html: message.html, base: message.base }, options);
    return undefined;
  }
  if (message.session !== options.session && options.ending.has(message.session)) {
    return undefined;
  }
  const stale = message.session !== options.session || host.document?.source !== options.initial.source || host.document.file !== options.initial.file;
  if (stale) {
    reportUnsaved(message, options, 'preview.text.sourceChanged');
    return undefined;
  }
  return message;
}

type CanvasTextMessage = NonNullable<ReturnType<typeof canvasTextMessage>>;
type CanvasTextSave = Extract<CanvasTextMessage, { readonly type: 'avb:text-save' }>;

function canvasTextMessage(event: MessageEvent<unknown>, host: Options | undefined) {
  if (!host?.url || event.source !== host.frame.current?.contentWindow || event.origin !== new URL(host.url).origin) {
    return undefined;
  }
  try {
    return parseCanvasTextEvent(event.data) ?? parseCanvasTextOverlay(event.data) ?? parseCanvasTextSelection(event.data);
  } catch {
    return undefined;
  }
}

async function publishCanvasTextSession(
  document: CanvasTextDocument,
  session: string,
  revision: number,
  publish: (ready: { readonly plans: readonly CanvasTextEdit[]; readonly catalog: CanvasTextCatalog }) => void,
) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(document.source));
  const checksum = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const literal = canvasTextPlans(document.source, document.nodes, document.pathFor);
  const plans: readonly CanvasTextEdit[] = [
    ...literal.map((plan) => ({
      target: withBreaks(plan.target, document.breaks?.(plan.target.path)),
      plan,
      apply: (value: string) => {
        const typed = canvasTypedText(plan.target.value, value);
        return document.apply(applyCanvasText(document.source, plan, typed), plan.start);
      },
    })),
  ];
  const boxes = document.richBoxes?.() ?? [];
  const catalog: CanvasTextCatalog = {
    type: 'avb:text-catalog',
    session,
    file: document.file,
    checksum,
    targets: plans.map((plan) => plan.target),
    ...(boxes.length === 0 ? {} : { boxes }),
  };
  publish({ plans, catalog });
  const content = await document.loadContent(document);
  if (content.length) {
    // CMS refreshes invalidate only CMS tickets. Literal editing keeps its focus
    // while scans run; an old CMS commit cannot pick up a newer entry snapshot.
    // Text printed from data is traced to its source here, so its target
    // replaces the plain constant the page's own text pass already offered.
    const refreshed = content.map((plan) => ({
      ...plan,
      target: plan.bound === undefined ? { ...plan.target, key: `cms:${revision}:${plan.target.key}` } : plan.target,
    }));
    const claimed = new Set(refreshed.filter((plan) => plan.bound !== undefined).map((plan) => plan.target.path));
    const kept = plans.filter((plan) => !claimed.has(plan.target.path));
    const combined = [...kept, ...refreshed];
    const editable = combined.filter((plan) => plan.bound?.kind !== 'blocked');
    const blocked = combined.filter((plan) => plan.bound?.kind === 'blocked');
    publish({
      plans: combined,
      catalog: {
        ...catalog,
        targets: editable.map((plan) => plan.target),
        ...(blocked.length === 0
          ? {}
          : {
              blocked: blocked.map((plan) => ({
                key: plan.target.key,
                path: plan.target.path,
                ...(plan.target.scope === undefined ? {} : { scope: plan.target.scope }),
                ...(plan.target.copy === undefined ? {} : { copy: plan.target.copy }),
              })),
            }),
      },
    });
  }
}

function withBreaks<Target extends { readonly breaks?: CanvasTextBreaks; readonly richRoot?: string }>(
  target: Target,
  breaking: { readonly breaks: CanvasTextBreaks; readonly richRoot?: string } | undefined,
): Target {
  return breaking === undefined ? target : { ...target, ...breaking };
}

// The cue over the text being typed in: which source its words are written to.
function showSourceCue(
  message: { readonly type: string; readonly session: string; readonly key?: string; readonly rect?: CanvasTextBox },
  options: CanvasTextReceiverOptions,
) {
  if (message.type !== 'avb:text-active' || message.key === undefined) {
    clearCanvasSourceCue(options.session);
    return;
  }
  const bound = options.plans().find((entry) => entry.target.key === message.key)?.bound;
  const frame = options.current.current?.frame.current;
  if (bound?.kind !== 'source' || message.rect === undefined || !frame) {
    clearCanvasSourceCue(options.session);
    return;
  }
  const origin = frame.getBoundingClientRect();
  const scale = frame.clientWidth > 0 ? origin.width / frame.clientWidth : 1;
  canvasSourceCue.set({
    session: options.session,
    expression: bound.expression,
    file: bound.file,
    uses: bound.uses,
    box: { x: origin.left + message.rect.x * scale, y: origin.top + message.rect.y * scale, w: message.rect.w * scale, h: message.rect.h * scale },
  });
}

// A double click on text whose source cannot be written: the file to edit instead, in the person's language.
function blockedRefusal(
  message: { readonly reason?: CanvasTextRefusal | undefined; readonly key?: string | undefined },
  plans: readonly CanvasTextEdit[],
  pageFile: string,
  translate: Translator,
): string | undefined {
  if (message.reason !== 'source-blocked') {
    return undefined;
  }
  const bound = plans.find((plan) => plan.target.key === message.key)?.bound;
  if (bound?.kind !== 'blocked') {
    return undefined;
  }
  const file = bound.file === '' ? pageFile : bound.file;
  // The line goes with the file (`src/data/home.ts:104`), so every refusal says where to go without a sentence of its own.
  const place = bound.line === undefined ? file : `${file}:${bound.line}`;
  return translate(BLOCKED_KEYS[bound.reason], { file: place, path: bound.expression, name: bound.name ?? bound.expression });
}

interface Takeover {
  key: string | undefined;
  linking: boolean;
}

interface CanvasSelectionOptions extends CanvasTextReceiverOptions {
  readonly nodes: ReadonlyMap<string | undefined, CanvasSourceNode>;
  readonly takeover: Takeover;
}

// Publishes the selection to the formatting bar, with what each press does.
// Literal text only: a shared variable or CMS field is one value used in many
// places, and markup inside it is not this element's to add.
function receiveCanvasSelection(message: CanvasTextSelection, options: CanvasSelectionOptions) {
  const { initial, session, takeover } = options;
  const plan = options.plans().find((entry) => entry.target.key === message.key);
  const range = message.range;
  const format = plan && editFormat(plan, options.nodes, initial.format);
  const states = format?.states();
  const frame = options.current.current?.frame.current;
  if (!range || !plan || !format || !states || !frame) {
    clearCanvasTextSelection(session);
    return;
  }
  const typed = () => {
    const draft = canvasTextDraft.get();
    return draft?.session === session && draftOf(plan, draft, options.nodes) ? draftTyped(draft) : plan.target.value;
  };
  const takeOver = () => {
    const value = typed();
    takeover.key = message.key;
    options.current.current?.post({ type: 'avb:text-close', session, action: 'cancel' });
    // The frame counts shown characters; this text may space them differently.
    const start = canvasTextUnfolded(value, range.start, 'start');
    const end = canvasTextUnfolded(value, range.end, 'end');
    return typedSelection(plan, { start: start ?? 0, end: end ?? 0, value });
  };
  const release = () => {
    takeover.linking = false;
    takeover.key = undefined;
    clearCanvasTextSelection(session);
  };
  let held: ReturnType<typeof takeOver> | undefined;
  canvasTextSelection.set({
    session,
    bubble: windowBubble(frame, range.rect),
    states,
    press: (action) => {
      const selection = takeOver();
      if (selection.start >= selection.end || !format.apply(selection, action)) {
        initial.report((options.current.current?.translate ?? ENGLISH_TRANSLATE)('preview.text.cannotFormat'));
      }
      release();
    },
    beginLink: () => {
      takeover.linking = true;
      held = takeOver();
    },
    endLink: (url) => {
      const selection = held;
      held = undefined;
      release();
      if (!selection) {
        return;
      }
      const linkable = selection.start < selection.end;
      if (url !== undefined && linkable && format.apply(selection, { kind: 'link', url })) {
        return;
      }
      // No link after all: the words typed before the URL field opened still save.
      if (selection.value !== plan.target.value) {
        void plan.apply(selection.value).catch((error: unknown) => initial.report(String(error)));
      }
    },
  });
}

// The format bar for one text: its own, for text that is not the page's inline
// content (a prop's HTML), or the page's, bound to the text node it edits.
function editFormat(
  plan: CanvasTextEdit,
  nodes: ReadonlyMap<string | undefined, CanvasSourceNode>,
  format: CanvasTextFormatter | undefined,
): CanvasEditFormat | undefined {
  if (plan.format) {
    return plan.format;
  }
  // Content loaded beside the page (CMS entries, prop text) formats only with
  // its own formatter: its paths may name page nodes it does not edit.
  if (plan.target.key.startsWith('cms:')) {
    return undefined;
  }
  const node = nodes.get(plan.target.path);
  const textId = node?.kind === 'text' ? node.id : undefined;
  if (!textId || !format) {
    return undefined;
  }
  return {
    states: () => format.states(textId),
    apply: (selection, action) => format.apply(textId, selection, action),
  };
}

// A selection over the editor's text, moved onto the words as they will be
// saved: without the template's whitespace around them (canvasTypedText).
// Prop text keeps its own value; its runs carry no template whitespace.
function typedSelection(plan: CanvasTextEdit, selection: { readonly start: number; readonly end: number; readonly value: string }) {
  if (plan.prop) {
    return selection;
  }
  const value = canvasTypedText(plan.target.value, selection.value);
  // HTML whitespace only, as canvasTypedText strips it: U+00A0 is a word character.
  const dropped = /^[ \t\n\r\f]*/.exec(selection.value)?.[0].length ?? 0;
  const shift = dropped - (value.startsWith(' ') && dropped > 0 ? 1 : 0);
  const clamp = (offset: number) => Math.min(Math.max(offset - shift, 0), value.length);
  return { start: clamp(selection.start), end: clamp(selection.end), value };
}

// Whether a draft is the one this text's editor is writing.
function draftOf(plan: CanvasTextEdit, draft: CanvasTextDraft, nodes: ReadonlyMap<string | undefined, CanvasSourceNode>): boolean {
  if (draft.kind === 'prop') {
    return draft.nodeID === plan.prop?.nodeID && draft.prop === plan.prop.name;
  }
  return draft.nodeID === nodes.get(plan.target.path)?.id;
}

function draftTyped(draft: CanvasTextDraft): string {
  return draft.kind === 'prop' ? draft.typed : draft.value;
}

// The selection's box is in the frame's own pixels, and the frame is scaled
// into the canvas: the window position is its corner plus the scaled box.
function windowBubble(frame: HTMLIFrameElement, rect: CanvasTextSelectionRange['rect']) {
  const box = frame.getBoundingClientRect();
  const scale = frame.clientWidth > 0 ? box.width / frame.clientWidth : 1;
  return {
    x: box.left + (rect.x + rect.w / 2) * scale,
    top: box.top + rect.y * scale,
    bottom: box.top + (rect.y + rect.h) * scale,
  };
}

const REFUSAL_KEYS: Readonly<Record<CanvasTextRefusal, MessageKey>> = {
  'waiting-render': 'preview.text.waitingRender',
  'selection-reaches': 'preview.text.selectionReaches',
  unsafe: 'preview.text.unsafe',
  'page-changed': 'preview.text.pageChanged',
  'source-blocked': 'preview.text.source.blocked.computed',
};

const BLOCKED_KEYS: Readonly<Record<BoundTextBlockReason, MessageKey>> = {
  ambiguous: 'preview.text.source.blocked.ambiguous',
  call: 'preview.text.source.blocked.call',
  computed: 'preview.text.source.blocked.computed',
  concatenation: 'preview.text.source.blocked.concatenation',
  duplicate: 'preview.text.source.blocked.duplicate',
  loop: 'preview.text.source.blocked.loop',
  missing: 'preview.text.source.blocked.missing',
  multiline: 'preview.text.source.blocked.multiline',
  mutable: 'preview.text.source.blocked.mutable',
  'not-text': 'preview.text.source.blocked.notText',
  prop: 'preview.text.source.blocked.prop',
  runtime: 'preview.text.source.blocked.computed',
  shared: 'preview.text.source.blocked.shared',
  template: 'preview.text.source.blocked.template',
  unreadable: 'preview.text.source.blocked.unreadable',
  unsupported: 'preview.text.source.blocked.unsupported',
};

// The frame sends the English sentence and a code; the sentence is shown when the frame is older than this editor and sent no code.
function refusalText(message: { readonly message: string; readonly reason?: CanvasTextRefusal | undefined }, translate: Translator): string {
  return message.reason === undefined ? message.message : translate(REFUSAL_KEYS[message.reason]);
}
