// Goal: Gemini is pointed at AGENTS.md through a system defaults file Stacki keeps in its own folder, and only Gemini:
// the file is written when missing or different and left alone when it already says the same, a variable the person
// set wins, and a file that cannot be written leaves Gemini on its own default (GEMINI.md) instead of failing the start.
// Methodology: withInstructionFiles from dist/ with an in-memory writer.
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  GEMINI_CONTEXT_FILES,
  GEMINI_DEFAULTS_VARIABLE,
  geminiDefaultsPath,
  geminiDefaultsText,
  withInstructionFiles,
} from '#dist/electron/handlers/ai/agentInstructions.js';

const USER_DATA = path.resolve('/stacki-data');

function memoryWriter(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    files,
    writes,
    writer: {
      read: (file: string) => files.get(file),
      write: (file: string, text: string) => {
        writes.push(file);
        files.set(file, text);
      },
    },
  };
}

test('Gemini gets the defaults file; it says AGENTS.md then GEMINI.md and nothing else', () => {
  const memory = memoryWriter();
  const environment = withInstructionFiles('gemini', { PATH: '/bin' }, USER_DATA, memory.writer);
  const file = geminiDefaultsPath(USER_DATA);
  assert.equal(environment[GEMINI_DEFAULTS_VARIABLE], file);
  assert.equal(environment['PATH'], '/bin', 'the rest of the environment is kept');
  const parsed: unknown = JSON.parse(memory.files.get(file) ?? '');
  assert.deepEqual(parsed, { context: { fileName: [...GEMINI_CONTEXT_FILES] } });
  assert.deepEqual(GEMINI_CONTEXT_FILES, ['AGENTS.md', 'GEMINI.md']);
  withInstructionFiles('gemini', {}, USER_DATA, memory.writer);
  assert.equal(memory.writes.length, 1, 'a file that already says the same is not written again');
  memory.files.set(file, '{}');
  withInstructionFiles('gemini', {}, USER_DATA, memory.writer);
  assert.equal(memory.files.get(file), geminiDefaultsText(), 'a changed file is put back');
});

test('other agents, a variable the person set, and a write that fails leave the environment as it was', () => {
  const memory = memoryWriter();
  for (const agent of ['claude', 'codex', 'antigravity', 'opencode'] as const) {
    assert.deepEqual(withInstructionFiles(agent, { A: '1' }, USER_DATA, memory.writer), { A: '1' });
  }
  const theirs = { [GEMINI_DEFAULTS_VARIABLE]: '/their/defaults.json' };
  assert.deepEqual(withInstructionFiles('gemini', theirs, USER_DATA, memory.writer), theirs);
  assert.equal(memory.writes.length, 0);
  const failing = {
    read: () => undefined,
    write: () => {
      throw new Error('read-only disk');
    },
  };
  assert.deepEqual(withInstructionFiles('gemini', { A: '1' }, USER_DATA, failing), { A: '1' });
  assert.throws(() => geminiDefaultsPath('relative'), /Assertion failed: geminiDefaultsPath/);
});
