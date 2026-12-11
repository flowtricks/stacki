// Goal: what the CMS panel sends and receives about a connected CMS is parsed at the boundary —
// writes name a published document and one field, and a reply of any size is read whole.
// Method: one known-good value per shape, then each known-bad id, field, value and type; then lists
// and values far past any fixed count.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseRemoteDocument,
  parseRemoteDocumentAction,
  parseRemoteReferenceOptions,
  parseRemoteDocuments,
  parseRemoteResult,
  parseRemoteRevisionId,
  parseRemoteWrite,
} from '#dist/shared/properties/cmsRemote.js';
import { isLocked, parseRemoteRule, parseRemoteSchemaField, parseRemoteType } from '#dist/shared/properties/cmsRemoteSchema.js';

test('a write names a published document, one top-level field and a JSON value', () => {
  const write = { id: 'abc-1', field: 'location', value: { _type: 'geopoint', lat: 30.1 } };
  assert.deepEqual(parseRemoteWrite(write), write);
  assert.equal(parseRemoteWrite({ ...write, value: undefined }).value, undefined, 'a removal');
  const withNull: unknown = JSON.parse('["a", null]');
  assert.deepEqual(parseRemoteWrite({ ...write, value: withNull }).value, ['a'], 'nulls drop');
  const bad = (change: object) => () => parseRemoteWrite({ ...write, ...change });
  assert.throws(bad({ id: 'drafts.abc' }), /Invalid CMS document id/, 'never a draft id');
  assert.throws(bad({ id: 'versions.r.abc' }), /Invalid CMS document id/);
  assert.throws(bad({ field: '_id' }), /Invalid field name/, 'never a system field');
  assert.throws(bad({ field: 'a.b' }), /Invalid field name/, 'never a dotted path');
  assert.throws(bad({ value: Number.NaN }), /finite/);
  assert.throws(bad({ value: { 'a b': 1 } }), /Invalid key/);
  const long = 'x'.repeat(3_000_000);
  assert.equal(parseRemoteWrite({ ...write, value: long }).value, long, 'text of any length is written');
  const itself: unknown[] = [];
  itself.push([itself]);
  assert.throws(bad({ value: itself }), /contains itself/);
});

test('documents parse with typed fields and assets; unknown types and statuses are refused', () => {
  const field = {
    name: 'name',
    title: 'Name',
    description: '',
    required: true,
    rules: [{ level: 'error', kind: 'required' }],
  };
  const document = {
    id: 'abc',
    type: 'campus',
    status: 'changed',
    assets: [{ id: 'image-1-2x2-png', url: 'https://cdn.sanity.io/x.png', filename: 'x.png' }],
    fields: [
      { ...field, type: { kind: 'string', options: [] }, value: 'Donaldsonville' },
      {
        ...field,
        name: 'serviceTimes',
        required: false,
        type: {
          kind: 'array',
          of: [
            {
              kind: 'object',
              name: 'time',
              fields: [{ ...field, type: { kind: 'datetime', options: [] } }],
            },
          ],
        },
        value: [{ _key: 'k', _type: 'time', name: '2026-10-30T10:00:00Z' }],
      },
    ],
  };
  assert.equal(parseRemoteDocument(document).fields.length, 2);
  const timed = { ...document, editedAt: '2026-10-30T12:00:00Z', publishedAt: undefined };
  assert.equal(parseRemoteDocument(timed).editedAt, '2026-10-30T12:00:00Z');
  assert.throws(() => parseRemoteDocument({ ...document, editedAt: 'yesterday' }), /CMS time/);
  assert.throws(() => parseRemoteDocument({ ...document, status: 'archived' }), /status/);
  const html = { ...field, type: { kind: 'html' }, value: '' };
  assert.throws(() => parseRemoteDocument({ ...document, fields: [html] }), /field type/);
  const unflagged = { ...field, required: 'yes', type: { kind: 'string', options: [] } };
  assert.throws(() => parseRemoteDocument({ ...document, fields: [unflagged] }), /required/);
  const asset = { id: 'image-1', url: 'http://cdn.example.com/x.png', filename: 'x' };
  assert.throws(() => parseRemoteDocument({ ...document, assets: [asset] }), /editor address/);
  assert.throws(() => parseRemoteDocument({ ...document, editURL: 'http://studio.example.com' }), /editor address/);
  const many = Array.from({ length: 5_000 }, (_, index) => ({ id: `a${index}`, title: 't', status: 'published', updatedAt: '' }));
  assert.equal(JSON.stringify(parseRemoteDocuments(many)).includes('a4999'), true, 'every document is listed');
  const wide = Array.from({ length: 600 }, (_, index) => ({ ...field, name: `f${index}`, type: { kind: 'string', options: [] }, value: '' }));
  assert.equal(parseRemoteDocument({ ...document, fields: wide }).fields.length, 600, 'every field is read');
});

test('rules parse by kind; unknown kinds, levels and limits are refused', () => {
  assert.deepEqual(parseRemoteRule({ level: 'warning', kind: 'max', limit: 5 }), {
    level: 'warning',
    kind: 'max',
    limit: 5,
  });
  const uri = { level: 'error', kind: 'uri', schemes: ['https'], relative: true };
  assert.deepEqual(parseRemoteRule(uri), uri);
  assert.throws(() => parseRemoteRule({ level: 'info', kind: 'required' }), /level/);
  assert.throws(() => parseRemoteRule({ level: 'error', kind: 'custom' }), /Unknown rule/);
  assert.throws(() => parseRemoteRule({ level: 'error', kind: 'min', limit: 'x' }), /limit/);
});

