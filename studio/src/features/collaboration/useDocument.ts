import { studioTranslate, studioWireText } from '../../shared/studioTranslate';
import { documentStorageName } from '../../shared/workspaceIdentity';
import { EditorHistory } from './editorHistory';
import { SelectionIntent } from './selectionIntent';
import { watchConnection } from './connectionWatch';
import { SaveWatch } from './saveWatch';
import { parseSaveSequence } from './saveProtocol';
import { addCause, causeFromServerError, type AttentionCause } from './attention';
import { decideReplacedDraft, readConfirmedDigest, writeConfirmedDigest, type ReplacedDraft, type ReplacedDraftChoice } from './draftReplacement';
import { parseMessageRef } from '../../../vendor/stacki/shared/core/i18n/messageReference';
import { receiveSharedPublish } from '../publishing/sharedPublish';
import { reportActionToast } from '../../../vendor/stacki/src/ui/errorNotices';
import { noteToastEvent } from '../../../vendor/stacki/src/ui/toastRelevance';
import { getEditorRole, getStudioRole, subscribeRole } from '../roles/roleStore';
import { assertClientEditorEdit, clientActionRefusal } from '../roles/clientEditorGate';
import { assertClientAction, assertClientSourceChange } from '../roles/clientPolicy';
import { occurrenceOf, parsePeer, type Peer } from './presence';
import { selectionOwner } from './selectionLock';
import { CursorChannel, participantId } from './cursorChannel';
import { ActionableNotice } from '../notifications/notice';
import { SourceStamp } from './sourceStamp';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { useEffect, useState } from 'react';
import { record, string, textChange } from '../../shared/validation';
import { isDataFile, messageCharsMax, sourceFits } from '../../shared/dataFileLimit';
import { dataFileTooLargeText } from '../cms/cmsSaveLimit';
import type { Edit, TreeAction } from '../source/source';

