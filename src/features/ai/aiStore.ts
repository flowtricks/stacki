// The AI panel's state, kept outside React: the panel can be docked, popped out
// or closed and its chats keep streaming, and "Fix with AI" can start a chat
// with no panel mounted. Components read it with `useAiState`; every change
// goes through the functions below, which are the only writers.
//
// Events arrive batched from main (`ai:events`); each batch is folded into its
// chat's view (chatReducer.ts) and then acknowledged, so main's flow control
// tracks what the renderer has applied, not merely received.
import { useSyncExternalStore } from 'react';
import { assert } from '../../../shared/core/assert';
import type { MessageRef } from '../../../shared/core/i18n/messageReference';
import { described } from '../../../shared/properties/i18n/messageRef';
import type {
  AgentAvailability,
  AiFailure,
  DiffReply,
  ExternalSession,
  ExternalSessionPage,
  PromptAttachment,
  ReviewAction,
  ReviewOutcome,
  SectionAction,
  SetupAction,
  SetupState,
  ChatSetting,
} from '../../../shared/ipc/aiChat';
import { AGENT_IDS, type AgentId } from '../../../shared/properties/ai/agentIds';
import { AI_LIMITS } from '../../../shared/properties/ai/aiLimits';
import type { ElicitationAnswer, ElicitationId } from '../../../shared/properties/ai/elicitation';
import { PIN_LIMITS, type PinBrief } from '../../../shared/properties/ai/commentPinBrief';
import { applyRemember, NO_REMEMBERED_SETTINGS, type RememberedSettings } from '../../../shared/properties/ai/rememberedSettings';
import type {
  ChatEvent,
  ChatId,
  ChatImageId,
  ChatList,
  ChatOption,
  ChatSection,
  ChatSummary,
  PermissionRequestId,
  SectionId,
  TurnId,
  TurnStop,
  SentPart,
} from '../../../shared/properties/ai/chatModel';
import { segmentsOfSent } from '../../../shared/properties/ai/sentMessage';
import {
  chipBoundProblem,
  plainTextOf,
  promptPartsOf,
  type MentionChip,
  type BuiltinChipId,
  type ComposerSegments,
  type MentionCandidate,
  type MentionKind,
  type PromptPart,
} from '../../../shared/properties/ai/mentions';
import {
  acknowledgeAiEvents,
  aiAgents,
  aiCancel,
  aiChatCatchUp,
  aiChatCreate,
  aiChatDelete,
  aiChatFork,
  aiChatImport,
  aiExternalSessions,
  aiChatMove,
  aiChatRead,
  aiChats,
  aiChatUpdate,
  aiCompact,
  aiChatImage,
  aiDiff,
  aiElicitation,
  aiInstallAgent,
  aiMentions,
  aiPermission,
  aiPrompt,
  aiReview,
  aiSections,
  aiRemember,
  aiSetOption,
  aiSteer,
  aiTrust,
  onAiAgentStatus,
  onAiEvents,
  onAiSetup,
  aiSetup,
  type AiReply,
} from './aiBridge';
import { EMPTY_CHAT, reduceChat, type ChatView } from './chatReducer';
import { readStoredDrafts, writeStoredDrafts } from './draftStorage';
import { agentSettingsForSurface } from './agentChoiceStore';
import type { AgentSurface } from '../../../shared/properties/ai/agentChoices';

/** What a draft carries before it is sent. Images are already encoded (chatImages.ts). */
export interface DraftAttachment {
  readonly id: string;
  readonly attachment: PromptAttachment;
  /** A data URL for the thumbnail; undefined for files. Held in memory only: drafts in browser storage keep no attachments. */
  readonly preview: string | undefined;
  /** A screenshot's number in its draft ("Screenshot 2"); absent for a pasted, dropped or picked image (screenshot/). */
  readonly screenshotNumber?: number | undefined;
}

/**
 * What the composer holds: text runs and mention chips in the order typed, and the attachments. The
 * plain text is `draftText(draft)`; a draft with no chip is one text run.
 */
export interface ChatDraft {
  readonly segments: ComposerSegments;
  readonly attachments: readonly DraftAttachment[];
}

export const EMPTY_DRAFT: ChatDraft = { segments: [], attachments: [] };

/** The draft as one string, each chip as the plain text a prompt carries for it (`@path`, `/skill`, a title). */
export function draftText(draft: ChatDraft): string {
  return plainTextOf(draft.segments);
}

/** A draft of plain text and no attachments (a hand-off, a restored message). */
export function draftFromText(text: string): ChatDraft {
  return { segments: text === '' ? [] : [{ kind: 'text', text }], attachments: [] };
}

/** The draft with its text replaced by `text`, attachments kept. A plain text box has no chips, so it is one run. */
export function draftWithText(draft: ChatDraft, text: string): ChatDraft {
  return { ...draft, segments: text === '' ? [] : [{ kind: 'text', text }] };
}

/**
 * The draft with `text` added at the end (dictation); chips stay where they are. A space joins it to
 * the words before it, unless those end in white space (a line break from "new line") or the added
 * text itself starts with a line break.
 */
export function draftWithAppendedText(draft: ChatDraft, text: string): ChatDraft {
  const last = draft.segments[draft.segments.length - 1];
  if (last?.kind === 'text') {
    const joiner = last.text === '' || /\s$/u.test(last.text) || /^\s/u.test(text) ? '' : ' ';
    const joined: ComposerSegments[number] = { kind: 'text', text: `${last.text}${joiner}${text}` };
    return { ...draft, segments: [...draft.segments.slice(0, -1), joined] };
  }
  return { ...draft, segments: [...draft.segments, { kind: 'text', text }] };
}

/** The draft with its trailing text segment cut to `text`: what "delete that" leaves. An empty result drops the segment. */
export function draftWithTrailingText(draft: ChatDraft, text: string): ChatDraft {
  const last = draft.segments[draft.segments.length - 1];
  if (last?.kind !== 'text') {
    return draft;
  }
  const rest = draft.segments.slice(0, -1);
  return { ...draft, segments: text === '' ? rest : [...rest, { kind: 'text', text }] };
}

/** The text of the draft's last segment when it is text (what dictation appends to), and an empty string when a chip ends the draft. */
export function draftTrailingText(draft: ChatDraft): string {
  const last = draft.segments[draft.segments.length - 1];
  return last?.kind === 'text' ? last.text : '';
}

/** Whether sending the draft would send nothing: no chip, only space for text, no attachment. */
export function isDraftEmpty(draft: ChatDraft): boolean {
  return draft.attachments.length === 0 && !draft.segments.some((segment) => segment.kind === 'chip' || segment.text.trim() !== '');
}

/**
 * The segments cut to what a prompt can carry: at most `composerSegmentsMax` segments, each kind of chip within
 * its bound (chipBoundProblem) and `promptCharsMax` characters of text, the rest dropped from the end. An editor keeps within these; the
 * cut is the store's backstop so no path (a paste, a restored draft) can hand the parser an oversized prompt.
 */
export function boundSegments(segments: ComposerSegments): ComposerSegments {
  const kept: ComposerSegments[number][] = [];
  let characters = 0;
  const chips: MentionChip[] = [];
  for (const segment of segments) {
    if (kept.length >= AI_LIMITS.composerSegmentsMax) {
      break;
    }
    if (segment.kind === 'chip') {
      if (chipBoundProblem([...chips, segment.chip]) !== undefined) {
        continue;
      }
      chips.push(segment.chip);
      kept.push(segment);
    } else {
      const room = AI_LIMITS.promptCharsMax - characters;
      if (room <= 0) {
        continue;
      }
      const text = segment.text.slice(0, room);
      characters += text.length;
      kept.push(text === segment.text ? segment : { kind: 'text', text });
    }
  }
  assert(kept.length <= AI_LIMITS.composerSegmentsMax, 'boundSegments: bounded segments');
  assert(characters <= AI_LIMITS.promptCharsMax, 'boundSegments: bounded text');
  return kept;
}

