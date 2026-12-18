// The bounds of the AI chat panel (AGENTS.md §10), kept beside the code that
// enforces them rather than in shared/core/limits.ts, which is a gate file.
// Every queue, buffer, collection and retry the panel owns is capped here, and
// each parser in shared/properties/ai/ checks its share at the boundary.
import { PLATFORM_LIMITS } from '../../core/limits';

export const AI_LIMITS = {
  /** One JSON-RPC line from an adapter. A diff of a large file arrives whole in one line. */
  lineBytesMax: 8 * 1024 * 1024,
  /**
   * Requests Stacki has sent to one adapter and not yet heard back about. Each running reply is one. 128: every pin of
   * a full board (40) may run in a chat of its own beside the person's chats, with room for control requests.
   */
  pendingRequestsMax: 128,
  /** How long an adapter may take to answer a control request (initialize, session/new, set_mode). */
  requestMsMax: 60_000,
  /** How long one prompt turn may run before Stacki cancels it. */
  turnMsMax: 60 * 60 * 1000,
  /**
   * How long opening a session from outside Stacki may take: `session/load` answers only after it has replayed the
   * whole conversation, and a long session from the terminal is thousands of messages.
   */
  sessionLoadMsMax: 5 * 60 * 1000,
  /**
   * Sessions in one page of an agent's `session/list`. Claude's adapter sends 50 a page; four times that only guards
   * against an adapter that sends everything at once.
   */
  sessionListPageMax: 200,
  /**
   * Pages of `session/list` a catch-up reads to find one chat's session (agentHost.ts `sessionUpdatedAt`). A runaway
   * guard against an adapter whose pages never end, not a budget: the list is newest first, so a changed session is
   * on the first page, and a thousand pages of 50 is far beyond any project's sessions.
   */
  sessionListPagesMax: 1_000,
  /** Restarts of a crashed adapter before Stacki gives up until the person asks again. */
  restartsMax: 3,
  /** The first restart's delay; each later one doubles it. */
  restartDelayMsMin: 500,
  /**
   * An adapter with no turn running is stopped after this long. Thirty minutes: an adapter holds its CLI,
   * MCP servers and plugins in memory while it waits, and a restart costs seconds of that loading on
   * the next message; people pause longer than fifteen minutes between messages far more often than
   * they leave a project for good.
   */
  idleMsMax: 30 * 60 * 1000,
  /** The shorter idle time while the machine is short on memory or more than `processesComfortableMax` adapters are alive. */
  idleMsCrowded: 5 * 60 * 1000,
  /** Adapters that may idle at the long timeout; the ones beyond it use `idleMsCrowded` and are the first evicted. */
  processesComfortableMax: 2,
  /** Free over total memory below which idle adapters use `idleMsCrowded` (a ratio from 0 to 1). */
  memoryFreeRatioMin: 0.03,
  /** How long a trigger waits for a quieter moment before the agent is started early; the last request wins. */
  prewarmDebounceMs: 250,
  /** The renderer repeats a start-early request for the same agent no sooner than this; rapid focus changes cost nothing. */
  prewarmRepeatMs: 5_000,
  /** Adapter processes alive at once: two agents in the open project, with room for one being replaced. */
  processesMax: 4,
  /** How often batched session events go to the renderer. */
  eventBatchMs: 33,
  /** Unacknowledged event characters above which an adapter's output stops being read. */
  flowHighWatermark: 100_000,
  /** Unacknowledged event characters below which reading resumes. */
  flowLowWatermark: 5_000,
  /** Events waiting for the next batch; past it the adapter is paused, never the queue grown. */
  eventsQueuedMax: 4_096,
  /** One text chunk, thought or message. */
  textCharsMax: 1_000_000,
  /** One side of a diff, one file's content read or written for an adapter. */
  fileCharsMax: 4_000_000,
  /** Terminal output kept per tool call; older output is dropped from the front. */
  toolOutputCharsMax: 200_000,
  /** A tool call's title, a command's description, an option's name. */
  labelCharsMax: 4_000,
  /** Identifiers from an adapter: session, tool call, option and config ids. */
  idCharsMax: 512,
  /** Content blocks in one tool call. */
  toolContentMax: 64,
  /** Locations named by one tool call. */
  locationsMax: 64,
  /** Plan entries. */
  planEntriesMax: 256,
  /** Slash commands an agent advertises. */
  commandsMax: 512,
  /** Session config options. */
  configOptionsMax: 64,
  /**
   * Choices in one config option, modes and models in one session. The list is the person's own connected-model catalog
   * (OpenCode reports every model of every provider they connected, 850 and more in one select), so it is bounded only by
   * what an array holds (AGENTS.md rule 11). A smaller cap refused the whole option and the model picker came up empty
   * (flowtricks/stacki#169).
   */
  configChoicesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Permission choices offered for one request. */
  permissionOptionsMax: 16,
  /**
   * Permission requests waiting on the person at once, across chats. One past the bound is answered "no" unseen, so it
   * is far above what a full board of pins asking at the same moment (40) needs.
   */
  permissionsPendingMax: 128,
  /** Chats per project: the person's own, however many (AGENTS.md rule 11). */
  chatsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Events stored per chat; a chat past it is read only. */
  chatEventsMax: 50_000,
  /** One chat's transcript file. */
  chatBytesMax: 64 * 1024 * 1024,
  /** A chat's title. */
  titleCharsMax: 200,
  /** One prompt the person types. */
  promptCharsMax: 100_000,
  /**
   * Attachments on one prompt, and one image's base64 size. 16 (was 8) so the "Pick frames" sheet offers twice as many frames of a
   * recording: the choice is capped by the draft's free attachment slots. 16 stays far under the Claude API's 100 images per request
   * (the Codex adapter's own cap is unverified here); the memory stays bounded by attachmentsImageCharsMax below.
   */
  attachmentsMax: 16,
  /**
   * The base64 characters all of one prompt's images may hold together: sixteen prepared images at their 1.5 million character target
   * (about 18 MB). A recorded frame is a JPEG of about 0.2 MB, so sixteen picked frames are far below it; it is the hard byte cap that
   * the draft (in memory only) and the ai:prompt payload hold, checked in the renderer and again at the main-process parser.
   */
  attachmentsImageCharsMax: 16 * 1_500_000,
  imageBase64CharsMax: 8 * 1024 * 1024,
  /** The small preview stored beside a sent image's name (a JPEG data URL, 320 px wide), so the transcript shows it after a restart. */
  thumbnailCharsMax: 60_000,
  thumbnailEdgePx: 320,
  /**
   * The full copies of sent images kept so they can be opened later (electron/handlers/ai/chatImageStore.ts), per chat and
   * per project, as files and bytes. Past either bound the oldest go first; their messages still show the small preview.
   */
  chatImagesMax: 256,
  chatImagesBytesMax: 64 * 1024 * 1024,
  projectImagesMax: 2_000,
  projectImagesBytesMax: 512 * 1024 * 1024,
  /** Files one turn's change ledger tracks, and the bytes it keeps for them. */
  ledgerFilesMax: 500,
  ledgerBytesMax: 64 * 1024 * 1024,
  /** Turns whose changes are kept for review per chat; older turns are settled as kept. */
  ledgerTurnsMax: 50,
  /** How long a git snapshot of the working tree may take. */
  snapshotMsMax: 30_000,
  /** The adapter install, npm included. */
  installMsMax: 10 * 60 * 1000,
  /** Characters of an adapter's stderr kept for the error a person sees. */
  stderrCharsMax: 16_000,

  // The panel overhaul: sections, queue, mentions, compaction (docs/contracts.md "AI panel").
  /** Prompts held in the renderer while a turn runs; the next one is refused, never silently dropped. */
  queuedPromptsMax: 16,
  /** Named sections of one project's chat list. */
  sectionsMax: PLATFORM_LIMITS.arrayLengthMax,
  sectionNameCharsMax: 60,
  /** Mention chips on one prompt; past it the prompt is refused at the parser. */
  mentionsMax: 16,
  /**
   * "Add to chat" code chips (mentions.ts): one selection's characters, the selections on one message, and all of
   * their code together. Code past a bound is refused with the reason, never cut: a cut snapshot would not be the code selected.
   */
  codeChipCharsMax: 20_000,
  codeChipsMax: 8,
  codeChipsCharsMax: 60_000,
  /** One mentioned file embedded in a prompt, and all of them together; past either the file travels as a link. */
  mentionFileCharsMax: 100_000,
  mentionTotalCharsMax: 400_000,
  /** The excerpt of a mentioned file kept in the transcript. */
  mentionPreviewCharsMax: 4_000,
  /** The bundled instructions a built-in chip carries (the same bound as an agent task's prompt). */
  mentionBuiltinCharsMax: 60_000,
  /** Files the mention scan looks at: every one. Then the best matches one query returns. */
  mentionScanFilesMax: PLATFORM_LIMITS.arrayLengthMax,
  mentionResultsMax: 50,
  /** How long a project's scanned file list is reused before the next query scans again. */
  mentionCacheMs: 10_000,
  /** Projects whose scans are cached at once. */
  mentionCachedProjectsMax: 4,
  /** Skills the mention scan reads: every one installed. */
  mentionSkillsMax: PLATFORM_LIMITS.arrayLengthMax,
  mentionSkillDescriptionCharsMax: 400,
  /** Skills one `/` menu list carries: every one, so each can be found by typing. */
  skillListMax: PLATFORM_LIMITS.arrayLengthMax,
  /** What was typed after `@`: all of it. */
  mentionQueryCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Segments (text runs and chips) in one composer draft. */
  composerSegmentsMax: 256,
  /** Drafts kept in browser storage per project. */
  draftsStoredMax: 50,
  /** Parts (text runs and chips) in one prompt: each segment of a draft is at most one part. */
  promptPartsMax: 256,
  /** Blocks beyond the parts and attachments that mention expansion may add (links, wrappers). */
  promptBlocksExtraMax: 8,
  /** Background tasks the transcript tracks at once. */
  backgroundTasksMax: 64,
  /** The reason a compaction failed, as far as it is kept and shown (the adapter's text is cut to it). */
  compactionErrorCharsMax: 500,
  /** Compactions remembered per chat. */
  compactionsMax: 256,
  /** Expanded or collapsed states the transcript remembers (in memory). */
  transcriptUiEntriesMax: 2_000,
  /** Sanity ceiling for a context window or the tokens used in it. */
  contextTokensMax: 2_000_000_000,
} as const satisfies Record<string, number>;
