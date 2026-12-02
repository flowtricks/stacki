// Goal: pin the prompt's diff stat (dx-plan.md D2-D). A person approving a gate
// change should see the file and how much of it changes, not a name and a generic
// reason; every guarded file the call touches is named, and a call with nothing
// to say about its change still asks without inventing numbers.
// Method: the stat readers and the ask are pure, so each harness spelling (Claude
// old_string/new_string, Pi oldText/newText and edits, a write, an apply_patch
// body) is fed its positive and negative space directly. The end-to-end prompts
// are pinned in agentPolicy.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editStat, guardedAsk, patchStats } from '../../../scripts/agent/core.mts';
import { POLICY_LIMITS } from '../../../scripts/policy/limits.mts';

test('a line count ends at a trailing newline rather than starting an empty line', () => {
  assert.deepEqual(editStat({ old_string: '', new_string: 'a\nb\n' }, undefined), { added: 2, removed: 0 });
  assert.deepEqual(editStat({ old_string: 'x\ny', new_string: 'z' }, undefined), { added: 1, removed: 2 });
});

test('both harness spellings and their multi-edit form count their changed lines', () => {
  assert.deepEqual(editStat({ old_string: 'a\nb', new_string: 'a\nb\nc' }, undefined), { added: 3, removed: 2 });
  assert.deepEqual(editStat({ oldText: 'x', newText: 'x\ny' }, undefined), { added: 2, removed: 1 });
  assert.deepEqual(
    editStat(
      {
        edits: [
          { old_string: 'a', new_string: 'b' },
          { old_string: 'c\nd', new_string: 'e' },
        ],
      },
      undefined,
    ),
    { added: 2, removed: 3 },
  );
  assert.deepEqual(editStat({ edits: [{ oldText: 'one', newText: 'two' }] }, undefined), { added: 1, removed: 1 });
});

test('a write counts every line it adds and replaces; nothing to say means no stat', () => {
  assert.deepEqual(editStat({ content: 'a\nb\n' }, undefined), { added: 2, removed: 0 });
  assert.deepEqual(editStat({ content: 'a\nb\n' }, 'x\ny\nz'), { added: 2, removed: 3 });
  assert.deepEqual(editStat({ content: '' }, 'x'), { added: 0, removed: 1 });
  assert.equal(editStat({ file_path: 'src/app.ts' }, 'x'), undefined);
  assert.equal(editStat(undefined, undefined), undefined);
});

test('a patch counts each file section and marks a whole-file delete', () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: AGENTS.md',
    '@@',
    '-old',
    '+new',
    '+newer',
    '*** Add File: .pi/newRule.ts',
    '+one',
    '+two',
    '*** Delete File: .codex/oldRule.json',
    '*** End Patch',
  ].join('\n');
  assert.deepEqual(patchStats({ command: patch }), [
    { file: 'AGENTS.md', added: 2, removed: 1, deleted: false },
    { file: '.pi/newRule.ts', added: 2, removed: 0, deleted: false },
    { file: '.codex/oldRule.json', added: 0, removed: 0, deleted: true },
  ]);
  assert.deepEqual(patchStats({ input: 'not a patch' }), []);
});

test('the ask lists every guarded file with its stat and ignores the rest', () => {
  const ask = guardedAsk([
    { file: 'eslint.config.mjs', stat: { added: 48, removed: 3 } },
    { file: 'src/app/App.tsx', stat: { added: 90, removed: 9 } },
    { file: 'scripts/policy/scan.mts', stat: { added: 2, removed: 1 } },
  ]);
  assert.equal(ask.kind, 'ask');
  if (ask.kind === 'ask') {
    assert.match(ask.reason, /^This call changes 2 repository gate files:/);
    assert.match(ask.reason, /eslint\.config\.mjs {2}\+48 −3/);
    assert.match(ask.reason, /scripts\/policy\/scan\.mts {2}\+2 −1/);
    assert.doesNotMatch(ask.reason, /App\.tsx/);
    assert.match(ask.reason, /docs\/enforcement\.md/);
  }
  assert.deepEqual(guardedAsk([{ file: 'src/app/App.tsx', stat: undefined }]), { kind: 'allow' });
  const bare = guardedAsk([{ file: 'AGENTS.md', stat: undefined }]);
  assert.equal(bare.kind, 'ask');
  if (bare.kind === 'ask') {
    assert.match(bare.reason, /AGENTS\.md\n/);
    assert.match(bare.reason, /^This call changes 1 repository gate file:/);
  }
});

test('the ask names at most the prompt limit and counts the rest', () => {
  const changes = Array.from({ length: POLICY_LIMITS.promptFilesMax + 5 }, (_, index) => ({
    file: `scripts/policy/probe${index}.mts`,
    stat: { added: 1, removed: 0 },
  }));
  const ask = guardedAsk(changes);
  assert.equal(ask.kind, 'ask');
  if (ask.kind === 'ask') {
    assert.match(ask.reason, /and 5 more/);
    assert.doesNotMatch(ask.reason, new RegExp(`probe${POLICY_LIMITS.promptFilesMax}\\.mts`));
  }
});