/** A message set aside while the agent works, sent when its turn ends (⌘⏎). Kept in this window's memory only. */
export interface QueuedPrompt {
  readonly id: string;
  /** The plain text, for the chip above the composer. */
  readonly text: string;
  readonly draft: ChatDraft;
}

/** What the chat list shows: a text search, and which chats count. */
export interface ChatListFilter {
  readonly query: string;
  readonly showArchived: boolean;
  readonly onlyUnread: boolean;
  readonly onlyPinned: boolean;
  /** Only chats with this agent; undefined: both. */
  readonly agent: AgentId | undefined;
}

export const DEFAULT_CHAT_FILTER: ChatListFilter = { query: '', showArchived: false, onlyUnread: false, onlyPinned: false, agent: undefined };

/** Whether the panel is on screen: a turn that ends in the open chat is read at once only when it is. */
export type PanelVisibility = 'visible' | 'hidden';

export interface AiState {
  readonly projectPath: string | undefined;
  readonly loaded: boolean;
  readonly trusted: boolean;
  readonly agents: readonly AgentAvailability[];
  /** Each agent's settings as it last reported them (models, efforts), for a chat not started yet. */
  readonly agentOptions: ReadonlyMap<AgentId, readonly ChatOption[]>;
  /** The agents whose own CLI is being updated now. */
  readonly updating: ReadonlySet<AgentId>;
  /** The settings last used per agent (mode, model, effort, switches): what a new chat starts with and shows in its first frame. */
  readonly remembered: RememberedSettings;
  /** The project's chats in display order (pinned first within a section, then by rank), archived ones included. */
  readonly chats: readonly ChatSummary[];
  readonly sections: readonly ChatSection[];
  /** Whether `chats` and `sections` are what the project holds; meaningful once `loaded`. A failed read is not an empty project. */
  readonly chatsRead: 'ok' | 'failed';
  readonly filter: ChatListFilter;
  readonly visibility: PanelVisibility;
  /** Each agent's own CLI: installed, signed in (the guided setup, agentSetup.ts). */
  readonly setups: ReadonlyMap<AgentId, SetupState>;
  readonly open: ChatId | undefined;
  readonly views: ReadonlyMap<ChatId, ChatView>;
  readonly drafts: ReadonlyMap<ChatId, ChatDraft>;
  /** Messages waiting for the running turn to end, per chat, oldest first. */
  readonly queue: ReadonlyMap<ChatId, readonly QueuedPrompt[]>;
  /** Chats whose queue is held because their last turn did not end normally; shown as "Paused". */
  readonly queuePaused: ReadonlySet<ChatId>;
  /** Chats whose catch-up with their session has run past `SYNCING_SHOW_MS`; shown as a syncing line. */
  readonly syncing: ReadonlySet<ChatId>;
  readonly error: string | undefined;
  /** The same sentence as a reference, so the panel shows it in the person's language; `error` stays for logs and old readers. */
  readonly errorRef: MessageRef | undefined;
  /** Counts hand-offs that ask the open chat's message box to take the keyboard (see `requestComposerFocus`). */
  readonly composerFocusRequests: number;
}

/**
 * Chats whose transcripts stay in memory at once; the oldest others are read again when opened. Beyond them are kept
 * the chats a reply is running in and the chats a holder asks for (comment pins): their events are folded as they
 * arrive, so a transcript let go would never say how its work went.
 */
const VIEWS_MAX = 16;
/** Running replies (one a request, `pendingRequestsMax`) and held chats (one a pin of a full board) kept beyond `VIEWS_MAX`. */
const VIEWS_KEPT_MAX = AI_LIMITS.pendingRequestsMax + PIN_LIMITS.pinsMax;

let viewHolder: (() => ReadonlySet<ChatId>) | undefined;

/** Registers who needs transcripts kept in memory: the chats it answers with are never let go. */
export function holdChatViews(holder: () => ReadonlySet<ChatId>): void {
  viewHolder = holder;
}

const INITIAL: AiState = {
  projectPath: undefined,
  loaded: false,
  trusted: false,
  agents: [],
  agentOptions: new Map(),
  updating: new Set(),
  remembered: NO_REMEMBERED_SETTINGS,
  chats: [],
  sections: [],
  chatsRead: 'ok',
  filter: DEFAULT_CHAT_FILTER,
  visibility: 'hidden',
  setups: new Map(),
  open: undefined,
  views: new Map(),
  drafts: new Map(),
  queue: new Map(),
  queuePaused: new Set(),
  syncing: new Set(),
  error: undefined,
  errorRef: undefined,
  composerFocusRequests: 0,
};

let state: AiState = INITIAL;
const listeners = new Set<() => void>();
let unsubscribe: (() => void) | undefined;

export function aiState(): AiState {
  return state;
}

