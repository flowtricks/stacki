// Goal: Studio's scan types a prop a component hands straight to another the
// way Desktop's does (shared/properties/propForwarding.ts), from the same
// reader, so Studio's panels read the same fields; the links stay on the server.
//
// Method: the Desktop fixture project test/fixtures/forwardedProps is copied
// to a temporary folder and scanned by Studio's own scanProject; each case
// reads the fields the client would parse, through the same parseProject.

import assert from 'node:assert/strict';
import test from 'node:test';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { scanProject } from '../src/features/project/projectServer';
import { parseProject } from '../src/features/project/projectClient';

test('FaqSection takes Section’s choices; a cycle, a precise prop and the links are left as they are', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-forwarded-props-'));
  try {
    await cp(path.resolve('../test/fixtures/forwardedProps'), root, { recursive: true });
    const scanned = await scanProject(root);
    assert.equal(
      scanned.components.some((component) => 'forwards' in component),
      false,
      'the links are not sent',
    );
    const project = parseProject(JSON.parse(JSON.stringify(scanned)));
    const fieldOf = (component: string, name: string) =>
      project.components.find((entry) => entry.name === component)?.fields.find((field) => field.name === name);
    assert.deepEqual(fieldOf('FaqSection', 'theme')?.options, ['light', 'dark', 'brand']);
    assert.equal(fieldOf('FaqSection', 'theme')?.forwardedFrom, 'Section');
    assert.equal(fieldOf('FaqSection', 'theme')?.default, 'light');
    assert.equal(fieldOf('FaqSection', 'paddingBottom')?.default, 'small');
    assert.equal(fieldOf('PageBand', 'theme')?.forwardedFrom, 'Section');
    assert.deepEqual(
      project.components.find((entry) => entry.name === 'RestSection')?.fields.map((field) => field.name),
      ['heading', 'theme', 'paddingTop'],
    );
    assert.equal(fieldOf('LoopA', 'tone')?.type, 'other');
    assert.deepEqual(fieldOf('OwnTypes', 'theme')?.options, ['sunrise', 'night']);
    assert.equal(fieldOf('OwnTypes', 'theme')?.forwardedFrom, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
