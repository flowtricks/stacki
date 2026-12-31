// A chat as Stacki keeps it: the summary the chat list shows, and the events a
// transcript is made of. The main process turns each ACP update into a
// `ChatEvent` (electron/handlers/ai/agentHost.ts), appends it to the chat's file
// and pushes it to the renderer, whose reducer folds the same events into the
// view (src/features/ai/chatReducer.ts) — live, or replayed from disk. One
// representation for both, so a reopened chat reads exactly as it streamed.
//
// Chats are private to this computer: they live under userData, never in the
// project, so nothing here is ever committed.
import { assert } from '../../core/assert';
import { parseMessageRef, type MessageRef } from '../../core/i18n/messageReference';
import type { Brand } from '../../core/brand';
import { toArray, toRecord } from '../../core/record';
import { parseAgentId, type AgentId } from './agentIds';
import { AI_LIMITS } from './aiLimits';
import { parseElicitationForm, toElicitationId, type ElicitationForm, type ElicitationId } from './elicitation';
import { PIN_LIMITS, PIN_SEND_MODES, parseSentPins, type PinSendMode, type SentPin } from './commentPinBrief';
import {
  BUILTIN_CHIP_IDS,
  SKILL_SOURCES,
  isHostChip,
  isProjectRelativePath,
  isSkillDisplayPath,
  parseMentionChip,
  type BuiltinChipId,
  type CodeOrReferenceChip,
  type SkillSource,
} from './mentions';

export type ChatId = Brand<string, 'ChatId'>;
export type TurnId = Brand<string, 'TurnId'>;
export type PermissionRequestId = Brand<string, 'PermissionRequestId'>;
/** A named section of a project's chat list. */
export type SectionId = Brand<string, 'SectionId'>;

const CHAT_ID = /^c[0-9a-f]{24}$/;
const TURN_ID = /^t[0-9a-f]{16}$/;
const REQUEST_ID = /^p[0-9]{1,15}$/;
const SECTION_ID = /^s[0-9a-f]{16}$/;

export function toChatId(value: string): ChatId {
  if (!CHAT_ID.test(value)) {
    throw new Error('ChatId: expected c<24 hex>');
  }
  assert(value.length === 25, 'ChatId: fixed length');
  return value as ChatId;
}

export function toTurnId(value: string): TurnId {
  if (!TURN_ID.test(value)) {
    throw new Error('TurnId: expected t<16 hex>');
  }
  assert(value.length === 17, 'TurnId: fixed length');
  return value as TurnId;
}

export function toPermissionRequestId(value: string): PermissionRequestId {
  if (!REQUEST_ID.test(value)) {
    throw new Error('PermissionRequestId: expected p<digits>');
  }
  assert(value.startsWith('p'), 'PermissionRequestId: prefixed');
  return value as PermissionRequestId;
}

export function toSectionId(value: string): SectionId {
  if (!SECTION_ID.test(value)) {
    throw new Error('SectionId: expected s<16 hex>');
  }
  assert(value.length === 17, 'SectionId: fixed length');
  return value as SectionId;
}

/** The last context usage an agent reported for a chat: tokens in the window, and the window's size. */
export interface ChatContext {
  readonly used: number;
  readonly size: number;
}

/** A chat as the list shows it. `section` undefined: the implicit first section. `rank`: position within its section. */
export interface ChatSummary {
  readonly id: ChatId;
  readonly agent: AgentId;
  readonly title: string;
  readonly pinned: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly section: SectionId | undefined;
  readonly rank: number;
  /** When the person archived the chat; undefined while it is in the list. */
  readonly archivedAt: number | undefined;
  /** A turn ended in the chat while the person was elsewhere. */
  readonly unread: boolean;
  readonly context: ChatContext | undefined;
  /** The chat this one was forked from. */
  readonly forkOf: ChatId | undefined;
}

export interface ChatSection {
  readonly id: SectionId;
  readonly name: string;
  readonly collapsed: boolean;
  /** Position among the sections, 0-based. */
  readonly rank: number;
}

/** Everything the list needs, in one value: replies to list changes replace the renderer's copy whole. */
export interface ChatList {
  readonly chats: readonly ChatSummary[];
  readonly sections: readonly ChatSection[];
}

export type UserSendMode = 'send' | 'steer' | 'queued';