export function useAiState(): AiState {
  return useSyncExternalStore(subscribe, aiState, aiState);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(change: (current: AiState) => AiState): void {
  state = change(state);
  for (const listener of [...listeners]) {
    listener();
  }
}

/** Points the store at `projectPath` and reads its agents and chats. Safe to call again. */
export async function loadAiProject(projectPath: string): Promise<void> {
  assert(projectPath.length > 0, 'loadAiProject: a project is named');
  listen();
  if (state.projectPath !== projectPath) {
    flushDrafts(); // The old project's last words are stored before its state goes.
    update(() => ({ ...INITIAL, projectPath, visibility: state.visibility }));
  }
  const [agents, chats] = await Promise.all([aiAgents(projectPath), aiChats(projectPath)]);
  if (state.projectPath !== projectPath) {
    return; // Another project opened meanwhile.
  }
  update((current) => ({
    ...current,
    loaded: true,
    trusted: agents.ok ? agents.value.trusted : current.trusted,
    agents: agents.ok ? agents.value.agents : current.agents,
    agentOptions: agents.ok ? new Map(agents.value.options.map((entry) => [entry.agent, entry.options])) : current.agentOptions,
    remembered: agents.ok ? agents.value.remembered : current.remembered,
    chats: chats.ok ? chats.value.chats : current.chats,
    sections: chats.ok ? chats.value.sections : current.sections,
    // A failed re-read keeps the list already shown; only a first read that fails leaves it unknown.
    chatsRead: chats.ok || (current.loaded && current.chatsRead === 'ok') ? 'ok' : 'failed',
    drafts: chats.ok ? withStoredDrafts(current.drafts, chats.value.chats, readStoredDrafts(projectPath)) : current.drafts,
    ...failureFields(firstFailure(agents, chats)),
  }));
}

export function resetAiStore(): void {
  answeringPermissions.clear();
  unsubscribe?.();
  unsubscribe = undefined;
  if (persistTimer !== undefined) {
    clearTimeout(persistTimer);
    persistTimer = undefined;
  }
  state = INITIAL;
}

/** Re-reads the chat list from the main process; for changes whose reply is one chat but which move others (pin, archive, create). */
export async function refreshChatList(): Promise<void> {
  const projectPath = requireProject();
  const reply = await aiChats(projectPath);
  if (!reply.ok) {
    fail(reply.error);
    return;
  }
  if (state.projectPath === projectPath) {
    applyList(reply.value);
  }
}

export function setChatListFilter(filter: ChatListFilter): void {
  update((current) => ({ ...current, filter }));
}

/** The panel mounts and unmounts with its window; a chat that is open while it is hidden is not being read. */
export function setPanelVisibility(visibility: PanelVisibility): void {
  update((current) => ({ ...current, visibility }));
  const open = state.open;
  if (visibility === 'visible' && open !== undefined && state.chats.find((chat) => chat.id === open)?.unread === true) {
    void markRead(open);
  }
}

/**
 * Allows agents in the open project. A refusal is shown as the panel's error toast; so is a yes that did not hold (the
 * project read again still not allowed), so pressing Allow never ends in nothing.
 */
export async function trustProject(): Promise<void> {
  const projectPath = requireProject();
  const reply = await aiTrust(projectPath);
  update((current) => ({ ...current, trusted: reply.ok ? true : current.trusted, ...failureFields(reply.ok ? undefined : reply.error) }));
  if (!reply.ok) {
    return;
  }
  // Trusted now: main may ask the agents for their real models and efforts.
  await loadAiProject(projectPath);
  if (!state.trusted && state.projectPath === projectPath) {
    fail({ code: 'invalid', ...described('ai.trust.notSaved') });
  }
}

export async function installAgent(agent: AgentId): Promise<void> {
  const projectPath = requireProject();
  setAgent({ agent, state: 'installing' });
  const reply = await aiInstallAgent({ projectPath, agent });
  setAgent(reply.ok ? reply.value : { agent, state: 'failed', message: reply.error.message, messageRef: reply.error.messageRef });
}

/** A new chat with `agent`. It starts with the settings last used for that agent: the main process applies them when its session starts. */
export async function newChat(agent: AgentId, surface: AgentSurface = 'chat'): Promise<ChatId | undefined> {
  const projectPath = requireProject();
  // The project agent chosen for this surface rides with the chat; main applies it once the session exists.
  const settings = agentSettingsForSurface(surface, agent);
  const reply = await aiChatCreate(settings.length === 0 ? { projectPath, agent } : { projectPath, agent, settings });
  if (!reply.ok) {
    fail(reply.error);
    return undefined;
  }
  const chat = reply.value;
  update((current) => ({
    ...current,
    chats: [chat, ...current.chats.filter((other) => other.id !== chat.id)],
    open: chat.id,
    views: withView(current.views, chat.id, EMPTY_CHAT),
  }));
  // The new chat shows at once; where it ranks among pinned chats and sections is the main process's to say.
  void refreshChatList();
  return chat.id;
}

/**
 * A new chat that is not opened: the person stays where they are. For work sent while the open chat is still
 * answering (comment pins), which gets a chat of its own with `settings` on top of the ones last used. `made` hears
 * of the chat before its transcript is kept, so a holder (holdChatViews) names it before any other chat arrives.
 */
export async function newBackgroundChat(agent: AgentId, settings: readonly ChatSetting[], made: (chat: ChatId) => void): Promise<ChatId | undefined> {
  const projectPath = requireProject();
  const chosen = new Map([...agentSettingsForSurface('chat', agent), ...settings].map((setting) => [setting.option, setting.value]));
  const merged = [...chosen].map(([option, value]) => ({ option, value }));
  const reply = await aiChatCreate(merged.length === 0 ? { projectPath, agent } : { projectPath, agent, settings: merged });
  if (!reply.ok) {
    fail(reply.error);
    return undefined;
  }
  const chat = reply.value;
  if (state.projectPath !== projectPath) {
    return undefined;
  }
  made(chat.id);
  update((current) => ({
    ...current,
    chats: [chat, ...current.chats.filter((other) => other.id !== chat.id)],
    views: withView(current.views, chat.id, EMPTY_CHAT),
  }));
  // Not waited for: the caller holds the chat's transcript from this moment (holdChatViews).
  void refreshChatList();
  return chat.id;
}

/** Whether `chat` can take a message of its own now: no reply running in it and nothing waiting to be sent to it. */
export function isChatIdle(chat: ChatId): boolean {
  return state.views.get(chat)?.running === undefined && (state.queue.get(chat) ?? []).length === 0;
}

export async function openChat(chat: ChatId | undefined): Promise<void> {
  update((current) => ({ ...current, open: chat }));
  if (chat !== undefined) {
    rememberOpenChat(chat);
    if (state.chats.find((candidate) => candidate.id === chat)?.unread === true) {
      void markRead(chat);
    }
  }
  if (chat === undefined) {
    return;
  }
  if (state.views.has(chat)) {
    catchUpChat(chat);
    return;
  }
  const projectPath = requireProject();
  const reply = await aiChatRead({ projectPath, chat });
  if (!reply.ok) {
    fail(reply.error);
    return;
  }
  update((current) => ({ ...current, views: withView(current.views, chat, reduceChat(EMPTY_CHAT, reply.value.events)) }));
  // After the view exists, so the turns the catch-up adds land in it.
  catchUpChat(chat);
}

/**
 * How long a catch-up runs before the chat says it is syncing. A look that finds nothing new (a session listing) ends
 * well within it, so opening a chat does not flash the line; reloading a long session takes seconds, and the line
 * tells the person why the newest turns are not there yet.
 */
const SYNCING_SHOW_MS = 600;

/**
 * Asks main to bring `chat` up to date with its session as it was continued outside Stacki (the Claude app, a
 * terminal). What it adds arrives as `ai:events`; past `SYNCING_SHOW_MS` the chat shows a syncing line until the
 * answer. A chat that cannot catch up (no session, Design mode, an agent that cannot replay) stays as it is, without
 * a word, since the person asked for nothing.
 */
export function catchUpChat(chat: ChatId): void {
  const projectPath = state.projectPath;
  if (projectPath === undefined) {
    return;
  }
  const shown = setTimeout(() => {
    if (state.projectPath === projectPath) {
      update((current) => ({ ...current, syncing: new Set([...current.syncing, chat]) }));
    }
  }, SYNCING_SHOW_MS);
  void aiChatCatchUp({ projectPath, chat }).finally(() => {
    clearTimeout(shown);
    if (state.syncing.has(chat)) {
      update((current) => ({ ...current, syncing: withoutChat(current.syncing, chat) }));
    }
  });
}

/**
 * Reads chat `chat`'s transcript into memory without opening it: comment pins read how their pins stand from it
 * (a pin whose work finished well is deleted). A chat already read, or not in this project's list, is left as it is.
 */
export async function loadChatView(chat: ChatId): Promise<void> {
  const projectPath = state.projectPath;
  if (projectPath === undefined || state.views.has(chat) || !state.chats.some((candidate) => candidate.id === chat)) {
    return;
  }
  const reply = await aiChatRead({ projectPath, chat });
  if (!reply.ok || state.projectPath !== projectPath || state.views.has(chat)) {
    return; // Unread, or another project opened meanwhile: the pins wait as they are.
  }
  update((current) => ({ ...current, views: withView(current.views, chat, reduceChat(EMPTY_CHAT, reply.value.events)) }));
}

export async function renameChat(chat: ChatId, title: string): Promise<void> {
  await changeChat(chat, { title }, { reorders: 'no' });
}

export async function pinChat(chat: ChatId, change: { readonly pinned: boolean }): Promise<void> {
  // A pinned chat moves to the top of its section, so the list is read again.
  await changeChat(chat, change, { reorders: 'yes' });
}

/** Takes a chat out of the list (it keeps its place, so a restore puts it back) and stops its agent session. */
export async function archiveChat(chat: ChatId): Promise<void> {
  await changeChat(chat, { archived: true }, { reorders: 'yes' });
  if (state.open === chat) {
    await openChat(undefined);
  }
}

export async function restoreChat(chat: ChatId): Promise<void> {
  await changeChat(chat, { archived: false }, { reorders: 'yes' });
}

export async function markRead(chat: ChatId): Promise<void> {
  await changeChat(chat, { unread: false }, { reorders: 'no' });
}

/** A copy of the chat right below it, with its transcript; opens the copy. */
export async function forkChat(chat: ChatId): Promise<ChatId | undefined> {
  const projectPath = requireProject();
  const reply = await aiChatFork({ projectPath, chat });
  if (!reply.ok) {
    fail(reply.error);
    return undefined;
  }
  await refreshChatList();
  await openChat(reply.value.id);
  return reply.value.id;
}

/**
 * One page of `agent`'s sessions in this project that no chat holds (`cursor` undefined: the first). Undefined when
 * they could not be listed: the reason is the panel's error toast.
 */
export async function listExternalSessions(agent: AgentId, cursor: string | undefined): Promise<ExternalSessionPage | undefined> {
  const reply = await aiExternalSessions({ projectPath: requireProject(), agent, ...(cursor === undefined ? {} : { cursor }) });
  if (!reply.ok) {
    fail(reply.error);
    return undefined;
  }
  return reply.value;
}

/**
 * Opens `session`, one the agent keeps that started outside Stacki, as a new chat, and shows it. Main answers once the
 * session's history is the chat's transcript, so the chat opens whole. Undefined when it could not: the reason is the
 * panel's error toast, and main left no chat behind.
 */
export async function importSession(agent: AgentId, session: ExternalSession): Promise<ChatId | undefined> {
  const projectPath = requireProject();
  const reply = await aiChatImport({
    projectPath,
    agent,
    sessionId: session.sessionId,
    ...(session.title === undefined ? {} : { title: session.title }),
  });
  if (!reply.ok) {
    fail(reply.error);
    return undefined;
  }
  await refreshChatList();
  await openChat(reply.value.id);
  return reply.value.id;
}

/** Puts a chat in `target.section` (undefined: the first, unsectioned one) before `target.before` (undefined: last). */
export async function moveChat(chat: ChatId, target: { readonly section: SectionId | undefined; readonly before: ChatId | undefined }): Promise<void> {
  assert(target.before !== chat, 'moveChat: a chat is not placed before itself');
  const reply = await aiChatMove({
    projectPath: requireProject(),
    chat,
    ...(target.section === undefined ? {} : { section: target.section }),
    ...(target.before === undefined ? {} : { before: target.before }),
  });
  if (reply.ok) {
    applyList(reply.value);
  } else {
    fail(reply.error);
  }
}

/** Starts a section and returns its id, or undefined when the main process refused (a repeated name, too many). */
export async function createSection(name: string): Promise<SectionId | undefined> {
  const known = new Set(state.sections.map((section) => section.id));
  const list = await changeSections({ kind: 'create', name });
  return list?.sections.find((section) => !known.has(section.id))?.id;
}

export async function renameSection(section: SectionId, name: string): Promise<void> {
  await changeSections({ kind: 'rename', section, name });
}

/** Deletes a section; its chats move to the first section, none is deleted. */
export async function deleteSection(section: SectionId): Promise<void> {
  await changeSections({ kind: 'delete', section });
}

export async function collapseSection(section: SectionId, change: { readonly collapsed: boolean }): Promise<void> {
  await changeSections({ kind: 'collapse', section, collapsed: change.collapsed });
}

/** Puts a section before `before` (undefined: last). */
export async function moveSection(section: SectionId, target: { readonly before: SectionId | undefined }): Promise<void> {
  await changeSections({ kind: 'move', section, before: target.before });
}

/** The `@` picker's rows for `query`: project files and skills. A failure is the caller's to show or ignore. */
export function mentionCandidates(query: string, kinds: readonly MentionKind[]): Promise<AiReply<readonly MentionCandidate[]>> {
  return aiMentions({ projectPath: requireProject(), query, kinds });
}

/** The full copy of an image `chat` was sent, as a data URL; undefined when it is no longer kept. */
export async function readSentImage(chat: ChatId, image: ChatImageId): Promise<string | undefined> {
  const reply = await aiChatImage({ projectPath: requireProject(), chat, image });
  return reply.ok ? `data:${reply.value.mimeType};base64,${reply.value.data}` : undefined;
}

/** One pending file's text before and after a turn, for the changes card's inline diff. */
export function loadChangeDiff(chat: ChatId, turn: TurnId, path: string): Promise<AiReply<DiffReply>> {
  return aiDiff({ projectPath: requireProject(), chat, turn, path });
}

/** Asks the agent to compact its context now. The agent reports progress as compaction events. */
export async function compactChat(chat: ChatId): Promise<void> {
  const reply = await aiCompact({ projectPath: requireProject(), chat });
  if (!reply.ok) {
    fail(reply.error);
  }
}

export async function deleteChat(chat: ChatId): Promise<void> {
  const projectPath = requireProject();
  const reply = await aiChatDelete({ projectPath, chat });
  if (!reply.ok) {
    fail(reply.error);
    return;
  }
  update((current) => {
    const views = new Map(current.views);
    views.delete(chat);
    const drafts = new Map(current.drafts);
    drafts.delete(chat);
    const queue = new Map(current.queue);
    queue.delete(chat);
    const queuePaused = new Set(current.queuePaused);
    queuePaused.delete(chat);
    return {
      ...current,
      chats: current.chats.filter((other) => other.id !== chat),
      open: current.open === chat ? undefined : current.open,
      views,
      drafts,
      queue,
      queuePaused,
    };
  });
  schedulePersist();
}

export function setDraft(chat: ChatId, change: (draft: ChatDraft) => ChatDraft): void {
  update((current) => {
    const drafts = new Map(current.drafts);
    const next = change(current.drafts.get(chat) ?? EMPTY_DRAFT);
    assert(next.attachments.length <= AI_LIMITS.attachmentsMax, 'setDraft: attachments are bounded');
    // Delete then set: the map stays ordered by recency, which the stored drafts' bound relies on.
    drafts.delete(chat);
    drafts.set(chat, { segments: boundSegments(next.segments), attachments: next.attachments });
    return { ...current, drafts };
  });
  schedulePersist();
}

/**
 * Asks the open chat's message box to take the keyboard, caret at the end of its draft. A counter rather than a flag: the box reads
 * it in an effect, so it focuses when it mounts after the panel opens and again when it is already mounted, with no timer.
 */
export function requestComposerFocus(): void {
  update((current) => ({ ...current, composerFocusRequests: current.composerFocusRequests + 1 }));
}

/** Registers where the bundled instructions of a built-in chip come from; the renderer holds their text, the main process never reads it. */
export function registerBuiltinChipText(resolve: (id: BuiltinChipId) => string): void {
  builtinChipText = resolve;
}

let builtinChipText: ((id: BuiltinChipId) => string) | undefined;

function builtinTextOf(id: BuiltinChipId): string {
  assert(builtinChipText !== undefined, 'aiStore: built-in chip text is registered before a chip can be sent');
  return builtinChipText(id);
}

/** Registers the check a send runs on its chips: the names of component mentions that no longer match the project (none: send). */
export function registerMentionCheck(check: (segments: ComposerSegments) => readonly string[]): void {
  mentionCheck = check;
}

// Unset until the composer's component mentions load; a draft can only hold a component chip once they have.
let mentionCheck: ((segments: ComposerSegments) => readonly string[]) | undefined;

/** What a prompt carries to the main process. `parts` only when the message has a chip: a plain message is plain text, as before. */
interface PromptContent {
  readonly text: string;
  readonly parts: readonly PromptPart[] | undefined;
  readonly attachments: readonly PromptAttachment[];
}

/**
 * The draft as a prompt, or undefined (and the reason shown) when a component mention no longer matches the
 * project: the message is refused whole rather than sent with a path the agent cannot find.
 */
function contentOf(draft: ChatDraft): PromptContent | undefined {
  const hasChip = draft.segments.some((segment) => segment.kind === 'chip');
  const invalid = hasChip && mentionCheck !== undefined ? mentionCheck(draft.segments) : [];
  if (invalid.length > 0) {
    fail({ code: 'invalid', ...described('ai.store.mentionInvalid', { names: invalid.join(', ') }) });
    return undefined;
  }
  const text = draftText(draft);
  if (text.length > AI_LIMITS.promptCharsMax) {
    // Typed words and selected code together: refused whole, never cut.
    fail({ code: 'invalid', ...described('ai.store.messageTooLong', { max: AI_LIMITS.promptCharsMax }) });
    return undefined;
  }
  return {
    text,
    parts: hasChip ? promptPartsOf(draft.segments, builtinTextOf) : undefined,
    attachments: draft.attachments.map((entry) => entry.attachment),
  };
}

function partsField(content: PromptContent): { readonly parts?: readonly PromptPart[] } {
  return content.parts === undefined ? {} : { parts: content.parts };
}

function submitPrompt(chat: ChatId, content: PromptContent): Promise<AiReply<{ readonly turn: TurnId }>> {
  return aiPrompt({ projectPath: requireProject(), chat, text: content.text, attachments: content.attachments, ...partsField(content) });
}

function submitSteer(chat: ChatId, content: PromptContent): Promise<AiReply<unknown>> {
  return aiSteer({ projectPath: requireProject(), chat, text: content.text, attachments: content.attachments, ...partsField(content) });
}

/** What a refused send does to the panel: a sign-in failure is the sign-in card's, an untrusted project asks again. */
function reportSendFailure(error: AiFailure): void {
  // A sign-in failure is drawn by the sign-in card (the host publishes the agent's status); a toast would repeat it.
  if (error.code !== 'sign-in') {
    fail(error);
  }
  if (error.code === 'not-trusted') {
    update((current) => ({ ...current, trusted: false }));
  }
}

/** How a send of pins fared: its reply started; the chat could not take a message just now; or it was refused, and why was shown. */
export type PinMessageOutcome = { readonly kind: 'sent'; readonly turn: TurnId } | { readonly kind: 'taken' } | { readonly kind: 'refused' };

/**
 * Sends a message of comment pins (pins/pinStore.ts): their instructions travel as `pins`, their images as the
 * attachments, and `text` is the plain words the transcript keeps. A pin's `@` chips reach the agent as the chat's
 * would: a reference is in the pin's words, and the files, skills and instructions it mentions (`mentions`) travel as
 * parts; a component mention that no longer matches the project refuses the send, as it refuses the chat's. `taken`
 * (the chat is answering, or full) shows nothing: the caller sends to a chat of its own. Any other refusal is shown as
 * any send's is.
 */
export async function sendPinMessage(
  chat: ChatId,
  message: {
    readonly text: string;
    readonly attachments: readonly PromptAttachment[];
    readonly pins: PinBrief;
    readonly drafts: readonly ComposerSegments[];
    readonly mentions: ComposerSegments;
  },
): Promise<PinMessageOutcome> {
  assert(message.pins.pins.length >= 1, 'sendPinMessage: a message of pins has a pin');
  const invalid = mentionCheck === undefined ? [] : message.drafts.flatMap((draft) => mentionCheck?.(draft) ?? []);
  if (invalid.length > 0) {
    fail({ code: 'invalid', ...described('ai.store.mentionInvalid', { names: [...new Set(invalid)].join(', ') }) });
    return { kind: 'refused' };
  }
  const parts = message.mentions.length === 0 ? undefined : promptPartsOf([{ kind: 'text', text: `${message.text}\n\n` }, ...message.mentions], builtinTextOf);
  const reply = await aiPrompt({
    projectPath: requireProject(),
    chat,
    text: message.text,
    attachments: message.attachments,
    pins: message.pins,
    ...(parts === undefined ? {} : { parts }),
  });
  if (!reply.ok) {
    if (reply.error.code === 'busy' || reply.error.code === 'read-only') {
      return { kind: 'taken' };
    }
    reportSendFailure(reply.error);
    return { kind: 'refused' };
  }
  return { kind: 'sent', turn: reply.value.turn };
}

/** Tells `listener` after every change of the store; returns the unsubscribe. For stores that follow chats (comment pins). */
export function subscribeAiState(listener: () => void): () => void {
  return subscribe(listener);
}

/**
 * Sends an earlier message again (Resend, Retry), with its chips as they were sent: a code chip sends the code it
 * captured then. A component mention that no longer matches the project refuses it, as it refuses any send.
 */
export async function resendMessage(chat: ChatId, message: { readonly text: string; readonly parts?: readonly SentPart[] | undefined }): Promise<boolean> {
  const content = contentOf({ segments: segmentsOfSent(message.text, message.parts), attachments: [] });
  if (content === undefined || content.text.trim() === '') {
    return false;
  }
  const reply = await submitPrompt(chat, content);
  if (!reply.ok) {
    reportSendFailure(reply.error);
    return false;
  }
  return true;
}

/** Sends the chat's draft, or `text` when given (a quick reply, a hand-off). True when the agent took it. */
export async function sendPrompt(chat: ChatId, text?: string): Promise<boolean> {
  const draft = state.drafts.get(chat) ?? EMPTY_DRAFT;
  const content = text === undefined ? contentOf(draft) : { text, parts: undefined, attachments: [] };
  if (content === undefined) {
    return false; // A mention no longer matches: the draft stays as it is, its chip marked.
  }
  if (content.text.trim() === '' && content.attachments.length === 0) {
    return false;
  }
  if (text === undefined) {
    setDraft(chat, () => EMPTY_DRAFT);
  }
  const reply = await submitPrompt(chat, content);
  if (!reply.ok) {
    if (text === undefined) {
      setDraft(chat, () => draft); // Nothing was sent: the words are not lost.
    }
    reportSendFailure(reply.error);
    return false;
  }
  return true;
}

/**
 * Sends the draft into the running turn (⏎ while the agent works). An agent that cannot take it, or
 * refuses, gets it later instead: it joins the queue, so the words are neither lost nor dropped.
 */
export async function steerPrompt(chat: ChatId): Promise<boolean> {
  const draft = state.drafts.get(chat) ?? EMPTY_DRAFT;
  if (isDraftEmpty(draft)) {
    return false;
  }
  const content = contentOf(draft);
  if (content === undefined) {
    return false;
  }
  setDraft(chat, () => EMPTY_DRAFT);
  const reply = await submitSteer(chat, content);
  if (reply.ok) {
    return true;
  }
  if (reply.error.code === 'delivered') {
    // The agent has the message: it is not queued (that would send it twice) and the box stays empty.
    reportSendFailure(reply.error);
    return true;
  }
  const queued = reply.error.code === 'unsupported' || reply.error.code === 'agent-failed' || reply.error.code === 'busy';
  if (queued && enqueue(chat, draft)) {
    if (state.views.get(chat)?.running === undefined) {
      void sendNextQueued(chat); // The turn ended while the steer was in flight: nothing to wait for.
    }
    return true;
  }
  setDraft(chat, () => draft);
  reportSendFailure(reply.error);
  return false;
}

/**
 * Sends a reply the panel wrote for the person (a choice picked for a pin's question), leaving their draft as it
 * is. Idle: a message of its own. While the agent works: into the running turn (`whileRunning: 'steer'`) or after
 * it (`'queue'`); a refused steer queues too, so the answer is never lost. True when it was sent or is waiting.
 */
export async function sendReply(chat: ChatId, text: string, options: { readonly whileRunning: 'steer' | 'queue' }): Promise<boolean> {
  assert(text.trim() !== '', 'sendReply: a reply has words');
  if (state.views.get(chat)?.running === undefined) {
    return sendPrompt(chat, text);
  }
  const draft = draftFromText(text);
  if (options.whileRunning === 'queue') {
    return enqueue(chat, draft);
  }
  const reply = await submitSteer(chat, { text, parts: undefined, attachments: [] });
  if (reply.ok || reply.error.code === 'delivered') {
    return true;
  }
  const queueable = reply.error.code === 'unsupported' || reply.error.code === 'agent-failed' || reply.error.code === 'busy';
  if (queueable && enqueue(chat, draft)) {
    if (state.views.get(chat)?.running === undefined) {
      void sendNextQueued(chat); // The turn ended while the steer was in flight.
    }
    return true;
  }
  reportSendFailure(reply.error);
  return false;
}

/**
 * Sets the draft aside until the running turn ends (⌘⏎). With no turn running there is nothing to wait
 * for, so it sends. A queue that is full refuses the message and keeps the draft.
 */
export async function queuePrompt(chat: ChatId): Promise<boolean> {
  const draft = state.drafts.get(chat) ?? EMPTY_DRAFT;
  if (isDraftEmpty(draft)) {
    return false;
  }
  if (state.views.get(chat)?.running === undefined) {
    return sendPrompt(chat);
  }
  if (!enqueue(chat, draft)) {
    return false;
  }
  setDraft(chat, () => EMPTY_DRAFT);
  return true;
}

export function removeQueued(chat: ChatId, id: string): void {
  update((current) => {
    const remaining = (current.queue.get(chat) ?? []).filter((entry) => entry.id !== id);
    return { ...current, queue: withQueue(current.queue, chat, remaining) };
  });
}

/** Sends one queued message now: into the running turn, or as a new turn when none runs. A refusal leaves it queued. */
export async function sendQueuedNow(chat: ChatId, id: string): Promise<boolean> {
  const entry = (state.queue.get(chat) ?? []).find((candidate) => candidate.id === id);
  if (entry === undefined) {
    return false;
  }
  removeQueued(chat, id);
  const content = contentOf(entry.draft);
  if (content === undefined) {
    putBack(chat, entry);
    return false;
  }
  const reply = state.views.get(chat)?.running === undefined ? await submitPrompt(chat, content) : await submitSteer(chat, content);
  if (!reply.ok) {
    if (reply.error.code === 'delivered') {
      reportSendFailure(reply.error); // The agent has it: the entry stays out of the queue.
      return true;
    }
    putBack(chat, entry);
    reportSendFailure(reply.error);
    return false;
  }
  return true;
}

/** Sends the held queue's first message and lifts the pause ("Resume"). */
export function resumeQueue(chat: ChatId): Promise<void> {
  update((current) => ({ ...current, queuePaused: withoutChat(current.queuePaused, chat) }));
  return state.views.get(chat)?.running === undefined ? sendNextQueued(chat) : Promise.resolve();
}

/** Adds to the chat's queue; false (and a message) when the queue is at its bound. */
function enqueue(chat: ChatId, draft: ChatDraft): boolean {
  const queued = state.queue.get(chat) ?? [];
  if (queued.length >= AI_LIMITS.queuedPromptsMax) {
    fail({ code: 'invalid', ...described('ai.store.queueFull', { count: AI_LIMITS.queuedPromptsMax }) });
    return false;
  }
  const entry: QueuedPrompt = { id: crypto.randomUUID(), text: draftText(draft), draft };
  update((current) => ({ ...current, queue: withQueue(current.queue, chat, [...(current.queue.get(chat) ?? []), entry]) }));
  return true;
}

/** A refused queued message returns to the front and the queue pauses: nothing sends itself after a failure. */
function putBack(chat: ChatId, entry: QueuedPrompt): void {
  update((current) => ({
    ...current,
    queue: withQueue(current.queue, chat, [entry, ...(current.queue.get(chat) ?? [])]),
    queuePaused: new Set([...current.queuePaused, chat]),
  }));
}

async function sendNextQueued(chat: ChatId): Promise<void> {
  const entry = (state.queue.get(chat) ?? [])[0];
  if (entry === undefined || state.queuePaused.has(chat)) {
    return;
  }
  // Out of the queue before the send, so a second trigger cannot send it twice.
  removeQueued(chat, entry.id);
  const content = contentOf(entry.draft);
  if (content === undefined) {
    putBack(chat, entry); // Held, and the queue paused, until the person fixes or removes it.
    return;
  }
  const reply = await submitPrompt(chat, content);
  if (!reply.ok) {
    putBack(chat, entry);
    reportSendFailure(reply.error);
  }
}

function withQueue(queue: AiState['queue'], chat: ChatId, entries: readonly QueuedPrompt[]): AiState['queue'] {
  assert(entries.length <= AI_LIMITS.queuedPromptsMax, 'withQueue: the queue is bounded');
  const next = new Map(queue);
  if (entries.length === 0) {
    next.delete(chat);
  } else {
    next.set(chat, entries);
  }
  return next;
}

function withoutChat(chats: ReadonlySet<ChatId>, chat: ChatId): ReadonlySet<ChatId> {
  const next = new Set(chats);
  next.delete(chat);
  return next;
}

/**
 * Asks the agent to stop the chat's turn and everything it started. Resolves whether the stop reached the agent; when it
 * did not, the failure is shown (the panel's toast), so a Stop that only spins is never the whole story.
 */
export async function stopChat(chat: ChatId, childSessionId?: string): Promise<boolean> {
  const reply = await aiCancel({ projectPath: requireProject(), chat, ...(childSessionId === undefined ? {} : { childSessionId }) });
  if (!reply.ok) {
    fail(reply.error);
  }
  return reply.ok;
}

export async function answerElicitation(chat: ChatId, request: ElicitationId, answer: ElicitationAnswer): Promise<void> {
  const reply = await aiElicitation({ projectPath: requireProject(), chat, request, answer });
  if (!reply.ok) {
    fail(reply.error);
  }
}

// Requests whose answer is on its way to the main process. The card's buttons, its number keys (a held
// key repeats) and the pinned strip all end here, so the first answer wins and the rest are dropped:
// one request, one answer sent. A request is only ever in here while its call is in flight.
const answeringPermissions = new Set<PermissionRequestId>();

export async function answerPermission(chat: ChatId, request: PermissionRequestId, optionId: string | undefined): Promise<void> {
  if (answeringPermissions.has(request)) {
    return;
  }
  answeringPermissions.add(request);
  try {
    const reply = await aiPermission({
      projectPath: requireProject(),
      chat,
      request,
      answer: optionId === undefined ? { kind: 'cancel' } : { kind: 'option', optionId },
    });
    if (!reply.ok) {
      fail(reply.error);
    }
  } finally {
    answeringPermissions.delete(request);
  }
}

/** Changes one of the chat's settings. True when the agent took it; a refusal is shown as a toast. */
export async function setChatOption(chat: ChatId, option: string, value: string): Promise<boolean> {
  const reply = await aiSetOption({ projectPath: requireProject(), chat, option, value });
  if (!reply.ok) {
    fail(reply.error);
    return false;
  }
  // The main process remembers a change that went through; this copy follows so the next new chat shows it at once.
  const agent = state.chats.find((candidate) => candidate.id === chat)?.agent;
  if (agent !== undefined) {
    update((current) => ({ ...current, remembered: applyRemember(current.remembered, agent, { kind: 'set', option, value }) }));
  }
  return true;
}

/** A choice made before the chat has a session (or any pick in a menu): remembered for `agent`'s next new chats, last writer wins. */
export async function rememberChoice(agent: AgentId, option: string, value: string): Promise<void> {
  update((current) => ({ ...current, remembered: applyRemember(current.remembered, agent, { kind: 'set', option, value }) }));
  const reply = await aiRemember({ projectPath: requireProject(), agent, action: { kind: 'set', option, value } });
  if (!reply.ok) {
    fail(reply.error);
  }
}

/** "Reset to defaults": forgets what `agent` remembers, so its next new chats start from the agent's own settings. */
export async function resetRememberedSettings(agent: AgentId): Promise<void> {
  update((current) => ({ ...current, remembered: applyRemember(current.remembered, agent, { kind: 'reset' }) }));
  const reply = await aiRemember({ projectPath: requireProject(), agent, action: { kind: 'reset' } });
  if (!reply.ok) {
    fail(reply.error);
  }
}

export function reviewChange(chat: ChatId, turn: TurnId, path: string, action: ReviewAction): Promise<ReviewOutcome> {
  return aiReview({ projectPath: requireProject(), chat, turn, path, action });
}

export function dismissAiError(): void {
  update((current) => ({ ...current, error: undefined, errorRef: undefined }));
}

/** Applies one pushed batch; exported for tests, which drive the store without IPC. */
export function receiveEvents(push: { readonly projectPath: string; readonly chat: ChatId; readonly events: readonly ChatEvent[] }): void {
  if (push.projectPath !== state.projectPath) {
    return;
  }
  const lastOf = <K extends ChatEvent['kind']>(kind: K): Extract<ChatEvent, { readonly kind: K }> | undefined =>
    [...push.events].reverse().find((event): event is Extract<ChatEvent, { readonly kind: K }> => event.kind === kind);
  update((current) => {
    const view = current.views.get(push.chat);
    const views = view === undefined ? current.views : withView(current.views, push.chat, reduceChat(view, push.events));
    const title = lastOf('title');
    const usage = lastOf('usage');
    // The list mirrors what the main process stores from the same events, so a row shows them without a re-read.
    const chats =
      title === undefined && usage === undefined
        ? current.chats
        : current.chats.map((chat) =>
            chat.id === push.chat
              ? {
                  ...chat,
                  ...(title === undefined ? {} : { title: title.title, updatedAt: Date.now() }),
                  ...(usage === undefined ? {} : { context: { used: usage.used, size: usage.size } }),
                }
              : chat,
          );
    return { ...current, views, chats };
  });
  const ended = lastOf('turn-end');
  if (ended !== undefined && state.views.get(push.chat)?.running === undefined) {
    afterTurnEnd(push.chat, ended.stop);
  }
}

/**
 * A turn ended: the chat is read at once when it is open on screen, else marked unread (as the main process
 * marks it); and the next queued message goes only after a normal end, never after an error or a stop.
 */
function afterTurnEnd(chat: ChatId, stop: TurnStop): void {
  if (state.open === chat && state.visibility === 'visible') {
    void markRead(chat);
  } else {
    update((current) => ({ ...current, chats: current.chats.map((other) => (other.id === chat ? { ...other, unread: true } : other)) }));
  }
  if ((state.queue.get(chat) ?? []).length === 0) {
    return;
  }
  if (stop === 'end_turn') {
    update((current) => ({ ...current, queuePaused: withoutChat(current.queuePaused, chat) }));
    void sendNextQueued(chat);
  } else {
    update((current) => ({ ...current, queuePaused: new Set([...current.queuePaused, chat]) }));
  }
}

// ---------------------------------------------------------------------------

function listen(): void {
  if (unsubscribe !== undefined) {
    return;
  }
  const events = onAiEvents((push) => {
    receiveEvents(push);
    acknowledgeAiEvents(push.chars);
  });
  const status = onAiAgentStatus((push) => {
    if (push.projectPath === state.projectPath) {
      setAgent(push.availability);
      const options = push.options;
      if (options !== undefined) {
        update((current) => ({ ...current, agentOptions: new Map([...current.agentOptions, [push.availability.agent, options]]) }));
      }
    }
  });
  const setup = onAiSetup((next) => {
    // A "ready" push while the agent's sign-in has expired is runSetup's to apply, together with the fresh availability
    // (one update, no flash of the expired card between the two).
    const expired = state.agents.some((entry) => entry.agent === next.agent && entry.state === 'sign-in');
    // "Unchecked" after a sign-in that worked is read the same way: main may no longer hold the agent as signed out.
    if ((next.step === 'ready' || next.step === 'unchecked') && expired) {
      // The sign-in finished on its own, long after the `signIn` request returned: nobody else will apply it.
      // Leaving this push to runSetup left the card waiting forever (the agent's saved sign-in had expired,
      // which is exactly when a person signs in again).
      void settleSignedIn(next);
    } else {
      setSetup(next);
    }
  });
  unsubscribe = () => {
    events();
    status();
    setup();
  };
}

function setAgent(availability: AgentAvailability): void {
  update((current) => ({
    ...current,
    agents: current.agents.some((agent) => agent.agent === availability.agent)
      ? current.agents.map((agent) => (agent.agent === availability.agent ? availability : agent))
      : [...current.agents, availability],
  }));
}

interface ChatChange {
  readonly title?: string;
  readonly pinned?: boolean;
  readonly archived?: boolean;
  readonly unread?: boolean;
}

/** `reorders: 'yes'` for a change that moves other chats too, so the list is read again after it. */
async function changeChat(chat: ChatId, change: ChatChange, effect: { readonly reorders: 'yes' | 'no' }): Promise<void> {
  const reply = await aiChatUpdate({ projectPath: requireProject(), chat, ...change });
  if (!reply.ok) {
    fail(reply.error);
    return;
  }
  update((current) => ({ ...current, chats: current.chats.map((other) => (other.id === chat ? reply.value : other)) }));
  if (effect.reorders === 'yes') {
    await refreshChatList();
  }
}

async function changeSections(action: SectionAction): Promise<ChatList | undefined> {
  const reply = await aiSections({ projectPath: requireProject(), action });
  if (!reply.ok) {
    fail(reply.error);
    return undefined;
  }
  applyList(reply.value);
  return reply.value;
}

/** The main process's list replaces the renderer's whole: replies to list changes are never merged. */
function applyList(list: ChatList): void {
  update((current) => ({ ...current, chats: list.chats, sections: list.sections, chatsRead: 'ok' }));
}

// ---------------------------------------------------------------------------
// Drafts kept across reloads (draftStorage.ts)
// ---------------------------------------------------------------------------

/** How long typing pauses before the drafts are written; a keystroke does not touch storage. */
const PERSIST_DELAY_MS = 400;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

function schedulePersist(): void {
  if (persistTimer !== undefined) {
    clearTimeout(persistTimer);
  }
  const projectPath = state.projectPath;
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    if (projectPath !== undefined && state.projectPath === projectPath) {
      writeStoredDrafts(projectPath, new Map([...state.drafts].map(([chat, draft]) => [chat, draft.segments])));
    }
  }, PERSIST_DELAY_MS);
}

