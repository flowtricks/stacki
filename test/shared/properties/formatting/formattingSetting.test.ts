// Goal: `.stacki/formatting.json` reads into the formatter choice and Format on save, defaults when absent, refuses
// every other shape with a stable code (never guessing), writes only what differs from the default, and the metadata
// transport refuses a file the parser refuses.
// Method: the known-good forms, each known-bad shape, a round trip of every choice, and validateMetadata both ways.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FORMATTER_CHOICES,
  FORMATTING_SETTING_DEFAULT,
  parseFormatterChoice,
  parseFormattingSource,
  serializeFormattingSetting,
} from '#dist/shared/properties/formatting/formattingSetting.js';
import { METADATA_FILES, validateMetadata } from '#dist/shared/properties/projectMetadata.js';

test('absent and minimal files are the defaults', () => {
  assert.deepEqual(parseFormattingSource(undefined), { ok: true, value: FORMATTING_SETTING_DEFAULT });
  assert.deepEqual(parseFormattingSource('{ "version": 1 }'), { ok: true, value: FORMATTING_SETTING_DEFAULT });
  assert.deepEqual(FORMATTING_SETTING_DEFAULT, { formatter: 'project' });
});

test('each bad shape is refused with its code', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['not json', 'invalid-json'],
    ['[]', 'invalid-shape'],
    ['null', 'invalid-shape'],
    ['{ "version": 2 }', 'unsupported-version'],
    ['{ "formatter": "prettier" }', 'unsupported-version'],
    ['{ "version": 1, "formatter": "dprint" }', 'invalid-formatter'],
    // Format on save is the person's app preference, never the project's.
    ['{ "version": 1, "formatOnSave": true }', 'unknown-key'],
    ['{ "version": 1, "tabWidth": 4 }', 'unknown-key'],
    // A file of any size is read (AGENTS.md rule 11): a long one is refused for what it says, not its size.
    [`{ "version": 1, "x": "${'y'.repeat(5000)}" }`, 'unknown-key'],
  ];
  for (const [source, code] of cases) {
    const parsed = parseFormattingSource(source);
    assert.equal(parsed.ok, false, source.slice(0, 40));
    assert.equal(!parsed.ok && parsed.error.code, code, source.slice(0, 40));
  }
  assert.throws(() => parseFormatterChoice('auto'), /Formatting: the formatter is one of/);
});

test('every choice round-trips, and the default writes only the version', () => {
  for (const formatter of FORMATTER_CHOICES) {
    const source = serializeFormattingSetting({ formatter });
    assert.deepEqual(parseFormattingSource(source), { ok: true, value: { formatter } });
  }
  assert.equal(serializeFormattingSetting(FORMATTING_SETTING_DEFAULT), '{\n  "version": 1\n}\n');
});

test('the metadata transport knows the file and refuses what the parser refuses', () => {
  assert.equal(METADATA_FILES.formatting, '.stacki/formatting.json');
  assert.doesNotThrow(() => validateMetadata('formatting', '{ "version": 1, "formatter": "biome" }'));
  assert.throws(() => validateMetadata('formatting', '{ "version": 1, "formatter": "gofmt" }'), /unknown formatter/);
});