/** A part of a sent message as the transcript keeps it: enough to draw the chip and show what the agent was given. */
export type SentPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'file'; readonly path: string; readonly truncated: boolean; readonly excerpt: string | undefined }
  | { readonly kind: 'skill'; readonly name: string; readonly source: SkillSource; readonly path: string }
  | { readonly kind: 'builtin'; readonly id: BuiltinChipId; readonly textHash: string }
  /** A reference chip (component, element, member, CSS, asset, page) or a code selection, as it stood in the message. */
  | { readonly kind: 'chip'; readonly chip: CodeOrReferenceChip }
  /** Comment pins sent with "Send all" (commentPinBrief.ts): each pin's number, words and names, never the agent's instructions. */
  | { readonly kind: 'pins'; readonly mode: PinSendMode; readonly pins: readonly SentPin[] };

export type CompactionStatus = 'in_progress' | 'completed' | 'failed' | 'cancelled';

/** OpenCode's child-session identity, carried by its native ACP projection. */
export interface OpenCodeChildSession {
  readonly id: string;
  readonly parentID: string;
  readonly depth: number;
  readonly title: string | undefined;
}

export type OpenCodeChildStatus = 'created' | 'running' | 'completed' | 'failed' | 'interrupted';

export type ToolKindName = 'read' | 'edit' | 'delete' | 'move' | 'search' | 'execute' | 'think' | 'fetch' | 'switch_mode' | 'other';
export type ToolStatusName = 'pending' | 'in_progress' | 'completed' | 'failed';
/** `sign-in`: the turn ended because the agent needs the person to sign in again; the panel shows one sign-in card, never an error. */
export type TurnStop = 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled' | 'error' | 'sign-in';
export type ReviewState = 'pending' | 'kept' | 'undone';
export type FileChangeKind = 'modified' | 'created' | 'deleted';

export interface ChatDiff {
  readonly path: string;
  readonly oldText: string | undefined;
  readonly newText: string;
}

export interface ChatAttachmentName {
  readonly kind: 'image' | 'file';
  readonly name: string;
  /** A small JPEG data URL of a sent image (`THUMBNAIL_PREFIX`); absent for files and in chats stored before thumbnails. */
  readonly thumbnail?: string | undefined;
  /** The full copy of a sent image, kept beside the chat; absent in older chats, and the file may since have been removed. */
  readonly original?: ChatImageId | undefined;
}

/** The file name of a kept image: 32 hex of its digest and its type's extension. Never a path. */
export type ChatImageId = Brand<string, 'ChatImageId'>;
const CHAT_IMAGE_ID = /^[0-9a-f]{32}\.(png|jpg|webp|gif)$/;

export function toChatImageId(value: string): ChatImageId {
  if (!CHAT_IMAGE_ID.test(value)) {
    throw new Error('ChatImageId: expected <32 hex>.<png|jpg|webp|gif>');
  }
  assert(!value.includes('/'), 'ChatImageId: a file name, not a path');
  return value as ChatImageId;
}

/** The only form a stored thumbnail takes: a JPEG, so the transcript never draws an unvetted media type. */
export const THUMBNAIL_PREFIX = 'data:image/jpeg;base64,';

export interface ChatOption {
  readonly id: string;
  readonly name: string;
  readonly category: string | undefined;
  readonly currentValue: string;
  readonly choices: readonly { readonly value: string; readonly name: string; readonly description: string | undefined }[];
}

export interface ChatCommand {
  readonly name: string;
  readonly description: string;
  readonly hint: string | undefined;
}

export interface ChatFileChange {
  readonly path: string;
  readonly change: FileChangeKind;
  readonly review: ReviewState;
}