/** Writes the drafts now; for the moment a project's state is about to be replaced. */
function flushDrafts(): void {
  if (persistTimer === undefined) {
    return;
  }
  clearTimeout(persistTimer);
  persistTimer = undefined;
  if (state.projectPath !== undefined) {
    writeStoredDrafts(state.projectPath, new Map([...state.drafts].map(([chat, draft]) => [chat, draft.segments])));
  }
}

/** Restores stored drafts for chats that exist and have nothing typed in this window yet. */
function withStoredDrafts(
  drafts: ReadonlyMap<ChatId, ChatDraft>,
  chats: readonly ChatSummary[],
  stored: ReadonlyMap<ChatId, ComposerSegments>,
): ReadonlyMap<ChatId, ChatDraft> {
  const known = new Set(chats.map((chat) => chat.id));
  const next = new Map(drafts);
  for (const [chat, segments] of stored) {
    if (known.has(chat) && !next.has(chat)) {
      next.set(chat, { segments: boundSegments(segments), attachments: [] });
    }
  }
  assert(next.size <= drafts.size + stored.size, 'withStoredDrafts: only stored drafts were added');
  return next;
}

function withView(views: ReadonlyMap<ChatId, ChatView>, chat: ChatId, view: ChatView): ReadonlyMap<ChatId, ChatView> {
  const next = new Map(views);
  next.delete(chat);
  next.set(chat, view);
  const held = viewHolder?.() ?? new Set<ChatId>();
  // Oldest first in insertion order: the least recently changed transcripts leave first.
  for (const [key, kept] of next) {
    if (next.size <= VIEWS_MAX) {
      break;
    }
    if (key !== state.open && key !== chat && kept.running === undefined && !held.has(key)) {
      next.delete(key);
    }
  }
  assert(next.size <= VIEWS_MAX + 1 + VIEWS_KEPT_MAX, 'withView: transcripts in memory are bounded');
  return next;
}

