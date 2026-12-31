// The AI chat panel's IPC contract (docs/contracts.md, "AI panel"). Payload
// parsers run in main before any side effect; the renderer parses each reply
// and each pushed event with the parsers below before a component sees it.
// Pushes: `ai:events` (batched transcript events, acknowledged with the
// one-way `ai:ack`) and `ai:agentStatus` (an agent's availability changed).
import { parseMcpAuthRequest, type McpAuthReply } from '../properties/mcp';
import { assert } from '../core/assert';
import { parseMessageRef, type MessageRef } from '../core/i18n/messageReference';
import { boolean, count, list, object, optional, pathText, record, text } from '../core/boundary';
import type { Parsed } from '../core/boundary';
import { err, ok, type Result } from '../core/result';
import { toArray } from '../core/record';
import { parseAgentId, type AgentId } from '../properties/ai/agentIds';
import { AI_LIMITS } from '../properties/ai/aiLimits';
import { parseElicitationAnswer, toElicitationId } from '../properties/ai/elicitation';
import {
  parseChatEvent,
  parseChatList,
  parseChatOption,
  parseChatSummary,
  parseSectionName,
  toChatId,
  toChatImageId,
  toPermissionRequestId,
  toSectionId,
  toTurnId,
  type ChatEvent,
  type ChatList,
  type ChatOption,
  type ChatSummary,
  type SectionId,
  type TurnId,
} from '../properties/ai/chatModel';
import { parseAutoCompactPercent } from '../properties/ai/autoCompact';
import { parseRememberAction, parseRememberedSettings, type RememberedSettings } from '../properties/ai/rememberedSettings';
import { PIN_LIMITS, parsePinBrief } from '../properties/ai/commentPinBrief';
import { parsePinBoardStrict, parsePinImages, type PinBoardRead } from '../properties/ai/commentPins';
import { parseMentionCandidates, parseMentionKinds, parseMentionQuery, parsePromptParts, type MentionCandidate } from '../properties/ai/mentions';
import { parseMergeResolution, type MergeResolution } from './mergeResolution';
import type { WireConflictPart, WireMergeClash } from './ipcWire';

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

const projectPath = pathText;
const chat = (input: unknown) => toChatId(text(input));

/** An optional `messageRef` beside a `message`: kept when well formed, dropped (English shows) when absent or damaged. */
function parsedRef(input: unknown): { readonly messageRef?: MessageRef } {
  if (input === undefined) {
    return {};
  }
  const parsed = parseMessageRef(input);
  return parsed.ok ? { messageRef: parsed.value } : {};
}

function bounded(max: number, name: string) {
  return (input: unknown): string => {
    const value = text(input);
    if (value.length > max) {
      throw new Error(`${name}: exceeds limit`);
    }
    return value;
  };
}

/** An agent's own session id, as `session/list` named it: opaque to Stacki, never empty. */
function sessionId(input: unknown): string {
  const value = bounded(AI_LIMITS.idCharsMax, 'sessionId')(input);
  if (value.length === 0) {
    throw new Error('sessionId: expected non-empty text');
  }
  return value;
}

function title(input: unknown): string {
  const value = bounded(AI_LIMITS.titleCharsMax, 'title')(input).trim();
  if (value.length === 0) {
    throw new Error('title: expected non-empty text');
  }
  return value;
}

export type PromptAttachment =
  | {
      readonly kind: 'image';
      readonly name: string;
      readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      readonly data: string;
      /** A screenshot's one-line description (kind and breakpoint), sent as text right before the image; never stored. */
      readonly note?: string | undefined;
    }
  | { readonly kind: 'file'; readonly path: string };

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

/** The success value of `ai:chatImage`: the full copy of a sent image. */
export interface ChatImageReply {
  readonly mimeType: (typeof IMAGE_TYPES)[number];
  readonly data: string;
}

export function parseChatImageReply(input: unknown): ChatImageReply {
  const value = record(input);
  const mimeType = IMAGE_TYPES.find((type) => type === value['mimeType']);
  if (mimeType === undefined) {
    throw new Error('chatImage.mimeType: unsupported image type');
  }
  return { mimeType, data: imageData(value['data'], 'chatImage.data') };
}

function imageData(input: unknown, name: string): string {
  const data = bounded(AI_LIMITS.imageBase64CharsMax, name)(input);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
    throw new Error(`${name}: expected base64`);
  }
  assert(data.length <= AI_LIMITS.imageBase64CharsMax, 'Image data stays within its bound');
  return data;
}

/** A screenshot note's characters: one short line (`Screenshot 1: region, 768px breakpoint`). */
export const SCREENSHOT_NOTE_CHARS_MAX = 500;

// One line of plain text: a line break or control character would let the note pose as more of the message than it is.
function screenshotNote(input: unknown): string {
  const value = bounded(SCREENSHOT_NOTE_CHARS_MAX, 'attachment.note')(input);
  if (value.trim() === '') {
    throw new Error('attachment.note: expected text');
  }
  if (/\p{Cc}/u.test(value)) {
    throw new Error('attachment.note: expected one line');
  }
  return value;
}

export function parsePromptAttachment(input: unknown): PromptAttachment {
  const value = record(input);
  if (value['kind'] === 'image') {
    const mimeType = IMAGE_TYPES.find((type) => type === value['mimeType']);
    if (mimeType === undefined) {
      throw new Error('attachment.mimeType: unsupported image type');
    }
    const data = imageData(value['data'], 'attachment.data');
    const name = bounded(AI_LIMITS.labelCharsMax, 'attachment.name')(value['name']);
    const note = value['note'] === undefined ? undefined : screenshotNote(value['note']);
    return note === undefined ? { kind: 'image', name, mimeType, data } : { kind: 'image', name, mimeType, data, note };
  }
  if (value['kind'] === 'file') {
    const path = pathText(value['path']);
    assert(!path.includes('\0'), 'attachment.path: pathText refuses NUL');
    return { kind: 'file', path };
  }
  throw new Error('attachment.kind: unknown kind');
}

// What one message may carry: the composer's bounds, or (a send of comment pins) every image a full board holds.
interface AttachmentBounds {
  readonly countMax: number;
  readonly imageCharsMax: number;
}