/** Everything a transcript is made of. `turn` ties an event to the prompt that caused it. */
export type ChatEvent =
  | {
      readonly kind: 'user';
      readonly turn: TurnId;
      readonly text: string;
      readonly attachments: readonly ChatAttachmentName[];
      readonly at: number;
      /** The mentions and text the message was made of; `text` stays the plain fallback old readers show. */
      readonly parts?: readonly SentPart[] | undefined;
      readonly mode?: UserSendMode | undefined;
    }
  | {
      readonly kind: 'text';
      readonly turn: TurnId;
      readonly role: 'agent' | 'thought';
      readonly text: string;
      /** When the first chunk arrived and the last one did; absent in chats stored before timings, which show no duration. */
      readonly at?: number | undefined;
      readonly until?: number | undefined;
      /** The subagent call that said it (Claude's `parentToolUseId`); absent for the agent's own words and in chats stored before subagents were told apart. */
      readonly parent?: string | undefined;
      /** OpenCode's child session that emitted this update; distinct from Claude's tool-call parent. */
      readonly childSession?: OpenCodeChildSession | undefined;
      /** The id of the message it belongs to (ACP `messageId`); absent when the adapter gave none, and in older chats. */
      readonly message?: string;
    }
  | {
      readonly kind: 'tool';
      readonly turn: TurnId;
      readonly call: string;
      readonly title: string | undefined;
      readonly toolKind: ToolKindName | undefined;
      readonly status: ToolStatusName | undefined;
      readonly paths: readonly string[] | undefined;
      readonly diffs: readonly ChatDiff[] | undefined;
      /** Output to append to what the call has shown so far. */
      readonly output: string | undefined;
      readonly exitCode: number | undefined;
      readonly parent: string | undefined;
      readonly childSession?: OpenCodeChildSession | undefined;
      /** When the host last heard of the call; absent in chats stored before timings. */
      readonly at?: number | undefined;
      /** The agent's own name for the tool (Claude's `Bash`, `compact`), when it said. */
      readonly toolName?: string | undefined;
      /** The command a call runs, when the agent sent one. */
      readonly command?: string | undefined;
      /** The call was started in the background (Claude's `run_in_background`). */
      readonly background?: boolean | undefined;
      /** The role of the subagent an Agent or Task call starts (Claude's `subagent_type`: `Explore`), when it said. */
      readonly agentType?: string | undefined;
      /** The model an Agent or Task call asked for (Claude's `model`: `sonnet`), when it named one; absent means the session's model. */
      readonly agentModel?: string | undefined;
      /** The follow-up a SendMessage call sent (Claude's `message`), when it carried one. */
      readonly sentMessage?: string | undefined;
      /** Whom a SendMessage call sent it to (Claude's `to`); matched to a subagent, never shown. */
      readonly sentTo?: string | undefined;
    }
  | {
      readonly kind: 'compaction';
      readonly turn: TurnId | undefined;
      /** The agent's compaction id, or the tool call's id when the agent reports compaction as a call. */
      readonly id: string;
      readonly status: CompactionStatus;
      readonly at: number;
      /** Why a compaction failed, when the agent said; at most `compactionErrorCharsMax` characters. */
      readonly error?: string | undefined;
    }
  | {
      readonly kind: 'plan';
      readonly turn: TurnId;
      readonly entries: readonly { readonly content: string; readonly status: 'pending' | 'in_progress' | 'completed' }[];
    }
  | { readonly kind: 'commands'; readonly commands: readonly ChatCommand[] }
  | { readonly kind: 'options'; readonly options: readonly ChatOption[] }
  | {
      readonly kind: 'permission';
      readonly turn: TurnId;
      readonly request: PermissionRequestId;
      readonly call: string;
      readonly childSession?: OpenCodeChildSession | undefined;
      readonly title: string;
      readonly options: readonly {
        readonly id: string;
        readonly name: string;
        readonly kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
      }[];
    }
  | {
      readonly kind: 'child-status';
      readonly rootSessionId: string;
      readonly childSessionId: string;
      readonly parentSessionId: string;
      readonly depth: number;
      readonly title: string | undefined;
      readonly status: OpenCodeChildStatus;
      readonly error: string | undefined;
      readonly at: number;
    }
  | {
      readonly kind: 'permission-answered';
      readonly request: PermissionRequestId;
      readonly outcome: 'selected' | 'cancelled';
      readonly optionId: string | undefined;
    }
  | { readonly kind: 'elicitation'; readonly turn: TurnId; readonly request: ElicitationId; readonly form: ElicitationForm }
  | { readonly kind: 'elicitation-closed'; readonly request: ElicitationId; readonly outcome: 'submitted' | 'cancelled' }
  | { readonly kind: 'usage'; readonly used: number; readonly size: number }
  | { readonly kind: 'turn-start'; readonly turn: TurnId; readonly at: number }
  | { readonly kind: 'turn-end'; readonly turn: TurnId; readonly stop: TurnStop; readonly message: string | undefined; readonly at: number }
  | { readonly kind: 'changes'; readonly turn: TurnId; readonly files: readonly ChatFileChange[] }
  /** The agent changed files in a turn the ledger did not track: by choice (Settings), or because its snapshot failed. */
  | { readonly kind: 'changes-untracked'; readonly turn: TurnId; readonly reason: UntrackedReason }
  | { readonly kind: 'review'; readonly turn: TurnId; readonly path: string; readonly review: ReviewState }
  | {
      readonly kind: 'notice';
      readonly severity: 'info' | 'warning' | 'error' | 'sign-in';
      readonly text: string;
      /** Stacki's own sentence as a reference, for the renderer to translate; absent for text the agent wrote. `text` stays for old readers. */
      readonly textRef?: MessageRef | undefined;
    }
  | { readonly kind: 'title'; readonly title: string }
  | { readonly kind: 'unsupported'; readonly label: string; readonly labelRef?: MessageRef | undefined };