function fail(error: AiFailure): void {
  update((current) => ({ ...current, ...failureFields(error) }));
}

/** The two fields that show a failure: its English text and the reference the panel translates. */
function failureFields(error: AiFailure | undefined): Pick<AiState, 'error' | 'errorRef'> {
  return { error: error?.message, errorRef: error?.messageRef };
}

function firstFailure(...replies: readonly { readonly ok: boolean; readonly error?: AiFailure }[]): AiFailure | undefined {
  return replies.find((reply) => !reply.ok)?.error;
}

function requireProject(): string {
  const projectPath = state.projectPath;
  assert(projectPath !== undefined, 'aiStore: a project is loaded before the panel acts in it');
  return projectPath;
}

const PREFERRED_AGENT_KEY = 'stacki.ai.agent';

/** The agent a new chat uses: the last one chosen, else Claude. */
export function preferredAgent(): AgentId {
  let stored: string | undefined;
  try {
    stored = localStorage.getItem(PREFERRED_AGENT_KEY) ?? undefined;
  } catch {
    stored = undefined;
  }
  const remembered = AGENT_IDS.find((id) => id === stored);
  // Claude is the default; the composer's provider menu changes it, and the choice is remembered.
  const agent = remembered ?? 'claude';
  assert(AGENT_IDS.includes(agent), 'preferredAgent: a known agent');
  return agent;
}