export const LOCAL = Symbol('local');
// An unanswered structural action releases an undo after this long, so a lost answer cannot freeze undo.
const ACTION_ANSWER_WAIT_MS = 3000;
const STRUCTURE = Symbol('structure');
/** How a document starts: the text to put back on top of the server's copy (a kept replaced draft), and how to start over. */
export interface SharedDocumentOptions {
  readonly restore: string | undefined;
  /** Replaces this document with a fresh one over empty browser storage, carrying `restore` into it. */
  readonly restart: (restore: string | undefined) => void;
}
export class SharedDocument {
  readonly cursors = new CursorChannel((message) => this.send(message));
  private readonly participant = participantId();
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText('source');
  readonly undo = new Y.UndoManager(this.text, {
    trackedOrigins: new Set([LOCAL, STRUCTURE]),
    captureTimeout: 400,
  });
  readonly history = new EditorHistory(this.undo, () => this.actionAnswered());
  private readonly stopRoleCapture = subscribeRole(() => this.undo.stopCapturing());
  recordCommand = this.history.record.bind(this.history);
  revision = 0;
  peers: Peer[] = [];
  selfId = '';
  selected = '';
  selectedOccurrence = 0;
  private page = '';
  private occurrence = 0;
  status = 'Connecting';
  // Why the status reads 'Needs attention': every path that sets that status records its cause here, and a confirmed save clears them.
  attention: readonly AttentionCause[] = [];
  // Set while this browser holds a draft the server's copy replaced and the person has not chosen yet (draftReplacement.ts).
  replacement: ReplacedDraft | undefined;
  error = '';
  get selectionNotice(): ActionableNotice | undefined {
    const owner = selectionOwner(this.peers, this.selfId, this.file, this.selected);
    return owner ? this.lockNotice(owner, this.selected, this.page || this.file, this.selectedOccurrence) : undefined;
  }
  ready = false;
  private socket: WebSocket | undefined;
  private closed = false;
  private suspended = false;
  private attempts = 0;
  private synchronized = false;
  private saveRecoveries = 0;
  // The save sequence of the last structural action sent and not yet answered. The
  // server answers an applied action with its own update before the save
  // acknowledgement; one acknowledged with no update, or answered with an error, was
  // refused, and whatever the canvas showed ahead of it goes back (actionRefused).
  private actionSaveValue: number | undefined;
  // Actions between their call and their send: the checksum is computed first, and an undo in that gap
  // would still take the step before the move.
  private actionsStarting = 0;
  private readonly actionWaiters = new Set<() => void>();
  private get actionSave(): number | undefined {
    return this.actionSaveValue;
  }
  // Whoever waits for the answer (undo, see actionAnswered) is released the moment the action stops being pending.
  private set actionSave(value: number | undefined) {
    this.actionSaveValue = value;
    this.releaseActionWaiters();
  }
  private releaseActionWaiters() {
    if (this.actionSaveValue === undefined && this.actionsStarting === 0) {
      for (const release of [...this.actionWaiters]) {
        release();
      }
    }
  }
  private readonly saves = new SaveWatch(() => this.recoverSave());
  private reconnect?: ReturnType<typeof setTimeout>;
  private stopWatching?: () => void;
  private readonly listeners = new Set<() => void>();
  private selection = '';
  private readonly selectionIntent = new SelectionIntent();
  private epoch = '';
  private readonly persistence: IndexeddbPersistence;
  private readonly storageName: string;
  private restore: string | undefined;
  private restarting = false;
  private readonly stamp: SourceStamp;
  private readonly name = sessionStorage.getItem('studio-name') ?? `Editor ${Math.floor(Math.random() * 900 + 100)}`;
  constructor(
    readonly file: string,
    readonly workspaceId: string | undefined,
    private readonly options: SharedDocumentOptions,
  ) {
    this.stamp = new SourceStamp(file);
    this.restore = options.restore;
    this.storageName = documentStorageName(location.origin, file, workspaceId);
    this.persistence = new IndexeddbPersistence(this.storageName, this.doc);
    sessionStorage.setItem('studio-name', this.name);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.revision++;
      this.stamp.refresh(this.text.toString());
      if (origin === LOCAL || origin === this.undo) {
        this.status = this.socket?.readyState === WebSocket.OPEN ? 'Saving' : 'Offline · edits pending';
        this.send({ type: 'update', epoch: this.epoch, update: encode(update) });
      }
      this.emit();
    });
    void this.persistence.whenSynced
      .then(() => {
        const epoch: unknown = this.doc.getMap('metadata').get('epoch');
        if (typeof epoch === 'string') {
          this.epoch = epoch;
        }
        this.connect();
      })
      .catch((error: unknown) => {
        this.error = studioTranslate('studio.collab.offlineStorage', { message: String(error) });
        this.connect();
      });
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }
  private connect() {
    if (this.closed || this.suspended) {
      return;
    }
    const socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/studio/sync?file=${encodeURIComponent(this.file)}&participant=${this.participant}&workspace=${encodeURIComponent(this.workspaceId ?? '')}`,
    );
    this.socket = socket;
    this.synchronized = false;
    this.stopWatching?.();
    this.stopWatching = watchConnection(socket, () => {
      if (this.socket !== socket || this.closed || this.suspended) {
        return;
      }
      this.restartConnection();
    });
    socket.addEventListener('message', (event) => {
      if (this.socket === socket && !this.closed) {
        this.receive(event);
      }
    });
    socket.addEventListener('close', (event) => {
      if (this.socket !== socket || this.closed) {
        return;
      }
      this.cursors.reset();
      this.synchronized = false;
      this.saves.reset();
      if (event.code === 4001) {
        this.status = 'Sign-in required';
        this.error = studioTranslate('studio.collab.sessionExpired');
        this.emit();
        return;
      }
      this.status = this.suspended ? this.status : navigator.onLine ? 'Reconnecting…' : 'Offline · edits pending';
      this.selected = '';
      this.emit();
      if (!this.closed && !this.suspended) {
        const delay = Math.min(60_000, 500 * 2 ** Math.min(this.attempts++, 6));
        this.reconnect = setTimeout(() => this.connect(), delay + Math.random() * 500);
      }
    });
  }
  private restartConnection() {
    this.disconnectConnection();
    this.status = 'Reconnecting…';
    this.emit();
    this.connect();
  }
  private disconnectConnection() {
    this.stopWatching?.();
    this.saves.reset();
    clearTimeout(this.reconnect);
    // A broken proxy need not finish its close handshake before we reconnect.
    const socket = this.socket;
    this.socket = undefined;
    this.synchronized = false;
    socket?.close();
    this.cursors.reset();
  }
  private recoverSave() {
    if (this.closed || this.suspended) {
      return;
    }
    if (this.saveRecoveries < 3) {
      this.saveRecoveries++;
      this.restartConnection();
    } else {
      this.disconnectConnection();
      this.needAttention({ kind: 'save-unconfirmed' });
      this.error = studioTranslate('studio.collab.saveUnconfirmed');
      this.emit();
    }
  }
  private receive(event: MessageEvent) {
    try {
      // A data file's whole draft can arrive in one message, so its bound is the data-file one (dataFileLimit.ts).
      const message = record(JSON.parse(string(event.data, messageCharsMax(this.file))));
      if (this.receiveSignal(message)) {
        return;
      }
      if (message['type'] === 'sync' || message['type'] === 'update') {
        if (message['type'] === 'sync') {
          const epoch = string(message['epoch'], 100);
          if (this.epoch && this.epoch !== epoch) {
            this.receiveReplacedDraft(message);
            return;
          }
          this.epoch = epoch;
          this.selfId = string(message['self'] ?? '', 100);
          this.peers = [];
        }
        const shouldReplay = this.ready || this.doc.getMap('metadata').has('epoch');
        if (message['ownAction'] === true) {
          this.actionSave = undefined;
        }
        this.applyServerUpdate(message);
        if (message['type'] === 'sync') {
          this.attempts = 0;
          this.saves.reset();
          this.synchronized = true;
          this.ready = true;
          this.attention = [];
          this.status = shouldReplay ? 'Saving' : 'Saved';
          if (shouldReplay) {
            this.send({
              type: 'update',
              epoch: this.epoch,
              update: encode(Y.encodeStateAsUpdate(this.doc)),
            });
          }
          this.select(this.selection, this.page || this.file, this.occurrence);
          this.restoreKeptDraft();
        }
        this.noteConfirmedSource();
        if (message['writePending'] !== true) {
          notifySourceUpdated(message);
        }
      } else if (message['type'] === 'saved') {
        const sequence = parseSaveSequence(message['save']);
        if (this.actionSave !== undefined && sequence !== undefined && sequence >= this.actionSave) {
          this.refuseAction();
        }
        this.receiveSaved(sequence);
      } else if (message['type'] === 'selection') {
        this.receiveSelection(message);
      } else if (message['type'] === 'notice') {
        reportActionToast(studioWireText(message), 'warning', []);
      } else if (message['type'] === 'error') {
        this.refuseAction();
        this.error = studioWireText(message);
        const reference = parseMessageRef(message['messageRef']);
        this.needAttention(causeFromServerError(reference.ok ? reference.value.key : undefined, this.error));
      } else if (message['type'] === 'presence' && Array.isArray(message['peers'])) {
        this.peers = message['peers'].slice(0, 3000).map((peer: unknown) => parsePeer(peer, this.file));
      }
      this.emit();
    } catch (error) {
      this.error = String(error);
      this.emit();
    }
  }
  private receiveSignal(message: Record<string, unknown>): boolean {
    if (this.cursors.receive(message)) {
      return true;
    }
    switch (message['type']) {
      case 'project-changed':
        window.dispatchEvent(new CustomEvent('studio:project-changed'));
        return true;
      case 'publishing':
        receiveSharedPublish(message['state']);
        return true;
      case 'ping':
        this.send({ type: 'pong' });
        return true;
      case 'source-written':
        notifySourceUpdated(message);
        return true;
      default:
        return false;
    }
  }
  /**
   * Resolves once the structural action sent last is answered (applied or refused), or after
   * ACTION_ANSWER_WAIT_MS. Why: the navigator shows a move at once, but its undo step exists only
   * when the server's update arrives; undoing in that gap would undo the step before the move, and
   * the two edits then tangle (the 1.2.0 browser-test failure after a navigator drag).
   */
  actionAnswered(): Promise<void> {
    if (this.actionSave === undefined && this.actionsStarting === 0) {
      return Promise.resolve();
    }
    if (this.actionWaiters.size >= 100) {
      throw new Error('Assertion failed: undo waiters stay bounded');
    }
    return new Promise<void>((resolve) => {
      const release = () => {
        clearTimeout(timer);
        this.actionWaiters.delete(release);
        resolve();
      };
      const timer = setTimeout(release, ACTION_ANSWER_WAIT_MS);
      this.actionWaiters.add(release);
    });
  }
  private refuseAction() {
    if (this.actionSave === undefined) {
      return;
    }
    this.actionSave = undefined;
    window.dispatchEvent(new CustomEvent('studio:action-refused'));
  }
  private receiveSaved(sequence: number | undefined) {
    if (!this.saves.saved(sequence)) {
      return;
    }
    this.status = this.saves.pending ? 'Saving' : 'Saved';
    if (!this.saves.pending) {
      this.saveRecoveries = 0;
      this.error = '';
      this.attention = [];
      this.noteConfirmedSource();
    }
  }
  /**
   * The server's copy has a new identity and this browser holds a draft of the old one. A different identity cannot converge by
   * reconnecting, so the transport stops either way. A draft with nothing unsaved is dropped and the server's copy opened; a draft that
   * may hold unsaved edits is kept until the person chooses (resolveReplacedDraft), so nothing is thrown away without their say.
   */
  private receiveReplacedDraft(message: Record<string, unknown>) {
    this.ready = false;
    this.disconnectConnection();
    const probe = new Y.Doc();
    let serverSource: string;
    try {
      Y.applyUpdate(probe, decode(string(message['update'], messageCharsMax(this.file))));
      serverSource = probe.getText('source').toString();
    } finally {
      probe.destroy();
    }
    const localSource = this.text.toString();
    const decision = decideReplacedDraft({ localSource, serverSource, confirmedDigest: readConfirmedDigest(localStorage, this.storageName) });
    switch (decision.kind) {
      case 'adopt':
        this.status = 'Connecting';
        this.emit();
        void this.startOver(undefined);
        return;
      case 'ask':
        this.replacement = { localSource, serverSource };
        this.needAttention({ kind: 'draft-replaced' });
        this.emit();
        return;
      default: {
        const exhaustive: never = decision;
        return exhaustive;
      }
    }
  }
  /** The person's answer to a replaced draft: keep this browser's text on top of the server's copy, or load the server's copy. */
  resolveReplacedDraft(choice: ReplacedDraftChoice) {
    const replacement = this.replacement;
    if (replacement === undefined) {
      return;
    }
    switch (choice) {
      case 'keep':
        void this.startOver(replacement.localSource);
        return;
      case 'latest':
        void this.startOver(undefined);
        return;
      default: {
        const exhaustive: never = choice;
        return exhaustive;
      }
    }
  }
  /** The text a "Copy my draft" copies: the kept draft while a conflict waits, else the page as it is. */
  draftSource(): string {
    return this.replacement?.localSource ?? this.restore ?? this.text.toString();
  }
  /**
   * Deletes this draft's browser storage and asks the owner for a fresh document over the server's copy. The kept text travels in
   * memory; the fresh document puts it back as one edit the moment it is in step (restoreKeptDraft), which also stores it again.
   */
  private async startOver(restore: string | undefined) {
    if (this.restarting || this.closed) {
      return;
    }
    this.restarting = true;
    this.disconnectConnection();
    try {
      await this.persistence.destroy();
      await deleteDraftStorage(this.storageName, () => reportActionToast(studioTranslate('studio.draftReplaced.otherTabs'), 'warning', []));
    } catch (error: unknown) {
      this.restarting = false;
      reportActionToast(studioTranslate('studio.draftReplaced.failed', { message: String(error) }), 'error', []);
      return;
    }
    if (this.closed) {
      return;
    }
    this.options.restart(restore);
  }
  /** Puts a kept draft back on top of the server's copy, once, after the first sync of a fresh document. */
  private restoreKeptDraft() {
    const restore = this.restore;
    if (restore === undefined) {
      return;
    }
    this.restore = undefined;
    if (restore === this.text.toString()) {
      return;
    }
    try {
      this.replaceSource(restore);
    } catch (error: unknown) {
      // The edit was refused here (a role's limits): the text stays in memory and the menu still copies it out.
      this.replacement = { localSource: restore, serverSource: this.text.toString() };
      this.needAttention({ kind: 'draft-replaced' });
      reportActionToast(String(error instanceof Error ? error.message : error), 'error', []);
    }
  }
  /** Records what the server has confirmed, so a later replaced draft that still reads this way can be dropped without asking. */
  private noteConfirmedSource() {
    if (!this.synchronized) {
      return;
    }
    if (this.saves.pending) {
      return;
    }
    if (this.restore !== undefined) {
      return;
    }
    if (this.status === 'Saved') {
      writeConfirmedDigest(localStorage, this.storageName, this.text.toString());
    }
  }
  private needAttention(cause: AttentionCause) {
    this.status = 'Needs attention';
    this.attention = addCause(this.attention, cause);
    if (this.attention.length === 0) {
      throw new Error('Assertion failed: a status that needs attention has a cause');
    }
  }
  /**
   * Sends the local edits again on a fresh connection, after a save that was not confirmed or stored. The sync handshake replays the whole
   * local document, so nothing typed since is lost. A replaced draft is not repaired by this (see the epoch check in receive): that cause
   * comes straight back, and the transport stays quiet.
   */
  retrySave() {
    if (this.closed || this.suspended) {
      return;
    }
    this.saveRecoveries = 0;
    this.attempts = 0;
    this.restartConnection();
  }
  private applyServerUpdate(message: Record<string, unknown>) {
    const ownAction = message['ownAction'] === true;
    if (ownAction) {
      this.undo.stopCapturing();
    }
    Y.applyUpdate(this.doc, decode(string(message['update'], messageCharsMax(this.file))), ownAction ? STRUCTURE : 'remote');
    if (ownAction) {
      this.undo.stopCapturing();
    }
    if (typeof message['selection'] === 'string') {
      this.receiveSelection(message);
    }
  }
  private receiveSelection(message: Record<string, unknown>) {
    if (!this.selectionIntent.accepts(message['selectionRequest'])) {
      return;
    }
    this.selection = this.selected = string(message['selection'], 500);
    this.selectedOccurrence = occurrenceOf(message['occurrence']);
    this.error = typeof message['message'] === 'string' ? studioWireText(message) : '';
  }
  select(selection: string, page = this.file, occurrence = 0) {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.page = page;
    this.occurrence = occurrence;
    if (selection !== this.selected) {
      // A toast about a field of the element that was selected leaves with it (toastRelevance.ts).
      noteToastEvent('selection');
    }
    this.selection = this.selected = selection;
    this.selectedOccurrence = occurrence;
    this.send({
      type: 'presence',
      name: this.name,
      selection,
      page,
      occurrence,
      selectionRequest: this.selectionIntent.next(),
    });
    this.emit();
    return true;
  }
  canEdit(selection: string) {
    return !selectionOwner(this.peers, this.selfId, this.file, selection);
  }
  private lockNotice(owner: Peer, selection: string, page: string, occurrence: number) {
    return new ActionableNotice(studioTranslate('studio.collab.selectionLocked', { name: owner.name }), {
      person: { id: owner.githubId, name: owner.name },
      action: {
        label: studioTranslate('studio.collab.takeOver'),
        run: () => {
          if (this.closed || this.socket?.readyState !== WebSocket.OPEN) {
            throw new Error(studioTranslate('studio.collab.sessionChanged'));
          }
          this.page = page;
          this.occurrence = occurrence;
          this.send({
            type: 'take-selection',
            owner: owner.id,
            selection,
            page,
            occurrence,
            selectionRequest: this.selectionIntent.next(),
          });
        },
      },
    });
  }
  whenSaved(): Promise<void> {
    if (this.status === 'Saved') {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(studioTranslate('studio.collab.saveUnfinished')));
      }, 15000);
      const off = this.subscribe(() => {
        if (this.status === 'Saved') {
          clearTimeout(timer);
          off();
          resolve();
        }
        if (this.error) {
          clearTimeout(timer);
          off();
          reject(new Error(this.error));
        }
      });
    });
  }
  replaceSource(source: string) {
    const change = textChange(this.text.toString(), source);
    this.edit({ start: change.start, end: change.start + change.remove, text: change.insert });
  }
  edit(edit: Edit) {
    if (!this.ready || !this.canEdit(this.selection)) {
      return;
    }
    const source = this.text.toString();
    const next = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
    // A data file over its limit is refused before the edit is shared, with the sentence the server would send (dataFileLimit.ts).
    // Every other file keeps the server's own check.
    if (isDataFile(this.file)) {
      if (!sourceFits(this.file, next)) {
        reportActionToast(dataFileTooLargeText(), 'error', []);
        return;
      }
    }
    if (getEditorRole() === 'client') {
      assertClientSourceChange(this.file, source, next);
    }
    assertClientEditorEdit(getStudioRole(), this.file, source, next);
    const previous = this.text.toString().slice(edit.start, edit.end);
    const minimal = textChange(previous, edit.text);
    this.doc.transact(() => {
      this.text.delete(edit.start + minimal.start, minimal.remove);
      this.text.insert(edit.start + minimal.start, minimal.insert);
    }, LOCAL);
  }
  /** The canvas stamp of the source as it is now, for a change shown before its edit is answered (sourceStamp.ts). */
  sourceStamp(): string | undefined {
    return this.stamp.of(this.text.toString());
  }
  /** Sends a structural action; false when it was not sent (nothing to edit). */
  async action(action: TreeAction): Promise<boolean> {
    this.actionsStarting++;
    try {
      return await this.sendAction(action);
    } finally {
      this.actionsStarting--;
      this.releaseActionWaiters();
    }
  }
  private async sendAction(action: TreeAction): Promise<boolean> {
    if (getEditorRole() === 'client') {
      if (!this.file.startsWith('src/pages/')) {
        throw new Error(studioTranslate('studio.collab.sourceProtected'));
      }
      assertClientAction(this.text.toString(), action);
    }
    const refused = clientActionRefusal(getStudioRole(), this.file, this.text.toString(), action);
    if (refused !== undefined) {
      throw refused;
    }
    if ('node' in action && !this.canEdit(action.node)) {
      return false;
    }
    if (!this.synchronized || this.socket?.readyState !== WebSocket.OPEN) {
      throw new Error(studioTranslate('studio.collab.reconnectFirst'));
    }
    const source = this.text.toString();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    if (source !== this.text.toString()) {
      throw new Error(studioTranslate('studio.collab.pageChanged'));
    }
    const checksum = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    this.send({ type: 'action', epoch: this.epoch, checksum, action });
    return true;
  }
  private send(data: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      if (data && typeof data === 'object' && 'type' in data && data.type === 'cursor' && this.socket.bufferedAmount > 64000) {
        return;
      }
      if (data && typeof data === 'object' && 'type' in data && (data.type === 'update' || data.type === 'action')) {
        // The sync handshake replays the complete local document, including edits
        // made while the new socket was open but had not received its epoch yet.
        if (!this.synchronized) {
          return;
        }
        const save = this.saves.sent();
        if (save === undefined) {
          this.recoverSave();
          return;
        }
        if (data.type === 'action') {
          this.actionSave = save;
        }
        this.status = 'Saving';
        this.socket.send(JSON.stringify({ ...data, save }));
        return;
      }
      this.socket.send(JSON.stringify(data));
    }
  }
  suspend(suspended: boolean) {
    if (this.suspended === suspended) {
      return;
    }
    this.suspended = suspended;
    clearTimeout(this.reconnect);
    if (suspended) {
      this.stopWatching?.();
      this.saves.reset();
      this.socket?.close();
    } else {
      this.connect();
    }
  }
  close() {
    // The document's toasts (an Undo for one of its steps) end with it (toastRelevance.ts).
    noteToastEvent('document');
    this.cursors.reset();
    this.stopRoleCapture();
    this.closed = true;
    this.stopWatching?.();
    this.saves.reset();
    clearTimeout(this.reconnect);
    this.socket?.close();
    void this.persistence.destroy();
    this.undo.destroy();
    this.doc.destroy();
  }
}
/** A request to replace the document with a fresh one, for the file it was made for (a kept draft never follows to another file). */
interface DocumentRestart {
  readonly file: string;
  readonly workspaceId: string | undefined;
  readonly restore: string | undefined;
}
export function useDocument(file: string, active = true, workspaceId?: string) {
  const [document, setDocument] = useState<SharedDocument>();
  const [, refresh] = useState(0);
  const [restart, setRestart] = useState<DocumentRestart | undefined>(undefined);
  useEffect(() => {
    const restore = restoreFor(restart, file, workspaceId);
    const document = new SharedDocument(file, workspaceId, {
      restore,
      restart: (next) => setRestart({ file, workspaceId, restore: next }),
    });
    setDocument(document);
    const unsubscribe = document.subscribe(() => refresh((value) => value + 1));
    return () => {
      unsubscribe();
      document.close();
    };
  }, [file, workspaceId, restart]);
  useEffect(() => {
    document?.suspend(!active);
  }, [document, active]);
  // File sessions can change while the editor and preview stay mounted.
  // Never pair the previous document's source/actions with the new filename.
  return document?.file === file && document.workspaceId === workspaceId ? document : undefined;
}
function encode(bytes: Uint8Array) {
  let result = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    result += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(result);
}
function notifySourceUpdated(message: Readonly<Record<string, unknown>>): void {
  window.dispatchEvent(
    new CustomEvent('studio:source-updated', {
      detail: message['structural'] === true || message['ownAction'] === true ? 'structure' : undefined,
    }),
  );
}
function restoreFor(restart: DocumentRestart | undefined, file: string, workspaceId: string | undefined): string | undefined {
  if (restart === undefined) {
    return undefined;
  }
  if (restart.file !== file) {
    return undefined;
  }
  return restart.workspaceId === workspaceId ? restart.restore : undefined;
}
/**
 * Deletes a draft's IndexedDB database and waits for it. Another tab that still has it open holds the deletion until it closes; the
 * person is told so once (onBlocked) rather than left looking at a page that does not load.
 */
function deleteDraftStorage(name: string, onBlocked: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('IndexedDB deletion failed'));
    request.onblocked = onBlocked;
  });
}
function decode(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