export type UntrackedReason = 'off' | 'unavailable';

export type ChatEventKind = ChatEvent['kind'];

const TOOL_KINDS: readonly ToolKindName[] = ['read', 'edit', 'delete', 'move', 'search', 'execute', 'think', 'fetch', 'switch_mode', 'other'];
const TOOL_STATUSES: readonly ToolStatusName[] = ['pending', 'in_progress', 'completed', 'failed'];
const STOPS: readonly TurnStop[] = ['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled', 'error', 'sign-in'];
const REVIEWS: readonly ReviewState[] = ['pending', 'kept', 'undone'];
const UNTRACKED_REASONS: readonly UntrackedReason[] = ['off', 'unavailable'];
const CHANGES: readonly FileChangeKind[] = ['modified', 'created', 'deleted'];
const SEVERITIES = ['info', 'warning', 'error', 'sign-in'] as const;
const PERMISSION_KINDS = ['allow_once', 'allow_always', 'reject_once', 'reject_always'] as const;
const PLAN_STATUSES = ['pending', 'in_progress', 'completed'] as const;
const COMPACTION_STATUSES = ['in_progress', 'completed', 'failed', 'cancelled'] as const;
const SEND_MODES = ['send', 'steer', 'queued'] as const;

/** A chat summary as version 2 of the index and the IPC replies carry it: every list field present (absent = undefined where the type says so). */
export function parseChatSummary(input: unknown): ChatSummary {
  const value = object(input, 'ChatSummary');
  const summary: ChatSummary = {
    ...parseChatSummaryBase(value),
    section: value['section'] === undefined ? undefined : toSectionId(text(value['section'], 32, 'ChatSummary.section')),
    rank: count(value['rank'], 'ChatSummary.rank'),
    archivedAt: value['archivedAt'] === undefined ? undefined : count(value['archivedAt'], 'ChatSummary.archivedAt'),
    unread: flag(value['unread'], 'ChatSummary.unread'),
    context: value['context'] === undefined ? undefined : parseChatContext(value['context']),
    forkOf: value['forkOf'] === undefined ? undefined : toChatId(text(value['forkOf'], 32, 'ChatSummary.forkOf')),
  };
  assert(summary.updatedAt >= summary.createdAt, 'ChatSummary: updated no earlier than created');
  assert(summary.forkOf !== summary.id, 'ChatSummary: a chat is not its own fork');
  return summary;
}

/**
 * A summary from a version 1 index, which had no sections, order, archive, unread, usage or forks.
 * Only the migration reads it; `rank` is the record's position in the old list (newest first).
 */
export function parseChatSummaryLegacy(input: unknown, rank: number): ChatSummary {
  const value = object(input, 'ChatSummary');
  const summary: ChatSummary = {
    ...parseChatSummaryBase(value),
    section: undefined,
    rank: count(rank, 'ChatSummary.rank'),
    archivedAt: undefined,
    unread: false,
    context: undefined,
    forkOf: undefined,
  };
  assert(summary.updatedAt >= summary.createdAt, 'ChatSummary: updated no earlier than created');
  return summary;
}

function parseChatSummaryBase(value: Record<string, unknown>) {
  return {
    id: toChatId(text(value['id'], 32, 'ChatSummary.id')),
    agent: parseAgentId(value['agent']),
    title: text(value['title'], AI_LIMITS.titleCharsMax, 'ChatSummary.title'),
    pinned: flag(value['pinned'], 'ChatSummary.pinned'),
    createdAt: count(value['createdAt'], 'ChatSummary.createdAt'),
    updatedAt: count(value['updatedAt'], 'ChatSummary.updatedAt'),
  };
}

export function parseChatContext(input: unknown): ChatContext {
  const value = object(input, 'ChatContext');
  const context: ChatContext = { used: count(value['used'], 'context.used'), size: count(value['size'], 'context.size') };
  if (context.used > AI_LIMITS.contextTokensMax || context.size > AI_LIMITS.contextTokensMax) {
    throw new Error('context: exceeds limit');
  }
  return context;
}

/** A section name as a person types it: trimmed, 1 to `sectionNameCharsMax` characters. */
export function parseSectionName(input: unknown): string {
  const value = text(input, AI_LIMITS.sectionNameCharsMax * 4, 'section.name').trim();
  if (value.length === 0) {
    throw new Error('section.name: expected non-empty text');
  }
  if (value.length > AI_LIMITS.sectionNameCharsMax) {
    throw new Error('section.name: exceeds limit');
  }
  return value;
}