const MESSAGE_ATTACHMENTS: AttachmentBounds = { countMax: AI_LIMITS.attachmentsMax, imageCharsMax: AI_LIMITS.attachmentsImageCharsMax };
const PIN_SEND_ATTACHMENTS: AttachmentBounds = { countMax: PIN_LIMITS.sendImagesMax, imageCharsMax: PIN_LIMITS.boardImageCharsMax };

function attachmentsWithin(bounds: AttachmentBounds): (input: unknown) => readonly PromptAttachment[] {
  assert(bounds.countMax >= 1, 'attachmentsWithin: a bound holds at least one attachment');
  assert(bounds.imageCharsMax >= AI_LIMITS.imageBase64CharsMax, 'attachmentsWithin: one largest image fits');
  return (input) => {
    const values = toArray(input);
    if (values === undefined) {
      throw new Error('attachments: expected array');
    }
    if (values.length > bounds.countMax) {
      throw new Error('attachments: exceeds limit');
    }
    const parsed = values.map(parsePromptAttachment);
    // The pair of the composer's draft bound: the main process refuses a payload the composer could not have built.
    const imageChars = parsed.reduce((sum, attachment) => sum + (attachment.kind === 'image' ? attachment.data.length : 0), 0);
    if (imageChars > bounds.imageCharsMax) {
      throw new Error('attachments: images exceed limit');
    }
    return parsed;
  };
}

const attachments = attachmentsWithin(MESSAGE_ATTACHMENTS);

const promptFields = object({
  projectPath,
  chat,
  text: prompt,
  attachments: attachmentsWithin(PIN_SEND_ATTACHMENTS),
  parts: optional(parsePromptParts),
  mode: optional(promptMode),
  // Comment pins sent with "Send all": what the agent is told about each (commentPinBrief.ts).
  pins: optional(parsePinBrief),
});

// A message is held to the composer's bounds. Only a send of pins that run each in a subagent may carry more: its
// pictures reach the agents as files, never as blocks of one message.
function promptPayload(input: unknown): ReturnType<typeof promptFields> {
  const parsed = promptFields(input);
  if (parsed.pins?.mode !== 'subagents') {
    attachments(record(input)['attachments']);
    assert(parsed.attachments.length <= MESSAGE_ATTACHMENTS.countMax, 'promptPayload: an ordinary message keeps its own bound');
  }
  assert(parsed.attachments.length <= PIN_SEND_ATTACHMENTS.countMax, 'promptPayload: no message is past a send of pins');
  return parsed;
}

export type PermissionAnswer = { readonly kind: 'option'; readonly optionId: string } | { readonly kind: 'cancel' };

function permissionAnswer(input: unknown): PermissionAnswer {
  const value = record(input);
  if (value['kind'] === 'cancel') {
    return { kind: 'cancel' };
  }
  if (value['kind'] === 'option') {
    return { kind: 'option', optionId: bounded(AI_LIMITS.idCharsMax, 'optionId')(value['optionId']) };
  }
  throw new Error('permission answer: unknown kind');
}

export type ReviewAction = { readonly kind: 'keep' } | { readonly kind: 'undo' } | { readonly kind: 'resolve'; readonly resolution: MergeResolution };

function reviewAction(input: unknown): ReviewAction {
  const value = record(input);
  switch (value['kind']) {
    case 'keep':
      return { kind: 'keep' };
    case 'undo':
      return { kind: 'undo' };
    case 'resolve':
      return { kind: 'resolve', resolution: parseMergeResolution(value['resolution']) };
    default:
      throw new Error('review action: unknown kind');
  }
}

export interface ChatSetting {
  readonly option: string;
  readonly value: string;
}

/** Settings a new chat starts with (a model, an effort), applied once its session exists. */
export function parseChatSettings(input: unknown): readonly ChatSetting[] {
  const values = toArray(input);
  if (values === undefined) {
    throw new Error('settings: expected array');
  }
  if (values.length > AI_LIMITS.configOptionsMax) {
    throw new Error('settings: exceeds limit');
  }
  const settings = values.map((entry) => {
    const value = record(entry);
    return { option: bounded(AI_LIMITS.idCharsMax, 'setting.option')(value['option']), value: bounded(AI_LIMITS.idCharsMax, 'setting.value')(value['value']) };
  });
  assert(settings.length === values.length, 'settings: one per entry');
  return settings;
}

function prompt(input: unknown): string {
  return bounded(AI_LIMITS.promptCharsMax, 'prompt')(input);
}

const section = (input: unknown): SectionId => toSectionId(text(input));

/** How a prompt reaches a chat: `send` starts a turn (refused while one runs), `steer` injects into the running turn. */
export type PromptMode = 'send' | 'steer';

function promptMode(input: unknown): PromptMode {
  if (input === 'send' || input === 'steer') {
    return input;
  }
  throw new Error('prompt mode: expected send or steer');
}

/** A change to a project's sections. Names are trimmed; a repeated name is refused where the list is known (chatStore.ts). */
export type SectionAction =
  | { readonly kind: 'create'; readonly name: string }
  | { readonly kind: 'rename'; readonly section: SectionId; readonly name: string }
  | { readonly kind: 'delete'; readonly section: SectionId }
  | { readonly kind: 'collapse'; readonly section: SectionId; readonly collapsed: boolean }
  /** `before` undefined: after the last section. */
  | { readonly kind: 'move'; readonly section: SectionId; readonly before: SectionId | undefined };

export function parseSectionAction(input: unknown): SectionAction {
  const value = record(input);
  switch (value['kind']) {
    case 'create':
      return { kind: 'create', name: parseSectionName(value['name']) };
    case 'rename':
      return { kind: 'rename', section: section(value['section']), name: parseSectionName(value['name']) };
    case 'delete':
      return { kind: 'delete', section: section(value['section']) };
    case 'collapse':
      return { kind: 'collapse', section: section(value['section']), collapsed: boolean(value['collapsed']) };
    case 'move':
      return { kind: 'move', section: section(value['section']), before: optional(section)(value['before']) };
    default:
      throw new Error('section action: unknown kind');
  }
}

/** Window CSS pixels a screenshot rect may reach each way: larger than any screen, so a rect past it is not one. */
export const SCREENSHOT_RECT_PX_MAX = 16_384;