export function rememberAgent(agent: AgentId): void {
  try {
    localStorage.setItem(PREFERRED_AGENT_KEY, agent);
  } catch {
    // A preference that cannot be stored is only forgotten.
  }
}

/** One guided-setup step for `agent`: detect, install, sign in, paste a code, cancel, sign out. */
export async function runSetup(agent: AgentId, action: SetupAction): Promise<void> {
  const projectPath = requireProject();
  const reply = await aiSetup({ projectPath, agent, action });
  if (!reply.ok) {
    fail(reply.error);
    return;
  }
  if (reply.value.step === 'ready' && (action.kind === 'signIn' || action.kind === 'code')) {
    await settleSignedIn(reply.value);
  } else {
    setSetup(reply.value);
  }
  if (reply.value.step === 'ready') {
    // Signed in: the agent's connector comes next, without a separate step for the person.
    const availability = state.agents.find((entry) => entry.agent === agent);
    if (availability?.state === 'needs-install' || availability?.state === 'missing-cli') {
      await installAgent(agent);
    }
  }
}

/**
 * Signed in: the host cleared its sign-in wait. Read the agent's availability first and apply it with the
 * setup in one update, so the sign-in card gives way without a flash of the old "expired" card.
 */
async function settleSignedIn(next: SetupState): Promise<void> {
  const projectPath = state.projectPath;
  const agents = projectPath === undefined ? undefined : await aiAgents(projectPath);
  const fresh = agents?.ok === true && state.projectPath === projectPath ? agents.value.agents : undefined;
  update((current) => ({
    ...current,
    agents: fresh ?? current.agents,
    setups: new Map([...current.setups, [next.agent, next]]),
  }));
}