export function parseChatSection(input: unknown): ChatSection {
  const value = object(input, 'ChatSection');
  return {
    id: toSectionId(text(value['id'], 32, 'section.id')),
    name: parseSectionName(value['name']),
    collapsed: flag(value['collapsed'], 'section.collapsed'),
    rank: count(value['rank'], 'section.rank'),
  };
}

/** The list a reply carries: chats and sections, both bounded, section ids unique, every chat's section one that exists. */
export function parseChatList(input: unknown): ChatList {
  const value = object(input, 'ChatList');
  const sections = list(value['sections'], AI_LIMITS.sectionsMax, 'ChatList.sections').map(parseChatSection);
  const chats = list(value['chats'], AI_LIMITS.chatsMax, 'ChatList.chats').map(parseChatSummary);
  const known = new Set(sections.map((section) => section.id));
  if (known.size !== sections.length) {
    throw new Error('ChatList: repeated section id');
  }
  if (chats.some((chat) => chat.section !== undefined && !known.has(chat.section))) {
    throw new Error('ChatList: a chat names a section that is not listed');
  }
  assert(chats.length <= AI_LIMITS.chatsMax, 'parseChatList: chats are bounded');
  return { chats, sections };
}

/** The parts of a stored message. A file's excerpt is bounded; a built-in keeps a hash, never its text. */
export function parseSentPart(input: unknown): SentPart {
  const value = object(input, 'part');
  switch (value['kind']) {
    case 'text':
      return { kind: 'text', text: text(value['text'], AI_LIMITS.promptCharsMax, 'part.text') };
    case 'file': {
      const path = text(value['path'], AI_LIMITS.labelCharsMax, 'part.path');
      if (!isProjectRelativePath(path)) {
        throw new Error('part.path: expected a project-relative path');
      }
      return {
        kind: 'file',
        path,
        truncated: flag(value['truncated'], 'part.truncated'),
        excerpt: value['excerpt'] === undefined ? undefined : text(value['excerpt'], AI_LIMITS.mentionPreviewCharsMax, 'part.excerpt'),
      };
    }
    case 'skill': {
      const path = text(value['path'], AI_LIMITS.labelCharsMax, 'part.path');
      if (!isSkillDisplayPath(path)) {
        throw new Error('part.path: expected a project-relative or ~/ path');
      }
      return { kind: 'skill', name: identifier(value['name']), source: oneOf(value['source'], SKILL_SOURCES, 'part.source'), path };
    }
    case 'builtin': {
      const textHash = text(value['textHash'], 64, 'part.textHash');
      if (!/^[0-9a-f]{8,64}$/.test(textHash)) {
        throw new Error('part.textHash: expected 8 to 64 hex digits');
      }
      return { kind: 'builtin', id: oneOf(value['id'], BUILTIN_CHIP_IDS, 'part.id'), textHash };
    }
    case 'chip': {
      const chip = parseMentionChip(value['chip']);
      if (isHostChip(chip)) {
        throw new Error('part.chip: expected a reference or code chip');
      }
      return { kind: 'chip', chip };
    }
    case 'pins':
      return { kind: 'pins', mode: oneOf(value['mode'], PIN_SEND_MODES, 'part.mode'), pins: parseSentPins(value['pins']) };
    default:
      throw new Error('part.kind: unknown kind');
  }
}

function optionalCount(input: unknown, name: string): number | undefined {
  return input === undefined ? undefined : count(input, name);
}

/** One event, from the chat's file or from IPC. Throws on any shape the union does not allow. */
export function parseChatEvent(input: unknown): ChatEvent {
  const value = object(input, 'ChatEvent');
  const kind = value['kind'];
  const event = parseChatEventOfKind(kind, value);
  assert(event.kind === kind, 'ChatEvent: the parsed kind is the one sent');
  return event;
}