/** A region of the sender's own window to photograph, in its CSS pixels. */
export interface ScreenshotRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function screenshotRect(input: unknown): ScreenshotRect {
  const rect = object({ x: count, y: count, width: count, height: count })(input);
  if (rect.width < 1) {
    throw new Error('screenshot.rect: at least a pixel wide');
  }
  if (rect.height < 1) {
    throw new Error('screenshot.rect: at least a pixel high');
  }
  if (rect.x + rect.width > SCREENSHOT_RECT_PX_MAX) {
    throw new Error('screenshot.rect: past the window bound');
  }
  if (rect.y + rect.height > SCREENSHOT_RECT_PX_MAX) {
    throw new Error('screenshot.rect: past the window bound');
  }
  return rect;
}

/** The frames a recording may hold; RECORDING_LIMITS.framesMax in electron/handlers/ai/screenRecorder.ts enforces it, the parsers check it. */
export const RECORDING_FRAMES_MAX = 240;
/** A recording's capture time before it stops by itself; RECORDING_LIMITS.durationMsMax enforces it. */
export const RECORDING_DURATION_MS_MAX = 15_000;
/** A thumbnail's base64 characters: 640 px on its longer side at JPEG 80 is tens of kilobytes; this is far above any real one. */
const RECORDING_THUMB_CHARS_MAX = 400_000;
/** A recording's id: `r` and 16 hex digits. */
const RECORDING_ID = /^r[0-9a-f]{16}$/;

/** What the composer asks of the one recording: start one over a rect, or read, stop, fetch a frame of, or free the one with `id`. */
export type RecordAction =
  | { readonly kind: 'start'; readonly rect: ScreenshotRect }
  | { readonly kind: 'status'; readonly id: string }
  | { readonly kind: 'stop'; readonly id: string }
  | { readonly kind: 'frame'; readonly id: string; readonly index: number }
  | { readonly kind: 'discard'; readonly id: string };

function recordingId(input: unknown): string {
  const value = text(input);
  if (!RECORDING_ID.test(value)) {
    throw new Error('record.id: expected a recording id');
  }
  return value;
}

function recordAction(input: unknown): RecordAction {
  const value = record(input);
  switch (value['kind']) {
    case 'start':
      return { kind: 'start', rect: screenshotRect(value['rect']) };
    case 'status':
    case 'stop':
    case 'discard':
      return { kind: value['kind'], id: recordingId(value['id']) };
    case 'frame': {
      const index = count(value['index']);
      if (index >= RECORDING_FRAMES_MAX) {
        throw new Error('record.index: past the frame bound');
      }
      return { kind: 'frame', id: recordingId(value['id']), index };
    }
    default:
      throw new Error('record.kind: unknown action');
  }
}

/** The payload parsers ipcPayloads.ts lists, one per channel. */
export const AI_PAYLOADS = {
  /** Photograph part of the sender's window for the composer: the bytes come back in the reply and are never written anywhere. */
  'ai:screenshot': object({ projectPath, rect: screenshotRect }),
  /** Record a region of the sender's window into main's memory, then read its thumbnails and frames; nothing is ever written anywhere. */
  'ai:record': object({ projectPath, action: recordAction }),
  'ai:agents': object({ projectPath }),
  'ai:installAgent': object({ projectPath, agent: parseAgentId }),
  'ai:trust': object({ projectPath }),
  /** Start the agent early (the panel opened or the composer got focus), or let go of a parked session (the panel closed or the agent changed). */
  'ai:prewarm': object({ projectPath, agent: parseAgentId, action: parsePrewarmAction }),
  'ai:chats': object({ projectPath }),
  'ai:chatCreate': object({ projectPath, agent: parseAgentId, title: optional(title), settings: optional(parseChatSettings) }),
  'ai:chatUpdate': object({
    projectPath,
    chat,
    title: optional(title),
    pinned: optional(boolean),
    settings: optional(parseChatSettings),
    /** Archive (true) or restore (false). Archiving also stops the chat's running adapter session. */
    archived: optional(boolean),
    unread: optional(boolean),
  }),
  'ai:chatDelete': object({ projectPath, chat }),
  'ai:chatRead': object({ projectPath, chat }),
  /** The full copy of an image a message of the chat was sent with (electron/handlers/ai/chatImageStore.ts). */
  'ai:chatImage': object({ projectPath, chat, image: (input: unknown) => toChatImageId(text(input)) }),
  'ai:prompt': promptPayload,
  'ai:steer': object({ projectPath, chat, text: prompt, attachments, parts: optional(parsePromptParts) }),
  'ai:compact': object({ projectPath, chat }),
  /** The project's comment pins and their images, kept under userData (electron/handlers/ai/pinBoardStore.ts). */
  'ai:pinsRead': object({ projectPath }),
  /** Replaces the board whole; `images` are the images not stored yet. An image the board no longer names is removed. */
  'ai:pinsWrite': object({ projectPath, board: parsePinBoardStrict, images: parsePinImages }),
  /** The saved "Auto-compact at" percentage, if any. */
  'ai:autoCompactGet': object({}),
  /** `percent` undefined: the agent's own default. */
  'ai:autoCompactSet': object({ percent: optional(parseAutoCompactPercent) }),
  'ai:chatFork': object({ projectPath, chat }),
  /**
   * One page of the agent's sessions in this project that no chat holds yet (sessions started in a terminal, an editor
   * or another app). `cursor` undefined: the first page; otherwise the `nextCursor` of the page before.
   */
  'ai:externalSessions': object({ projectPath, agent: parseAgentId, cursor: optional(bounded(AI_LIMITS.idCharsMax, 'cursor')) }),
  /** Opens one of those sessions as a new chat whose transcript is the session's history. `title`: the one the list showed. */
  'ai:chatImport': object({ projectPath, agent: parseAgentId, sessionId, title: optional(title) }),
  /** `section` undefined: the implicit first section. `before` undefined: after the section's last chat. */
  'ai:chatMove': object({ projectPath, chat, section: optional(section), before: optional(chat) }),
  'ai:sections': object({ projectPath, action: parseSectionAction }),
  'ai:diff': object({ projectPath, chat, turn: (input: unknown) => toTurnId(text(input)), path: pathText }),
  'ai:mentions': object({ projectPath, query: parseMentionQuery, kinds: parseMentionKinds }),
  'ai:cancel': object({ projectPath, chat, childSessionId: optional(bounded(AI_LIMITS.idCharsMax, 'childSessionId')) }),
  'ai:elicitation': object({ projectPath, chat, request: (input: unknown) => toElicitationId(text(input)), answer: parseElicitationAnswer }),
  /** Brings a shown chat up to date with its session as it was continued outside Stacki; what it adds arrives as `ai:events`, and the answer comes once it is over. */
  'ai:chatCatchUp': object({ projectPath, chat }),
  'ai:permission': object({ projectPath, chat, request: (input: unknown) => toPermissionRequestId(text(input)), answer: permissionAnswer }),
  'ai:setOption': object({ projectPath, chat, option: bounded(AI_LIMITS.idCharsMax, 'option'), value: bounded(AI_LIMITS.idCharsMax, 'value') }),
  /** Remember one composer choice for the agent's next new chats, or forget the agent's whole remembered set. */
  'ai:remember': object({ projectPath, agent: parseAgentId, action: parseRememberAction }),
  'ai:review': object({ projectPath, chat, turn: (input: unknown) => toTurnId(text(input)), path: pathText, action: reviewAction }),
  'ai:setup': object({ projectPath, agent: parseAgentId, action: (input: unknown) => parseSetupAction(input) }),
  /** Where the project's MCP servers stand for each agent, and signing in to one (shared/properties/mcp.ts). */
  'ai:mcpAuth': object({ projectPath, request: (input: unknown) => parseMcpAuthRequest(input) }),
} as const;

