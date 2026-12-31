// The supervisor of the AI panel's agents: one adapter process per agent per
// project, started on the first prompt (or early: `prewarm`, with one empty
// session parked for the next new chat), stopped after AI_LIMITS.idleMsMax
// without a turn, restarted after a crash with doubling delays at most
// AI_LIMITS.restartsMax times, and stopped with the project or the app.
//
// A chat is one ACP session. A chat that comes back after its process ended
// resumes its session when the agent can (`session/resume`), loads it otherwise
// (`session/load`, whose replayed history is not news and is ignored), and only
// as a last resort starts a new one, saying so in the transcript.
//
// Each turn: the change ledger opens (changeLedger.ts), the prompt goes out,
// every update becomes transcript events (chatEvents.ts) through the event pump
// (eventPump.ts), permission requests wait on the person (permissionBroker.ts),
// and when the prompt answers, the ledger's changes and the turn's end close it.
//
// Beyond a plain turn the host steers a running turn (`_session/steering`),
// compacts a conversation (`/compact`, reported as compaction events), forks a
// session for a forked chat (`session/fork`), derives background work from tool
// calls, and keeps the chat record's context usage and unread mark current.
//
// Security: nothing runs before the person trusts the project (`ai:trust`,
// remembered per project in the chat index); every new chat starts in the
// agent's asking mode; the adapter's environment is the person's shell
// environment with Stacki's own variables and any host agent session's removed.
import { spawn, type ChildProcess } from 'node:child_process';
import {
  claudeBillingEnvironment,
  claudeSessionMeta,
  claudeSubscriptionEnvironment,
  SUBSCRIPTION_BILLING,
  type ClaudeBilling,
} from '../../lib/claudeSubscriptionOnly';
import { withoutClaudeApiKeys } from '../../../shared/properties/ai/claudeApiKey';
import type { SessionPermit, SessionVerdict } from './agentSetup';
import { CLAUDE_RAW_MESSAGE_METHOD, parseClaudeSessionSignal, type ClaudeBillingSignal } from '../../../shared/properties/ai/claudeBilling';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type {
  AgentAvailability,
  AiAgentsReply,
  AiFailure,
  ExternalSessionPage,
  PermissionAnswer,
  PrewarmAction,
  PromptAttachment,
  ReviewAction,
  ReviewOutcome,
  SteerReply,
} from '../../../shared/ipc/aiChat';
import {
  ACP_AUTH_REQUIRED,
  ACP_PROTOCOL_VERSION,
  parseChildSessionUpdate,
  parseInitializeResult,
  parsePermissionRequest,
  parsePromptResult,
  parseReadFileRequest,
  parseSessionListResult,
  parseSessionNotification,
  parseSessionResult,
  parseSteerResult,
  parseWriteFileRequest,
  type AcpChildSession,
  type AcpInitialize,
  type AcpSession,
  type AcpToolCall,
  type AcpUpdate,
  type JsonRpcId,
} from '../../../shared/properties/ai/acpWire';
import { canCompact, isDangerousMode } from '../../../shared/properties/ai/agentPresentation';
import { AGENTS, AGENT_IDS, parseAgentId, type AgentId } from '../../../shared/properties/ai/agentIds';
import { autoCompactEnvironment } from '../../../shared/properties/ai/autoCompact';
import { AI_LIMITS } from '../../../shared/properties/ai/aiLimits';
import { toRecord } from '../../../shared/core/record';
import { parseElicitationRequest, type ElicitationAnswer, type ElicitationId } from '../../../shared/properties/ai/elicitation';
import { acpMcpServers, type AcpMcpServer } from '../../../shared/properties/mcpAcp';
import type { McpServerConfig } from '../../../shared/properties/mcpConfig';
import {
  parseChatOption,
  toTurnId,
  type ChatAttachmentName,
  type ChatContext,
  type ChatEvent,
  type ChatId,
  type ChatImageId,
  type ChatOption,
  type CompactionStatus,
  type PermissionRequestId,
  type SentPart,
  type TurnId,
  type TurnStop,
} from '../../../shared/properties/ai/chatModel';
import type { PromptPart } from '../../../shared/properties/ai/mentions';
import {
  applyRemember,
  overlaySettings,
  parseRememberedFile,
  serializeRememberedSettings,
  offeredValue,
  usableSettings,
  type RememberAction,
  type RememberedSettings,
} from '../../../shared/properties/ai/rememberedSettings';
import { described, noticeText } from './aiMessages';
import { stopProcessTree } from '../../lib/nodeTools';
import { mergeToolPaths, pathEnvironmentValue, setPathEnvironment } from '../../lib/platform';
import { AcpConnection, METHOD_NOT_FOUND, type AcpAnswer, type AcpRequestFailure } from './acpConnection';
import { installAdapter, runNpm, type NpmRunner } from './agentInstaller';
import { withInstructionFiles } from './agentInstructions';
import {
  agentLaunch,
  askModeOf,
  cliVersionMinOf,
  FALLBACK_OPTIONS,
  findCli,
  installedCliVersion,
  installedEntry,
  realCliFileSystem,
  type CliFileSystem,
} from './agentRegistry';
import { isOlderVersion } from './cliVersion';
import { realFileSystem, resolveWindowsCommand, runnableCli, type CommandFileSystem, type CommandLine, type RunnableCli } from './windowsCommand';
import { ChangeLedger, parseLedgerTurns, serializeLedger, type LedgerDiff, type LedgerFiles, type TrackingMode } from './changeLedger';
import { chatOption, CompactionCalls, eventsForUpdate, toolPaths } from './chatEvents';
import { picksAfterPick, picksAfterTurn, picksInStep, withoutDangerousModes, type ChatPick } from './chatPicks';
import { withAgentTitle, type ChatIndex, type ChatRecord, type ChatStore } from './chatStore';
import { EventPump } from './eventPump';
import { CANCELLED_ELICITATION, ElicitationBroker } from './elicitationBroker';
import { ParallelWrites, type TurnWrites } from './parallelWrites';
import { cancelled, PermissionBroker } from './permissionBroker';
import { buildPrompt, inside, type BuiltPrompt } from './promptBlocks';
import { segmentsOfSent, sentTypedText } from '../../../shared/properties/ai/sentMessage';
import { PinPictures, type PinPictureFiles } from './pinPictures';
import { ReplayRecorder } from './replayRecorder';
import { ReplaySieve, heldTurns } from './replaySieve';
import { PIN_LIMITS, pinQuestionsOf } from '../../../shared/properties/ai/commentPinBrief';
import type { PinBrief } from '../../../shared/properties/ai/commentPinBrief';
import {
  idleTimeoutMs,
  oldestIdle,
  StartupTimings,
  WarmSlot,
  type ParkedSession,
  type Released,
  type SlotPhase,
  type WarmTarget,
  type WarmTicket,
} from './sessionPool';
import type { TreeSnapshots } from './treeSnapshot';

/** Whether a list of options carries the agent's own defaults (a new session, a probe) or the values of a chat after a change. */
type OptionsSource = 'defaults' | 'change';

/** The title a chat has until its first prompt names it. */
export const NEW_CHAT_TITLE = 'New chat';

/**
 * What Stacki tells every adapter it can do, exactly. Only open ACP capabilities: `session.compaction`
 * makes Claude report `/compact` as `compaction_update` instead of a tool call, `session.notices` makes
 * it send warnings as `notice` updates, and `_meta.terminal_output_delta` makes it stream a command's
 * output. NOT `_meta.jetbrains` (the adapters send background-task data, the recommended effort and
 * native subagent sessions only to JetBrains AIR clients, and Stacki does not impersonate one), NOT
 * `session.configOptions.boolean` (toggles stay two-choice selects). Codex also gets form elicitation.
 */
export const CLIENT_CAPABILITIES = {
  fs: { readTextFile: true, writeTextFile: true },
  terminal: false,
  session: { compaction: {}, notices: {} },
  _meta: { terminal_output_delta: true },
} as const;

/**
 * Tool calls remembered per chat for output de-duplication and background tracking. Beside the code that
 * enforces it (AGENTS.md section 10); a call past it is forgotten oldest first, which only costs a
 * repeated line of output, never correctness.
 */
const TOOL_CALLS_TRACKED_MAX = 1_024;

/**
 * How long a woken orchestrator turn may stay silent before Stacki ends it. OpenCode sends no terminal
 * notification for a background wake (its `execution.succeeded` folds to no output), so silence is the only
 * end signal: streamed thoughts, tool calls and permission asks keep resetting the wait while it works.
 * After the agent's own words the wait is short — a final verdict streams as agent text, and once it stops
 * the wake is done; a longer silence there would leave "thinking" (and Stop) hanging over a finished answer.
 */
const WAKE_TURN_IDLE_MS_MAX = 30_000;
const WAKE_TURN_TEXT_IDLE_MS_MAX = 5_000;

/** What a woken orchestrator did last: its words end a wake soon, its thinking and tools may take their time. */
type WakeActivity = 'agent' | 'thought' | 'tool' | 'other';

/** The longest a turn waits for the branch name at its start or end; past it the answer is "unknown" and no notice is made. */
const BRANCH_READ_MS_MAX = 2_000;

/**
 * Words an adapter uses when the model API refuses the person's credentials. Claude reports an expired
 * login as an internal error carrying the HTTP 401 and the CLI's "run /login" hint, not as ACP's
 * authentication-required code, so the turn would otherwise end as a red error instead of the sign-in card.
 */
const SIGN_IN_MESSAGE = /API Error: 401\b|authentication_error|Invalid authentication credentials|Please run \/login/i;

/** How the host's own prompt of a turn was made: a person's message, or Stacki asking the agent to compact. */
type TurnPurpose = 'message' | 'compaction';

/**
 * What a chat's session updates are: news, or history a `session/load` replays, ignored or recorded into the transcript.
 * A recorded replay with a sieve is a catch-up: only the turns the chat does not hold are kept (replaySieve.ts).
 */
type Replay =
  | { readonly kind: 'live' }
  | { readonly kind: 'ignore' }
  | { readonly kind: 'record'; readonly recorder: ReplayRecorder; readonly sieve: ReplaySieve | undefined };

export interface AgentHostDeps {
  readonly userData: string;
  readonly store: ChatStore;
  readonly send: (channel: string, payload: unknown) => void;
  readonly files: LedgerFiles;
  readonly snapshots: TreeSnapshots;
  /** The person's shell environment (lib/shellEnvironment.ts), read at each start. */
  readonly environment: () => Readonly<Record<string, string | undefined>>;
  /**
   * The environment one agent's adapter (and so its CLI) starts in: `environment` plus the sign-in settings the
   * person's login shell sets (lib/loginShellSettings.ts). Nothing else gets these. Absent: `environment`.
   */
  readonly agentEnvironment?: (agent: AgentId) => Promise<Readonly<Record<string, string | undefined>>>;
  /** The project's `.mcp.json` servers, read when a session of an agent that takes them from the client opens. Absent: none. */
  readonly projectMcpServers?: (root: string) => readonly { readonly name: string; readonly config: McpServerConfig }[];
  /** Asked before an agent's process starts or takes a message (agentSetup.ts `permit`). Absent: always allowed. */
  readonly permit?: (agent: AgentId) => Promise<SessionPermit>;
  /**
   * Who pays for Claude, read each time a Claude process or session starts: the person's own choice, kept by main
   * (claudeBillingStore.ts). Absent: the subscription. It is the only way a key reaches a process.
   */
  readonly claudeBilling?: () => ClaudeBilling;
  /** What a running Claude session says about who pays (agentSetup.ts `sessionSignal`). Absent: nothing is watched. */
  readonly sessionSignal?: (agent: AgentId, signal: ClaudeBillingSignal) => Promise<SessionVerdict>;
  readonly now: () => number;
  /** The person's home folder, where user skills live (`~/.claude/skills`); the operating system's by default. */
  readonly home?: () => string;
  /** The platform the person's CLI is looked up for; the running one by default. Tests name Windows on any host. */
  readonly platform?: NodeJS.Platform;
  /** Where the CLI is looked for on PATH; tests give a fake one. */
  readonly cliFileSystem?: CliFileSystem;
  /** Where Windows shims are read; tests give a fake one. */
  readonly commandFileSystem?: CommandFileSystem;
  readonly version: string;
  /** Ask before agents work in a new project (Settings); when off, opening the panel allows it. */
  readonly askBeforeTrust?: () => boolean;
  /** Settings "Snapshot before & after each AI change": read when a turn begins and kept on that turn. Absent means on. */
  readonly trackChanges?: () => boolean;
  /** Settings "Auto-compact at": the percentage Claude is told to compact at, read when an adapter is spawned. Absent or undefined: the agent's default. */
  readonly autoCompactPercent?: () => number | undefined;
  /**
   * The project's current git branch (`git rev-parse --abbrev-ref HEAD`), or undefined when it has none or is no repository. Read at a
   * turn's start and end, whatever the snapshot setting says, so a branch the AI made or switched to is announced. Absent means never.
   */
  readonly currentBranch?: (root: string) => Promise<string | undefined>;
  readonly spawnAdapter?: (entry: string, root: string, environment: Readonly<Record<string, string | undefined>>) => ChildProcess;
  /** Starts an agent whose own CLI speaks ACP (agentRegistry.ts, `native`); tests start a stand-in agent instead. */
  readonly spawnNative?: (command: CommandLine, root: string, environment: Readonly<Record<string, string | undefined>>) => ChildProcess;
  readonly npm?: NpmRunner;
  /** The installed adapter's entry; tests point it at a stand-in adapter. */
  readonly entryOf?: (agent: AgentId) => string | undefined;
  /** Whether the app is in front (a visible window); an agent is only started early for a person who is looking. Absent means yes. */
  readonly isForeground?: () => boolean;
  /** Free memory over total memory, 0 to 1; the operating system's by default. Idle adapters leave sooner when it is low. */
  readonly freeMemoryRatio?: () => number;
  /** A small JPEG data URL of a sent image, stored beside its name so the transcript can show it after a restart; undefined when it cannot be made. Absent: no thumbnails. */
  readonly thumbnail?: (attachment: Extract<PromptAttachment, { readonly kind: 'image' }>) => string | undefined;
}

// The two kinds of state the host owns. Their mutable fields change only
// through these methods, so every change is one named step the host takes.
class AgentProcess {
  stderr = '';
  idle: ReturnType<typeof setTimeout> | undefined = undefined;
  stopping = false;
  /** When a turn or startup work last finished here (the host's clock): the order idle processes are evicted in. */
  lastUsedAt = 0;

  readonly agent: AgentId;
  readonly root: string;
  /** The CLI the adapter was told to run: the host's `cliIdentity` of it, so an update that keeps its path shows too. */
  readonly cli: string;
  /** The environment the agent started with: what a `${NAME}` in a server it is given expands from. */
  readonly environment: Readonly<Record<string, string | undefined>>;

  constructor(
    identity: {
      readonly agent: AgentId;
      readonly root: string;
      readonly cli: string;
      readonly environment: Readonly<Record<string, string | undefined>>;
    },
    readonly child: ChildProcess,
    readonly connection: AcpConnection,
    readonly ready: Promise<Result<AcpInitialize, AiFailure>>,
    /** Session id → the chat it belongs to. */
    readonly sessions: Map<string, ChatId>,
  ) {
    this.agent = identity.agent;
    this.root = identity.root;
    this.cli = identity.cli;
    this.environment = identity.environment;
  }

  noteStderr(chunk: string): void {
    // A key a program quotes back is left out before it is kept: the text can reach an error the person reads or a log.
    this.stderr = (this.stderr + withoutClaudeApiKeys(chunk)).slice(-AI_LIMITS.stderrCharsMax);
    assert(this.stderr.length <= AI_LIMITS.stderrCharsMax, 'AgentProcess.noteStderr: bounded');
  }

  touch(at: number): void {
    this.lastUsedAt = at;
  }

  markStopping(): void {
    this.stopping = true;
    this.setIdle(undefined);
  }

  setIdle(timer: ReturnType<typeof setTimeout> | undefined): void {
    clearTimeout(this.idle);
    this.idle = timer;
  }
}

/** What an orchestrator update is doing, for how much silence may end its wake turn. */
function wakeActivityOf(update: AcpUpdate): WakeActivity {
  switch (update.kind) {
    case 'message':
      return update.role === 'agent' ? 'agent' : update.role === 'thought' ? 'thought' : 'other';
    case 'tool-call':
    case 'tool-call-update':
      return 'tool';
    case 'plan':
    case 'commands':
    case 'mode':
    case 'config':
    case 'info':
    case 'usage':
    case 'compaction':
    case 'compaction-summary':
    case 'notice':
    case 'unknown-update':
      return 'other';
    default: {
      const exhaustive: never = update;
      return exhaustive;
    }
  }
}

/** Whether an update is the orchestrator itself speaking, as opposed to chat-wide settings or a child's work. */
function wakesOrchestrator(update: AcpUpdate): boolean {
  switch (update.kind) {
    case 'message':
    case 'tool-call':
    case 'tool-call-update':
    case 'plan':
    case 'compaction':
      return true;
    case 'commands':
    case 'mode':
    case 'config':
    case 'info':
    case 'usage':
    case 'compaction-summary':
    case 'notice':
    case 'unknown-update':
      return false;
    default: {
      const exhaustive: never = update;
      return exhaustive;
    }
  }
}

function withChildSession(update: AcpUpdate, childSession: AcpChildSession): AcpUpdate {
  switch (update.kind) {
    case 'message':
      return { ...update, childSession };
    case 'tool-call':
    case 'tool-call-update':
      return { ...update, call: { ...update.call, childSession } };
    case 'plan':
    case 'commands':
    case 'mode':
    case 'config':
    case 'info':
    case 'usage':
    case 'compaction':
    case 'compaction-summary':
    case 'notice':
    case 'unknown-update':
      return update;
    default: {
      const exhaustive: never = update;
      return exhaustive;
    }
  }
}

class ChatRuntime {
  sessionId: string | undefined = undefined;
  /**
   * What session updates are while a `session/load` runs: replayed history. A chat's own history is already in its
   * transcript, so it is ignored; a session opened from outside Stacki has none there yet, so it is recorded.
   */
  replay: Replay = { kind: 'live' };
  turn: TurnId | undefined = undefined;
  purpose: TurnPurpose | undefined = undefined;
  options: readonly ChatOption[] = [];
  /** How modes are set: as the `mode` config option, or (an agent that offers session modes only) with `session/set_mode`. */
  modeStyle: 'option' | 'session' = 'option';
  /** How models are set: as a config option, or (an agent that offers session models only) with `session/set_model`. */
  modelStyle: 'option' | 'session' = 'option';
  /** The slash commands the agent advertised last, without the slash. */
  commands: ReadonlySet<string> = new Set();
  /** Ids of tool calls that are compactions, so an update naming only the id is never shown as a tool. */
  readonly compactionCalls = new CompactionCalls();
  /** OpenCode child sessions whose updates or permission requests this runtime has seen. */
  readonly childSessions = new Set<string>();
  /**
   * A turn the agent started on its own while Stacki had no prompt open (OpenCode wakes the parent session
   * when a background child finishes). It is not `turn`: a person's prompt may claim the runtime at any
   * moment, and that prompt's start ends this turn first.
   */
  wakeTurn: TurnId | undefined = undefined;
  /** The idle end of `wakeTurn`; reset by every update that belongs to it. */
  wakeTimer: ReturnType<typeof setTimeout> | undefined = undefined;
  /** What the wake turn did last, which sets how much silence ends it. */
  wakeActivity: WakeActivity | undefined = undefined;
  /** Tool calls the wake turn opened and has not seen finish: silence while one runs is work, not the end. */
  private readonly wakeCalls = new Set<string>();
  /** Compaction events seen in the running turn, for the compaction turn's closing row. */
  compactionSignals = 0;
  private readonly compactionStates = new Map<string, CompactionStatus>();
  private readonly streamedCalls = new Set<string>();
  /** Background tool calls and the turn that started each. */
  private readonly backgroundCalls = new Map<string, TurnId>();
  private lastNotice: string | undefined = undefined;
  private pendingContext: ChatContext | undefined = undefined;
  private idleWaiters: (() => void)[] = [];