function parseChatEventOfKind(kind: unknown, value: Record<string, unknown>): ChatEvent {
  switch (kind) {
    case 'user':
      return {
        kind,
        turn: turnOf(value),
        text: text(value['text'], AI_LIMITS.promptCharsMax, 'user.text'),
        // A send of pins keeps one picture for each pin, so a stored message holds up to a full board of them.
        attachments: list(value['attachments'], Math.max(AI_LIMITS.attachmentsMax, PIN_LIMITS.pinsMax), 'user.attachments').map((entry) => {
          const attachment = object(entry, 'attachment');
          const kind = oneOf(attachment['kind'], ['image', 'file'] as const, 'attachment.kind');
          const name = label(attachment['name']);
          return {
            kind,
            name,
            ...(attachment['thumbnail'] === undefined ? {} : { thumbnail: thumbnailOf(kind, attachment['thumbnail']) }),
            ...(attachment['original'] === undefined ? {} : { original: originalOf(kind, attachment['original']) }),
          };
        }),
        at: count(value['at'], 'user.at'),
        parts: value['parts'] === undefined ? undefined : list(value['parts'], AI_LIMITS.promptPartsMax, 'user.parts').map(parseSentPart),
        mode: value['mode'] === undefined ? undefined : oneOf(value['mode'], SEND_MODES, 'user.mode'),
      };
    case 'text':
      return {
        kind,
        turn: turnOf(value),
        role: oneOf(value['role'], ['agent', 'thought'] as const, 'text.role'),
        text: text(value['text'], AI_LIMITS.textCharsMax, 'text.text'),
        at: optionalCount(value['at'], 'text.at'),
        until: optionalCount(value['until'], 'text.until'),
        parent: value['parent'] === undefined ? undefined : identifier(value['parent']),
        childSession: value['childSession'] === undefined ? undefined : parseChildSession(value['childSession']),
        ...(value['message'] === undefined ? {} : { message: identifier(value['message']) }),
      };
    case 'compaction':
      return {
        kind,
        turn: value['turn'] === undefined ? undefined : turnOf(value),
        id: identifier(value['id']),
        status: oneOf(value['status'], COMPACTION_STATUSES, 'compaction.status'),
        at: count(value['at'], 'compaction.at'),
        error: value['error'] === undefined ? undefined : text(value['error'], AI_LIMITS.compactionErrorCharsMax, 'compaction.error'),
      };
    case 'tool':
      return parseToolEvent(value);
    case 'plan':
      return {
        kind,
        turn: turnOf(value),
        entries: list(value['entries'], AI_LIMITS.planEntriesMax, 'plan.entries').map((entry) => {
          const item = object(entry, 'plan entry');
          return { content: label(item['content']), status: oneOf(item['status'], PLAN_STATUSES, 'plan.status') };
        }),
      };
    case 'commands':
      return {
        kind,
        commands: list(value['commands'], AI_LIMITS.commandsMax, 'commands').map((entry) => {
          const command = object(entry, 'command');
          return {
            name: identifier(command['name']),
            description: text(command['description'], AI_LIMITS.labelCharsMax, 'command.description'),
            hint: optionalLabel(command['hint']),
          };
        }),
      };
    case 'options':
      return { kind, options: list(value['options'], AI_LIMITS.configOptionsMax, 'options').map(parseChatOption) };
    case 'permission':
      return {
        kind,
        turn: turnOf(value),
        request: toPermissionRequestId(identifier(value['request'])),
        call: identifier(value['call']),
        childSession: value['childSession'] === undefined ? undefined : parseChildSession(value['childSession']),
        title: label(value['title']),
        options: list(value['options'], AI_LIMITS.permissionOptionsMax, 'permission.options').map((entry) => {
          const option = object(entry, 'permission option');
          return { id: identifier(option['id']), name: label(option['name']), kind: oneOf(option['kind'], PERMISSION_KINDS, 'permission.kind') };
        }),
      };
    case 'child-status':
      return {
        kind,
        rootSessionId: identifier(value['rootSessionId']),
        childSessionId: identifier(value['childSessionId']),
        parentSessionId: identifier(value['parentSessionId']),
        depth: count(value['depth'], 'child-status.depth'),
        title: optionalLabel(value['title']),
        status: oneOf(value['status'], ['created', 'running', 'completed', 'failed', 'interrupted'] as const, 'child-status.status'),
        error: value['error'] === undefined ? undefined : text(value['error'], AI_LIMITS.labelCharsMax, 'child-status.error'),
        at: count(value['at'], 'child-status.at'),
      };
    case 'permission-answered':
      return {
        kind,
        request: toPermissionRequestId(identifier(value['request'])),
        outcome: oneOf(value['outcome'], ['selected', 'cancelled'] as const, 'permission-answered.outcome'),
        optionId: value['optionId'] === undefined ? undefined : identifier(value['optionId']),
      };
    case 'elicitation':
      return {
        kind,
        turn: turnOf(value),
        request: toElicitationId(identifier(value['request'])),
        form: parseElicitationForm(value['form']),
      };
    case 'elicitation-closed':
      return {
        kind,
        request: toElicitationId(identifier(value['request'])),
        outcome: oneOf(value['outcome'], ['submitted', 'cancelled'] as const, 'elicitation.outcome'),
      };
    case 'usage': {
      const usage = parseChatContext(value);
      return { kind, used: usage.used, size: usage.size };
    }
    case 'turn-start':
      return { kind, turn: turnOf(value), at: count(value['at'], 'turn-start.at') };
    case 'turn-end':
      return {
        kind,
        turn: turnOf(value),
        stop: oneOf(value['stop'], STOPS, 'turn-end.stop'),
        message: optionalLabel(value['message']),
        at: count(value['at'], 'turn-end.at'),
      };
    case 'changes':
      return {
        kind,
        turn: turnOf(value),
        files: list(value['files'], AI_LIMITS.ledgerFilesMax, 'changes.files').map((entry) => {
          const file = object(entry, 'change');
          return {
            path: label(file['path']),
            change: oneOf(file['change'], CHANGES, 'change.change'),
            review: oneOf(file['review'], REVIEWS, 'change.review'),
          };
        }),
      };
    case 'changes-untracked':
      return { kind, turn: turnOf(value), reason: oneOf(value['reason'], UNTRACKED_REASONS, 'changes-untracked.reason') };
    case 'review':
      return { kind, turn: turnOf(value), path: label(value['path']), review: oneOf(value['review'], REVIEWS, 'review.review') };
    case 'notice':
      return {
        kind,
        severity: oneOf(value['severity'], SEVERITIES, 'notice.severity'),
        text: label(value['text']),
        ...optionalRef('textRef', value['textRef']),
      };
    case 'title':
      return { kind, title: text(value['title'], AI_LIMITS.titleCharsMax, 'title.title') };
    case 'unsupported':
      return { kind, label: label(value['label']), ...optionalRef('labelRef', value['labelRef']) };
    default:
      throw new Error('ChatEvent: unknown kind');
  }
}