/** The one-way acknowledgement: event characters the renderer has applied. Never negative or NaN. */
export const parseAiAck = object({ chars: count });
export type AiAck = Parsed<typeof parseAiAck>;

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** Where one agent stands on this computer, in the order a person meets the states. */
export type AgentAvailability =
  | { readonly agent: AgentId; readonly state: 'missing-cli' }
  | { readonly agent: AgentId; readonly state: 'needs-install'; readonly adapterVersion: string; readonly downloadMegabytes: number }
  | { readonly agent: AgentId; readonly state: 'installing' }
  /** `outdatedCli`: the installed CLI's version, only when it is too old to list today's models. */
  /** `adapterVersion`: the pinned adapter's; undefined for an agent whose own CLI speaks ACP (agentRegistry.ts, `native`). */
  | { readonly agent: AgentId; readonly state: 'ready'; readonly adapterVersion: string | undefined; readonly running: boolean; readonly outdatedCli?: string }
  | { readonly agent: AgentId; readonly state: 'sign-in' }
  | { readonly agent: AgentId; readonly state: 'failed'; readonly message: string; readonly messageRef?: MessageRef | undefined };

export interface AiAgentsReply {
  /** Whether the person has let agents work in this project. */
  readonly trusted: boolean;
  readonly agents: readonly AgentAvailability[];
  /**
   * Each agent's session settings (models, efforts, modes) as it last reported them, so a new
   * chat can be set up before its session exists; a small fallback until the agent has said.
   */
  readonly options: readonly { readonly agent: AgentId; readonly options: readonly ChatOption[] }[];
  /** The composer settings last used, per agent: what a new chat starts with. Read with the options so the first frame shows them. */
  readonly remembered: RememberedSettings;
}

export interface AiFailure {
  readonly code:
    | 'not-trusted'
    | 'missing-cli'
    | 'not-installed'
    | 'sign-in'
    | 'busy'
    | 'agent-failed'
    | 'chat-missing'
    | 'read-only'
    /** The agent does not offer this (steering, fork, compaction); the control should not have been shown. */
    | 'unsupported'
    /**
     * The agent took the message but its answer could not be read (or it began a turn Stacki cannot follow).
     * The message is in the transcript and must never be sent again: the renderer neither queues nor retries it.
     */
    | 'delivered'
    | 'section-missing'
    /** The request is well formed but cannot be applied: a repeated section name, too many sections. */
    | 'invalid';
  readonly message: string;
  /** The same sentence as a reference, for the renderer to translate; `message` stays for old readers and logs. */
  readonly messageRef?: MessageRef | undefined;
}

/** `steered`: injected into the running turn. `startedNewTurn`: no turn was running, so the message began one. */
export interface SteerReply {
  readonly turn: TurnId;
  readonly outcome: 'steered' | 'startedNewTurn';
}

/** One pending file's text before and after a turn (undefined: absent on that side). Settled files keep none. */
export interface DiffReply {
  readonly oldText: string | undefined;
  readonly newText: string | undefined;
}

/** A session the agent keeps that no chat of this project holds yet. */
export interface ExternalSession {
  readonly sessionId: string;
  /** Undefined when the agent has no title for it. */
  readonly title: string | undefined;
  /** When it last changed, in milliseconds since the epoch; undefined when the agent did not say. */
  readonly updatedAt: number | undefined;
}

/** One page of `ai:externalSessions`, newest first. `nextCursor` asks for the next page; undefined on the last one. */
export interface ExternalSessionPage {
  readonly sessions: readonly ExternalSession[];
  readonly nextCursor: string | undefined;
}

export interface ChatTranscript {
  readonly summary: ChatSummary;
  readonly events: readonly ChatEvent[];
  /** The chat reached its stored-event bound and takes no more prompts. */
  readonly full: boolean;
}

export type ReviewOutcome =
  | { readonly tag: 'done'; readonly review: 'kept' | 'undone' }
  /** The file changed after the agent's edit: the three versions, to settle in the merge editor. */
  | { readonly tag: 'drifted'; readonly clash: WireMergeClash }
  | { readonly tag: 'failed'; readonly message: string; readonly messageRef?: MessageRef | undefined };

export interface AiEventsPush {
  readonly projectPath: string;
  readonly chat: ChatSummary['id'];
  readonly events: readonly ChatEvent[];
  /** The characters this push counts against the flow-control watermark. */
  readonly chars: number;
}