  constructor(
    readonly chat: ChatId,
    readonly root: string,
    readonly agent: AgentId,
    readonly ledger: ChangeLedger,
  ) {}

  /** Whether a turn has started in this runtime: an agent title before that is the adapter re-announcing a stored one. */
  hasPrompted = false;

  /** Whether every message of this chat in this run was a send of pins: such a chat's session is closed after each reply. */
  pinsOnly: boolean | undefined = undefined;
  /** A close of the chat's last session still on its way: the next message waits for it before resuming. */
  closing: Promise<unknown> | undefined = undefined;
  /** A catch-up with the session as it was continued elsewhere, while one runs: a message waits for it, a second open joins it. */
  catchingUp: Promise<void> | undefined = undefined;

  noteCatchingUp(catchingUp: Promise<void> | undefined): void {
    this.catchingUp = catchingUp;
  }

  /** Claims the wake turn; undefined-safe: a second claim while one runs keeps the first. */
  claimWake(turn: TurnId): TurnId {
    if (this.wakeTurn === undefined) {
      this.wakeTurn = turn;
    }
    return this.wakeTurn;
  }

  /** Releases the wake turn and its idle timer, returning the turn that ran. */
  takeWake(): TurnId | undefined {
    const turn = this.wakeTurn;
    this.wakeTurn = undefined;
    this.wakeActivity = undefined;
    this.wakeCalls.clear();
    if (this.wakeTimer !== undefined) {
      clearTimeout(this.wakeTimer);
      this.wakeTimer = undefined;
    }
    return turn;
  }

  /** What the wake turn did last. */
  noteWakeActivity(activity: WakeActivity): void {
    this.wakeActivity = activity;
  }

  /** A tool call of the wake turn opened (status absent or open) or finished (completed or failed). */
  noteWakeCall(call: string, status: string | undefined): void {
    if (status === 'completed' || status === 'failed') {
      this.wakeCalls.delete(call);
    } else {
      this.wakeCalls.add(call);
    }
  }

  /** Whether a tool call the wake turn opened has not finished yet. */
  hasOpenWakeCalls(): boolean {
    return this.wakeCalls.size > 0;
  }

  /** Replaces the wake idle timer: the previous wait is cancelled, so only the newest silence counts. */
  replaceWakeTimer(timer: ReturnType<typeof setTimeout>): void {
    if (this.wakeTimer !== undefined) {
      clearTimeout(this.wakeTimer);
    }
    this.wakeTimer = timer;
  }

  /** `history` says whether the chat had a conversation before this run's first message: if so it is not one made for pins. */
  notePromptKind(kind: 'pins' | 'other', history: 'none' | 'earlier'): void {
    this.pinsOnly = kind === 'pins' && (this.pinsOnly ?? history === 'none');
  }

  noteClosing(closing: Promise<unknown>): void {
    this.closing = closing;
  }

  /** The reply joined the project's running replies (parallelWrites.ts). */
  joinWrites(writes: TurnWrites): void {
    this.writes = writes;
  }

  /** The reply's writes, once: its ledger is closed, and later calls are no longer this reply's. */
  takeWrites(): TurnWrites | undefined {
    const writes = this.writes;
    this.writes = undefined;
    this.writingCalls.clear();
    return writes;
  }

  unbind(): void {
    this.sessionId = undefined;
  }

  /** The running reply's writes and those of replies beside it (parallelWrites.ts); undefined between replies. */
  writes: TurnWrites | undefined = undefined;
  /** An update named one of these calls without saying it writes: what it said when it began. Bounded. */
  readonly writingCalls = new Set<string>();

  /** The branch when the running turn began; undefined when unknown (no repository, no commits, or the read failed). */
  branchAtStart: string | undefined = undefined;

  /** The branch the turn began on, once: a second read answers undefined so one turn never announces twice. */
  takeBranchAtStart(): string | undefined {
    const branch = this.branchAtStart;
    this.branchAtStart = undefined;
    return branch;
  }

  claim(turn: TurnId, purpose: TurnPurpose): void {
    assert(this.turn === undefined, 'ChatRuntime.claim: one turn at a time');
    this.hasPrompted = true;
    this.turn = turn;
    this.purpose = purpose;
    this.lastNotice = undefined;
    this.compactionSignals = 0;
  }