/** `outdated`: the update ran, or ended, and the CLI in use is still too old to list today's models. */
export type CliUpdateOutcome = 'updated' | 'outdated';

/**
 * Updates the agent's own CLI, then reads the agents again: the app reads the installed version to say whether it
 * worked, and asks an updated CLI for its models. undefined: nothing to say (one is running, or the failure is shown).
 */
export async function updateAgentCli(agent: AgentId): Promise<CliUpdateOutcome | undefined> {
  const projectPath = requireProject();
  if (state.updating.has(agent)) {
    return undefined;
  }
  update((current) => ({ ...current, updating: new Set([...current.updating, agent]) }));
  const reply = await aiSetup({ projectPath, agent, action: { kind: 'update' } });
  const agents = reply.ok ? await aiAgents(projectPath) : undefined;
  update((current) => ({ ...current, updating: new Set([...current.updating].filter((id) => id !== agent)) }));
  if (state.projectPath !== projectPath) {
    return undefined; // Another project opened meanwhile.
  }
  if (!reply.ok) {
    fail(reply.error);
    return undefined;
  }
  setSetup(reply.value);
  if (agents?.ok !== true) {
    return 'outdated';
  }
  for (const availability of agents.value.agents) {
    setAgent(availability);
  }
  const now = agents.value.agents.find((entry) => entry.agent === agent);
  return now?.state === 'ready' && now.outdatedCli === undefined ? 'updated' : 'outdated';
}