export interface AiStatusPush {
  readonly projectPath: string;
  readonly availability: AgentAvailability;
  /** The agent's settings, when this push carries what it just reported (a probe, a new session). */
  readonly options: readonly ChatOption[] | undefined;
}

/** A screenshot as main encoded it: base64 of a PNG or JPEG no larger than the attachment bound, and its pixel size. */
export interface ScreenshotReply {
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly data: string;
  readonly width: number;
  readonly height: number;
}

/** Why a recording stopped: the person, one of its bounds, a capture that failed, or it was freed. */
export type RecordStopReason = 'person' | 'duration' | 'frames' | 'bytes' | 'failed' | 'discarded';
const STOP_REASONS: readonly RecordStopReason[] = ['person', 'duration', 'frames', 'bytes', 'failed', 'discarded'];

/** One frame as the sheet's strip sees it: its place, time, size and a small JPEG thumbnail. */
export interface RecordedFrame {
  readonly index: number;
  readonly atMs: number;
  readonly width: number;
  readonly height: number;
  readonly thumb: string;
}

export type RecordReply =
  | { readonly kind: 'started'; readonly id: string }
  | {
      readonly kind: 'status';
      readonly state: 'recording' | 'paused' | 'stopped';
      readonly elapsedMs: number;
      readonly frames: number;
      readonly bytes: number;
      /** Set once the recording stopped. */
      readonly stopReason: RecordStopReason | undefined;
    }
  /** `fps`: the rate actually measured over the recording, to one decimal. */
  | { readonly kind: 'stopped'; readonly frames: readonly RecordedFrame[]; readonly fps: number; readonly stopReason: RecordStopReason }
  | { readonly kind: 'frame'; readonly image: ScreenshotReply }
  | { readonly kind: 'discarded' };

/** The result types ipcResults.ts lists, one per channel. */
export interface AiResults {
  readonly 'ai:screenshot': Result<ScreenshotReply, AiFailure>;
  readonly 'ai:record': Result<RecordReply, AiFailure>;
  readonly 'ai:agents': AiAgentsReply;
  readonly 'ai:installAgent': Result<AgentAvailability, AiFailure>;
  readonly 'ai:trust': { readonly ok: true };
  readonly 'ai:prewarm': { readonly ok: true };
  readonly 'ai:chats': ChatList;
  readonly 'ai:chatCreate': Result<ChatSummary, AiFailure>;
  readonly 'ai:chatUpdate': Result<ChatSummary, AiFailure>;
  readonly 'ai:chatDelete': { readonly ok: true };
  readonly 'ai:chatRead': Result<ChatTranscript, AiFailure>;
  readonly 'ai:chatImage': Result<ChatImageReply, AiFailure>;
  readonly 'ai:prompt': Result<{ readonly turn: TurnId }, AiFailure>;
  readonly 'ai:steer': Result<SteerReply, AiFailure>;
  readonly 'ai:compact': Result<{ readonly started: true }, AiFailure>;
  readonly 'ai:pinsRead': Result<PinBoardRead, AiFailure>;
  readonly 'ai:pinsWrite': Result<{ readonly saved: true }, AiFailure>;
  readonly 'ai:autoCompactGet': AutoCompactReply;
  readonly 'ai:autoCompactSet': AutoCompactReply;
  readonly 'ai:chatFork': Result<ChatSummary, AiFailure>;
  readonly 'ai:externalSessions': Result<ExternalSessionPage, AiFailure>;
  readonly 'ai:chatImport': Result<ChatSummary, AiFailure>;
  readonly 'ai:chatMove': Result<ChatList, AiFailure>;
  readonly 'ai:sections': Result<ChatList, AiFailure>;
  readonly 'ai:diff': Result<DiffReply, AiFailure>;
  readonly 'ai:mentions': Result<readonly MentionCandidate[], AiFailure>;
  readonly 'ai:cancel': { readonly ok: true };
  readonly 'ai:elicitation': Result<{ readonly answered: true }, AiFailure>;
  readonly 'ai:chatCatchUp': { readonly ok: true };
  readonly 'ai:permission': Result<{ readonly answered: true }, AiFailure>;
  readonly 'ai:setOption': Result<{ readonly set: true }, AiFailure>;
  readonly 'ai:remember': Result<RememberedSettings, AiFailure>;
  readonly 'ai:review': ReviewOutcome;
  readonly 'ai:setup': SetupState;
  readonly 'ai:mcpAuth': McpAuthReply;
}

// ---------------------------------------------------------------------------
// Renderer-side parsers for replies and pushes
// ---------------------------------------------------------------------------

const AVAILABILITY_STATES = ['missing-cli', 'needs-install', 'installing', 'ready', 'sign-in', 'failed'] as const;
const FAILURE_CODES: readonly AiFailure['code'][] = [
  'not-trusted',
  'missing-cli',
  'not-installed',
  'sign-in',
  'busy',
  'agent-failed',
  'chat-missing',
  'read-only',
  'unsupported',
  'delivered',
  'section-missing',
  'invalid',
];