  release(): void {
    this.turn = undefined;
    this.purpose = undefined;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const wake of waiters) {
      wake();
    }
    assert(this.turn === undefined, 'ChatRuntime.release: no turn is claimed');
  }

  /** Resolves when no turn is running, or after `timeoutMs`; a caller checks `turn` after. */
  untilIdle(timeoutMs: number): Promise<void> {
    if (this.turn === undefined || this.idleWaiters.length >= AI_LIMITS.pendingRequestsMax) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const wake = (): void => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(wake, timeoutMs);
      timer.unref?.();
      this.idleWaiters.push(wake);
    });
  }

  bind(sessionId: string, styles: { readonly mode: 'option' | 'session'; readonly model: 'option' | 'session' }): void {
    assert(sessionId.length > 0, 'ChatRuntime.bind: a session has an id');
    this.sessionId = sessionId;
    this.modeStyle = styles.mode;
    this.modelStyle = styles.model;
  }

  startReplay(replay: Exclude<Replay, { readonly kind: 'live' }>): void {
    assert(this.replay.kind === 'live', 'ChatRuntime.startReplay: one replay at a time');
    this.replay = replay;
  }

  endReplay(): void {
    this.replay = { kind: 'live' };
  }

  setOptions(options: readonly ChatOption[]): void {
    this.options = options.slice(0, AI_LIMITS.configOptionsMax);
  }

  noteCommands(names: readonly string[]): void {
    this.commands = new Set(names.map((name) => name.replace(/^\//, '')));
  }

  /**
   * Whether a compaction event is news. A compaction ends once: a repeated status, and anything after
   * a terminal status, is a duplicate (adapters repeat updates, and a replay can resend them).
   */
  noteCompaction(id: string, status: CompactionStatus): boolean {
    const known = this.compactionStates.get(id);
    if (known !== undefined && (known !== 'in_progress' || known === status)) {
      return false;
    }
    if (this.compactionStates.size >= AI_LIMITS.compactionsMax && known === undefined) {
      const oldest = this.compactionStates.keys().next();
      if (oldest.done !== true) {
        this.compactionStates.delete(oldest.value);
      }
    }
    this.compactionStates.set(id, status);
    this.compactionSignals += 1;
    assert(this.compactionStates.size <= AI_LIMITS.compactionsMax, 'ChatRuntime.noteCompaction: bounded');
    return true;
  }

  /** The compactions that started and have not ended. */
  openCompactions(): readonly string[] {
    return [...this.compactionStates].filter(([, status]) => status === 'in_progress').map(([id]) => id);
  }

  /** A notice the same as the one just before it is dropped (the `notices` capability can repeat a warning a message also carries). */
  noteNotice(text: string): boolean {
    if (this.lastNotice === text) {
      return false;
    }
    this.lastNotice = text;
    return true;
  }

  noteContext(context: ChatContext): void {
    this.pendingContext = context;
  }

  takeContext(): ChatContext | undefined {
    const context = this.pendingContext;
    this.pendingContext = undefined;
    return context;
  }

  /** The turn that started a background tool call (its input said `run_in_background`); undefined for any other call. */
  backgroundTurn(call: string): TurnId | undefined {
    return this.backgroundCalls.get(call);
  }

  hasBackground(): boolean {
    return this.backgroundCalls.size > 0;
  }

  /**
   * The tool event as it should be stored. Output the call already streamed as terminal deltas is not
   * sent again in its result text (the adapter repeats it there when the client takes deltas), and a
   * call started in the background is remembered so its late updates still reach the transcript.
   */
  refineTool(update: AcpUpdate, event: Extract<ChatEvent, { readonly kind: 'tool' }>): ChatEvent {
    const call = update.kind === 'tool-call' || update.kind === 'tool-call-update' ? update.call : undefined;
    if (event.background === true) {
      if (!this.backgroundCalls.has(event.call) && this.backgroundCalls.size >= AI_LIMITS.backgroundTasksMax) {
        const oldest = this.backgroundCalls.keys().next();
        if (oldest.done !== true) {
          this.backgroundCalls.delete(oldest.value);
        }
      }
      this.backgroundCalls.set(event.call, event.turn);
      assert(this.backgroundCalls.size <= AI_LIMITS.backgroundTasksMax, 'ChatRuntime.refineTool: background calls are bounded');
    }
    if (call === undefined || event.output === undefined) {
      return event;
    }
    if (call.outputDelta !== undefined) {
      remember(this.streamedCalls, event.call, TOOL_CALLS_TRACKED_MAX);
      return { ...event, output: call.outputDelta.slice(-AI_LIMITS.toolOutputCharsMax) };
    }
    return this.streamedCalls.has(event.call) ? { ...event, output: undefined } : event;
  }
}

/** Whether a tool call changes files: its kind says so, or it carries a diff. */
function writesFiles(call: AcpToolCall): boolean {
  const kind = call.toolKind;
  if (kind === 'edit' || kind === 'delete' || kind === 'move') {
    return true;
  }
  return call.content?.some((content) => content.kind === 'diff') === true;
}

function remember(set: Set<string>, value: string, max: number): void {
  if (!set.has(value) && set.size >= max) {
    const oldest = set.values().next();
    if (oldest.done !== true) {
      set.delete(oldest.value);
    }
  }
  set.add(value);
  assert(set.size <= max, 'remember: bounded');
}

interface Crashes {
  count: number;
  lastMessage: string;
}

export class AgentHost {
  private readonly processes = new Map<string, AgentProcess>();
  private readonly chats = new Map<ChatId, ChatRuntime>();
  private readonly crashes = new Map<string, Crashes>();
  private readonly installing = new Set<AgentId>();
  private readonly signIn = new Set<AgentId>();
  /** How many times everything was stopped: a start that was waiting across one is given up. */
  private stops = 0;
  private readonly installFailures = new Map<AgentId, string>();
  private readonly permissions = new PermissionBroker();
  private readonly elicitations = new ElicitationBroker();
  /** What the replies running now write, so those that run at the same time keep their reviews apart. */
  private readonly parallel = new ParallelWrites();
  private readonly pump: EventPump;
  /** What each agent last reported it offers, so a new chat can be set up before its session exists. */
  private knownOptions: Partial<Record<AgentId, readonly ChatOption[]>> | undefined;
  /** The composer settings last used per agent; read from disk once, then kept current here. */
  private remembered: RememberedSettings | undefined;
  /** Agents being asked for their settings now, by process key: one probe at a time each. */
  private readonly probing = new Set<string>();
  /** The CLI (`cliIdentity`) each agent's settings were read from in this run. */
  private readonly listedWith = new Map<AgentId, string>();
  /** The one empty session an agent started early, waiting for the next new chat (sessionPool.ts). */
  private readonly slot = new WarmSlot<AgentProcess>();
  private readonly timings = new StartupTimings();
  /** The start-early request waiting out its debounce; the last request wins, so at most one is ever queued. */
  private warmQueued: WarmTarget | undefined = undefined;
  private warmTimer: ReturnType<typeof setTimeout> | undefined = undefined;

  private readonly pictures: PinPictures;

  constructor(private readonly deps: AgentHostDeps) {
    this.pictures = new PinPictures(deps.userData);
    this.pictures.sweep(Date.now());
    this.pump = new EventPump({
      store: (projectPath, chat, events) => this.deps.store.append(projectPath, chat, events),
      send: (channel, payload) => this.deps.send(channel, payload),
      pause: () => this.forEachProcess((process) => process.connection.pause()),
      resume: () => this.forEachProcess((process) => process.connection.resume()),
    });
  }

  // -------------------------------------------------------------------------
  // Availability and install
  // -------------------------------------------------------------------------

  agents(root: string): AiAgentsReply {
    // The panel asks on mount: a renderer that reloaded acknowledges nothing it was sent before.
    this.pump.reset();
    const agents = AGENT_IDS.map((agent) => this.availability(agent, root));
    assert(agents.length === AGENT_IDS.length, 'agents: one row per agent');
    // Opening the panel (which asks this) counts as allowing agents here, unless Settings says to ask.
    // The asking permission mode of every new chat stays the safeguard either way.
    if (!this.deps.store.readIndex(root).trusted && this.deps.askBeforeTrust?.() !== true) {
      this.deps.store.trust(root);
    }
    const trusted = this.deps.store.readIndex(root).trusted;
    const options = AGENT_IDS.map((agent) => ({ agent, options: this.optionsOf(agent) }));
    // Each agent is asked for its settings once a run, in the background, and again when its CLI changed: the model
    // list is the CLI's own, so a saved one goes stale with an update or a new model. The saved one is shown meanwhile.
    // Only in a trusted project: nothing runs before.
    for (const availability of agents) {
      if (trusted && availability.state === 'ready' && this.needsListing(availability.agent)) {
        if (this.listedWith.has(availability.agent)) {
          this.dropWarm(availability.agent); // A session started early by the CLI used before holds its old list.
        }
        void this.probe(availability.agent, root);
      }
    }
    return { trusted, agents, options, remembered: this.rememberedSettings() };
  }

  // -------------------------------------------------------------------------
  // Remembered composer settings
  // -------------------------------------------------------------------------

  /** What a new chat starts with, per agent. A missing or damaged file is nothing remembered: chats then start from the agent's own defaults. */
  rememberedSettings(): RememberedSettings {
    this.remembered ??= parseRememberedFile(this.deps.store.readRememberedSettings());
    return this.remembered;
  }

  /**
   * Remembers one choice (last writer wins) or forgets the agent's set. A choice the agent does not offer is
   * refused, so the file only ever holds what a menu showed. Only the person's own picks reach this: the
   * renderer's menus and a successful `setOption`; a mode the agent changes by itself is never remembered,
   * which is what keeps "Bypass permissions" from coming back unless it was chosen on purpose.
   */
  remember(agent: AgentId, action: RememberAction): Result<RememberedSettings, AiFailure> {
    if (action.kind === 'set') {
      const offered = this.optionsOf(agent);
      if (usableSettings(offered, [{ option: action.option, value: action.value }]).length === 0) {
        return err({ code: 'invalid', ...described('ai.error.settingUnavailable') });
      }
    }
    return ok(this.storeRemembered(agent, action));
  }

  private storeRemembered(agent: AgentId, action: RememberAction): RememberedSettings {
    const next = applyRemember(this.rememberedSettings(), agent, action);
    this.remembered = next;
    try {
      this.deps.store.writeRememberedSettings(serializeRememberedSettings(next));
    } catch (error: unknown) {
      // The choice still holds for this run; only the next launch forgets it.
      console.warn('[ai] the remembered settings were not saved:', error);
    }
    return next;
  }

  availability(agent: AgentId, root: string | undefined): AgentAvailability {
    const launch = agentLaunch(agent);
    if (this.installing.has(agent)) {
      return { agent, state: 'installing' };
    }
    const cli = this.cliPath(agent);
    // One that cannot start is as good as missing here; the guided setup says which of the two it is (agentSetup.ts).
    if (cli === undefined || this.runnable(cli) === undefined) {
      return { agent, state: 'missing-cli' };
    }
    // An agent whose CLI speaks ACP has no adapter to install: a found CLI is all it needs.
    if (launch.kind === 'adapter' && this.entry(agent) === undefined) {
      const failure = this.installFailures.get(agent);
      return failure === undefined
        ? { agent, state: 'needs-install', adapterVersion: launch.spec.version, downloadMegabytes: launch.spec.installMegabytes }
        : { agent, state: 'failed', message: failure };
    }
    if (this.signIn.has(agent)) {
      return { agent, state: 'sign-in' };
    }
    const crashes = root === undefined ? undefined : this.crashes.get(processKey(agent, root));
    if (crashes !== undefined && crashes.count > AI_LIMITS.restartsMax) {
      return { agent, state: 'failed', message: crashes.lastMessage };
    }
    const outdated = this.outdatedCli(agent);
    return {
      agent,
      state: 'ready',
      adapterVersion: launch.kind === 'adapter' ? launch.spec.version : undefined,
      running: root !== undefined && this.processes.has(processKey(agent, root)),
      ...(outdated === undefined ? {} : { outdatedCli: outdated }),
    };
  }

  /** The installed CLI's version when it is older than the adapter's models need; undefined when it is not or cannot be read. */
  private outdatedCli(agent: AgentId): string | undefined {
    const min = cliVersionMinOf(agent);
    const cli = min === undefined ? undefined : this.cliPath(agent);
    const version = cli === undefined ? undefined : installedCliVersion(agent, cli, this.deps.cliFileSystem ?? realCliFileSystem);
    return min !== undefined && version !== undefined && isOlderVersion(version, min) ? version : undefined;
  }

  /** The CLI in use, as one text that changes when another one is used or this one is updated. */
  private cliIdentity(agent: AgentId): string {
    const cli = this.cliPath(agent) ?? '';
    return `${cli}\0${installedCliVersion(agent, cli, this.deps.cliFileSystem ?? realCliFileSystem) ?? ''}`;
  }

  /** Whether the agent has not been asked for its settings by this run of the app with the CLI now in use. */
  private needsListing(agent: AgentId): boolean {
    return this.loadKnownOptions()[agent] === undefined || this.listedWith.get(agent) !== this.cliIdentity(agent);
  }

  async install(agent: AgentId, root: string): Promise<Result<AgentAvailability, AiFailure>> {
    if (this.installing.has(agent)) {
      return err({ code: 'busy', ...described('ai.error.installing', { agent: AGENTS[agent].label }) });
    }
    // "Try again" after a failure comes here too: it clears what blocked the agent.
    this.installFailures.delete(agent);
    this.crashes.delete(processKey(agent, root));
    this.signIn.delete(agent);
    const launch = agentLaunch(agent);
    if (launch.kind === 'native' || this.entry(agent) !== undefined) {
      return ok(this.publishStatus(agent, root));
    }
    this.installing.add(agent);
    this.publishStatus(agent, root);
    const installed = await installAdapter(this.deps.userData, launch.spec, this.deps.environment(), this.deps.npm ?? runNpm);
    this.installing.delete(agent);
    if (!installed.ok) {
      this.installFailures.set(agent, installed.error);
    }
    const availability = this.publishStatus(agent, root);
    assert(!this.installing.has(agent), 'install: the install is over either way');
    return installed.ok ? ok(availability) : err({ code: 'agent-failed', message: installed.error });
  }

  // -------------------------------------------------------------------------
  // Turns
  // -------------------------------------------------------------------------

  /**
   * Starts a turn. `options.parts` are the mentions and text the person composed; `text` stays the
   * plain fallback the transcript and the chat's title are made of. A second prompt while a turn runs
   * is refused (`busy`): holding it for later is the renderer's queue, and `steer` injects into the turn.
   */
  async prompt(
    root: string,
    chat: ChatId,
    text: string,
    attachments: readonly PromptAttachment[],
    options: PromptOptions = {},
  ): Promise<Result<{ readonly turn: TurnId }, AiFailure>> {
    const opened = this.openChat(root, chat);
    if (!opened.ok) {
      return opened;
    }
    const { record, runtime } = opened.value;
    if (runtime.turn !== undefined) {
      return err({ code: 'busy', ...described('ai.error.stillAnswering') });
    }
    if (text.trim() === '' && attachments.length === 0 && (options.parts === undefined || options.parts.length === 0)) {
      return err({ code: 'busy', ...described('ai.error.writeFirst') });
    }
    const turn = toTurnId(`t${randomBytes(8).toString('hex')}`);
    // Claimed before any await, so a second prompt in the same moment is refused, not interleaved.
    runtime.claim(turn, 'message');
    // A chat that had no session before its first message here, and was sent pins, is a chat made for them.
    const history = record.sessionId === undefined && record.forkOf === undefined ? 'none' : 'earlier';
    runtime.notePromptKind(options.pins === undefined ? 'other' : 'pins', history);
    // The clock for the first-token timing starts at the send, so a cold start is inside it.
    this.timings.noteSend(chat, this.deps.now());
    // A session continued elsewhere is caught up first: the reply hears the whole conversation, and the transcript
    // shows what was said there before this message.
    await this.catchUpOnce(runtime);
    const started = await this.startTurn(runtime, record);
    if (!started.ok) {
      runtime.release();
      return started;
    }
    const process = started.value;
    const built = await this.promptOf(process, runtime, { text, attachments, parts: options.parts, pins: options.pins });
    if (!built.ok) {
      runtime.release();
      return built;
    }
    runtime.branchAtStart = await this.readBranch(runtime.root);
    // Joined before the snapshot is taken, so a reply that writes while it is being taken is already heard.
    const writes = this.parallel.join(runtime.root);
    runtime.joinWrites(writes);
    await runtime.ledger.begin(turn, this.trackingMode(), writes);
    const now = this.deps.now();
    this.endWakeTurn(runtime, 'end_turn');
    this.emit(runtime, [
      { kind: 'turn-start', turn, at: now },
      userEvent(turn, now, { text, attachments: built.value.shown ?? attachments, sent: built.value.sent, mode: undefined }, this.pictureCopies(runtime)),
    ]);
    if (record.title === NEW_CHAT_TITLE) {
      // The title is made of what the person typed: selected code and its place would only name the file.
      const typed = sentTypedText(segmentsOfSent(text, built.value.sent)).trim();
      this.retitle(runtime, titleFrom(typed === '' ? text : typed, attachments));
    }
    void this.runTurn(process, runtime, turn, built.value.blocks, 'message');
    assert(runtime.turn === turn, 'prompt: the turn is running');
    return ok({ turn });
  }

  /**
   * Injects a message into the turn that is running (`_session/steering`). With no turn running there is
   * nothing to steer, so the message starts one (`startedNewTurn`). An agent that does not offer steering
   * answers `unsupported`; an adapter that refuses answers its own failure. Either way nothing was sent, and
   * the renderer holds the message in its queue instead.
   */
  async steer(
    root: string,
    chat: ChatId,
    text: string,
    attachments: readonly PromptAttachment[],
    parts: readonly PromptPart[] | undefined,
  ): Promise<Result<SteerReply, AiFailure>> {
    const opened = this.openChat(root, chat);
    if (!opened.ok) {
      return opened;
    }
    const { runtime } = opened.value;
    const turn = runtime.turn;
    if (turn === undefined) {
      const started = await this.prompt(root, chat, text, attachments, { parts });
      return started.ok ? ok({ turn: started.value.turn, outcome: 'startedNewTurn' }) : started;
    }
    if (runtime.purpose === 'compaction') {
      return err({ code: 'busy', ...described('ai.error.compacting') });
    }
    runtime.notePromptKind('other', 'earlier');
    const process = this.processes.get(processKey(runtime.agent, root));
    const ready = process === undefined ? undefined : await process.ready;
    if (process === undefined || ready === undefined || !ready.ok || runtime.sessionId === undefined) {
      return err({ code: 'agent-failed', ...described('ai.error.notRunning', { agent: AGENTS[runtime.agent].label }) });
    }
    if (!ready.value.steering) {
      return err({ code: 'unsupported', ...described('ai.error.cannotSteer', { agent: AGENTS[runtime.agent].label }) });
    }
    const built = await this.promptOf(process, runtime, { text, attachments, parts });
    if (!built.ok) {
      return built;
    }
    if (built.value.blocks.length === 0) {
      return err({ code: 'busy', ...described('ai.error.writeFirst') });
    }
    // `promptRequired` makes an adapter whose turn just ended say so instead of starting one Stacki cannot follow.
    const answer = await process.connection.request(
      '_session/steering',
      { sessionId: runtime.sessionId, prompt: built.value.blocks, _meta: { steering: { idleBehavior: 'promptRequired' } } },
      AI_LIMITS.requestMsMax,
    );
    if (!answer.ok) {
      return err(failureOf(answer.error, runtime.agent, process.stderr));
    }
    // The request was answered without an error, so the adapter has the message. Whatever else is wrong with the
    // answer, the message is delivered: it is shown once, and the failure says `delivered` so it is never queued
    // and sent a second time.
    const outcome = parseSteerResult(answer.value);
    if (!outcome.ok) {
      // The reason goes to the log (the shape only, never the message text) so a new adapter reply is diagnosable.
      console.warn(`[ai] ${runtime.agent}: unreadable steering answer: ${outcome.error.message}; answer=${JSON.stringify(answer.value)?.slice(0, 200)}`);
      this.emit(runtime, [userEvent(turn, this.deps.now(), { text, attachments, sent: built.value.sent, mode: 'steer' }, this.pictureCopies(runtime))]);
      return err({ code: 'delivered', ...described('ai.error.misunderstood', { agent: AGENTS[runtime.agent].label }) });
    }
    switch (outcome.value.outcome) {
      case 'steered': {
        this.emit(runtime, [userEvent(turn, this.deps.now(), { text, attachments, sent: built.value.sent, mode: 'steer' }, this.pictureCopies(runtime))]);
        return ok({ turn, outcome: 'steered' });
      }
      case 'promptRequired': {
        // The turn ended between Stacki's check and the adapter's: it is finishing, then this message is a prompt.
        await runtime.untilIdle(AI_LIMITS.requestMsMax);
        if (runtime.turn !== undefined) {
          return err({ code: 'busy', ...described('ai.error.stillAnswering') });
        }
        const started = await this.prompt(root, chat, text, attachments, { parts });
        return started.ok ? ok({ turn: started.value.turn, outcome: 'startedNewTurn' }) : started;
      }
      case 'startedNewTurn':
        // An adapter that ignores the opt-in began a turn on its own; Stacki cannot follow it, so say so. The message is
        // still delivered, so it is shown and never queued for a second send.
        this.emit(runtime, [userEvent(turn, this.deps.now(), { text, attachments, sent: built.value.sent, mode: 'steer' }, this.pictureCopies(runtime))]);
        return err({ code: 'delivered', ...described('ai.error.separateTurn', { agent: AGENTS[runtime.agent].label }) });
      default: {
        const exhaustive: never = outcome.value.outcome;
        return exhaustive;
      }
    }
  }

  /**
   * Compacts the conversation: the agent is sent `/compact` as an ordinary prompt (Claude executes it
   * itself; the command list does not name it). Progress arrives as compaction events, and the turn
   * ends like any other. Only for an agent that can (Codex has no compact command), only while idle.
   */
  async compact(root: string, chat: ChatId): Promise<Result<{ readonly started: true }, AiFailure>> {
    const opened = this.openChat(root, chat);
    if (!opened.ok) {
      return opened;
    }
    const { record, runtime } = opened.value;
    if (!canCompact(runtime.agent)) {
      return err({ code: 'unsupported', ...described('ai.error.cannotCompact', { agent: AGENTS[runtime.agent].label }) });
    }
    if (runtime.turn !== undefined) {
      return err({ code: 'busy', ...described('ai.error.stillAnsweringCompact') });
    }
    if (record.sessionId === undefined && runtime.sessionId === undefined) {
      return err({ code: 'invalid', ...described('ai.error.nothingToCompact') });
    }
    const turn = toTurnId(`t${randomBytes(8).toString('hex')}`);
    runtime.claim(turn, 'compaction');
    // Compacting the copy this process holds would leave out what was said elsewhere: the session is caught up first.
    await this.catchUpOnce(runtime);
    const started = await this.startTurn(runtime, record);
    if (!started.ok) {
      runtime.release();
      return started;
    }
    this.endWakeTurn(runtime, 'end_turn');
    this.emit(runtime, [{ kind: 'turn-start', turn, at: this.deps.now() }]);
    void this.runTurn(started.value, runtime, turn, [{ type: 'text', text: '/compact' }], 'compaction');
    assert(runtime.turn === turn, 'compact: the compaction is running');
    return ok({ started: true });
  }

  /** The turn running in `chat` now, or undefined when none is. */
  runningTurn(root: string, chat: ChatId): TurnId | undefined {
    const runtime = this.chats.get(chat);
    return runtime === undefined || runtime.root !== root ? undefined : runtime.turn;
  }

  cancel(root: string, chat: ChatId, childSessionId?: string): void {
    const runtime = this.chats.get(chat);
    if (runtime === undefined || runtime.root !== root) {
      return;
    }
    const process = this.processes.get(processKey(runtime.agent, root));
    if (childSessionId !== undefined) {
      if (process?.agent !== 'opencode' || !this.activeChildSessions(runtime).includes(childSessionId)) {
        return;
      }
      this.cancelChildPermissions(runtime, childSessionId);
      void this.closeOpenCodeChild(process, runtime, childSessionId);
      return;
    }
    const activeChildren = process?.agent === 'opencode' ? this.activeChildSessions(runtime) : [];
    // "Stop agent" also reaches a background command and a woken orchestrator turn; with none there is nothing to stop.
    if (runtime.turn === undefined && runtime.wakeTurn === undefined && !runtime.hasBackground() && activeChildren.length === 0) {
      return;
    }
    this.permissions.cancel(chat);
    this.elicitations.cancelChat(chat);
    if (process !== undefined && runtime.sessionId !== undefined) {
      process.connection.notify('session/cancel', { sessionId: runtime.sessionId });
    }
    if (process?.agent === 'opencode') {
      for (const activeChildSessionId of activeChildren) {
        void this.closeOpenCodeChild(process, runtime, activeChildSessionId);
      }
    }
    this.endWakeTurn(runtime, 'cancelled');
  }

  private cancelChildPermissions(runtime: ChatRuntime, childSessionId: string): void {
    const events = this.deps.store.read(runtime.root, runtime.chat).events;
    const answered = new Set(events.flatMap((event) => (event.kind === 'permission-answered' ? [event.request] : [])));
    for (const event of events) {
      if (event.kind !== 'permission' || event.childSession?.id !== childSessionId || answered.has(event.request)) {
        continue;
      }
      this.permissions.answer(runtime.chat, event.request, { kind: 'cancel' });
    }
  }

  private activeChildSessions(runtime: ChatRuntime): readonly string[] {
    const statuses = new Map<string, Extract<ChatEvent, { readonly kind: 'child-status' }>>();
    for (const event of this.deps.store.read(runtime.root, runtime.chat).events) {
      if (event.kind === 'child-status') {
        statuses.set(event.childSessionId, event);
        continue;
      }
      if ((event.kind === 'text' || event.kind === 'tool') && event.childSession !== undefined) {
        const status = statuses.get(event.childSession.id);
        if (status !== undefined && status.status !== 'created' && status.status !== 'running') {
          // A later ordinary update after a terminal status means the child was reused for another run.
          statuses.delete(event.childSession.id);
        }
      }
    }
    return [...statuses.values()]
      .filter((event) => event.status === 'created' || event.status === 'running')
      .sort((left, right) => right.depth - left.depth)
      .map((event) => event.childSessionId);
  }

  private async closeOpenCodeChild(process: AgentProcess, runtime: ChatRuntime, childSessionId: string): Promise<void> {
    const ready = await process.ready;
    if (!ready.ok || !ready.value.close) {
      return;
    }
    const closed = await process.connection.request('session/close', { sessionId: childSessionId }, AI_LIMITS.requestMsMax);
    if (!closed.ok) {
      console.warn(`[ai] opencode: a child session could not be stopped: ${closed.error.kind}`);
      return;
    }
    const events = this.deps.store.read(runtime.root, runtime.chat).events;
    let latest: Extract<ChatEvent, { readonly kind: 'child-status' }> | undefined;
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (event?.kind === 'child-status' && event.childSessionId === childSessionId) {
        latest = event;
        break;
      }
    }
    if (latest === undefined || (latest.status !== 'created' && latest.status !== 'running')) {
      return;
    }
    this.emit(runtime, [
      {
        kind: 'child-status',
        rootSessionId: latest.rootSessionId,
        childSessionId: latest.childSessionId,
        parentSessionId: latest.parentSessionId,
        depth: latest.depth,
        title: latest.title,
        status: 'interrupted',
        error: undefined,
        at: this.deps.now(),
      },
    ]);
  }

  /**
   * One pending file's text before and after a turn, read from the chat's live ledger (the same one Keep
   * and Undo act on), so it is current even before the reviews file was written. Undefined once the
   * change is settled or no longer kept.
   */
  diff(root: string, chat: ChatId, turn: TurnId, file: string): LedgerDiff | undefined {
    const record = this.deps.store.find(root, chat);
    if (record === undefined) {
      return undefined;
    }
    return this.runtimeFor(root, record).ledger.diffOf(turn, file);
  }

  answerPermission(root: string, chat: ChatId, request: PermissionRequestId, answer: PermissionAnswer): Result<{ readonly answered: true }, AiFailure> {
    const runtime = this.chats.get(chat);
    if (runtime === undefined || runtime.root !== root) {
      return err({ code: 'chat-missing', ...described('ai.error.chatNotRunning') });
    }
    // A repeat of the person's own answer is a success: the first one stands and already ran.
    if (this.permissions.answer(chat, request, answer) === 'unknown') {
      return err({ code: 'busy', ...described('ai.error.requestAnswered') });
    }
    return ok({ answered: true });
  }

  answerElicitation(root: string, chat: ChatId, request: ElicitationId, answer: ElicitationAnswer): Result<{ readonly answered: true }, AiFailure> {
    const runtime = this.chats.get(chat);
    if (runtime === undefined || runtime.root !== root) {
      return err({ code: 'chat-missing', ...described('ai.error.chatNotRunning') });
    }
    const result = this.elicitations.answer(chat, request, answer);
    if (result === 'invalid') {
      return err({ code: 'agent-failed', ...described('ai.turn.error') });
    }
    if (result === 'expired') {
      return err({ code: 'busy', ...described('ai.error.requestAnswered') });
    }
    return ok({ answered: true });
  }

  async setOption(root: string, chat: ChatId, option: string, value: string): Promise<Result<{ readonly set: true }, AiFailure>> {
    const record = this.deps.store.find(root, chat);
    if (record === undefined) {
      return err({ code: 'chat-missing', ...described('ai.error.chatMissing') });
    }
    const runtime = this.runtimeFor(root, record);
    const started = await this.startTurnlessSession(runtime, record);
    if (!started.ok) {
      return started;
    }
    const known = runtime.options.find((candidate) => candidate.id === option);
    if (known === undefined || !known.choices.some((choice) => choice.value === value)) {
      return err({ code: 'busy', ...described('ai.error.settingUnavailable') });
    }
    const answer = await this.changeSetting(started.value, runtime, option, value);
    if (!answer.ok) {
      return err(failureOf(answer.error, runtime.agent));
    }
    this.updateOptions(runtime, optionsAfterChange(runtime, { option, value }, answer.value));
    // Kept on the chat too: its session can be reopened before a message carries the choice to the agent (chatPicks.ts).
    this.deps.store.update(root, chat, (current) => ({ ...current, picks: picksAfterPick(runtime.agent, current.picks ?? [], option, runtime.options) }));
    // The person's own choice, in any chat, is what the next new chat starts with (last writer wins).
    this.storeRemembered(runtime.agent, { kind: 'set', option, value });
    return ok({ set: true });
  }

  async review(root: string, chat: ChatId, turn: TurnId, file: string, action: ReviewAction): Promise<ReviewOutcome> {
    const record = this.deps.store.find(root, chat);
    if (record === undefined) {
      return { tag: 'failed', ...described('ai.error.chatMissing') };
    }
    const runtime = this.runtimeFor(root, record);
    const outcome = await runtime.ledger.review(turn, file, action);
    if (outcome.tag === 'done') {
      this.deps.store.writeReviews(root, chat, serializeLedger(runtime.ledger.stored()));
      this.emit(runtime, [{ kind: 'review', turn, path: file, review: outcome.review }]);
      this.pump.flush();
    }
    return outcome;
  }

  /** Whether a session of `agent` answered "authentication required" and no sign-in has happened since. */
  needsSignIn(agent: AgentId): boolean {
    return this.signIn.has(agent);
  }

  /** The person signed in through the guided setup: the agent no longer waits on a sign-in. */
  noteSignedIn(agent: AgentId): void {
    this.signIn.delete(agent);
    this.dropWarm(agent);
    assert(!this.signIn.has(agent), 'noteSignedIn: the agent is no longer waiting');
  }

  /**
   * What the agent can reach changed (a server was signed in to or out of): an idle adapter read the old state when
   * its sessions started, so it is let go and the next message starts a fresh one, which resumes the chat's session.
   * An adapter with a turn running is left to finish.
   */
  reloadTools(agent: AgentId): void {
    this.dropWarm(agent);
    for (const process of [...this.processes.values()]) {
      if (process.agent === agent && !this.isBusy(process)) {
        this.stop(process);
      }
    }
  }

  /**
   * Who pays for Claude changed (the person turned API billing on or off, or removed the key). Every Claude process
   * is let go, one with a turn running too: its environment was made for the old choice, and a turn must not go on
   * being charged after the person switched back. The next message starts a fresh process, which resumes the chat.
   */
  billingChanged(): void {
    this.dropWarm('claude');
    for (const process of [...this.processes.values()]) {
      if (process.agent === 'claude') {
        this.stop(process);
      }
    }
    assert(![...this.processes.values()].some((process) => process.agent === 'claude'), 'billingChanged: no Claude process outlives the change');
  }

  /** A chat being deleted: its turn is stopped and its runtime forgotten. */
  forget(root: string, chat: ChatId): void {
    this.cancel(root, chat);
    const runtime = this.chats.get(chat);
    if (runtime !== undefined) {
      this.leaveParallel(runtime);
    }
    this.pictures.drop(root, chat);
    this.timings.forget(chat);
    this.chats.delete(chat);
  }

  /**
   * One page of `agent`'s sessions in this project that no chat holds: those started in a terminal, an editor or another
   * app. Only the agent knows its sessions, so asking starts its process, and the project must be trusted first, as for
   * a message. An agent that cannot both list and load sessions answers `unsupported`.
   */
  async externalSessions(root: string, agent: AgentId, cursor: string | undefined): Promise<Result<ExternalSessionPage, AiFailure>> {
    const trusted = this.trustedIndex(root);
    if (!trusted.ok) {
      return trusted;
    }
    const started = await this.ensureProcess(agent, root);
    if (!started.ok) {
      return started;
    }
    const process = started.value;
    const ready = await process.ready;
    if (!ready.ok) {
      return ready;
    }
    if (!ready.value.list || !ready.value.loadSession) {
      return err({ code: 'unsupported', ...described('ai.error.cannotOpenSessions', { agent: AGENTS[agent].label }) });
    }
    const answer = await process.connection.request('session/list', { cwd: root, ...(cursor === undefined ? {} : { cursor }) }, AI_LIMITS.requestMsMax);
    if (!answer.ok) {
      return err(failureOf(answer.error, agent, process.stderr));
    }
    const page = parseSessionListResult(answer.value);
    if (!page.ok) {
      console.warn(`[ai] ${agent}: unreadable session list: ${page.error.message}`);
      return err({ code: 'agent-failed', ...described('ai.error.misunderstood', { agent: AGENTS[agent].label }) });
    }
    // Every chat's session is the agent's too: listed again, it would open the same conversation twice.
    const held = new Set(trusted.value.chats.flatMap((record) => (record.sessionId === undefined ? [] : [record.sessionId])));
    const sessions = page.value.sessions
      .filter((session) => !held.has(session.sessionId))
      .map((session) => ({ sessionId: session.sessionId, title: session.title, updatedAt: session.updatedAtMs }));
    assert(sessions.length <= AI_LIMITS.sessionListPageMax, 'externalSessions: one page is bounded');
    return ok({ sessions, nextCursor: page.value.nextCursor });
  }

  /**
   * Opens the agent's session `sessionId` as `chat`, a chat made for it that has neither a session nor a transcript yet.
   * The agent replays the session's history (`session/load`), which becomes the chat's turns (replayRecorder.ts), and
   * the chat continues that same session from then on. A session left unrestricted asks again, as a fork does: full
   * access is never carried into Stacki silently. On a failure the chat is the caller's to remove.
   */
  async importSession(root: string, chat: ChatId, sessionId: string): Promise<Result<{ readonly imported: true }, AiFailure>> {
    const opened = this.openChat(root, chat);
    if (!opened.ok) {
      return opened;
    }
    const { record, runtime } = opened.value;
    assert(record.sessionId === undefined, 'importSession: the chat is new, without a session');
    if (runtime.turn !== undefined || runtime.sessionId !== undefined) {
      return err({ code: 'busy', ...described('ai.error.stillAnswering') });
    }
    const started = await this.ensureProcess(runtime.agent, root);
    if (!started.ok) {
      return started;
    }
    const process = started.value;
    const ready = await process.ready;
    if (!ready.ok) {
      return ready;
    }
    if (!ready.value.loadSession) {
      return err({ code: 'unsupported', ...described('ai.error.cannotOpenSessions', { agent: AGENTS[runtime.agent].label }) });
    }
    const recorder = new ReplayRecorder({ newTurn: () => toTurnId(`t${randomBytes(8).toString('hex')}`), now: () => this.deps.now() });
    const params = { cwd: root, mcpServers: this.sessionMcpServers(process, ready.value), ...this.sessionMeta(runtime.agent, root), sessionId };
    runtime.startReplay({ kind: 'record', recorder, sieve: undefined });
    const loaded = await this.openSession(process, runtime, 'session/load', params, sessionId, AI_LIMITS.sessionLoadMsMax);
    runtime.endReplay();
    if (!loaded.ok) {
      // What the replay sent so far reaches the transcript now, before the caller removes the chat, never after.
      this.pump.flush();
      return loaded;
    }
    this.emit(runtime, recorder.finish());
    this.pump.flush();
    await this.askAgainWhenUnrestricted(process, runtime);
    this.deps.store.update(root, chat, (current) => ({ ...current, updatedAt: Math.max(current.createdAt, this.deps.now()) }));
    // The history is in: only a later change to the session is news for a catch-up.
    await this.noteSessionSeen(process, runtime);
    assert(runtime.sessionId === sessionId, 'importSession: the chat continues the session it opened');
    return ok({ imported: true });
  }

  /**
   * Brings `chat` up to date with its agent session when the session was continued outside Stacki (the Claude app, a
   * terminal): the turns added there join the transcript, and the agent's process holds the whole conversation again,
   * so the next reply hears it. Asked when a chat is shown; a message asks the same before it is sent (`prompt`).
   * Nothing waits for it and nothing it finds is an error: a chat that cannot catch up stays as it was.
   *
   * No tokens: the agent's session list and its replay (`session/load`) read the session's stored history, and
   * neither sends anything to the model.
   */
  async catchUp(root: string, chat: ChatId): Promise<void> {
    const record = this.deps.store.find(root, chat);
    if (record === undefined || record.sessionId === undefined || !this.trustedIndex(root).ok) {
      return;
    }
    const runtime = this.runtimeFor(root, record);
    // A running reply is writing the session itself; its end is the next moment to look.
    if (runtime.turn !== undefined) {
      return;
    }
    await this.catchUpOnce(runtime);
  }

  // One catch-up per chat at a time: a second asker waits for the one running.
  private catchUpOnce(runtime: ChatRuntime): Promise<void> {
    const running = runtime.catchingUp;
    if (running !== undefined) {
      return running;
    }
    const started = this.catchUpSession(runtime).finally(() => runtime.noteCatchingUp(undefined));
    runtime.noteCatchingUp(started);
    return started;
  }

  private async catchUpSession(runtime: ChatRuntime): Promise<void> {
    const record = this.deps.store.find(runtime.root, runtime.chat);
    const sessionId = record?.sessionId;
    if (record === undefined || sessionId === undefined) {
      return;
    }
    // Each step's time goes to the log, so a slow catch-up shows which step to make faster.
    const startedAt = this.deps.now();
    const started = await this.ensureProcess(runtime.agent, runtime.root);
    if (!started.ok) {
      return; // A message reports why the agent will not start; a look only stops.
    }
    const process = started.value;
    const ready = await process.ready;
    if (!ready.ok || !ready.value.list || !ready.value.loadSession) {
      return;
    }
    const readyAt = this.deps.now();
    const seen = record.sessionSeen?.sessionId === sessionId ? record.sessionSeen.updatedAt : undefined;
    const updatedAt = await this.sessionUpdatedAt(process, runtime.root, sessionId, seen);
    const listedAt = this.deps.now();
    if (updatedAt === undefined) {
      return;
    }
    if (seen !== undefined && updatedAt <= seen) {
      console.debug(`[ai] ${runtime.agent}: session unchanged: startMs=${readyAt - startedAt} listMs=${listedAt - readyAt}`);
      return;
    }
    if ((await this.releaseSession(process, runtime, ready.value)) === 'held') {
      return;
    }
    const closedAt = this.deps.now();
    const sieve = new ReplaySieve(heldTurns(this.deps.store.read(runtime.root, runtime.chat).events));
    const recorder = new ReplayRecorder({ newTurn: () => toTurnId(`t${randomBytes(8).toString('hex')}`), now: () => this.deps.now() });
    const params = { cwd: runtime.root, mcpServers: this.sessionMcpServers(process, ready.value), ...this.sessionMeta(runtime.agent, runtime.root), sessionId };
    runtime.startReplay({ kind: 'record', recorder, sieve });
    const loaded = await this.openSession(process, runtime, 'session/load', params, sessionId, AI_LIMITS.sessionLoadMsMax);
    runtime.endReplay();
    const loadedAt = this.deps.now();
    if (!loaded.ok) {
      // The turns kept before the failure are whole and stay; the turns still waiting for the replay's end are dropped,
      // since an unfinished replay cannot tell whether they are new. The next message resumes the session as usual.
      this.pump.flush();
      return;
    }
    this.emit(runtime, sieve.take(recorder.finish()));
    // The turns after a compaction wait for the end of the replay, which tells whether they are new (replaySieve.ts).
    const finished = sieve.finish();
    this.emit(runtime, finished.events);
    const added = finished.turns;
    this.pump.flush();
    console.debug(
      `[ai] ${runtime.agent}: caught up with the session, ${added} turn(s) added: startMs=${readyAt - startedAt} listMs=${listedAt - readyAt} ` +
        `closeMs=${closedAt - listedAt} loadMs=${loadedAt - closedAt} totalMs=${this.deps.now() - startedAt}`,
    );
    await this.askAgainWhenUnrestricted(process, runtime);
    // Turns made elsewhere are newer than a pick a message already used, so those follow the session; with none added,
    // the reload only made the agent forget what was picked. A pick no message has used yet is the newest choice of all.
    const picks = record.picks ?? [];
    await this.applySettings(process, runtime, added > 0 ? picks.filter((pick) => !pick.used) : picks);
    // The time listed before the load is the one to keep: loading a session leaves it as it was, and another listing
    // would only add a step to every catch-up.
    this.deps.store.update(runtime.root, runtime.chat, (current) => {
      if (current.sessionId !== sessionId) {
        return current;
      }
      const touched = added > 0 ? Math.max(current.updatedAt, this.deps.now()) : current.updatedAt;
      return {
        ...current,
        updatedAt: touched,
        sessionSeen: { sessionId, updatedAt },
        ...(current.picks === undefined ? {} : { picks: picksInStep(runtime.agent, current.picks, runtime.options) }),
      };
    });
    assert(runtime.sessionId === sessionId, 'catchUpSession: the chat holds its session again');
  }

  /**
   * The chat's session as this process holds it in memory knows nothing of what was added elsewhere, so it is closed
   * before the session is loaded again. `held` when it cannot be: the agent has no `session/close`, or the close failed.
   */
  private async releaseSession(process: AgentProcess, runtime: ChatRuntime, init: AcpInitialize): Promise<'released' | 'held'> {
    const sessionId = runtime.sessionId;
    if (sessionId === undefined || process.sessions.get(sessionId) !== runtime.chat) {
      return 'released';
    }
    if (!init.close) {
      return 'held';
    }
    runtime.unbind();
    process.sessions.delete(sessionId);
    const closed = await process.connection.request('session/close', { sessionId }, AI_LIMITS.requestMsMax);
    return closed.ok ? 'released' : 'held';
  }

  /**
   * The session's last change as the agent lists it for the project, or undefined when it is not listed. The Claude
   * adapter lists the newest first, so the search ends at a page whose oldest session is older than `seen`: the one
   * sought would be above it had it changed.
   */
  private async sessionUpdatedAt(process: AgentProcess, root: string, sessionId: string, seen: number | undefined): Promise<number | undefined> {
    let cursor: string | undefined = undefined;
    for (let page = 0; page < AI_LIMITS.sessionListPagesMax; page++) {
      const answer = await process.connection.request('session/list', { cwd: root, ...(cursor === undefined ? {} : { cursor }) }, AI_LIMITS.requestMsMax);
      if (!answer.ok) {
        return undefined;
      }
      const listed = parseSessionListResult(answer.value);
      if (!listed.ok) {
        return undefined;
      }
      const found = listed.value.sessions.find((session) => session.sessionId === sessionId);
      if (found !== undefined) {
        return found.updatedAtMs;
      }
      const oldest = listed.value.sessions.at(-1)?.updatedAtMs;
      if (seen !== undefined && oldest !== undefined && oldest < seen) {
        return undefined;
      }
      cursor = listed.value.nextCursor;
      if (cursor === undefined) {
        return undefined;
      }
    }
    return undefined;
  }

  /** After Stacki itself wrote to the session (a reply, an import, a catch-up), its new time is no news: it is the chat's mark. */
  private async noteSessionSeen(process: AgentProcess, runtime: ChatRuntime): Promise<void> {
    const sessionId = runtime.sessionId;
    const ready = await process.ready;
    if (sessionId === undefined || !ready.ok || !ready.value.list || !ready.value.loadSession) {
      return;
    }
    const updatedAt = await this.sessionUpdatedAt(process, runtime.root, sessionId, undefined);
    if (updatedAt === undefined) {
      return;
    }
    this.deps.store.update(runtime.root, runtime.chat, (current) =>
      current.sessionId === sessionId ? { ...current, sessionSeen: { sessionId, updatedAt } } : current,
    );
  }

  // A session that was left unrestricted (opened from outside, or switched there elsewhere) asks again in Stacki:
  // full access is never carried in silently.
  private async askAgainWhenUnrestricted(process: AgentProcess, runtime: ChatRuntime): Promise<void> {
    const mode = runtime.options.find((option) => option.category === 'mode' || option.id === 'mode');
    if (mode !== undefined && isDangerousMode(runtime.agent, mode.currentValue)) {
      await this.applyAskMode(process, runtime);
    }
  }

  acknowledge(chars: number): void {
    this.pump.acknowledge(chars);
  }

  /** Stops every agent: the project closed, or the app is quitting. */
  stopAll(): void {
    this.stops += 1;
    this.permissions.cancel(undefined);
    this.elicitations.cancelChat(undefined);
    this.pump.flush();
    this.releaseWarm();
    for (const process of [...this.processes.values()]) {
      this.stop(process);
    }
    for (const runtime of this.chats.values()) {
      this.leaveParallel(runtime);
    }
    this.chats.clear();
    this.pictures.dropAll();
    assert(this.processes.size === 0, 'stopAll: no agent is left running');
  }

  // -------------------------------------------------------------------------
  // Processes and sessions
  // -------------------------------------------------------------------------

  // The checks every message to a chat begins with: allowed here, still exists, not full. Trust is remembered
  // when Settings does not ask first (opening the panel counts as yes).
  private openChat(root: string, chat: ChatId): Result<{ readonly record: ChatRecord; readonly runtime: ChatRuntime }, AiFailure> {
    const trusted = this.trustedIndex(root);
    if (!trusted.ok) {
      return trusted;
    }
    const record = trusted.value.chats.find((candidate) => candidate.id === chat);
    if (record === undefined) {
      return err({ code: 'chat-missing', ...described('ai.error.chatMissing') });
    }
    if (this.deps.store.read(root, chat).full) {
      return err({ code: 'read-only', ...described('ai.error.chatFull') });
    }
    return ok({ record, runtime: this.runtimeFor(root, record) });
  }

  // The project's chat index, once agents may work in it: nothing starts an agent before that.
  private trustedIndex(root: string): Result<ChatIndex, AiFailure> {
    if (!this.deps.store.readIndex(root).trusted && this.deps.askBeforeTrust?.() !== true) {
      this.deps.store.trust(root);
    }
    const index = this.deps.store.readIndex(root);
    if (!index.trusted) {
      return err({ code: 'not-trusted', ...described('ai.error.notTrusted') });
    }
    return ok(index);
  }

  // What a message of this chat keeps of each image it was sent with.
  private pictureCopies(runtime: { readonly root: string; readonly chat: ChatId }): PictureCopies {
    return { thumbnail: this.deps.thumbnail, keep: (image) => this.deps.store.saveImage(runtime.root, runtime.chat, image) };
  }

  // The blocks of a message for this agent: what it accepts (embedded files) and advertises (slash commands) decide them.
  private async promptOf(
    process: AgentProcess,
    runtime: ChatRuntime,
    content: {
      readonly text: string;
      readonly attachments: readonly PromptAttachment[];
      readonly parts: readonly PromptPart[] | undefined;
      readonly pins?: PinBrief | undefined;
    },
  ): Promise<Result<BuiltPrompt, AiFailure>> {
    const ready = await process.ready;
    if (!ready.ok) {
      return ready;
    }
    // Pins that run each in a subagent need their pictures as files: a subagent never sees the message's images.
    let pinPictures: PinPictureFiles | undefined;
    if (content.pins?.mode === 'subagents') {
      const kept = this.pictures.keep(runtime.root, runtime.chat, content.pins, content.attachments);
      if (!kept.ok) {
        return kept;
      }
      pinPictures = kept.value;
    }
    return buildPrompt(
      {
        root: runtime.root,
        home: (this.deps.home ?? os.homedir)(),
        agent: runtime.agent,
        embeddedContext: ready.value.embeddedContext,
        commands: runtime.commands,
        read: (file) => this.deps.files.read(file),
      },
      { ...content, ...(pinPictures === undefined ? {} : { pinPictures }) },
    );
  }

  // The settings of a session: for Claude, the subscription ones and reading this project's pin pictures without asking.
  /**
   * The servers a session is given: the project's `.mcp.json`, for an agent that takes them from the client
   * (agentRegistry.ts, `sessionMcpServers`); none for one that reads its own configuration. A server that cannot be
   * sent (a secret with no value, a remote kind the agent does not take) is left out, and the log names it.
   */
  private sessionMcpServers(process: AgentProcess, init: AcpInitialize): readonly AcpMcpServer[] {
    const launch = agentLaunch(process.agent);
    if (launch.kind === 'adapter' || !launch.spec.sessionMcpServers || this.deps.projectMcpServers === undefined) {
      return [];
    }
    const plan = acpMcpServers(this.deps.projectMcpServers(process.root), process.environment, init.mcp);
    for (const skipped of plan.skipped) {
      console.warn(`[ai] ${process.agent}: the MCP server "${skipped.name}" was not given to the session (${skipped.reason})`);
    }
    return plan.servers;
  }

  private sessionMeta(agent: AgentId, root: string): ReturnType<typeof claudeSessionMeta> {
    return claudeSessionMeta(agent, agent === 'claude' ? [this.pictures.readRule(root)] : [], this.billing());
  }

  private billing(): ClaudeBilling {
    return this.deps.claudeBilling?.() ?? SUBSCRIPTION_BILLING;
  }

  // A turn's end removes the pictures its pins had, unless a pin asked the person something: the answer may start
  // that pin again, which opens the same files.
  private releasePinPictures(runtime: ChatRuntime, turn: TurnId): void {
    const said = this.deps.store
      .read(runtime.root, runtime.chat)
      .events.flatMap((event) => (event.kind === 'text' && event.turn === turn ? [event.text] : []))
      .join('\n');
    if (pinQuestionsOf(said).length === 0) {
      this.pictures.drop(runtime.root, runtime.chat);
    }
  }

  /** The Settings toggle as it stands now. Asked once per turn, when it begins: the ledger keeps the answer on the turn. */
  private trackingMode(): TrackingMode {
    const enabled = this.deps.trackChanges === undefined ? true : this.deps.trackChanges();
    return enabled ? 'on' : 'off';
  }

  private async startTurn(runtime: ChatRuntime, record: ChatRecord): Promise<Result<AgentProcess, AiFailure>> {
    return this.startTurnlessSession(runtime, record);
  }

  private async startTurnlessSession(runtime: ChatRuntime, record: ChatRecord): Promise<Result<AgentProcess, AiFailure>> {
    const process = await this.ensureProcess(runtime.agent, runtime.root);
    if (!process.ok) {
      return process;
    }
    const session = await this.ensureSession(process.value, runtime, record);
    return session.ok ? ok(process.value) : session;
  }

  private async ensureProcess(agent: AgentId, root: string): Promise<Result<AgentProcess, AiFailure>> {
    // Waited for first, so everything from "is one running?" to registering the new one stays in one step.
    const stops = this.stops;
    const present = this.cliPath(agent);
    if (present !== undefined && this.runnable(present) === undefined) {
      // Before the sign-in is asked for: a CLI that cannot start cannot answer, and would read as signed out.
      return err({ code: 'missing-cli', ...described('ai.error.cliIncomplete', { agent: AGENTS[agent].label }) });
    }
    const permit = this.deps.permit === undefined ? 'allowed' : await this.deps.permit(agent);
    if (permit !== 'allowed') {
      return err(
        permit === 'sign-in'
          ? { code: 'sign-in', ...described('ai.error.signIn', { agent: AGENTS[agent].label }) }
          : { code: 'agent-failed', ...described('ai.error.signInUnchecked', { agent: AGENTS[agent].label }) },
      );
    }
    const agentEnvironment = this.deps.agentEnvironment === undefined ? this.deps.environment() : await this.deps.agentEnvironment(agent);
    if (this.stops !== stops) {
      // The project closed or the app is quitting while the first read of the shell's settings was under way.
      return err({ code: 'agent-failed', ...described('ai.error.stopped', { agent: AGENTS[agent].label, detail: '.' }) });
    }
    const key = processKey(agent, root);
    const crashed = this.crashes.get(key);
    if (!this.processes.has(key) && crashed !== undefined && crashed.count > 0 && crashed.count <= AI_LIMITS.restartsMax) {
      // Waited out before the look below, so replies starting together after a crash still share one new process.
      await delay(AI_LIMITS.restartDelayMsMin * 2 ** (crashed.count - 1));
    }
    const found = this.cliPath(agent);
    let running = this.processes.get(key);
    // An update can put the CLI in a new file (the native installer does) or change it where it is (npm does), while a
    // running adapter still starts the old one, or already runs it (Codex's stays up). It is replaced as soon as it is
    // idle; a chat on it resumes in the new one.
    if (running !== undefined && found !== undefined && running.cli !== this.cliIdentity(agent) && !this.isBusy(running)) {
      this.stop(running);
      running = undefined;
    }
    if (running !== undefined) {
      const ready = await running.ready;
      return ready.ok ? ok(running) : ready;
    }
    const cli = found;
    if (cli === undefined) {
      return err({ code: 'missing-cli', ...described('ai.error.missingCli', { agent: AGENTS[agent].label }) });
    }
    // A native agent's entry is its CLI; an adapter agent's is the installed adapter.
    const entry = agentLaunch(agent).kind === 'native' ? cli : this.entry(agent);
    if (entry === undefined) {
      return err({ code: 'not-installed', ...described('ai.error.installFirst', { agent: AGENTS[agent].label }) });
    }
    const crashes = this.crashes.get(key);
    if (crashes !== undefined && crashes.count > AI_LIMITS.restartsMax) {
      return err({ code: 'agent-failed', message: crashes.lastMessage });
    }
    if (this.processes.size >= AI_LIMITS.processesMax) {
      this.stopIdlest();
    }
    const process = this.spawnProcess({ agent, root, entry, cli, agentEnvironment });
    this.processes.set(key, process);
    assert(this.processes.size <= AI_LIMITS.processesMax, 'ensureProcess: adapter processes are bounded');
    this.crowdIdleTimers();
    const ready = await process.ready;
    if (!ready.ok) {
      this.stop(process);
      return ready;
    }
    return ok(process);
  }

  private spawnProcess({
    agent,
    root,
    entry,
    cli,
    agentEnvironment,
  }: {
    readonly agent: AgentId;
    readonly root: string;
    readonly entry: string;
    readonly cli: string;
    readonly agentEnvironment: Readonly<Record<string, string | undefined>>;
  }): AgentProcess {
    const launch = agentLaunch(agent);
    const shell = pinsEnvironment(agent, claudeBillingEnvironment(agent, claudeSubscriptionEnvironment(agent, agentEnvironment), this.billing()));
    const spawnedAt = this.deps.now();
    let child: ChildProcess;
    if (launch.kind === 'adapter') {
      const runnable = this.runnable(cli) ?? { file: cli };
      const environment = {
        ...adapterEnvironment(this.withNode(shell, runnable), launch.spec.cliVariable, runnable.file),
        ...autoCompactEnvironment(agent, this.deps.autoCompactPercent?.()),
      };
      child = (this.deps.spawnAdapter ?? spawnAdapter)(entry, root, environment);
    } else {
      assert(entry === cli, 'spawnProcess: a native agent runs the CLI that was found');
      const environment = withInstructionFiles(agent, agentProcessEnvironment(shell), this.deps.userData);
      child = (this.deps.spawnNative ?? spawnNativeAgent)({ command: cli, args: launch.spec.args }, root, environment);
    }
    let spawnMs: number | undefined;
    child.once('spawn', () => {
      spawnMs = this.deps.now() - spawnedAt;
    });
    assert(child.stdout !== null, 'spawnProcess: the adapter has a stdout pipe');
    assert(child.stdin !== null, 'spawnProcess: the adapter has a stdin pipe');
    const sessions = new Map<string, ChatId>();
    let process: AgentProcess | undefined;
    const connection = new AcpConnection(
      { input: child.stdout, output: child.stdin },
      {
        onRequest: (method, params, id) => (process === undefined ? Promise.resolve(METHOD_NOT_FOUND) : this.handleRequest(process, method, params, id)),
        onNotification: (method, params) => {
          if (process !== undefined) {
            this.handleNotification(process, method, params);
          }
        },
        onProtocolError: (message) => console.warn(`[ai] ${agent}: ${message}`),
        onClose: () => {
          if (process !== undefined) {
            this.handleExit(process);
          }
        },
      },
    );
    const initializeAt = this.deps.now();
    const ready = connection
      .request(
        'initialize',
        {
          protocolVersion: ACP_PROTOCOL_VERSION,
          clientCapabilities:
            agent === 'opencode'
              ? { ...CLIENT_CAPABILITIES, _meta: { ...CLIENT_CAPABILITIES._meta, 'opencode/child-session-updates': true } }
              : agent === 'codex'
                ? { ...CLIENT_CAPABILITIES, elicitation: { form: {} } }
                : CLIENT_CAPABILITIES,
          // i18n-ignore: the client name sent to the agent, a brand.
          clientInfo: { name: 'stacki', title: 'Stacki', version: this.deps.version },
        },
        AI_LIMITS.requestMsMax,
      )
      .then((answer): Result<AcpInitialize, AiFailure> => {
        if (!answer.ok) {
          return err(failureOf(answer.error, agent, process?.stderr));
        }
        const parsed = parseInitializeResult(answer.value);
        if (!parsed.ok) {
          return err({ code: 'agent-failed', ...described('ai.error.misunderstood', { agent: AGENTS[agent].label }) });
        }
        if (parsed.value.protocolVersion !== ACP_PROTOCOL_VERSION) {
          return err({
            code: 'agent-failed',
            ...described('ai.error.protocol', { agent: AGENTS[agent].label, theirs: parsed.value.protocolVersion, ours: ACP_PROTOCOL_VERSION }),
          });
        }
        if (process !== undefined) {
          // Durations only, so the line can be shared: how long the process took to appear, and to answer `initialize`.
          const timing = { spawnMs, initializeMs: this.deps.now() - initializeAt };
          this.timings.noteProcess(process, timing);
          console.debug(`[ai] process: spawnMs=${timing.spawnMs ?? 'none'} initializeMs=${timing.initializeMs}`);
        }
        return ok(parsed.value);
      });
    process = new AgentProcess({ agent, root, cli: this.cliIdentity(agent), environment: agentProcessEnvironment(shell) }, child, connection, ready, sessions);
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      if (process !== undefined) {
        process.noteStderr(chunk);
      }
    });
    child.on('error', () => connection.close());
    child.on('exit', () => connection.close());
    return process;
  }

  private async ensureSession(process: AgentProcess, runtime: ChatRuntime, record: ChatRecord): Promise<Result<AcpSession | undefined, AiFailure>> {
    if (runtime.sessionId !== undefined && process.sessions.get(runtime.sessionId) === runtime.chat) {
      return ok(undefined);
    }
    await runtime.closing;
    const ready = await process.ready;
    if (!ready.ok) {
      return ready;
    }
    const init = ready.value;
    const stored = record.sessionId;
    const base = { cwd: runtime.root, mcpServers: this.sessionMcpServers(process, init), ...this.sessionMeta(runtime.agent, runtime.root) };
    if (stored !== undefined && init.resumeSession) {
      const resumedAt = this.deps.now();
      const resumed = await this.openSession(process, runtime, 'session/resume', { ...base, sessionId: stored }, stored);
      if (resumed.ok) {
        this.timings.noteSession(runtime.chat, process, 'resumed', this.deps.now() - resumedAt);
        await this.applySettings(process, runtime, record.picks ?? []);
        return resumed;
      }
    }
    if (stored !== undefined && init.loadSession) {
      const loadedAt = this.deps.now();
      runtime.startReplay({ kind: 'ignore' });
      const loaded = await this.openSession(process, runtime, 'session/load', { ...base, sessionId: stored }, stored);
      runtime.endReplay();
      if (loaded.ok) {
        this.timings.noteSession(runtime.chat, process, 'resumed', this.deps.now() - loadedAt);
        await this.applySettings(process, runtime, record.picks ?? []);
        return loaded;
      }
    }
    if (stored === undefined && record.forkOf !== undefined) {
      const forkedAt = this.deps.now();
      const forked = await this.forkSession(process, runtime, { record, init, base });
      if (forked !== undefined) {
        if (forked.ok) {
          this.timings.noteSession(runtime.chat, process, 'cold', this.deps.now() - forkedAt);
        }
        return forked;
      }
    }
    // A brand-new chat adopts the empty session an agent started early, when there is one for this very agent and
    // project; it is bound exactly as `session/new` would have bound it. Anything else (a chat that had a session, a
    // fork) starts its own.
    const parked = stored === undefined && record.forkOf === undefined ? await this.takeWarm(process, runtime) : undefined;
    const createdAt = this.deps.now();
    const created = parked === undefined ? await this.openSession(process, runtime, 'session/new', base, undefined) : this.adoptWarm(process, runtime, parked);
    if (!created.ok) {
      return created;
    }
    this.timings.noteSession(
      runtime.chat,
      process,
      parked === undefined ? 'cold' : 'prewarmed',
      parked === undefined ? this.deps.now() - createdAt : parked.sessionNewMs,
    );
    if (stored !== undefined) {
      this.emit(runtime, [
        {
          kind: 'notice',
          severity: 'warning',
          ...noticeText('ai.notice.cannotContinue', { agent: AGENTS[runtime.agent].label }),
        },
      ]);
    }
    // A new session starts from what the person used last, else from the agent's own defaults (the person's
    // own Claude `defaultMode` included). Nothing forces the asking mode here any more. A chat that lost its session
    // keeps what was picked in it.
    const startsWith = overlaySettings(record.settings, this.rememberedSettings()[runtime.agent]);
    await this.applySettings(process, runtime, overlaySettings(startsWith, record.picks ?? []));
    return created;
  }

  /**
   * A forked chat continues its original's agent session: `session/fork` from the original's session id.
   * Undefined when it cannot (the agent has no fork, the original never had a session, the fork failed),
   * after saying so in the transcript, so the caller starts a fresh session instead. A sign-in failure is
   * returned as the failure it is: a fresh session would only fail the same way.
   */
  private async forkSession(
    process: AgentProcess,
    runtime: ChatRuntime,
    context: { readonly record: ChatRecord; readonly init: AcpInitialize; readonly base: Readonly<Record<string, unknown>> },
  ): Promise<Result<AcpSession, AiFailure> | undefined> {
    const { record, init, base } = context;
    const source = record.forkOf === undefined ? undefined : this.deps.store.find(runtime.root, record.forkOf)?.sessionId;
    const label = AGENTS[runtime.agent].label;
    if (source === undefined || !init.fork) {
      this.emit(runtime, [{ kind: 'notice', severity: 'warning', ...noticeText('ai.notice.cannotFork', { agent: label }) }]);
      return undefined;
    }
    const forked = await this.openSession(process, runtime, 'session/fork', { ...base, sessionId: source }, undefined);
    if (!forked.ok) {
      if (forked.error.code === 'sign-in') {
        return forked;
      }
      this.emit(runtime, [{ kind: 'notice', severity: 'warning', ...noticeText('ai.notice.forkFailed', { agent: label }) }]);
      return undefined;
    }
    // A fork continues the original's mode; one that left the original unrestricted starts asking again.
    const mode = runtime.options.find((option) => option.category === 'mode' || option.id === 'mode');
    if (mode !== undefined && isDangerousMode(runtime.agent, mode.currentValue)) {
      await this.applyAskMode(process, runtime);
    }
    // The original's own picks come last: its first settings are older than a model switched to since.
    const wanted = overlaySettings(record.settings, record.picks ?? []);
    await this.applySettings(process, runtime, withoutDangerousModes(runtime.agent, wanted, runtime.options));
    assert(runtime.sessionId === forked.value.sessionId, 'forkSession: the chat is bound to the forked session');
    return forked;
  }

  private async openSession(
    process: AgentProcess,
    runtime: ChatRuntime,
    method: string,
    params: Readonly<Record<string, unknown>>,
    sessionId: string | undefined,
    timeoutMs: number = AI_LIMITS.requestMsMax,
  ): Promise<Result<AcpSession, AiFailure>> {
    // Map first: a load replays its history as updates before it answers.
    if (sessionId !== undefined) {
      process.sessions.set(sessionId, runtime.chat);
    }
    const answer = await process.connection.request(method, params, timeoutMs);
    if (!answer.ok) {
      if (sessionId !== undefined) {
        process.sessions.delete(sessionId);
      }
      return err(this.noteFailure(failureOf(answer.error, runtime.agent, process.stderr), runtime));
    }
    const session = parseSessionResult(answer.value, sessionId);
    if (!session.ok) {
      return err({ code: 'agent-failed', ...described('ai.error.misunderstood', { agent: AGENTS[runtime.agent].label }) });
    }
    return ok(this.bindSession(process, runtime, session.value, method === 'session/new' ? 'defaults' : 'change'));
  }

  /** Binds an opened session to its chat. Shared by every way a session comes to a chat, an adopted pre-warmed one included, so they cannot differ. */
  private bindSession(process: AgentProcess, runtime: ChatRuntime, session: AcpSession, source: OptionsSource): AcpSession {
    this.signIn.delete(runtime.agent);
    process.sessions.set(session.sessionId, runtime.chat);
    const settings = sessionSettings(session);
    runtime.bind(session.sessionId, { mode: settings.legacyModes ? 'session' : 'option', model: settings.legacyModels ? 'session' : 'option' });
    this.deps.store.update(runtime.root, runtime.chat, (current) => ({ ...current, sessionId: session.sessionId }));
    if (settings.options.length > 0) {
      // Only a brand-new session reports the agent's own defaults; a resumed one reports that chat's values.
      this.updateOptions(runtime, settings.options, source);
    }
    assert(process.sessions.get(session.sessionId) === runtime.chat, 'bindSession: the session is mapped to its chat');
    assert(runtime.sessionId === session.sessionId, 'bindSession: the chat is bound to the session');
    return session;
  }

  // A fork whose original ran unrestricted asks again: full access is never carried into a new conversation silently.
  private async applyAskMode(process: AgentProcess, runtime: ChatRuntime): Promise<void> {
    const ask = askModeOf(runtime.agent);
    const mode = runtime.options.find((option) => option.category === 'mode' || option.id === 'mode');
    if (mode === undefined || mode.currentValue === ask || !mode.choices.some((choice) => choice.value === ask)) {
      return;
    }
    const answer = await this.changeSetting(process, runtime, mode.id, ask);
    if (answer.ok) {
      this.updateOptions(runtime, withValue(runtime.options, mode.id, ask));
    }
  }

  // A setting is a config option, except the modes of an agent that offers them as session modes only.
  private changeSetting(process: AgentProcess, runtime: ChatRuntime, option: string, value: string): Promise<Result<unknown, AcpRequestFailure>> {
    if (runtime.modeStyle === 'session' && option === 'mode') {
      return process.connection.request('session/set_mode', { sessionId: runtime.sessionId, modeId: value }, AI_LIMITS.requestMsMax);
    }
    if (runtime.modelStyle === 'session' && option === LEGACY_MODEL_OPTION) {
      return process.connection.request('session/set_model', { sessionId: runtime.sessionId, modelId: value }, AI_LIMITS.requestMsMax);
    }
    return process.connection.request('session/set_config_option', { sessionId: runtime.sessionId, configId: option, value }, AI_LIMITS.requestMsMax);
  }

  private async runTurn(process: AgentProcess, runtime: ChatRuntime, turn: TurnId, prompt: readonly unknown[], purpose: TurnPurpose): Promise<void> {
    this.holdAwake(process);
    const answer = await process.connection.request('session/prompt', { sessionId: runtime.sessionId, prompt }, AI_LIMITS.turnMsMax);
    let stop: TurnStop = 'error';
    let message: string | undefined;
    if (answer.ok) {
      const parsed = parsePromptResult(answer.value);
      stop = parsed.ok ? parsed.value.stopReason : 'end_turn';
      this.crashes.delete(processKey(runtime.agent, runtime.root));
    } else {
      if (answer.error.kind === 'timeout' && runtime.sessionId !== undefined) {
        process.connection.notify('session/cancel', { sessionId: runtime.sessionId });
      }
      const failure = this.noteFailure(failureOf(answer.error, runtime.agent, process.stderr), runtime);
      message = failure.message;
      // An auth failure ends the turn as its own stop, so the transcript can show one sign-in card instead of an error.
      stop = failure.code === 'sign-in' ? 'sign-in' : 'error';
    }
    this.permissions.cancel(runtime.chat);
    this.elicitations.cancelChat(runtime.chat);
    const events: ChatEvent[] = [];
    // A compaction has an end whatever happened: a row left "in progress" under a finished turn would spin forever.
    const at = this.deps.now();
    events.push(...this.closeCompactions(runtime, { turn, stop, purpose, at }));
    if (purpose === 'message') {
      const changes = await runtime.ledger.finish(turn);
      this.leaveParallel(runtime);
      // Durations and the mode only: no prompt text, no file paths, so the log can be shared.
      console.debug(
        `[ai] turn ledger: tracking=${changes.tracking} snapshotBeforeMs=${changes.snapshotBeforeMs ?? 'none'} snapshotAfterMs=${changes.snapshotAfterMs ?? 'none'}`,
      );
      if (changes.entries.length > 0) {
        this.deps.store.writeReviews(runtime.root, runtime.chat, serializeLedger(runtime.ledger.stored()));
        events.push({ kind: 'changes', turn, files: ChangeLedger.changesOf(changes) });
      } else if (changes.edited && changes.tracking === 'off') {
        events.push({ kind: 'changes-untracked', turn, reason: 'off' });
      } else if (changes.edited && changes.tracking === 'unavailable') {
        events.push({ kind: 'changes-untracked', turn, reason: 'unavailable' });
      }
    }
    if (purpose === 'message') {
      events.push(...(await this.branchChangeEvents(runtime)));
    }
    events.push({ kind: 'turn-end', turn, stop, message, at: this.deps.now() });
    // The record first: the renderer clears `unread` when it sees the turn end, and must clear what is already set.
    const context = runtime.takeContext();
    this.deps.store.update(runtime.root, runtime.chat, (current) => ({
      ...current,
      updatedAt: Math.max(current.createdAt, this.deps.now()),
      unread: current.unread || endsUnread(stop),
      context: context ?? current.context,
      ...(current.picks === undefined ? {} : { picks: picksAfterReply(runtime, current.picks, stop) }),
    }));
    this.emit(runtime, events);
    this.pump.flush();
    if (purpose === 'message') {
      this.releasePinPictures(runtime, turn);
    }
    runtime.release();
    // The reply wrote to the session: that change is Stacki's own, not one a catch-up should load again for.
    void this.noteSessionSeen(process, runtime);
    this.closeFinishedPinSession(process, runtime);
    this.releaseAwake(process);
  }

  /**
   * Lets go of the session of a chat made for pins once its reply ends. Why: every open Claude session keeps a CLI
   * process of its own (about 200 MB, measured with the shipped adapter), and sends made while another reply runs
   * each get a chat. A later message to the chat resumes the session, so only an adapter that can do both is asked.
   * Left open while a command it started in the background is still running.
   */
  private closeFinishedPinSession(process: AgentProcess, runtime: ChatRuntime): void {
    const sessionId = runtime.sessionId;
    if (runtime.pinsOnly !== true || sessionId === undefined || process.stopping || runtime.hasBackground()) {
      return;
    }
    const closing = process.ready.then((ready) => {
      // A message that arrived meanwhile has the session: it stays.
      if (!ready.ok || !ready.value.close || !ready.value.resumeSession || runtime.turn !== undefined || process.stopping) {
        return undefined;
      }
      runtime.unbind();
      process.sessions.delete(sessionId);
      return process.connection.request('session/close', { sessionId }, AI_LIMITS.requestMsMax);
    });
    runtime.noteClosing(closing);
  }

  /** The branch now, or undefined when none is known. A slow or failing git is no branch: it must never hold a turn's end. */
  private async readBranch(root: string): Promise<string | undefined> {
    const read = this.deps.currentBranch;
    if (read === undefined) {
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), BRANCH_READ_MS_MAX);
      timer.unref();
    });
    try {
      const branch = await Promise.race([read(root).catch(() => undefined), late]);
      return branch === undefined || branch.length === 0 ? undefined : branch;
    } finally {
      clearTimeout(timer);
    }
  }

  /** A notice when the branch differs from where the turn began: publishing sends the current branch, so the person must hear of a change. */
  private async branchChangeEvents(runtime: ChatRuntime): Promise<readonly ChatEvent[]> {
    const before = runtime.takeBranchAtStart();
    if (before === undefined) {
      return [];
    }
    const after = await this.readBranch(runtime.root);
    if (after === undefined || after === before) {
      return [];
    }
    // `rev-parse --abbrev-ref` prints HEAD when no branch is checked out.
    const notice = after === 'HEAD' ? noticeText('git.branch.aiDetached') : noticeText('git.branch.aiChanged', { name: after });
    return [{ kind: 'notice', severity: 'warning', ...notice }];
  }

  // The rows that close compactions the turn left open. The compaction turn that saw no signal at all (an
  // adapter that reports none) still answers the person's click with one row.
  private closeCompactions(
    runtime: ChatRuntime,
    ending: { readonly turn: TurnId; readonly stop: TurnStop; readonly purpose: TurnPurpose; readonly at: number },
  ): readonly ChatEvent[] {
    const { turn, stop, purpose, at } = ending;
    const status: CompactionStatus = stop === 'end_turn' ? 'completed' : stop === 'cancelled' ? 'cancelled' : 'failed';
    const events: ChatEvent[] = [];
    for (const id of runtime.openCompactions()) {
      if (runtime.noteCompaction(id, status)) {
        events.push({ kind: 'compaction', turn, id, status, at });
      }
    }
    if (purpose === 'compaction' && runtime.compactionSignals === 0) {
      events.push({ kind: 'compaction', turn, id: `compact-${turn}`, status, at });
    }
    return events;
  }

  // Hands the ledger what a tool call names, and whether the call changes files (an untracked turn only needs that
  // much). A call that changes files is told to the replies running beside this one before the ledger reads them.
  private noteCall(runtime: ChatRuntime, call: AcpToolCall): void {
    const writing = writesFiles(call);
    if (writing) {
      remember(runtime.writingCalls, call.id, TOOL_CALLS_TRACKED_MAX);
    }
    for (const file of toolPaths(call)) {
      if (writing || runtime.writingCalls.has(call.id)) {
        this.noteWrite(runtime, file);
      }
      runtime.ledger.noteTouch(file);
    }
    if (writing) {
      runtime.ledger.noteEdit();
    }
  }

  private noteWrite(runtime: ChatRuntime, file: string): void {
    const relative = runtime.ledger.pathOf(file);
    if (runtime.writes !== undefined && relative !== undefined) {
      this.parallel.wrote(runtime.writes, relative);
    }
  }

  private leaveParallel(runtime: ChatRuntime): void {
    const writes = runtime.takeWrites();
    if (writes !== undefined) {
      this.parallel.leave(writes);
    }
  }

  // What Claude's session says about who pays. A stopped turn is cancelled the way "Stop agent" cancels it.
  private watchBilling(process: AgentProcess, params: unknown): void {
    const watch = this.deps.sessionSignal;
    const parsed = parseClaudeSessionSignal(params);
    if (process.agent !== 'claude' || watch === undefined || parsed === undefined) {
      return;
    }
    void watch(process.agent, parsed.signal).then((verdict) => {
      if (verdict !== 'stop') {
        return;
      }
      const runtime = this.runtimeOfSession(process, parsed.sessionId);
      if (runtime !== undefined) {
        this.permissions.cancel(runtime.chat);
      }
      process.connection.notify('session/cancel', { sessionId: parsed.sessionId });
    });
  }

  private handleNotification(process: AgentProcess, method: string, params: unknown): void {
    if (method === '$/cancel_request') {
      this.elicitations.cancelRequest(process.connection, toRecord(params)?.['requestId']);
      return;
    }
    if (method === CLAUDE_RAW_MESSAGE_METHOD) {
      this.watchBilling(process, params);
      return;
    }
    if (method === 'opencode/session/child_update') {
      this.handleChildSessionUpdate(process, params);
      return;
    }
    if (method !== 'session/update') {
      return; // Auth status and other extensions: the turn's own answer says what matters.
    }
    const parsed = parseSessionNotification(params);
    if (!parsed.ok) {
      console.warn(`[ai] ${process.agent}: a session update was refused: ${parsed.error.message}`);
      return;
    }
    const chat = process.sessions.get(parsed.value.sessionId);
    const runtime = chat === undefined ? undefined : this.chats.get(chat);
    if (chat === undefined && parsed.value.update.kind === 'commands') {
      // An empty session an agent started early still announces its slash commands; the chat that adopts it needs them.
      this.slot.noteCommands(
        parsed.value.sessionId,
        parsed.value.update.commands.map((command) => command.name),
      );
    }
    if (runtime === undefined || runtime.replay.kind === 'ignore') {
      return;
    }
    const update = parsed.value.update;
    const childSession =
      update.kind === 'message'
        ? update.childSession
        : update.kind === 'tool-call' || update.kind === 'tool-call-update'
          ? update.call.childSession
          : undefined;
    if (childSession !== undefined) {
      runtime.childSessions.add(childSession.id);
    }
    if (runtime.replay.kind === 'record') {
      this.recordReplayed(runtime, runtime.replay, update);
      return;
    }
    if (update.kind === 'message' && update.role !== 'user') {
      const line = this.timings.noteFirstToken(runtime.chat, this.deps.now());
      if (line !== undefined) {
        console.debug(`[ai] ${line}`);
      }
    }
    if (update.kind === 'tool-call' || update.kind === 'tool-call-update') {
      this.noteCall(runtime, update.call);
    }
    if (update.kind === 'commands') {
      runtime.noteCommands(update.commands.map((command) => command.name));
    }
    if (update.kind === 'config') {
      const incoming = update.options.map(chatOption);
      this.updateOptions(runtime, keepLegacyOptions(runtime, runtime.options, incoming));
      return;
    }
    if (update.kind === 'mode') {
      const mode = runtime.options.find((option) => option.category === 'mode' || option.id === 'mode');
      if (mode !== undefined) {
        this.updateOptions(runtime, withValue(runtime.options, mode.id, update.modeId));
      }
      return;
    }
    if (update.kind === 'info' && update.title !== undefined) {
      this.applyAgentTitle(runtime, update.title);
      return;
    }
    // A background command finishes after its turn did: its update still belongs to the turn that started it.
    // A child's own update after the prompt ended still belongs to the turn that started the child. Anything
    // else the orchestrator says while no prompt is open is a wake: it gets a turn of its own (ensureWakeTurn),
    // so its words are kept and drawn as work in progress instead of being dropped for having no turn.
    const owner = update.kind === 'tool-call' || update.kind === 'tool-call-update' ? runtime.backgroundTurn(update.call.id) : undefined;
    // A fresh user-role chunk on the root session while a wake runs is the agent's next background notice
    // (a child finished again): the previous wake episode is over by construction, so end it here instead
    // of merging two episodes into one turn. The notice's own words still drop (they are not the person's),
    // and the next content chunk starts the new wake.
    const rotatedWake =
      runtime.turn === undefined && runtime.wakeTurn !== undefined && update.kind === 'message' && update.role === 'user' && childSession === undefined;
    if (rotatedWake) {
      this.endWakeTurn(runtime, 'end_turn');
    }
    const turn =
      owner ??
      runtime.turn ??
      (childSession !== undefined ? this.lastChildTurn(runtime, childSession.id) : undefined) ??
      (wakesOrchestrator(update) && !rotatedWake ? this.ensureWakeTurn(runtime, wakeActivityOf(update)) : undefined);
    if (turn !== undefined && turn === runtime.wakeTurn && (update.kind === 'tool-call' || update.kind === 'tool-call-update')) {
      runtime.noteWakeCall(update.call.id, update.call.status);
    }
    const events = eventsForUpdate(update, turn, { at: this.deps.now(), compactions: runtime.compactionCalls }).flatMap((event) =>
      this.refine(runtime, update, event),
    );
    this.emit(runtime, events);
    if (update.kind === 'usage' && runtime.turn === undefined) {
      // Outside a turn (a compaction the CLI ran on its own) nothing will persist it later.
      this.deps.store.update(runtime.root, runtime.chat, (current) => ({ ...current, context: runtime.takeContext() ?? current.context }));
    }
  }

  private handleChildSessionUpdate(process: AgentProcess, params: unknown): void {
    if (process.agent !== 'opencode') {
      return;
    }
    const parsed = parseChildSessionUpdate(params);
    if (!parsed.ok) {
      console.warn(`[ai] opencode: a child session update was refused: ${parsed.error.message}`);
      return;
    }
    const notification = parsed.value;
    const chat = process.sessions.get(notification.rootSessionId);
    const runtime = chat === undefined ? undefined : this.chats.get(chat);
    if (runtime === undefined || runtime.replay.kind === 'ignore') {
      return;
    }
    runtime.childSessions.add(notification.childSessionId);
    if (notification.type === 'status') {
      this.emit(runtime, [
        {
          kind: 'child-status',
          rootSessionId: notification.rootSessionId,
          childSessionId: notification.childSessionId,
          parentSessionId: notification.parentSessionId,
          depth: notification.depth,
          title: notification.title,
          status: notification.status,
          error: notification.error,
          at: this.deps.now(),
        },
      ]);
      return;
    }
    const parsedUpdate = parseSessionNotification({
      sessionId: notification.childSessionId,
      update: notification.update,
    });
    if (!parsedUpdate.ok) {
      console.warn(`[ai] opencode: a child update was refused: ${parsedUpdate.error.message}`);
      return;
    }
    const turn = runtime.turn ?? this.lastChildTurn(runtime, notification.childSessionId);
    if (turn === undefined) {
      return;
    }
    const childSession = {
      id: notification.childSessionId,
      parentID: notification.parentSessionId,
      depth: notification.depth,
      title: notification.title,
    };
    const update = withChildSession(parsedUpdate.value.update, childSession);
    if (update.kind === 'tool-call' || update.kind === 'tool-call-update') {
      this.noteCall(runtime, update.call);
    }
    const events = eventsForUpdate(update, turn, { at: this.deps.now(), compactions: runtime.compactionCalls }).flatMap((event) =>
      this.refine(runtime, update, event),
    );
    this.emit(runtime, events);
  }

  /**
   * The turn for work the orchestrator does while no prompt of Stacki's is open, started on its first update.
   * Why a turn at all: without one its chunks have no turn to attach to and are dropped, so a wake reads as
   * silence — no words, no running line, no Stop. The idle timer ends it, because the agent sends no end.
   */
  private ensureWakeTurn(runtime: ChatRuntime, activity: WakeActivity): TurnId {
    if (runtime.wakeTurn !== undefined) {
      this.touchWakeTurn(runtime, activity);
      return runtime.wakeTurn;
    }
    const turn = toTurnId(`t${randomBytes(8).toString('hex')}`);
    const claimed = runtime.claimWake(turn);
    assert(claimed === turn, 'ensureWakeTurn: the new wake turn is the claimed one');
    this.emit(runtime, [{ kind: 'turn-start', turn, at: this.deps.now() }]);
    this.touchWakeTurn(runtime, activity);
    return turn;
  }

  private touchWakeTurn(runtime: ChatRuntime, activity?: WakeActivity): void {
    assert(runtime.wakeTurn !== undefined, 'touchWakeTurn: a wake turn is running');
    if (activity !== undefined) {
      runtime.noteWakeActivity(activity);
    }
    const current = runtime.wakeActivity ?? 'other';
    const idleMs = current === 'agent' ? WAKE_TURN_TEXT_IDLE_MS_MAX : WAKE_TURN_IDLE_MS_MAX;
    const timer = setTimeout(() => this.wakeIdleReached(runtime, current), idleMs);
    timer.unref?.();
    runtime.replaceWakeTimer(timer);
  }

  /**
   * One idle wait elapsed. Waiting on the person, or on a tool the wake itself opened, re-arms the wait
   * (each re-arm is a fresh timer, so the stack unwinds — this is a loop over time, not recursion).
   * Anything else is the end: the agent sent no terminal notification for a wake.
   */
  private wakeIdleReached(runtime: ChatRuntime, activity: WakeActivity): void {
    if (runtime.wakeTurn === undefined) {
      return;
    }
    if (this.permissions.hasPending(runtime.chat) || this.elicitations.hasPending(runtime.chat)) {
      this.touchWakeTurn(runtime);
      return;
    }
    if (activity === 'tool' && runtime.hasOpenWakeCalls()) {
      this.touchWakeTurn(runtime);
      return;
    }
    this.endWakeTurn(runtime, 'end_turn');
  }

  private endWakeTurn(runtime: ChatRuntime, stop: TurnStop): void {
    const turn = runtime.takeWake();
    if (turn === undefined) {
      return;
    }
    this.emit(runtime, [{ kind: 'turn-end', turn, stop, message: undefined, at: this.deps.now() }]);
  }

  private lastChildTurn(runtime: ChatRuntime, childSessionId: string): TurnId | undefined {
    const events = this.deps.store.read(runtime.root, runtime.chat).events;
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if ((event?.kind === 'text' || event?.kind === 'tool') && event.childSession?.id === childSessionId) {
        return event.turn;
      }
    }
    return undefined;
  }

  /**
   * One update of a session's history, replayed while it is opened from outside Stacki. The chat-wide ones (commands,
   * settings, the mode) apply as they would live; the conversation becomes transcript turns (replayRecorder.ts). The
   * agent's title, the change ledger, the timings and background tracking are left out: none of it happened here. A
   * catch-up's sieve keeps only the turns the chat does not hold.
   */
  private recordReplayed(runtime: ChatRuntime, replay: Extract<Replay, { readonly kind: 'record' }>, update: AcpUpdate): void {
    switch (update.kind) {
      case 'commands':
        runtime.noteCommands(update.commands.map((command) => command.name));
        return;
      case 'config':
        this.updateOptions(runtime, update.options.map(chatOption));
        return;
      case 'mode':
      case 'info':
      case 'usage':
        return;
      case 'message':
      case 'tool-call':
      case 'tool-call-update':
      case 'compaction':
      case 'compaction-summary':
      case 'plan':
      case 'notice':
      case 'unknown-update':
        break;
      default: {
        const exhaustive: never = update;
        return exhaustive;
      }
    }
    // No times: a replayed text or call carries none, and the moment it is recorded would show as its duration.
    const events = replay.recorder.take(update, (replayed, turn) =>
      eventsForUpdate(replayed, turn, { compactions: runtime.compactionCalls }).flatMap((event) => this.refineReplayed(runtime, replay, replayed, event)),
    );
    this.emit(runtime, replay.sieve === undefined ? events : replay.sieve.take(events));
  }

  // A replayed event goes through the chat's rules, except a compaction during a catch-up: the runtime drops a
  // compaction it has already seen, which keeps repeated live reports out, but a catch-up's sieve needs the compaction
  // every time the session replays from it (replaySieve.ts), whether or not an earlier load of this process saw it.
  private refineReplayed(
    runtime: ChatRuntime,
    replay: Extract<Replay, { readonly kind: 'record' }>,
    update: AcpUpdate,
    event: ChatEvent,
  ): readonly ChatEvent[] {
    if (event.kind === 'tool') {
      return [event];
    }
    if (event.kind === 'compaction') {
      if (replay.sieve !== undefined) {
        runtime.noteCompaction(event.id, event.status);
        return [event];
      }
    }
    return this.refine(runtime, update, event);
  }

  // The per-chat rules that decide whether an event is stored as it came, changed, or dropped.
  private refine(runtime: ChatRuntime, update: AcpUpdate, event: ChatEvent): readonly ChatEvent[] {
    if (event.kind === 'tool') {
      return [runtime.refineTool(update, event)];
    }
    if (event.kind === 'compaction') {
      return runtime.noteCompaction(event.id, event.status) ? [event] : [];
    }
    if (event.kind === 'notice') {
      return runtime.noteNotice(event.text) ? [event] : [];
    }
    if (event.kind === 'usage') {
      runtime.noteContext({ used: event.used, size: event.size });
    }
    return [event];
  }

  private async handleRequest(process: AgentProcess, method: string, params: unknown, id: JsonRpcId): Promise<AcpAnswer> {
    switch (method) {
      case 'elicitation/create':
        return process.agent === 'codex' ? this.requestElicitation(process, params, id) : METHOD_NOT_FOUND;
      case 'session/request_permission':
        return this.requestPermission(process, params);
      case 'fs/read_text_file':
        return this.answerReadFile(process, params);
      case 'fs/write_text_file':
        return this.answerWriteFile(process, params);
      default:
        return METHOD_NOT_FOUND;
    }
  }

  private requestElicitation(process: AgentProcess, params: unknown, rpcId: JsonRpcId): AcpAnswer | Promise<AcpAnswer> {
    const parsed = parseElicitationRequest(params);
    if (!parsed.ok) {
      return err({ code: -32602, message: parsed.error });
    }
    const { sessionId, form } = parsed.value;
    const runtime = this.runtimeOfSession(process, sessionId);
    const turn = runtime?.turn ?? runtime?.wakeTurn;
    if (runtime === undefined || turn === undefined) {
      return CANCELLED_ELICITATION;
    }
    if (turn === runtime.wakeTurn) {
      this.touchWakeTurn(runtime);
    }
    const asked = this.elicitations.ask(runtime.chat, form, process.connection, rpcId, (request, outcome) => {
      this.emit(runtime, [{ kind: 'elicitation-closed', request, outcome }]);
      this.pump.flush();
    });
    if (asked === undefined) {
      return CANCELLED_ELICITATION;
    }
    this.emit(runtime, [{ kind: 'elicitation', turn, request: asked.id, form }]);
    this.pump.flush();
    return asked.answer;
  }

  private requestPermission(process: AgentProcess, params: unknown): Promise<AcpAnswer> {
    const parsed = parsePermissionRequest(params);
    const runtime = parsed.ok ? this.runtimeForAgentSession(process, parsed.value.sessionId) : undefined;
    if (!parsed.ok || runtime === undefined) {
      return Promise.resolve(cancelled());
    }
    const request = parsed.value;
    const turn =
      runtime.turn ?? runtime.wakeTurn ?? (request.call.childSession === undefined ? undefined : this.lastChildTurn(runtime, request.call.childSession.id));
    if (turn === undefined) {
      return Promise.resolve(cancelled());
    }
    if (turn === runtime.wakeTurn) {
      this.touchWakeTurn(runtime);
    }
    this.noteCall(runtime, request.call);
    // The broker settles a request only after `ask` returns, so the id is known by then.
    let asking: PermissionRequestId | undefined;
    const asked = this.permissions.ask(
      runtime.chat,
      request.options.map((option) => option.optionId),
      (outcome) => {
        assert(asking !== undefined, 'requestPermission: answered after it was asked');
        this.emit(runtime, [{ kind: 'permission-answered', request: asking, ...outcome }]);
      },
    );
    asking = asked?.request;
    if (asked === undefined) {
      return Promise.resolve(cancelled());
    }
    this.emit(runtime, [
      {
        kind: 'permission',
        turn,
        request: asked.request,
        call: request.call.id,
        childSession: request.call.childSession,
        title: request.call.title ?? 'The agent asks for permission', // i18n-ignore: the stored fallback title of a request the agent did not name; the card's heading is translated from the tool kind.
        options: request.options.map((option) => ({ id: option.optionId, name: option.name, kind: option.kind })),
      },
    ]);
    this.pump.flush();
    return asked.answer;
  }

  private answerReadFile(process: AgentProcess, params: unknown): AcpAnswer {
    const parsed = parseReadFileRequest(params);
    if (!parsed.ok) {
      return err({ code: -32602, message: parsed.error.message });
    }
    const file = path.resolve(process.root, parsed.value.path);
    if (!inside(process.root, file)) {
      // i18n-ignore: a JSON-RPC answer read by the agent, not by a person.
      return err({ code: -32602, message: 'Stacki reads files inside the project only.' });
    }
    let text: string | undefined;
    try {
      text = this.deps.files.read(file);
    } catch {
      // i18n-ignore: a JSON-RPC answer read by the agent, not by a person.
      return err({ code: -32603, message: 'The file is not readable text.' });
    }
    if (text === undefined) {
      // i18n-ignore: a JSON-RPC answer read by the agent, not by a person.
      return err({ code: -32002, message: 'Resource not found' });
    }
    const line = parsed.value.line;
    const limit = parsed.value.limit;
    if (line === undefined && limit === undefined) {
      return ok({ content: text });
    }
    const lines = text.split('\n');
    const start = Math.max(0, (line ?? 1) - 1);
    return ok({ content: lines.slice(start, limit === undefined ? undefined : start + limit).join('\n') });
  }

  private answerWriteFile(process: AgentProcess, params: unknown): AcpAnswer {
    const parsed = parseWriteFileRequest(params);
    if (!parsed.ok) {
      return err({ code: -32602, message: parsed.error.message });
    }
    const runtime = this.runtimeOfSession(process, parsed.value.sessionId);
    const file = path.resolve(process.root, parsed.value.path);
    if (runtime === undefined || !inside(process.root, file)) {
      // i18n-ignore: a JSON-RPC answer read by the agent, not by a person.
      return err({ code: -32602, message: 'Stacki writes files inside the project only.' });
    }
    this.noteWrite(runtime, file);
    runtime.ledger.noteTouch(file);
    runtime.ledger.noteEdit();
    try {
      const current = this.deps.files.read(file);
      if (current === undefined) {
        this.deps.files.create(file, parsed.value.content);
      } else {
        this.deps.files.write(file, parsed.value.content, current);
      }
    } catch (error: unknown) {
      return err({ code: -32603, message: error instanceof Error ? error.message : String(error) });
    }
    return ok({});
  }

  private handleExit(process: AgentProcess): void {
    const key = processKey(process.agent, process.root);
    if (this.processes.get(key) === process) {
      this.processes.delete(key);
    }
    process.setIdle(undefined);
    // A session never outlives its process: one parked in it is gone with it.
    this.slot.releaseProcess(process);
    if (!process.stopping) {
      const crashes = this.crashes.get(key) ?? { count: 0, lastMessage: '' };
      crashes.count += 1;
      crashes.lastMessage = `${AGENTS[process.agent].label} stopped unexpectedly${lastLine(process.stderr)}`;
      this.crashes.set(key, crashes);
      this.publishStatus(process.agent, process.root);
    }
    assert(this.processes.get(key) !== process, 'handleExit: an exited process is no longer listed');
  }

  private stop(process: AgentProcess): void {
    process.markStopping();
    this.slot.releaseProcess(process);
    process.connection.close();
    stopProcessTree(process.child);
    const key = processKey(process.agent, process.root);
    if (this.processes.get(key) === process) {
      this.processes.delete(key);
    }
  }

  /** Evicts the idle process that was used longest ago (least recently used); a process with a turn running is never evicted. */
  private stopIdlest(): void {
    const all = [...this.processes.values()];
    const index = oldestIdle(all.map((process) => ({ lastUsedAt: process.lastUsedAt, busy: this.isBusy(process) })));
    const victim = index === undefined ? undefined : all[index];
    if (victim !== undefined) {
      this.stop(victim);
    }
  }

  private isBusy(process: AgentProcess): boolean {
    return [...process.sessions.values()].some((chat) => this.chats.get(chat)?.turn !== undefined);
  }

  private holdAwake(process: AgentProcess): void {
    process.setIdle(undefined);
  }

  private releaseAwake(process: AgentProcess): void {
    if (this.isBusy(process) || process.stopping) {
      return;
    }
    process.touch(this.deps.now());
    this.armIdle(process, idleTimeoutMs({ processes: this.processes.size, freeMemoryRatio: this.freeMemoryRatio() }));
  }

  private armIdle(process: AgentProcess, delayMs: number): void {
    assert(delayMs <= AI_LIMITS.idleMsMax, 'armIdle: an idle adapter never outlives the idle limit');
    const timer = setTimeout(() => this.stop(process), delayMs);
    timer.unref?.();
    process.setIdle(timer);
  }

  /**
   * A new process makes the others' wait count: when more than `processesComfortableMax` adapters are alive, the
   * idle ones are re-timed to the shorter limit (counted from when each was last used), so the oldest go first.
   */
  private crowdIdleTimers(): void {
    if (this.processes.size <= AI_LIMITS.processesComfortableMax) {
      return;
    }
    const now = this.deps.now();
    for (const process of this.processes.values()) {
      if (process.idle !== undefined && !process.stopping) {
        this.armIdle(process, Math.max(0, AI_LIMITS.idleMsCrowded - (now - process.lastUsedAt)));
      }
    }
  }

  private freeMemoryRatio(): number {
    if (this.deps.freeMemoryRatio !== undefined) {
      return this.deps.freeMemoryRatio();
    }
    const total = os.totalmem();
    return total > 0 ? os.freemem() / total : 1;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private runtimeFor(root: string, record: ChatRecord): ChatRuntime {
    const existing = this.chats.get(record.id);
    if (existing !== undefined) {
      assert(existing.root === root, 'runtimeFor: a chat belongs to one project');
      return existing;
    }
    const stored = parseLedgerTurns(this.deps.store.readReviews(root, record.id));
    const runtime = new ChatRuntime(record.id, root, record.agent, new ChangeLedger(root, this.deps.files, this.deps.snapshots, stored));
    this.chats.set(record.id, runtime);
    return runtime;
  }

  private runtimeOfSession(process: AgentProcess, sessionId: string): ChatRuntime | undefined {
    const chat = process.sessions.get(sessionId);
    return chat === undefined ? undefined : this.chats.get(chat);
  }

  /**
   * Resolves a permission or request session. OpenCode sends child-session requests on the child's own id,
   * which is not the root session in `process.sessions`; the runtime records child ids from their updates.
   */
  private runtimeForAgentSession(process: AgentProcess, sessionId: string): ChatRuntime | undefined {
    const direct = this.runtimeOfSession(process, sessionId);
    if (direct !== undefined) {
      return direct;
    }
    if (process.agent !== 'opencode') {
      return undefined;
    }
    for (const chatId of new Set(process.sessions.values())) {
      const runtime = this.chats.get(chatId);
      if (runtime?.childSessions.has(sessionId) === true) {
        return runtime;
      }
    }
    return undefined;
  }

  private emit(runtime: ChatRuntime, events: readonly ChatEvent[]): void {
    if (events.length > 0) {
      this.pump.push(runtime.root, runtime.chat, events);
    }
  }

  private updateOptions(runtime: ChatRuntime, options: readonly ChatOption[], source: OptionsSource = 'change'): void {
    runtime.setOptions(options);
    this.rememberOptions(runtime.agent, runtime.options, source);
    this.emit(runtime, [{ kind: 'options', options: runtime.options }]);
  }

  /**
   * Reads the agent's settings with a session of its own. The session is kept for the first chat when the
   * warm slot is free (so the first message does not pay for a second `session/new`), and deleted otherwise, so
   * a probe leaves no conversation in the agent's history. The process stays for the first real prompt.
   */
  private async probe(agent: AgentId, root: string): Promise<void> {
    const key = processKey(agent, root);
    if (this.probing.has(key)) {
      return;
    }
    this.probing.add(key);
    try {
      const ticket = this.slot.phase() === 'empty' ? this.slot.begin({ agent, root }) : undefined;
      const run = this.startSession(agent, root, ticket);
      if (ticket !== undefined) {
        this.slot.attach(ticket, run);
      }
      await run;
    } finally {
      this.probing.delete(key);
    }
    assert(!this.probing.has(key), 'probe: the probe is over');
  }

  // -------------------------------------------------------------------------
  // Starting an agent early
  // -------------------------------------------------------------------------

  /**
   * The panel opened or the composer got focus (`warm`), or the panel closed or moved to another agent
   * (`release`). A warm request is debounced and single-flight, and starts the agent's process and one empty
   * session in the background; nothing of it is visible: no chat record, no transcript event, no change-ledger
   * snapshot, no model call. The chat that is sent a first message adopts the session, or starts its own as
   * it always did. Failure is a log line, never an error the person sees.
   */
  prewarm(root: string, agent: AgentId, action: PrewarmAction): void {
    const target: WarmTarget = { agent, root };
    if (action === 'release') {
      if (this.warmQueued?.agent === agent && this.warmQueued.root === root) {
        this.cancelQueuedWarm();
      }
      if (this.slot.holds(target)) {
        this.discardWarm(this.slot.release(), 'released');
      }
      return;
    }
    const blocked = this.warmBlocker(target);
    if (blocked !== undefined) {
      console.debug(`[ai] prewarm skipped: ${blocked}`);
      return;
    }
    // The last request wins: rapid focus changes queue one start, not many.
    this.warmQueued = target;
    if (this.warmTimer === undefined) {
      const timer = setTimeout(() => {
        this.warmTimer = undefined;
        const queued = this.warmQueued;
        this.warmQueued = undefined;
        if (queued !== undefined) {
          void this.warm(queued);
        }
      }, AI_LIMITS.prewarmDebounceMs);
      timer.unref?.();
      this.warmTimer = timer;
    }
  }

  /** What the warm slot holds, for tests and the log. */
  prewarmPhase(): SlotPhase {
    return this.slot.phase();
  }

  /**
   * Why an agent must not be started early now, or undefined when it may. Track changes is not a reason: it
   * only decides whether a turn takes snapshots, and a pre-warmed session takes none until a turn begins.
   */
  private warmBlocker(target: WarmTarget): 'background' | 'untrusted' | 'unavailable' | 'crashed' | 'held' | 'full' | undefined {
    if (this.deps.isForeground?.() === false) {
      return 'background';
    }
    if (!this.deps.store.readIndex(target.root).trusted) {
      return 'untrusted';
    }
    if (this.availability(target.agent, target.root).state !== 'ready') {
      return 'unavailable';
    }
    const key = processKey(target.agent, target.root);
    if ((this.crashes.get(key)?.count ?? 0) > 0) {
      return 'crashed';
    }
    if (this.slot.holds(target)) {
      return 'held';
    }
    // Starting early never evicts a process someone may be using, and never goes past the process limit.
    if (!this.processes.has(key) && this.processes.size >= AI_LIMITS.processesMax) {
      return 'full';
    }
    return undefined;
  }

  private async warm(target: WarmTarget): Promise<void> {
    const blocked = this.warmBlocker(target);
    if (blocked !== undefined) {
      console.debug(`[ai] prewarm skipped: ${blocked}`);
      return;
    }
    // Another agent or project: the person moved on, so what was started for the old one goes.
    if (this.slot.phase() !== 'empty') {
      this.discardWarm(this.slot.release(), 'replaced');
    }
    const ticket = this.slot.begin(target);
    if (ticket === undefined) {
      return;
    }
    const run = this.startSession(target.agent, target.root, ticket);
    this.slot.attach(ticket, run);
    await run;
  }

  /**
   * Starts the process (when needed) and asks it for one empty session with exactly the parameters a new chat
   * would use. A ticket keeps the session for the next new chat; without one (or when the ticket went stale
   * meanwhile) the session is deleted. Failures are logged and leave the cold path as it was.
   */
  private async startSession(agent: AgentId, root: string, ticket: WarmTicket | undefined): Promise<void> {
    try {
      // Read before the start: a CLI updated meanwhile is another one, whose list is still to be read.
      const cli = this.cliIdentity(agent);
      const process = await this.ensureProcess(agent, root);
      if (!process.ok) {
        console.debug(`[ai] prewarm: the agent did not start (${process.error.code})`);
        return;
      }
      // A stale ticket ends the start, unless the agent's model list was not read yet: the sign-in check often answers
      // first and drops the ticket, and the menu then kept an older list until the composer was next focused.
      if (ticket !== undefined && !this.slot.current(ticket) && !this.needsListing(agent)) {
        this.releaseAwake(process.value);
        return;
      }
      // `ensureProcess` answers only once the process is ready, so this read waits for nothing.
      const ready = await process.value.ready;
      const servers = ready.ok ? this.sessionMcpServers(process.value, ready.value) : [];
      const startedAt = this.deps.now();
      const params = { cwd: root, mcpServers: servers, ...this.sessionMeta(agent, root) };
      const answer = await process.value.connection.request('session/new', params, AI_LIMITS.requestMsMax);
      const session = answer.ok ? parseSessionResult(answer.value, undefined) : undefined;
      if (session?.ok === true) {
        const options = session.value.options.map(chatOption);
        if (options.length > 0) {
          const before = JSON.stringify(this.optionsOf(agent));
          this.listedWith.set(agent, cli);
          this.rememberOptions(agent, options, 'defaults');
          // Only news is published, so starting early never makes the panel redraw.
          if (JSON.stringify(this.optionsOf(agent)) !== before) {
            this.publishStatus(agent, root, this.optionsOf(agent));
          }
        }
        const kept =
          ticket !== undefined &&
          this.slot.park(ticket, { process: process.value, session: session.value, sessionNewMs: this.deps.now() - startedAt, commands: [] });
        if (!kept) {
          await process.value.connection.request('session/delete', { sessionId: session.value.sessionId }, AI_LIMITS.requestMsMax);
        }
      } else {
        console.debug('[ai] prewarm: the agent did not start a session');
      }
      this.releaseAwake(process.value);
    } catch (error: unknown) {
      // The name only: a message could carry a path.
      console.warn(`[ai] prewarm failed (${error instanceof Error ? error.name : 'error'}); the first message starts the agent as usual`);
    } finally {
      if (ticket !== undefined) {
        this.slot.abandon(ticket);
      }
    }
  }

  /** Takes the parked session for a chat of this agent and project, waiting for a start already under way. Undefined: start one as usual. */
  private async takeWarm(process: AgentProcess, runtime: ChatRuntime): Promise<ParkedSession<AgentProcess> | undefined> {
    const target: WarmTarget = { agent: runtime.agent, root: runtime.root };
    // The start in flight is cheaper to wait for than a second `session/new`; its own requests are bounded by `requestMsMax`.
    await this.slot.inflight(target);
    const parked = this.slot.take(target);
    if (parked === undefined) {
      return undefined;
    }
    if (parked.process !== process || process.stopping) {
      // Not this process's session (it restarted since): it cannot be used, and its own process owns deleting it.
      return undefined;
    }
    return parked;
  }

  private adoptWarm(process: AgentProcess, runtime: ChatRuntime, parked: ParkedSession<AgentProcess>): Result<AcpSession, AiFailure> {
    assert(parked.process === process, 'adoptWarm: the session lives in this chat’s process');
    const session = this.bindSession(process, runtime, parked.session, 'defaults');
    if (parked.commands.length > 0) {
      runtime.noteCommands(parked.commands);
    }
    return ok(session);
  }

  /** Lets go of a session that will not be used: asks its process to delete it, unless the process is going away anyway. */
  private discardWarm(released: Released<AgentProcess> | undefined, why: 'released' | 'replaced' | 'agent-changed'): void {
    if (released === undefined) {
      return;
    }
    console.debug(`[ai] prewarm discarded (${why}, ${released.phase})`);
    if (released.phase === 'parked' && !released.parked.process.stopping) {
      void released.parked.process.connection.request('session/delete', { sessionId: released.parked.session.sessionId }, AI_LIMITS.requestMsMax);
    }
  }

  /** Forgets everything started early without messaging any process (the app is quitting or the project closed). */
  private releaseWarm(): void {
    this.cancelQueuedWarm();
    this.slot.release();
  }

  private cancelQueuedWarm(): void {
    clearTimeout(this.warmTimer);
    this.warmTimer = undefined;
    this.warmQueued = undefined;
  }

  /** The agent's sign-in state changed: what was started under the old one is not trusted. */
  private dropWarm(agent: AgentId): void {
    if (this.slot.target()?.agent === agent) {
      this.discardWarm(this.slot.release(), 'agent-changed');
    }
  }

  private optionsOf(agent: AgentId): readonly ChatOption[] {
    const known = this.loadKnownOptions()[agent];
    return known !== undefined && known.length > 0 ? known : FALLBACK_OPTIONS[agent];
  }

  private loadKnownOptions(): Partial<Record<AgentId, readonly ChatOption[]>> {
    if (this.knownOptions === undefined) {
      this.knownOptions = parseKnownOptions(this.deps.store.readAgentOptions());
    }
    return this.knownOptions;
  }

  private rememberOptions(agent: AgentId, options: readonly ChatOption[], source: OptionsSource): void {
    // The choices, and the agent's own defaults as the current values: a change made in a chat is the
    // remembered settings' business, and caching it here would show it as the "default" after a reset.
    const known = this.loadKnownOptions();
    const earlier = known[agent] ?? [];
    const cached =
      source === 'defaults'
        ? options
        : options.map((option) => {
            const before = earlier.find((candidate) => candidate.id === option.id);
            return before !== undefined && option.choices.some((choice) => choice.value === before.currentValue)
              ? { ...option, currentValue: before.currentValue }
              : option;
          });
    if (cached.length === 0 || JSON.stringify(known[agent]) === JSON.stringify(cached)) {
      return;
    }
    this.knownOptions = { ...known, [agent]: cached };
    try {
      this.deps.store.writeAgentOptions(`${JSON.stringify(this.knownOptions)}\n`);
    } catch (error: unknown) {
      console.warn('[ai] the agents’ settings were not saved:', error);
    }
  }

  /**
   * Sets each wanted option the session offers, in the agent's own option order (a model first, since it can
   * change the efforts on offer). A value the agent no longer offers, or one the session already has, is
   * skipped; a request the agent refuses does not stop the chat: the rest still apply and one quiet notice
   * says the chat uses the agent's own setting.
   */
  private async applySettings(
    process: AgentProcess,
    runtime: ChatRuntime,
    settings: readonly { readonly option: string; readonly value: string }[],
  ): Promise<void> {
    const wanted = settings.slice(0, AI_LIMITS.configOptionsMax);
    const refused: string[] = [];
    for (const optionId of runtime.options.map((candidate) => candidate.id)) {
      const setting = wanted.find((candidate) => candidate.option === optionId);
      const option = runtime.options.find((candidate) => candidate.id === optionId);
      const value = setting === undefined || option === undefined ? undefined : offeredValue(option, setting.value);
      if (setting === undefined || option === undefined || value === undefined || option.currentValue === value) {
        continue;
      }
      const answer = await this.changeSetting(process, runtime, option.id, value);
      if (answer.ok) {
        this.updateOptions(runtime, optionsAfterChange(runtime, { ...setting, value }, answer.value));
      } else {
        refused.push(option.name);
      }
    }
    if (refused.length > 0) {
      this.emit(runtime, [
        { kind: 'notice', severity: 'info', ...noticeText('ai.notice.settingsRefused', { agent: AGENTS[runtime.agent].label, settings: refused.join(', ') }) },
      ]);
    }
  }

  /**
   * The agent's own title for the chat (Claude's adapter sends one a few seconds after the first prompt).
   * It replaces the first-line placeholder or an earlier agent title, never a title the person typed, and
   * never the history an adapter replays or re-announces while a session loads, before any prompt of ours.
   */
  private applyAgentTitle(runtime: ChatRuntime, raw: string): void {
    if (runtime.replay.kind !== 'live' || !runtime.hasPrompted) {
      return;
    }
    let applied: string | undefined;
    this.deps.store.update(runtime.root, runtime.chat, (current) => {
      const next = withAgentTitle(current, raw);
      applied = next?.title;
      return next ?? current;
    });
    if (applied !== undefined) {
      this.emit(runtime, [{ kind: 'title', title: applied }]);
    }
  }

  private retitle(runtime: ChatRuntime, title: string): void {
    const cleaned = title.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (cleaned === '') {
      return;
    }
    this.deps.store.update(runtime.root, runtime.chat, (current) => ({ ...current, title: cleaned }));
    this.emit(runtime, [{ kind: 'title', title: cleaned }]);
  }

  private noteFailure(failure: AiFailure, runtime: ChatRuntime): AiFailure {
    if (failure.code === 'sign-in') {
      // The availability below is what the panel draws (one sign-in card). No transcript notice: it only repeated the card, in red.
      this.signIn.add(runtime.agent);
      this.dropWarm(runtime.agent);
      this.publishStatus(runtime.agent, runtime.root);
    }
    return failure;
  }

  private publishStatus(agent: AgentId, root: string, options?: readonly ChatOption[]): AgentAvailability {
    const availability = this.availability(agent, root);
    this.deps.send('ai:agentStatus', options === undefined ? { projectPath: root, availability } : { projectPath: root, availability, options });
    return availability;
  }

  private entry(agent: AgentId): string | undefined {
    if (this.deps.entryOf !== undefined) {
      return this.deps.entryOf(agent);
    }
    const launch = agentLaunch(agent);
    return launch.kind === 'adapter' ? installedEntry(this.deps.userData, launch.spec) : undefined;
  }

  private cliPath(agent: AgentId): string | undefined {
    return findCli(agent, {
      environment: this.deps.environment(),
      platform: this.deps.platform ?? process.platform,
      ...(this.deps.cliFileSystem === undefined ? {} : { fileSystem: this.deps.cliFileSystem }),
      ...(this.deps.commandFileSystem === undefined ? {} : { commandFileSystem: this.deps.commandFileSystem }),
    });
  }

  /** What an adapter starts for `cli`: on Windows the program behind an npm shim, undefined when there is none (windowsCommand.ts). */
  private runnable(cli: string): RunnableCli | undefined {
    return runnableCli(cli, {
      platform: this.deps.platform ?? process.platform,
      environment: this.deps.environment(),
      home: os.homedir(),
      fileSystem: this.deps.commandFileSystem ?? realFileSystem(fs),
    });
  }

  /** `environment` with the Node a script CLI runs on at the end of its PATH, so the person's own order still decides. */
  private withNode(environment: Readonly<Record<string, string | undefined>>, { nodeDirectory }: RunnableCli): Readonly<Record<string, string | undefined>> {
    if (nodeDirectory === undefined) {
      return environment;
    }
    const platform = this.deps.platform ?? process.platform;
    const extended = { ...environment };
    setPathEnvironment(extended, mergeToolPaths(pathEnvironmentValue(environment, platform), [nodeDirectory], platform), platform);
    return extended;
  }

  private forEachProcess(action: (process: AgentProcess) => void): void {
    for (const process of this.processes.values()) {
      action(process);
    }
  }
}