function parseToolEvent(value: Record<string, unknown>): ChatEvent {
  const diffs = value['diffs'];
  const paths = value['paths'];
  return {
    kind: 'tool',
    turn: turnOf(value),
    call: identifier(value['call']),
    title: optionalLabel(value['title']),
    toolKind: value['toolKind'] === undefined ? undefined : oneOf(value['toolKind'], TOOL_KINDS, 'tool.toolKind'),
    status: value['status'] === undefined ? undefined : oneOf(value['status'], TOOL_STATUSES, 'tool.status'),
    paths: paths === undefined ? undefined : list(paths, AI_LIMITS.locationsMax, 'tool.paths').map(label),
    diffs:
      diffs === undefined
        ? undefined
        : list(diffs, AI_LIMITS.toolContentMax, 'tool.diffs').map((entry) => {
            const diff = object(entry, 'diff');
            return {
              path: label(diff['path']),
              oldText: diff['oldText'] === undefined ? undefined : text(diff['oldText'], AI_LIMITS.fileCharsMax, 'diff.oldText'),
              newText: text(diff['newText'], AI_LIMITS.fileCharsMax, 'diff.newText'),
            };
          }),
    output: value['output'] === undefined ? undefined : text(value['output'], AI_LIMITS.toolOutputCharsMax, 'tool.output'),
    exitCode: value['exitCode'] === undefined ? undefined : integer(value['exitCode'], 'tool.exitCode'),
    parent: value['parent'] === undefined ? undefined : identifier(value['parent']),
    childSession: value['childSession'] === undefined ? undefined : parseChildSession(value['childSession']),
    at: optionalCount(value['at'], 'tool.at'),
    toolName: value['toolName'] === undefined ? undefined : identifier(value['toolName']),
    command: value['command'] === undefined ? undefined : text(value['command'], AI_LIMITS.labelCharsMax, 'tool.command'),
    background: value['background'] === undefined ? undefined : flag(value['background'], 'tool.background'),
    agentType: value['agentType'] === undefined ? undefined : identifier(value['agentType']),
    agentModel: value['agentModel'] === undefined ? undefined : identifier(value['agentModel']),
    sentMessage: value['sentMessage'] === undefined ? undefined : text(value['sentMessage'], AI_LIMITS.labelCharsMax, 'tool.sentMessage'),
    sentTo: value['sentTo'] === undefined ? undefined : identifier(value['sentTo']),
  };
}