export function parseAgentAvailability(input: unknown): AgentAvailability {
  const value = record(input);
  const agent = parseAgentId(value['agent']);
  const state = AVAILABILITY_STATES.find((candidate) => candidate === value['state']);
  switch (state) {
    case 'missing-cli':
    case 'installing':
    case 'sign-in':
      return { agent, state };
    case 'needs-install':
      return {
        agent,
        state,
        adapterVersion: bounded(AI_LIMITS.idCharsMax, 'adapterVersion')(value['adapterVersion']),
        downloadMegabytes: count(value['downloadMegabytes']),
      };
    case 'ready':
      return {
        agent,
        state,
        adapterVersion: optional(bounded(AI_LIMITS.idCharsMax, 'adapterVersion'))(value['adapterVersion']),
        running: boolean(value['running']),
        ...(value['outdatedCli'] === undefined ? {} : { outdatedCli: bounded(AI_LIMITS.idCharsMax, 'outdatedCli')(value['outdatedCli']) }),
      };
    case 'failed':
      return { agent, state, message: bounded(AI_LIMITS.labelCharsMax, 'message')(value['message']), ...parsedRef(value['messageRef']) };
    case undefined:
      throw new Error('AgentAvailability.state: unknown state');
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

export function parseAiAgentsReply(input: unknown): AiAgentsReply {
  const value = record(input);
  const agents = list(parseAgentAvailability)(value['agents']);
  assert(agents.length <= 16, 'ai:agents: a handful of agents');
  const options = list((entry: unknown) => {
    const item = record(entry);
    const choices = toArray(item['options']);
    if (choices === undefined || choices.length > AI_LIMITS.configOptionsMax) {
      throw new Error('ai:agents.options: expected a bounded array');
    }
    return { agent: parseAgentId(item['agent']), options: choices.map(parseChatOption) };
  })(value['options']);
  // Total on purpose: a damaged remembered set reads as nothing remembered and never stops the panel from loading.
  return { trusted: boolean(value['trusted']), agents, options, remembered: parseRememberedSettings(value['remembered']) };
}

/** The success value of `ai:remember`: the whole remembered set after the change. */
export { parseRememberedSettings };

export function parseAiFailure(input: unknown): AiFailure {
  const value = record(input);
  const code = FAILURE_CODES.find((candidate) => candidate === value['code']);
  if (code === undefined) {
    throw new Error('AiFailure.code: unknown code');
  }
  return { code, message: bounded(AI_LIMITS.labelCharsMax, 'message')(value['message']), ...parsedRef(value['messageRef']) };
}

/** A `Result` reply whose success value `parse` reads. */
export function parseAiResult<T>(input: unknown, parse: (value: unknown) => T): Result<T, AiFailure> {
  const value = record(input);
  if (value['ok'] === true) {
    return ok(parse(value['value']));
  }
  if (value['ok'] === false) {
    return err(parseAiFailure(value['error']));
  }
  throw new Error('ai result: expected ok flag');
}

/** The reply of `ai:chats`, `ai:chatMove` and `ai:sections`: the whole list, so the renderer replaces its copy in one update. */
export { parseChatList };

/** The success value of `ai:externalSessions`. Main already dropped the rows it could not read, so a bad row here is a bad reply. */
export function parseExternalSessionPage(input: unknown): ExternalSessionPage {
  const value = record(input);
  const rows = toArray(value['sessions']);
  if (rows === undefined) {
    throw new Error('externalSessions.sessions: expected array');
  }
  if (rows.length > AI_LIMITS.sessionListPageMax) {
    throw new Error('externalSessions.sessions: exceeds limit');
  }
  const sessions = rows.map((row): ExternalSession => {
    const item = record(row);
    return {
      sessionId: sessionId(item['sessionId']),
      title: item['title'] === undefined ? undefined : title(item['title']),
      updatedAt: item['updatedAt'] === undefined ? undefined : count(item['updatedAt']),
    };
  });
  return { sessions, nextCursor: optional(bounded(AI_LIMITS.idCharsMax, 'nextCursor'))(value['nextCursor']) };
}

export function parseChatTranscript(input: unknown): ChatTranscript {
  const value = record(input);
  const events = toArray(value['events']);
  if (events === undefined) {
    throw new Error('transcript.events: expected array');
  }
  if (events.length > AI_LIMITS.chatEventsMax) {
    throw new Error('transcript.events: exceeds limit');
  }
  return { summary: parseChatSummary(value['summary']), events: events.map(parseChatEvent), full: boolean(value['full']) };
}

export function parseReviewOutcome(input: unknown): ReviewOutcome {
  const value = record(input);
  switch (value['tag']) {
    case 'done': {
      const review = value['review'] === 'kept' || value['review'] === 'undone' ? value['review'] : undefined;
      if (review === undefined) {
        throw new Error('review.review: unknown value');
      }
      return { tag: 'done', review };
    }
    case 'drifted':
      return { tag: 'drifted', clash: parseClash(value['clash']) };
    case 'failed':
      return { tag: 'failed', message: bounded(AI_LIMITS.labelCharsMax, 'message')(value['message']), ...parsedRef(value['messageRef']) };
    default:
      throw new Error('review outcome: unknown tag');
  }
}

function parseClash(input: unknown): WireMergeClash {
  const value = record(input);
  const parts = list(parseConflictPart)(value['parts']);
  assert(parts.length <= AI_LIMITS.chatEventsMax, 'clash: parts are bounded by the list parser');
  return { path: pathText(value['path']), ours: optional(text)(value['ours']), theirs: optional(text)(value['theirs']), parts };
}

const CLASH_SIDES = ['ours', 'theirs', 'both'] as const;

function parseConflictPart(input: unknown): WireConflictPart {
  const entry = record(input);
  if (entry['kind'] === 'same') {
    return { kind: 'same', text: text(entry['text']) };
  }
  if (entry['kind'] !== 'clash') {
    throw new Error('clash part: unknown kind');
  }
  const changedBy = CLASH_SIDES.find((side) => side === entry['changedBy']);
  if (changedBy === undefined) {
    throw new Error('clash part: unknown side');
  }
  const part: WireConflictPart = {
    kind: 'clash',
    ours: text(entry['ours']),
    theirs: text(entry['theirs']),
    changedBy,
    merged: optional(text)(entry['merged']),
  };
  assert(part.kind === 'clash', 'clash part: built as a clash');
  return part;
}

export function parseAiEventsPush(input: unknown): AiEventsPush {
  const value = record(input);
  const events = toArray(value['events']);
  if (events === undefined) {
    throw new Error('ai:events.events: expected array');
  }
  if (events.length > AI_LIMITS.eventsQueuedMax) {
    throw new Error('ai:events.events: exceeds limit');
  }
  return { projectPath: pathText(value['projectPath']), chat: toChatId(text(value['chat'])), events: events.map(parseChatEvent), chars: count(value['chars']) };
}

export function parseAiStatusPush(input: unknown): AiStatusPush {
  const value = record(input);
  const options = value['options'] === undefined ? undefined : toArray(value['options']);
  if (options !== undefined && options.length > AI_LIMITS.configOptionsMax) {
    throw new Error('ai:agentStatus.options: exceeds limit');
  }
  return { projectPath: pathText(value['projectPath']), availability: parseAgentAvailability(value['availability']), options: options?.map(parseChatOption) };
}

/** The success value of `ai:steer`. */
export function parseSteerReply(input: unknown): SteerReply {
  const value = record(input);
  const outcome = value['outcome'] === 'steered' || value['outcome'] === 'startedNewTurn' ? value['outcome'] : undefined;
  if (outcome === undefined) {
    throw new Error('ai:steer.outcome: unknown outcome');
  }
  return { turn: toTurnId(text(value['turn'])), outcome };
}

/** The success value of `ai:pinsWrite`. */
export function parsePinsSaved(input: unknown): { readonly saved: true } {
  if (record(input)['saved'] !== true) {
    throw new Error('ai:pinsWrite: expected saved');
  }
  return { saved: true };
}

/** What `ai:autoCompactGet` and `ai:autoCompactSet` answer: the saved percentage, undefined for the agent's default. */
export interface AutoCompactReply {
  readonly percent: number | undefined;
}

export function parseAutoCompactReply(input: unknown): AutoCompactReply {
  const percent = optional(parseAutoCompactPercent)(record(input)['percent']);
  return { percent };
}

/** The success value of `ai:compact`. */
export function parseCompactStarted(input: unknown): { readonly started: true } {
  if (record(input)['started'] !== true) {
    throw new Error('ai:compact.started: expected true');
  }
  return { started: true };
}

/** The success value of `ai:diff`: each side bounded by the file bound. */
export function parseDiffReply(input: unknown): DiffReply {
  const value = record(input);
  const side = optional(bounded(AI_LIMITS.fileCharsMax, 'diff'));
  return { oldText: side(value['oldText']), newText: side(value['newText']) };
}

/** The widest or tallest screenshot main returns: it downscales to this edge (electron/handlers/ai/screenshotCapture.ts). */
export const SCREENSHOT_EDGE_PX_MAX = 1600;
const SCREENSHOT_TYPES = ['image/png', 'image/jpeg'] as const;

/** The success value of `ai:screenshot`: an image within the attachment bound and the edge bound. */
export function parseScreenshotReply(input: unknown): ScreenshotReply {
  const value = record(input);
  const mimeType = SCREENSHOT_TYPES.find((type) => type === value['mimeType']);
  if (mimeType === undefined) {
    throw new Error('screenshot.mimeType: expected PNG or JPEG');
  }
  const data = bounded(AI_LIMITS.imageBase64CharsMax, 'screenshot.data')(value['data']);
  if (data.length === 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
    throw new Error('screenshot.data: expected base64');
  }
  const width = count(value['width']);
  const height = count(value['height']);
  for (const side of [width, height]) {
    if (side < 1 || side > SCREENSHOT_EDGE_PX_MAX) {
      throw new Error('screenshot: size outside the edge bound');
    }
  }
  return { mimeType, data, width, height };
}

function stopReason(input: unknown): RecordStopReason {
  const reason = STOP_REASONS.find((candidate) => candidate === input);
  if (reason === undefined) {
    throw new Error('record.stopReason: unknown reason');
  }
  return reason;
}

function recordedFrame(input: unknown): RecordedFrame {
  const value = record(input);
  const thumb = bounded(RECORDING_THUMB_CHARS_MAX, 'record.thumb')(value['thumb']);
  if (thumb.length === 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(thumb)) {
    throw new Error('record.thumb: expected base64');
  }
  const width = count(value['width']);
  const height = count(value['height']);
  for (const side of [width, height]) {
    if (side < 1 || side > SCREENSHOT_EDGE_PX_MAX) {
      throw new Error('record.frame: size outside the edge bound');
    }
  }
  return { index: count(value['index']), atMs: count(value['atMs']), width, height, thumb };
}

/** The success value of `ai:record`, by the kind of answer. */
export function parseRecordReply(input: unknown): RecordReply {
  const value = record(input);
  switch (value['kind']) {
    case 'started':
      return { kind: 'started', id: recordingId(value['id']) };
    case 'status': {
      const state = (['recording', 'paused', 'stopped'] as const).find((candidate) => candidate === value['state']);
      if (state === undefined) {
        throw new Error('record.state: unknown state');
      }
      const reason = value['stopReason'] === undefined ? undefined : stopReason(value['stopReason']);
      return { kind: 'status', state, elapsedMs: count(value['elapsedMs']), frames: count(value['frames']), bytes: count(value['bytes']), stopReason: reason };
    }
    case 'stopped': {
      const frames = toArray(value['frames']);
      if (frames === undefined || frames.length > RECORDING_FRAMES_MAX) {
        throw new Error('record.frames: expected a bounded array');
      }
      const parsed = frames.map(recordedFrame);
      parsed.forEach((frame, index) => {
        if (frame.index !== index) {
          throw new Error('record.frames: indices in order');
        }
      });
      const fps = value['fps'];
      if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 0 || fps > 60) {
        throw new Error('record.fps: expected a small rate');
      }
      return { kind: 'stopped', frames: parsed, fps, stopReason: stopReason(value['stopReason']) };
    }
    case 'frame':
      return { kind: 'frame', image: parseScreenshotReply(value['image']) };
    case 'discarded':
      return { kind: 'discarded' };
    default:
      throw new Error('record.kind: unknown reply');
  }
}

/** The success value of `ai:mentions`. */
export function parseMentionReply(input: unknown): readonly MentionCandidate[] {
  return parseMentionCandidates(input);
}

/** The success value of `ai:prompt`: the turn the prompt started. */
export function parsePromptTurn(input: unknown): { readonly turn: TurnId } {
  const turn = toTurnId(text(record(input)['turn']));
  assert(turn.startsWith('t'), 'ai:prompt: a turn id');
  return { turn };
}

// ---------------------------------------------------------------------------
// Guided setup: install an agent's CLI and sign in to it, by buttons
// (electron/handlers/ai/agentSetup.ts). The CLI does the work; Stacki drives it.
// ---------------------------------------------------------------------------

export type SetupAction =
  | { readonly kind: 'detect' }
  | { readonly kind: 'install' }
  | { readonly kind: 'signIn' }
  | { readonly kind: 'code'; readonly code: string }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'signOut' }
  /** Updates the installed CLI with its own update command (Claude only). */
  | { readonly kind: 'update' };