function setSetup(next: SetupState): void {
  update((current) => ({ ...current, setups: new Map([...current.setups, [next.agent, next]]) }));
}

const OPEN_CHAT_KEY_PREFIX = 'stacki.ai.open.';

/**
 * Opening the panel goes straight to a chat, never the list: the one open last
 * in this project, else the newest, else a new empty one with the preferred agent.
 */
export function openStartingChat(): Promise<void> {
  // The panel and a hand-off (Add to chat) can both ask as the panel opens: one answer, so no second chat is made.
  if (starting === undefined) {
    starting = startingChat().finally(() => {
      starting = undefined;
    });
  }
  return starting;
}

let starting: Promise<void> | undefined;

async function startingChat(): Promise<void> {
  const projectPath = requireProject();
  if (state.open !== undefined) {
    return;
  }
  let last: string | undefined;
  try {
    last = localStorage.getItem(`${OPEN_CHAT_KEY_PREFIX}${projectPath}`) ?? undefined;
  } catch {
    last = undefined;
  }
  // An archived chat is out of the list, so the panel never opens on one.
  const listed = state.chats.filter((chat) => chat.archivedAt === undefined);
  const remembered = listed.find((chat) => chat.id === last);
  const newest = [...listed].sort((left, right) => right.updatedAt - left.updatedAt)[0];
  const chat = remembered ?? newest;
  if (chat !== undefined) {
    await openChat(chat.id);
    return;
  }
  await newChat(preferredAgent());
  assert(state.open !== undefined || state.error !== undefined, 'openStartingChat: a chat is open, or why not is shown');
}

function rememberOpenChat(chat: ChatId): void {
  const projectPath = state.projectPath;
  if (projectPath === undefined) {
    return;
  }
  try {
    localStorage.setItem(`${OPEN_CHAT_KEY_PREFIX}${projectPath}`, chat);
  } catch {
    // A preference that cannot be stored is only forgotten.
  }
}

/**
 * The composer's provider menu: a chat with no message yet becomes a chat with `agent` (the empty
 * one is replaced); one with messages stays as it is, and a new chat with `agent` opens.
 */
export async function switchProvider(chat: ChatId, agent: AgentId, options: { readonly started: boolean }): Promise<ChatId | undefined> {
  const before = state.chats.find((candidate) => candidate.id === chat);
  assert(before === undefined || before.agent !== agent, 'switchProvider: a different provider');
  const draft = state.drafts.get(chat);
  if (!options.started) {
    await deleteChat(chat);
  }
  const next = await newChat(agent);
  if (next !== undefined && draft !== undefined && !options.started) {
    setDraft(next, () => draft); // What the person had typed moves with them.
  }
  return next;
}