// ---------------------------------------------------------------------------

function processKey(agent: AgentId, root: string): string {
  return `${agent}\0${root}`;
}

function spawnAdapter(entry: string, root: string, environment: Readonly<Record<string, string | undefined>>): ChildProcess {
  // Electron runs the adapter as Node (ELECTRON_RUN_AS_NODE), so the person needs no Node of their own for it.
  return spawn(process.execPath, [entry], {
    cwd: root,
    env: { ...environment },
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
  });
}

/**
 * Starts the person's own CLI as an ACP agent. On Windows an npm .cmd shim (Gemini CLI) cannot be started without a
 * shell, so it becomes the Node command it runs (windowsCommand.ts); a native .exe (Antigravity) is started as is.
 */
function spawnNativeAgent(command: CommandLine, root: string, environment: Readonly<Record<string, string | undefined>>): ChildProcess {
  const resolved = resolveWindowsCommand(command, {
    platform: process.platform,
    environment,
    home: os.homedir(),
    execPath: process.execPath,
    fileSystem: realFileSystem(fs),
  });
  // A shim that cannot be resolved is started as named: the spawn then fails, and the process's exit says so.
  const started = resolved.ok ? resolved.value : { command, environment: {} };
  return spawn(started.command.command, [...started.command.args], {
    cwd: root,
    env: { ...environment, ...started.environment },
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
    // A command line built for cmd.exe is already quoted: Node must not quote it again (agentSetup.ts does the same).
    windowsVerbatimArguments: started.command.argumentStyle === 'verbatim',
  });
}