/** The longest code a CLI's paste-back prompt takes. */
export const SETUP_CODE_CHARS_MAX = 4_096;

/** What the renderer asks of `ai:prewarm`: start the agent early, or let go of what an earlier start parked. */
export const PREWARM_ACTIONS = ['warm', 'release'] as const;
export type PrewarmAction = (typeof PREWARM_ACTIONS)[number];

export function parsePrewarmAction(input: unknown): PrewarmAction {
  const action = PREWARM_ACTIONS.find((candidate) => candidate === input);
  if (action === undefined) {
    throw new Error('prewarm action: expected warm or release');
  }
  return action;
}

export function parseSetupAction(input: unknown): SetupAction {
  const value = record(input);
  switch (value['kind']) {
    case 'detect':
    case 'install':
    case 'signIn':
    case 'cancel':
    case 'signOut':
    case 'update':
      return { kind: value['kind'] };
    case 'code': {
      const code = bounded(SETUP_CODE_CHARS_MAX, 'code')(value['code']).trim();
      if (code === '' || /[\r\n]/.test(code)) {
        throw new Error('code: expected one line');
      }
      return { kind: 'code', code };
    }
    default:
      throw new Error('setup action: unknown kind');
  }
}

/**
 * `not-subscription`: the sign-in in effect is not proven to be a Claude subscription. `billed`: a running session
 * was billed per use and was stopped.
 */