test('document actions and revision ids are named, never free text', () => {
  assert.equal(parseRemoteDocumentAction('unpublish'), 'unpublish');
  assert.throws(() => parseRemoteDocumentAction('delete'), /Unknown document action/);
  assert.equal(parseRemoteRevisionId('tx-1'), 'tx-1');
  assert.throws(() => parseRemoteRevisionId('../x'), /revision id/);
});

test('a type names another only through the table that holds it', () => {
  assert.deepEqual(parseRemoteType({ kind: 'reference', to: ['campus'] }), {
    kind: 'reference',
    to: ['campus'],
  });
  assert.throws(() => parseRemoteType({ kind: 'ref', ref: 0 }), /field type/);
  assert.throws(() => parseRemoteType({ kind: 'ref', ref: 0 }, [{ kind: 'ref', ref: 0 }]), /field type/);
  assert.throws(() => parseRemoteType({ kind: 'ref', ref: 1 }, [{ kind: 'file' }]), /field type/);
});

test('only long text is marked as Markdown, and only as Markdown', () => {
  assert.deepEqual(parseRemoteType({ kind: 'text', options: [], format: 'markdown' }), { kind: 'text', options: [], format: 'markdown' });
  assert.deepEqual(parseRemoteType({ kind: 'text', options: [] }), { kind: 'text', options: [] });
  assert.throws(() => parseRemoteType({ kind: 'string', options: [], format: 'markdown' }), /Invalid text format/);
  assert.throws(() => parseRemoteType({ kind: 'text', options: [], format: 'html' }), /Invalid text format/);
});

test('results carry a value or a short message', () => {
  assert.deepEqual(
    parseRemoteResult({ ok: true, value: [] }, (value) => value),
    { ok: true, value: [] },
  );
  assert.deepEqual(
    parseRemoteResult({ ok: false, message: 'Offline' }, () => 1),
    {
      ok: false,
      message: 'Offline',
    },
  );
  assert.throws(() => parseRemoteResult({ ok: false, message: '' }, () => 1), /says what went wrong/);
});

test('field groups parse as tabs in order; a doubled or unknown group is refused', () => {
  const field = { name: 'name', title: '', description: '', required: false, rules: [], type: { kind: 'string', options: [] }, value: 'St. Amant' };
  const fieldGroups = [
    { name: 'details', title: 'Details' },
    { name: 'media', title: 'Media' },
  ];
  const document = { id: 'abc', type: 'campus', status: 'published', fields: [{ ...field, groups: ['details'] }], assets: [], fieldGroups };
  const parsed = parseRemoteDocument(document);
  assert.deepEqual(parsed.fieldGroups, fieldGroups);
  assert.deepEqual(parsed.fields[0]?.groups, ['details']);
  assert.equal('groups' in (parseRemoteDocument({ ...document, fields: [field] }).fields[0] ?? {}), false, 'ungrouped stays ungrouped');
  assert.equal(parseRemoteDocument({ ...document, fieldGroups: undefined }).fieldGroups, undefined);
  const bad = (groups: unknown) => () => parseRemoteDocument({ ...document, fieldGroups: groups });
  assert.throws(bad({ groups: fieldGroups }), /Expected a list/, 'the old shape is refused');
  assert.throws(bad([...fieldGroups, { name: 'media', title: 'Again' }]), /named twice/);
  assert.throws(bad([{ name: 'a b', title: 'A' }]), /group name/);
  assert.throws(bad([{ name: 'a', title: '' }]), /group title/);
  const many = Array.from({ length: 300 }, (_, index) => ({ name: `g${index}`, title: 'G' }));
  assert.equal(parseRemoteDocument({ ...document, fieldGroups: many }).fieldGroups?.length, 300);
  assert.throws(() => parseRemoteDocument({ ...document, fields: [{ ...field, groups: ['a.b'] }] }), /group name/);
});

test('a reference option names its picture over https only', () => {
  const option = { id: 'link-1', type: 'navLink', title: 'Story', imageURL: 'https://cdn.sanity.io/images/p/d/a.png' };
  assert.deepEqual(parseRemoteReferenceOptions([option]), [option]);
  assert.equal(parseRemoteReferenceOptions([{ ...option, imageURL: undefined }])[0]?.imageURL, undefined, 'a document with no picture');
  assert.throws(() => parseRemoteReferenceOptions([{ ...option, imageURL: 'http://cdn.example.com/a.png' }]), /address/);
  assert.throws(() => parseRemoteReferenceOptions([{ ...option, imageURL: 'not a url' }]), /Invalid URL/);
});

test('a read-only rule parses as one of its two kinds, and locks by the value', () => {
  const field = { name: 'category', title: '', description: '', required: false, rules: [], type: { kind: 'reference', to: ['navCategory'] } };
  assert.equal(parseRemoteSchemaField({ ...field, readOnly: 'when-set' }).readOnly, 'when-set');
  assert.equal('readOnly' in parseRemoteSchemaField(field), false, 'an editable field says nothing');
  assert.throws(() => parseRemoteSchemaField({ ...field, readOnly: true }), /read-only/);
  assert.throws(() => parseRemoteSchemaField({ ...field, readOnly: 'sometimes' }), /read-only/);
  const reference = { _type: 'reference', _ref: 'care' };
  assert.equal(isLocked({ readOnly: 'when-set' }, undefined), false, 'unset, it can be chosen');
  assert.equal(isLocked({ readOnly: 'when-set' }, reference), true, 'once chosen, it is kept');
  assert.equal(isLocked({ readOnly: 'always' }, undefined), true);
  assert.equal(isLocked({}, reference), false);
});