// Variables a host agent session sets for its own children: an adapter that
// inherited them (Stacki run from a Claude Code terminal) would act as that session's child.
const HOST_SESSION_VARIABLES =
  /^(CLAUDECODE|CLAUDE_CODE_(ENTRYPOINT|SESSION_ID|CHILD_SESSION|MESSAGING_.*|HOST_.*|SSE_PORT|EXECPATH)|CLAUDE_PID|CODEX_THREAD_ID|CODEX_SANDBOX.*)$/;

/** The CLI's own setting for how many subagents may run at once in a session (Claude Code 2.1.332; its default is 20). */
const SUBAGENT_CAP_VARIABLE = 'CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS';

/**
 * Claude's environment with room for every pin of a full board to run at once: without it the CLI refuses the 21st
 * subagent, so that pin would never run. A value the person set themselves is theirs and is kept.
 */
export function pinsEnvironment(agent: AgentId, environment: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string | undefined>> {
  if (agent !== 'claude' || (environment[SUBAGENT_CAP_VARIABLE] ?? '') !== '') {
    return environment;
  }
  return { ...environment, [SUBAGENT_CAP_VARIABLE]: String(PIN_LIMITS.subagentsAtOnceMax) };
}

/**
 * An agent process's environment: the person's shell's, without Stacki's own variables, Electron's, or a host agent
 * session's. A native agent (agentRegistry.ts) gets exactly this: it is the person's own program, not Node run by Electron.
 */
export function agentProcessEnvironment(shell: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string | undefined>> {
  const environment: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(shell)) {
    if (key.startsWith('STACKI_') || key.startsWith('ELECTRON_') || key.startsWith('VITE_') || HOST_SESSION_VARIABLES.test(key)) {
      continue;
    }
    environment[key] = value;
  }
  assert(!Object.keys(environment).some((key) => key.startsWith('ELECTRON_')), 'agentProcessEnvironment: no Electron variable reaches an agent');
  return environment;
}

/** The adapter's environment: the agent's (agentProcessEnvironment), run as Node by Electron, plus where their CLI is. */
export function adapterEnvironment(
  shell: Readonly<Record<string, string | undefined>>,
  cliVariable: string,
  cli: string,
): Readonly<Record<string, string | undefined>> {
  const environment: Record<string, string | undefined> = { ...agentProcessEnvironment(shell) };
  environment['ELECTRON_RUN_AS_NODE'] = '1';
  environment[cliVariable] = cli;
  // The adapter starts Claude sessions with `promptSuggestions: true` (claude-agent-acp 0.120.1, dist/v1/acp-agent.js), which makes the CLI spend one
  // extra model call per turn predicting the next prompt; Stacki shows none. The CLI reads this variable first (SDK sdk.d.ts: "the
  // env var wins over the setting") and the adapter passes its process environment through (the same file), so it is set here
  // for Stacki's adapter processes only, never in the person's own settings. Codex ignores it.
  environment['CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION'] = 'false';
  assert(!Object.keys(environment).some((key) => key.startsWith('STACKI_')), 'adapterEnvironment: no Stacki variable reaches an agent');
  assert(environment[cliVariable] === cli, 'adapterEnvironment: the adapter runs the person’s own CLI');
  return environment;
}

function failureOf(failure: AcpRequestFailure, agent: AgentId, stderr?: string): AiFailure {
  const label = AGENTS[agent].label;
  switch (failure.kind) {
    case 'rpc':
      if (failure.code === ACP_AUTH_REQUIRED || SIGN_IN_MESSAGE.test(failure.message)) {
        return { code: 'sign-in', ...described('ai.error.signIn', { agent: label }) };
      }
      return { code: 'agent-failed', message: failure.message.slice(0, AI_LIMITS.labelCharsMax) };
    case 'timeout':
      return { code: 'agent-failed', ...described('ai.error.timeout', { agent: label }) };
    case 'closed':
      return { code: 'agent-failed', ...described('ai.error.stopped', { agent: label, detail: lastLine(stderr ?? '') }) };
    case 'busy':
      return { code: 'busy', ...described('ai.error.busyRequests', { agent: label }) };
    default: {
      const exhaustive: never = failure;
      return exhaustive;
    }
  }
}

function lastLine(stderr: string): string {
  const line = stderr.trim().split('\n').pop()?.trim() ?? '';
  return line === '' ? '.' : `: ${line.slice(0, 300)}`;
}

function withValue(options: readonly ChatOption[], id: string, value: string): readonly ChatOption[] {
  return options.map((option) => (option.id === id ? { ...option, currentValue: value } : option));
}

/** A turn that ended is news to a person who is elsewhere, unless they ended it themselves or are shown the sign-in card. */
function endsUnread(stop: TurnStop): boolean {
  return stop !== 'cancelled' && stop !== 'sign-in';
}

/** What `prompt` takes besides the plain text and the attachments. */
export interface PromptOptions {
  /** The mentions and text the person composed; absent: the message is its text. */
  readonly parts?: readonly PromptPart[] | undefined;
  /** Comment pins sent with "Send all" (commentPinBrief.ts); absent for any other message. */
  readonly pins?: PinBrief | undefined;
}

/** What a sent image leaves in its chat: a small preview in the transcript, and the full copy beside it. */
interface PictureCopies {
  readonly thumbnail: AgentHostDeps['thumbnail'];
  readonly keep: (image: Extract<PromptAttachment, { readonly kind: 'image' }>) => ChatImageId | undefined;
}

function userEvent(
  turn: TurnId,
  at: number,
  sent: {
    readonly text: string;
    readonly attachments: readonly PromptAttachment[];
    readonly sent: readonly SentPart[] | undefined;
    readonly mode: 'steer' | undefined;
  },
  copies: PictureCopies,
): ChatEvent {
  return {
    kind: 'user',
    turn,
    text: sent.text,
    attachments: sent.attachments.map((attachment): ChatAttachmentName => {
      if (attachment.kind === 'image') {
        const preview = copies.thumbnail?.(attachment);
        if (preview !== undefined && preview.length <= AI_LIMITS.thumbnailCharsMax) {
          // The full copy is kept only beside a preview: without one the transcript draws nothing to open it from.
          const original = copies.keep(attachment);
          return { kind: 'image', name: attachment.name, thumbnail: preview, ...(original === undefined ? {} : { original }) };
        }
        return { kind: 'image', name: attachment.name };
      }
      return { kind: 'file', name: attachment.path };
    }),
    at,
    ...(sent.sent === undefined ? {} : { parts: sent.sent }),
    ...(sent.mode === undefined ? {} : { mode: sent.mode }),
  };
}

/** The id of the option made of an agent's session models (`sessionSettings`). */
const LEGACY_MODEL_OPTION = 'model';

// The settings a session reports. An agent that offers modes only as session modes (no `mode` config option)
// gets a `mode` option made of them, so the composer's mode menu works the same; `legacyModes` says to set it
// with `session/set_mode`. Session models (Gemini CLI) become a `model` option the same way, set with
// `session/set_model` (`legacyModels`).
function sessionSettings(session: AcpSession): { readonly options: readonly ChatOption[]; readonly legacyModes: boolean; readonly legacyModels: boolean } {
  const options = session.options.map(chatOption);
  const offersMode = options.some((option) => option.category === 'mode' || option.id === 'mode');
  const offersModel = options.some((option) => option.category === 'model' || option.id === LEGACY_MODEL_OPTION);
  const firstMode = session.modes[0];
  const firstModel = session.models[0];
  const legacyModes = !offersMode && firstMode !== undefined;
  const legacyModels = !offersModel && firstModel !== undefined;
  const made: ChatOption[] = [];
  if (legacyModels) {
    made.push({
      id: LEGACY_MODEL_OPTION,
      name: 'Model', // i18n-ignore: a session-model option name, data like the adapters' own option names.
      category: 'model',
      currentValue: session.currentModelId ?? firstModel.id,
      choices: session.models.map((candidate) => ({ value: candidate.id, name: candidate.name, description: candidate.description })),
    });
  }
  if (legacyModes) {
    made.push({
      id: 'mode',
      name: 'Mode', // i18n-ignore: a legacy-mode option name, data like the adapters' own option names.
      category: 'mode',
      currentValue: session.currentModeId ?? firstMode.id,
      choices: session.modes.map((candidate) => ({ value: candidate.id, name: candidate.name, description: candidate.description })),
    });
  }
  assert(made.length <= 2, 'sessionSettings: at most a mode and a model option are made');
  return { options: [...options, ...made], legacyModes, legacyModels };
}

// A reply that ended in an error may never have reached the agent, so its picks are not known to be in the session.
function picksAfterReply(runtime: ChatRuntime, picks: readonly ChatPick[], stop: TurnStop): readonly ChatPick[] {
  const reached = stop !== 'error' && stop !== 'sign-in';
  return reached ? picksAfterTurn(runtime.agent, picks, runtime.options) : picksInStep(runtime.agent, picks, runtime.options);
}

// The options after the agent accepted one change. Some agents answer with every option; others only announce
// the change in an update. A mode set through `session/set_mode` answers nothing but success.
function optionsAfterChange(runtime: ChatRuntime, change: { readonly option: string; readonly value: string }, answer: unknown): readonly ChatOption[] {
  const legacy = (runtime.modeStyle === 'session' && change.option === 'mode') || (runtime.modelStyle === 'session' && change.option === LEGACY_MODEL_OPTION);
  const reply = legacy ? undefined : parseSessionResult(answer, runtime.sessionId);
  const options =
    reply?.ok === true && reply.value.options.length > 0 ? reply.value.options.map(chatOption) : withValue(runtime.options, change.option, change.value);
  return keepLegacyOptions(runtime, runtime.options, options);
}

// A config update names every option the agent has, and a session-mode (or session-model) agent's list has no
// `mode` (or `model`) in it: the ones made of session modes and models are kept.
function keepLegacyOptions(
  runtime: Pick<ChatRuntime, 'modeStyle' | 'modelStyle'>,
  current: readonly ChatOption[],
  incoming: readonly ChatOption[],
): readonly ChatOption[] {
  const kept: ChatOption[] = [...incoming];
  const legacyIds = [...(runtime.modeStyle === 'session' ? ['mode'] : []), ...(runtime.modelStyle === 'session' ? [LEGACY_MODEL_OPTION] : [])];
  for (const id of legacyIds) {
    const option = current.find((candidate) => candidate.id === id);
    if (option !== undefined && !kept.some((candidate) => candidate.id === id)) {
      kept.push(option);
    }
  }
  return kept;
}

function titleFrom(text: string, attachments: readonly PromptAttachment[]): string {
  const first = text.split('\n').find((line) => line.trim() !== '');
  if (first !== undefined) {
    return first;
  }
  const attachment = attachments[0];
  return attachment === undefined ? NEW_CHAT_TITLE : attachment.kind === 'image' ? attachment.name : attachment.path;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/** The saved settings file: one bounded list per known agent; anything unreadable is dropped. */
function parseKnownOptions(input: unknown): Partial<Record<AgentId, readonly ChatOption[]>> {
  const known: Partial<Record<AgentId, readonly ChatOption[]>> = {};
  if (typeof input !== 'object' || input === null) {
    return known;
  }
  for (const [key, value] of Object.entries(input)) {
    try {
      const agent = parseAgentId(key);
      if (Array.isArray(value) && value.length <= AI_LIMITS.configOptionsMax) {
        known[agent] = value.map(parseChatOption);
      }
    } catch {
      continue;
    }
  }
  assert(Object.keys(known).length <= AGENT_IDS.length, 'parseKnownOptions: one list per agent');
  return known;
}
