// Pi coding-agent extension: the repository policy for Pi, the same rules the
// Claude Code and Codex hooks enforce (scripts/agent/hook.mts), from the same
// functions. Pi loads project extensions after the project is trusted.
//
// tool_call            refuses gate-skipping commands; asks before gate-file edits
// tool_result          formats and checks each file a write or edit touched
// agent_before_settle  checks every changed file; a failure continues the run
//                      with the findings, at most stopContinuationsMax times
//
// Pi's event payloads come from outside this repository, so they are read as
// unknown and parsed field by field (AGENTS.md §2). The Pi package is not a
// dependency: the few API members used are declared structurally below.

import fs from 'node:fs';
import path from 'node:path';
import { commandVerdict, editStat, guardedAsk, pathVerdict, repositoryPath, type Verdict } from '../../../scripts/agent/core.mts';
import { changedGuarded, guardReport, snapshotGuarded, type GuardSnapshot } from '../../../scripts/agent/guardState.mts';
import { field } from '../../../scripts/agent/payload.mts';
import { checkChanged, checkFiles, repositoryRoot } from '../../../scripts/policy/checks.mts';
import { POLICY_LIMITS } from '../../../scripts/policy/limits.mts';

interface PiContext {
  readonly cwd: string;
  readonly hasUI: boolean;
  readonly ui: {
    confirm(title: string, message: string): Promise<boolean>;
    notify(message: string, type?: 'info' | 'warning' | 'error'): void;
  };
}

interface PiApi {
  on(event: string, handler: (event: unknown, context: PiContext) => unknown): unknown;
}

const COMMAND_TOOLS = new Set(['bash', 'powershell']);
const EDIT_TOOLS = new Set(['edit', 'write']);
// A human who starts Pi with this set has approved edits to the gate files.
const POLICY_EDIT_APPROVAL = 'STACKI_ALLOW_POLICY_EDITS';

export default function stackiPolicy(pi: PiApi): void {
  const root = repositoryRoot();
  let refusals = 0;
  // Before a call: the gate files' hashes, keyed by the call's id so parallel
  // calls cannot compare against each other's snapshot (guardState.mts).
  const snapshots = new Map<string, GuardSnapshot>();

  pi.on('tool_call', async (event, context) => {
    try {
      rememberSnapshot(snapshots, root, event);
    } catch (error: unknown) {
      context.ui.notify(`stacki: the outcome guard could not record gate files: ${String(error)}`, 'warning');
    }
    const verdict = toolVerdict(root, event, context.cwd);
    if (verdict.kind === 'allow') {
      return undefined;
    }
    if (verdict.kind === 'ask') {
      if (process.env[POLICY_EDIT_APPROVAL] === '1') {
        return undefined;
      }
      if (context.hasUI) {
        const approved = await context.ui.confirm('Edit a repository gate file?', verdict.reason);
        return approved ? undefined : { block: true, reason: verdict.reason };
      }
      return { block: true, reason: `${verdict.reason} Ask your human to approve it.` };
    }
    return { block: true, reason: verdict.reason };
  });

  pi.on('tool_result', (event, context) => {
    const notes: string[] = [];
    try {
      const changes = takeSnapshotChanges(snapshots, root, event, context.cwd);
      if (changes.length > 0) {
        notes.push(guardReport(changes));
      }
    } catch (error: unknown) {
      // Observe mode: the report is not a gate, so a failure must not block.
      // A0b turns this into a refusal.
      context.ui.notify(`stacki: the outcome guard could not compare gate files: ${String(error)}`, 'warning');
    }
    let failed = false;
    const file = editedFile(root, event, context.cwd);
    if (file !== undefined) {
      const outcome = checkFiles(root, [file], { format: 'write', eslint: 'skip' });
      if (outcome.kind === 'fail') {
        failed = true;
        notes.push(`The edit left findings:\n\n${outcome.report}`);
      }
    }
    if (notes.length === 0) {
      return undefined;
    }
    const existing: unknown = Reflect.get(asObject(event), 'content');
    const content: readonly unknown[] = Array.isArray(existing) ? existing : [];
    return { content: [...content, { type: 'text', text: truncate(notes.join('\n\n')) }], isError: failed };
  });

  pi.on('agent_before_settle', (event, context) => {
    const outcome = checkChanged(root);
    if (outcome.kind === 'pass') {
      refusals = 0;
      return undefined;
    }
    refusals += 1;
    if (refusals > POLICY_LIMITS.stopContinuationsMax) {
      refusals = 0;
      context.ui.notify('stacki: stopped with failing checks; run `npm run check:changed`.', 'warning');
      return undefined;
    }
    const existing: unknown = Reflect.get(asObject(event), 'entries');
    const entries: readonly unknown[] = Array.isArray(existing) ? existing : [];
    const heading =
      `The changes do not pass the repository checks yet (attempt ${refusals} of ` + `${POLICY_LIMITS.stopContinuationsMax}). Fix these, then finish:`;
    const message = {
      type: 'custom_message',
      customType: 'stacki-policy',
      content: truncate(`${heading}\n\n${outcome.report}`),
      display: true,
    };
    return { entries: [...entries, message], continue: true };
  });
}

function rememberSnapshot(snapshots: Map<string, GuardSnapshot>, root: string, event: unknown): void {
  const callId = field(event, 'toolCallId');
  if (callId === undefined) {
    return;
  }
  snapshots.set(callId, snapshotGuarded(root));
  while (snapshots.size > POLICY_LIMITS.guardCallsMax) {
    const oldest = snapshots.keys().next();
    if (oldest.done === true) {
      break;
    }
    snapshots.delete(oldest.value);
  }
}

function takeSnapshotChanges(snapshots: Map<string, GuardSnapshot>, root: string, event: unknown, cwd: string): readonly string[] {
  const callId = field(event, 'toolCallId');
  if (callId === undefined) {
    return [];
  }
  const before = snapshots.get(callId);
  if (before === undefined) {
    return [];
  }
  snapshots.delete(callId);
  const declared = editedFile(root, event, cwd);
  return changedGuarded(before, snapshotGuarded(root), declared === undefined ? [] : [declared]);
}

function toolVerdict(root: string, event: unknown, cwd: string): Verdict {
  const toolName = field(event, 'toolName') ?? '';
  const input: unknown = Reflect.get(asObject(event), 'input');
  if (COMMAND_TOOLS.has(toolName)) {
    const command = field(input, 'command');
    return command === undefined ? { kind: 'allow' } : commandVerdict(command, root);
  }
  const file = editedFile(root, event, cwd);
  if (file === undefined) {
    return { kind: 'allow' };
  }
  const verdict = pathVerdict(file);
  if (verdict.kind === 'deny') {
    return verdict;
  }
  return guardedAsk([{ file, stat: editStat(input, currentContent(root, file)) }]);
}

function currentContent(root: string, file: string): string | undefined {
  try {
    return fs.readFileSync(path.join(root, file), 'utf8');
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function editedFile(root: string, event: unknown, cwd: string): string | undefined {
  const toolName = field(event, 'toolName') ?? '';
  if (!EDIT_TOOLS.has(toolName)) {
    return undefined;
  }
  const target = field(Reflect.get(asObject(event), 'input'), 'path');
  if (target === undefined) {
    return undefined;
  }
  return repositoryPath(root, path.resolve(cwd), target);
}

function asObject(value: unknown): object {
  return typeof value === 'object' && value !== null ? value : {};
}

function truncate(text: string): string {
  const limit = POLICY_LIMITS.feedbackCharsMax;
  return text.length <= limit ? text : `${text.slice(0, limit)}\n… (truncated)`;
}