function parseChildSession(input: unknown): OpenCodeChildSession {
  const child = object(input, 'child-session');
  return {
    id: identifier(child['id']),
    parentID: identifier(child['parentID']),
    depth: count(child['depth'], 'child-session.depth'),
    title: optionalLabel(child['title']),
  };
}

export function parseChatOption(input: unknown): ChatOption {
  const option = object(input, 'option');
  const parsed: ChatOption = {
    id: identifier(option['id']),
    name: label(option['name']),
    category: option['category'] === undefined ? undefined : identifier(option['category']),
    currentValue: identifier(option['currentValue']),
    choices: list(option['choices'], AI_LIMITS.configChoicesMax, 'option.choices').map((entry) => {
      const choice = object(entry, 'choice');
      return { value: identifier(choice['value']), name: label(choice['name']), description: optionalLabel(choice['description']) };
    }),
  };
  assert(parsed.choices.length <= AI_LIMITS.configChoicesMax, 'option: choices are bounded');
  return parsed;
}

/** The size of an event on the wire, for flow control and the transcript's bound. */
export function chatEventChars(event: ChatEvent): number {
  const size = JSON.stringify(event).length;
  assert(size > 0, 'chatEventChars: an event serializes to something');
  return size;
}

// ---------------------------------------------------------------------------
// Bounded field readers (null is never a value here: these are our own files).
// ---------------------------------------------------------------------------

function object(input: unknown, name: string): Record<string, unknown> {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error(`${name}: expected object`);
  }
  return value;
}

function list(input: unknown, max: number, name: string): readonly unknown[] {
  const values = toArray(input);
  if (values === undefined) {
    throw new Error(`${name}: expected array`);
  }
  if (values.length > max) {
    throw new Error(`${name}: exceeds limit`);
  }
  return values;
}

function text(input: unknown, max: number, name: string): string {
  if (typeof input !== 'string') {
    throw new Error(`${name}: expected string`);
  }
  if (input.length > max) {
    throw new Error(`${name}: exceeds limit`);
  }
  return input;
}

/** An optional `messageRef` beside an English string: kept when well formed, dropped (English shows) when absent or damaged. */
function optionalRef<Name extends string>(name: Name, input: unknown): { readonly [Key in Name]?: MessageRef } {
  if (input === undefined) {
    return {};
  }
  const parsed = parseMessageRef(input);
  return parsed.ok ? ({ [name]: parsed.value } as { readonly [Key in Name]?: MessageRef }) : {};
}

function label(input: unknown): string {
  return text(input, AI_LIMITS.labelCharsMax, 'label');
}

/** An attachment's stored preview: a bounded JPEG data URL, and only on an image. Throws on anything else. */
function originalOf(kind: 'image' | 'file', input: unknown): ChatImageId {
  if (kind !== 'image') {
    throw new Error('attachment.original: only an image has one');
  }
  return toChatImageId(text(input, AI_LIMITS.idCharsMax, 'attachment.original'));
}

function thumbnailOf(kind: 'image' | 'file', input: unknown): string {
  const value = text(input, AI_LIMITS.thumbnailCharsMax, 'attachment.thumbnail');
  if (kind !== 'image') {
    throw new Error('attachment.thumbnail: only an image has one');
  }
  if (!value.startsWith(THUMBNAIL_PREFIX)) {
    throw new Error('attachment.thumbnail: expected a JPEG data URL');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(THUMBNAIL_PREFIX.length))) {
    throw new Error('attachment.thumbnail: expected base64');
  }
  return value;
}

function optionalLabel(input: unknown): string | undefined {
  return input === undefined ? undefined : label(input);
}

function identifier(input: unknown): string {
  const value = text(input, AI_LIMITS.idCharsMax, 'identifier');
  if (value.length === 0) {
    throw new Error('identifier: expected non-empty string');
  }
  return value;
}

function flag(input: unknown, name: string): boolean {
  if (typeof input !== 'boolean') {
    throw new Error(`${name}: expected boolean`);
  }
  return input;
}

function count(input: unknown, name: string): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 0) {
    throw new Error(`${name}: expected nonnegative integer`);
  }
  return input;
}

function integer(input: unknown, name: string): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input)) {
    throw new Error(`${name}: expected integer`);
  }
  return input;
}

function oneOf<T extends string>(input: unknown, allowed: readonly T[], name: string): T {
  const found = allowed.find((candidate) => candidate === input);
  if (found === undefined) {
    throw new Error(`${name}: unknown value`);
  }
  return found;
}

function turnOf(value: Record<string, unknown>): TurnId {
  return toTurnId(text(value['turn'], 32, 'turn'));
}