export const SIGNED_OUT_REASONS = ['not-subscription', 'billed'] as const;
export type SignedOutReason = (typeof SIGNED_OUT_REASONS)[number];

export const SETUP_FAILED_STEPS = ['start', 'install', 'sign-in', 'sign-out'] as const;
export type SetupFailedStep = (typeof SETUP_FAILED_STEPS)[number];

/** Where an agent's own CLI stands, in the order a person goes through it. */
export type SetupState =
  | { readonly agent: AgentId; readonly step: 'missing' }
  | { readonly agent: AgentId; readonly step: 'installing' }
  /** `reason`: why a Claude that has some sign-in still needs the panel's subscription sign-in (`SIGNED_OUT_REASONS`). */
  | { readonly agent: AgentId; readonly step: 'signed-out'; readonly reason?: SignedOutReason }
  /** The sign-in could not be checked (the CLI timed out, stopped or printed something unreadable). Nothing is blocked. */
  | { readonly agent: AgentId; readonly step: 'unchecked' }
  /**
   * `url`: the page the CLI asked for, opened in the browser; `needsCode`: the CLI waits for a pasted code;
   * `output`: what the CLI has printed so far, with links and tokens left out, for the card's Details.
   */
  | {
      readonly agent: AgentId;
      readonly step: 'signing-in';
      readonly url: string | undefined;
      readonly needsCode: boolean;
      readonly output: string;
    }
  /** `billing`: a running session said it is charged beyond the subscription, which the panel warns about. */
  | { readonly agent: AgentId; readonly step: 'ready'; readonly account: SetupAccount; readonly billing?: 'extra-usage' }
  /** A step that did not work: what to say, and the CLI's own output for "Copy details". `start`: the installed CLI cannot start at all. */
  | {
      readonly agent: AgentId;
      readonly step: 'failed';
      readonly during: SetupFailedStep;
      readonly message: string;
      readonly messageRef?: MessageRef | undefined;
      readonly details: string;
    };

/**
 * Who the CLI says is signed in. `name` is a display name (never an email), `plan` the plan as the
 * CLI names it; `email` is shown only inside the account menu, held in memory, never stored or logged.
 */
export interface SetupAccount {
  readonly name: string | undefined;
  readonly plan: string | undefined;
  readonly email: string | undefined;
  /** Which kind of sign-in the agent uses. Only the kind crosses to the renderer: never a key, a token or a value. */
  readonly source: SignInSource;
}

export const SIGN_IN_SOURCES = ['account', 'api-key', 'token', 'cloud'] as const;
export type SignInSource = (typeof SIGN_IN_SOURCES)[number];

export const SETUP_DETAILS_CHARS_MAX = 16_000;

const SETUP_STEPS = ['missing', 'installing', 'signed-out', 'unchecked', 'signing-in', 'ready', 'failed'] as const;

export function parseSetupState(input: unknown): SetupState {
  const value = record(input);
  const agent = parseAgentId(value['agent']);
  const step = SETUP_STEPS.find((candidate) => candidate === value['step']);
  switch (step) {
    case 'missing':
    case 'installing':
    case 'signed-out': {
      const reason = SIGNED_OUT_REASONS.find((candidate) => candidate === value['reason']);
      return reason === undefined ? { agent, step } : { agent, step, reason };
    }
    case 'unchecked':
      return { agent, step };
    case 'signing-in':
      return {
        agent,
        step,
        url: optional(bounded(AI_LIMITS.labelCharsMax, 'url'))(value['url']),
        needsCode: boolean(value['needsCode']),
        output: optional(bounded(SETUP_DETAILS_CHARS_MAX, 'output'))(value['output']) ?? '',
      };
    case 'ready': {
      const account = record(value['account']);
      const field = optional(bounded(AI_LIMITS.labelCharsMax, 'account'));
      const name = field(account['name']);
      if (name !== undefined && name.includes('@')) {
        throw new Error('account.name: a display name, never an email');
      }
      const source = SIGN_IN_SOURCES.find((candidate) => candidate === account['source']);
      if (source === undefined) {
        throw new Error('account.source: unknown kind of sign-in');
      }
      const shown = { name, plan: field(account['plan']), email: field(account['email']), source };
      return value['billing'] === 'extra-usage' ? { agent, step, account: shown, billing: 'extra-usage' } : { agent, step, account: shown };
    }
    case 'failed': {
      const during = SETUP_FAILED_STEPS.find((candidate) => candidate === value['during']);
      if (during === undefined) {
        throw new Error('setup.during: unknown step');
      }
      return {
        agent,
        step,
        during,
        message: bounded(AI_LIMITS.labelCharsMax, 'message')(value['message']),
        ...parsedRef(value['messageRef']),
        details: bounded(SETUP_DETAILS_CHARS_MAX, 'details')(value['details']),
      };
    }
    case undefined:
      throw new Error('setup.step: unknown step');
    default: {
      const exhaustive: never = step;
      return exhaustive;
    }
  }
}
